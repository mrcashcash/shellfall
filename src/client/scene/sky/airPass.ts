import * as THREE from 'three'
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js'

/** What the air does in one mood. */
export interface AirLook {
  /** strength of the light shafts */
  shafts: number
  /** how dark the shadows of passing clouds are, 0 to 1 */
  clouds: number
  /** how wet the ground is, 0 to 1 */
  wet: number
  /** strength of the contact shadows */
  contact: number
  /** how much of the sun's glare the distant haze takes on */
  glare: number
}

export interface AirPassSettings {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  sun: THREE.DirectionalLight
  fog: THREE.FogExp2
  /** tileable soft noise, for clouds and puddles */
  noise: THREE.Texture
  /** heights of the land from above, and half the width it covers */
  ground: THREE.Texture
  span: number
  seaY: { value: number }
  /** full quality: more samples */
  fine: boolean
}

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`

/** shared by every shader here: from a depth picture back to places in the world */
const SPACE = /* glsl */ `
  precision highp sampler2DShadow;
  varying vec2 vUv;
  uniform sampler2D tDepth; uniform vec2 uNearFar; uniform mat4 uProjInv; uniform mat4 uCamWorld;
  uniform sampler2D tNoise; uniform float uTime; uniform vec3 uSunDir;
  float viewDist( float d ) { return uNearFar.x * uNearFar.y / ( uNearFar.y - d * ( uNearFar.y - uNearFar.x ) ); }
  vec3 viewRay( vec2 uv ) { vec4 v = uProjInv * vec4( uv * 2.0 - 1.0, 1.0, 1.0 ); v.xyz /= v.w; return v.xyz / - v.z; }
  float speckle( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
  // how much of a cloud stands between a place and the sun
  float cloudOver( vec3 p ) {
    vec2 at = p.xz + uSunDir.xz / max( uSunDir.y, 0.3 ) * ( 260.0 - p.y );
    float n = textureLod( tNoise, at * 0.0019 + uTime * vec2( 0.0042, 0.0021 ), 0.0 ).r * 0.72 + textureLod( tNoise, at * 0.0063 + uTime * vec2( 0.0071, 0.0008 ), 0.0 ).r * 0.28;
    return smoothstep( 0.51, 0.67, n );
  }`

/**
 * Draws the scene and then the air in it. Reads the depth of the finished picture to add, in this order:
 * soft contact shadows, the drifting shadows of clouds, wet ground, and light shafts found by walking through the
 * sun's own shadow map. Everything but the last step runs on a half or quarter size picture.
 */
export class AirPass extends Pass {
  look: AirLook = { shafts: 0, clouds: 0, wet: 0, contact: 1, glare: 0 }
  /** false leaves only the plain picture, for machines that cannot keep up */
  full = true
  time = 0
  private s: AirPassSettings
  private target: THREE.WebGLRenderTarget
  private half: THREE.WebGLRenderTarget[]
  private quarter: THREE.WebGLRenderTarget[]
  private quad = new FullScreenQuad()
  private shared: Record<string, THREE.IUniform>
  private ao: THREE.ShaderMaterial
  private shafts: THREE.ShaderMaterial
  private blur: THREE.ShaderMaterial
  private mix: THREE.ShaderMaterial
  private plain: THREE.ShaderMaterial

  constructor(s: AirPassSettings) {
    super()
    this.s = s
    this.needsSwap = false
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType)
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture })
    const small = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })
    this.half = [small(), small()]
    this.quarter = [small(), small()]
    this.shared = {
      tDepth: { value: depthTexture }, uNearFar: { value: new THREE.Vector2() }, uProjInv: { value: s.camera.projectionMatrixInverse }, uCamWorld: { value: s.camera.matrixWorld },
      tNoise: { value: s.noise }, uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    }
    const make = (fragmentShader: string, extra: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ uniforms: { ...this.shared, ...extra }, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false })

    this.ao = make(/* glsl */ `${SPACE}
      uniform vec2 uTexel; uniform float uFocal;
      vec3 place( vec2 uv ) { return viewRay( uv ) * viewDist( texture2D( tDepth, uv ).r ); }
      void main() {
        float d = texture2D( tDepth, vUv ).r, z = viewDist( d );
        if ( d >= 1.0 || z > 420.0 ) { gl_FragColor = vec4( 1.0, z, 0.0, 1.0 ); return; }
        vec3 p = viewRay( vUv ) * z;
        // the surface direction, taken from whichever neighbour is on the same surface
        vec3 r = place( vUv + vec2( uTexel.x, 0.0 ) ) - p, l = p - place( vUv - vec2( uTexel.x, 0.0 ) );
        vec3 u = place( vUv + vec2( 0.0, uTexel.y ) ) - p, b = p - place( vUv - vec2( 0.0, uTexel.y ) );
        vec3 n = normalize( cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( b.z ) ? u : b ) );
        const float R = 3.2;
        float reach = clamp( R * uFocal / z, 3.0 * uTexel.y, 0.14 );
        float turn = speckle( gl_FragCoord.xy ) * 6.2832, sum = 0.0;
        for ( int i = 0; i < TAPS; i ++ ) {
          float f = ( float( i ) + 0.5 ) / float( TAPS ), a = turn + float( i ) * 2.399963;
          vec3 v = place( vUv + vec2( cos( a ) * uTexel.x / uTexel.y, sin( a ) ) * reach * f ) - p;
          float vv = dot( v, v ), fall = max( 0.0, 1.0 - vv / ( R * R ) );
          sum += fall * fall * max( 0.0, dot( v, n ) / sqrt( vv + 0.0001 ) - 0.12 - z * 0.0004 );
        }
        gl_FragColor = vec4( clamp( 1.0 - sum * 4.6 / float( TAPS ), 0.0, 1.0 ), z, 0.0, 1.0 );
      }`, { uTexel: { value: new THREE.Vector2() }, uFocal: { value: 1 } })
    this.ao.defines = { TAPS: s.fine ? 14 : 10 }

    this.shafts = make(/* glsl */ `${SPACE}
      uniform sampler2DShadow tShadow; uniform mat4 uShadow; uniform float uSea;
      void main() {
        float z = viewDist( texture2D( tDepth, vUv ).r );
        vec3 eye = uCamWorld[ 3 ].xyz, ray = mat3( uCamWorld ) * viewRay( vUv );
        float far = min( z, 300.0 ), len = length( ray ), hop = far / float( HOPS ), at = hop * speckle( gl_FragCoord.xy ), sum = 0.0;
        for ( int i = 0; i < HOPS; i ++ ) {
          vec3 p = eye + ray * at;
          vec3 q = ( uShadow * vec4( p, 1.0 ) ).xyz;
          float inside = step( 0.0, q.x ) * step( q.x, 1.0 ) * step( 0.0, q.y ) * step( q.y, 1.0 );
          float lit = mix( 1.0, texture( tShadow, vec3( q.xy, q.z - 0.0008 ) ), inside );
          sum += lit * ( 1.0 - 0.92 * cloudOver( p ) ) * exp( - max( p.y - uSea, 0.0 ) * 0.016 );
          at += hop;
        }
        // light scatters mostly onward, so the shafts are strongest when looking toward the sun
        float c = dot( normalize( ray ), uSunDir );
        float phase = 0.14 + 0.32 / ( 1.5 - 1.2 * c );
        gl_FragColor = vec4( sum * hop * len * 0.0022 * phase, z, 0.0, 1.0 );
      }`, { tShadow: { value: null }, uShadow: { value: new THREE.Matrix4() }, uSea: s.seaY })
    this.shafts.defines = { HOPS: s.fine ? 28 : 18 }

    this.blur = make(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uStep;
      void main() {
        vec2 mid = texture2D( tIn, vUv ).rg; float sum = mid.r, w = 1.0;
        for ( int i = - 3; i <= 3; i ++ ) {
          if ( i == 0 ) continue;
          vec2 s = texture2D( tIn, vUv + uStep * float( i ) ).rg;
          float k = max( 0.0, 1.0 - abs( s.g - mid.g ) / ( 0.4 + mid.g * 0.02 ) );
          sum += s.r * k; w += k;
        }
        gl_FragColor = vec4( sum / w, mid.g, 0.0, 1.0 );
      }`, { tIn: { value: null }, uStep: { value: new THREE.Vector2() } })

    this.mix = make(/* glsl */ `${SPACE}
      uniform sampler2D tColor, tAo, tShafts, tGround;
      uniform vec2 uAoTexel, uShaftTexel; uniform vec3 uShaftColor, uGlare, uSkyColor; uniform float uClouds, uWet, uContact, uFog, uSea;
      // reads a small picture without smearing it over the edges of things
      float gather( sampler2D t, vec2 texel, float z ) {
        vec2 at = vUv / texel - 0.5, base = ( floor( at ) + 0.5 ) * texel, f = fract( at );
        float sum = 0.0, w = 0.0;
        for ( int i = 0; i < 4; i ++ ) {
          vec2 o = vec2( float( i & 1 ), float( i >> 1 ) ), s = texture2D( t, base + o * texel ).rg;
          vec2 m = mix( 1.0 - f, f, o );
          float k = ( m.x * m.y + 0.02 ) / ( 0.02 + abs( s.g - z ) / z );
          sum += s.r * k; w += k;
        }
        return sum / w;
      }
      float landAt( vec2 xz ) { return texture2D( tGround, vec2( xz.x, - xz.y ) / ${(s.span * 2).toFixed(1)} + 0.5 ).r * 100.0 - 40.0; }
      void main() {
        vec3 c = texture2D( tColor, vUv ).rgb;
        float d = texture2D( tDepth, vUv ).r, z = viewDist( d );
        if ( d < 1.0 ) {
          vec3 p = uCamWorld[ 3 ].xyz + mat3( uCamWorld ) * viewRay( vUv ) * z;
          float clear = exp( - uFog * uFog * z * z );
          c *= mix( vec3( 1.0 ), vec3( 0.42, 0.47, 0.58 ), uClouds * cloudOver( p ) * clear );
          if ( uWet > 0.0 && abs( p.x ) < 300.0 && abs( p.z ) < 300.0 ) {
            float land = landAt( p.xz ), on = ( 1.0 - smoothstep( 0.35, 0.9, abs( p.y - land ) ) ) * step( uSea + 0.1, p.y );
            if ( on > 0.0 ) {
              vec3 n = normalize( vec3( landAt( p.xz - vec2( 2.5, 0.0 ) ) - landAt( p.xz + vec2( 2.5, 0.0 ) ), 5.0, landAt( p.xz - vec2( 0.0, 2.5 ) ) - landAt( p.xz + vec2( 0.0, 2.5 ) ) ) );
              float flatness = smoothstep( 0.93, 0.995, n.y );
              float pool = smoothstep( 0.53, 0.6, texture2D( tNoise, p.xz * 0.021 ).r * 0.75 + texture2D( tNoise, p.xz * 0.09 ).r * 0.25 ) * flatness;
              vec3 look = normalize( p - uCamWorld[ 3 ].xyz );
              float graze = pow( 1.0 - max( 0.0, dot( - look, n ) ), 3.0 );
              c *= mix( 1.0, mix( 0.74, 0.5, pool ), uWet * on );
              c += uSkyColor * uWet * on * clear * mix( 0.03 + 0.22 * graze, 0.16 + 0.75 * graze, pool );
            }
          }
          c *= mix( 1.0, gather( tAo, uAoTexel, z ), uContact * clear * ( 1.0 - smoothstep( 260.0, 420.0, z ) ) );
        }
        // haze between here and there takes on the glare of the sun, so far land melts into the bright side of the sky
        if ( d < 1.0 ) c += uGlare * ( 1.0 - exp( - uFog * uFog * z * z ) ) * pow( max( 0.0, dot( normalize( mat3( uCamWorld ) * viewRay( vUv ) ), uSunDir ) ), 5.0 );
        c += uShaftColor * gather( tShafts, uShaftTexel, z );
        gl_FragColor = vec4( c, 1.0 );
      }`, {
      tColor: { value: this.target.texture }, tAo: { value: this.half[0].texture }, tShafts: { value: this.quarter[0].texture }, tGround: { value: s.ground },
      uAoTexel: { value: new THREE.Vector2() }, uShaftTexel: { value: new THREE.Vector2() }, uShaftColor: { value: new THREE.Color() }, uGlare: { value: new THREE.Color() }, uSkyColor: { value: new THREE.Color() },
      uClouds: { value: 0 }, uWet: { value: 0 }, uContact: { value: 1 }, uFog: { value: 0 }, uSea: s.seaY,
    })
    this.plain = make('varying vec2 vUv; uniform sampler2D tColor; void main() { gl_FragColor = texture2D( tColor, vUv ); }', { tColor: { value: this.target.texture } })
  }

  setSize(w: number, h: number): void {
    this.target.setSize(w, h)
    const h2 = [Math.ceil(w / 2), Math.ceil(h / 2)], h4 = [Math.ceil(w / 4), Math.ceil(h / 4)]
    for (const t of this.half) t.setSize(h2[0], h2[1])
    for (const t of this.quarter) t.setSize(h4[0], h4[1])
    this.ao.uniforms.uTexel.value.set(1 / h2[0], 1 / h2[1])
    this.mix.uniforms.uAoTexel.value.set(1 / h2[0], 1 / h2[1])
    this.mix.uniforms.uShaftTexel.value.set(1 / h4[0], 1 / h4[1])
  }

  private draw(renderer: THREE.WebGLRenderer, m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m
    renderer.setRenderTarget(to)
    this.quad.render(renderer)
  }

  private soften(renderer: THREE.WebGLRenderer, pair: THREE.WebGLRenderTarget[]): void {
    const u = this.blur.uniforms
    u.tIn.value = pair[0].texture
    u.uStep.value.set(1 / pair[0].width, 0)
    this.draw(renderer, this.blur, pair[1])
    u.tIn.value = pair[1].texture
    u.uStep.value.set(0, 1 / pair[0].height)
    this.draw(renderer, this.blur, pair[0])
  }

  render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const { camera, sun, fog, scene } = this.s, auto = renderer.autoClear
    renderer.setRenderTarget(this.target)
    renderer.autoClear = true
    renderer.render(scene, camera)
    renderer.autoClear = false
    const out = this.renderToScreen ? null : read
    const map = sun.shadow.map?.depthTexture
    if (!this.full || !map) this.draw(renderer, this.plain, out)
    else {
      const u = this.shared, m = this.mix.uniforms
      u.uNearFar.value.set(camera.near, camera.far)
      u.uTime.value = this.time
      u.uSunDir.value.copy(sun.position).normalize()
      this.ao.uniforms.uFocal.value = camera.projectionMatrix.elements[5] * 0.5
      this.draw(renderer, this.ao, this.half[0])
      this.soften(renderer, this.half)
      this.shafts.uniforms.tShadow.value = map
      this.shafts.uniforms.uShadow.value.copy(sun.shadow.matrix)
      this.draw(renderer, this.shafts, this.quarter[0])
      this.soften(renderer, this.quarter)
      // light that has come through a lot of air is redder than the sun itself
      const { r, g, b } = sun.color
      m.uShaftColor.value.setRGB(r ** 1.5, g ** 1.5, b ** 1.5).multiplyScalar(this.look.shafts * sun.intensity)
      m.uGlare.value.setRGB(r ** 1.5, g ** 1.5, b ** 1.5).multiplyScalar(this.look.glare * sun.intensity)
      m.uSkyColor.value.copy(fog.color)
      m.uClouds.value = this.look.clouds
      m.uWet.value = this.look.wet
      m.uContact.value = this.look.contact
      m.uFog.value = fog.density
      this.draw(renderer, this.mix, out)
    }
    renderer.autoClear = auto
  }

  dispose(): void {
    for (const t of [this.target, ...this.half, ...this.quarter]) t.dispose()
    for (const m of [this.ao, this.shafts, this.blur, this.mix, this.plain]) m.dispose()
    this.quad.dispose()
  }
}
