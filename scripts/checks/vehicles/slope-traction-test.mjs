import assert from 'node:assert/strict';
import { ackermannSteering, magicFormula, sampleVehicleRoadPlane, VEHICLE_DYNAMICS_CONSTANTS } from '../../../src/vehicles/vehicle-physics.js';
import { evaluateTireForces, tyreFriction } from '../../../src/vehicles/vehicle-tire-model.js';
import { Car } from '../../../src/vehicles/car.js';
import { CARS } from '../../../src/vehicles/cars.js';

function flatWorld(grip = 1.04, weatherGrip = 1) {
  const heightAt = () => 12;
  return {
    heightAt, surfaceHeightAt: heightAt,
    surfaceInfoAt: () => ({ type: 'asphalt', grip, rolling: 0.012, speed: 1 }),
    surfaceAt: () => 'asphalt',
    environment: () => ({ grip: weatherGrip }),
    resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0, type: '' })
  };
}
function carOnFlat(spec) {
  const car = new Car(spec, null, 0, 0);
  car.y = 11.985;
  return car;
}
function advance(car, world, controls, frames, dt = 1 / 60) {
  for (let frame = 0; frame < frames; frame++) car.update(dt, controls, world);
  return car;
}
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };

assert.equal(VEHICLE_DYNAMICS_CONSTANTS.wheels.length, 4);
assert.ok(Math.abs(VEHICLE_DYNAMICS_CONSTANTS.fixedTimestep - 1 / 120) < 1e-12);
assert.ok(VEHICLE_DYNAMICS_CONSTANTS.wheelbase > 2.5 && VEHICLE_DYNAMICS_CONSTANTS.trackWidth > 1.5);

const plane = sampleVehicleRoadPlane({ surfaceHeightAt: (_x, z) => -z * 0.20 }, 0, 0, 0);
assert.ok(Math.abs(plane.grade - 0.20) < 1e-9);
assert.ok(plane.gravityForward < 0 && plane.normalY < 1);
const crossPlane = sampleVehicleRoadPlane({ surfaceHeightAt: (x, z) => -z * 0.12 + x * 0.18 }, 0, 0, 0);
assert.ok(Math.abs(crossPlane.lateralGrade - 0.18) < 1e-9);

assert.equal(magicFormula(0, 10.5, 1.65, 0.97), 0);
assert.ok(magicFormula(0.12, 10.5, 1.65, 0.97) > 0.7);
assert.ok(Math.abs(magicFormula(-0.12, 10.5, 1.65, 0.97) + magicFormula(0.12, 10.5, 1.65, 0.97)) < 1e-10);
const combined = evaluateTireForces({ slipRatio: 0.18, slipAngle: 0.04, normalLoad: 3800, friction: 1.1 });
const lateralOnly = evaluateTireForces({ slipRatio: 0, slipAngle: 0.04, normalLoad: 3800, friction: 1.1 });
assert.ok(Math.hypot(combined.longitudinal, combined.lateral) <= combined.limit + 1e-6);
assert.ok(Math.abs(combined.lateral) < Math.abs(lateralOnly.lateral));
assert.ok(tyreFriction(1.04, 0.4, 8.5) < tyreFriction(1.04, 1, 8.5));

const rightSteering = ackermannSteering(0.7, 8);
const leftSteering = ackermannSteering(-0.7, 8);
assert.ok(rightSteering.center > 0.25 && rightSteering.wheels[3] > rightSteering.wheels[2]);
assert.ok(leftSteering.center < -0.25 && Math.abs(leftSteering.wheels[2]) > Math.abs(leftSteering.wheels[3]));
assert.ok(Math.abs(ackermannSteering(1, 55).center) < Math.abs(ackermannSteering(1, 8).center));

const rwd = CARS.find(spec => spec.drive === 'RWD' && spec.power > 450);
const electric = CARS.find(spec => /электро/i.test(spec.type || ''));
assert.ok(rwd && electric);

const impactImpulseCar = carOnFlat(rwd);
impactImpulseCar.y = 80;
impactImpulseCar.collisionYawRate = 0.55;
impactImpulseCar.update(1 / 120, idle, flatWorld());
assert.ok(impactImpulseCar.yawRate > 0.5 && impactImpulseCar.yaw > 0
  && impactImpulseCar.collisionYawRate === 0,
  'a collision angular impulse must be consumed once and integrated into free-flight chassis yaw');

