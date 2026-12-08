import { describe, expect, it } from 'vitest'
import { armCapsules, pathCollision, poseCollisions, segmentBoxDistance, zoneHitsBase } from '../src/shared/collision'
import { KIN, type Vec3 } from '../src/shared/kinematics'
import type { Zone } from '../src/shared/types'

const zone = (center: Vec3, size: Vec3, enabled = true, id = 'z'): Zone => ({
  id,
  name: id,
  enabled,
  center,
  size
})
const UP = [0, 0, 0, 0, 0] // the arm points straight up
const TOP = KIN.D1 + KIN.A2 + KIN.D4 + KIN.D6 // tool height when straight up

describe('segmentBoxDistance', () => {
  const lo: Vec3 = [0, 0, 0],
    hi: Vec3 = [10, 10, 10]
  it('is zero when the segment crosses or lies in the box', () => {
    expect(segmentBoxDistance([-5, 5, 5], [15, 5, 5], lo, hi)).toBe(0)
    expect(segmentBoxDistance([2, 2, 2], [8, 8, 8], lo, hi)).toBe(0)
  })
  it('measures to a parallel face', () => {
    expect(segmentBoxDistance([-5, 5, 13], [15, 5, 13], lo, hi)).toBeCloseTo(3, 6)
  })
  it('measures to an edge and a corner', () => {
    expect(segmentBoxDistance([13, 14, -5], [13, 14, 15], lo, hi)).toBeCloseTo(5, 6)
    expect(segmentBoxDistance([13, 14, 22], [20, 20, 30], lo, hi)).toBeCloseTo(13, 6)
  })
  it('passes a corner diagonally', () => {
    // The line x + y = 24 passes the (10, 10) edge at distance 4/sqrt(2)
    expect(segmentBoxDistance([24, 0, 5], [0, 24, 5], lo, hi)).toBeCloseTo(4 / Math.SQRT2, 5)
  })
})

describe('poseCollisions', () => {
  it('builds capsules for the moving parts', () => {
    expect(new Set(armCapsules(UP).map((c) => c.part))).toEqual(
      new Set(['shoulder', 'upper arm', 'elbow', 'forearm', 'wrist', 'tool link', 'gripper'])
    )
  })
  it('ignores a far zone', () => {
    expect(poseCollisions(UP, [zone([600, 0, 300], [100, 100, 100])])).toEqual([])
  })
  it('finds the gripper in a zone on the tool point', () => {
    expect(poseCollisions(UP, [zone([0, 0, TOP], [20, 20, 20])])).toEqual([{ zoneId: 'z', part: 'gripper' }])
  })
  it('finds the arm in a zone beside the elbow', () => {
    const elbowZ = KIN.D1 + KIN.A2
    // Elbow housing radius 40 + margin 10
    // Elbow housing radius 40 + margin 10; the box's near face is 30 mm in from its centre
    expect(poseCollisions(UP, [zone([85, 0, elbowZ], [60, 60, 60])])).toEqual([])
    expect(poseCollisions(UP, [zone([75, 0, elbowZ], [60, 60, 60])])).toEqual([{ zoneId: 'z', part: 'elbow' }])
  })
  it('keeps a margin to the surface', () => {
    // Upper arm radius 32 + margin 10: a box 45 mm from its axis is clear, 35 mm is not
    const z = KIN.D1 + KIN.A2 / 2
    expect(poseCollisions(UP, [zone([45 + 50, 0, z], [100, 10, 10])])).toEqual([])
    expect(poseCollisions(UP, [zone([35 + 50, 0, z], [100, 10, 10])])).toHaveLength(1)
  })
  it('ignores disabled zones', () => {
    expect(poseCollisions(UP, [zone([0, 0, TOP], [20, 20, 20], false)])).toEqual([])
  })
})

