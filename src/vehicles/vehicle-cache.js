import { buildCarVisual } from './car.js';

// Vehicle meshes are keyed by the 70 stable catalog IDs and shared by the
// garage and active player car. Keeping one bounded catalog cache avoids
// rebuilding GPU buffers every time the player browses the garage.
export const visualCache = new Map();

export function visualFor(gl, spec) {
  let visual = visualCache.get(spec.id);
  if (!visual) {
    visual = buildCarVisual(gl, spec);
    visualCache.set(spec.id, visual);
  }
  return visual;
}

const VEHICLE_STATE_FIELDS = [
  'y','yaw','nitro','vx','vz','forwardSpeed','sideSpeed','speedKmh',
  'wheelSpin','steer','pitch','roll','verticalVelocity','gear','rpm',
  'driftPoints','driftTimer','collisionImpulse','collisionTimer'
];

export function copyVehicleState(next, old) {
  for (const key of VEHICLE_STATE_FIELDS) next[key] = old[key];
  next.wheelCompression = [...old.wheelCompression];
  next.wheelSurfaceHeights = [...old.wheelSurfaceHeights];
  return next;
}
