const PACEJKA_SHAPE = 1.5;
const PACEJKA_CURVATURE = 0.3;
const RELAXATION_LENGTH = 0.4;
const CORNERING_STIFFNESS_RATIO = 10;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Smooth Pacejka-style response. The stiffness argument is B; shape is C and
 * curvature is E. Slip angles are radians, not degrees.
 */
export function magicFormula(slip, stiffness = 10, shape = PACEJKA_SHAPE, curvature = PACEJKA_CURVATURE) {
  const b = Math.max(0, finite(stiffness));
  const c = Math.max(0, finite(shape));
  const e = finite(curvature);
  const x = clamp(finite(slip), -5, 5) * b;
  const curved = x - e * (x - Math.atan(x));
  return Math.sin(c * Math.atan(curved));
}

/**
 * First-order tyre relaxation in the contact-patch travel domain:
 * alpha += (rawAlpha - alpha) * clamp(speed * dt / relaxationLength, 0, 1).
 */
export function relaxationBlend(speed, dt, relaxationLength = RELAXATION_LENGTH) {
  const length = Math.max(0.05, finite(relaxationLength, RELAXATION_LENGTH));
  const travel = Math.max(0, Math.abs(finite(speed))) * Math.max(0, finite(dt));
  return clamp(travel / length, 0, 1);
}

export function pacejkaLateralResponse(
  slipAngle,
  normalLoad,
  friction,
  corneringStiffnessRatio = CORNERING_STIFFNESS_RATIO
) {
  const load = Math.max(0, finite(normalLoad));
  const mu = Math.max(0, finite(friction, 1));
  const peakForce = load * mu;
  if (peakForce <= 1e-6) return 0;

  const stiffnessRatio = clamp(finite(corneringStiffnessRatio, CORNERING_STIFFNESS_RATIO), 8, 12);
  const corneringStiffness = load * stiffnessRatio;
  const b = corneringStiffness / (PACEJKA_SHAPE * peakForce);
  return -magicFormula(slipAngle, b, PACEJKA_SHAPE, PACEJKA_CURVATURE) * peakForce;
}

/**
 * Combined-slip tyre forces. The progressive Pacejka lateral response and
 * longitudinal brush response share one friction ellipse.
 */
export function evaluateTireForces({
  slipRatio = 0,
  slipAngle = 0,
  normalLoad = 0,
  friction = 1,
  longitudinalStiffness = 92_000,
  corneringStiffnessRatio = CORNERING_STIFFNESS_RATIO
} = {}) {
  const load = Math.max(0, finite(normalLoad));
  const limit = Math.max(0, finite(friction, 1)) * load;
  if (limit <= 1e-6) return { longitudinal: 0, lateral: 0, limit: 0, utilization: 0 };

  const longitudinalDemand = Math.tanh(
    clamp(finite(slipRatio), -3, 3) * Math.max(0, finite(longitudinalStiffness)) / Math.max(1_000, limit)
  );
  const lateralForce = pacejkaLateralResponse(
    clamp(finite(slipAngle), -1.2, 1.2),
    load,
    friction,
    corneringStiffnessRatio
  );
  const lateralDemand = lateralForce / limit;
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
  // Clear weather (grip = 1) is neutral. Poor weather reduces friction smoothly.
  const weather = 0.55 + 0.45 * clamp(finite(weatherGrip, 1), 0, 1);
  // Keep ordinary road cars inside the requested 1.0–1.2 asphalt range while
  // retaining a small, bounded difference between vehicle setups.
  const vehicle = clamp(finite(vehicleGrip, 8.5) / 8.5, 0.97, 1.15);
  return clamp(surface * weather * vehicle, 0.35, 1.9);
}

export const TIRE_MODEL_CONSTANTS = Object.freeze({
  pacejkaShape: PACEJKA_SHAPE,
  pacejkaCurvature: PACEJKA_CURVATURE,
  relaxationLength: RELAXATION_LENGTH,
  corneringStiffnessRatio: CORNERING_STIFFNESS_RATIO
});