describe('pathCollision', () => {
  const left = [0, -60, 0, 0, 0],
    right = [0, 60, 0, 0, 0]
  const overTop = zone([0, 0, TOP + 40], [80, 80, 40]) // just above the upright tool

  it('blocks a sweep through a zone between two clear poses', () => {
    expect(poseCollisions(left, [overTop])).toEqual([])
    expect(poseCollisions(right, [overTop])).toEqual([])
    const hit = pathCollision(left, right, [overTop])
    expect(hit).not.toBeNull()
    expect(hit!.t).toBeGreaterThan(0.3)
    expect(hit!.t).toBeLessThan(0.7)
  })
  it('allows a sweep beside the zone', () => {
    expect(pathCollision(left, right, [zone([0, 400, TOP], [80, 80, 40])])).toBeNull()
  })
  it('ignores disabled zones', () => {
    expect(pathCollision(left, right, [{ ...overTop, enabled: false }])).toBeNull()
  })
  it('blocks a target inside a zone', () => {
    const hit = pathCollision(left, UP, [zone([0, 0, TOP], [20, 20, 20])])
    expect(hit).toMatchObject({ zoneId: 'z', part: 'gripper' })
    expect(hit!.t).toBeGreaterThan(0.9)
  })
  it('lets the arm move out of a zone it starts in', () => {
    const around = zone([0, 0, TOP], [20, 20, 20])
    expect(pathCollision(UP, right, [around])).toBeNull()
  })
  it('blocks entering another zone while escaping', () => {
    const around = zone([0, 0, TOP], [20, 20, 20], true, 'a')
    // Close to the tool's arc a little way towards `right`
    const next = zone([150, 0, TOP - 20], [20, 20, 20], true, 'b')
    expect(pathCollision(UP, right, [around, next])).toMatchObject({ zoneId: 'b' })
  })
})

describe('zoneHitsBase', () => {
  it('flags a zone on the base or column', () => {
    expect(zoneHitsBase(zone([0, 0, 30], [50, 50, 50]))).toBe(true)
    expect(zoneHitsBase(zone([80, 0, 150], [40, 40, 40]))).toBe(true)
  })
  it('accepts a table under the base and zones clear of it', () => {
    expect(zoneHitsBase(zone([0, 0, -50], [2000, 2000, 100]))).toBe(false)
    expect(zoneHitsBase(zone([500, 0, 100], [100, 100, 100]))).toBe(false)
  })
})

describe('zoneBlock (move requests)', async () => {
  const { zoneBlock, moveTargetDegrees } = await import('../src/renderer/lib/motion')
  const calib = Object.fromEntries(
    [1, 2, 3, 4, 5].map((i) => ['j' + i, { spd: 10, home: 0, min: -180, max: 180, limits: false }])
  )
  const wall = zone([0, 0, TOP + 40], [80, 80, 40], true, 'Ceiling')
  const left = [0, -60, 0, 0, 0]

  it('refuses a joint move that sweeps through a zone', () => {
    const body = { a1: 0, a2: 60, a3: 0, a4: 0, a5: 0, speed: 0.5 }
    expect(zoneBlock('/movejoints', body, calib, left, [wall])).toMatch(/Blocked: .* "Ceiling" on the way/)
    expect(zoneBlock('/movejoints', body, calib, left, [{ ...wall, enabled: false }])).toBeNull()
  })
  it('reads joint moves given in steps', () => {
    expect(moveTargetDegrees('/movejoints', { j2: 600 }, calib, left)).toEqual([0, 60, 0, 0, 0])
  })
  it('checks pose moves through IK', () => {
    // Straight up: the tool lands in a zone around the top
    const pose = { x: 0, y: 0, z: TOP, pitch: 90 }
    expect(zoneBlock('/movepose', pose, calib, left, [zone([0, 0, TOP], [20, 20, 20], true, 'Top')])).toMatch(/"Top"/)
  })
  it('lets moves through when the arm is not known', () => {
    expect(zoneBlock('/movejoints', { a2: 60 }, calib, null, [wall])).toBeNull()
    expect(zoneBlock('/servo', { us: 1500 }, calib, left, [wall])).toBeNull()
  })
})
