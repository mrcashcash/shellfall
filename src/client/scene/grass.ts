import * as THREE from 'three'
import { CELL } from '../../shared/constants'
import { FIELD_N, FIELD_ORIGIN, groundField } from './ground/field'
import { GRASS_GLSL, surfaceUniforms } from './ground/surfaces'
import { hash2 } from './textures'

/** Things that press the grass down: tanks, mostly. */
export type Presser = { x: number; z: number }
const PRESSERS = 8

export interface Grass {
  update(time: number, wind: { x: number; z: number }, camera: THREE.Camera, pressers: Iterable<Presser>): void
}

/** The layer grass lives on. The sea's mirror does not look at it, so the blades are drawn once a frame and not twice. */
export const DETAIL_LAYER = 1

interface Patch { size: number; tufts: number; blades: number; segs: number; tall: number; wide: number }

/** One draw of blades. Every blade is a spot in a square that repeats over the world; only the copy nearest the view is drawn. */
function patchGeometry({ size, tufts, blades, segs }: Patch): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry(), blade: number[] = [], idx: number[] = []
  for (let b = 0; b < blades; b++) {
    const base = blade.length / 3
    for (let s = 0; s < segs; s++) blade.push(-1, s / segs, b, 1, s / segs, b)
    blade.push(0, 1, b)
    for (let s = 0; s < segs - 1; s++) { const i = base + s * 2; idx.push(i, i + 1, i + 3, i, i + 3, i + 2) }
    const l = base + (segs - 1) * 2
    idx.push(l, l + 1, l + 2)
  }
  // The real shape is worked out in the shader. The plain position is all zeros on purpose: a pass that swaps in
  // a simple material of its own (depth, occlusion) then draws nothing, rather than a heap of blades at the origin.
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(blade.length), 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(blade.length).fill(0.577), 3))
  g.setAttribute('blade', new THREE.Float32BufferAttribute(blade, 3))
  g.setIndex(idx)
  const spots = new Float32Array(tufts * 4), side = Math.ceil(Math.sqrt(tufts))
  for (let i = 0; i < tufts; i++) {
    // an even spread, each nudged within its own cell; visiting order is irrelevant as each blade carries its rank
    const cx = i % side, cz = Math.floor(i / side)
    spots.set([(cx + hash2(i, 1, size)) / side, (cz + hash2(i, 2, size)) / side, hash2(i, 3, size), hash2(i, 4, size)], i * 4)
  }
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(spots, 4))
  g.instanceCount = tufts
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
  return g
}

const VERTEX = /* glsl */ `
  attribute vec3 blade; attribute vec4 spot;
  uniform sampler2D uField; uniform sampler2D t_grass; uniform sampler2D t_mix;
  uniform vec2 uCentre; uniform float uSize; uniform float uTime; uniform vec2 uGust; uniform float uTall; uniform float uWide; uniform float uShow;
  uniform vec3 uPress[${PRESSERS}];
  varying vec3 vBlade;
  ${GRASS_GLSL}
  float h1(float n) { return fract(sin(n) * 43758.5453); }`

