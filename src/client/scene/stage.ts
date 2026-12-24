import * as THREE from 'three'
import { Sky } from 'three/addons/objects/Sky.js'
import { Water } from 'three/addons/objects/Water.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { normalTexture, tileNoise } from './textures'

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
  /** Changes the time of day and weather: 0 golden hour, 1 midday, 2 dusk, 3 overcast. */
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

interface Mood { rain?: boolean; night?: boolean; lightElev?: number; name: string; elev: number; azim: number; sun: number; power: number; fog: number; haze: number; sky: number; clouds: number; thick: number; rayleigh: number; exposure: number; env: number }
export const MOODS: Mood[] = [
  { name: 'Golden hour', elev: 15, azim: 228, sun: 0xffd3a6, power: 3.0, fog: 0xc9a98f, haze: 0.00115, sky: 0.35, clouds: 0.3, thick: 0.55, rayleigh: 1.6, exposure: 0.72, env: 1.5 },
  { name: 'Midday', elev: 50, azim: 205, sun: 0xfff3dc, power: 3.3, fog: 0xb4cde0, haze: 0.0009, sky: 0.45, clouds: 0.22, thick: 0.5, rayleigh: 1.1, exposure: 0.62, env: 1.3 },
  { name: 'Dusk', elev: 5, azim: 252, sun: 0xff9460, power: 2.5, fog: 0xcf8f78, haze: 0.0014, sky: 0.3, clouds: 0.45, thick: 0.6, rayleigh: 2.6, exposure: 0.82, env: 1.7 },
  { name: 'Storm', rain: true, elev: 34, azim: 140, sun: 0xc3cad6, power: 1.2, fog: 0x7f8892, haze: 0.0026, sky: 0.7, clouds: 0.92, thick: 0.95, rayleigh: 1.0, exposure: 0.78, env: 1.5 },
  { name: 'Night', night: true, elev: -7, lightElev: 38, azim: 30, sun: 0xa9bcff, power: 1.7, fog: 0x0e1626, haze: 0.0014, sky: 0.55, clouds: 0.18, thick: 0.5, rayleigh: 0.6, exposure: 1.05, env: 2.6 },
  { name: 'Fog', elev: 32, azim: 200, sun: 0xdfe3e6, power: 1.5, fog: 0xb4bbc0, haze: 0.0075, sky: 0.6, clouds: 0.85, thick: 0.9, rayleigh: 1.0, exposure: 0.7, env: 1.4 },
]

