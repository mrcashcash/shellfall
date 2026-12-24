import * as THREE from 'three'
import { Sky } from 'three/addons/objects/Sky.js'
import { Water } from 'three/addons/objects/Water.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { hazeHorizon, installLowMist, type Horizon } from './sky/air'
import { AirPass, type AirLook } from './sky/airPass'
import { createFarLand } from './sky/farLand'
import { createNightSky } from './sky/night'
import { frameReader, levelFor, startLevel } from './sky/quality'
import { createRain } from './sky/rain'
import { createSnow } from './sky/snow'
import { dipAt, onScreen, ringAt } from './show/shock'
import { grain } from './show/setting'
import { grayTexture, normalTexture, tileNoise } from './textures'

export interface Stage {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  /** unit vector pointing at the sun */
  sunDir: THREE.Vector3
  /** phones and small screens get a lighter pipeline */
  low: boolean
  time(): number
  onFrame(fn: (dt: number, time: number) => void): void
  /** a brief white-out, for the biggest blasts */
  flash(strength: number): void
  /** call every frame while a shell is about to land there: the picture streaks toward it, 0 to 1 */
  rush(pos: { x: number; y: number; z: number }, strength: number): void
  /** a blast of radius `r` went off there: its pressure wave bends the picture, and the picture darkens a moment after the flash */
  shock(pos: { x: number; y: number; z: number }, r: number): void
  /** Changes the time of day and weather: an index into MOODS. */
  setMood(index: number): void
  /** Moves the sea to a new height (it eases there). */
  setWater(y: number): void
  /** The ground changed shape: the sea needs to know where its shallows and its shoreline are. */
  shoreline(ground: THREE.Object3D): void
  /** true while the current mood is dark enough for lamps to matter */
  night(): boolean
  /** called when lightning strikes */
  onLightning: (() => void) | null
  dispose(): void
}

/** Height of the sea. Anything dug below it floods. */
export const WATER_Y = 2.6

interface Mood { rain?: boolean; night?: boolean; /** flakes in the air */ snow?: boolean; /** how much of the land lies under snow, 0 to 1 */ frost?: number; lightElev?: number; name: string; elev: number; azim: number; sun: number; power: number; fog: number; haze: number; sky: number; clouds: number; thick: number; rayleigh: number; exposure: number; env: number
  /** the colour of the sea over the shallows, and how much of it shows */
  shoal: number; shoalAmount: number
  /** brightness of the foam */
  foam: number
  /** how far the haze climbs the sky: amount, and how fast it thins */
  horizon: [number, number]
  /** a light from behind whatever the camera looks at: colour and power */
  rim: [number, number]
  air: AirLook }