const PLACE = /* glsl */ `
  vec2 half2 = vec2(uSize * 0.5);
  vec2 root = mod(spot.xy * uSize - uCentre + half2, uSize) - half2 + uCentre;
  vec3 at = vec3(root.x, 0.0, root.y), up = vec3(0.0, 1.0, 0.0);
  vBlade = vec3(0.0);
  float away = length(root - uCentre) / half2.x;

  // the drawn ground under this tuft, on the very triangle it is drawn with
  vec2 gp = (root - ${FIELD_ORIGIN.toFixed(1)}) / ${CELL.toFixed(1)};
  ivec2 gi = ivec2(floor(gp)); vec2 gf = gp - vec2(gi);
  float size01 = 0.0;
  if (away < 1.0 && gi.x >= 0 && gi.y >= 0 && gi.x < ${FIELD_N - 1} && gi.y < ${FIELD_N - 1}) {
    vec4 a = texelFetch(uField, gi, 0), b = texelFetch(uField, gi + ivec2(1, 0), 0), c = texelFetch(uField, gi + ivec2(0, 1), 0), d = texelFetch(uField, gi + ivec2(1, 1), 0);
    vec4 gx, gz, g0; vec2 k = gf;
    if (((gi.x + gi.y) & 1) == 0) {
      if (gf.x + gf.y < 1.0) { g0 = a; gx = b - a; gz = c - a; } else { g0 = b + c - d; gx = d - c; gz = d - b; }
    } else {
      if (gf.y > gf.x) { g0 = a; gx = d - c; gz = c - a; } else { g0 = a; gx = b - a; gz = d - b; }
    }
    vec4 here = g0 + gx * k.x + gz * k.y;
    at.y = here.x;
    up = normalize(vec3(-gx.x, ${CELL.toFixed(1)}, -gz.x));
    vec2 patches = vec2(textureLod(t_mix, root * 0.0075, 0.0).r, textureLod(t_mix, root * 0.023 + 0.4, 0.0).g);
    float singed = smoothstep(0.03, 0.2, here.z), gone = smoothstep(0.3, 0.46, here.z);
    // thick in the lush patches, thin on dry ground and where the turf gives way to something else
    float cover = smoothstep(0.42, 0.85, here.y + (patches.y - 0.5) * 0.35) * (1.0 - gone) * (1.0 - singed * 0.35);
    cover *= 1.0 - smoothstep(0.55, 1.0, away);
    cover *= uShow * smoothstep(0.55, 0.75, up.y);
    size01 = smoothstep(0.0, 0.16, cover - spot.w * 0.96);
    if (size01 > 0.0) {
      float id = spot.z * 91.7 + blade.z * 17.31;
      float turn = h1(id) * 6.2832, r1 = h1(id + 1.7), r2 = h1(id + 4.1);
      vec2 out2 = vec2(cos(turn), sin(turn));
      vec2 foot = out2 * (0.06 + r1 * 0.34);
      at += vec3(foot.x, (-up.x * foot.x - up.z * foot.y) / up.y - 0.05, foot.y);
      float tall = uTall * (0.55 + 0.75 * r2) * (0.7 + 0.6 * patches.y) * (1.0 - 0.6 * singed) * size01;
      // tanks part the grass and flatten what is under them
      vec2 shove = vec2(0.0);
      for (int i = 0; i < ${PRESSERS}; i++) {
        vec2 dv = root - uPress[i].xy; float dd = length(dv);
        float near = (1.0 - smoothstep(2.2, 4.2, dd)) * uPress[i].z;
        tall *= 1.0 - 0.88 * near; shove += dv / max(dd, 0.1) * near;
      }
      // gusts travel over the field with the wind
      float force = length(uGust); vec2 dir = uGust / max(force, 0.001);
      float run = dot(root, dir) * 0.16 - uTime * (0.9 + force * 2.2), cross1 = dot(root, vec2(-dir.y, dir.x)) * 0.09;
      float gust = 0.5 + 0.32 * sin(run + sin(cross1 * 2.0) * 1.4) + 0.18 * sin(run * 2.7 + cross1 * 3.0);
      float flutter = sin(uTime * (3.0 + r1 * 2.5) + id) * (0.05 + 0.07 * force);
      vec2 bend = out2 * (0.22 + 0.3 * r1) + dir * (force * (0.35 + 0.9 * gust)) + shove * 1.2 + flutter;
      float t = blade.y, len = length(bend);
      vec3 stem = vec3(bend.x * t * t * tall, t * tall * (1.0 - 0.34 * min(len, 1.6) * t), bend.y * t * t * tall);
      // turned half way to the eye, so a blade never thins to a flickering line
      vec3 eye = normalize(cameraPosition - at);
      vec2 across = normalize(mix(vec2(-out2.y, out2.x), normalize(vec2(eye.z, -eye.x) + 1e-4), 0.6) + 1e-4);
      float dist = distance(cameraPosition, at);
      float w = uWide * (0.7 + 0.6 * r2) * (1.0 + dist * 0.011) * (1.0 - t * t * 0.75) * size01;
      at += stem + vec3(across.x, 0.0, across.y) * blade.x * w * 0.5;
      up = normalize(up + vec3(out2.x, 0.0, out2.y) * 0.22 + vec3(across.x, 0.0, across.y) * blade.x * 0.16);
      // the same picture and tone as the ground below, so the roots melt into it; lighter and drier at the tips
      vec3 tone = grassTone(textureLod(t_grass, root * 0.1955, 5.0).rgb * 1.45, patches) * here.w;
      vec3 tip = mix(tone * vec3(1.3, 1.27, 0.95), dot(tone, vec3(0.4)) * vec3(1.75, 1.42, 0.66), r1 * r1 * 0.55);
      vBlade = mix(mix(tone * 0.6, tip, t), mix(vec3(0.012, 0.01, 0.009), vec3(0.07, 0.045, 0.028), t), singed);
    }
  }
  if (size01 <= 0.0) at = vec3(0.0, -500.0, 0.0);
  vec3 objectNormal = up;`

