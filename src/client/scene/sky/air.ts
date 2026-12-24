import * as THREE from 'three'

let done = false
/**
 * Fog with a floor: every fogged material also gathers mist that lies close to the sea and thins with height,
 * so valleys fill, hilltops stand clear and far islands float on a pale band. Its strength follows the fog
 * density of the mood, which needs no extra settings on anybody's material.
 * Call once, before the first picture is drawn.
 */
export function installLowMist(sea: number): void {
  if (done) return
  done = true
  const c = THREE.ShaderChunk as Record<string, string>
  c.fog_pars_vertex = c.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth; varying vec3 vFogRay;')
  c.fog_pars_fragment = c.fog_pars_fragment.replace('varying float vFogDepth;', 'varying float vFogDepth; varying vec3 vFogRay;')
  // the view matrix is a turn and a shift, so its transpose turns the view-space point back into a world direction
  c.fog_vertex = c.fog_vertex.replace('vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z; vFogRay = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;')
  c.fog_fragment = c.fog_fragment.replace('gl_FragColor.rgb = mix(', `
    {
      const float LAYER = 13.0;
      float from = max( cameraPosition.y - ${sea.toFixed(2)}, 0.0 ) / LAYER, to = max( cameraPosition.y + vFogRay.y - ${sea.toFixed(2)}, 0.0 ) / LAYER, span = to - from;
      float mean = abs( span ) < 0.01 ? exp( - from ) : ( exp( - from ) - exp( - to ) ) / span;
      float thick = fogDensity * 0.9 + max( 0.0, fogDensity - 0.0035 ) * 14.0;
      fogFactor = 1.0 - ( 1.0 - fogFactor ) * exp( - thick * mean * length( vFogRay ) );
    }
    gl_FragColor.rgb = mix(`)
}

/** Settings the sky dome needs to meet the sea in the colour of the haze, so no seam shows on the horizon. */
export interface Horizon { color: { value: THREE.Color }; amount: { value: number }; reach: { value: number } }

/** Adds a band of haze to the foot of a sky dome. */
export function hazeHorizon(sky: THREE.ShaderMaterial, h: Horizon): void {
  sky.uniforms.hazeColor = h.color
  sky.uniforms.hazeAmount = h.amount
  sky.uniforms.hazeReach = h.reach
  sky.fragmentShader = sky.fragmentShader
    .replace('void main() {', 'uniform vec3 hazeColor; uniform float hazeAmount; uniform float hazeReach;\nvoid main() {')
    .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor, hazeAmount * exp( - max( direction.y, 0.0 ) * hazeReach ) );\n#include <tonemapping_fragment>')
}
