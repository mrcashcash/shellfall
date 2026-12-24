import * as THREE from 'three'

export interface Rain {
  /** every part of the rain, to be kept out of the sea's mirror */
  parts: THREE.Object3D[]
  show(on: boolean): void
  update(time: number, camera: THREE.Camera): void
}

const BOX = 110, PATCH = 110

/** Rain that falls around the camera and lands: rings and small crowns of water on the ground and the sea. */
export function createRain(low: boolean, ground: THREE.Texture, span: number, seaY: { value: number }): Rain {
  const drops = low ? 1200 : 3600
  const seeds = new Float32Array(drops * 6), ends = new Float32Array(drops * 2)
  for (let i = 0; i < drops; i++) {
    const x = Math.random(), y = Math.random(), z = Math.random()
    seeds.set([x, y, z, x, y, z], i * 6)
    ends.set([0, 1], i * 2)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
  geo.setAttribute('tail', new THREE.BufferAttribute(ends, 1))
  const uTime = { value: 0 }, uCam = { value: new THREE.Vector3() }, uAim = { value: new THREE.Vector3() }
  const streaks = new THREE.LineSegments(geo, new THREE.ShaderMaterial({
    uniforms: { uTime, uCam },
    vertexShader: /* glsl */ `
      uniform float uTime; uniform vec3 uCam; attribute float tail; varying float vA;
      void main() {
        const float box = ${BOX.toFixed(1)};
        // heavier drops fall faster and leave longer streaks
        float weight = 0.75 + fract( position.x * 91.7 ) * 0.5;
        vec3 fall = vec3( 9.0, -78.0, 5.0 ) * weight;
        vec3 p = mod( position * box + fall * uTime - uCam, box ) - box * 0.5 + uCam;
        float away = length( p - uCam );
        p -= normalize( fall ) * tail * 2.6 * weight;
        vA = ( 1.0 - tail * 0.85 ) * smoothstep( 1.0, 7.0, away ) * ( 1.0 - smoothstep( 25.0, 55.0, away ) * 0.75 );
        gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
      }`,
    fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4( vec3( 0.85, 0.92, 1.05 ), 0.34 * vA ); }',
    transparent: true, depthWrite: false,
  }))
  const parts: THREE.Object3D[] = [streaks]

  if (!low) {
    // each landing is a ring lying down and a little crown standing up
    const n = 2600, quad = new THREE.InstancedBufferGeometry()
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1, -1, 0, 0, 1, 0, 0, 1, 2, 0, -1, 2, 0], 3))
    quad.setAttribute('up', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 1, 1, 1], 1))
    quad.setIndex([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7])
    const seed = new Float32Array(n * 3)
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random()
    quad.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 3))
    quad.instanceCount = n
    parts.push(new THREE.Mesh(quad, new THREE.ShaderMaterial({
      uniforms: { uTime, uCam, uAim, tGround: { value: ground }, uSea: seaY },
      vertexShader: /* glsl */ `
        uniform float uTime, uSea; uniform vec3 uCam, uAim; uniform sampler2D tGround;
        attribute vec3 seed; attribute float up; varying vec2 vP; varying float vUp, vAge, vA;
        float hash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
        void main() {
          const float patchSize = ${PATCH.toFixed(1)};
          float beat = uTime * ( 2.2 + seed.z ) + seed.x * 17.0, turn = floor( beat ) * 0.0137;
          vAge = fract( beat );
          vec2 at = vec2( hash( seed.xy + turn ), hash( seed.yz + turn ) ) * patchSize;
          at += patchSize * floor( ( uAim.xz - at ) / patchSize + 0.5 );
          float land = texture2D( tGround, vec2( at.x, - at.y ) / ${(span * 2).toFixed(1)} + 0.5 ).r * 100.0 - 40.0;
          float size = 0.13 + 0.2 * seed.y;
          vec3 p = vec3( at.x, max( land, uSea ) + 0.12, at.y );
          vec3 side = normalize( vec3( viewMatrix[ 0 ][ 0 ], 0.0, viewMatrix[ 2 ][ 0 ] ) );
          if ( up > 0.5 ) p += side * position.x * size * 0.8 + vec3( 0.0, position.y * size * 0.9, 0.0 );
          else p += position * size * ( 0.3 + 1.5 * vAge );
          vP = up > 0.5 ? vec2( position.x, position.y ) : position.xz; vUp = up;
          float away = distance( p, uCam );
          vA = 1.0 - smoothstep( 70.0, 125.0, away );
          gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP; varying float vUp, vAge, vA;
        void main() {
          float a;
          if ( vUp > 0.5 ) {
            // drops thrown out in a little fountain
            float top = 1.9 * sin( min( 1.0, vAge * 1.7 ) * 3.1416 ), lean = abs( vP.x ) - vP.y * 0.32 - vAge * 0.35;
            a = ( 1.0 - smoothstep( 0.0, 0.2, abs( lean ) ) ) * step( vP.y, top ) * 0.75 + ( 1.0 - smoothstep( 0.0, 0.16, abs( vP.x ) ) ) * step( vP.y, top * 0.8 ) * 0.5;
          } else {
            float r = length( vP );
            a = ( 1.0 - smoothstep( 0.0, 0.2, abs( r - 0.78 ) ) ) * ( 1.0 - vAge ) * 0.75;
          }
          a *= vA; if ( a < 0.01 ) discard;
          gl_FragColor = vec4( vec3( 0.8, 0.87, 0.98 ), a * 0.7 );
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    })))
  }
  const ahead = new THREE.Vector3()
  for (const p of parts) { p.frustumCulled = false; p.visible = false; p.renderOrder = 4 }
  return {
    parts,
    show: on => { for (const p of parts) p.visible = on },
    update: (time, camera) => {
      uTime.value = time
      uCam.value.copy(camera.position)
      camera.getWorldDirection(ahead)
      uAim.value.copy(camera.position).addScaledVector(ahead.setY(0).normalize(), PATCH * 0.42)
    },
  }
}
