import * as THREE from 'three'
import { GRAVITY_MULT } from '../shared/match'
import { ELEV_MAX, ELEV_MIN, FOG_SIGHT, GRAVITY, MAX_SPEED, POWER_MAX, POWER_MIN, SIM_DT } from '../shared/constants'
import { PALETTE, type Effect } from '../shared/match'
import { makeRng } from '../shared/rng'
import { aimDir, muzzle, pull } from '../shared/sim'
import { applyPatch, flatten, generateTerrain, heightAt, type Patch } from '../shared/terrain'
import type { Aim, Field, GearId, Struct, Pickup, SimEvent, Tank, Terrain, WeaponId } from '../shared/types'
import { WEAPONS } from '../shared/weapons'
import { audio } from './audio'
// many things here are called `t` (a tank), so the dictionary lookup goes by another name
import { crateText, nm, t as say, td } from './i18n'
import { h } from './dom'
import { KILLCAM_TAIL, planKillCam, type KillCamPlan } from './killcam'
import type { Link } from './net'
import { createCameraRig } from './scene/camera'
import { createEffects } from './scene/effects'
import { BODY_NAMES, buildShell, buildTank, SHELL_COLOR, type TankModel } from './scene/models'
import { createScenery } from './scene/scenery'
import { buildCrate } from './scene/crate'
import { createTracks } from './scene/tracks'
import { createStage, WATER_Y } from './scene/stage'
import { createTerrainMesh } from './scene/terrainMesh'
import { store } from './store'
import { attachTouchAim } from './touchAim'

type PathEvent = Extract<SimEvent, { k: 'path' }>
interface Flying { ev: PathEvent; obj: THREE.Object3D; prev: THREE.Vector3; whistled: boolean }
interface Playback { events: SimEvent[]; idx: number; time: number; end: number; flying: Flying[]; done: () => void; pickups: Pickup[]; final: boolean; /** a second showing: pictures and sound only, nothing changes */ replay?: boolean; /** shot seconds per real second, for a second showing */ speed?: number; /** a kill cam: the view rides with the shell */ cam?: boolean }
interface Unit { wreck?: boolean; lamp?: THREE.SpotLight; model: TankModel; fall: { from: number; to: number; age: number; span: number } | null }

