import * as THREE from 'three'

let shared: { box: THREE.BufferGeometry; wood: THREE.MeshStandardMaterial; strap: THREE.BufferGeometry; steel: THREE.MeshStandardMaterial; beam: THREE.BufferGeometry; glow: THREE.MeshBasicMaterial } | null = null

function parts() {
  if (shared) return shared
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#8a6a3c'
  g.fillRect(0, 0, 256, 256)
  // planks, a frame and a diagonal brace
  for (let i = 0; i < 5; i++) {
    g.fillStyle = `hsl(34 ${36 + (i % 2) * 6}% ${30 + ((i * 7) % 5) * 2}%)`
    g.fillRect(0, i * 51.2 + 1, 256, 49)
  }
  for (let i = 0; i < 260; i++) {
    g.strokeStyle = `rgba(40,26,10,${0.08 + (i % 7) * 0.02})`
    const y = (i * 37) % 256
    g.beginPath(); g.moveTo((i * 53) % 256, y); g.lineTo(((i * 53) % 256) + 40 + (i % 30), y + ((i % 3) - 1)); g.stroke()
  }
  g.strokeStyle = '#5a4222'; g.lineWidth = 26
  g.strokeRect(13, 13, 230, 230)
  g.beginPath(); g.moveTo(20, 236); g.lineTo(236, 20); g.stroke()
  g.strokeStyle = 'rgba(20,12,4,0.55)'; g.lineWidth = 2
  g.strokeRect(26, 26, 204, 204); g.strokeRect(1, 1, 254, 254)
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  shared = {
    box: new THREE.BoxGeometry(1.9, 1.5, 1.9),
    wood: new THREE.MeshStandardMaterial({ map, roughness: 0.85 }),
    strap: new THREE.BoxGeometry(2.0, 0.16, 2.0),
    steel: new THREE.MeshStandardMaterial({ color: 0x3c4046, roughness: 0.45, metalness: 0.8 }),
    beam: new THREE.CylinderGeometry(0.35, 0.9, 46, 12, 1, true).translate(0, 23, 0),
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 0.5), transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
  }
  return shared
}

/** A supply crate with a column of light over it, so it can be found from across the map. */
export function buildCrate(): THREE.Group {
  const p = parts(), g = new THREE.Group()
  const box = new THREE.Mesh(p.box, p.wood)
  box.position.y = 0.75
  box.castShadow = box.receiveShadow = true
  g.add(box)
  for (const y of [0.3, 1.2]) {
    const s = new THREE.Mesh(p.strap, p.steel)
    s.position.y = y
    s.castShadow = true
    g.add(s)
  }
  const beam = new THREE.Mesh(p.beam, p.glow)
  beam.position.y = 1.5
  g.add(beam)
  g.userData.beam = beam
  return g
}
