// Physical dimensions of the arm's parts (mm), shared by the 3D model
// (renderer/lib/armModel.ts) and the keep-out zone collision model
// (collision.ts), so the two cannot drift apart.

export const GRIPPER_LEN = 80 // palm -> fingertips
export const BASE_H = 42 // top of the fixed base
export const BASE_R = 98 // widest radius of the fixed base
export const DECK_H = 68 // top of the turntable
export const COLUMN_R = 54 // widest radius of the column
export const CAP = 5 // thickness of a joint's end caps
export const ROLL_FROM = 78
export const ROLL_TO = 16 // the roll housing, before the wrist
export const PALM = [100, 22, 32] // across the jaws, along the tool, thick
export const FINGER = [8, GRIPPER_LEN - PALM[1] / 2, 20]
export const FINGER_OPEN_MAX = 70 // gap between the fingers when fully open

/** Joint housings: radius and length along the joint axis (caps excluded) */
export const HOUSING = {
  shoulder: { r: 48, len: 120 },
  elbow: { r: 40, len: 100 },
  wristHub: { r: 24, len: 68 }
}

/** Largest radius of each link */
export const LINK_R = {
  upper: 32,
  forearm: 29.5, // the roll band is the widest part
  toolLink: 17
}
