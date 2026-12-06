import assert from 'node:assert/strict';
import { sampleVehicleSlope, availableLongitudinalTraction } from '../../../src/vehicles/slope-physics.js';
import { Car } from '../../../src/vehicles/car.js';
import { CARS } from '../../../src/vehicles/cars.js';

const flatWorld = {
  heightAt: () => 12,
  surfaceHeightAt: () => 12
};
const flat = sampleVehicleSlope(flatWorld, 0, 0, 0);
assert.ok(Math.abs(flat.grade) < 1e-12, 'flat ground must have zero grade');
assert.ok(Math.abs(flat.angle) < 1e-12, 'flat ground must have zero slope angle');
assert.ok(Math.abs(flat.gravityAcceleration) < 1e-12, 'flat ground must have no longitudinal gravity force');
assert.ok(Math.abs(flat.normalAcceleration - 9.81) < 1e-9, 'flat ground must retain full normal gravity');

const grade = 0.5;
const uphillWorld = {
  heightAt: (_x, z) => -z * grade,
  surfaceHeightAt: (_x, z) => -z * grade
};
const uphill = sampleVehicleSlope(uphillWorld, 0, 0, 0);
assert.ok(Math.abs(uphill.grade - grade) < 1e-9, 'forward-rising terrain must produce a positive grade');
assert.ok(uphill.angle > 0, 'forward-rising terrain must produce an uphill angle');
assert.ok(uphill.gravityAcceleration < 0, 'gravity must oppose forward travel uphill');
assert.ok(uphill.normalAcceleration < 9.81, 'normal gravity must fall as the slope becomes steeper');

const downhill = sampleVehicleSlope({
  heightAt: (_x, z) => z * grade,
  surfaceHeightAt: (_x, z) => z * grade
}, 0, 0, 0);
assert.ok(downhill.grade < 0, 'terrain falling forward must produce a negative grade');
assert.ok(downhill.gravityAcceleration > 0, 'gravity must accelerate forward travel downhill');

const traction = availableLongitudinalTraction(uphill, 0.8);
assert.ok(traction > 0 && traction < 9.81 * 0.8, 'slope traction must be limited by the reduced normal force');
assert.equal(availableLongitudinalTraction(uphill, -1), 0, 'negative grip must never create traction');

function makePhysicsWorld(gradeValue) {
  const heightAt = (_x, z) => -z * gradeValue;
  return {
    heightAt,
    surfaceHeightAt: heightAt,
    surfaceInfoAt: () => ({ type: 'asphalt', grip: 1, rolling: 0.08, speed: 1 }),
    surfaceAt: () => 'asphalt',
    environment: () => ({ grip: 1 }),
    resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0, type: '' })
  };
}

const vehicleSpec = CARS.find(car => Number.isFinite(car.power) && Number.isFinite(car.mass));
assert.ok(vehicleSpec, 'catalog must provide a valid vehicle physics spec');
const steepWorld = makePhysicsWorld(1.8);
const steepCar = new Car(vehicleSpec, null, 0, 0);
steepCar.yaw = 0;
for (let frame = 0; frame < 180; frame++) {
  steepCar.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, steepWorld);
}
assert.ok(steepCar.slopeAngle > 1, 'vehicle must report the steep forward incline');
assert.ok(steepCar.availableTraction < 9.81, 'steep incline must reduce available tire force');
assert.ok(steepCar.forwardSpeed < 0.5, `vehicle must not climb a slope beyond its traction and power limits (speed ${steepCar.forwardSpeed.toFixed(3)} m/s)`);
assert.ok(Number.isFinite(steepCar.x) && Number.isFinite(steepCar.y) && Number.isFinite(steepCar.z), 'slope physics must keep vehicle state finite');

const mildWorld = makePhysicsWorld(0.08);
const mildCar = new Car(vehicleSpec, null, 0, 0);
mildCar.yaw = 0;
for (let frame = 0; frame < 120; frame++) {
  mildCar.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, mildWorld);
}
assert.ok(mildCar.forwardSpeed > 3, 'a drivable road grade must remain climbable');
assert.ok(mildCar.slopeAngle > 0, 'mild incline must be exposed to vehicle telemetry');

const cachedGripControls = { throttle: 0.8, brake: 0, steer: 0.1, handbrake: false, boost: false };
let legacyEnvironmentCalls = 0;
const cachedGripWorld = {
  heightAt: () => 12,
  surfaceHeightAt: () => 12,
  surfaceInfoAt: () => ({ type: 'asphalt', grip: 1, rolling: 0.08, speed: 1 }),
  surfaceAt: () => 'asphalt',
  environment: () => { legacyEnvironmentCalls++; return { grip: 0.66 }; },
  resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0, type: '' })
};
const legacyGripCar = new Car(vehicleSpec, null, 0, 0);
legacyGripCar.update(1 / 60, cachedGripControls, cachedGripWorld);
assert.equal(legacyEnvironmentCalls, 1, 'legacy vehicle update should obtain its weather grip from the world');
legacyEnvironmentCalls = 0;
const sharedEnvironment = { grip: 0.66 };
const cachedGripCar = new Car(vehicleSpec, null, 0, 0);
cachedGripCar.update(1 / 60, cachedGripControls, cachedGripWorld, sharedEnvironment);
assert.equal(legacyEnvironmentCalls, 0, 'vehicle update must reuse a supplied frame environment');
for (const field of ['x', 'z', 'y', 'yaw', 'vx', 'vz', 'forwardSpeed', 'sideSpeed', 'availableTraction', 'speedKmh']) {
  assert.equal(cachedGripCar[field], legacyGripCar[field], `cached environment must preserve physics field ${field}`);
}

console.log('Slope-aware vehicle physics test passed:', {
  flatGrade: flat.grade,
  uphillGrade: uphill.grade,
  downhillGravityAcceleration: downhill.gravityAcceleration,
  steepInclineSpeed: Number(steepCar.forwardSpeed.toFixed(3)),
  mildInclineSpeed: Number(mildCar.forwardSpeed.toFixed(3))
});
