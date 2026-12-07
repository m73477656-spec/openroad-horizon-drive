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

const DEG = Math.PI / 180;
const CLIMB_LIMITS = Object.freeze({ awd: 28 * DEG, rwd: 23 * DEG, fwd: 21 * DEG, offroad: 32 * DEG });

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
  const maxUphillSpeed = excess > 0
    ? Math.max(0.45, 2.2 - excess * 8)
    : Infinity;
  return {
    maximumAngle,
    driveFactor: 1 - smooth,
    maxUphillSpeed,
    excessAngle: excess
  };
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
    ? 0.88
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
