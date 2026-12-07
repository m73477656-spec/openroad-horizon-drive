import assert from 'node:assert/strict';
import {
  createChassisGroundProbePoints,
  refreshWheelSuspensionVisuals,
  resolveChassisTerrainContacts,
  stepFourWheelSuspension,
  transformVehiclePoint,
  VEHICLE_WHEEL_MOUNTS
} from '../../../src/vehicles/vehicle-suspension.js';

function makeCar(overrides = {}) {
  const mass = overrides.spec?.mass ?? 1500;
  return {
    x: 0, y: -0.015, z: 0, yaw: 0, pitch: 0, roll: 0,
    vx: 0, vz: 0, verticalVelocity: 0, pitchVelocity: 0, rollVelocity: 0,
    forwardSpeed: 0, sideSpeed: 0,
    spec: { mass, power: 500, grip: 9, drive: 'AWD', ...overrides.spec },
    _suspensionCompression: [0, 0, 0, 0],
    _suspensionInitialized: false,
    _chassisGroundPoints: createChassisGroundProbePoints({ width: 1.9, length: 4.6 }),
    suspensionSetup: { width: 1.9, length: 4.6, height: 1.45, wheelRadius: 0.405 },
    ...overrides
  };
}

function heightWorld(heightAt) {
  return {
    heightAt,
    surfaceHeightAt: heightAt,
    resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0 })
  };
}

function advanceSuspension(car, world, frames = 180, dt = 1 / 60) {
  for (let frame = 0; frame < frames; frame++) {
    stepFourWheelSuspension(car, world, dt, car.suspensionSetup);
    resolveChassisTerrainContacts(car, world, dt, car._chassisGroundPoints);
    refreshWheelSuspensionVisuals(car, world, car.suspensionSetup);
  }
  return car;
}

const flatWorld = heightWorld(() => 12);
const flatCar = makeCar({ y: 11.985 });
advanceSuspension(flatCar, flatWorld);
assert.ok(Math.abs(flatCar.y - 11.985) < 0.035,
  `four balanced springs must hold the chassis at its static ride height on flat ground (y=${flatCar.y.toFixed(5)}, verticalVelocity=${flatCar.verticalVelocity.toFixed(5)}, compression=${flatCar.wheelCompression.map(value=>value.toFixed(3)).join('/')}, telemetry=${JSON.stringify(flatCar.suspensionTelemetry)}, contact=${JSON.stringify(flatCar.chassisContactStats)})`);
assert.ok(Math.abs(flatCar.pitch) < 0.015 && Math.abs(flatCar.roll) < 0.015,
  'flat ground must not introduce chassis pitch or roll');
assert.equal(flatCar.suspensionTelemetry.groundedWheels, 4,
  'all four wheels must retain contact on a flat surface');
assert.ok(flatCar.wheelCompression.every(value => Math.abs(value) < 0.025),
  'static flat-ground wheel compression must remain close to the design ride height');

const rampAngle = 22 * Math.PI / 180;
const rampGrade = Math.tan(rampAngle);
const rampWorld = heightWorld((_x, z) => -z * rampGrade);
const rampCar = makeCar();
advanceSuspension(rampCar, rampWorld, 300);
assert.ok(rampCar.pitch > 0.20,
  'front axle rising over a ramp must pitch the nose upward');
assert.ok(Math.abs(rampCar.pitch - rampAngle) < 0.20,
  'independent wheel forces should let the chassis settle toward the ramp plane');
assert.ok(rampCar.chassisContactStats.residualPenetration < 0.035,
  'the chassis support envelope must not remain buried in a planar ramp');

const steepRampAngle = 42 * Math.PI / 180;
const steepRampGrade = Math.tan(steepRampAngle);
const steepRampWorld = heightWorld((_x, z) => -z * steepRampGrade);
const steepRampCar = makeCar({ pitch: steepRampAngle });
advanceSuspension(steepRampCar, steepRampWorld, 30);
assert.ok(steepRampCar.suspensionTelemetry.groundedWheels >= 3,
  `the tyre contact patch must follow a steep plane when the chassis is aligned (grounded=${steepRampCar.suspensionTelemetry.groundedWheels}, compression=${steepRampCar.wheelCompression.map(value=>value.toFixed(3)).join('/')})`);

