/**
 * Four-contact terrain sampling and gravity/traction terms for a vehicle.
 * Positive longitudinal grade means the surface rises in front of the vehicle.
 */
const GRAVITY = 9.81;
const VEHICLE_WHEELBASE = 2.72;
const VEHICLE_CG_HEIGHT = 0.55;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
export const VEHICLE_CONTACT_HALF_LENGTH = 1.43;
export const VEHICLE_CONTACT_HALF_WIDTH = 0.86;

/** Convert normalized steering into a target lateral acceleration, then into
 * the corresponding road-wheel angle. The tyre model still determines the
 * actual response, so this is not a hidden yaw-rate controller. */
export function vehicleSteeringAngle(input, speed, grip, normalAcceleration = GRAVITY, wheelbase = VEHICLE_WHEELBASE) {
  const steer = Number.isFinite(input) ? clamp(input, -1, 1) : 0;
  const velocity = Number.isFinite(speed) ? Math.max(0, Math.abs(speed)) : 0;
  const mu = Number.isFinite(grip) ? Math.max(0, grip) : 0;
  const normal = Number.isFinite(normalAcceleration) ? Math.max(0, normalAcceleration) : GRAVITY;
  const base = Number.isFinite(wheelbase) ? Math.max(1.5, wheelbase) : VEHICLE_WHEELBASE;
  const requestedLateralAcceleration = steer * mu * normal * 0.98;
  const wheelAngle = Math.atan(base * requestedLateralAcceleration / Math.max(9, velocity * velocity));
  // Keep the front wheels near centre while launching. Large parking-speed
  // steering angles create a sharp lateral impulse before the chassis is moving.
  // Allow real parking-lot steering, then let the lateral-acceleration model
  // progressively reduce road-wheel angle as speed rises.
  const lowSpeedLock = 0.52 - 0.38 * clamp(velocity / 35, 0, 1);
  return clamp(wheelAngle, -lowSpeedLock, lowSpeedLock);
}

/** Remaining lateral tyre capacity after longitudinal force uses part of the
 * contact patch friction budget (a friction-circle approximation). */
export function combinedSlipLateralLimit(normalLoad, grip, longitudinalForce = 0) {
  const load = Number.isFinite(normalLoad) ? Math.max(0, normalLoad) : 0;
  const mu = Number.isFinite(grip) ? Math.max(0, grip) : 0;
  const capacity = load * mu;
  const usedLongitudinal = clamp(
    Number.isFinite(longitudinalForce) ? Math.abs(longitudinalForce) : 0,
    0,
    capacity
  );
  return Math.sqrt(Math.max(0, capacity * capacity - usedLongitudinal * usedLongitudinal));
}

/** Remaining longitudinal tyre capacity after the requested lateral force is reserved. */
export function combinedSlipLongitudinalLimit(normalLoad, grip, lateralForce = 0) {
  const load = Number.isFinite(normalLoad) ? Math.max(0, normalLoad) : 0;
  const mu = Number.isFinite(grip) ? Math.max(0, grip) : 0;
  const capacity = load * mu;
  const usedLateral = clamp(
    Number.isFinite(lateralForce) ? Math.abs(lateralForce) : 0,
    0,
    capacity
  );
  return Math.sqrt(Math.max(0, capacity * capacity - usedLateral * usedLateral));
}

/** Cornering stiffness scales with vehicle mass and the catalogue handling stat. */
export function vehicleCorneringStiffness(spec = {}, speedFactor = 1) {
  const mass = Number.isFinite(spec?.mass) ? Math.max(500, spec.mass) : 1500;
  const handling = Number.isFinite(spec?.handling) ? clamp(spec.handling / 8.5, 0.9, 1.18) : 1;
  const speed = Number.isFinite(speedFactor) ? clamp(speedFactor, 0, 1) : 0;
  return mass * 110 * handling * speed;
}

/** Progressive tyre saturation keeps breakaway smooth instead of hard-clipping
 * the lateral force at the friction limit. The linear slope near zero is 1. */
export function progressiveTireLateralForce(slipAngle, corneringStiffness, forceLimit, travelSign = 1) {
  const stiffness = Number.isFinite(corneringStiffness) ? Math.max(0, corneringStiffness) : 0;
  const limit = Number.isFinite(forceLimit) ? Math.max(0, forceLimit) : 0;
  const slip = Number.isFinite(slipAngle) ? slipAngle : 0;
  const direction = travelSign < 0 ? -1 : 1;
  if (limit <= 1e-6 || stiffness <= 0) return 0;
  const requestedForce = -stiffness * slip * direction;
  return limit * Math.tanh(requestedForce / limit);
}