export interface Game {
  /** the local player's aim; the HUD reads and edits this */
  aim: Aim
  setAim(change: Partial<Aim>): void
  fire(): void
  /** +1 forward along the barrel's heading, -1 back */
  drive(dir: number): void
  /** true while it is this player's turn and they have not fired yet */
  canAct(): boolean
  /** true while a shot is being played back */
  busy(): boolean
  yaw(): number
  /** `instant` applies the result without animating it (used to catch up after falling behind) */
  handle(e: Effect, instant?: boolean): Promise<void>
  /** finish the shot being played right now */
  skip(): void
  toast: (text: string) => void
  /** swing the camera to a tank, by player id */
  lookAt(id: string): void
  /** gear waiting for the player to click a spot on the ground */
  picking: GearId | null
  /** Use a piece of gear now, or start choosing where to put it. */
  useGear(item: GearId): void
  /** the server refused something: let the player act again */
  unlock(): void
  /** show an emote bubble above a player's tank for a few seconds */
  emote(id: string, text: string): void
  setLink(l: Link | null): void
  /** the map editor: show this ground, bare, in place of the usual scene; null goes back */
  edit(t: Terrain | null): void
  /** where a point on the screen meets the ground */
  groundAt(clientX: number, clientY: number): { x: number; z: number } | null
  /** redraw a part of the ground that the editor changed */
  patch(p: Patch): void
  /** a whole-match replay: how fast shots and their effects play. 1 is as played, 0 holds everything still */
  setRate(rate: number): void
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
/** `?mood=3` on the address picks the weather, for looking at one without waiting for it to come round */
const asked = new URLSearchParams(location.search).get('mood')
const forcedMood = asked !== null && /^[0-5]$/.test(asked) ? Number(asked) : null
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
const X = new THREE.Vector3(1, 0, 0)

export function createGame(canvas: HTMLCanvasElement): Game {
  const stage = createStage(canvas)
  const demo = generateTerrain(makeRng(20261223))
  flatten(demo, 0, 0, 24)
  let terrain: Terrain = demo
  let shownRev = -1
  let mode: 'demo' | 'match' | 'edit' = 'demo'
  let editing: Terrain | null = null
  const ground = (x: number, z: number) => heightAt(terrain, x, z)
  const land = createTerrainMesh(demo)
  stage.scene.add(land.group)
  stage.shoreline(land.group)
  // touch aiming goes on before the camera so it gets first look at each finger
  attachTouchAim(canvas, { camera: stage.camera, canAct: () => game.canAct() && !game.picking, tank: () => store.myTank()?.pos ?? null, aim: () => game.aim, setAim: c => game.setAim(c) })
  const rig = createCameraRig(stage.camera, canvas, ground)
  const fx = createEffects(stage, ground)
  // on your own turn the gun turns with the view, so what you look at is what you aim at
  rig.onTurn = yaw => { if (game.canAct()) game.setAim({ heading: yaw + Math.PI }) }
  const trees = createScenery(stage.scene, stage.low)
  trees.populate(demo)
  trees.clearAround(0, 0, 30)
  const splinter = (x: number, y: number, z: number) => fx.splinter(x, y, z)
  const tracks = createTracks(stage.scene)
  stage.onLightning = () => audio.blast(44, 650)
  /** things still burning: charred trees, for a while */
  let embers: { x: number; y: number; z: number; until: number }[] = []
  const light = (cells: number[]) => { for (const p of trees.burn(cells, terrain)) embers.push({ ...p, until: stage.time() + 14 }) }
  /** real seconds of slow motion left, for the shot that ends a round */
  let slowLeft = 0
  let seaShown = WATER_Y
  // a light that rides with the shell in flight; it matters most at night
  const tracer = new THREE.PointLight(0xffd9a0, 0, 46, 1.6)
  stage.scene.add(tracer)
  const units = new Map<string, Unit>()
  let link: Link | null = null
  let play: Playback | null = null
  let liveFires: number[][] = []

  // smoke clouds and magnets left on the ground by shells
  let liveFields: Field[] = []
  const fieldObjs: THREE.Group[] = []
  const puffGeo = new THREE.IcosahedronGeometry(1, 2)
  const puffMat = new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 1, transparent: true, opacity: 0.62, depthWrite: false })
  const magPost = new THREE.CylinderGeometry(0.25, 0.4, 2.4, 10).translate(0, 1.2, 0)
  const magHead = new THREE.TorusGeometry(0.9, 0.28, 10, 20, Math.PI).translate(0, 2.4, 0)
  const magMat = new THREE.MeshStandardMaterial({ color: 0x55121c, emissive: 0xff3355, emissiveIntensity: 1.6, roughness: 0.4, metalness: 0.6 })
  const magRing = new THREE.RingGeometry(2.6, 3, 40).rotateX(-Math.PI / 2)
  const magRingMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.4, 0.6), transparent: true, opacity: 0.7, depthWrite: false })
  function syncFields(): void {
    for (const o of fieldObjs.splice(0)) stage.scene.remove(o)
    for (const f of mode === 'match' ? liveFields : []) {
      const g = new THREE.Group()
      const y = ground(f.x, f.z)
      if (f.kind === 'smoke') {
        // a heap of soft balls, laid out the same way every time for the same spot
        const rng = makeRng(Math.round(f.x * 31 + f.z * 17) >>> 0)
        for (let i = 0; i < 14; i++) {
          const a = rng.range(0, Math.PI * 2), d = rng.range(0, f.r * 0.7), s = rng.range(0.28, 0.5) * f.r
          const puff = new THREE.Mesh(puffGeo, puffMat)
          puff.position.set(Math.cos(a) * d, s * rng.range(0.3, 0.8), Math.sin(a) * d)
          puff.scale.set(s, s * 0.75, s)
          g.add(puff)
        }
      } else {
        const ring = new THREE.Mesh(magRing, magRingMat)
        ring.position.y = 0.15
        g.add(new THREE.Mesh(magPost, magMat), new THREE.Mesh(magHead, magMat), ring)
        g.userData.ring = ring
      }
      g.position.set(f.x, y, f.z)
      fieldObjs.push(g)
      stage.scene.add(g)
    }
  }
  // buildings: stone towers and walls that stand until they are shot down
  const structObjs = new Map<number, THREE.Group>()
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8f897c, roughness: 0.95, metalness: 0.02 })
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1d1b19, roughness: 1 })
  const unitBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  function buildStruct(b: Struct): THREE.Group {
    const g = new THREE.Group()
    const mat = stoneMat.clone()
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = mat) => {
      const mesh = new THREE.Mesh(unitBox, m)
      mesh.scale.set(w, h, d)
      mesh.position.set(x, y, z)
      mesh.castShadow = mesh.receiveShadow = true
      g.add(mesh)
    }
    box(b.w, b.h, b.d, 0, 0, 0)
    if (b.kind === 'tower') {
      // a wider top with teeth, a footing, and slits to look out of
      box(b.w + 1.2, 1, b.d + 1.2, 0, b.h, 0)
      box(b.w + 1, 1.6, b.d + 1, 0, 0, 0)
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) box(1.3, 1.3, 1.3, sx * (b.w / 2), b.h + 1, sz * (b.d / 2))
      for (const side of [-1, 1]) {
        box(0.7, 2.2, 0.2, 0, b.h * 0.6, side * (b.d / 2 + 0.02), darkMat)
        box(0.2, 2.2, 0.7, side * (b.w / 2 + 0.02), b.h * 0.6, 0, darkMat)
      }
    } else {
      // a wall with a row of teeth along the top
      const long = Math.max(b.w, b.d), alongX = b.w >= b.d
      for (let i = -3; i <= 3; i++) box(alongX ? 1.4 : b.w + 0.2, 1.1, alongX ? b.d + 0.2 : 1.4, alongX ? (i * long) / 7 : 0, b.h, alongX ? 0 : (i * long) / 7)
    }
    g.userData.mat = mat
    g.position.set(b.x, b.y, b.z)
    return g
  }
  function syncStructs(list: Struct[]): void {
    const keep = new Set(list.map(b => b.id))
    for (const [id, obj] of structObjs) if (!keep.has(id)) { stage.scene.remove(obj); structObjs.delete(id) }
    for (const b of list) {
      let obj = structObjs.get(b.id)
      // a new round reuses the numbers for buildings somewhere else
      if (obj && (obj.position.x !== b.x || obj.position.z !== b.z)) { stage.scene.remove(obj); obj = undefined }
      if (!obj) { obj = buildStruct(b); structObjs.set(b.id, obj); stage.scene.add(obj) }
      scorch(obj, b.hp / b.max)
    }
  }
  /** a damaged building darkens */
  const scorch = (obj: THREE.Group, left: number) => (obj.userData.mat as THREE.MeshStandardMaterial).color.setHex(0x8f897c).lerp(new THREE.Color(0x2a2622), Math.min(0.7, (1 - left) * 0.9))

  // king of the hill: the ground that pays
  const hillMark = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 72).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 2.6, 1.1), transparent: true, opacity: 0.85, depthWrite: false, depthTest: false }))
  const hillBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 60, 12, 1, true).translate(0, 30, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 2.6, 1.1), transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }))
  hillMark.visible = hillBeam.visible = false
  hillMark.renderOrder = 5
  stage.scene.add(hillMark, hillBeam)

  // capture the crate: the gold prize, and a ring where you started
  const prizeObj = new THREE.Group()
  const prizeBox = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 2.2), new THREE.MeshStandardMaterial({ color: 0xffc23d, emissive: 0xff9a00, emissiveIntensity: 0.9, metalness: 0.7, roughness: 0.3 }))
  const prizeBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 50, 10, 1, true).translate(0, 25, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.9, 0.4), transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }))
  prizeObj.add(prizeBox, prizeBeam)
  const baseMark = new THREE.Mesh(new THREE.RingGeometry(8.3, 9, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.6, 2.8), transparent: true, opacity: 0.8, depthWrite: false, depthTest: false }))
  prizeObj.visible = baseMark.visible = false
  baseMark.renderOrder = 5
  stage.scene.add(prizeObj, baseMark)
  let prizeHeld = false

  // where lightning will land next turn
  const boltMark = new THREE.Mesh(new THREE.RingGeometry(6.6, 8, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.4, 0.8), transparent: true, opacity: 0.8, depthWrite: false, depthTest: false }))
  boltMark.visible = false
  boltMark.renderOrder = 5
  stage.scene.add(boltMark)
  /** in fog, tanks far from yours lose their name and hull bar */
  const lostInFog = (x: number, z: number) => {
    const me = store.myTank()
    return store.view?.weather === 'fog' && !!me && Math.hypot(me.pos.x - x, me.pos.z - z) > FOG_SIGHT + 10
  }
  const inSmoke = (x: number, z: number) => liveFields.some(f => f.kind === 'smoke' && Math.hypot(f.x - x, f.z - z) < f.r)
  let turnKey = ''
  let fired = false
  let dirty = false
  let lastSent = 0

  const guide = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.2, 10, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.1, 0.8), transparent: true, opacity: 0.9, fog: false }),
    18,
  )
  guide.frustumCulled = false
  guide.visible = false
  stage.scene.add(guide)
  const m4 = new THREE.Matrix4()

  // supply crates lying about the map
  const crates = new Map<number, THREE.Group>()
  const dropCrate = (id: number) => { const c = crates.get(id); if (c) { stage.scene.remove(c); crates.delete(id) } }
  function syncCrates(list: { id: number; x: number; y: number; z: number }[]): void {
    const keep = new Set(list.map(c => c.id))
    for (const id of [...crates.keys()]) if (!keep.has(id)) dropCrate(id)
    for (const c of list) {
      let obj = crates.get(c.id)
      if (!obj) { obj = buildCrate(); obj.rotation.y = c.id * 1.7; crates.set(c.id, obj); stage.scene.add(obj) }
      obj.position.set(c.x, c.y, c.z)
    }
  }

  // your own side's mines: a plate in the dirt with a slow red blink
  const mineGeo = new THREE.CylinderGeometry(0.85, 1.0, 0.22, 14), mineMat = new THREE.MeshStandardMaterial({ color: 0x2a2d2f, roughness: 0.5, metalness: 0.7 })
  const blinkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.4, 0.3) })
  const blinkGeo = new THREE.SphereGeometry(0.16, 8, 6)
  const mines = new Map<number, THREE.Group>()
  function syncMines(): void {
    const list = mode === 'match' ? store.mines : []
    const keep = new Set(list.map(k => k.id))
    for (const [id, obj] of mines) if (!keep.has(id)) { stage.scene.remove(obj); mines.delete(id) }
    for (const k of list) {
      let obj = mines.get(k.id)
      if (!obj) {
        obj = new THREE.Group()
        const lampDot = new THREE.Mesh(blinkGeo, blinkMat)
        lampDot.position.y = 0.2
        obj.add(new THREE.Mesh(mineGeo, mineMat), lampDot)
        obj.userData.dot = lampDot
        mines.set(k.id, obj)
        stage.scene.add(obj)
      }
      obj.position.set(k.x, ground(k.x, k.z) + 0.1, k.z)
    }
  }

  // choosing a spot on the ground for a teleport or a decoy
  const pickRing = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.8, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.4, 2.2), transparent: true, opacity: 0.85, depthTest: false, fog: false }))
  pickRing.visible = false
  stage.scene.add(pickRing)
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
  /** Where a screen point meets the ground, found by walking along the ray. */
  function groundUnder(clientX: number, clientY: number): THREE.Vector3 | null {
    const r = canvas.getBoundingClientRect()
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ndc, stage.camera)
    const o = ray.ray.origin, d = ray.ray.direction, p = new THREE.Vector3()
    let prev = 0
    for (let t = 1; t < 700; t += 1.5) {
      p.copy(o).addScaledVector(d, t)
      if (p.y <= ground(p.x, p.z)) {
        // close in on the crossing
        let a = prev, b = t
        for (let i = 0; i < 8; i++) { const m = (a + b) / 2; p.copy(o).addScaledVector(d, m); if (p.y <= ground(p.x, p.z)) b = m; else a = m }
        p.copy(o).addScaledVector(d, b)
        return Math.abs(p.x) <= 128 && Math.abs(p.z) <= 128 ? p : null
      }
      prev = t
    }
    return null
  }
  let pressAt: { x: number; y: number } | null = null
  canvas.addEventListener('pointerdown', e => { pressAt = { x: e.clientX, y: e.clientY } })
  canvas.addEventListener('pointermove', e => {
    if (!game.picking) { pickRing.visible = false; return }
    const p = groundUnder(e.clientX, e.clientY)
    pickRing.visible = !!p
    if (p) pickRing.position.set(p.x, p.y + 0.5, p.z)
  })
  canvas.addEventListener('pointerup', e => {
    const item = game.picking
    // a click, not the end of a drag
    if (!item || !pressAt || Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 6) return
    const p = groundUnder(e.clientX, e.clientY)
    if (!p) return
    link?.act({ a: 'use', item, x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 })
    game.picking = null
    pickRing.visible = false
    store.emit()
  })
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && game.picking) { game.picking = null; pickRing.visible = false; store.emit() } })

  // the arc of your own last shot, to correct from
  const trace = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: new THREE.Color(1.6, 1.6, 1.8), dashSize: 1.2, gapSize: 1.4, transparent: true, opacity: 0.55, fog: false }))
  const traceEnd = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.5, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.6, 1.8), transparent: true, opacity: 0.6, fog: false, depthTest: false }))
  trace.frustumCulled = false
  trace.visible = traceEnd.visible = false
  let hasTrace = false
  stage.scene.add(trace, traceEnd)
  function keepTrace(events: SimEvent[]): void {
    const path = events.find(e => e.k === 'path')
    if (!path || path.k !== 'path' || path.pts.length < 6) return
    trace.geometry.dispose()
    trace.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(path.pts, 3))
    trace.computeLineDistances()
    const n = path.pts.length
    traceEnd.position.set(path.pts[n - 3], path.pts[n - 2] + 0.4, path.pts[n - 1])
    hasTrace = true
  }
  /** how far the camera is from a point: sound arrives later and duller from far away */
  const heardFrom = (x: number, y: number, z: number) => Math.hypot(stage.camera.position.x - x, stage.camera.position.y - y, stage.camera.position.z - z)

  const game: Game = {
    aim: { heading: 0, elevation: 45, power: 50, weapon: 'slug' },
    toast: () => {},
    emote(id, text) {
      const u = units.get(id)
      if (u && u.model.group.visible) { fx.bubble(u.model.group, text); audio.emote() }
    },
    lookAt(id) {
      const t = store.view?.tanks.find(k => k.id === id)
      if (t) { rig.target(t.pos.x, t.pos.y + 2, t.pos.z); rig.frame(42, 0.4) }
    },
    picking: null,
    useGear(item) {
      if (!game.canAct()) return
      if (item === 'calm' || item === 'mine') { link?.act({ a: 'use', item }); return }
      game.picking = game.picking === item ? null : item
      if (game.picking) game.toast(say(item === 'teleport' ? 'game.pick.teleport' : 'game.pick.decoy'))
      store.emit()
    },
    unlock: () => { fired = false; store.emit() },
    setLink: l => { link = l },
    edit: t => {
      editing = t
      if (t) {
        mode = 'edit'
        terrain = t
        ;(land.rebuild(t), stage.shoreline(land.group))
        trees.clearAround(0, 0, 500)
        seat([])
        fx.clear()
        stage.setMood(0); audio.mood(0)
        stage.setWater(WATER_Y)
        rig.spin = 0
        rig.target(0, 14, 0)
        rig.frame(210, 0.75)
      } else sync()
    },
    groundAt: (x, y) => { const p = groundUnder(x, y); return p ? { x: p.x, z: p.z } : null },
    patch: p => { land.sync(p); stage.shoreline(land.group) },
    yaw: () => rig.yaw,
    busy: () => !!play,
    canAct: () => store.myTurn() && !fired && !play,
    setAim(change) {
      if (!game.canAct()) return
      const a = game.aim
      if (change.heading !== undefined) a.heading = wrap(change.heading)
      if (change.elevation !== undefined) a.elevation = clamp(change.elevation, ELEV_MIN, ELEV_MAX)
      if (change.power !== undefined) a.power = clamp(change.power, POWER_MIN, POWER_MAX)
      if (change.weapon !== undefined && (store.me()?.ammo[change.weapon] ?? 0) > 0) a.weapon = change.weapon
      dirty = true
      units.get(store.you)?.model.setAim(a.heading, a.elevation)
      if (change.heading !== undefined || change.elevation !== undefined) audio.servo()
      if (change.heading !== undefined) rig.behind(a.heading)
      store.emit()
    },
    fire() {
      if (!game.canAct()) return
      if (!link?.act({ a: 'fire', aim: { ...game.aim } })) return game.toast(say('game.notConnected'))
      fired = true
      store.emit()
    },
    drive(dir) {
      // out of fuel: a held key or button should stop quietly, not ask the server again and again
      if (!game.canAct() || (store.myTank()?.fuel ?? 0) < 2) return
      link?.act({ a: 'drive', dx: Math.cos(game.aim.heading) * 2 * dir, dz: Math.sin(game.aim.heading) * 2 * dir })
    },
    setRate(r) { rate = Number.isFinite(r) ? Math.max(0, Math.min(8, r)) : 1 },
    skip() {
      const p = play
      if (!p) return
      settle(p.events.slice(p.idx))
      for (const f of p.flying) removeShell(f.obj)
      play = null
      skipped = true
      endReplay()
      rig.follow(null)
      p.done()
    },
    async handle(e, instant) {
      const v = store.view
      if (!v) return
      if (instant && (e.e === 'shot' || e.e === 'burn')) return settle(e.events)
      if (e.e === 'aim') {
        const t = v.tanks.find(k => k.id === e.id)
        if (!t || e.id === store.you) return
        Object.assign(t, e.aim)
        units.get(e.id)?.model.setAim(e.aim.heading, e.aim.elevation)
      } else if (e.e === 'moved') {
        const t = v.tanks.find(k => k.id === e.id)
        if (!t) return
        const from = t.pos, far = Math.hypot(e.pos.x - from.x, e.pos.z - from.z)
        if (far < 4) tracks.add(terrain, e.pos.x, e.pos.z, Math.atan2(e.pos.z - from.z, e.pos.x - from.x))
        else {
          // a teleport: gone from here in a flash, and there in another
          fx.pop({ x: from.x, y: from.y + 2, z: from.z }, 0x9dfff0)
          fx.pop({ x: e.pos.x, y: e.pos.y + 2, z: e.pos.z }, 0x9dfff0)
          audio.buy()
        }
        t.pos = e.pos
        t.fuel = e.fuel
        units.get(e.id)?.model.group.position.set(e.pos.x, e.pos.y, e.pos.z)
        trees.clearAround(e.pos.x, e.pos.z, 5)
        audio.engine()
        if (e.id === v.turn) rig.target(e.pos.x, e.pos.y + 2, e.pos.z)
        store.emit()
      } else if (e.e === 'burn') {
        await run(e.events.map(ev => ({ ...ev, t: 0.2 })))
      } else if (e.e === 'shot') {
        const t = v.tanks.find(k => k.id === e.shooter)
        if (t) {
          Object.assign(t, e.aim)
          units.get(e.shooter)?.model.setAim(e.aim.heading, e.aim.elevation)
          fx.muzzle(muzzle(t), aimDir(e.aim.heading, e.aim.elevation))
          units.get(e.shooter)?.model.recoil()
        }
        audio.fire(e.aim.weapon, t ? heardFrom(t.pos.x, t.pos.y, t.pos.z) : 0)
        const who = store.player(e.shooter)
        if (e.shooter !== store.you && who) game.toast(say('game.fires', { name: nm(who.name), weapon: say(`weapon.${e.aim.weapon}.name`) }))
        const me = store.me()
        if (e.shooter === store.you && me && e.aim.weapon !== 'slug') me.ammo[e.aim.weapon] = Math.max(0, me.ammo[e.aim.weapon] - 1)
        if (e.shooter === store.you) keepTrace(e.events)
        skipped = false
        await run(e.events, e.pickups, !!e.final)
        // by now the server may be a turn ahead; whatever it sent waits its turn behind this, so the match itself is untouched
        const cam = planKillCam({ effect: e, you: store.you, phase: store.view?.phase, tanks: store.view?.tanks ?? [], skipped, hidden: document.hidden, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches })
        // one second showing at most: the player it knocked out gets the kill cam in place of the round's replay
        if (cam) await killCam(cam)
        else if (e.final && !skipped && !document.hidden) await replay(e.events)
      }
    },
  }

  /** Applies what events did to the ground without showing them; the state that follows corrects the rest. */
  function settle(events: SimEvent[]): void {
    for (const e of events) {
      if (e.k !== 'terrain' || !store.terrain) continue
      applyPatch(store.terrain, e)
      land.sync(e)
      stage.shoreline(land.group)
      trees.onPatch(e, store.terrain, () => {})
    }
  }

  function removeShell(obj: THREE.Object3D): void {
    stage.scene.remove(obj)
    obj.traverse(o => {
      const m = o as THREE.Mesh
      m.geometry?.dispose()
      // shells borrow the vehicles' shared metals; only what was made for this shell is released
      const key = m.userData.mat as string | undefined
      const mat = m.material as THREE.Material | undefined
      if (mat && (!key || key === 'paint' || key === 'beacon' || key === 'lamp')) mat.dispose()
    })
  }

  function run(events: SimEvent[], pickups: Pickup[] = [], final = false): Promise<void> {
    return new Promise(done => {
      let end = 0
      for (const e of events) end = Math.max(end, e.k === 'path' ? e.t + (e.pts.length / 3 - 1) * e.dt : e.t)
      play = { events, idx: 0, time: 0, end: end + 1, flying: [], done, pickups: [...pickups], final }
      guide.visible = false
      store.emit()
    })
  }

  /**
   * Shows the shot that ended the round once more, from beside the tank it finished: the last seconds of the
   * shell's flight and the hit. Only pictures and sound; the ground and the tanks stay as the shot left them.
   */
  function replay(events: SimEvent[]): Promise<void> {
    const death = [...events].reverse().find(e => e.k === 'death' && !tankOf(e.tank)?.decoy) as Extract<SimEvent, { k: 'death' }> | undefined
    const u = death && units.get(death.tank)
    if (!death || !u) return Promise.resolve()
    const start = Math.max(0, death.t - 2)
    const shown = events.filter(e => e.k === 'path' || (e.t >= start && (e.k === 'blast' || e.k === 'death')))
    return new Promise(done => {
      // the tank stands again until the shell arrives
      u.model.setWreck(false)
      u.wreck = false
      slowLeft = 0
      document.body.classList.remove('finale')
      document.body.classList.add('replay')
      const p = u.model.group.position
      rig.follow(null)
      rig.target(p.x, p.y + 2, p.z, true)
      rig.frame(30, 0.22)
      rig.yaw += 1.9
      play = { events: shown, idx: 0, time: start, end: death.t + 1.3, flying: [], done: () => { endReplay(); done() }, pickups: [], final: false, replay: true }
    })
  }
  /**
   * The kill cam: the shot that knocked the local player out, once more, from the shooter's side of the field and
   * riding with the shell. Like the round's replay it is pictures and sound only.
   */
  let camBar: HTMLElement | null = null
  let yawBefore = 0
  function killCam(plan: KillCamPlan): Promise<void> {
    const u = units.get(plan.victim), from = tankOf(plan.shooter), host = document.getElementById('ui')
    if (!u || !from || !host) return Promise.resolve()
    return new Promise(done => {
      u.model.setWreck(false)
      u.wreck = false
      slowLeft = 0
      document.body.classList.remove('finale')
      document.body.classList.add('killcam')
      const who = store.player(plan.shooter)
      camBar = h('div', { class: 'killcam-bar' },
        h('p', { role: 'status' }, say('killcam.by', { name: who ? nm(who.name) : say('someone') })),
        h('button', { type: 'button', class: 'tiny', onclick: () => game.skip() }, say('killcam.skip')))
      host.append(camBar)
      // the camera stands on the shooter's side of the tank that was hit, so the shell flies away from it
      const p = u.model.group.position
      yawBefore = rig.yaw
      const yaw = Math.atan2(from.pos.z - p.z, from.pos.x - p.x)
      rig.behind(yaw + Math.PI)
      rig.yaw = yaw
      rig.follow(null)
      if (plan.start === 0) {
        const gun = muzzle(from)
        rig.target(gun.x, gun.y, gun.z, true)
        fx.muzzle(gun, aimDir(from.heading, from.elevation))
        units.get(plan.shooter)?.model.recoil()
      } else rig.target(p.x, p.y + 2, p.z, true)
      rig.frame(36, 0.3)
      play = { events: plan.events, idx: 0, time: plan.start, end: plan.end, flying: [], done: () => { endReplay(); done() }, pickups: [], final: false, replay: true, speed: plan.speed, cam: true }
    })
  }
  function endReplay(): void {
    if (document.body.classList.contains('killcam')) {
      document.body.classList.remove('killcam')
      camBar?.remove()
      camBar = null
      // back to the view the player had
      rig.follow(null)
      rig.behind(yawBefore + Math.PI)
      rig.frame(46, 0.5)
    } else if (!document.body.classList.contains('replay')) return
    document.body.classList.remove('replay')
    // whatever the replay stood back up is a wreck again
    for (const t of store.view?.tanks ?? []) {
      const u = units.get(t.id)
      if (u && !t.alive && !t.decoy && !u.wreck) { u.model.setWreck(true); u.wreck = true }
    }
  }
  let skipped = false
  /** 1 everywhere but in a whole-match replay, which can be sped up or held still */
  let rate = 1

  function tankOf(id: string): Tank | undefined {
    return store.view?.tanks.find(t => t.id === id)
  }

  function onEvent(e: SimEvent): void {
    if (play?.replay) {
      if (e.k === 'path') {
        const obj = buildShell(e.kind)
        obj.position.set(e.pts[0], e.pts[1], e.pts[2])
        stage.scene.add(obj)
        play.flying.push({ ev: e, obj, prev: obj.position.clone(), whistled: true })
      } else if (e.k === 'blast') {
        fx.blast(e.pos, e.r, e.kind)
        audio.blast(e.r, heardFrom(e.pos.x, e.pos.y, e.pos.z), e.kind)
        rig.addShake(fx.shakeFrom(e.pos, e.r, stage.camera))
      } else if (e.k === 'death') {
        const u = units.get(e.tank)
        if (u && !tankOf(e.tank)?.decoy) {
          const p = u.model.group.position
          fx.debris({ x: p.x, y: p.y, z: p.z }, u.model.color)
          fx.blast({ x: p.x, y: p.y + 1, z: p.z }, 9, 'heavy')
          u.model.setWreck(true)
          u.wreck = true
          audio.blast(14, heardFrom(p.x, p.y, p.z))
          if (play.cam) { rig.follow(null); rig.target(p.x, p.y + 2, p.z) }
        }
      }
      return
    }
    switch (e.k) {
      case 'path': {
        const obj = buildShell(e.kind)
        obj.position.set(e.pts[0], e.pts[1], e.pts[2])
        stage.scene.add(obj)
        play!.flying.push({ ev: e, obj, prev: obj.position.clone(), whistled: e.kind === 'frag' || e.kind === 'roller' || e.kind === 'lance' })
        break
      }
      case 'blast':
        fx.blast(e.pos, e.r, e.kind)
        if (e.pos.y < WATER_Y + 0.6 && ground(e.pos.x, e.pos.z) < WATER_Y + 0.4) audio.splash(heardFrom(e.pos.x, e.pos.y, e.pos.z))
        audio.blast(e.r, heardFrom(e.pos.x, e.pos.y, e.pos.z), e.kind)
        rig.addShake(fx.shakeFrom(e.pos, e.r, stage.camera))
        rig.target(e.pos.x, e.pos.y, e.pos.z)
        break
      case 'terrain':
        if (store.terrain) {
          applyPatch(store.terrain, e)
          land.sync(e)
          stage.shoreline(land.group)
          trees.onPatch(e, store.terrain, splinter)
        }
        break
      case 'struct': {
        const b = store.view?.structs?.find(k => k.id === e.id), obj = structObjs.get(e.id)
        if (b && obj) scorch(obj, e.hp / b.max)
        break
      }
      case 'collapse': {
        const obj = structObjs.get(e.id)
        if (obj) {
          const at = { x: obj.position.x, y: obj.position.y + 3, z: obj.position.z }
          fx.blast(at, 9, 'mud')
          audio.blast(12, heardFrom(at.x, at.y, at.z))
          stage.scene.remove(obj)
          structObjs.delete(e.id)
        }
        break
      }
      case 'bolt':
        fx.blast(e.pos, 7, 'lance')
        audio.blast(40, heardFrom(e.pos.x, e.pos.y, e.pos.z))
        rig.addShake(fx.shakeFrom(e.pos, 14, stage.camera))
        rig.target(e.pos.x, e.pos.y, e.pos.z)
        break
      case 'field':
        liveFields = [...liveFields, { kind: e.kind, ...e.pos, r: e.r, turnsLeft: 1 }]
        syncFields()
        fx.pop(e.pos, SHELL_COLOR[e.kind])
        audio.hit()
        break
      case 'fire':
        liveFires = [...liveFires, e.cells]
        light(e.cells)
        fx.setFires(liveFires, store.terrain)
        break
      case 'hit': {
        const t = tankOf(e.tank)
        if (t) { t.hp = e.hp; t.shield = e.shield }
        const u = units.get(e.tank)
        if (u) {
          const p = u.model.group.position
          fx.number({ x: p.x, y: p.y, z: p.z }, `-${e.dmg}`, e.tank === store.you ? '#ff6b4a' : '#ffc857')
          u.model.setShield(e.shield > 0)
          u.model.setDamage(1 - e.hp / 100)
          audio.hit(heardFrom(p.x, p.y, p.z), e.shield > 0); if (t?.target) audio.targetHit(heardFrom(p.x, p.y, p.z))
        }
        store.emit()
        break
      }
      case 'fall': {
        const t = tankOf(e.tank), u = units.get(e.tank)
        if (t) t.pos = { ...e.to }
        if (u) {
          const from = u.model.group.position.y
          u.model.group.position.x = e.to.x
          u.model.group.position.z = e.to.z
          const drop = Math.abs(from - e.to.y)
          u.fall = { from, to: e.to.y, age: 0, span: clamp(Math.sqrt(drop) * (e.chute ? 0.35 : 0.2), 0.2, 1.6) }
          u.model.setChute(e.chute)
          if (from - e.to.y > 3) audio.fall()
        }
        break
      }
      case 'death': {
        const t = tankOf(e.tank), u = units.get(e.tank)
        if (t) t.alive = false
        if (u) {
          const p = u.model.group.position
          fx.debris({ x: p.x, y: p.y, z: p.z }, u.model.color)
          fx.blast({ x: p.x, y: p.y + 1, z: p.z }, 9, 'heavy')
          // a real tank leaves a burning wreck; a decoy just goes
          if (t?.decoy) u.model.group.visible = false
          else { u.model.setWreck(true); u.wreck = true }
          if (play?.final) {
            slowLeft = 1.9
            document.body.classList.add('finale')
            rig.target(p.x, p.y + 2, p.z)
            rig.frame(34, 0.4)
          }
        }
        if (t?.decoy) game.toast(say('game.decoy'))
        audio.blast(14, u ? heardFrom(u.model.group.position.x, u.model.group.position.y, u.model.group.position.z) : 0)
        const dead = store.player(e.tank), by = store.player(e.by)
        if (dead) game.toast(e.by === e.tank || !by ? say('game.out', { name: nm(dead.name) }) : say('game.kill', { by: nm(by.name), name: nm(dead.name) }))
        store.emit()
        break
      }
      case 'miss':
        game.toast(say('game.miss'))
        break
    }
  }

  function stepPlayback(dt: number): void {
    const p = play
    if (!p) return
    p.time += dt
    while (p.idx < p.events.length && p.events[p.idx].t <= p.time) onEvent(p.events[p.idx++])
    for (let i = p.pickups.length - 1; i >= 0; i--) {
      const k = p.pickups[i]
      if (k.t > p.time) continue
      p.pickups.splice(i, 1)
      const obj = crates.get(k.id)
      if (obj) {
        fx.pop({ x: obj.position.x, y: obj.position.y + 1, z: obj.position.z }, 0xffc857)
        fx.number({ x: obj.position.x, y: obj.position.y, z: obj.position.z }, crateText(k.text), '#ffe08a')
      }
      dropCrate(k.id)
      audio.buy()
      const who = store.player(k.by)
      game.toast(k.by === store.you ? say('game.crate.you', { what: crateText(k.text) }) : say('game.crate.other', { name: who ? nm(who.name) : say('someone'), what: crateText(k.text) }))
    }
    for (let i = p.flying.length - 1; i >= 0; i--) {
      const f = p.flying[i], pts = f.ev.pts, count = pts.length / 3
      const at = (p.time - f.ev.t) / f.ev.dt
      const a = Math.floor(at)
      if (a >= count - 1) {
        if (f.ev.kind === 'scatter' || f.ev.kind === 'airburst') {
          fx.pop({ x: pts[pts.length - 3], y: pts[pts.length - 2], z: pts[pts.length - 1] }, SHELL_COLOR[f.ev.kind])
          audio.hit()
        }
        removeShell(f.obj)
        p.flying.splice(i, 1)
        continue
      }
      const k = at - a, j = a * 3
      f.prev.copy(f.obj.position)
      f.obj.position.set(pts[j] + (pts[j + 3] - pts[j]) * k, pts[j + 1] + (pts[j + 4] - pts[j + 1]) * k, pts[j + 2] + (pts[j + 5] - pts[j + 2]) * k)
      const dir = f.obj.position.clone().sub(f.prev)
      if (!f.whistled && dir.y < 0) {
        // over the top of its arc: the shell is heard coming down
        f.whistled = true
        const left = (count - 1 - at) * f.ev.dt
        if (left > 0.7) audio.whistle(left, heardFrom(pts[pts.length - 3], pts[pts.length - 2], pts[pts.length - 1]))
      }
      const body = f.obj.userData.body as THREE.Object3D
      if (f.obj.userData.spin) body.rotation.z -= dt * 9
      else if (dir.lengthSq() > 1e-6) body.quaternion.setFromUnitVectors(X, dir.normalize())
      fx.spark(f.obj.position, SHELL_COLOR[f.ev.kind])
      if (f.ev.kind !== 'frag') fx.spark(f.prev, SHELL_COLOR[f.ev.kind])
    }
    if (!p.replay) rig.follow(p.flying[0]?.obj ?? null)
    else if (p.cam && p.time < p.end - KILLCAM_TAIL) rig.follow(p.flying[0]?.obj ?? null)
    if (p.idx >= p.events.length && p.flying.length === 0 && p.time >= p.end) {
      play = null
      rig.follow(null)
      p.done()
    }
  }

  interface Seat { wreck: boolean; id: string; name: string; color: number; body: number; paint?: number; x: number; y: number; z: number; heading: number; elevation: number; alive: boolean; hp: number; shield: number; active: boolean }

  function seat(list: Seat[]): void {
    const keep = new Set(list.map(s => s.id))
    for (const [id, u] of units) {
      if (keep.has(id)) continue
      stage.scene.remove(u.model.group)
      u.model.dispose()
      units.delete(id)
    }
    for (const s of list) {
      let u = units.get(s.id)
      if (u && (u.model.body !== s.body || u.model.color !== s.color || u.model.paint !== (s.paint ?? 0))) {
        stage.scene.remove(u.model.group)
        u.model.dispose()
        u = undefined
      }
      if (!u) {
        u = { model: buildTank(s.body, s.color, s.paint ?? 0), fall: null }
        units.set(s.id, u)
        stage.scene.add(u.model.group)
      }
      const g = u.model.group
      if (!play) {
        g.position.set(s.x, s.y, s.z)
        u.fall = null
        u.model.setChute(false)
        g.visible = s.alive || s.wreck
        u.model.setWreck(s.wreck)
        u.wreck = s.wreck
        u.model.setShield(s.alive && s.shield > 0)
        u.model.setDamage(1 - s.hp / 100)
      }
      if (!(s.id === store.you && store.myTurn())) u.model.setAim(s.heading, s.elevation)
      // lamps on at night
      const lit = stage.night() && !stage.low
      if (lit && !u.lamp) {
        u.lamp = new THREE.SpotLight(0xfff0cf, 2600, 80, 0.6, 0.7, 1.3)
        u.lamp.position.set(2.5, 2.6, 0)
        u.lamp.target.position.set(16, 0, 0)
        g.add(u.lamp, u.lamp.target)
      } else if (!lit && u.lamp) { g.remove(u.lamp, u.lamp.target); u.lamp.dispose(); u.lamp = undefined }
      if (u.lamp) u.lamp.visible = s.alive
      u.model.setLabel(s.name, s.hp, s.shield, s.active)
      // your own tank's name always shows; anyone else in smoke is just a shape in the cloud
      u.model.setHidden(s.id !== store.you && (inSmoke(u.model.group.position.x, u.model.group.position.z) || lostInFog(u.model.group.position.x, u.model.group.position.z)))
    }
  }

  /** Lines tanks up on the demo ground: the menu backdrop and the lobby's view of who is in the room. */
  function showcase(list: { id: string; name: string; color: number; body: number; paint?: number }[]): Seat[] {
    const n = list.length, r = n <= 1 ? 0 : 7 + n * 1.3
    return list.map((p, i) => {
      const a = (i / n) * Math.PI * 2 + 0.5
      const x = Math.cos(a) * r, z = Math.sin(a) * r
      return { ...p, wreck: false, x, y: heightAt(demo, x, z), z, heading: a, elevation: 35, alive: true, hp: 100, shield: 0, active: false }
    })
  }

  function sync(): void {
    const v = store.view
    const battle = !!v && !!store.terrain && v.tanks.length > 0 && v.phase !== 'lobby'
    if (battle) {
      if (mode !== 'match' || shownRev !== store.terrainRev) {
        mode = 'match'
        shownRev = store.terrainRev
        terrain = store.terrain!
        ;(land.rebuild(terrain), stage.shoreline(land.group))
        trees.populate(terrain, land.shore())
        for (const t of v.tanks) trees.clearAround(t.pos.x, t.pos.z, 15)
        fx.clear()
        liveFires = []
        hasTrace = false
        tracks.clear()
        embers = []
        seaShown = WATER_Y
        game.picking = null
        // the sky follows the round's weather; in clear weather the time of day varies
        const hour = [0, 1, 2, 4][(v.code.charCodeAt(0) + v.code.charCodeAt(v.code.length - 1) + v.round) % 4]
        const weather = v.weather ?? 'clear'
        const moodIndex = forcedMood ?? (weather === 'fog' ? 5 : weather === 'clear' ? hour : 3)
        stage.setMood(moodIndex); audio.mood(moodIndex)
        const note = weather === 'clear' ? td(`sky.${moodIndex}`) : say(`weather.${weather}`)
        game.toast(say('game.round', { round: v.round + 1, rounds: v.config.rounds, note }))
        if (v.hill) setTimeout(() => game.toast(say('game.hill')), 2600)
        if (v.prize) setTimeout(() => game.toast(say('game.prize')), 2600)
        rig.spin = 0
        rig.frame(75, 0.5)
      }
      if (!play) { liveFires = v.fires; liveFields = v.fields ?? []; syncCrates(v.crates ?? []); for (const c of v.fires) light(c) }
      syncMines()
      syncFields()
      if (!play) syncStructs(mode === 'match' ? v.structs ?? [] : [])
      hillMark.visible = hillBeam.visible = mode === 'match' && !!v.hill
      if (v.hill) {
        const y = ground(v.hill.x, v.hill.z)
        hillMark.position.set(v.hill.x, y + 0.6, v.hill.z)
        hillMark.scale.setScalar(v.hill.r)
        hillBeam.position.set(v.hill.x, y, v.hill.z)
      }
      prizeObj.visible = mode === 'match' && !!v.prize; audio.prize(`${v.code}:${v.round}`, v.prize)
      if (v.prize) {
        const carried = v.prize.holder !== null, was = prizeHeld
        prizeHeld = carried
        prizeObj.position.set(v.prize.x, ground(v.prize.x, v.prize.z) + (carried ? 6 : 1.4), v.prize.z)
        if (carried && !was) game.toast(say('game.hasCrate', { name: store.player(v.prize.holder!) ? nm(store.player(v.prize.holder!)!.name) : say('someone') }))
      }
      const home = v.bases?.[store.you]
      baseMark.visible = mode === 'match' && !!home
      if (home) baseMark.position.set(home.x, ground(home.x, home.z) + 0.4, home.z)
      boltMark.visible = mode === 'match' && !!v.bolt; audio.boltWarning(v.bolt)
      if (v.bolt) boltMark.position.set(v.bolt.x, ground(v.bolt.x, v.bolt.z) + 0.3, v.bolt.z)
      const sea = v.water ?? WATER_Y
      stage.setWater(sea)
      if (sea > seaShown + 0.01) {
        if (seaShown <= WATER_Y + 0.01) game.toast(say('game.sudden'))
        seaShown = sea
      }
      if (!game.canAct()) game.picking = null
      fx.setFires(liveFires, terrain)
      fx.setWind(v.wind)
      audio.setWind(Math.hypot(v.wind.x, v.wind.z))
      audio.setFire(liveFires.length > 0)
      audio.music(v.phase === 'playing' || v.phase === 'resolving' ? 'battle' : 'menu')
      seat(v.tanks.map(t => {
        // a decoy looks exactly like its owner's tank to everyone but the owner's side
        const p = store.player(t.decoy ?? t.id)
        const mine = !!t.decoy && (t.decoy === store.you || (v.config.teams && p?.team === store.me()?.team))
        return {
          wreck: !t.alive && !t.decoy, id: t.id, name: t.target ? say('label.target') : mine ? say('label.decoy') : p?.name ?? '?', color: p?.color ?? (t.target ? 0xf2f2ee : 0xffffff), body: p?.body ?? 0, paint: p?.paint, x: t.pos.x, y: t.pos.y, z: t.pos.z,
          heading: t.heading, elevation: t.elevation, alive: t.alive, hp: (t.hp * 100) / (t.max ?? 100), shield: t.shield, active: v.turn === t.id,
        }
      }))
      // the deadline is part of the key so that two turns in a row by the same player count as two
      const key = `${v.round}:${v.phase === 'playing' ? `${v.turn}:${v.turnEndsAt}` : ''}`
      if (key !== turnKey && v.phase === 'playing') {
        turnKey = key
        fired = false
        const t = v.tanks.find(k => k.id === v.turn)
        if (t) rig.target(t.pos.x, t.pos.y + 2, t.pos.z)
        if (v.turn === store.you && t) {
          const me = store.me()
          const weapon: WeaponId = me && me.ammo[game.aim.weapon] > 0 ? game.aim.weapon : 'slug'
          game.aim = { heading: t.heading, elevation: t.elevation, power: t.power, weapon }
          rig.behind(t.heading)
          rig.frame(46, 0.5)
          audio.turn()
          dirty = true
        }
      } else if (v.phase !== 'playing') turnKey = key
    } else {
      if (editing) return
      if (mode !== 'demo') {
        mode = 'demo'
        terrain = demo
        stage.setMood(0); audio.mood(0)
        stage.setWater(WATER_Y)
        tracks.clear()
        embers = []
        syncCrates([])
        syncMines()
        hasTrace = false
        ;(land.rebuild(demo), stage.shoreline(land.group))
        trees.populate(demo)
        trees.clearAround(0, 0, 30)
        fx.clear()
        fx.setFires([], null)
        fx.setWind({ x: 0, y: 0, z: 0 })
        turnKey = ''
      }
      audio.setWind(1.5)
      audio.setFire(false)
      audio.music('menu')
      rig.spin = 0.07
      rig.target(0, heightAt(demo, 0, 0) + 3, 0)
      rig.frame(v ? 34 + v.players.length * 2 : 40, 0.3)
      seat(showcase(v ? v.players : BODY_NAMES.map((_, i) => ({ id: 'demo' + i, name: td(`body.${i}.name`), color: PALETTE[[0, 1, 2, 4][i]], body: i }))))
    }
  }

  function drawGuide(): void {
    const me = store.myTank()
    guide.visible = !!me && game.canAct()
    trace.visible = traceEnd.visible = guide.visible && hasTrace
    if (!guide.visible || !me) return
    const a = game.aim, lance = a.weapon === 'lance'
    const start = muzzle({ ...me, heading: a.heading, elevation: a.elevation })
    const d = aimDir(a.heading, a.elevation)
    const sp = (a.power / 100) * MAX_SPEED * (me.barrel ?? 1) * (lance ? 2.2 : 1), g = GRAVITY * GRAVITY_MULT[store.view?.config.rules?.gravity ?? 'normal'] * (lance ? 0.25 : 1)
    const wind = store.view?.wind ?? { x: 0, y: 0, z: 0 }
    // only the first stretch of the arc is drawn: enough to read the angle, not enough to aim for you
    const span = 0.15 * ((2 * Math.max(4, d.y * sp)) / g) + 0.2
    const v = { x: d.x * sp, y: d.y * sp, z: d.z * sp }, p = { ...start }
    const steps = Math.max(1, Math.round(span / SIM_DT / guide.count))
    for (let i = 0; i < guide.count; i++) {
      for (let s = 0; s < steps; s++) {
        for (const f of liveFields) if (f.kind === 'magnet') pull(p, v, f)
        v.y -= g * SIM_DT
        if (!lance) { v.x += wind.x * SIM_DT; v.z += wind.z * SIM_DT }
        p.x += v.x * SIM_DT; p.y += v.y * SIM_DT; p.z += v.z * SIM_DT
      }
      m4.makeTranslation(p.x, p.y, p.z)
      guide.setMatrixAt(i, m4)
    }
    guide.instanceMatrix.needsUpdate = true
  }

  stage.onFrame((real, time) => {
    // the shot that settles a round plays its last moments slowly
    if (slowLeft > 0 && rate > 0) { slowLeft -= real; if (slowLeft <= 0) document.body.classList.remove('finale') }
    const dt = real * rate * (slowLeft > 0 ? 0.18 : play?.replay ? play.speed ?? 0.5 : 1)
    stepPlayback(dt)
    const shell = play?.flying[0]?.obj
    tracer.intensity = shell ? (stage.night() ? 420 : 90) : 0
    if (shell) tracer.position.copy(shell.position)
    embers = embers.filter(e => e.until > time)
    for (const e of embers) if (Math.random() < dt * 2.2) fx.smoulder(e.x + (Math.random() - 0.5) * 2, e.y - Math.random() * 2.5, e.z + (Math.random() - 0.5) * 2, true)
    for (const m of mines.values()) (m.userData.dot as THREE.Mesh).visible = time % 1.4 < 0.25
    if (prizeObj.visible) prizeBox.rotation.y = time * 1.2
    if (boltMark.visible) (boltMark.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.4 * Math.sin(time * 8)
    for (const o of fieldObjs) if (o.userData.ring) (o.userData.ring as THREE.Mesh).scale.setScalar(1 + 0.25 * Math.sin(time * 3))
    for (const [id, u] of units) {
      u.model.update(dt, time)
      if (u.wreck && u.model.group.visible && Math.random() < dt * 3.5) {
        const g = u.model.group.position
        fx.smoulder(g.x + (Math.random() - 0.5) * 1.6, g.y + 2.2, g.z + (Math.random() - 0.5) * 1.6, Math.random() < 0.35)
      }
      if (u.fall) {
        u.fall.age += dt
        const k = Math.min(1, u.fall.age / u.fall.span)
        u.model.group.position.y = u.fall.from + (u.fall.to - u.fall.from) * (k * k)
        if (k >= 1) { u.fall = null; u.model.setChute(false) }
      }
      if (mode === 'demo') {
        const base = Math.atan2(u.model.group.position.z, u.model.group.position.x)
        u.model.setAim(base + Math.sin(time * 0.5 + id.length + id.charCodeAt(id.length - 1)) * 0.7, 32 + Math.sin(time * 0.37 + id.charCodeAt(0)) * 16)
      }
    }
    drawGuide()
    if (dirty && game.canAct() && performance.now() - lastSent > 100) {
      dirty = false
      lastSent = performance.now()
      link?.act({ a: 'aim', aim: { ...game.aim } })
    }
    fx.update(dt)
    for (const c of crates.values()) (c.userData.beam as THREE.Mesh).scale.x = (c.userData.beam as THREE.Mesh).scale.z = 0.8 + Math.sin(time * 2.2 + c.rotation.y) * 0.2
    { const w = store.view?.wind; trees.update(stage.time(), w ? Math.min(1, Math.hypot(w.x, w.z) / 8) : 0.2) }
    rig.update(real)
  })

  store.subscribe(sync)
  sync()
  return game
}
