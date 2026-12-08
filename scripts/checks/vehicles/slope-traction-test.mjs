import assert from 'node:assert/strict';
import {
  ackermannSteering,
  computeWheelNormalLoads,
  magicFormula,
  sampleVehicleRoadPlane,
  VEHICLE_DYNAMICS_CONSTANTS
} from '../../../src/vehicles/vehicle-physics.js';
import { Car } from '../../../src/vehicles/car.js';
import { CARS } from '../../../src/vehicles/cars.js';

function flatWorld(grip = 1.04, weatherGrip = 1) {
  const heightAt = () => 12;
  return {
    heightAt,
    surfaceHeightAt: heightAt,
    surfaceInfoAt: () => ({ type: 'asphalt', grip, rolling: 0.018, speed: 1 }),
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

assert.equal(VEHICLE_DYNAMICS_CONSTANTS.wheels.length, 4,
  'the live dynamics model must resolve four separate wheel contacts');
assert.ok(VEHICLE_DYNAMICS_CONSTANTS.wheels[0].z > 0
  && VEHICLE_DYNAMICS_CONSTANTS.wheels[2].z < 0
  && VEHICLE_DYNAMICS_CONSTANTS.wheels[0].front === false
  && VEHICLE_DYNAMICS_CONSTANTS.wheels[2].front === true,
  'wheel-force indices must match the suspension order: rear pair first, front pair second');
assert.ok(VEHICLE_DYNAMICS_CONSTANTS.wheelbase > 2.5
  && VEHICLE_DYNAMICS_CONSTANTS.trackWidth > 1.5,
  'wheel geometry must use a real wheelbase and track width');

assert.equal(magicFormula(0, 10.5, 1.65, 0.97), 0,
  'a tyre at zero slip must generate zero force');
const positiveSlipForce = magicFormula(0.12, 10.5, 1.65, 0.97);
const negativeSlipForce = magicFormula(-0.12, 10.5, 1.65, 0.97);
assert.ok(positiveSlipForce > 0.7 && positiveSlipForce <= 1,
  'the longitudinal tyre curve must build a strong force near its peak slip');
assert.ok(Math.abs(positiveSlipForce + negativeSlipForce) < 1e-10,
  'the tyre curve must remain symmetric in forward/reverse slip');

const plane = sampleVehicleRoadPlane({
  surfaceHeightAt: (_x, z) => -z * 0.20
}, 0, 0, 0);
assert.ok(Math.abs(plane.grade - 0.20) < 1e-9,
  'four wheel contacts must identify a forward-rising road plane');
assert.ok(plane.gravityForward < 0 && plane.normalY < 1,
  'a climb must reduce normal load and gravity must oppose forward travel');
const crossPlane = sampleVehicleRoadPlane({
  surfaceHeightAt: (x, z) => -z * 0.12 + x * 0.18
}, 0, 0, 0);
assert.ok(Math.abs(crossPlane.lateralGrade - 0.18) < 1e-9,
  'the road plane must measure cross-slope as well as longitudinal grade');

const staticLoads = computeWheelNormalLoads({ mass: 1500 });
const accelerationLoads = computeWheelNormalLoads({ mass: 1500, longitudinalAcceleration: 6 });
const lateralLoads = computeWheelNormalLoads({ mass: 1500, lateralAcceleration: 6 });
assert.ok(Math.abs(staticLoads.reduce((sum, value) => sum + value, 0) - 1500 * 9.81) < 1e-6,
  'static four-wheel loads must sum to the vehicle weight');
assert.ok(accelerationLoads[0] + accelerationLoads[1] > staticLoads[0] + staticLoads[1],
  'acceleration must transfer load toward the rear axle');
assert.ok(lateralLoads[0] + lateralLoads[2] > lateralLoads[1] + lateralLoads[3],
  'rightward cornering acceleration must transfer load to the outside left wheels');
const airborneLoads = computeWheelNormalLoads({ mass: 1500, grounded: [false, false, false, false] });
assert.equal(airborneLoads.reduce((sum, value) => sum + value, 0), 0,
  'airborne wheels must not receive tyre normal load');

const rightSteering = ackermannSteering(0.7, 8);
const leftSteering = ackermannSteering(-0.7, 8);
assert.ok(rightSteering.center > 0.25 && rightSteering.wheels[3] > rightSteering.wheels[2],
  'a right turn must steer the inner right wheel more than the outer left wheel');
assert.ok(leftSteering.center < -0.25 && Math.abs(leftSteering.wheels[2]) > Math.abs(leftSteering.wheels[3]),
  'a left turn must use the mirrored Ackermann geometry');
assert.ok(Math.abs(ackermannSteering(1, 55).center) < Math.abs(ackermannSteering(1, 8).center),
  'the steering rack must progressively reduce wheel angle as road speed increases');

const rwd = CARS.find(spec => spec.drive === 'RWD' && spec.power > 450);
const electric = CARS.find(spec => /электро/i.test(spec.type || ''));
assert.ok(rwd && electric, 'catalog must contain combustion RWD and electric cars');

const launchCar = carOnFlat(rwd);
advance(launchCar, flatWorld(), { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, 180);
assert.ok(launchCar.forwardSpeed > 8,
  'engine torque and wheel inertia must launch the vehicle from rest');
assert.ok(launchCar.wheelAngularSpeed.some(value => value > 10),
  'driven wheels must have independent angular velocities');
assert.ok(launchCar.wheelNormalLoads.every(value => Number.isFinite(value) && value >= 0),
  'each tyre must expose a finite non-negative normal load');
assert.ok(launchCar.gear >= 1 && launchCar.rpm > 0,
  'the automatic transmission and engine telemetry must remain live');

const electricCar = carOnFlat(electric);
advance(electricCar, flatWorld(), { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, 120);
assert.ok(electricCar.forwardSpeed > 7,
  `single-speed electric cars must produce torque from zero engine RPM (speed=${electricCar.forwardSpeed.toFixed(2)} m/s, rpm=${electricCar.engineRPM.toFixed(0)}, gear=${electricCar.gear})`);

// Full steering at launch must not spin the chassis before it has built road speed.
const launchTurnCar = carOnFlat(rwd);
advance(launchTurnCar, flatWorld(), {
  throttle: 1, brake: 0, steer: 1, handbrake: false, boost: false
}, 120);
assert.ok(launchTurnCar.forwardSpeed > 6,
  'a full-steer launch must still accelerate instead of locking the drivetrain');
assert.ok(Math.abs(launchTurnCar.yaw) < 0.45,
  `low-speed steering must not spin the car in place (yaw=${(launchTurnCar.yaw * 180 / Math.PI).toFixed(1)} degrees, speed=${launchTurnCar.forwardSpeed.toFixed(2)}m/s, yawRate=${launchTurnCar.yawRate.toFixed(3)}rad/s, sideSpeed=${launchTurnCar.sideSpeed.toFixed(2)}m/s)`);
assert.ok(Math.abs(launchTurnCar.yawRate) <= 0.36,
  'grounded yaw rate must remain bounded while the car is launching');

// Engine braking on the driven axle should slow a grounded car to a stop.
// The wheel brake torque fades near zero so it cannot make a parked car roll backwards.
const coastingCar = carOnFlat(rwd);
coastingCar.vz = -18;
coastingCar.forwardSpeed = 18;
advance(coastingCar, flatWorld(), {
  throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false
}, 1500);
assert.ok(Math.abs(coastingCar.forwardSpeed) < 0.2,
  `a grounded car must settle after throttle release (speed=${coastingCar.forwardSpeed.toFixed(2)} m/s, yawRate=${coastingCar.yawRate.toFixed(3)}, grounded=${coastingCar.suspensionTelemetry.groundedWheels}, gear=${coastingCar.gear}, loads=${coastingCar.wheelNormalLoads.map(value=>Math.round(value)).join('/')}, forces=${coastingCar.wheelLongitudinalForces.map(value=>Math.round(value)).join('/')}, slips=${coastingCar.wheelSlipRatio.map(value=>value.toFixed(2)).join('/')}, omega=${coastingCar.wheelAngularSpeed.map(value=>value.toFixed(1)).join('/')})`);

const downhillWorld = {
  surfaceHeightAt: (_x, z) => 12 + z * 0.20,
  heightAt: (_x, z) => 12 + z * 0.20,
  surfaceInfoAt: () => ({ type: 'asphalt', grip: 1.04, rolling: 0.018, speed: 1 }),
  surfaceAt: () => 'asphalt',
  environment: () => ({ grip: 1 }),
  resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0, type: '' })
};
const downhillCoast = carOnFlat(rwd);
downhillCoast.vz = -8;
downhillCoast.forwardSpeed = 8;
advance(downhillCoast, downhillWorld, {
  throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false
}, 60);
assert.ok(downhillCoast.forwardSpeed > 8.2,
  'grounded engine braking must not cancel gravity when coasting downhill');

function roadSpeedCorner(direction) {
  const car = carOnFlat(rwd);
  car.vz = -24;
  for (let frame = 0; frame < 100; frame++) {
    car.update(1 / 60, {
      throttle: 0, brake: 0, steer: direction * 0.32, handbrake: false, boost: false
    }, flatWorld());
  }
  return car;
}
const rightCorner = roadSpeedCorner(1);
const leftCorner = roadSpeedCorner(-1);
assert.ok(rightCorner.yaw > 0.05 && leftCorner.yaw < -0.05,
  'front/rear tyre forces must rotate the chassis in the requested direction');
assert.ok(rightCorner.x > 0.7 && leftCorner.x < -0.7,
  'the travelled path must bend with the steering direction');
assert.ok(Math.abs(rightCorner.x + leftCorner.x) < 0.08,
  'left and right cornering must be symmetric');

const brakingCar = carOnFlat(rwd);
brakingCar.vz = -25;
advance(brakingCar, flatWorld(), { throttle: 0, brake: 1, steer: 0, handbrake: false, boost: false }, 90);
assert.ok(Math.abs(brakingCar.forwardSpeed) < 8,
  'four-wheel service brakes and tyre slip must slow the car decisively');

const reverseCar = carOnFlat(rwd);
advance(reverseCar, flatWorld(), { throttle: 0, brake: 1, steer: 0, handbrake: false, boost: false }, 90);
assert.ok(reverseCar.forwardSpeed < -2 && reverseCar.gear === -1,
  'brake input at a standstill must engage reverse rather than a fake negative acceleration');

const handbrakeCar = carOnFlat(rwd);
handbrakeCar.vz = -18;
advance(handbrakeCar, flatWorld(), { throttle: 0, brake: 0, steer: 0, handbrake: true, boost: false }, 90);
assert.ok(Math.abs(handbrakeCar.forwardSpeed) < 12,
  `the handbrake must decelerate through the rear tyres (speed=${handbrakeCar.forwardSpeed.toFixed(2)} m/s)`);
assert.ok(handbrakeCar.wheelSlipRatio.slice(0,2).every(value => value < -0.2),
  'the handbrake must create real braking slip at both rear contact patches');

const weatherCar = carOnFlat(rwd);
weatherCar.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false },
  flatWorld(), { grip: 0.4 });
