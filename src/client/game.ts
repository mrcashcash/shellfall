import { colours } from './colours'
import { buzz } from './haptics'
import { HOLD_RATE, beatFor } from './scene/show/beat'
import { matchRecord } from './progress'
import * as THREE from 'three'
import { gearEffect, modeRewards, upgradeDef } from '../shared/balance'
import { balanceOf, mapPhysics } from '../shared/match'
import { DRIVE_STEP, ELEV_MAX, ELEV_MIN, FOG_SIGHT, HALF, MAX_SPEED, MINE_TRIGGER, POWER_MAX, POWER_MIN, SIM_DT } from '../shared/constants'
import { placeProblem } from '../shared/placing'
import { directPaid } from '../shared/hudBits'
import { PALETTE, PLACED, funOn, type Effect } from '../shared/match'
import type { Finish } from '../shared/finish'
import { makeRng } from '../shared/rng'
import { SHOVE_SECS, aimDir, doused, driveCost, flightOf, fly, muzzle } from '../shared/sim'
import { applyPatch, flatten, generateTerrain, heightAt, type Patch } from '../shared/terrain'
import type { Aim, Charge, Field, GearId, Pickup, SimEvent, Tank, Terrain, WeaponId } from '../shared/types'
import { arcShare, driveOf } from '../shared/weapons'
import { audio } from './audio'
import { loadArmed, saveArmed, type Armed } from './armed'
import { finisherView } from './finisher'
// many things here are called `t` (a tank), so the dictionary lookup goes by another name
import { crateText, nm, t as say, td } from './i18n'
import { h } from './dom'
import { KILLCAM_TAIL, planKillCam, type KillCamPlan } from './killcam'
import type { Link } from './net'
import { createCameraRig } from './scene/camera'
import { createEffects } from './scene/effects'
import { createFinishers } from './scene/finishers'
import { BODY_NAMES, buildShell, buildTank, SHELL_COLOR, type TankModel } from './scene/models'
import { printHeading } from './scene/wear'
import { createScenery } from './scene/scenery'
import { buildCrate } from './scene/crate'
import { createTracks } from './scene/tracks'
import { createStructures } from './scene/structures'
import { createStage, MOODS, WATER_Y } from './scene/stage'
import { skyFor } from './scene/sky/pick'
import { rushAt } from './scene/show/shock'
import { hiddenBy } from './scene/show/sight'
import { hullWatch } from './scene/show/mend'
import { createTerrainMesh } from './scene/terrainMesh'
import { surveyCanopy } from './scene/show/canopy'
import { createLens, NAMES, setApartName } from './scene/show/lens'
import { createGhost, createRibbons } from './scene/show/ribbon'
import { shotCam } from './scene/show/setting'
import { shameOf } from './shame'
import { pickHero, planShot, SLOW_RATE, type ShotPlan } from './scene/show/shotPlan'
import { heroTake, sideTake, sweepTake, targetTake, type ShotTake, type Take } from './scene/show/takes'
import { store } from './store'
import { attachTouchAim } from './touchAim'

type PathEvent = Extract<SimEvent, { k: 'path' }>
interface Flying { ev: PathEvent; obj: THREE.Object3D; prev: THREE.Vector3; whistled: boolean }
interface Playback { events: SimEvent[]; idx: number; time: number; end: number; flying: Flying[]; done: () => void; pickups: Pickup[]; final: boolean; /** a second showing: pictures and sound only, nothing changes */ replay?: boolean; /** shot seconds per real second, for a second showing */ speed?: number; /** a kill cam: the view rides with the shell */ cam?: boolean; /** how this shot is filmed: the take, and when in the shot's time it starts */ film?: { take: ShotTake; at: number; begun: boolean }; /** the stretch played slowly */ slow?: ShotPlan['slow']; /** real seconds since it began */ real: number; /** the shame moment it earned, until it is shown: once everything has landed, `at` this moment of the shot */ shame?: { kind: 'own' | 'miles'; at: number; shooter: string } }
interface Unit { wreck?: boolean; model: TankModel; fall: { from: number; to: number; age: number; span: number } | null; /** a Shunt is sliding it along the ground */ slide?: { fx: number; fy: number; fz: number; tx: number; ty: number; tz: number; age: number; air: boolean } | null }

