import assert from 'node:assert/strict';
import { Car } from '../../../src/vehicles/car.js';
import { CARS } from '../../../src/vehicles/cars.js';
import { createChassisGroundProbePoints, transformVehiclePoint, VEHICLE_WHEEL_MOUNTS } from '../../../src/vehicles/vehicle-suspension.js';

function world(heightAt) {
  return {
    heightAt,
    surfaceHeightAt: heightAt,
    surfaceInfoAt: () => ({ type: 'asphalt', grip: 1.04, rolling: 0.012, speed: 1 }),
    environment: () => ({ grip: 1 }),
    resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0, type: '' })
  };
}
function makeCar(options = {}) {
  const car = new Car({ ...CARS[0], ...options.spec }, null, 0, 0);
  car.y = Number.isFinite(options.y) ? options.y : -0.015;
  if (Number.isFinite(options.pitch)) car.pitch = options.pitch;
  if (Number.isFinite(options.roll)) car.roll = options.roll;
  if (Number.isFinite(options.pitchVelocity)) car.pitchVelocity = options.pitchVelocity;
  if (Number.isFinite(options.rollVelocity)) car.rollVelocity = options.rollVelocity;
  return car;
}
function advance(car, terrain, frames, dt = 1 / 60) {
  const controls = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };
  for (let index = 0; index < frames; index++) car.update(dt, controls, terrain);
  return car;
}

assert.equal(VEHICLE_WHEEL_MOUNTS.length, 4);
assert.ok(createChassisGroundProbePoints({ width: 1.9 }).length >= 20);

const point = transformVehiclePoint(
  { x: 0, y: 0, z: 0, yaw: Math.PI / 2, pitch: 0, roll: 0 },
  { x: 0, y: 0, z: -2 }
);
assert.ok(Math.abs(point.x - 2) < 1e-8);

const flat = world(() => 0);
const resting = makeCar();
advance(resting, flat, 300);
assert.ok(Math.abs(resting.y + 0.015) < 0.06);
assert.equal(resting.suspensionTelemetry.groundedWheels, 4);
assert.ok(resting.wheelNormalLoads.every(load => load > 0));
assert.ok(resting.wheelCompression.every(value => Math.abs(value) < 0.12));

const angle = 22 * Math.PI / 180;
const ramp = world((_x, z) => -z * Math.tan(angle));
const rampCar = makeCar({ pitch: angle });
advance(rampCar, ramp, 120);
assert.ok(rampCar.suspensionTelemetry.groundedWheels >= 3);
assert.ok(Number.isFinite(rampCar.pitch) && Number.isFinite(rampCar.roll));
assert.ok(rampCar.slopeAngle > 0.25);

const bump = world((x, z) => {
  const dx = x - 0.94, dz = z - 1.43;
  return dx * dx + dz * dz < 0.48 * 0.48 ? 0.24 : 0;
});
const bumpCar = makeCar();
bumpCar.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }, bump);
assert.ok(bumpCar.wheelCompression[1] > bumpCar.wheelCompression[0] + 0.035);
assert.ok(bumpCar.rollVelocity > 0);
advance(bumpCar, bump, 120);
assert.ok(Number.isFinite(bumpCar.roll) && Math.abs(bumpCar.roll) < 0.6
  && Number.isFinite(bumpCar.rollVelocity));

const drop = world((x, z) => {
  const dx = x + 0.94, dz = z - 1.43;
  return dx * dx + dz * dz < 0.5 * 0.5 ? -1.10 : 0;
});
const dropCar = makeCar();
advance(dropCar, drop, 90);
assert.ok(dropCar.suspensionTelemetry.groundedWheels < 4,
  `drop must unload at least one wheel: grounded=${dropCar.suspensionTelemetry.groundedWheels}, loads=${dropCar.wheelNormalLoads.map(value => Math.round(value)).join('/')}, compression=${dropCar.wheelCompression.map(value => value.toFixed(3)).join('/')}`);
assert.ok(dropCar.wheelNormalLoads.every(load => load >= 0));

const underbodyCar = makeCar({ y: -0.65 });
underbodyCar.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }, flat);
assert.ok(underbodyCar.chassisContactStats.contacts > 0,
  'an initially buried undertray must generate an upward force at its first physical step');
advance(underbodyCar, flat, 29);
assert.ok(Number.isFinite(underbodyCar.y) && Number.isFinite(underbodyCar.pitch));

const fallCar = makeCar({ y: 80, pitchVelocity: 0.8 });
advance(fallCar, flat, 60);
assert.equal(fallCar.suspensionTelemetry.groundedWheels, 0);
assert.ok(fallCar.verticalVelocity < -8 && fallCar.verticalVelocity > -12);
assert.ok(fallCar.y < 75.5);
assert.ok(fallCar.pitchVelocity > 0.55 && fallCar.pitch > 0.3);

console.log('Integrated suspension tests passed:', {
  staticRideHeight: Number(resting.y.toFixed(3)),
  staticLoads: resting.wheelNormalLoads.map(value => Math.round(value)),
  bumpRollDegrees: Number((bumpCar.roll * 180 / Math.PI).toFixed(1)),
  airborneVerticalSpeed: Number(fallCar.verticalVelocity.toFixed(2))
});
