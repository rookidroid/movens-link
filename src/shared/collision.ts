// Keep-out zones: does any part of the arm enter an axis-aligned box?
// The moving parts are modelled as capsules (a segment plus a radius) around
// the drawn geometry, with a safety margin added. Moves are checked along the
// joint-space path the firmware takes: every joint moves linearly and all of
// them finish together.

import {
  CAP,
  COLUMN_R,
  BASE_R,
  DECK_H,
  FINGER,
  FINGER_OPEN_MAX,
  GRIPPER_LEN,
  HOUSING,
  LINK_R,
  PALM
} from './armGeometry'
import { jointFrames, KIN, type Vec3 } from './kinematics'
import type { Zone } from './types'

/** Clearance kept between the arm's surface and a zone, mm */
export const MARGIN = 10
/** Largest joint step between two checked poses along a path, degrees */
export const PATH_STEP_DEG = 2

export interface Capsule {
  part: string
  a: Vec3
  b: Vec3
  r: number
}

export interface Hit {
  zoneId: string
  part: string
}

export interface PathHit extends Hit {
  t: number // 0 = start, 1 = target
  deg: number[] // the pose that collides
}

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (k: number, a: Vec3): Vec3 => [k * a[0], k * a[1], k * a[2]]
const at = (p: Vec3, dir: Vec3, d: number) => add(p, scale(d, dir))
const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t
]

/** Capsules around the arm's moving parts at joint angles `deg`. The fixed
 *  base and column cannot move into anything and are left out. */
export function armCapsules(deg: number[]): Capsule[] {
  const fr = jointFrames(deg)
  const n = fr.axes[1],
    a5 = fr.axes[4],
    t = fr.approach
  const housing = (part: string, p: Vec3, axis: Vec3, h: { r: number; len: number }): Capsule => ({
    part,
    a: at(p, axis, -(h.len / 2 + CAP)),
    b: at(p, axis, h.len / 2 + CAP),
    r: h.r
  })
  const palm = at(fr.tool, t, -GRIPPER_LEN)
  // Fingers at full opening, so the check holds whatever the gripper does
  const fingerOff = (FINGER_OPEN_MAX + FINGER[0]) / 2
  const fingerR = Math.hypot(FINGER[0], FINGER[2]) / 2
  return [
    housing('shoulder', fr.shoulder, n, HOUSING.shoulder),
    { part: 'upper arm', a: fr.shoulder, b: fr.elbow, r: LINK_R.upper },
    housing('elbow', fr.elbow, n, HOUSING.elbow),
    { part: 'forearm', a: fr.elbow, b: fr.wrist, r: LINK_R.forearm },
    housing('wrist', fr.wrist, a5, HOUSING.wristHub),
    { part: 'tool link', a: fr.wrist, b: palm, r: LINK_R.toolLink },
    {
      part: 'gripper',
      a: at(palm, a5, -(PALM[0] / 2)),
      b: at(palm, a5, PALM[0] / 2),
      r: Math.hypot(PALM[1], PALM[2]) / 2
    },
    // The gap between the jaws: closing fingers sweep it, and it holds what is gripped
    { part: 'gripper', a: palm, b: fr.tool, r: PALM[2] / 2 },
    { part: 'gripper', a: at(palm, a5, fingerOff), b: at(fr.tool, a5, fingerOff), r: fingerR },
    { part: 'gripper', a: at(palm, a5, -fingerOff), b: at(fr.tool, a5, -fingerOff), r: fingerR }
  ]
}

export const zoneMin = (z: Zone): Vec3 => [
  z.center[0] - z.size[0] / 2,
  z.center[1] - z.size[1] / 2,
  z.center[2] - z.size[2] / 2
]
export const zoneMax = (z: Zone): Vec3 => [
  z.center[0] + z.size[0] / 2,
  z.center[1] + z.size[1] / 2,
  z.center[2] + z.size[2] / 2
]

/** Distance from a point to a box (0 inside it) */
export function pointBoxDistance(p: Vec3, lo: Vec3, hi: Vec3): number {
  let s = 0
  for (let i = 0; i < 3; i++) {
    const d = p[i] < lo[i] ? lo[i] - p[i] : p[i] > hi[i] ? p[i] - hi[i] : 0
    s += d * d
  }
  return Math.sqrt(s)
}

/** Distance from segment a-b to a box (0 if they touch). The distance from a
 *  point moving along a segment to a convex set is convex in the segment
 *  parameter, so a ternary search finds its minimum. */
export function segmentBoxDistance(a: Vec3, b: Vec3, lo: Vec3, hi: Vec3): number {
  const f = (t: number) => pointBoxDistance(lerp3(a, b, t), lo, hi)
  let l = 0,
    r = 1
  for (let i = 0; i < 40; i++) {
    const m1 = l + (r - l) / 3,
      m2 = r - (r - l) / 3
    if (f(m1) <= f(m2)) r = m2
    else l = m1
  }
  return Math.min(f(0), f(1), f((l + r) / 2))
}

/** Parts of the arm at `deg` inside (or within MARGIN of) an enabled zone */
export function poseCollisions(deg: number[], zones: Zone[]): Hit[] {
  const on = zones.filter((z) => z.enabled)
  if (!on.length) return []
  const caps = armCapsules(deg)
  const hits: Hit[] = []
  for (const z of on) {
    const lo = zoneMin(z),
      hi = zoneMax(z)
    for (const c of caps)
      if (segmentBoxDistance(c.a, c.b, lo, hi) < c.r + MARGIN) {
        hits.push({ zoneId: z.id, part: c.part })
        break
      }
  }
  return hits
}

/** First collision on the joint-space move from `from` to `to`, or null.
 *  A start already inside a zone may move out of it: hits on the zones the
 *  start touches are ignored until the arm is clear, but the target itself
 *  must be clear of every zone. */
export function pathCollision(from: number[], to: number[], zones: Zone[]): PathHit | null {
  if (!zones.some((z) => z.enabled)) return null
  const span = Math.max(0, ...from.map((v, i) => Math.abs((to[i] ?? v) - v)))
  const steps = Math.max(1, Math.ceil(span / PATH_STEP_DEG))
  let escaping: Set<string> | null = null
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const deg = from.map((v, j) => v + ((to[j] ?? v) - v) * t)
    const hits = poseCollisions(deg, zones)
    if (i === 0) {
      if (hits.length) escaping = new Set(hits.map((h) => h.zoneId))
      continue
    }
    if (!hits.length) {
      escaping = null
      continue
    }
    const blocking = i === steps || !escaping ? hits : hits.filter((h) => !escaping!.has(h.zoneId))
    if (blocking.length) return { ...blocking[0], t, deg }
  }
  return null
}

/** Whether a zone overlaps the fixed base or the column, where the arm can't
 *  avoid it (MARGIN included) */
export function zoneHitsBase(z: Zone): boolean {
  const lo = zoneMin(z),
    hi = zoneMax(z)
  // A vertical cylinder on the J1 axis. The base stands on the mounting
  // surface, so a zone that only reaches down to z = 0 (a table) is fine.
  const cylinder = (z0: number, z1: number, r: number) => {
    if (hi[2] <= z0 || lo[2] >= z1 + MARGIN) return false
    const dx = Math.max(lo[0], -hi[0], 0)
    const dy = Math.max(lo[1], -hi[1], 0)
    return Math.hypot(dx, dy) < r + MARGIN
  }
  return cylinder(0, DECK_H, BASE_R) || cylinder(DECK_H, KIN.D1, COLUMN_R)
}
