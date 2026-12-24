import * as THREE from 'three'

export interface NightSky {
  group: THREE.Group
  /** what the sea may mirror; the stars stay out of it, where they would read as litter */
  moon: THREE.Object3D
  stars: THREE.Object3D
  update(time: number, camera: THREE.Camera): void
  /** where the moon stands, as a unit vector */
  aim(dir: THREE.Vector3): void
}

const FAR = 4200

/** Stars of many sizes and colours with a paler river of them across the sky, and a moon with a face and a halo. */
export function createNightSky(low: boolean): NightSky {
  const count = low ? 1200 : 3200
  const pos = new Float32Array(count * 3), tint = new Float32Array(count * 4), color = new THREE.Color()
  const pole = new THREE.Vector3(0.62, 0.5, -0.6).normalize(), v = new THREE.Vector3()
  for (let i = 0; i < count; i++) {
    // a third of them gather in a band
    const inBand = i % 3 === 0
    do {
      v.randomDirection()
      if (inBand) v.addScaledVector(pole, -v.dot(pole) * (1 - Math.random() * Math.random() * 0.5)).normalize()
    } while (v.y < 0.02)
    pos.set([v.x * FAR, v.y * FAR, v.z * FAR], i * 3)
    const bright = Math.pow(Math.random(), inBand ? 9 : 5), warm = Math.random()
    color.setHSL(warm < 0.2 ? 0.08 : 0.61, 0.35 + Math.random() * 0.3, 0.8)
    const gain = 0.35 + bright * 3.2
    tint.set([color.r * gain, color.g * gain, color.b * gain, 1.3 + bright * 2.6], i * 4)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('tint', new THREE.BufferAttribute(tint, 4))
  const uTime = { value: 0 }
  const stars = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: { uTime, uScale: { value: Math.min(2, window.devicePixelRatio) } },
    vertexShader: /* glsl */ `
      attribute vec4 tint; uniform float uTime, uScale; varying vec3 vC;
      void main() {
        float up = normalize( position ).y;
        // they flicker more near the horizon, where there is more air in the way, and drown in its haze
        float flick = 1.0 + sin( uTime * ( 2.0 + fract( position.x ) * 4.0 ) + position.z ) * mix( 0.45, 0.12, up );
        vC = tint.rgb * flick * smoothstep( 0.02, 0.22, up );
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        gl_PointSize = tint.a * uScale + 0.6;
      }`,
    fragmentShader: /* glsl */ `varying vec3 vC; void main() { float r = length( gl_PointCoord - 0.5 ) * 2.0; gl_FragColor = vec4( vC, smoothstep( 1.0, 0.25, r ) ); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }))
  stars.frustumCulled = false

  const moon = new THREE.Mesh(new THREE.PlaneGeometry(1500, 1500), new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: /* glsl */ `
      varying vec2 vP;
      float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
      float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ); }
      void main() {
        float r = length( vP ) / 0.145;
        float disc = 1.0 - smoothstep( 0.97, 1.0, r );
        vec2 q = vP / 0.145;
        float seas = smoothstep( 0.42, 0.66, n( q * 1.7 + 4.0 ) * 0.7 + n( q * 5.0 ) * 0.3 );
        float pits = n( q * 13.0 );
        float limb = sqrt( max( 0.0, 1.0 - r * r ) );
        vec3 face = vec3( 1.0, 0.97, 0.9 ) * ( 0.55 + 0.45 * limb ) * mix( 1.0, 0.5, seas ) * ( 0.88 + 0.24 * pits );
        float edge = max( 0.0, 1.0 - length( vP ) );
        vec3 halo = vec3( 0.5, 0.64, 1.0 ) * ( 0.32 * exp( - max( 0.0, r - 1.0 ) * 1.1 ) + 0.075 * edge * edge );
        gl_FragColor = vec4( mix( halo, face * 1.15, disc ), 1.0 );
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }))
  moon.frustumCulled = false
  const group = new THREE.Group()
  group.add(stars, moon)
  return {
    group, moon, stars,
    update: (time, camera) => { uTime.value = time; group.position.copy(camera.position); moon.lookAt(camera.position) },
    aim: dir => { moon.position.copy(dir).multiplyScalar(FAR * 0.98) },
  }
}