const staticCar = carOnFlat(rwd);
advance(staticCar, flatWorld(), idle, 300);
assert.ok(Math.abs(staticCar.y - 11.985) < 0.06);
assert.equal(staticCar.suspensionTelemetry.groundedWheels, 4);
assert.ok(staticCar.wheelNormalLoads.every(load => Number.isFinite(load) && load > 0));
const staticLoad = staticCar.wheelNormalLoads.reduce((sum, load) => sum + load, 0);
assert.ok(staticLoad > rwd.mass * 9.81 * 0.82 && staticLoad < rwd.mass * 9.81 * 1.18);

const launchCar = carOnFlat(rwd);
advance(launchCar, flatWorld(), { ...idle, throttle: 1 }, 180);
assert.ok(launchCar.forwardSpeed > 7);
assert.ok(launchCar.wheelAngularSpeed.some(value => value > 10));
assert.ok(launchCar.wheelNormalLoads.every(value => Number.isFinite(value) && value >= 0));
assert.ok(launchCar.gear >= 1 && launchCar.rpm > 0);

const electricCar = carOnFlat(electric);
advance(electricCar, flatWorld(), { ...idle, throttle: 1 }, 120);
assert.ok(electricCar.forwardSpeed > 6);

const parkedTurnCar = carOnFlat(rwd);
advance(parkedTurnCar, flatWorld(), { ...idle, steer: 1 }, 120);
assert.ok(Math.abs(parkedTurnCar.yaw) < 1e-6,
  'a stationary vehicle must not rotate just because the steering rack is turned');

const launchTurnCar = carOnFlat(rwd);
let launchPathLength = 0;
for (let frame = 0; frame < 120; frame++) {
  const x = launchTurnCar.x, z = launchTurnCar.z;
  launchTurnCar.update(1 / 60, { ...idle, throttle: 1, steer: 0.75 }, flatWorld());
  launchPathLength += Math.hypot(launchTurnCar.x - x, launchTurnCar.z - z);
}
assert.ok(launchTurnCar.forwardSpeed > 5);
assert.ok(launchPathLength > 4);
assert.ok(Math.abs(launchTurnCar.yaw) < launchPathLength / 3.5,
  'steering rotation must follow travelled distance instead of spinning the car in place');

function roadSpeedCorner(direction) {
  const car = carOnFlat(rwd);
  car.vz = -24;
  for (let frame = 0; frame < 100; frame++) {
    car.update(1 / 60, { ...idle, steer: direction * 0.32 }, flatWorld());
  }
  return car;
}
const rightCorner = roadSpeedCorner(1);
const leftCorner = roadSpeedCorner(-1);
assert.ok(rightCorner.yaw > 0.04 && leftCorner.yaw < -0.04);
assert.ok(rightCorner.x > 0.4 && leftCorner.x < -0.4);
assert.ok(Math.abs(rightCorner.x + leftCorner.x) < 0.12);

const brakingCar = carOnFlat(rwd);
brakingCar.vz = -25;
advance(brakingCar, flatWorld(), { ...idle, brake: 1 }, 120);
assert.ok(Math.abs(brakingCar.forwardSpeed) < 11);

const reverseCar = carOnFlat(rwd);
advance(reverseCar, flatWorld(), { ...idle, brake: 1 }, 150);
assert.ok(reverseCar.forwardSpeed < -2 && reverseCar.gear === -1);

const handbrakeCar = carOnFlat(rwd);
handbrakeCar.vz = -18;
advance(handbrakeCar, flatWorld(), { ...idle, handbrake: true }, 90);
assert.ok(Math.abs(handbrakeCar.forwardSpeed) < 14);

const coastCar = carOnFlat(rwd);
coastCar.vz = -18;
advance(coastCar, flatWorld(), idle, 240);
assert.ok(coastCar.forwardSpeed < 18);

