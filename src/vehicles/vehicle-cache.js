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
  'y','yaw','yawRate','collisionYawRate','nitro','vx','vz','forwardSpeed','sideSpeed','speedKmh','_physicsAccumulator',
  'wheelSpin','steer','steeringAngle','pitch','roll','verticalVelocity','pitchVelocity','rollVelocity',
  'gear','rpm','engineRPM','_shiftTimer','_physicsInitialized','collisionImpulse','collisionTimer','airDrag','downforce','tractionControl','absActive'
];

export function copyVehicleState(next, old) {
  for (const key of VEHICLE_STATE_FIELDS) next[key] = old[key];
  for (const key of ['wheelAngularSpeed','wheelSlipRatio','wheelSlipAngle','_tireNormalLoadFilter','wheelNormalLoads','wheelLongitudinalForces','wheelLateralForces','wheelSteeringAngles']) {
    next[key] = [...(old[key] || [0,0,0,0])];
  }
  next.wheelCompression = [...(old.wheelCompression || [0,0,0,0])];
  next.wheelSurfaceHeights = [...(old.wheelSurfaceHeights || [0,0,0,0])];
  next._suspensionCompression = [...(old._suspensionCompression||old.wheelCompression)];
  next._suspensionInitialized = old._suspensionInitialized===true;
  next.suspensionTelemetry = {...(old.suspensionTelemetry||{})};
  next.chassisContactStats = {...(old.chassisContactStats||{})};
  return next;
}
