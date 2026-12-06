/**
 * Longitudinal terrain sampling and gravity/traction terms for a vehicle.
 *
 * The car's forward vector follows the game's convention:
 *   x = sin(yaw), z = -cos(yaw)
 *
 * Positive grade therefore means the terrain rises in front of the vehicle.
 * This module deliberately does not mutate the world or vehicle; it provides a
 * deterministic sample that can be tested independently from rendering.
 */

const GRAVITY = 9.81;
const DEFAULT_PROBE_DISTANCE = 2.2;
const MAX_SAMPLE_GRADE = 2.5;

function sampleHeight(world, x, z, yaw) {
  let height;
  if (typeof world?.surfaceHeightAt === 'function') {
    height = world.surfaceHeightAt(x, z, yaw);
  }
  if (!Number.isFinite(height) && typeof world?.heightAt === 'function') {
    height = world.heightAt(x, z);
  }
  return Number.isFinite(height) ? height : 0;
}

/**
 * Sample the surface ahead of and behind the vehicle and calculate the
 * component of gravity acting along the vehicle's forward axis.
 *
 * @param {object} world World-like object exposing surfaceHeightAt/heightAt.
 * @param {number} x Vehicle world X coordinate.
 * @param {number} z Vehicle world Z coordinate.
 * @param {number} yaw Vehicle heading in radians.
 * @param {number} [probeDistance=2.2] Half-distance between height samples.
 * @returns {{grade:number, angle:number, gravityAcceleration:number,
 *   normalAcceleration:number, aheadHeight:number, behindHeight:number}}
 */
export function sampleVehicleSlope(
  world,
  x,
  z,
  yaw,
  probeDistance = DEFAULT_PROBE_DISTANCE
) {
  const distance = Number.isFinite(probeDistance)
    ? Math.max(0.25, Math.abs(probeDistance))
    : DEFAULT_PROBE_DISTANCE;
  const safeYaw = Number.isFinite(yaw) ? yaw : 0;
  const safeX = Number.isFinite(x) ? x : 0;
  const safeZ = Number.isFinite(z) ? z : 0;
  const forwardX = Math.sin(safeYaw);
  const forwardZ = -Math.cos(safeYaw);

  const aheadHeight = sampleHeight(
    world,
    safeX + forwardX * distance,
    safeZ + forwardZ * distance,
    safeYaw
  );
  const behindHeight = sampleHeight(
    world,
    safeX - forwardX * distance,
    safeZ - forwardZ * distance,
    safeYaw
  );

  const rawGrade = (aheadHeight - behindHeight) / (distance * 2);
  const grade = Math.max(-MAX_SAMPLE_GRADE, Math.min(MAX_SAMPLE_GRADE, rawGrade));
  const angle = Math.atan(grade);
  const normalAcceleration = GRAVITY * Math.cos(angle);
  const gravityAcceleration = -GRAVITY * Math.sin(angle);

  return {
    grade,
    angle,
    gravityAcceleration,
    normalAcceleration,
    aheadHeight,
    behindHeight
  };
}

/**
 * Return the maximum longitudinal tire acceleration available on the sampled
 * slope. `grip` is the combined surface/weather/vehicle friction coefficient.
 *
 * @param {{normalAcceleration:number}} slope Result of sampleVehicleSlope().
 * @param {number} grip Non-negative friction coefficient.
 * @returns {number} Maximum tire-limited longitudinal acceleration in m/s².
 */
export function availableLongitudinalTraction(slope, grip) {
  const normal = Number.isFinite(slope?.normalAcceleration)
    ? Math.max(0, slope.normalAcceleration)
    : GRAVITY;
  const coefficient = Number.isFinite(grip) ? Math.max(0, grip) : 0;
  return normal * coefficient;
}

export const VEHICLE_SLOPE_CONSTANTS = Object.freeze({
  gravity: GRAVITY,
  defaultProbeDistance: DEFAULT_PROBE_DISTANCE,
  maxSampleGrade: MAX_SAMPLE_GRADE
});
