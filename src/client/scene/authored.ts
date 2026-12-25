import * as THREE from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Builder, Mat } from './build'

/**
 * Vehicles modelled outside the game (see tools/blender) and loaded as files: the shape of the armour and its
 * fittings, and one picture of the shade that the parts cast on each other. The running gear, the paint and
 * everything that moves are still the game's own, so a vehicle from a file wears the same schemes, chips and burns
 * like any other. A vehicle whose file is missing is built from code as before.
 */
export interface Authored {
  /** shapes by the group they move with and the material they wear */
  parts: { group: 'hull' | 'turret' | 'gun'; mat: Mat; geo: THREE.BufferGeometry }[]
  /** how much of the sky each spot can see, unwrapped on the second set of coordinates */
  shade: THREE.Texture
}

const NAMES = ['wedge', 'crawler', 'hover', 'walker', 'bulwark', 'rover', 'manta', 'strider'] as const
const MATS: readonly string[] = ['paint', 'steel', 'bright', 'rubber', 'glass', 'lamp', 'beacon', 'canvas', 'red', 'green', 'duct']
const loaded = new Map<string, Authored>()

// the shapes are packed small in the files; what unpacks them is fetched once, from the game's own folder
let unpack: DRACOLoader | null = null

async function one(name: string): Promise<void> {
  unpack ??= new DRACOLoader().setDecoderPath('/draco/')
  const [gltf, shade] = await Promise.all([new GLTFLoader().setDRACOLoader(unpack).loadAsync(`/models/${name}.glb`), new THREE.TextureLoader().loadAsync(`/models/${name}-ao.webp`)])
  // the file's coordinates count down from the top of the picture
  shade.flipY = false
  shade.channel = 1
  shade.colorSpace = THREE.NoColorSpace
  shade.anisotropy = 4
  const parts: Authored['parts'] = []
  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse(o => {
    const mesh = o as THREE.Mesh, [group, mat] = (typeof o.userData.name === 'string' ? o.userData.name : o.name).split('.') // the loader takes the dot out of a name, and keeps the name as it was written beside it
    if (!mesh.isMesh || !(group === 'hull' || group === 'turret' || group === 'gun') || !MATS.includes(mat)) return
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()
    src.applyMatrix4(mesh.matrixWorld)
    const geo = new THREE.BufferGeometry(), count = src.attributes.position.count
    geo.setAttribute('position', src.attributes.position)
    geo.setAttribute('normal', src.attributes.normal)
    geo.setAttribute('uv1', src.attributes.uv ?? new THREE.BufferAttribute(new Float32Array(count * 2), 2))
    // where the corners are, and so where paint wears through first, rides in the first number of the second unwrap
    const wear = src.attributes.uv1, edge = new Float32Array(count)
    if (wear) for (let i = 0; i < count; i++) edge[i] = wear.getX(i)
    geo.setAttribute('edge', new THREE.BufferAttribute(edge, 1))
    parts.push({ group, mat: mat as Mat, geo })
  })
  if (parts.length) loaded.set(name, { parts, shade })
}

/** Fetches every vehicle that has a file. Never fails: what cannot be loaded is simply built from code. */
export async function loadAuthored(): Promise<void> {
  await Promise.all(NAMES.map(n => one(n).catch(() => {})))
}

export const authored = (name: string): Authored | null => loaded.get(name) ?? null

/** Puts one group's shapes into a builder. Each call hands over fresh copies, as a builder consumes what it is given. */
export function addAuthored(a: Authored, group: 'hull' | 'turret' | 'gun', b: Builder): void {
  for (const p of a.parts) if (p.group === group) b.add(p.geo.clone(), p.mat)
}
