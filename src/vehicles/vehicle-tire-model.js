function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Combined-slip brush approximation. Longitudinal and lateral forces share
 * one friction ellipse, so braking/drive torque removes the grip available
 * for cornering. Stiffness is expressed in force per unit slip.
 */
export function evaluateTireForces({
  slipRatio = 0,
  slipAngle = 0,
  normalLoad = 0,
  friction = 1,
  longitudinalStiffness = 95_000,
  lateralStiffness = 82_000
} = {}) {
  const load = Math.max(0, finite(normalLoad));
  const limit = Math.max(0, finite(friction, 1)) * load;
  if (limit <= 1e-6) return { longitudinal: 0, lateral: 0, limit: 0, utilization: 0 };

  const longitudinalDemand = Math.tanh(
    clamp(finite(slipRatio), -3, 3) * Math.max(0, finite(longitudinalStiffness)) / Math.max(1_000, limit)
  );
  const lateralDemand = -Math.tanh(
    clamp(finite(slipAngle), -1.2, 1.2) * Math.max(0, finite(lateralStiffness)) / Math.max(1_000, limit)
  );
  const utilization = Math.hypot(longitudinalDemand, lateralDemand);
  const scale = utilization > 1 ? 1 / utilization : 1;
  return {
    longitudinal: longitudinalDemand * limit * scale,
    lateral: lateralDemand * limit * scale,
    limit,
    utilization: Math.min(1, utilization)
  };
}

export function tyreFriction(surfaceGrip, weatherGrip, vehicleGrip) {
  const surface = clamp(finite(surfaceGrip, 1), 0.2, 2);
  const weather = 0.55 + 0.45 * clamp(finite(weatherGrip, 1), 0, 1);
  const vehicle = clamp(finite(vehicleGrip, 8.5) / 8.5, 0.72, 1.22);
  return clamp(surface * weather * vehicle, 0.35, 1.9);
}
