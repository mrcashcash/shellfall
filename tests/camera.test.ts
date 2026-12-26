import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { createCameraRig } from '../src/client/scene/camera'

const rig = () => createCameraRig(new THREE.PerspectiveCamera(), { addEventListener: () => {} } as unknown as HTMLElement, () => 0)

describe('the camera rig', () => {
  it('says how it is framed, so whatever borrows the picture can put it back as it was', () => {
    const r = rig()
    r.frame(75, 0.5)
    const before = r.framing
    r.frame(36, 0.92)
    expect(before).toEqual([75, 0.5])
    expect(r.framing).toEqual([36, 0.92])
    r.frame(...before)
    expect(r.framing).toEqual([75, 0.5])
  })
})