export const MOODS: Mood[] = [
  { name: 'Golden hour', elev: 15, azim: 228, sun: 0xffd3a6, power: 4.0, fog: 0xd8a983, haze: 0.00095, sky: 0.35, clouds: 0.3, thick: 0.55, rayleigh: 1.6, exposure: 0.72, env: 1.05,
    shoal: 0x33c7b2, shoalAmount: 0.7, foam: 1, horizon: [0.85, 11], rim: [0xffc890, 0.35], air: { shafts: 0.13, clouds: 0.25, wet: 0, contact: 1, glare: 0.08 } },
  { name: 'Midday', elev: 50, azim: 205, sun: 0xfff3dc, power: 5.2, fog: 0xb4cde0, haze: 0.0009, sky: 0.45, clouds: 0.22, thick: 0.5, rayleigh: 1.1, exposure: 0.62, env: 0.75,
    shoal: 0x33c7b2, shoalAmount: 0.75, foam: 1, horizon: [0.8, 12], rim: [0xffffff, 0], air: { shafts: 0.1, clouds: 0.65, wet: 0, contact: 1, glare: 0.05 } },
  { name: 'Dusk', elev: 5, azim: 252, sun: 0xff9460, power: 3.2, fog: 0xcf8f78, haze: 0.0014, sky: 0.6, clouds: 0.45, thick: 0.6, rayleigh: 2.6, exposure: 0.9, env: 2.4,
    shoal: 0x5a9c96, shoalAmount: 0.6, foam: 0.8, horizon: [0.8, 9], rim: [0xff9a70, 0.5], air: { shafts: 0.42, clouds: 0, wet: 0, contact: 1, glare: 0.17 } },
  { name: 'Storm', rain: true, elev: 34, azim: 140, sun: 0xc3cad6, power: 1.2, fog: 0x7f8892, haze: 0.0026, sky: 0.7, clouds: 0.92, thick: 0.95, rayleigh: 1.0, exposure: 0.78, env: 1.25,
    shoal: 0x6d8f8c, shoalAmount: 0.55, foam: 0.8, horizon: [1, 6], rim: [0xffffff, 0], air: { shafts: 0.7, clouds: 0.45, wet: 1, contact: 1, glare: 0.05 } },
  { name: 'Night', night: true, elev: -7, lightElev: 15, azim: 30, sun: 0xa9bcff, power: 3.4, fog: 0x141f36, haze: 0.0014, sky: 1.0, clouds: 0.18, thick: 0.5, rayleigh: 0.6, exposure: 1.1, env: 3.2,
    shoal: 0x2f6f86, shoalAmount: 0.4, foam: 0.45, horizon: [0.9, 9], rim: [0x9db8ff, 0.9], air: { shafts: 0.22, clouds: 0, wet: 0, contact: 1, glare: 0.015 } },
  { name: 'Fog', elev: 32, azim: 200, sun: 0xdfe3e6, power: 1.5, fog: 0xb4bbc0, haze: 0.005, sky: 0.6, clouds: 0.85, thick: 0.9, rayleigh: 1.0, exposure: 0.7, env: 1.4,
    shoal: 0x8fa9a6, shoalAmount: 0.5, foam: 0.8, horizon: [1, 2.5], rim: [0xffffff, 0], air: { shafts: 0.3, clouds: 0.2, wet: 0.35, contact: 1, glare: 0 } },
  { name: 'Snow', snow: true, frost: 1, elev: 24, azim: 190, sun: 0xe6ecf5, power: 2.2, fog: 0xc3ccd6, haze: 0.0024, sky: 0.7, clouds: 0.8, thick: 0.85, rayleigh: 1.0, exposure: 0.62, env: 1.2,
    shoal: 0x7f9aa0, shoalAmount: 0.5, foam: 0.9, horizon: [1, 4], rim: [0xffffff, 0], air: { shafts: 0.2, clouds: 0.2, wet: 0, contact: 1, glare: 0.02 } },
  { name: 'Red dawn', elev: 7, azim: 110, sun: 0xff7c52, power: 4.4, fog: 0xc98a72, haze: 0.0013, sky: 0.75, clouds: 0.42, thick: 0.6, rayleigh: 3.2, exposure: 1.1, env: 3.0,
    shoal: 0x6a8a8c, shoalAmount: 0.5, foam: 0.75, horizon: [0.85, 8], rim: [0xff8a6a, 0.5], air: { shafts: 0.4, clouds: 0, wet: 0, contact: 1, glare: 0.15 } },
]