export interface Game {
  /** the local player's aim; the HUD reads and edits this */
  aim: Aim
  setAim(change: Partial<Aim>): void
  fire(): void
  /** the finisher armed on this device: it goes with every shot, and plays if the shot knocks out an enemy */
  armed: Armed
  /** arm another finisher, or none, and keep the choice for next time */
  setArmed(a: Armed): void
  /** +1 forward along the barrel's heading, -1 back */
  drive(dir: number): void
  /** true while the player's own tank stands in a bog and so cannot drive */
  bogged(): boolean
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
const forcedMood = asked !== null && /^[0-7]$/.test(asked) ? Number(asked) : null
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
  const finishers = createFinishers({ scene: stage.scene, camera: stage.camera, ground, sea: () => seaShown, fx, rig, audio })
  const ribbons = createRibbons(stage.scene, stage.low), ghost = createGhost(stage.scene), lens = createLens(stage.scene, stage.camera)
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  /** the ground, or the top of a building where one stands */
  const built = (x: number, z: number) => {
    let y = ground(x, z)
    for (const s of store.view?.structs ?? []) if (Math.abs(s.x - x) < s.w / 2 + 1.5 && Math.abs(s.z - z) < s.d / 2 + 1.5) y = Math.max(y, s.y + s.h)
    return y
  }
  /** what a camera must not be put inside of, trees and all; made afresh for each piece of filming */
  const survey = () => surveyCanopy(stage.scene, built)
  /** the openings and closings now being filmed, and the phase the closing was made for */
  let ghostShown = 0
  const hulls = hullWatch()
  let sweep: Take | null = null, hero: Take | null = null, heroKey = ''
  /** shots seen since the page was opened, so the camera does not film them all alike */
  let shotsSeen = 0
  /** how far the picture is moved aside to make room for a panel, as a part of its width */
  let aside = 0
  let lift = 0
  const endSweep = () => { if (sweep && rig.filming === sweep) rig.film(null); sweep = null }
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
  /** real seconds left of the beat a kill or a hard direct hit holds */
  let holdLeft = 0
  let seaShown = WATER_Y
  // a light that rides with the shell in flight; it matters most at night
  const tracer = new THREE.PointLight(0xffd9a0, 0, 46, 1.6)
  stage.scene.add(tracer)
  const units = new Map<string, Unit>()
  // what a tank may know of its surroundings: the ground it stands on, the wind, and whether it is dark
  const tankWorld = { ground, sea: () => seaShown, low: stage.low, night: () => stage.night(), dim: () => stage.night() || stage.sunDir.y < 0.12, wind: () => store.view?.wind ?? { x: 2, z: 1 } }
  /** where the last shell went off, so a tank that is hit is knocked away from it */
  let lastBlast = { x: 0, y: 0, z: 0 }
  let link: Link | null = null
  let play: Playback | null = null
  /** the finisher the shot now playing will end with, if it earned one: its tank is wrecked whole, and the toast names it */
  let pending: Finish | null = null
  /** a finisher being watched: the seconds it has left, and what to call when it is over */
  let gag: { left: number; /** real seconds since it began */ real: number; done: () => void; /** how the player's view was framed before it */ view: readonly [dist: number, pitch: number] } | null = null
  /** the tank a finisher is coming for or playing on: its wreck does not smoke until that is over */
  let quiet: string | null = null
  /** seconds left of a shame moment: the camera stays on it, and only then goes to the player whose turn has begun meanwhile (`owed`) */
  let gaze = { left: 0, owed: false }
  /** wrecks The Hand has flattened this round. Pictures only: the server knows nothing of it, so it lasts as long as this ground does */
  const flatIds = new Set<string>()
  function squash(id: string): void {
    flatIds.add(id)
    const u = units.get(id)
    if (u?.wreck) u.model.setFlat(true)
  }
  /** What a finisher leaves behind when it is not shown, or is cut short. */
  function endState(f: Finish): void {
    if (f.kind === 'hand') squash(f.tank)
  }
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
  /** A flat ring, or a disc when `inner` is 0, laid over the ground so that it follows every rise and hollow. Made in world coordinates. */
  function draped(cx: number, cz: number, inner: number, outer: number, around: number, across: number, lift: number): THREE.BufferGeometry {
    const pos: number[] = [], idx: number[] = []
    for (let j = 0; j <= across; j++) {
      const r = inner + ((outer - inner) * j) / across
      for (let i = 0; i <= around; i++) {
        const a = (i / around) * Math.PI * 2, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r
        pos.push(x, Math.max(ground(x, z), seaShown) + lift, z)
      }
    }
    for (let j = 0; j < across; j++) for (let i = 0; i < around; i++) {
      const a = j * (around + 1) + i, b = a + around + 1
      idx.push(a, a + 1, b, a + 1, b + 1, b)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    return geo
  }
  // a bog: wet, dark ground with a paler edge
  // unlit, so that it stays dark mud under any sky and never shines like water
  const bogMat = new THREE.MeshBasicMaterial({ color: 0x1f160d, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
  const bogEdgeMat = new THREE.MeshBasicMaterial({ color: 0x4a3a22, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 })
  // and a thin line round it that the ground never hides: on a slope the mud itself is seen edge-on, and the line still says how far it reaches
  const bogRimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(SHELL_COLOR.mire).multiplyScalar(1.15), transparent: true, opacity: 0.7, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false })
  const inBog = (x: number, z: number) => liveFields.some(f => f.kind === 'bog' && Math.hypot(f.x - x, f.z - z) < f.r)

  // Slow Fuses lying on the ground: the ring its blast will reach, and a lamp at the middle. Both beat, and beat fast once its owner is next to move
  let liveCharges: Charge[] = []
  const chargeObjs: THREE.Group[] = []
  const chargeCalm = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.5, 0.3), transparent: true, opacity: 0.7, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false })
  const chargeSoon = chargeCalm.clone()
  const chargeCase = new THREE.CylinderGeometry(0.7, 0.9, 0.9, 12).translate(0, 0.45, 0), chargeLamp = new THREE.SphereGeometry(0.32, 10, 8).translate(0, 1.15, 0)
  const chargeLampCalm = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.5, 0.3) }), chargeLampSoon = chargeLampCalm.clone()
  /** whose turn comes next: the first after the one moving now who is still in it */
  function nextUp(): string | null {
    const v = store.view
    if (!v || !v.turn) return null
    const at = v.order.indexOf(v.turn)
    for (let i = 1; i <= v.order.length; i++) {
      const id = v.order[(at + i) % v.order.length]
      if (v.tanks.some(t => t.id === id && t.alive) && v.players.some(p => p.id === id && (p.bot || p.connected))) return id
    }
    return null
  }
  function syncCharges(): void {
    for (const o of chargeObjs.splice(0)) { stage.scene.remove(o); (o.userData.ring as THREE.Mesh).geometry.dispose() }
    const soon = nextUp()
    for (const c of mode === 'match' ? liveCharges : []) {
      const g = new THREE.Group(), urgent = c.by === soon
      const ring = new THREE.Mesh(draped(c.x, c.z, c.r - 0.45, c.r, 72, 1, 0.35), urgent ? chargeSoon : chargeCalm)
      ring.renderOrder = 5
      const box = new THREE.Mesh(chargeCase, mineMat), lamp = new THREE.Mesh(chargeLamp, urgent ? chargeLampSoon : chargeLampCalm)
      box.position.set(c.x, ground(c.x, c.z), c.z)
      lamp.position.copy(box.position)
      g.add(ring, box, lamp)
      g.userData.ring = ring
      chargeObjs.push(g)
      stage.scene.add(g)
    }
  }

  // a ring that runs out along the ground from where a harmless shell went off, and is gone
  const pulses: { mesh: THREE.Mesh; r: number; age: number }[] = []
  const pulseGeo = new THREE.RingGeometry(0.9, 1, 64).rotateX(-Math.PI / 2)
  function pulse(pos: { x: number; y: number; z: number }, r: number, color: number): void {
    const mesh = new THREE.Mesh(pulseGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2), transparent: true, opacity: 0.9, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false }))
    mesh.position.set(pos.x, pos.y + 0.5, pos.z)
    mesh.scale.setScalar(0.01)
    mesh.renderOrder = 5
    pulses.push({ mesh, r, age: 0 })
    stage.scene.add(mesh)
  }

  function syncFields(): void {
    for (const o of fieldObjs.splice(0)) { stage.scene.remove(o); for (const geo of (o.userData.own as THREE.BufferGeometry[] | undefined) ?? []) geo.dispose() }
    for (const f of mode === 'match' ? liveFields : []) {
      const g = new THREE.Group()
      const y = ground(f.x, f.z)
      if (f.kind === 'bog') {
        // drawn where it lies, not hung on the group: every point of it sits on the ground under it
        // cut finely enough to lie on every fold of a slope, and lifted enough that the slope does not show through it
        const mud = draped(f.x, f.z, 0, f.r - 0.5, 56, 14, 0.4), edge = draped(f.x, f.z, f.r - 0.5, f.r, 56, 1, 0.42), rim = draped(f.x, f.z, f.r - 0.3, f.r, 72, 1, 0.45)
        const line = new THREE.Mesh(rim, bogRimMat)
        line.renderOrder = 4
        g.add(new THREE.Mesh(mud, bogMat), new THREE.Mesh(edge, bogEdgeMat), line)
        g.userData.own = [mud, edge, rim]
        fieldObjs.push(g)
        stage.scene.add(g)
        continue
      }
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
  const structures = createStructures(stage.scene, ground, stage.low)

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
  /** the round and player of a turn that a Spotting Round was fired in: it is handed back, not begun again */
  let spotBack: string | null = null
  let boggedSaid = 0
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
  // the ground under the top of the arc, shown for a shell that stops there and falls
  const dropMark = new THREE.Mesh(new THREE.RingGeometry(1, 1.4, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.1, 0.8), transparent: true, opacity: 0.85, depthTest: false, fog: false }))
  dropMark.visible = false
  stage.scene.add(dropMark)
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
  // the other side's, found by a mine detector: an amber light and a ring round it, so it is not taken for one's own
  const foeBlinkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.6, 0.2) })
  const foeRingGeo = new THREE.RingGeometry(1.5, 1.8, 28).rotateX(-Math.PI / 2), foeRingMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.7, 0.2), transparent: true, opacity: 0.85, depthTest: false, fog: false })
  const blinkGeo = new THREE.SphereGeometry(0.16, 8, 6)
  const mines = new Map<number, THREE.Group>()
  // one's own side's: a thin line in the colour of whoever laid it, round the ground that sets it off. A plate in the
  // grass is easily lost; the line is found at a glance, and is nothing like the small amber ring of a mine that was detected
  const ownRings = new Map<number, THREE.MeshBasicMaterial>()
  const ownRingMat = (color: number) => {
    let mat = ownRings.get(color)
    if (!mat) { mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.5), transparent: true, opacity: 0.75, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false }); ownRings.set(color, mat) }
    return mat
  }
  const dropRing = (obj: THREE.Group) => { const ring = obj.userData.ring as THREE.Mesh | undefined; if (ring) { stage.scene.remove(ring); ring.geometry.dispose(); obj.userData.ring = undefined } }
  function syncMines(): void {
    const list = mode === 'match' ? store.mines : []
    const keep = new Set(list.map(k => k.id))
    for (const [id, obj] of mines) if (!keep.has(id)) { dropRing(obj); stage.scene.remove(obj); mines.delete(id) }
    for (const k of list) {
      let obj = mines.get(k.id)
      if (!obj) {
        obj = new THREE.Group()
        const lampDot = new THREE.Mesh(blinkGeo, k.foe ? foeBlinkMat : blinkMat)
        lampDot.position.y = 0.2
        obj.add(new THREE.Mesh(mineGeo, mineMat), lampDot)
        if (k.foe) { const ring = new THREE.Mesh(foeRingGeo, foeRingMat); ring.position.y = 0.3; ring.renderOrder = 5; obj.add(ring) }
        obj.userData.dot = lampDot
        mines.set(k.id, obj)
        stage.scene.add(obj)
      }
      // one that a Minelayer has just sown shows no light until it is armed; one a detector found always shows
      obj.userData.armed = k.armed !== false || !!k.foe
      obj.position.set(k.x, ground(k.x, k.z) + 0.1, k.z)
      if (k.foe) continue
      // laid over the ground as it is now: a crater beside the mine moves the line with it
      const trigger = k.trigger ?? MINE_TRIGGER
      const lie = [0, 1, 2, 3].map(i => ground(k.x + Math.cos(i * 1.57) * trigger, k.z + Math.sin(i * 1.57) * trigger).toFixed(1)).join() + seaShown.toFixed(1) + trigger
      if (obj.userData.lie === lie) continue
      dropRing(obj)
      const ring = new THREE.Mesh(draped(k.x, k.z, trigger - 0.22, trigger, 48, 1, 0.3), ownRingMat(store.player(k.by)?.color ?? 0xffffff))
      ring.renderOrder = 5
      obj.userData.ring = ring
      obj.userData.lie = lie
      stage.scene.add(ring)
    }
  }

  // where the last Spotting Round of the turn in play came down
  const spotMark = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.6, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(SHELL_COLOR.spotting).multiplyScalar(1.6), transparent: true, opacity: 0.9, depthTest: false, fog: false }))
  spotMark.visible = false
  spotMark.renderOrder = 5
  stage.scene.add(spotMark)
  let spotFor: string | null = null

  // choosing a spot on the ground for a teleport, a decoy or a supply flare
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
    // a click that cannot be taken is never met with silence: it says why, and the choosing goes on
    if (!p) return game.toast(say('game.place.edge'))
    const x = Math.round(p.x * 10) / 10, z = Math.round(p.z * 10) / 10, v = store.view
    if (v && terrain && (item === 'teleport' || item === 'decoy' || item === 'flare')) {
      const balance = balanceOf(v.config)
      const wrong = placeProblem(item, store.you, x, z, { terrain, water: v.water, structs: v.structs, tanks: v.tanks, crates: v.crates, balance })
      if (wrong) return game.toast(say(`game.place.${wrong}`, { n: gearEffect(item, 'range', balance) }))
    }
    if (!link?.act({ a: 'use', item, x, z })) return game.toast(say('game.notConnected'))
    game.picking = null
    pickRing.visible = false
    store.emit()
  })
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && game.picking) { game.picking = null; pickRing.visible = false; store.emit() } })

  // the arc of your own last shot, to correct from
  function keepTrace(events: SimEvent[]): void {
    const path = events.find(e => e.k === 'path')
    if (path?.k === 'path' && path.pts.length >= 6) ghost.keep(path.pts)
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
      endSweep()
      if (t) { rig.target(t.pos.x, t.pos.y + 2, t.pos.z); rig.frame(42, 0.4) }
    },
    picking: null,
    useGear(item) {
      if (!game.canAct()) return
      if (item === 'spotting') {
        if (store.view?.spotLimitReached) return game.toast(say('game.spot.used'))
        // it flies on the gun as the server has it, so the server is told where the gun points first; and nothing more
        // is done with the turn until the round is down and the server hands the turn back
        if (!link?.act({ a: 'aim', aim: { ...game.aim } }) || !link.act({ a: 'use', item })) return game.toast(say('game.notConnected'))
        dirty = false
        fired = true
        store.emit()
        return
      }
      if (!PLACED.includes(item)) { if (!link?.act({ a: 'use', item })) game.toast(say('game.notConnected')); return }
      game.picking = game.picking === item ? null : item
      if (game.picking) game.toast(say(item === 'teleport' ? 'game.pick.teleport' : item === 'flare' ? 'game.pick.flare' : 'game.pick.decoy'))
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
        finishers.clear()
        flatIds.clear()
        stage.setMood(0); audio.mood(0)
        stage.setWater(WATER_Y)
        rig.spin = 0
        rig.target(0, 14, 0)
        rig.frame(210, 0.75)
      } else sync()
    },
    groundAt: (x, y) => { const p = groundUnder(x, y); return p ? { x: p.x, z: p.z } : null },
    patch: p => { land.sync(p); stage.shoreline(land.group) },
    yaw: () => rig.bearing(),
    busy: () => !!play || !!gag,
    canAct: () => store.myTurn() && !fired && !play && !gag,
    setAim(change) {
      if (!game.canAct()) return
      endSweep()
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
    // the browser may refuse even to hand the storage over, so it is reached for only inside the guarded read and write
    armed: loadArmed({ getItem: k => localStorage.getItem(k) }),
    setArmed(a) {
      game.armed = a
      saveArmed({ setItem: (k, v) => localStorage.setItem(k, v) }, a)
      store.emit()
    },
    fire() {
      if (!game.canAct()) return
      // the armed finisher rides on the shot; a serious room is sent none
      const finish = game.armed !== 'none' && store.view && funOn(store.view.config) ? { finish: game.armed } : {}
      if (!link?.act({ a: 'fire', aim: { ...game.aim }, ...finish })) return game.toast(say('game.notConnected'))
      fired = true
      store.emit()
    },
    drive(dir) {
      // out of fuel: a held key or button should stop quietly, not ask the server again and again
      const mine = store.myTank()
      if (!game.canAct() || !mine || mine.fuel < driveCost(DRIVE_STEP, mine.tracks, balanceOf(store.view?.config))) return
      if (game.bogged()) {
        // said once, not with every beat of a held key
        if (performance.now() - boggedSaid > 2500) { boggedSaid = performance.now(); game.toast(say('game.bogged')) }
        return
      }
      link?.act({ a: 'drive', dx: Math.cos(game.aim.heading) * DRIVE_STEP * dir, dz: Math.sin(game.aim.heading) * DRIVE_STEP * dir })
    },
    bogged() {
      const t = store.myTank()
      return !!t && t.alive && inBog(t.pos.x, t.pos.z)
    },
    setRate(r) { rate = Number.isFinite(r) ? Math.max(0, Math.min(8, r)) : 1 },
    skip() {
      // a finisher goes straight to how it would have ended, and takes its hand with it
      finishers.finish()
      audio.hush(true)
      endGaze()
      if (gag) { skipped = true; endGag() }
      const p = play
      if (!p) return
      settle(p.events.slice(p.idx))
      for (const f of p.flying) removeShell(f.obj)
      play = null
      skipped = true
      endReplay()
      rig.follow(null)
      rig.film(null)
      p.done()
    },
    async handle(e, instant) {
      const v = store.view
      if (!v) return
      // a Spotting Round stops the clock while it flies, and the turn it comes back to is the one it left
      if (e.e === 'shot' && e.spot) { store.hold(); spotBack = `${v.round}:${e.shooter}` }
      if (instant && (e.e === 'shot' || e.e === 'burn')) {
        // nothing is shown, but what a finisher would have left is: the state that follows brings the wreck
        if (e.e === 'shot' && e.finish) endState(e.finish)
        return settle(e.events)
      }
      if (e.e === 'aim') {
        const t = v.tanks.find(k => k.id === e.id)
        if (!t || e.id === store.you) return
        Object.assign(t, e.aim)
        units.get(e.id)?.model.setAim(e.aim.heading, e.aim.elevation)
      } else if (e.e === 'moved') {
        const t = v.tanks.find(k => k.id === e.id)
        if (!t) return
        const from = t.pos, far = Math.hypot(e.pos.x - from.x, e.pos.z - from.z)
        if (far < 4) {
          // feet point the way the hull faces, also when it is backing up
          const model = units.get(e.id)?.model, travel = Math.atan2(e.pos.z - from.z, e.pos.x - from.x)
          tracks.add(terrain, e.pos.x, e.pos.z, model ? printHeading(driveOf(model.body), model.nose(), travel) : travel, model?.body)
        }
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
        audio.fire(e.spot ? 'slug' : e.aim.weapon, t ? heardFrom(t.pos.x, t.pos.y, t.pos.z) : 0)
        if (e.shooter === store.you) buzz('fire')
        const who = store.player(e.shooter)
        if (e.shooter !== store.you && who) game.toast(say('game.fires', { name: nm(who.name), weapon: e.spot ? say('item.spotting.name') : say(`weapon.${e.aim.weapon}.name`) }))
        const me = store.me()
        // a Spotting Round takes nothing from the kit, and the turn is not the player's again until the server says so
        if (e.spot && e.shooter === store.you) fired = true
        if (!e.spot && e.shooter === store.you && me && e.aim.weapon !== 'slug') me.ammo[e.aim.weapon] = Math.max(0, me.ammo[e.aim.weapon] - 1)
        if (e.shooter === store.you) keepTrace(e.events)
        skipped = false
        const standing = v.tanks.filter(k => k.alive).map(k => ({ id: k.id, x: k.pos.x, z: k.pos.z, hidden: k.id !== store.you && (inSmoke(k.pos.x, k.pos.z) || lostInFog(k.pos.x, k.pos.z)) }))
        const plan = planShot({ events: e.events, shooter: e.shooter, tanks: standing, auto: shotCam.on(), calm: calm.matches, fog: v.weather === 'fog', final: !!e.final, nth: shotsSeen++ })
        pending = e.finish ?? null
        quiet = e.finish?.tank ?? null
        // worked out from the field as it stood when the gun went off
        const shame = shameOf(e, v.tanks, funOn(v.config), v.weather === 'fog'), rev = store.terrainRev
        await run(e.events, e.pickups, !!e.final, plan, shame ? { kind: shame, shooter: e.shooter } : undefined)
        pending = null
        // the finisher belongs to this first showing only: the second showings below stop at the knock-out, as they always have
        // and only to the ground it was fired on: a replay that jumped elsewhere meanwhile is already showing another round
        if (e.finish && store.terrainRev === rev) await showFinish(e.finish)
        quiet = null
        // by now the server may be a turn ahead; whatever it sent waits its turn behind this, so the match itself is untouched
        const cam = planKillCam({ effect: e, you: store.you, phase: store.view?.phase, tanks: store.view?.tanks ?? [], skipped, hidden: document.hidden, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches })
        // one second showing at most: the player it knocked out gets the kill cam in place of the round's replay
        if (cam) await killCam(cam)
        else if (e.final && !skipped && !document.hidden) await replay(e.events)
      }
    },
  }

  /**
   * Plays the finisher a shot earned on the wreck it left, and waits for it. Where the wreck cannot be seen, the
   * shot was skipped or nothing is being drawn, only its end state is applied.
   */
  function showFinish(f: Finish): Promise<void> {
    const u = units.get(f.tank), p = u?.model.group.position
    const seen = !!u && !!p && !!u.wreck && u.model.group.visible && (f.tank === store.you || !(inSmoke(p.x, p.z) || lostInFog(p.x, p.z)))
    if (!u || !p || !seen || skipped || document.hidden) { endState(f); return Promise.resolve() }
    const view = rig.framing, at = tankOf(f.tank)?.pos
    // still falling or sliding when the shot's time was up: it is put where it ends, or the finisher would land in the air above it
    if (at && (u.fall || u.slide)) { p.set(at.x, at.y, at.z); u.fall = u.slide = null; u.model.setChute(false) }
    if (!calm.matches) {
      rig.follow(null)
      const [up, far, pitch] = finisherView(f.kind, upright())
      rig.target(p.x, p.y + up, p.z)
      // a replay's bar lifts the picture, and the plane with it: a little further off, it is still in it
      rig.frame(f.kind === 'strike' && overBar() > 0.1 ? far * 1.2 : far, pitch)
    }
    const secs = finishers.play(f.kind, { upright: upright(), wreck: u.model.group, flat: () => squash(f.tank), down: () => !!units.get(f.tank)?.wreck }, { calm: calm.matches, low: stage.low })
    if (secs <= 0) return Promise.resolve()
    // a match watched at speed gets here with the slow motion of the last shot still on
    slowLeft = 0
    document.body.classList.remove('finale')
    // marked on the page like the round's replay and the kill cam are, for the time it is on
    document.body.classList.add('finisher')
    return new Promise(done => { gag = { left: secs, real: 0, done, view }; store.emit() })
  }
  /** The finisher being watched is over, or is cut short: it is left as it would have ended, and the shot goes on. */
  function endGag(): void {
    const g = gag
    if (!g) return
    gag = null
    document.body.classList.remove('finisher')
    finishers.finish()
    // the next turn only moves what is looked at, so the view goes back to standing as far off as it did,
    // unless the player turned or zoomed it meanwhile and so has chosen their own
    if (rig.idle() >= g.real) rig.frame(...g.view)
    g.done()
  }

  /**
   * Shows the shame moment a shot earned, while the picture still rests on where it ended. Nothing waits for it: the
   * next turn comes when it would have. Under reduced motion only the words are left.
   */
  function showShame(kind: 'own' | 'miles', shooter: string): void {
    const p = units.get(shooter)?.model.group.position
    if (!p || document.hidden) return
    if (kind === 'own') {
      // by now the damage numbers have risen out of the way; any sooner and the words would be stacked on top of them, out of the picture
      fx.number({ x: p.x, y: p.y, z: p.z }, say('game.shame.own'), '#ffd23f')
      gaze = { left: 1.4, owed: false }
      if (!calm.matches) audio.trombone()
      return
    }
    if (calm.matches) return
    audio.cricket()
    // a tank this player cannot make out is not pointed at
    if (shooter !== store.you && (inSmoke(p.x, p.z) || lostInFog(p.x, p.z))) return
    // a cut, not a glide: it was a long way off, and the gliding would take as long as the joke
    rig.cut()
    // on an upright phone the tank sits lower than usual, or the tumbleweed would go by behind the turn banner
    rig.target(p.x, p.y + (upright() ? 8 : 2), p.z, true)
    gaze = { left: finishers.tumble(p, stage.low), owed: false }
  }
  /** The shame moment is over: the camera goes where the turn that began meanwhile would have sent it. */
  function endGaze(): void {
    const { owed } = gaze
    gaze = { left: 0, owed: false }
    const v = store.view, t = owed && !play && v?.phase === 'playing' && v.tanks.find(k => k.id === v.turn)
    if (t) rig.target(t.pos.x, t.pos.y + 2, t.pos.z)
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

  /** Turns the plan for a shot into a take, falling back to a simpler one where the land is in the way. */
  function filmFor(events: SimEvent[], plan: ShotPlan): Playback['film'] {
    const path = events.find(e => e.k === 'path')
    if (path?.k !== 'path' || plan.view === 'follow') return undefined
    const secs = (path.pts.length / 3 - 1) * path.dt, solid = survey()
    const at = plan.target ? tankOf(plan.target)?.pos : undefined
    const close = at && targetTake(at, path.pts, solid)
    // the cut comes once the shell is well on its way, and early enough to take in where we are
    if (close) return { take: close, at: path.t + Math.max(secs * 0.42, secs - 2.4), begun: false }
    const wide = sideTake(path.pts, solid, stage.camera.position)
    return wide ? { take: wide, at: path.t + 0.25, begun: false } : undefined
  }

  function run(events: SimEvent[], pickups: Pickup[] = [], final = false, plan?: ShotPlan, shame?: { kind: 'own' | 'miles'; shooter: string }): Promise<void> {
    return new Promise(done => {
      let end = 0
      for (const e of events) end = Math.max(end, e.k === 'path' ? e.t + (e.pts.length / 3 - 1) * e.dt : e.t)
      endSweep()
      play = { events, idx: 0, time: 0, end: end + (plan?.tail ?? 1), flying: [], done, pickups: [...pickups], final, film: plan && filmFor(events, plan), slow: plan?.slow, real: 0, shame: shame && { ...shame, at: end + (events.some(e => e.k === 'miss') ? 0.3 : 0.55) } }
      guide.visible = dropMark.visible = false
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
      holdLeft = 0
      document.body.classList.remove('finale')
      document.body.classList.add('replay')
      const p = u.model.group.position
      rig.follow(null)
      rig.cut()
      rig.target(p.x, p.y + 2, p.z, true)
      rig.frame(30, 0.22)
      rig.yaw += 1.9
      // from beside the tank, if there is a clear spot; else from wherever this leaves the view
      const path = events.find(e => e.k === 'path' && e.t <= death.t && e.t + (e.pts.length / 3 - 1) * e.dt >= death.t - 0.3)
      const take = path?.k === 'path' ? targetTake(p, path.pts, survey(), true) : null
      if (take) rig.film(take)
      play = { events: shown, idx: 0, time: start, end: death.t + 1.3, film: take ? { take, at: 0, begun: true } : undefined, flying: [], done: () => { endReplay(); done() }, pickups: [], final: false, replay: true, real: 0 }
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
      holdLeft = 0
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
      rig.cut()
      if (plan.start === 0) {
        const gun = muzzle(from)
        rig.target(gun.x, gun.y, gun.z, true)
        fx.muzzle(gun, aimDir(from.heading, from.elevation))
        units.get(plan.shooter)?.model.recoil()
      } else rig.target(p.x, p.y + 2, p.z, true)
      rig.frame(36, 0.42)
      // riding with the shell for most of the way, then beside the tank as it comes in
      const path = plan.events.find(e => e.k === 'path' && e.t + (e.pts.length / 3 - 1) * e.dt >= plan.at - 0.3)
      const take = path?.k === 'path' ? targetTake(p, path.pts, survey(), true) : null
      play = { film: take ? { take, at: plan.at - 1.3, begun: false } : undefined, events: plan.events, idx: 0, time: plan.start, end: plan.end, flying: [], done: () => { endReplay(); done() }, pickups: [], final: false, replay: true, speed: plan.speed, cam: true, real: 0 }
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
      // and one the hand had flattened is flat again
      if (u?.wreck && flatIds.has(t.id)) u.model.setFlat(true)
    }
  }
  let skipped = false
  /** 1 everywhere but in a whole-match replay, which can be sped up or held still */
  let rate = 1

  function tankOf(id: string): Tank | undefined {
    return store.view?.tanks.find(t => t.id === id)
  }

  /** Shakes the picture for a blast, and for a big one close by makes the lens jump toward it. */
  function jolt(pos: { x: number; y: number; z: number }, r: number): void {
    const k = fx.shakeFrom(pos, r, stage.camera)
    rig.addShake(k)
    if (k > 1.2) rig.punch((k - 1.2) / 1.3)
  }
  function launch(e: PathEvent, whistled: boolean): void {
    const obj = buildShell(e.kind)
    obj.position.set(e.pts[0], e.pts[1], e.pts[2])
    stage.scene.add(obj)
    ribbons.launch(e.pts, e.dt, SHELL_COLOR[e.kind], play!.time - e.t)
    play!.flying.push({ ev: e, obj, prev: obj.position.clone(), whistled })
  }

  function onEvent(e: SimEvent): void {
    if (play?.replay) {
      if (e.k === 'path') launch(e, true)
      else if (e.k === 'blast') {
        fx.blast(e.pos, e.r, e.kind)
        audio.blast(e.r, heardFrom(e.pos.x, e.pos.y, e.pos.z), e.kind)
        jolt(e.pos, e.r)
        play.film?.take.burst(e.pos)
      } else if (e.k === 'death') {
        const u = units.get(e.tank)
        if (u && !tankOf(e.tank)?.decoy) {
          const p = u.model.group.position
          fx.debris({ x: p.x, y: p.y, z: p.z }, u.model.color)
          fx.blast({ x: p.x, y: p.y + 1, z: p.z }, 9, 'heavy')
          u.model.setWreck(true, true)
          u.wreck = true
          audio.blast(14, heardFrom(p.x, p.y, p.z))
          if (play.cam) { rig.follow(null); rig.target(p.x, p.y + 2, p.z) }
        }
      }
      return
    }
    switch (e.k) {
      case 'path':
        launch(e, e.kind === 'frag' || e.kind === 'roller' || e.kind === 'lance')
        break
      case 'blast':
        lastBlast = e.pos
        fx.blast(e.pos, e.r, e.kind)
        if (e.kind === 'slowfuse' && liveCharges.length) {
          // the Slow Fuse that lay here is what went off
          const gone = liveCharges.reduce((a, b) => (Math.hypot(b.x - e.pos.x, b.z - e.pos.z) < Math.hypot(a.x - e.pos.x, a.z - e.pos.z) ? b : a))
          liveCharges = liveCharges.filter(c => c !== gone)
          syncCharges()
        }
        for (const p of trees.shed(e.pos.x, e.pos.z, e.r * 2.4 + 8)) fx.leaves(p.x, p.y, p.z)
        if (e.pos.y < WATER_Y + 0.6 && ground(e.pos.x, e.pos.z) < WATER_Y + 0.4) audio.splash(heardFrom(e.pos.x, e.pos.y, e.pos.z))
        audio.blast(e.r, heardFrom(e.pos.x, e.pos.y, e.pos.z), e.kind)
        jolt(e.pos, e.r)
        play?.film?.take.burst(e.pos)
        rig.target(e.pos.x, e.pos.y, e.pos.z)
        break
      case 'terrain':
        if (store.terrain) {
          applyPatch(store.terrain, e)
          land.sync(e)
          stage.shoreline(land.group)
          trees.onPatch(e, store.terrain, splinter)
          tracks.refit(store.terrain)
        }
        break
      case 'struct': {
        const b = store.view?.structs?.find(k => k.id === e.id)
        if (b) structures.damage(e.id, e.hp / b.max)
        break
      }
      case 'collapse': {
        const was = structures.collapse(e.id)
        if (was) {
          const at = { x: was.x, y: was.y + 3, z: was.z }
          fx.blast(at, 9, 'mud')
          audio.collapse(heardFrom(at.x, at.y, at.z))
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
        fx.pop(e.pos, SHELL_COLOR[e.kind === 'bog' ? 'mire' : e.kind])
        if (e.kind === 'bog') { pulse(e.pos, e.r, SHELL_COLOR.mire); store.emit() }
        audio.hit()
        break
      case 'drop': {
        // a shell with no blast of its own: a flash where it lies and a ring out to what it reaches
        lastBlast = e.pos
        fx.pop({ x: e.pos.x, y: e.pos.y + 1, z: e.pos.z }, SHELL_COLOR[e.kind])
        pulse(e.pos, e.r, SHELL_COLOR[e.kind])
        audio.hit(heardFrom(e.pos.x, e.pos.y, e.pos.z))
        rig.target(e.pos.x, e.pos.y, e.pos.z)
        if (e.kind === 'slowfuse') {
          liveCharges = [...liveCharges, { id: -1 - liveCharges.length, x: e.pos.x, z: e.pos.z, r: e.r, by: '' }]
          syncCharges()
          game.toast(say('game.charge'))
        } else if (e.kind === 'minelayer') game.toast(say('game.sown'))
        else if (e.kind === 'sapper') {
          // what it reached is gone at once: fire out, and smoke, magnets, bogs and Slow Fuses with it
          const reached = (k: { x: number; z: number }) => Math.hypot(k.x - e.pos.x, k.z - e.pos.z) < e.r
          const terrainNow = store.terrain
          if (terrainNow) liveFires = liveFires.map(c => doused(terrainNow, c, e.pos, e.r)).filter(c => c.length > 0)
          fx.setFires(liveFires, store.terrain)
          audio.setFire(liveFires.length > 0)
          liveFields = liveFields.filter(f => !reached(f))
          liveCharges = liveCharges.filter(c => !reached(c))
          syncFields()
          syncCharges()
          store.emit()
        }
        break
      }
      case 'shove': {
        const t = tankOf(e.tank), u = units.get(e.tank)
        if (t) t.pos = { ...e.to }
        if (u) {
          const p = u.model.group.position
          u.fall = null
          u.slide = { fx: p.x, fy: p.y, fz: p.z, tx: e.to.x, ty: e.to.y, tz: e.to.z, age: 0, air: e.to.y > ground(e.to.x, e.to.z) + 0.05 }
          trees.clearAround(e.to.x, e.to.z, 5)
        }
        break
      }
      case 'mend': {
        const t = tankOf(e.tank), u = units.get(e.tank)
        if (t) t.hp = e.hp
        if (u) {
          const p = u.model.group.position
          fx.number({ x: p.x, y: p.y + 1, z: p.z }, `+${e.gain}`, '#7df0c4')
          fx.pop({ x: p.x, y: p.y + 2, z: p.z }, SHELL_COLOR.patch)
          u.model.setDamage(1 - e.hp / (t?.max ?? 100))
        }
        // the hull bar is redrawn from the tank, so it rises now and not when the shot is over
        store.emit()
        break
      }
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
          // the bonus is named only where the rules paid it: not for a shell on the gunner's own tank, their side's, or a dummy
          const config = store.view?.config
          const bonus = e.direct ? modeRewards(config?.mode, balanceOf(config)).directCash : 0
          if (bonus && directPaid(t ?? { id: e.tank }, e.by, store.view?.players ?? [], !!config?.teams)) fx.number({ x: p.x, y: p.y + 3, z: p.z }, say('hud.direct', { cash: bonus }), '#fff3d6')
          u.model.setShield(e.shield > 0)
          u.model.setDamage(1 - e.hp / (t?.max ?? 100))
          u.model.hit(lastBlast, e.dmg, e.shield > 0 && !e.pierce)
          if (!play?.replay) holdLeft = Math.max(holdLeft, beatFor({ kill: false, direct: !!e.direct, dmg: e.dmg, last: !!play?.final }, calm.matches).hold)
          audio.hit(heardFrom(p.x, p.y, p.z), e.shield > 0 && !e.pierce); if (!play?.replay && (e.tank === store.you || e.by === store.you)) buzz(e.tank === store.you ? 'hurt' : 'hit'); if (t?.target) audio.targetHit(heardFrom(p.x, p.y, p.z))
        }
        store.emit()
        break
      }
      case 'fall': {
        const t = tankOf(e.tank), u = units.get(e.tank)
        if (t) t.pos = { ...e.to }
        if (u) {
          u.slide = null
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
        const t = tankOf(e.tank), u = units.get(e.tank), fin = pending?.tank === e.tank ? pending : null
        if (t) t.alive = false
        if (u) {
          const p = u.model.group.position
          // one with a finisher coming goes up less: it stays in one piece, and is not lost in its own smoke before the finisher arrives
          if (!fin) fx.debris({ x: p.x, y: p.y, z: p.z }, u.model.color)
          fx.blast({ x: p.x, y: p.y + 1, z: p.z }, fin ? 5 : 9, 'heavy')
          // a real tank leaves a burning wreck; a decoy just goes. One with a finisher coming keeps its turret on for it
          if (t?.decoy) u.model.group.visible = false
          else { u.model.setWreck(true, !fin, !!fin); u.wreck = true }
          if (!play?.replay && !t?.decoy) holdLeft = Math.max(holdLeft, beatFor({ kill: true, direct: false, dmg: 0, last: !!play?.final }, calm.matches).hold)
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
        if (dead) game.toast(e.by === e.tank || !by ? say('game.out', { name: nm(dead.name) }) : say(fin ? `game.finish.${fin.kind}` : 'game.kill', { by: nm(by.name), name: nm(dead.name) }))
        store.emit()
        break
      }
      case 'spot':
        // a Spotting Round is down: a flash, a ring, and a mark that stays for the rest of the turn
        lastBlast = e.pos
        fx.pop({ x: e.pos.x, y: e.pos.y + 1, z: e.pos.z }, SHELL_COLOR.spotting)
        pulse(e.pos, 6, SHELL_COLOR.spotting)
        audio.hit(heardFrom(e.pos.x, e.pos.y, e.pos.z))
        rig.target(e.pos.x, e.pos.y, e.pos.z)
        spotMark.position.set(e.pos.x, ground(e.pos.x, e.pos.z) + 0.5, e.pos.z)
        spotMark.visible = true
        spotFor = store.view?.turn ?? null
        if (spotFor === store.you) game.toast(say('game.spot'))
        break
      case 'miss':
        game.toast(say('game.miss'))
        break
    }
  }

  function stepPlayback(dt: number): void {
    const p = play
    if (!p) return
    p.time += dt
    if (p.film && !p.film.begun && p.time >= p.film.at) {
      p.film.begun = true
      // a player who has turned the view since the gun went off has chosen their own
      if (rig.idle() > p.real) rig.film(p.film.take)
    }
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
        const drawn = p.slow && p.time < p.slow.from ? (p.slow.to - p.slow.from) * (1 / SLOW_RATE - 1) : 0
        if (left > 0.7) audio.whistle(left + drawn, heardFrom(pts[pts.length - 3], pts[pts.length - 2], pts[pts.length - 1]))
      }
      if (i === 0 && dir.y < 0 && !calm.matches) {
        const rush = rushAt((count - 1 - at) * f.ev.dt)
        if (rush > 0) stage.rush(f.obj.position, rush)
      }
      const body = f.obj.userData.body as THREE.Object3D
      if (f.obj.userData.spin) body.rotation.z -= dt * 9
      else if (dir.lengthSq() > 1e-6) body.quaternion.setFromUnitVectors(X, dir.normalize())
      // its glow never shrinks to nothing, however far off it is seen from
      const glow = f.obj.children[1]
      glow.scale.setScalar(Math.max((glow.userData.size ??= glow.scale.x) as number, f.obj.position.distanceTo(stage.camera.position) * 0.07))
      fx.spark(f.obj.position, SHELL_COLOR[f.ev.kind])
      if (f.ev.kind !== 'frag') fx.spark(f.prev, SHELL_COLOR[f.ev.kind])
    }
    if (p.shame && p.time >= p.shame.at) { const { kind, shooter } = p.shame; p.shame = undefined; showShame(kind, shooter) }
    if (p.film && p.flying[0]) p.film.take.shell(p.flying[0].obj.position)
    if (!p.replay) rig.follow(p.flying[0]?.obj ?? null)
    else if (p.cam && p.time < p.end - KILLCAM_TAIL) rig.follow(p.flying[0]?.obj ?? null)
    if (p.idx >= p.events.length && p.flying.length === 0 && p.time >= p.end) {
      play = null
      rig.follow(null)
      if (p.film && rig.filming === p.film.take) rig.film(null)
      p.done()
    }
  }

  interface Seat { wreck: boolean; id: string; name: string; color: number; body: number; paint?: number; top?: number; gear?: number; x: number; y: number; z: number; heading: number; elevation: number; alive: boolean; hp: number; shield: number; active: boolean }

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
      if (u && (u.model.body !== s.body || u.model.color !== colours.shown(s.color) || u.model.paint !== (s.paint ?? 0) || u.model.top !== (s.top ?? 0) || u.model.gear !== (s.gear ?? 0))) {
        stage.scene.remove(u.model.group)
        u.model.dispose()
        u = undefined
      }
      if (!u) {
        u = { model: buildTank(s.body, colours.shown(s.color), s.paint ?? 0, tankWorld, { top: s.top, gear: s.gear }), fall: null }
        setApartName(u.model.group)
        units.set(s.id, u)
        stage.scene.add(u.model.group)
      }
      const g = u.model.group
      if (!play && !gag) {
        g.position.set(s.x, s.y, s.z)
        u.fall = null
        u.slide = null
        u.model.setChute(false)
        g.visible = s.alive || s.wreck
        u.model.setWreck(s.wreck)
        u.wreck = s.wreck
        u.model.setFlat(s.wreck && flatIds.has(s.id))
        u.model.setShield(s.alive && s.shield > 0)
        u.model.setDamage(1 - s.hp / 100)
      }
      if (!(s.id === store.you && store.myTurn())) u.model.setAim(s.heading, s.elevation)
      u.model.setLabel(s.name, s.hp, s.shield, s.active)
      // your own tank's name always shows; anyone else in smoke is just a shape in the cloud
      u.model.setHidden(s.id !== store.you && (inSmoke(u.model.group.position.x, u.model.group.position.z) || lostInFog(u.model.group.position.x, u.model.group.position.z)))
    }
  }

  /** Lines tanks up on the demo ground: the menu backdrop and the lobby's view of who is in the room. */
  function showcase(list: { id: string; name: string; color: number; body: number; paint?: number; top?: number; gear?: number }[]): Seat[] {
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
        // the sky follows the round's weather; in clear weather the time of day varies
        const weather = v.weather ?? 'clear'
        const moodIndex = forcedMood ?? skyFor(v.code, v.round, weather)
        ;(land.rebuild(terrain, MOODS[moodIndex].frost ?? 0), stage.shoreline(land.group))
        trees.populate(terrain, land.shore())
        for (const t of v.tanks) trees.clearAround(t.pos.x, t.pos.z, 15)
        fx.clear()
        // new ground: every tank stands at its full height again
        finishers.clear()
        gaze = { left: 0, owed: false }
        flatIds.clear()
        liveFires = []
        ghost.keep(null)
        ribbons.clear()
        tracks.clear(); structures.clear()
        embers = []
        seaShown = WATER_Y
        game.picking = null
        spotMark.visible = false
        stage.setMood(moodIndex); audio.mood(moodIndex)
        const note = weather === 'clear' ? td(`sky.${moodIndex}`) : say(`weather.${weather}`)
        game.toast(say('game.round', { round: v.round + 1, rounds: v.config.rounds, note }))
        if (v.hill) setTimeout(() => game.toast(say('game.hill')), 2600)
        if (v.prize) setTimeout(() => game.toast(say('game.prize')), 2600)
        rig.spin = 0
        rig.frame(75, 0.5)
        // a new round opens with a look round the island; touching the aim or the view ends it at once
        if (store.you && v.phase === 'playing' && !play && !calm.matches && !document.hidden && v.tanks.every(t => !t.shots)) { sweep = sweepTake({ x: 0, y: 12, z: 0 }, 1.9, 3.8); rig.film(sweep) }
      }
      // while a finisher plays, the last state is still the one from before its shot: what the shot did stays as it was shown
      if (!play && !gag) { liveFires = v.fires; liveFields = v.fields ?? []; liveCharges = v.charges ?? []; syncCrates(v.crates ?? []); for (const c of v.fires) light(c) }
      syncMines()
      syncFields()
      syncCharges()
      if (spotMark.visible && !play && (v.turn !== spotFor || (v.phase !== 'playing' && v.phase !== 'resolving'))) spotMark.visible = false
      if (!play && !gag) structures.sync(mode === 'match' ? v.structs ?? [] : [])
      hillMark.visible = hillBeam.visible = mode === 'match' && !!v.hill
      if (v.hill) {
        const y = ground(v.hill.x, v.hill.z)
        hillMark.position.set(v.hill.x, y + 0.6, v.hill.z)
        hillMark.scale.setScalar(v.hill.r)
        hillBeam.position.set(v.hill.x, y, v.hill.z)
      }
      prizeObj.visible = mode === 'match' && !!v.prize; audio.prize(`${v.code}:${v.round}`, v.prize)
      if (mode === 'match') audio.crates(`${v.code}:${v.round}`, v.crates ?? [], heardFrom)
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
          wreck: !t.alive && !t.decoy, id: t.id, name: t.target ? say('label.target') : mine ? say('label.decoy') : p?.name ?? '?', color: p?.color ?? (t.target ? 0xf2f2ee : 0xffffff), body: p?.body ?? 0, paint: p?.paint, top: p?.top, gear: p?.gear, x: t.pos.x, y: t.pos.y, z: t.pos.z,
          heading: t.heading, elevation: t.elevation, alive: t.alive, hp: (t.hp * 100) / (t.max ?? 100), shield: t.shield, active: v.turn === t.id,
        }
      }))
      // hull that came back since the last look: field repairs or a repair kit
      // told apart by the ground, not the round number: the shop already carries the next round's number with this round's damage
      for (const { id, gain } of hulls.see(store.terrainRev, v.tanks)) {
        const at = v.tanks.find(k => k.id === id)!.pos
        if (!play) fx.number({ x: at.x, y: at.y + 1, z: at.z }, `+${gain}`, '#7df0c4')
      }
      // the deadline is part of the key so that two turns in a row by the same player count as two
      const key = `${v.round}:${v.phase === 'playing' ? `${v.turn}:${v.turnEndsAt}` : ''}`
      if (key !== turnKey && v.phase === 'playing') {
        turnKey = key
        fired = false
        // a turn handed back after a Spotting Round is the same turn going on: no call to arms, and the gun and the camera stay where the player has them
        const back = !!v.spotted && spotBack === `${v.round}:${v.turn}`
        spotBack = null
        const t = v.tanks.find(k => k.id === v.turn)
        // whoever only watches this turn begin sees a shame moment out first
        if (gaze.left > 0 && v.turn !== store.you) gaze.owed = true
        else if (t && !back) rig.target(t.pos.x, t.pos.y + 2, t.pos.z)
        if (v.turn === store.you && t && !back) {
          const me = store.me()
          const weapon: WeaponId = me && me.ammo[game.aim.weapon] > 0 ? game.aim.weapon : 'slug'
          game.aim = { heading: t.heading, elevation: t.elevation, power: t.power, weapon }
          units.get(store.you)?.model.setAim(t.heading, t.elevation)
          rig.behind(t.heading)
          rig.frame(46, 0.5)
          audio.turn()
          dirty = true
        }
      } else if (v.phase !== 'playing') turnKey = key
      // when a round or the match is over, the camera goes to whoever came through it
      const end = v.phase === 'shop' || v.phase === 'over' ? `${v.round}:${v.phase}` : ''
      if (end !== heroKey && !play) {
        heroKey = end
        if (hero && rig.filming === hero) rig.film(null)
        const won = v.tanks.find(t => t.id === pickHero(v.phase, v.tanks, v.players, v.lastSurvivor))
        hero = null
        if (won) {
          const away = (t: Tank) => Math.hypot(t.pos.x - won.pos.x, t.pos.z - won.pos.z)
          const wreck = v.tanks.filter(t => !t.alive && !t.decoy && t.id !== won.id).sort((a, b) => away(a) - away(b))[0]
          hero = heroTake(won.pos, wreck?.pos ?? null, survey(), stage.sunDir, calm.matches)
          rig.film(hero)
        }
      }
    } else {
      if (editing) return
      if (mode !== 'demo') {
        mode = 'demo'
        terrain = demo
        rig.cut()
        sweep = hero = null
        heroKey = ''
        ribbons.clear()
        stage.setMood(0); audio.mood(0)
        stage.setWater(WATER_Y)
        tracks.clear(); structures.clear()
        embers = []
        syncCrates([])
        syncMines()
        syncFields()
        syncCharges()
        ghost.keep(null)
        ;(land.rebuild(demo), stage.shoreline(land.group))
        trees.populate(demo)
        trees.clearAround(0, 0, 30)
        fx.clear()
        finishers.clear()
        flatIds.clear()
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
      seat(showcase(v ? v.players : BODY_NAMES.map((_, i) => ({ id: 'demo' + i, name: td(`body.${i}.name`), color: PALETTE[[0, 1, 2, 4, 3, 5, 6, 7][i] % PALETTE.length], body: i }))))
    }
  }

  function drawGuide(): void {
    const me = store.myTank()
    guide.visible = !!me && game.canAct()
    ghost.show(guide.visible, stage.time())
    dropMark.visible = false
    if (!guide.visible || !me) return
    const a = game.aim, f = flightOf(a.weapon)
    const start = muzzle({ ...me, heading: a.heading, elevation: a.elevation })
    const d = aimDir(a.heading, a.elevation)
    const sp = (a.power / 100) * MAX_SPEED * (me.barrel ?? 1) * f.speed, g = mapPhysics(store.view?.config).gravity
    const wind = store.view?.wind ?? { x: 0, y: 0, z: 0 }
    // only the first stretch of the arc is drawn: enough to read the angle, not enough to aim for you
    // a player who has never finished a match sees more of it on their first few shots
    const fired = store.me()?.stats?.shots ?? 0
    const span = arcShare(store.me()?.upgrades?.sight, fired < 3 && matchRecord().played === 0 ? fired : undefined, upgradeDef('sight', balanceOf(store.view?.config)).step) * ((2 * Math.max(4, d.y * sp)) / (g * f.gravity)) + 0.2
    const v = { x: d.x * sp, y: d.y * sp, z: d.z * sp }, p = { ...start }
    const steps = Math.max(1, Math.round(span / SIM_DT / guide.count))
    const magnets = liveFields.filter(k => k.kind === 'magnet')
    if (f.drop) {
      // flown on its own to the top of the arc, which is further than the dots go
      const q = { ...start }, u = { ...v }
      for (let i = 0; i < 20 / SIM_DT; i++) {
        if (!fly(f, q, u, g, wind, magnets)) continue
        dropMark.visible = Math.abs(q.x) < HALF && Math.abs(q.z) < HALF
        dropMark.position.set(q.x, ground(q.x, q.z) + 0.5, q.z)
        break
      }
    }
    for (let i = 0; i < guide.count; i++) {
      for (let s = 0; s < steps; s++) {
        fly(f, p, v, g, wind, magnets)
      }
      m4.makeTranslation(p.x, p.y, p.z)
      guide.setMatrixAt(i, m4)
    }
    guide.instanceMatrix.needsUpdate = true
  }

  stage.onFrame((real, time) => {
    // the shot that settles a round plays its last moments slowly
    if (slowLeft > 0 && rate > 0) { slowLeft -= real; if (slowLeft <= 0) document.body.classList.remove('finale') }
    if (holdLeft > 0 && rate > 0) holdLeft -= real
    const dt = real * rate * (slowLeft > 0 ? 0.18 : holdLeft > 0 ? HOLD_RATE : play?.replay ? play.speed ?? 0.5 : play?.slow && play.time >= play.slow.from && play.time < play.slow.to ? SLOW_RATE : 1)
    if (play) play.real += real
    ribbons.update(dt, store.view?.wind ?? { x: 0, z: 0 })
    stepPlayback(dt)
    // a finisher runs at the pace the match is being watched at, and never in slow motion
    finishers.update(real * rate)
    if (gag) { gag.real += real; if ((gag.left -= real * rate) <= 0) endGag() }
    if (gaze.left > 0 && (gaze.left -= real * rate) <= 0) endGaze()
    const shell = play?.flying[0]?.obj
    tracer.intensity = shell ? (stage.night() ? 420 : 90) : 0
    if (shell) { tracer.position.copy(shell.position); tracer.color.set(SHELL_COLOR[play!.flying[0].ev.kind]) }
    embers = embers.filter(e => e.until > time)
    for (const e of embers) if (Math.random() < dt * 2.2) fx.smoulder(e.x + (Math.random() - 0.5) * 2, e.y - Math.random() * 2.5, e.z + (Math.random() - 0.5) * 2, true)
    for (const m of mines.values()) (m.userData.dot as THREE.Mesh).visible = m.userData.armed !== false && time % 1.4 < 0.25
    chargeCalm.opacity = 0.5 + 0.3 * Math.sin(time * 3)
    chargeSoon.opacity = 0.55 + 0.4 * Math.sin(time * 11)
    chargeLampCalm.opacity = 1
    chargeLampCalm.color.setRGB(time % 1.2 < 0.6 ? 5 : 0.6, 0.5, 0.3)
    chargeLampSoon.color.setRGB(time % 0.3 < 0.15 ? 6 : 0.6, 0.5, 0.3)
    for (let i = pulses.length - 1; i >= 0; i--) {
      const k = pulses[i]
      k.age += dt
      const done = Math.min(1, k.age / 0.7)
      k.mesh.scale.setScalar(Math.max(0.01, k.r * (1 - (1 - done) ** 2)))
      ;(k.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - done)
      if (done >= 1) { stage.scene.remove(k.mesh); (k.mesh.material as THREE.Material).dispose(); pulses.splice(i, 1) }
    }
    if (prizeObj.visible) prizeBox.rotation.y = time * 1.2
    if (boltMark.visible) (boltMark.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.4 * Math.sin(time * 8)
    for (const o of fieldObjs) if (o.userData.ring) (o.userData.ring as THREE.Mesh).scale.setScalar(1 + 0.25 * Math.sin(time * 3))
    for (const [id, u] of units) {
      u.model.update(dt, time)
      const fume = u.model.exhaust(dt)
      if (fume) fx.exhaust(fume.x, fume.y, fume.z, fume.hard)
      const puff = u.model.smoke(dt)
      if (puff && id !== quiet) fx.smoulder(puff.x, puff.y, puff.z, puff.flame)
      if (u.slide) {
        // shoved by a Shunt: quick at first and slowing, on the ground all the way unless the ground falls from under it
        const sl = u.slide
        sl.age += dt
        const k = Math.min(1, sl.age / SHOVE_SECS), e = 1 - (1 - k) ** 2
        const x = sl.fx + (sl.tx - sl.fx) * e, z = sl.fz + (sl.tz - sl.fz) * e
        u.model.group.position.set(x, sl.air ? Math.max(ground(x, z), sl.fy + (sl.ty - sl.fy) * e) : ground(x, z), z)
        if (Math.random() < dt * 30) fx.exhaust(x, ground(x, z) + 0.3, z, true)
        if (k >= 1) u.slide = null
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
    structures.update(dt, time, store.view?.wind ?? { x: 2, z: 1 }, stage.night())
    for (const c of crates.values()) (c.userData.beam as THREE.Mesh).scale.x = (c.userData.beam as THREE.Mesh).scale.z = 0.8 + Math.sin(time * 2.2 + c.rotation.y) * 0.2
    const own = mode === 'match' ? units.get(store.you) : undefined
    if (own) {
      // behind a hill, the player's own tank still shows as a faint outline
      const p = own.model.group.position, lost = own.model.group.visible && !play && hiddenBy(ground, stage.camera.position, { x: p.x, y: p.y + 2.2, z: p.z })
      ghostShown += ((lost ? 1 : 0) - ghostShown) * (1 - Math.exp(-dt * 6))
      own.model.setGhost(ghostShown)
    }
    trees.update(stage.time(), store.view?.wind ?? { x: 1.4, z: 0.8 }, stage.camera, [...units.values()].map(u => u.model.group.position), own?.model.group.visible ? own.model.group.position : null)
    rig.update(real)
    dress(real)
  })

  /** An upright phone: the panels take the lower half of its picture. */
  function upright(): boolean { return window.innerWidth < 700 && window.innerHeight > window.innerWidth }
  /** How far the picture is lifted, as a part of its height, to keep a wreck clear of the bar a replay is watched with. */
  function overBar(): number {
    const bar = document.querySelector('.replay-bar')
    return bar ? THREE.MathUtils.clamp(0.76 - bar.getBoundingClientRect().top / window.innerHeight, 0, 0.25) : 0
  }

  /** What the lens does besides pointing: soft backgrounds, names and framing, for the pictures that are only looked at. */
  function dress(dt: number): void {
    const shown = document.body.classList, second = shown.contains('replay') || shown.contains('killcam')
    const portrait = !!hero && rig.filming === hero, menu = mode === 'demo'
    // once the shell has burst the smoke is the subject, and a sharp picture suits it better
    const burst = second && !!play && play.idx >= play.events.length
    lens.want = second ? (burst ? 0.25 : 1) : portrait ? 1 : menu ? 0.85 : 0
    lens.focus = rig.focus()
    lens.sharp = menu ? 15 : 5
    lens.update(dt)
    if (second || portrait) stage.camera.layers.disable(NAMES)
    else stage.camera.layers.enable(NAMES)
    // beside a panel rather than behind it, where the window is wide enough; the panels change sides with the language
    const wide = window.innerWidth >= 1100, side = document.documentElement.dir === 'rtl' ? -1 : 1
    const want = !wide ? 0 : menu ? 0.1 * side : portrait ? (store.view?.phase === 'over' ? -0.2 * side : 0.38) : 0
    const next = Math.abs(want - aside) < 0.0005 ? want : aside + (want - aside) * (1 - Math.exp(-dt * 3))
    // an upright phone in a match: the aiming and shell panels fill the lower half, so the picture sits in what is left above them
    const phase = store.view?.phase
    const high = !menu && !portrait && upright() && (phase === 'playing' || phase === 'resolving') ? 0.2 : gag ? overBar() : 0
    const up = Math.abs(high - lift) < 0.0005 ? high : lift + (high - lift) * (1 - Math.exp(-dt * 3))
    if (next === aside && up === lift) return
    aside = next; lift = up
    const { aspect } = stage.camera
    if (aside === 0 && lift === 0) stage.camera.clearViewOffset()
    else stage.camera.setViewOffset(aspect, 1, -aside * aspect, lift, aspect, 1)
  }

  store.subscribe(sync)
  sync()
  return game
}