assert.ok(weatherCar.effectiveGrip > 0.9,
  'rain and snow must change tyre grip without turning asphalt into an uncontrollable ice rink');

const slideCar = carOnFlat(rwd);
slideCar.vx = 8;
advance(slideCar, flatWorld(), { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }, 90);
assert.ok(Math.abs(slideCar.sideSpeed) < 4.5,
  'lateral velocity must recover through tyre forces, not an artificial sideways velocity scrub');

const uphillWorld = {
  surfaceHeightAt: (_x, z) => 12 - z * 0.12,
  heightAt: (_x, z) => 12 - z * 0.12,
  surfaceInfoAt: () => ({ type: 'asphalt', grip: 1.04, rolling: 0.018, speed: 1 }),
  surfaceAt: () => 'asphalt',
  environment: () => ({ grip: 1 }),
  resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0, type: '' })
};
const flatCoast = carOnFlat(rwd);
const uphillCoast = carOnFlat(rwd);
flatCoast.vz = uphillCoast.vz = -22;
advance(flatCoast, flatWorld(), { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }, 60);
advance(uphillCoast, uphillWorld, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }, 60);
assert.ok(uphillCoast.forwardSpeed < flatCoast.forwardSpeed - 0.4,
  'gravity along an uphill road must slow a coasting vehicle');

