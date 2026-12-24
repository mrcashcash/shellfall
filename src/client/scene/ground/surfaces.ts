import * as THREE from 'three'
import { surfaceTexture, tileNoise } from '../textures'

export const SURFACES = ['grass', 'rock', 'dirt', 'sand', 'snow', 'char'] as const

type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }

let uniforms: Record<string, THREE.IUniform> | null = null

/** The pictures every ground-like material reads, shared so each is loaded once and a stone matches its cliff. */
export function surfaceUniforms(): Record<string, THREE.IUniform> {
  if (uniforms) return uniforms
  const u: Record<string, THREE.IUniform> = {}
  const loader = new THREE.TextureLoader()
  for (const name of SURFACES) {
    const slot: THREE.IUniform = { value: surfaceTexture(name) }
    u['t_' + name] = slot
    // a photographed surface replaces the generated one when the project ships it
    loader.load(`/textures/${name}.jpg`, tex => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 16
      slot.value = tex
    }, undefined, () => {})
  }
  u.t_mix = { value: mixTexture() }
  return (uniforms = u)
}

/** Three slow noises in one picture: broad patches (red), smaller patches (green), and thin streaks for rock layers (blue). */
function mixTexture(): THREE.DataTexture {
  const size = 256, data = new Uint8Array(size * size * 4)
  const spread = (f: Float32Array) => { let lo = 1, hi = 0; for (const v of f) { lo = Math.min(lo, v); hi = Math.max(hi, v) } return f.map(v => (v - lo) / (hi - lo)) }
  const r = spread(tileNoise(size, 301, [[4, 1], [8, 0.5], [16, 0.25]])), g = spread(tileNoise(size, 302, [[12, 1], [24, 0.6], [48, 0.35]])), b = spread(tileNoise(size, 303, [[20, 1], [45, 0.8], [90, 0.5]]))
  for (let i = 0; i < size * size; i++) data.set([r[i] * 255, g[i] * 255, b[i] * 255, 255], i * 4)
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

/** Grass colour, used by the ground and by the blades on it so that the two meet without a seam. Takes the raw picture and a patch noise. */
export const GRASS_GLSL = /* glsl */ `
  vec3 grassTone(vec3 c, vec2 patches) {
    float l = dot(c, vec3(0.3, 0.59, 0.11));
    c = mix(vec3(l), c, 0.88) * vec3(0.92, 0.86, 0.62);
    vec3 dry = vec3(1.5, 1.2, 0.72) * l;
    c = mix(c, dry, smoothstep(0.52, 0.85, patches.x) * 0.55);
    return c * (0.76 + 0.42 * patches.y);
  }`

/**
 * Layered stone. The photograph only gives it a surface; its shape comes from beds of harder and softer
 * rock that run through the whole island at the same heights, and moss where a ledge can hold it.
 */
const ROCK_GLSL = /* glsl */ `
  uniform sampler2D t_rock; uniform sampler2D t_mix;
  vec3 cliffRock(vec3 p, vec3 n, vec3 px, vec3 py, out float relief, out float moss) {
    vec3 an = pow(abs(n), vec3(4.0)); an /= (an.x + an.y + an.z);
    float pix = max(length(px), length(py));
    // read a touch blurred: the finest grain is what crawls when the camera moves
    const float S = 0.05, SOFT = 1.7;
    vec3 c = vec3(0.0);
    if (an.x > 0.03) c += textureGrad(t_rock, p.zy * S, px.zy * S * SOFT, py.zy * S * SOFT).rgb * an.x;
    if (an.y > 0.03) c += textureGrad(t_rock, p.xz * S, px.xz * S * SOFT, py.xz * S * SOFT).rgb * an.y;
    if (an.z > 0.03) c += textureGrad(t_rock, p.xy * S, px.xy * S * SOFT, py.xy * S * SOFT).rgb * an.z;
    float l = dot(c, vec3(0.333));
    vec3 far = textureLod(t_rock, vec2(0.5), 9.0).rgb;
    float grain = clamp(l / max(0.02, dot(far, vec3(0.333))), 0.3, 1.9);
    vec4 broad = textureGrad(t_mix, p.xz * 0.006, px.xz * 0.006, py.xz * 0.006);
    vec4 near = textureGrad(t_mix, p.xz * 0.021 + p.y * 0.013, px.xz * 0.021, py.xz * 0.021);
    // beds dip gently across the island and are bent by the broad noise
    float bed = p.y * 0.021 + p.x * 0.0021 - p.z * 0.0014 + (broad.r - 0.5) * 0.1 + (near.g - 0.5) * 0.02;
    float bx = max(abs(px.y), abs(py.y)) * 0.021;
    vec4 beds = textureGrad(t_mix, vec2(bed, 0.37), vec2(bx, 0.0), vec2(0.0, bx));
    float steep = 1.0 - smoothstep(0.55, 0.93, n.y);
    float hard = smoothstep(0.41, 0.57, beds.b);
    float seam = (1.0 - smoothstep(0.0, 0.05, abs(beds.b - 0.43))) * (0.4 + 0.6 * near.g) / (1.0 + pix * 5.0);
    vec3 warm = vec3(0.2, 0.152, 0.108), cool = vec3(0.128, 0.115, 0.1), pale = vec3(0.335, 0.275, 0.2);
    vec3 stone = mix(cool, warm, smoothstep(0.35, 0.65, broad.r * 0.6 + beds.g * 0.4));
    stone = mix(stone, pale, hard * 0.75 * (0.3 + 0.7 * steep));
    stone *= mix(1.0, grain, 0.55);
    stone *= 1.0 - seam * steep * 0.6;
    // water stains run straight down the faces
    float streak = textureGrad(t_mix, vec2((p.x + p.z) * 0.05, p.y * 0.004), vec2(pix * 0.05, 0.0), vec2(0.0, pix * 0.004)).b;
    stone *= 1.0 - smoothstep(0.55, 0.8, streak) * steep * 0.24;
    float lichen = smoothstep(0.62, 0.78, near.g) * (1.0 - smoothstep(0.7, 1.3, grain)) * 0.35;
    stone = mix(stone, vec3(0.3, 0.29, 0.17), lichen);
    moss = smoothstep(0.62, 0.9, n.y + (near.g - 0.5) * 0.5 + (broad.g - 0.5) * 0.2) * smoothstep(0.22, 0.5, near.r + (1.0 - grain) * 0.25);
    stone = mix(stone, vec3(0.105, 0.125, 0.04) * (0.6 + 0.6 * grain), moss * 0.85);
    relief = grain * 0.16 + hard * steep * 0.34 - seam * steep * 0.2 + moss * 0.06;
    return stone * 1.02;
  }
  vec3 reliefNormal(vec3 pos, vec3 n, float h, float strength) {
    vec3 sx = dFdx(pos), sy = dFdy(pos);
    float pix = max(length(sx), length(sy));
    // relief smaller than a pixel is noise, not shape: let it go with distance
    float k = strength / (1.0 + pix * pix * 160.0);
    vec3 r1 = cross(sy, n), r2 = cross(n, sx);
    float det = dot(sx, r1);
    return normalize(abs(det) * n - sign(det) * k * (dFdx(h) * r1 + dFdy(h) * r2));
  }`

const WORLD_VERTEX = /* glsl */ `
  #ifdef USE_INSTANCING
    mat4 gm = modelMatrix * instanceMatrix;
  #else
    mat4 gm = modelMatrix;
  #endif
  vWorldP = (gm * vec4(transformed, 1.0)).xyz;
  vWorldN = normalize(mat3(gm) * objectNormal);`

/** Ground: six surfaces blended by what stands proud of what, so sand lies in the cracks of rock and grass creeps over it in tongues. */
export function groundMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 })
  mat.onBeforeCompile = (shader: Shader) => {
    Object.assign(shader.uniforms, surfaceUniforms())
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 wA; attribute vec2 wB;
        varying vec4 vWA; varying vec2 vWB; varying vec3 vWorldP; varying vec3 vWorldN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWA = wA; vWB = wB;${WORLD_VERTEX}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D t_grass; uniform sampler2D t_dirt; uniform sampler2D t_sand; uniform sampler2D t_snow; uniform sampler2D t_char;
        varying vec4 vWA; varying vec2 vWB; varying vec3 vWorldP; varying vec3 vWorldN;
        float terrainRelief = 0.0; float terrainRough = 0.95; float snowGlint = 0.0; vec3 snowTilt = vec3(0.0);
        vec3 hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
        ${GRASS_GLSL}
        ${ROCK_GLSL}
        vec3 twoScale(sampler2D t, vec2 uv, vec2 ux, vec2 uy) {
          vec3 near = textureGrad(t, uv, ux, uy).rgb;
          vec3 far = textureGrad(t, uv * 0.137 + 0.31, ux * 0.137, uy * 0.137).rgb;
          return near * (0.55 + 0.9 * dot(far, vec3(0.333)) / max(0.08, dot(near + far, vec3(0.1667))));
        }
        // how proud a surface stands here, from its own brightness around its average
        float stands(vec3 c, float mean) { return clamp(dot(c, vec3(0.333)) / mean * 0.5, 0.0, 1.0); }`)
      .replace('#include <map_fragment>', `
        vec3 wpx = dFdx(vWorldP), wpy = dFdy(vWorldP), wn = normalize(vWorldN);
        vec2 uv = vWorldP.xz * 0.085, ux = wpx.xz * 0.085, uy = wpy.xz * 0.085;
        vec2 patches = vec2(texture2D(t_mix, vWorldP.xz * 0.0075).r, texture2D(t_mix, vWorldP.xz * 0.023 + 0.4).g);
        vec3 cG = vec3(0.0), cR = vec3(0.0), cD = vec3(0.0), cS = vec3(0.0), cN = vec3(0.0), cC = vec3(0.0);
        float hG = 0.0, hR = 0.0, hD = 0.0, hS = 0.0, hN = 0.0, hC = 0.0, rockRelief = 0.0, moss = 0.0;
        if (vWA.x > 0.004) { cG = twoScale(t_grass, uv * 2.3, ux * 2.3, uy * 2.3); hG = stands(cG, 0.24) * 0.7 + 0.2 + (patches.y - 0.5) * 0.5; cG = grassTone(cG, patches) * 0.84; }
        if (vWA.y > 0.004) { cR = cliffRock(vWorldP, wn, wpx, wpy, rockRelief, moss); hR = clamp(rockRelief * 1.3 + 0.18, 0.0, 1.0); }
        if (vWA.z > 0.004) { cD = twoScale(t_dirt, uv * 1.1, ux * 1.1, uy * 1.1); hD = stands(cD, 0.22) * 0.8; cD = mix(vec3(dot(cD, vec3(0.333))), cD, 0.72) * vec3(0.84, 0.8, 0.72); }
        if (vWA.w > 0.004) { cS = twoScale(t_sand, uv * 0.9, ux * 0.9, uy * 0.9); hS = stands(cS, 0.5) * 0.45; }
        float drift = 0.0;
        if (vWB.x > 0.004) {
          cN = twoScale(t_snow, uv * 0.7, ux * 0.7, uy * 0.7);
          // snow lies in drifts: long soft swells and a finer wind crust on them
          drift = texture2D(t_mix, vWorldP.xz * 0.043 + 0.17).g * 0.65 + texture2D(t_mix, vWorldP.xz * 0.21 + 0.5).r * 0.35;
          hN = 0.38 + drift * 0.34;
          // it buries the fine grain of whatever is under it, so its edge is a soft line and not a scatter of white specks
          float bury = smoothstep(0.02, 0.4, vWB.x) * 0.85;
          hG = mix(hG, 0.42, bury); hD = mix(hD, 0.4, bury); hS = mix(hS, 0.25, bury);
        }
        if (vWB.y > 0.004) { cC = textureGrad(t_char, uv * 1.2, ux * 1.2, uy * 1.2).rgb; hC = stands(cC, 0.06) * 0.6; }
        // a surface only counts as far as it reaches the top of the pile
        vec3 topA = vec3(vWA.x + hG * 0.6, vWA.y + hR * 0.6, vWA.z + hD * 0.6) * step(0.004, vWA.xyz);
        vec3 topB = vec3(vWA.w + hS * 0.6, vWB.x + hN * 0.6, vWB.y + hC * 0.6) * step(0.004, vec3(vWA.w, vWB.xy));
        float crest = max(max(max(topA.x, topA.y), topA.z), max(max(topB.x, topB.y), topB.z)) - 0.22;
        topA = max(topA - crest, 0.0); topB = max(topB - crest, 0.0);
        float pile = topA.x + topA.y + topA.z + topB.x + topB.y + topB.z;
        topA /= pile; topB /= pile;
        // thin snow is not grey: it either covers or it does not, along a line that wanders with the drifts
        float snowOn = smoothstep(0.22, 0.78, topB.y), rest = (1.0 - snowOn) / max(1.0 - topB.y, 0.0001);
        topA *= rest; topB.xz *= rest; topB.y = snowOn;
        vec3 ground = cG * topA.x + cR * topA.y + cD * topA.z + cS * topB.x + cN * topB.y + cC * topB.z;
        terrainRelief = hG * topA.x * 0.3 + rockRelief * topA.y + hD * topA.z * 0.3 + hS * topB.x * 0.2 + hC * topB.z * 0.35;
        terrainRelief += drift * topB.y * 0.55;
        terrainRough = 0.95 - 0.1 * topA.y * (1.0 - moss) - 0.3 * topB.y;
        // a few crystals in every handful face the sun: each is a tiny tilted mirror, gone once it is smaller than a pixel
        if (topB.y > 0.5) {
          vec3 cell = floor(vWorldP * 26.0), rnd = hash3(cell);
          snowGlint = step(0.9, rnd.x) * (topB.y - 0.5) * 2.0 * (1.0 - smoothstep(0.02, 0.07, max(length(wpx), length(wpy))));
          snowTilt = hash3(cell + 7.3) - 0.5;
          terrainRough = mix(terrainRough, 0.16, snowGlint);
        }
        diffuseColor.rgb *= ground;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = reliefNormal(-vViewPosition, normal, terrainRelief, 0.8);
        if (snowGlint > 0.0) normal = normalize(normal + snowTilt * 0.7 * snowGlint);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = terrainRough;`)
  }
  return mat
}

/** Loose stone, cut from the same rock as the cliffs: the layers and moss carry on through it. */
export function stoneMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 })
  mat.onBeforeCompile = (shader: Shader) => {
    Object.assign(shader.uniforms, surfaceUniforms())
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP; varying vec3 vWorldN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>${WORLD_VERTEX}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWorldP; varying vec3 vWorldN; float stoneRelief = 0.0;
        ${ROCK_GLSL}`)
      .replace('#include <map_fragment>', `
        float moss;
        diffuseColor.rgb *= cliffRock(vWorldP, normalize(vWorldN), dFdx(vWorldP), dFdy(vWorldP), stoneRelief, moss);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = reliefNormal(-vViewPosition, normal, stoneRelief, 0.35);`)
  }
  return mat
}
