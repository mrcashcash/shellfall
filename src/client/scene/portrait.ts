import * as THREE from 'three'
import { buildTank } from './models'
import { portraitKey } from './portraitKey'

/**
 * Small pictures of tanks, drawn from the same models the match uses, so a portrait always matches the tank it stands for.
 * Each is drawn once and kept; the little renderer that draws them is let go when it has been idle for a while.
 */
const W = 288, H = 192, IDLE_MS = 5000
const done = new Map<string, string>()
let renderer: THREE.WebGLRenderer | null = null, idle = 0

function studio(): THREE.Scene {
  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x2a2440, 1.1))
  // a warm key from the front left and a cool rim from behind, as the pictures of the shells are lit
  const key = new THREE.DirectionalLight(0xffd9a0, 3.2)
  key.position.set(6, 9, 7)
  const rim = new THREE.DirectionalLight(0x7df0c4, 1.6)
  rim.position.set(-7, 5, -6)
  scene.add(key, rim)
  return scene
}

/** A picture of this tank as a data URL, on a clear background. Empty if the browser will not draw it. */
export function portrait(body: number, color: number, paint = 0): string {
  const key = portraitKey(body, color, paint), had = done.get(key)
  if (had !== undefined) return had
  let url = ''
  try {
    if (!renderer) {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
      renderer.setSize(W, H, false)
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 0.85
      renderer.setClearColor(0x000000, 0)
    }
    const scene = studio(), model = buildTank(body, color, paint, { low: true })
    model.setAim(0.35, 22)
    model.update(1, 0)
    model.update(1, 1)
    scene.add(model.group)
    // frame the hull and gun: names and hull bars are sprites, which stand far above and are left out
    const box = new THREE.Box3()
    model.group.updateWorldMatrix(true, true)
    model.group.traverse(o => { if ((o as THREE.Mesh).isMesh && o.visible) box.expandByObject(o) })
    const mid = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2
    model.group.traverse(o => { if ((o as THREE.Sprite).isSprite) o.visible = false })
    const cam = new THREE.PerspectiveCamera(26, W / H, 0.1, 200)
    cam.position.copy(mid).add(new THREE.Vector3(1, 0.42, 0.8).normalize().multiplyScalar(r / Math.sin((13 * Math.PI) / 180) * 0.78))
    cam.lookAt(mid)
    renderer.render(scene, cam)
    url = renderer.domElement.toDataURL('image/png')
    model.dispose()
  } catch { url = '' }
  done.set(key, url)
  window.clearTimeout(idle)
  idle = window.setTimeout(() => { renderer?.dispose(); renderer?.forceContextLoss(); renderer = null }, IDLE_MS)
  return url
}
