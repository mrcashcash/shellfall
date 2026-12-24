import * as THREE from 'three'
import { air } from '../effects/puffs'

/**
 * A strip of picture laid along a path that is already known in full. It is built once; where the shell has got to,
 * how the smoke swells, drifts and thins are all worked out from one clock in the shader, so a ribbon costs nothing
 * to keep up to date.
 */
function strip(pts: readonly number[], dt: number): THREE.BufferGeometry {
  const n = pts.length / 3, pos: number[] = [], dir: number[] = [], info: number[] = [], index: number[] = []
  let far = 0
  for (let i = 0; i < n; i++) {
    const j = i * 3, a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3
    const d = new THREE.Vector3(pts[b] - pts[a], pts[b + 1] - pts[a + 1], pts[b + 2] - pts[a + 2]).normalize()
    if (i) far += Math.hypot(pts[j] - pts[j - 3], pts[j + 1] - pts[j - 2], pts[j + 2] - pts[j - 1])
    for (const side of [-1, 1]) {
      pos.push(pts[j], pts[j + 1], pts[j + 2])
      dir.push(d.x, d.y, d.z)
      info.push(i * dt, side, far)
    }
    if (i) { const k = i * 2; index.push(k - 2, k - 1, k, k, k - 1, k + 1) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('along', new THREE.Float32BufferAttribute(dir, 3))
  g.setAttribute('info', new THREE.Float32BufferAttribute(info, 3))
  g.setIndex(index)
  g.userData.length = far
  return g
}

/** turns a point of the path, in view space, into an edge of the strip that faces the camera */
const EDGE = /* glsl */ `
  attribute vec3 along; attribute vec3 info;
  vec4 edge( vec3 p, float width ) {
    vec4 mv = viewMatrix * vec4( p, 1.0 );
    vec3 d = mat3( viewMatrix ) * along;
    // the way the path runs on the screen, which is not quite the way it runs in space
    vec2 s = d.xy * - mv.z + mv.xy * d.z;
    s = length( s ) > 0.001 ? normalize( s ) : vec2( 1.0, 0.0 );
    mv.xy += vec2( - s.y, s.x ) * info.y * width;
    return mv;
  }`

const smokeVertex = /* glsl */ `${EDGE}
  uniform float uNow; uniform vec2 uWind;
  varying float vAge; varying float vSide; varying float vFar;
  #include <fog_pars_vertex>
  void main() {
    float age = max( uNow - info.x, 0.0 );
    vAge = uNow - info.x; vSide = info.y; vFar = info.z;
    vec3 p = position;
    // taken up by the wind the way the loose puffs beside it are
    float hold = ( 1.0 - exp( - 0.8 * age ) ) / 0.8;
    p.xz += uWind * 1.6 * ( age - hold );
    p.y += 0.25 * hold + 0.05 * age * age;
    // it curls as it ages
    p += vec3( sin( info.z * 0.31 + age ), sin( info.z * 0.23 + 1.7 ), cos( info.z * 0.27 - age ) ) * min( age, 2.0 ) * 0.28;
    vec4 mvPosition = viewMatrix * vec4( p, 1.0 );
    // thin at the shell, swelling behind it, and never thinner than the eye can follow
    float width = max( 0.16 + 0.55 * sqrt( age ), - mvPosition.z * 0.0022 );
    mvPosition = edge( p, width );
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`
const smokeFragment = /* glsl */ `
  uniform vec3 uColor, uSun, uSky; uniform float uLife;
  varying float vAge; varying float vSide; varying float vFar;
  #include <common>
  #include <fog_pars_fragment>
  float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float soft( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( hash( i ), hash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( hash( i + vec2( 0.0, 1.0 ) ), hash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }
  void main() {
    // ahead of the shell there is nothing yet
    if ( vAge < 0.0 || vAge > uLife ) discard;
    float rag = soft( vec2( vFar * 0.35, vSide * 1.4 + vAge * 0.5 ) ) * 0.65 + soft( vec2( vFar * 1.1, vSide * 2.6 ) ) * 0.35;
    float edge = 1.0 - smoothstep( 0.25, 1.0, abs( vSide ) + ( rag - 0.5 ) * min( 0.9, vAge * 0.8 ) );
    float fade = 1.0 - vAge / uLife;
    float a = edge * fade * fade * smoothstep( 0.0, 0.06, vAge ) * 0.62 * ( 0.65 + 0.7 * rag );
    gl_FragColor = vec4( ( uSky * 0.6 + uSun * 0.42 ) * mix( vec3( 0.78 ), uColor, 0.22 ), 1.0 );
    #include <fog_fragment>
    // the streak just behind the shell burns in the shell's own colour
    float heat = exp( - vAge * 13.0 ) * ( 1.0 - smoothstep( 0.0, 0.85, abs( vSide ) ) );
    gl_FragColor = vec4( gl_FragColor.rgb * a + uColor * heat * 5.0, a );
  }`

const ghostVertex = /* glsl */ `${EDGE}
  varying float vSide; varying float vFar;
  void main() {
    vSide = info.y; vFar = info.z;
    vec4 mv = viewMatrix * vec4( position, 1.0 );
    gl_Position = projectionMatrix * edge( position, clamp( - mv.z * 0.0024, 0.1, 0.5 ) );
  }`
const ghostFragment = /* glsl */ `
  uniform vec3 uColor; uniform float uTime, uLength;
  varying float vSide; varying float vFar;
  void main() {
    float dash = smoothstep( 0.0, 0.12, abs( fract( vFar / 3.4 ) - 0.5 ) - 0.2 );
    // a glint runs along it now and then, the way the shell went
    float lead = vFar - ( fract( uTime * 0.28 ) * 1.5 - 0.15 ) * uLength;
    float glint = exp( - lead * lead / 60.0 );
    float a = ( 1.0 - smoothstep( 0.45, 1.0, abs( vSide ) ) ) * ( dash * ( 0.42 + 0.3 * vFar / uLength ) + glint * 0.5 ) * smoothstep( 2.0, 9.0, vFar );
    if ( a < 0.01 ) discard;
    gl_FragColor = vec4( uColor * ( 1.0 + glint * 1.4 ), a );
  }`

interface Trail { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; age: number; end: number }

export interface Ribbons {
  /** a shell sets off along this path, or did `age` seconds ago: smoke follows it until some time after it lands */
  launch(pts: readonly number[], dt: number, color: number, age?: number): void
  update(dt: number, wind: { x: number; z: number }): void
  clear(): void
}

/** The smoke that shells draw across the sky. */
export function createRibbons(scene: THREE.Scene, low: boolean): Ribbons {
  const trails: Trail[] = [], most = low ? 5 : 14, life = low ? 1.5 : 2.6
  const wind = { value: new THREE.Vector2() }
  const drop = (i: number) => { const t = trails.splice(i, 1)[0]; scene.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.dispose() }
  return {
    launch(pts, dt, color, age = 0) {
      if (pts.length < 6) return
      if (trails.length >= most) drop(0)
      const material = new THREE.ShaderMaterial({
        vertexShader: smokeVertex, fragmentShader: smokeFragment, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        // smoke covers and heat adds, in one go
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uNow: { value: 0 }, uLife: { value: life }, uColor: { value: new THREE.Color(color) }, uWind: wind, uSun: air.sunCol, uSky: air.skyCol },
      })
      const mesh = new THREE.Mesh(strip(pts, dt), material)
      mesh.frustumCulled = false
      mesh.renderOrder = 5
      // the sea's mirror does without it
      mesh.layers.set(1)
      scene.add(mesh)
      trails.push({ mesh, age, end: (pts.length / 3 - 1) * dt + life })
    },
    update(dt, w) {
      wind.value.set(w.x, w.z)
      for (let i = trails.length - 1; i >= 0; i--) {
        const t = trails[i]
        t.age += dt
        t.mesh.material.uniforms.uNow.value = t.age
        if (t.age > t.end) drop(i)
      }
    },
    clear() { while (trails.length) drop(0) },
  }
}

export interface Ghost {
  /** remember this path as the player's last shot; null forgets it */
  keep(pts: readonly number[] | null): void
  show(on: boolean, time: number): void
}

/** The player's own last shot, drawn in the air while aiming the next one, with a mark where it came down. */
export function createGhost(scene: THREE.Scene): Ghost {
  const material = new THREE.ShaderMaterial({
    vertexShader: ghostVertex, fragmentShader: ghostFragment, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(1.5, 1.55, 1.8) }, uTime: { value: 0 }, uLength: { value: 1 } },
  })
  const line = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(new THREE.BufferGeometry(), material)
  const markMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.55, 1.8), transparent: true, opacity: 0.6, fog: false, depthTest: false, depthWrite: false })
  const mark = new THREE.Group(), wave = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 40).rotateX(-Math.PI / 2), markMaterial.clone())
  mark.add(new THREE.Mesh(new THREE.RingGeometry(1.15, 1.45, 36).rotateX(-Math.PI / 2), markMaterial), new THREE.Mesh(new THREE.CircleGeometry(0.28, 16).rotateX(-Math.PI / 2), markMaterial), wave)
  line.frustumCulled = false
  line.renderOrder = 4
  for (const o of [line, ...mark.children]) o.layers.set(1)
  line.visible = mark.visible = false
  scene.add(line, mark)
  let has = false
  return {
    keep(pts) {
      has = !!pts && pts.length >= 6
      if (!pts || !has) return
      line.geometry.dispose()
      line.geometry = strip(pts, 1)
      material.uniforms.uLength.value = Math.max(1, line.geometry.userData.length as number)
      const n = pts.length
      mark.position.set(pts[n - 3], pts[n - 2] + 0.4, pts[n - 1])
    },
    show(on, time) {
      line.visible = mark.visible = on && has
      if (!line.visible) return
      material.uniforms.uTime.value = time
      // the ring opens as the glint arrives
      const k = (((time * 0.28) % 1) * 1.5 - 1.15) / 0.35
      wave.visible = k > 0 && k < 1
      wave.scale.setScalar(1.4 + Math.max(0, k) * 2.6)
      ;(wave.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - k)
    },
  }
}
