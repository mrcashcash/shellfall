import * as THREE from 'three'

export interface Snow {
  points: THREE.Points
  show(on: boolean): void
  update(time: number, camera: THREE.Camera): void
}

const BOX = 120

/** Light snow that drifts down around the camera: each flake wanders sideways as it falls. */
export function createSnow(low: boolean): Snow {
  const n = low ? 900 : 2600, seeds = new Float32Array(n * 3)
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
  const uTime = { value: 0 }, uCam = { value: new THREE.Vector3() }, uTall = { value: 800 }
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: { uTime, uCam, uTall },
    vertexShader: /* glsl */ `
      uniform float uTime, uTall; uniform vec3 uCam; varying float vA;
      void main() {
        const float box = ${BOX.toFixed(1)};
        float kind = fract( position.x * 57.3 + position.z * 13.1 );
        vec3 fall = vec3( 1.6, - ( 3.2 + kind * 2.4 ), 0.9 );
        vec3 p = position * box + fall * uTime;
        p.xz += vec2( sin( uTime * ( 0.5 + kind ) + position.y * 40.0 ), cos( uTime * ( 0.4 + kind * 0.7 ) + position.x * 40.0 ) ) * 0.9;
        p = mod( p - uCam, box ) - box * 0.5 + uCam;
        vec4 mv = viewMatrix * vec4( p, 1.0 );
        float away = - mv.z;
        vA = smoothstep( 1.0, 5.0, away ) * ( 1.0 - smoothstep( 35.0, 60.0, away ) );
        gl_PointSize = clamp( uTall * ( 0.07 + kind * 0.06 ) / max( away, 1.0 ), 1.0, 9.0 );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float r = length( gl_PointCoord - 0.5 ) * 2.0;
        float a = ( 1.0 - smoothstep( 0.35, 1.0, r ) ) * vA * 0.8;
        if ( a < 0.01 ) discard;
        gl_FragColor = vec4( vec3( 0.93, 0.95, 1.0 ), a );
      }`,
    transparent: true, depthWrite: false,
  }))
  points.frustumCulled = false
  points.visible = false
  points.renderOrder = 4
  return {
    points,
    show: on => { points.visible = on },
    update: (time, camera) => {
      uTime.value = time
      uCam.value.copy(camera.position)
      uTall.value = window.innerHeight
    },
  }
}