const Grade = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 p = vUv - 0.5;
      c.rgb *= mix(0.66, 1.0, smoothstep(0.82, 0.28, length(p * vec2(1.0, 0.86))));
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, 1.12);
      c.rgb = mix(c.rgb, c.rgb * c.rgb * (3.0 - 2.0 * c.rgb), 0.22);
      float n = fract(sin(dot(vUv * vec2(1731.0, 977.0) + time, vec2(12.9898, 78.233))) * 43758.5453);
      c.rgb += (n - 0.5) * 0.02;
      gl_FragColor = c;
    }`,
}

/** Renderer, physically based sky with clouds, sun, reflections, sea and the post-processing chain. */
/** half the width of the square of ground the sea can see beneath itself */
const GROUND_SPAN = 620

export function createStage(canvas: HTMLCanvasElement): Stage {
  // the player's own choice wins; otherwise phones and small windows get the lighter picture
  const wish = localStorage.getItem('shellfall.quality')
  const low = wish === 'low' || (wish !== 'high' && (matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 600))
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, low ? 1.5 : 2))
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

  // rain: streaks in a box that travels with the camera
  const DROPS = low ? 1200 : 3200, RAIN_BOX = 110
  const seeds = new Float32Array(DROPS * 6), ends = new Float32Array(DROPS * 2)
  for (let i = 0; i < DROPS; i++) {
    const x = Math.random(), y = Math.random(), z = Math.random()
    seeds.set([x, y, z, x, y, z], i * 6)
    ends.set([0, 1], i * 2)
  }
  const rainGeo = new THREE.BufferGeometry()
  rainGeo.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
  rainGeo.setAttribute('tail', new THREE.BufferAttribute(ends, 1))
  const rainMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: RAIN_BOX } },
    vertexShader: /* glsl */ `
      uniform float uTime; uniform vec3 uCam; uniform float uBox; attribute float tail; varying float vA;
      void main() {
        vec3 fall = vec3(9.0, -78.0, 5.0);
        vec3 p = mod(position * uBox + fall * uTime - uCam, uBox) - uBox * 0.5 + uCam;
        p -= normalize(fall) * tail * 2.2;
        vA = 1.0 - tail;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `varying float vA; void main() { gl_FragColor = vec4(vec3(1.4, 1.5, 1.7), 0.10 + 0.22 * vA); }`,
    transparent: true, depthWrite: false,
  })
  const rain = new THREE.LineSegments(rainGeo, rainMat)
  rain.frustumCulled = false
  rain.visible = false
  rain.renderOrder = 4
  scene.add(rain)

  const starPos = new Float32Array(1400 * 3)
  for (let i = 0; i < 1400; i++) {
    const a = Math.random() * Math.PI * 2, y = Math.random() * 0.95 + 0.05, r = Math.sqrt(1 - y * y)
    starPos.set([Math.cos(a) * r * 4200, y * 4200, Math.sin(a) * r * 4200], i * 3)
  }
  const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(starPos, 3)),
    new THREE.PointsMaterial({ color: new THREE.Color(2.2, 2.3, 2.8), size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.9, depthWrite: false }))
  stars.frustumCulled = false
  stars.visible = false
  scene.add(stars)

  let baseSun = 3, bolt = 0, nextBolt = 6
  let mood = -1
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
    rain.visible = !!m.rain
    stars.visible = !!m.night
    renderer.toneMappingExposure = m.exposure
    if (seaSun) { seaSun.dir.copy(sun.position).normalize(); seaSun.color.set(m.sun) }
  }

  // a picture of the land's heights seen from straight above, for the sea to read
  const groundMap = new THREE.WebGLRenderTarget(low ? 4 : 768, low ? 4 : 768, { type: THREE.HalfFloatType, depthBuffer: true })
  const groundCam = new THREE.OrthographicCamera(-GROUND_SPAN, GROUND_SPAN, GROUND_SPAN, -GROUND_SPAN, 1, 2000)
  groundCam.position.set(0, 900, 0)
  groundCam.up.set(0, 0, -1)
  groundCam.lookAt(0, 0, 0)
  const heightMat = new THREE.ShaderMaterial({
    vertexShader: 'varying float h; void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); h = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'varying float h; void main() { gl_FragColor = vec4( ( h + 40.0 ) / 100.0, 0.0, 0.0, 1.0 ); }',
  })
  const seaY = { value: WATER_Y }
  const ripples = normalTexture(tileNoise(256, 5, [[4, 1], [8, 0.7], [16, 0.5], [32, 0.3]]), 256, 3)
  let water: THREE.Mesh
  let waterTime: { value: number } | null = null
  if (low) {
    ripples.repeat.set(160, 160)
    water = new THREE.Mesh(
      new THREE.PlaneGeometry(8000, 8000),
      new THREE.MeshStandardMaterial({ color: 0x0c3b46, roughness: 0.12, metalness: 0.7, normalMap: ripples, normalScale: new THREE.Vector2(0.5, 0.5) }),
    )
  } else {
    const w = new Water(new THREE.PlaneGeometry(8000, 8000), {
      textureWidth: 1024, textureHeight: 1024, waterNormals: ripples, sunDirection: new THREE.Vector3(0, 1, 0), sunColor: 0xffe2b8,
      waterColor: 0x0d4a5c, distortionScale: 2.2, fog: true,
    })
    w.material.uniforms.size.value = 0.035
    seaSun = { dir: w.material.uniforms.sunDirection.value, color: w.material.uniforms.sunColor.value }
    waterTime = w.material.uniforms.time
    water = w
    // The sea knows the ground beneath it from a picture of the land's heights taken from above:
    // pale and green over the shallows, deep further out, and a line of foam breathing along the shore.
    w.material.uniforms.tGround = { value: groundMap.texture }
    w.material.uniforms.seaY = seaY
    w.material.fragmentShader = w.material.fragmentShader
      .replace('uniform float alpha;', 'uniform float alpha; uniform sampler2D tGround; uniform float seaY;')
      .replace('gl_FragColor = vec4( outgoingLight, alpha );', `
        vec2 guv = vec2( worldPosition.x, - worldPosition.z ) / ${(GROUND_SPAN * 2).toFixed(1)} + 0.5;
        float onMap = step( 0.0, guv.x ) * step( guv.x, 1.0 ) * step( 0.0, guv.y ) * step( guv.y, 1.0 );
        float depth = mix( 40.0, seaY - ( texture2D( tGround, guv ).r * 100.0 - 40.0 ), onMap );
        float shallow = 1.0 - smoothstep( 0.0, 9.0, depth );
        float lum = dot( outgoingLight, vec3( 0.3, 0.55, 0.15 ) );
        vec3 sea = mix( outgoingLight, mix( outgoingLight, vec3( 0.2, 0.78, 0.7 ) * ( 0.35 + lum * 1.6 ), 0.75 ), shallow );
        float chop = getNoise( worldPosition.xz * size * 9.0 ).x;
        float swell = sin( depth * 2.6 - time * 1.4 + chop * 3.0 ) * 0.5 + 0.5;
        float foam = ( 1.0 - smoothstep( 0.0, 0.45 + chop * 0.25, depth ) ) + ( 1.0 - smoothstep( 0.4, 2.6, depth ) ) * smoothstep( 0.72, 0.96, swell ) * 0.65;
        sea = mix( sea, vec3( 0.92, 0.96, 0.97 ) * ( 0.45 + lum * 1.2 ), clamp( foam, 0.0, 1.0 ) * 0.85 * onMap );
        gl_FragColor = vec4( sea, alpha );`)
  }
  setMood(0)
  water.rotation.x = -Math.PI / 2
  water.position.y = WATER_Y
  scene.add(water)

  const size = new THREE.Vector2(1, 1)
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: low ? 2 : 4 })
  const composer = new EffectComposer(renderer, target)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(size, 0.4, 0.6, 2.6)
  if (!low) composer.addPass(bloom)
  composer.addPass(new OutputPass())
  const grade = new ShaderPass(Grade)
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
    camera.aspect = w / hgt
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)
  resize()

  const loop = (now: number) => {
    if (!alive) return
    raf = requestAnimationFrame(loop)
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    time += dt
    for (const fn of frames) fn(dt, time)
    sky.position.copy(camera.position)
    stars.position.copy(camera.position)
    water.position.y += (seaLevel - water.position.y) * (1 - Math.exp(-dt * 0.9))
    seaY.value = water.position.y
    if (rain.visible) {
      rainMat.uniforms.uTime.value = time
      rainMat.uniforms.uCam.value.copy(camera.position)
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
    setMood,
    setWater: y => { seaLevel = y },
    shoreline: ground => {
      if (low) return
      const parent = ground.parent, was = renderer.getRenderTarget(), clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha()
      // drawn alone, in a scene of its own, with every surface painted by its height
      const only = new THREE.Scene()
      only.overrideMaterial = heightMat
      only.add(ground)
      renderer.setRenderTarget(groundMap)
      renderer.setClearColor(0x000000, 1)
      renderer.clear()
      renderer.render(only, groundCam)
      renderer.setRenderTarget(was)
      renderer.setClearColor(clear, alpha)
      if (parent) parent.add(ground)
    },
    night: () => !!MOODS[Math.max(0, mood)].night,
    onLightning: null,
    dispose: () => { alive = false; cancelAnimationFrame(raf); window.removeEventListener('resize', resize); renderer.dispose() },
  }
  return stage
}