const Grade = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, uAspect: { value: 1 }, uDip: { value: 0 }, uGrain: { value: 1 }, uDrops: { value: 0 }, uRush: { value: new THREE.Vector3() }, uTexel: { value: new THREE.Vector2() }, uSharp: { value: 0 }, uWave: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float time, uAspect, uDip, uGrain, uDrops, uSharp; uniform vec2 uTexel; uniform vec3 uRush; uniform vec4 uWave[3]; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    // rain on the glass: each drop is a small lens that shows what is behind it upside down, lives a few seconds and creeps down
    vec2 drops(vec2 at) {
      vec2 off = vec2(0.0);
      for (int l = 0; l < 2; l++) {
        float sc = l == 0 ? 5.0 : 9.0, shift = float(l) * 17.0;
        vec2 g = vec2(at.x * uAspect, at.y) * sc, cell = floor(g);
        float seed = hash(cell + shift), beat = time * (0.1 + seed * 0.12) + seed * 7.0, life = fract(beat);
        cell += floor(beat) * 0.37;
        if (hash(cell + shift + 1.3) > 0.3) continue;
        vec2 mid = vec2(0.25 + 0.5 * hash(cell + 3.1), 0.35 + 0.4 * hash(cell + 9.7) - life * life * 0.12);
        vec2 d = fract(g) - mid;
        float r = 0.07 + 0.1 * hash(cell + 5.3);
        off -= d / sc * smoothstep(r, r * 0.15, length(d * vec2(1.0, 0.85))) * smoothstep(0.0, 0.04, life) * smoothstep(1.0, 0.75, life) * 1.7;
      }
      return off;
    }
    void main() {
      vec2 uv = vUv;
      if (uDrops > 0.0) uv += drops(vUv) * uDrops;
      // the pressure wave of a blast bends what is seen through it: squeezed at its front, thin behind
      for (int i = 0; i < 3; i++) {
        vec4 w = uWave[i];
        if (w.w <= 0.0) continue;
        vec2 d = (vUv - w.xy) * vec2(uAspect, 1.0);
        float far = length(d), off = (far - w.z) / (0.015 + w.z * 0.16);
        uv -= d / max(far, 0.0001) / vec2(uAspect, 1.0) * off * exp(-off * off * 2.0) * w.w * clamp(w.z * 0.3, 0.004, 0.03);
      }
      vec4 c = texture2D(tDiffuse, uv);
      // smoothing the stair-steps away softens everything a little: give fine detail its edge back, without ringing round bright things
      if (uSharp > 0.0) {
        vec3 a = texture2D(tDiffuse, uv + vec2(uTexel.x, 0.0)).rgb, b = texture2D(tDiffuse, uv - vec2(uTexel.x, 0.0)).rgb;
        vec3 d = texture2D(tDiffuse, uv + vec2(0.0, uTexel.y)).rgb, e = texture2D(tDiffuse, uv - vec2(0.0, uTexel.y)).rgb;
        vec3 lo = min(c.rgb, min(min(a, b), min(d, e))), hi = max(c.rgb, max(max(a, b), max(d, e)));
        c.rgb = clamp(c.rgb + (c.rgb * 4.0 - a - b - d - e) * uSharp, lo, hi);
      }
      // in a shell's last moment the picture streaks toward it
      if (uRush.z > 0.0) {
        vec2 to = uRush.xy - uv;
        float k = uRush.z * 0.07 * smoothstep(0.08, 0.6, length(to * vec2(uAspect, 1.0)));
        for (int i = 1; i < 6; i++) c += texture2D(tDiffuse, uv + to * k * float(i) / 5.0);
        c /= 6.0;
      }
      vec2 p = vUv - 0.5;
      c.rgb *= mix(1.0, mix(0.66, 1.0, smoothstep(0.82, 0.28, length(p * vec2(1.0, 0.86)))), uGrain);
      c.rgb *= 1.0 - uDip;
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, 1.12);
      c.rgb = mix(c.rgb, c.rgb * c.rgb * (3.0 - 2.0 * c.rgb), 0.22);
      float n = fract(sin(dot(vUv * vec2(1731.0, 977.0) + time, vec2(12.9898, 78.233))) * 43758.5453);
      c.rgb += (n - 0.5) * 0.02 * uGrain;
      gl_FragColor = c;
    }`,
}

/** half the width of the square of ground the sea can see beneath itself */
const GROUND_SPAN = 620

/** Renderer, physically based sky with clouds, sun, reflections, sea, weather and the post-processing chain. */
export function createStage(canvas: HTMLCanvasElement): Stage {
  // the player's own choice wins; otherwise phones and small windows get the lighter picture
  // `?quality=low|normal|high|auto` on the address shows one without touching the stored choice
  const wish = new URLSearchParams(location.search).get('quality') ?? localStorage.getItem('shellfall.quality')
  const small = matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 600
  const level = startLevel(wish, localStorage.getItem('shellfall.measured'), small), low = level === 'low', ultra = level === 'ultra'
  installLowMist(WATER_Y)
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  // the fullest picture is drawn larger than the screen and brought down, which steadies every thin edge and far texture
  renderer.setPixelRatio(ultra ? Math.min(Math.max(window.devicePixelRatio, 1) * 1.5, 2.5) : Math.min(window.devicePixelRatio, low ? 1.5 : level === 'high' ? 2 : 1.5))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.72

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 9000)
  camera.position.set(120, 90, 120)

  const sunDir = new THREE.Vector3()
  // the sky model is far brighter than the land it lights; bring it into the same range
  const dim = (m: THREE.ShaderMaterial, gain: number) => { m.fragmentShader = m.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );', `gl_FragColor = vec4( min( texColor * ${gain.toFixed(3)}, vec3( 4.0 ) ), 1.0 );`) }
  const sky = new Sky()
  dim(sky.material, 0.3)
  const horizon: Horizon = { color: { value: new THREE.Color() }, amount: { value: 0.8 }, reach: { value: 10 } }
  hazeHorizon(sky.material, horizon)
  sky.scale.setScalar(5000)
  const su = sky.material.uniforms
  su.mieCoefficient.value = 0.012
  su.mieDirectionalG.value = 0.82
  su.cloudElevation.value = 0.55
  scene.add(sky)

  // what the sky looks like becomes the light everything reflects
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  const envSky = new Sky()
  dim(envSky.material, 0.3)
  envSky.scale.setScalar(5000)
  envSky.material.uniforms.mieCoefficient.value = 0.012
  envSky.material.uniforms.showSunDisc.value = 0
  envScene.add(envSky)
  let env: THREE.WebGLRenderTarget | null = null

  const fog = new THREE.FogExp2(0xc9a98f, 0.00115)
  scene.fog = fog

  const sun = new THREE.DirectionalLight(0xffd3a6, 3.0)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(low ? 2048 : 4096)
  const sc = sun.shadow.camera
  sc.left = -200; sc.right = 200; sc.top = 200; sc.bottom = -200; sc.near = 20; sc.far = 900
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.5
  sun.shadow.radius = 2.5
  scene.add(sun)
  const skylight = new THREE.HemisphereLight(0xbfd4ff, 0x4a3a2a, 0.35)
  scene.add(skylight)

  // edges lit from behind, so shapes stand out against the dark; it turns with the camera
  const rim = new THREE.DirectionalLight(0xffffff, 0)
  if (!low) scene.add(rim, rim.target)

  const soft = grayTexture(tileNoise(256, 41, [[4, 1], [8, 0.6], [16, 0.35], [32, 0.2]]), 256, 0, 1)
  // a picture of the land's heights seen from straight above, for the sea, the rain and the wet ground to read
  const groundMap = new THREE.WebGLRenderTarget(low ? 256 : 768, low ? 256 : 768, { type: THREE.HalfFloatType, depthBuffer: true })
  const seaY = { value: WATER_Y }
  const rain = createRain(low, groundMap.texture, GROUND_SPAN, seaY)
  scene.add(...rain.parts)
  const snow = createSnow(low)
  scene.add(snow.points)
  const nightSky = createNightSky(low)
  scene.add(nightSky.group)
  const farLand = createFarLand(WATER_Y, low)
  scene.add(farLand.mesh)
  // the sea's mirror only sees layer 0
  camera.layers.enable(1)
  for (const o of [...rain.parts, snow.points, nightSky.stars, farLand.mesh]) o.layers.set(1)

  let baseSun = 3, bolt = 0, nextBolt = 6
  let mood = -1
  const look: AirLook = { shafts: 0, clouds: 0, wet: 0, contact: 1, glare: 0 }
  const shoal = { value: new THREE.Color() }, shoalAmount = { value: 0.7 }, foamLight = { value: 1 }
  let seaSun: { dir: THREE.Vector3; color: THREE.Color } | null = null
  const setMood = (index: number) => {
    const i = ((index % MOODS.length) + MOODS.length) % MOODS.length
    if (i === mood) return
    mood = i
    const m = MOODS[i]
    sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - m.elev), THREE.MathUtils.degToRad(m.azim))
    for (const u of [su, envSky.material.uniforms]) {
      u.sunPosition.value.copy(sunDir)
      u.rayleigh.value = m.rayleigh
      u.cloudDensity.value = m.thick
    }
    su.cloudCoverage.value = m.clouds
    envSky.material.uniforms.cloudCoverage.value = Math.min(1, m.clouds + 0.12)
    const next = pmrem.fromScene(envScene, 0, 1, 6000)
    scene.environment = next.texture
    scene.environmentIntensity = m.env
    env?.dispose()
    env = next
    fog.color.set(m.fog)
    fog.density = m.haze
    sun.color.set(m.sun)
    sun.intensity = m.power
    // at night the sun is under the horizon and the moon does the lighting
    sun.position.setFromSphericalCoords(420, THREE.MathUtils.degToRad(90 - (m.lightElev ?? m.elev)), THREE.MathUtils.degToRad(m.azim))
    baseSun = m.power
    skylight.intensity = m.sky
    rain.show(!!m.rain)
    snow.show(!!m.snow)
    nightSky.group.visible = !!m.night
    nightSky.aim(sun.position.clone().normalize())
    farLand.light(sun.position.clone().normalize(), sun.color.clone().multiplyScalar(m.power / Math.PI), new THREE.Color(m.fog).multiplyScalar(0.55))
    horizon.color.value.set(m.fog)
    horizon.amount.value = m.horizon[0]
    horizon.reach.value = m.horizon[1]
    rim.color.set(m.rim[0])
    rim.intensity = m.rim[1]
    shoal.value.set(m.shoal)
    shoalAmount.value = m.shoalAmount
    foamLight.value = m.foam
    Object.assign(look, m.air)
    renderer.toneMappingExposure = m.exposure
    if (seaSun) { seaSun.dir.copy(sun.position).normalize(); seaSun.color.set(m.sun) }
  }

  const groundCam = new THREE.OrthographicCamera(-GROUND_SPAN, GROUND_SPAN, GROUND_SPAN, -GROUND_SPAN, 1, 2000)
  groundCam.position.set(0, 900, 0)
  groundCam.up.set(0, 0, -1)
  groundCam.lookAt(0, 0, 0)
  groundCam.layers.enable(1)
  const heightMat = new THREE.ShaderMaterial({
    vertexShader: 'varying float h; void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); h = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'varying float h; void main() { gl_FragColor = vec4( ( h + 40.0 ) / 100.0, 0.0, 0.0, 1.0 ); }',
  })
  const ripples = normalTexture(tileNoise(256, 5, [[4, 1], [8, 0.7], [16, 0.5], [32, 0.3]]), 256, 3)
  let water: THREE.Mesh
  let waterTime: { value: number } | null = null
  if (low) {
    ripples.repeat.set(160, 160)
    const plain = new THREE.MeshStandardMaterial({ color: 0x0c3b46, roughness: 0.12, metalness: 0.7, normalMap: ripples, normalScale: new THREE.Vector2(0.5, 0.5) })
    // the light sea still knows its shallows and its shoreline, from the same picture of the land's heights: two more reads a pixel
    plain.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { tGround: { value: groundMap.texture }, seaY, shoal, shoalAmount, foamLight })
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSeaW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeaW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;')
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSeaW; uniform sampler2D tGround; uniform float seaY, shoalAmount, foamLight; uniform vec3 shoal; float seaShallow;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 guv = vec2( vSeaW.x, - vSeaW.z ) / ${(GROUND_SPAN * 2).toFixed(1)} + 0.5;
          float onMap = step( 0.0, guv.x ) * step( guv.x, 1.0 ) * step( 0.0, guv.y ) * step( guv.y, 1.0 );
          float depth = mix( 40.0, seaY - ( texture2D( tGround, guv ).r * 100.0 - 40.0 ), onMap );
          seaShallow = ( 1.0 - smoothstep( 0.0, 8.0, depth ) ) * shoalAmount;
          diffuseColor.rgb = mix( diffuseColor.rgb, shoal * 0.55, seaShallow );
          float foam = ( 1.0 - smoothstep( 0.25, 1.4 + 0.35 * sin( vSeaW.x * 0.11 + vSeaW.z * 0.14 ), depth ) ) * onMap;
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.85, 0.9, 0.92 ) * foamLight, foam * 0.85 );
          seaShallow = max( seaShallow, foam );`)
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - seaShallow * 0.85;')
    }
    water = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), plain)
  } else {
    const w = new Water(new THREE.PlaneGeometry(8000, 8000), {
      textureWidth: ultra ? 2048 : 1024, textureHeight: ultra ? 2048 : 1024, waterNormals: ripples, sunDirection: new THREE.Vector3(0, 1, 0), sunColor: 0xffe2b8,
      waterColor: 0x0d4a5c, distortionScale: 2.2, fog: true,
    })
    w.material.uniforms.size.value = 0.035
    seaSun = { dir: w.material.uniforms.sunDirection.value, color: w.material.uniforms.sunColor.value }
    waterTime = w.material.uniforms.time
    water = w
    // The sea knows the ground beneath it from a picture of the land's heights taken from above:
    // pale and green over the shallows, deep further out, and a line of foam breathing along the shore.
    w.material.uniforms.tGround = { value: groundMap.texture }
    Object.assign(w.material.uniforms, { seaY, shoal, shoalAmount, foamLight, tSoft: { value: soft } })
    w.material.fragmentShader = w.material.fragmentShader
      .replace('uniform float alpha;', 'uniform float alpha; uniform sampler2D tGround; uniform float seaY; uniform vec3 shoal; uniform float shoalAmount; uniform float foamLight; uniform sampler2D tSoft;')
      .replace('gl_FragColor = vec4( outgoingLight, alpha );', `
        vec2 guv = vec2( worldPosition.x, - worldPosition.z ) / ${(GROUND_SPAN * 2).toFixed(1)} + 0.5;
        float onMap = step( 0.0, guv.x ) * step( guv.x, 1.0 ) * step( 0.0, guv.y ) * step( guv.y, 1.0 );
        float depth = mix( 40.0, seaY - ( texture2D( tGround, guv ).r * 100.0 - 40.0 ), onMap );
        float shallow = 1.0 - smoothstep( 0.0, 9.0, depth );
        float lum = dot( outgoingLight, vec3( 0.3, 0.55, 0.15 ) );
        vec3 sea = mix( outgoingLight, mix( outgoingLight, shoal * ( 0.3 * foamLight + lum * 1.6 ), shoalAmount ), shallow );
        float chop = getNoise( worldPosition.xz * size * 9.0 ).x;
        // foam breaks up into patches and wanders off the line of equal depth, or it would read as a road round the island
        float rag = texture2D( tSoft, worldPosition.xz * 0.011 + time * 0.004 ).r, lace = texture2D( tSoft, worldPosition.xz * 0.065 - time * 0.01 ).r;
        depth += ( rag - 0.5 ) * 2.4 * smoothstep( 0.3, 1.6, depth );
        // over nearly level sand a band of depths is very wide: stretch it by the slope, so the surf keeps its width instead of whitening whole lagoons
        vec2 st = vec2( 0.005, 0.0 );
        float slope = length( vec2( texture2D( tGround, guv + st.xy ).r - texture2D( tGround, guv - st.xy ).r, texture2D( tGround, guv + st.yx ).r - texture2D( tGround, guv - st.yx ).r ) ) * ${(100 / (GROUND_SPAN * 2 * 0.01)).toFixed(3)};
        depth *= max( 1.0, 0.25 / max( slope, 0.02 ) );
        float swell = sin( depth * 2.6 - time * 1.4 + chop * 3.0 ) * 0.5 + 0.5;
        float foam = ( 1.0 - smoothstep( 0.3, 1.1 + chop * 0.4, depth ) ) + ( 1.0 - smoothstep( 0.6, 3.4, depth ) ) * smoothstep( 0.62, 0.95, swell ) * smoothstep( 0.42, 0.62, rag * 0.45 + lace * 0.55 );
        sea = mix( sea, vec3( 0.92, 0.96, 0.97 ) * ( 0.5 * foamLight + lum * 1.2 ), clamp( foam, 0.0, 1.0 ) * 0.92 * onMap );
        gl_FragColor = vec4( sea, alpha );`)
  }
  setMood(0)
  water.rotation.x = -Math.PI / 2
  water.position.y = WATER_Y
  scene.add(water)

  const size = new THREE.Vector2(1, 1)
  // the air pass does its own smoothing of edges, so on fuller settings the chain itself needs no samples
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: low ? 2 : 0 })
  const composer = new EffectComposer(renderer, target)
  const air = low ? null : new AirPass({ scene, camera, sun, fog, noise: soft, ground: groundMap.texture, span: GROUND_SPAN, seaY, fine: level === 'high' || ultra })
  if (air) air.look = look
  composer.addPass(air ?? new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(size, 0.4, 0.6, 2.6)
  if (!low) composer.addPass(bloom)
  composer.addPass(new OutputPass())
  // a last look for stair-steps, before the grain goes on
  if (!low) composer.addPass(new FXAAPass())
  const grade = new ShaderPass(Grade)
  grade.uniforms.uSharp.value = low ? 0 : 0.14
  composer.addPass(grade)

  const veil = document.createElement('div')
  veil.style.cssText = 'position:fixed;inset:0;background:#fff7e6;opacity:0;pointer-events:none;z-index:1'
  canvas.after(veil)
  let veilLevel = 0

  const frames: ((dt: number, time: number) => void)[] = []
  let time = 0, last = performance.now(), raf = 0, alive = true

  const resize = () => {
    const w = canvas.clientWidth || window.innerWidth, hgt = canvas.clientHeight || window.innerHeight
    renderer.setSize(w, hgt, false)
    composer.setPixelRatio(renderer.getPixelRatio())
    composer.setSize(w, hgt)
    const ratio = renderer.getPixelRatio()
    grade.uniforms.uTexel.value.set(1 / (w * ratio), 1 / (hgt * ratio))
    camera.aspect = w / hgt
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)
  resize()

  // left to itself, the picture is fitted to the machine: two seconds of frames decide this visit's extras and the next visit's level
  const reader = wish === null || wish === 'auto' ? frameReader() : null
  const measure = (seconds: number) => {
    const fps = document.hidden ? null : reader?.(seconds)
    if (!fps || low) return
    const next = levelFor(level, fps)
    localStorage.setItem('shellfall.measured', next)
    if (next === 'low' && air) { air.full = false; renderer.setPixelRatio(1); resize() }
  }

  const waves: { pos: THREE.Vector3; r: number; age: number }[] = []
  const clip = new THREE.Vector4(), rushAtPos = new THREE.Vector3()
  let rushing = 0
  const bend = (dt: number) => {
    const u = grade.uniforms, slots = u.uWave.value as THREE.Vector4[]
    let dip = 0
    for (let i = waves.length - 1; i >= 0; i--) if ((waves[i].age += dt) >= 1.5) waves.splice(i, 1)
    for (let i = 0; i < slots.length; i++) {
      const w = waves[i], ring = w && ringAt(w.age, w.r)
      const at = ring && onScreen(clip.set(w.pos.x, w.pos.y, w.pos.z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix), ring.radius, camera.projectionMatrix.elements[5])
      if (at) slots[i].set(at.x, at.y, at.radius, ring.strength)
      else slots[i].w = 0
      // a blast far off does not close the eye
      if (w) dip = Math.max(dip, dipAt(w.age, w.r) * Math.min(1, (w.r * 7) / Math.max(1, camera.position.distanceTo(w.pos))))
    }
    u.uDip.value = dip
    // asked for again every frame it is wanted, so it ends by itself
    const to = rushing > 0 ? onScreen(clip.set(rushAtPos.x, rushAtPos.y, rushAtPos.z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix), 1, 1) : null
    ;(u.uRush.value as THREE.Vector3).set(to?.x ?? 0.5, to?.y ?? 0.5, to ? rushing : 0)
    rushing = 0
    const wet = !low && !!MOODS[Math.max(0, mood)].rain ? 1 : 0
    u.uDrops.value += (wet - u.uDrops.value) * (1 - Math.exp(-dt * 0.8))
    if (u.uDrops.value < 0.01 && !wet) u.uDrops.value = 0
    u.uAspect.value = camera.aspect
    u.uGrain.value = grain.on() ? 1 : 0
  }
  const ahead = new THREE.Vector3()
  const loop = (now: number) => {
    if (!alive) return
    raf = requestAnimationFrame(loop)
    measure((now - last) / 1000)
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    time += dt
    for (const fn of frames) fn(dt, time)
    sky.position.copy(camera.position)
    if (nightSky.group.visible) nightSky.update(time, camera)
    if (rim.intensity > 0) {
      camera.getWorldDirection(ahead).setY(0).normalize()
      rim.target.position.copy(camera.position)
      rim.position.copy(camera.position).addScaledVector(ahead, 100).setY(camera.position.y + 22)
    }
    if (air) air.time = time
    water.position.y += (seaLevel - water.position.y) * (1 - Math.exp(-dt * 0.9))
    seaY.value = water.position.y
    if (snow.points.visible) snow.update(time, camera)
    if (MOODS[Math.max(0, mood)].rain) {
      rain.update(time, camera)
      nextBolt -= dt
      if (nextBolt <= 0) {
        nextBolt = 5 + Math.random() * 11
        bolt = 1
        veilLevel = Math.max(veilLevel, 0.32)
        stage.onLightning?.()
      }
    }
    if (bolt > 0.01) { bolt *= Math.exp(-dt * 9); sun.intensity = baseSun + bolt * 9 } else if (bolt !== 0) { bolt = 0; sun.intensity = baseSun }
    su.time.value = time * 12
    if (waterTime) waterTime.value = time * 0.5
    else ripples.offset.set(time * 0.004, time * 0.0025)
    grade.uniforms.time.value = time % 10
    bend(dt)
    if (veilLevel > 0.002) {
      veilLevel *= Math.exp(-dt * 2.6)
      veil.style.opacity = String(Math.min(0.95, veilLevel))
    } else if (veilLevel !== 0) { veilLevel = 0; veil.style.opacity = '0' }
    composer.render(dt)
  }
  raf = requestAnimationFrame(loop)

  let seaLevel = WATER_Y
  const stage: Stage = {
    renderer, scene, camera, sunDir, low,
    time: () => time,
    onFrame: fn => { frames.push(fn) },
    flash: strength => { veilLevel = Math.max(veilLevel, strength) },
    rush: (pos, strength) => { rushAtPos.set(pos.x, pos.y, pos.z); rushing = Math.max(rushing, strength) },
    shock: (pos, r) => {
      if (r < 4) return
      if (waves.length >= 3) waves.shift()
      waves.push({ pos: new THREE.Vector3(pos.x, pos.y, pos.z), r, age: 0 })
    },
    setMood,
    setWater: y => { seaLevel = y },
    shoreline: ground => {
      const parent = ground.parent, was = renderer.getRenderTarget(), clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha()
      // drawn alone, in a scene of its own, with every surface painted by its height
      const only = new THREE.Scene()
      only.overrideMaterial = heightMat
      only.add(ground, farLand.mesh)
      renderer.setRenderTarget(groundMap)
      renderer.setClearColor(0x000000, 1)
      renderer.clear()
      renderer.render(only, groundCam)
      renderer.setRenderTarget(was)
      renderer.setClearColor(clear, alpha)
      if (parent) parent.add(ground)
      scene.add(farLand.mesh)
    },
    night: () => !!MOODS[Math.max(0, mood)].night,
    onLightning: null,
    dispose: () => { alive = false; cancelAnimationFrame(raf); window.removeEventListener('resize', resize); air?.dispose(); renderer.dispose() },
  }
  return stage
}
