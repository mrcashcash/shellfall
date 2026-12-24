import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`
/** signed blur of a point: below zero nearer than the focus, above it further, 1 fully blurred */
const BLUR = /* glsl */ `
  uniform sampler2D tDepth; uniform vec2 uNearFar; uniform float uFocus, uSharp, uAmount;
  float blurAt( vec2 uv ) {
    float d = texture2D( tDepth, uv ).r, z = uNearFar.x * uNearFar.y / ( uNearFar.y - d * ( uNearFar.y - uNearFar.x ) );
    float off = z - uFocus;
    // it comes on by how many times further, as a real lens does, so far hills and sky end up equally soft
    return off > 0.0 ? uAmount * smoothstep( 0.0, 1.0, max( 0.0, off - uSharp ) / ( z * 0.72 ) ) : - uAmount * 0.55 * smoothstep( 0.0, 1.0, max( 0.0, - off - uSharp - 3.0 ) / ( uFocus * 0.8 ) );
  }`

export interface Lens {
  /** how soft everything away from the focus is, 0 (off, and free) to 1; eased toward */
  want: number
  /** distance to what is sharp, and how far either side of it stays so */
  focus: number
  sharp: number
  update(dt: number): void
}

/**
 * Depth of field for the shots that are only looked at. It works on the picture straight after the scene is drawn,
 * wherever that picture has its depth kept beside it; the light pipeline has no such picture and stays sharp.
 */
export function createLens(scene: THREE.Scene, camera: THREE.PerspectiveCamera): Lens {
  let amount = 0, busy = false, ready = false
  const target = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })
  let small: THREE.WebGLRenderTarget, soft: THREE.WebGLRenderTarget, full: THREE.WebGLRenderTarget
  const quad = new FullScreenQuad()
  const shared = { tDepth: { value: null as THREE.Texture | null }, uNearFar: { value: new THREE.Vector2() }, uFocus: { value: 40 }, uSharp: { value: 8 }, uAmount: { value: 0 } }
  const make = (fragmentShader: string, extra: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ uniforms: { ...shared, ...extra }, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false })
  const shrink = make(/* glsl */ `${BLUR} varying vec2 vUv; uniform sampler2D tColor;
    void main() { gl_FragColor = vec4( min( texture2D( tColor, vUv ).rgb, vec3( 7.0 ) ), blurAt( vUv ) ); }`, { tColor: { value: null } })
  const spread = make(/* glsl */ `varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uReach;
    void main() {
      vec4 mid = texture2D( tIn, vUv );
      vec3 sum = mid.rgb; float w = 1.0, front = max( 0.0, - mid.a );
      for ( int i = 1; i < 30; i ++ ) {
        float r = sqrt( float( i ) / 29.0 ), a = float( i ) * 2.399963;
        vec4 s = texture2D( tIn, vUv + vec2( cos( a ), sin( a ) ) * r * uReach );
        // a point reaches here only if its own blur is that wide, so sharp things do not bleed into what is behind them
        float size = s.a > 0.0 ? min( s.a, max( abs( mid.a ), front ) + 0.02 ) : - s.a;
        float k = smoothstep( r - 0.25, r + 0.05, size );
        sum += s.rgb * k; w += k;
        front += max( 0.0, - s.a ) * k / 12.0;
      }
      gl_FragColor = vec4( sum / w, min( 1.0, front ) );
    }`, { tIn: { value: null }, uReach: { value: new THREE.Vector2() } })
  const join = make(/* glsl */ `${BLUR} varying vec2 vUv; uniform sampler2D tColor, tSoft;
    void main() {
      vec4 c = texture2D( tColor, vUv ), s = texture2D( tSoft, vUv );
      gl_FragColor = vec4( mix( c.rgb, s.rgb, smoothstep( 0.03, 0.3, max( abs( blurAt( vUv ) ), s.a ) ) ), c.a );
    }`, { tColor: { value: null }, tSoft: { value: null } })

  const lens: Lens = {
    want: 0, focus: 40, sharp: 8,
    update(dt) {
      amount += (lens.want - amount) * (1 - Math.exp(-dt * 3.5))
      if (lens.want === 0 && amount < 0.01) amount = 0
      shared.uAmount.value = amount
      shared.uFocus.value += (lens.focus - shared.uFocus.value) * (1 - Math.exp(-dt * 8))
      shared.uSharp.value = lens.sharp
    },
  }
  scene.onAfterRender = (renderer, _scene, cam) => {
    if (busy || amount === 0 || (cam as THREE.Camera) !== camera) return
    const pic = renderer.getRenderTarget() as THREE.WebGLRenderTarget | null
    if (!pic?.depthTexture) return
    if (!ready) { small = target(); soft = target(); full = target(); ready = true }
    if (full.width !== pic.width || full.height !== pic.height) {
      full.setSize(pic.width, pic.height)
      for (const t of [small, soft]) t.setSize(Math.ceil(pic.width / 2), Math.ceil(pic.height / 2))
    }
    busy = true
    const auto = renderer.autoClear
    renderer.autoClear = false
    const draw = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget) => { quad.material = m; renderer.setRenderTarget(to); quad.render(renderer) }
    shared.tDepth.value = pic.depthTexture
    shared.uNearFar.value.set(camera.near, camera.far)
    shrink.uniforms.tColor.value = join.uniforms.tColor.value = pic.texture
    draw(shrink, small)
    spread.uniforms.tIn.value = small.texture
    spread.uniforms.uReach.value.set(0.0105 / camera.aspect, 0.0105)
    draw(spread, soft)
    join.uniforms.tSoft.value = soft.texture
    draw(join, full)
    renderer.copyTextureToTexture(full.texture, pic.texture)
    renderer.setRenderTarget(pic)
    renderer.autoClear = auto
    busy = false
  }
  return lens
}

/** Names over tanks go on a layer of their own, so they can be left out of shots that are only looked at. */
export const NAMES = 2
/** Finds a tank's floating name. It is also made to leave its mark in the depth picture, or the lens would blur it with whatever lies behind. */
export function setApartName(tank: THREE.Object3D): void {
  tank.traverse(o => {
    const s = o as THREE.Sprite
    if (!s.isSprite || s.material.sizeAttenuation) return
    s.layers.set(NAMES)
    Object.assign(s.material, { depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true, alphaTest: 0.25 })
  })
}