const downhillWorld = {
  surfaceHeightAt: (_x, z) => 12 + z * 0.20,
  heightAt: (_x, z) => 12 + z * 0.20,
  surfaceInfoAt: () => ({ type: 'asphalt', grip: 1.04, rolling: 0.012, speed: 1 }),
  surfaceAt: () => 'asphalt',
  environment: () => ({ grip: 1 }),
  resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0, type: '' })
};
const downhillCar = carOnFlat(rwd);
downhillCar.vz = -8;
advance(downhillCar, downhillWorld, idle, 60);
assert.ok(downhillCar.forwardSpeed > 8.6);

const uphillWorld = {
  surfaceHeightAt: (_x, z) => 12 - z * 0.12,
  heightAt: (_x, z) => 12 - z * 0.12,
  surfaceInfoAt: () => ({ type: 'asphalt', grip: 1.04, rolling: 0.012, speed: 1 }),
  surfaceAt: () => 'asphalt',
  environment: () => ({ grip: 1 }),
  resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0, type: '' })
};
const flatCoast = carOnFlat(rwd);
const uphillCoast = carOnFlat(rwd);
flatCoast.vz = uphillCoast.vz = -22;
advance(flatCoast, flatWorld(), idle, 60);
advance(uphillCoast, uphillWorld, idle, 60);
assert.ok(uphillCoast.forwardSpeed < flatCoast.forwardSpeed - 0.35);

const weatherCar = carOnFlat(rwd);
weatherCar.update(1 / 60, idle, flatWorld(), { grip: 0.4 });
assert.ok(weatherCar.effectiveGrip > 0.4);

const airborneCar = new Car(rwd, null, 0, 0);
airborneCar.y = 80;
airborneCar.vz = -25;
airborneCar._physicsInitialized = true;
airborneCar.wheelAngularSpeed = [-25 / 0.36, -25 / 0.36, -25 / 0.36, -25 / 0.36];
airborneCar.pitchVelocity = 0.8;
advance(airborneCar, flatWorld(), { ...idle, throttle: 1, steer: 1 }, 60);
assert.equal(airborneCar.suspensionTelemetry.groundedWheels, 0);
assert.equal(airborneCar.availableTraction, 0);
assert.ok(airborneCar.forwardSpeed < 25 && airborneCar.forwardSpeed > 22);
assert.ok(airborneCar.verticalVelocity < -8 && airborneCar.verticalVelocity > -12);
assert.ok(airborneCar.pitchVelocity > 0.55 && airborneCar.pitch > 0.3);

const resetCar = carOnFlat(rwd);
resetCar.wheelAngularSpeed = [80, 80, 80, 80];
resetCar.resetDynamics();
assert.ok(resetCar.wheelAngularSpeed.every(value => value === 0)
  && resetCar.forwardSpeed === 0 && resetCar.wheelSpin === 0
  && resetCar._physicsAccumulator === 0);

function runAtFrameRate(fps) {
  const car = carOnFlat(rwd);
  const controls = { throttle: 0.72, brake: 0, steer: 0.21, handbrake: false, boost: false };
  for (let index = 0; index < fps * 3; index++) car.update(1 / fps, controls, flatWorld());
  return { x: car.x, z: car.z, y: car.y, vx: car.vx, vz: car.vz, yaw: car.yaw, speed: car.speedKmh };
}
const reference = runAtFrameRate(60);
for (const fps of [30, 90, 120, 144]) {
  const result = runAtFrameRate(fps);
  for (const key of Object.keys(reference)) {
    assert.ok(Math.abs(result[key] - reference[key]) < 1e-7,
      'fixed-step physics must be frame-rate independent at ' + fps + ' FPS for ' + key);
  }
}

console.log('Fixed-step vehicle dynamics tests passed:', {
  fixedHz: Math.round(1 / VEHICLE_DYNAMICS_CONSTANTS.fixedTimestep),
  launchKmh: launchCar.speedKmh,
  electricLaunchKmh: electricCar.speedKmh,
  cornerYaw: Number((rightCorner.yaw * 180 / Math.PI).toFixed(1)),
  brakingKmh: brakingCar.speedKmh,
  reverseKmh: reverseCar.speedKmh,
  wheelLoadsN: staticCar.wheelNormalLoads.map(value => Math.round(value))
});
