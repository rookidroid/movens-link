// Keep-out zones: refuse any move whose joint-space path takes a part of the
// arm into an enabled zone. Installed as core's move guard, so every move
// request (3D view, positions, sequences, live follow) passes through it,
// in simulation and on the robot.

import type { PathHit } from '@shared/collision'
import { setMoveGuard, state, statusDegrees } from './core'
import { lib } from './library'
import { zoneBlock, zoneBlockHit } from './motion'

/** Why a move request is refused, or null */
export const checkMove = (path: string, body: unknown): string | null =>
  zoneBlock(path, body, state.calib, statusDegrees(), lib.zones)

/** Where a move request would enter a zone, or null */
export const moveHit = (path: string, body: unknown): PathHit | null =>
  zoneBlockHit(path, body, state.calib, statusDegrees(), lib.zones)

export function installSafety() {
  setMoveGuard(checkMove)
}