const bumpWorld = heightWorld((x, z) => {
  const dx = x - 0.94, dz = z - 1.43;
  return dx * dx + dz * dz < 0.48 * 0.48 ? 0.24 : 0;
});
const bumpCar = makeCar();
stepFourWheelSuspension(bumpCar, bumpWorld, 1 / 60, bumpCar.suspensionSetup);
const firstBumpCompression = bumpCar.wheelCompression.slice();
assert.ok(firstBumpCompression[1] > firstBumpCompression[0] + 0.05,
  'the right-rear wheel must initially compress when it meets a one-wheel bump');
assert.ok(bumpCar.rollVelocity > 0.01,
  `an upward force at the right side must initially rotate the chassis in the right-up direction (rollVelocity=${bumpCar.rollVelocity.toFixed(5)}, compression=${firstBumpCompression.map(value=>value.toFixed(3)).join('/')})`);
resolveChassisTerrainContacts(bumpCar, bumpWorld, 1 / 60, bumpCar._chassisGroundPoints);
refreshWheelSuspensionVisuals(bumpCar, bumpWorld, bumpCar.suspensionSetup);
advanceSuspension(bumpCar, bumpWorld, 90);
assert.ok(Number.isFinite(bumpCar.roll) && Math.abs(bumpCar.roll) < 0.55
  && Number.isFinite(bumpCar.rollVelocity) && Math.abs(bumpCar.rollVelocity) < 0.22,
  `one-wheel bump oscillation must settle quickly instead of continuing to rock (roll rate=${bumpCar.rollVelocity.toFixed(3)} rad/s)`);

const oneWheelDropWorld = heightWorld((_x, z) => (x => {
  const dx = x + 0.94, dz = z - 1.43;
  return dx * dx + dz * dz < 0.50 * 0.50 ? -0.55 : 0;
})(_x));
const dropCar = makeCar();
advanceSuspension(dropCar, oneWheelDropWorld, 90);
assert.ok(dropCar.suspensionTelemetry.groundedWheels < 4,
  'wheel contact state must remain bounded when one corner drops away');
assert.ok(Math.abs(dropCar.pitch) < 0.65 && Math.abs(dropCar.roll) < 0.65,
  'a single dropped wheel must not flip the chassis while the droop stop remains engaged');

const contactCar = makeCar({ y: -0.65 });
const contactWorld = heightWorld(() => 0);
const before = resolveChassisTerrainContacts(contactCar, contactWorld, 1 / 60, contactCar._chassisGroundPoints);
assert.ok(before.contacts > 0 && before.maxPenetration > 0.2,
  'the chassis solver must detect a deeply buried underbody');
assert.ok(before.residualPenetration < before.maxPenetration,
  'rigid-body positional correction must reduce deep chassis penetration');
assert.ok(Number.isFinite(contactCar.y) && Number.isFinite(contactCar.pitch) && Number.isFinite(contactCar.roll),
  'chassis contact correction must preserve finite pose state');

// A vehicle in free fall must not be held near a low terminal speed by the
// suspension solver, and its body should retain pitch angular momentum.
const fallCar = makeCar({ y: 80, pitchVelocity: 0.8 });
advanceSuspension(fallCar, flatWorld, 120);
assert.equal(fallCar.suspensionTelemetry.groundedWheels, 0,
  'a vehicle above the terrain must remain fully airborne');
assert.ok(fallCar.verticalVelocity < -10 && fallCar.verticalVelocity > -40,
  `free fall must accelerate under gravity with aerodynamic drag, not float (vy=${fallCar.verticalVelocity.toFixed(2)} m/s)`);
assert.ok(fallCar.y < 65,
  'the airborne chassis must fall a meaningful distance instead of gliding');
assert.ok(fallCar.pitchVelocity > 0.35 && fallCar.pitch > 0.2,
  'airborne chassis must preserve its angular momentum rather than self-level abruptly');

const transformed = transformVehiclePoint(makeCar({ yaw: Math.PI / 2 }), { x: 0, y: 0, z: -2 });
assert.ok(Math.abs(transformed.x - 2) < 1e-8,
  'vehicle-local front points must match the renderer yaw rotation in world space');
assert.equal(VEHICLE_WHEEL_MOUNTS.length, 4, 'suspension must track exactly four wheel contact points');

console.log('Four-wheel suspension and chassis contact tests passed:', {
  flatRideHeight: Number(flatCar.y.toFixed(3)),
  rampPitchDegrees: Number((rampCar.pitch * 180 / Math.PI).toFixed(1)),
  bumpRollDegrees: Number((bumpCar.roll * 180 / Math.PI).toFixed(1)),
  deepContactCorrection: Number(before.maxPenetration.toFixed(3)),
  residualPenetration: Number(before.residualPenetration.toFixed(3))
});
