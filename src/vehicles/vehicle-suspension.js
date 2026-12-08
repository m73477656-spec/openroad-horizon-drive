const WHEELBASE_HALF = 1.43;
const TRACK_HALF = 0.86;
const BODY_MOUNT_Y = 0.62;
const MAX_BUMP_TRAVEL = 0.18;
const MAX_DROOP_TRAVEL = 0.18;
const CONTACT_SKIN = 0.018;

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function rotateVehicleVector(x, y, z, yaw, pitch, roll) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const y1 = cp * y - sp * z;
  const z1 = sp * y + cp * z;
  const x2 = cr * x - sr * y1;
  const y2 = sr * x + cr * y1;
  return [cy * x2 - sy * z1, y2, sy * x2 + cy * z1];
}

export const VEHICLE_WHEEL_MOUNTS = Object.freeze([
  Object.freeze({ x: -TRACK_HALF, z: WHEELBASE_HALF, label: 'rear-left', front: false, left: true }),
  Object.freeze({ x: TRACK_HALF, z: WHEELBASE_HALF, label: 'rear-right', front: false, left: false }),
  Object.freeze({ x: -TRACK_HALF, z: -WHEELBASE_HALF, label: 'front-left', front: true, left: true }),
  Object.freeze({ x: TRACK_HALF, z: -WHEELBASE_HALF, label: 'front-right', front: true, left: false })
]);

export function transformVehiclePoint(car, point) {
  const offset = rotateVehicleVector(
    point.x ?? point[0] ?? 0,
    point.y ?? point[1] ?? 0,
    point.z ?? point[2] ?? 0,
    finite(car?.yaw),
    finite(car?.pitch),
    finite(car?.roll)
  );
  return {
    x: finite(car?.x) + offset[0],
    y: finite(car?.y) + offset[1],
    z: finite(car?.z) + offset[2],
    offset
  };
}

export function createChassisGroundProbePoints(setup = {}) {
  const width = Math.max(1.7, finite(setup.width, 1.95));
  const innerX = Math.min(0.68, width * 0.34);
  const sideX = Math.max(0.72, width * 0.47);
  const points = [];
  for (const z of [-1.12, 0, 1.12]) {
    for (const x of [-innerX, 0, innerX]) points.push({ x, y: 0.355, z });
  }
  for (const x of [-width * 0.29, 0, width * 0.29]) {
    points.push({ x, y: 0.33, z: -2.37 });
    points.push({ x: x * 0.72, y: 0.295, z: 2.38 });
  }
  for (const side of [-1, 1]) {
    for (const z of [-1.0, 0, 1.0]) points.push({ x: side * sideX, y: 0.385, z });
  }
  return points;
}

export const VEHICLE_SUSPENSION_CONSTANTS = Object.freeze({
  wheelbaseHalf: WHEELBASE_HALF,
  trackHalf: TRACK_HALF,
  bodyMountY: BODY_MOUNT_Y,
  maxBumpTravel: MAX_BUMP_TRAVEL,
  maxDroopTravel: MAX_DROOP_TRAVEL,
  contactSkin: CONTACT_SKIN
});