const airborneCar = new Car(rwd, null, 0, 0);
airborneCar.y = 80;
airborneCar.vz = -25;
airborneCar._suspensionInitialized = true;
airborneCar.wheelCompression = [-0.18, -0.18, -0.18, -0.18];
airborneCar._suspensionCompression = airborneCar.wheelCompression.slice();
airborneCar._physicsInitialized = true;
airborneCar.wheelAngularSpeed = [-25 / 0.36, -25 / 0.36, -25 / 0.36, -25 / 0.36];
advance(airborneCar, flatWorld(), { throttle: 1, brake: 0, steer: 1, handbrake: false, boost: false }, 60);
assert.equal(airborneCar.suspensionTelemetry.groundedWheels, 0,
  'the suspension model must recognise a fully airborne car');
assert.equal(airborneCar.availableTraction, 0,
  'an airborne chassis must have no tyre traction');
assert.ok(Math.abs(airborneCar.yaw) < 0.02 && Math.abs(airborneCar.yawRate) < 0.02,
  'steering must not rotate a vehicle while all four tyres are airborne');
assert.ok(airborneCar.forwardSpeed < 25 && airborneCar.forwardSpeed > 22,
  'airborne horizontal momentum must decay only through aerodynamic drag');

const resetCar = carOnFlat(rwd);
resetCar.wheelAngularSpeed = [80, 80, 80, 80];
resetCar.resetDynamics();
assert.ok(resetCar.wheelAngularSpeed.every(value => value === 0)
  && resetCar.forwardSpeed === 0 && resetCar.wheelSpin === 0,
  'respawning must reset the wheel, engine and chassis dynamic state together');

console.log('Four-wheel vehicle dynamics tests passed:', {
  launchKmh: launchCar.speedKmh,
  electricLaunchKmh: electricCar.speedKmh,
  rightCornerYawDegrees: Number((rightCorner.yaw * 180 / Math.PI).toFixed(1)),
  brakingKmh: brakingCar.speedKmh,
  reverseKmh: reverseCar.speedKmh,
  effectiveWetGrip: Number(weatherCar.effectiveGrip.toFixed(2)),
  wheelLoadsN: launchCar.wheelNormalLoads.map(value => Math.round(value))
});