/** Grass blades around the view, standing on the real ground and bending in the real wind. */
export function createGrass(scene: THREE.Scene): Grass {
  // a thick carpet close in, and a thinner, coarser one that carries on into the distance
  const patches: Patch[] = [
    { size: 64, tufts: 17000, blades: 4, segs: 3, tall: 0.78, wide: 0.085 },
    { size: 170, tufts: 34000, blades: 3, segs: 2, tall: 0.92, wide: 0.13 },
  ]
  const shared = {
    uField: { value: groundField.texture }, uCentre: { value: new THREE.Vector2() }, uTime: { value: 0 }, uGust: { value: new THREE.Vector2(0.2, 0) },
    uPress: { value: Array.from({ length: PRESSERS }, () => new THREE.Vector3()) },
  }
  const shown = patches.map(patch => {
    const own = { uSize: { value: patch.size }, uTall: { value: patch.tall }, uWide: { value: patch.wide }, uShow: { value: 1 } }
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide })
    mat.onBeforeCompile = shader => {
      const { t_grass, t_mix } = surfaceUniforms()
      Object.assign(shader.uniforms, shared, own, { t_grass, t_mix })
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERTEX)
        .replace('#include <beginnormal_vertex>', PLACE)
        .replace('#include <begin_vertex>', 'vec3 transformed = at;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vBlade;')
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/gl_FrontFacing \? 1\.0 : - ?1\.0/, '1.0'))
    }
    const mesh = new THREE.Mesh(patchGeometry(patch), mat)
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    mesh.layers.set(DETAIL_LAYER)
    scene.add(mesh)
    return { mesh, patch, own }
  })

  const dir = new THREE.Vector3()
  return {
    update(time, wind, camera, pressers) {
      camera.layers.enable(DETAIL_LAYER)
      shared.uTime.value = time
      shared.uGust.value.set(wind.x, wind.z).multiplyScalar(1 / 8)
      if (shared.uGust.value.length() < 0.08) shared.uGust.value.set(0.08, 0.03)
      // where the middle of the picture meets the ground
      camera.getWorldDirection(dir)
      const eye = camera.position, down = Math.max(0.05, -dir.y)
      let reach = 0
      for (let i = 0; i < 3; i++) {
        const y = Math.max(0, groundField.height(eye.x + dir.x * reach, eye.z + dir.z * reach))
        reach = Math.min(150, Math.max(4, (eye.y - y) / down))
      }
      const nearest = Math.max(4, eye.y - groundField.height(eye.x, eye.z))
      for (const { mesh, patch, own } of shown) {
        const far = patch.size > 100
        // fade a carpet out before its blades are too small to see
        const [a, b] = far ? [90, 190] : [45, 85]
        own.uShow.value = 1 - THREE.MathUtils.smoothstep(Math.max(nearest, reach * 0.8), a, b)
        mesh.visible = own.uShow.value > 0.02
      }
      // both carpets sit a little on the near side of what is being looked at
      const mid = reach * 0.86
      shared.uCentre.value.set(eye.x + dir.x * mid, eye.z + dir.z * mid)
      let i = 0
      for (const p of pressers) { if (i >= PRESSERS) break; shared.uPress.value[i++].set(p.x, p.z, 1) }
      while (i < PRESSERS) shared.uPress.value[i++].z = 0
    },
  }
}