const DEG = Math.PI / 180;
const CLIMB_LIMITS = Object.freeze({ awd: 36 * DEG, rwd: 30 * DEG, fwd: 27 * DEG, offroad: 42 * DEG });

/** Maximum sustainable forward grade for the vehicle's tyre/drivetrain setup. */
export function vehicleMaximumClimbAngle(spec = {}) {
  const layout = String(spec?.drive || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const design = String(spec?.design || '').toLowerCase();
  const description = `${design} ${spec?.type || ''} ${spec?.name || ''}`.toLowerCase();
  const offroad = /offroad|off-road|rally|4x4|suv|внедорож|ралли/.test(description);
  if (offroad && (layout.includes('AWD') || layout.includes('4WD') || layout.includes('4X4'))) return CLIMB_LIMITS.offroad;
  if (layout.includes('AWD') || layout.includes('4WD') || layout.includes('4X4')) return CLIMB_LIMITS.awd;
  if (layout === 'FWD' || layout.includes('FRONT')) return CLIMB_LIMITS.fwd;
  if (layout === 'RWD' || layout.includes('REAR')) return CLIMB_LIMITS.rwd;
  return 22 * DEG;
}

/**
 * Remove drive torque before the sustainable grade and cap momentum on an
 * impossible powered climb. The envelope is independent of engine power/nitro:
 * boost cannot manufacture tyre normal load or extra friction.
 */
export function vehicleUphillEnvelope(spec, uphillAngle) {
  const angle = Number.isFinite(uphillAngle) ? Math.max(0, uphillAngle) : 0;
  const maximumAngle = vehicleMaximumClimbAngle(spec);
  const fadeStart = maximumAngle - 4 * DEG;
  const t = clamp((angle - fadeStart) / (maximumAngle - fadeStart), 0, 1);
  const smooth = t * t * (3 - 2 * t);
  const excess = Math.max(0, angle - maximumAngle);
  // A hard ceiling: above the vehicle's rated angle, powered and carried
  // uphill motion are both stopped. The car may roll back under gravity.
  const maxUphillSpeed = excess > 0 ? 0 : Infinity;
  return {
    maximumAngle,
    driveFactor: 1 - smooth,
    maxUphillSpeed,
    excessAngle: excess
  };
}

/** Keep gravity-driven speed under control on steep descents.
 * Below 20 degrees the normal vehicle speed envelope is unchanged; the
 * limit then fades smoothly toward a controllable crawl on very steep faces. */
export function vehicleDownhillSpeedLimit(spec = {}, slopeAngle = 0) {
  const angle = Number.isFinite(slopeAngle) ? Math.max(0, slopeAngle) : 0;
  const fadeStart = 32 * DEG;
  const fullControl = 58 * DEG;
  if (angle <= fadeStart) return Infinity;
  const t = clamp((angle - fadeStart) / (fullControl - fadeStart), 0, 1);
  const smooth = t * t * (3 - 2 * t);
  const handling = Number.isFinite(spec?.handling) ? clamp(spec.handling / 8.5, 0.94, 1.04) : 1;
  return (30 - 16 * smooth) * handling;
}

function sampleHeight(world, x, z, yaw) {
  let height;
  if (typeof world?.surfaceHeightAt === 'function') height = world.surfaceHeightAt(x, z, yaw);
  if (!Number.isFinite(height) && typeof world?.heightAt === 'function') height = world.heightAt(x, z);
  return Number.isFinite(height) ? height : 0;
}

/** Fit a local surface plane from the four tyre contact patches. */
export function sampleVehicleSlope(
  world, x, z, yaw,
  halfLength = VEHICLE_CONTACT_HALF_LENGTH,
  halfWidth = VEHICLE_CONTACT_HALF_WIDTH
) {
  const longitudinal = Number.isFinite(halfLength) ? Math.max(.25, Math.abs(halfLength)) : VEHICLE_CONTACT_HALF_LENGTH;
  const lateral = Number.isFinite(halfWidth) ? Math.max(.25, Math.abs(halfWidth)) : VEHICLE_CONTACT_HALF_WIDTH;
  const safeYaw = Number.isFinite(yaw) ? yaw : 0;
  const safeX = Number.isFinite(x) ? x : 0, safeZ = Number.isFinite(z) ? z : 0;
  const forwardX = Math.sin(safeYaw), forwardZ = -Math.cos(safeYaw);
  const rightX = Math.cos(safeYaw), rightZ = Math.sin(safeYaw);
  const pointHeight = (along, across) => sampleHeight(
    world,
    safeX + forwardX * along + rightX * across,
    safeZ + forwardZ * along + rightZ * across,
    safeYaw
  );

  const rearLeft = pointHeight(-longitudinal, -lateral);
  const rearRight = pointHeight(-longitudinal, lateral);
  const frontLeft = pointHeight(longitudinal, -lateral);
  const frontRight = pointHeight(longitudinal, lateral);
  const rearHeight = (rearLeft + rearRight) * .5;
  const frontHeight = (frontLeft + frontRight) * .5;
  const leftHeight = (rearLeft + frontLeft) * .5;
  const rightHeight = (rearRight + frontRight) * .5;
  const grade = (frontHeight - rearHeight) / (longitudinal * 2);
  const lateralGrade = (rightHeight - leftHeight) / (lateral * 2);

  // The local plane normal accounts for both gradients, reducing normal load
  // on diagonal slopes rather than considering only the vehicle's forward axis.
  const gradientMagnitude = Math.sqrt(1 + grade * grade + lateralGrade * lateralGrade);
  const normalAcceleration = GRAVITY / gradientMagnitude;
  return {
    grade,
    angle: Math.atan(grade),
    lateralGrade,
    lateralAngle: Math.atan(lateralGrade),
    totalAngle: Math.atan(Math.hypot(grade, lateralGrade)),
    gravityAcceleration: -GRAVITY * grade / gradientMagnitude,
    lateralGravityAcceleration: -GRAVITY * lateralGrade / gradientMagnitude,
    normalAcceleration,
    contactHeights: [rearLeft, rearRight, frontLeft, frontRight]
  };
}

/**
 * Estimate axle normal-load distribution on an incline, including longitudinal
 * weight transfer from acceleration/braking. AWD can use both axle loads;
 * single-axle drivetrains are limited to the load on their driven axle.
 */
export function vehicleAxleLoadDistribution(spec, slope, longitudinalAcceleration = 0) {
  const grade = Number.isFinite(slope?.grade) ? slope.grade : 0;
  const acceleration = Number.isFinite(longitudinalAcceleration)
    ? clamp(longitudinalAcceleration, -15, 15)
    : 0;
  const slopeTransfer = grade * VEHICLE_CG_HEIGHT / VEHICLE_WHEELBASE;
  const accelerationTransfer = acceleration * VEHICLE_CG_HEIGHT / (VEHICLE_WHEELBASE * GRAVITY);
  const frontShare = clamp(0.52 - slopeTransfer - accelerationTransfer, 0.12, 0.88);
  const rearShare = 1 - frontShare;
  const layout = String(spec?.drive || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const drivenShare = layout.includes('AWD') || layout.includes('4WD') || layout.includes('4X4')
    ? 1
    : layout === 'FWD' || layout.includes('FRONT')
      ? frontShare
      : layout === 'RWD' || layout.includes('REAR')
        ? rearShare
        : 0.68;
  return { frontShare, rearShare, drivenShare };
}

/**
 * Return tyre-limited acceleration. driveFactor is the share of total tyre
 * normal load available to the driven axle(s); braking uses the default 1.
 */
export function availableLongitudinalTraction(slope, grip, driveFactor = 1) {
  const normal = Number.isFinite(slope?.normalAcceleration) ? Math.max(0, slope.normalAcceleration) : GRAVITY;
  const coefficient = Number.isFinite(grip) ? Math.max(0, grip) : 0;
  const drivenShare = Number.isFinite(driveFactor) ? Math.max(0, Math.min(1, driveFactor)) : 1;
  return normal * coefficient * drivenShare;
}

export const VEHICLE_SLOPE_CONSTANTS = Object.freeze({
  gravity: GRAVITY,
  contactHalfLength: VEHICLE_CONTACT_HALF_LENGTH,
  contactHalfWidth: VEHICLE_CONTACT_HALF_WIDTH
});
