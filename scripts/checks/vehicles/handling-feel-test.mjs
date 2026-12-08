import assert from 'node:assert/strict';
import {
  ackermannSteering,
  steeringResponseRate,
  wheelInertiaForRadius,
  VEHICLE_DYNAMICS_CONSTANTS
} from '../../../src/vehicles/vehicle-physics.js';
import {
  evaluateTireForces,
  pacejkaLateralResponse,
  relaxationBlend,
  tyreFriction,
  TIRE_MODEL_CONSTANTS
} from '../../../src/vehicles/vehicle-tire-model.js';
import { createPowertrainTuning, POWERTRAIN_CONSTANTS } from '../../../src/vehicles/vehicle-powertrain.js';
import { Car } from '../../../src/vehicles/car.js';
import { CARS } from '../../../src/vehicles/cars.js';

const world = {
  heightAt: () => 12,
  surfaceHeightAt: () => 12,
  surfaceInfoAt: () => ({ type: 'asphalt', grip: 1.04, rolling: 0.012, speed: 1 }),
  surfaceAt: () => 'asphalt',
  environment: () => ({ grip: 1 }),
  resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0, type: '' })
};
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };

assert.equal(TIRE_MODEL_CONSTANTS.relaxationLength, 0.4);
assert.equal(VEHICLE_DYNAMICS_CONSTANTS.relaxationLength, 0.4);
assert.equal(relaxationBlend(0, 1 / 120), 0);
assert.ok(Math.abs(relaxationBlend(4, 0.01) - 0.1) < 1e-12);
assert.equal(relaxationBlend(100, 1), 1);

const load = 3_800;
const mu = 1.1;
const smallSlipSlope = Math.abs(pacejkaLateralResponse(0.001, load, mu)) / (0.001 * load);
assert.ok(smallSlipSlope >= 8 && smallSlipSlope <= 12,
  'Pacejka initial cornering stiffness must remain in the 8–12 × Fz/rad range');
const lowSlipForce = Math.abs(pacejkaLateralResponse(0.04, load, mu));
const peakSlipForce = Math.abs(pacejkaLateralResponse(0.30, load, mu));
const postPeakForce = Math.abs(pacejkaLateralResponse(0.70, load, mu));
assert.ok(lowSlipForce < peakSlipForce && postPeakForce < peakSlipForce,
  'lateral force must build progressively and fall smoothly after the peak');

const lateralOnly = evaluateTireForces({ slipRatio: 0, slipAngle: 0.08, normalLoad: load, friction: mu });
const combined = evaluateTireForces({ slipRatio: 0.18, slipAngle: 0.08, normalLoad: load, friction: mu });
assert.ok(Math.hypot(combined.longitudinal, combined.lateral) <= combined.limit + 1e-6,
  'combined drive and cornering forces must stay inside the friction ellipse');
assert.ok(Math.abs(combined.lateral) < Math.abs(lateralOnly.lateral),
  'longitudinal slip must consume part of the lateral grip budget');

for (const vehicleGrip of [7.4, 8.5, 9.8]) {
  const asphaltMu = tyreFriction(1.04, 1, vehicleGrip);
  assert.ok(asphaltMu >= 1 && asphaltMu <= 1.2,
    'clear-weather asphalt friction must remain between 1.0 and 1.2');
}
assert.ok(tyreFriction(1.04, 0.4, 8.5) < tyreFriction(1.04, 1, 8.5),
  'weather must reduce friction outside clear conditions');

const lowSpeedSteering = ackermannSteering(1, 5);
const highSpeedSteering = ackermannSteering(1, 55);
assert.ok(lowSpeedSteering.center > highSpeedSteering.center);
assert.ok(steeringResponseRate(0, 1, 55) < steeringResponseRate(0, 1, 5),
  'steering input must be gentler at high speed');
assert.ok(steeringResponseRate(0.8, 0, 55) > steeringResponseRate(0, 1, 55),
  'steering return must be faster than steering application');
const radiusRatio = 0.38 / 0.36;
const wheelInertiaRatio = wheelInertiaForRadius(0.38) / wheelInertiaForRadius(0.36);
assert.ok(Math.abs(wheelInertiaRatio - radiusRatio ** 2) < 1e-12,
  'wheel rotational inertia must scale with the square of tyre radius');

const carSpec = CARS.find(spec => spec.drive === 'RWD' && spec.power > 450);
assert.ok(carSpec);
const tuning = createPowertrainTuning(carSpec, 0.36);
const expectedPeakTorque = tuning.powerW / (tuning.peakRPM * Math.PI * 2 / 60)
  * 1.12 * POWERTRAIN_CONSTANTS.engineTorqueMultiplier;
assert.ok(Math.abs(tuning.peakTorque - expectedPeakTorque) < 1e-8);
assert.equal(POWERTRAIN_CONSTANTS.engineTorqueMultiplier, 1.18);
assert.equal(POWERTRAIN_CONSTANTS.engineBrakeFactor, 0.012);
assert.equal(POWERTRAIN_CONSTANTS.boostTorqueFactor, 0.42);
assert.ok(POWERTRAIN_CONSTANTS.boostDurationSeconds >= 3
  && POWERTRAIN_CONSTANTS.boostDurationSeconds <= 4);
assert.ok(POWERTRAIN_CONSTANTS.upshiftDuration < 0.13
  && POWERTRAIN_CONSTANTS.downshiftDuration < 0.11);

const handbrakeTurn = new Car(carSpec, null, 0, 0);
handbrakeTurn.y = 11.985;
handbrakeTurn.vz = -18;
for (let frame = 0; frame < 90; frame++) {
  handbrakeTurn.update(1 / 60, {
    ...idle,
    throttle: 0.65,
    steer: 0.75,
    handbrake: true
  }, world);
}
assert.ok(Math.abs(handbrakeTurn.yaw) > 0.04,
  'handbrake plus throttle and steering must allow a controlled rotation');
assert.equal(handbrakeTurn.tractionControl, 0,
  'traction control must not suppress a deliberate handbrake turn');

console.log('Vehicle handling feel tests passed:', {
  relaxationLength: TIRE_MODEL_CONSTANTS.relaxationLength,
  corneringStiffnessPerFz: Number(smallSlipSlope.toFixed(2)),
  asphaltMu: [7.4, 8.5, 9.8].map(grip => Number(tyreFriction(1.04, 1, grip).toFixed(3))),
  nitroSeconds: Number(POWERTRAIN_CONSTANTS.boostDurationSeconds.toFixed(2)),
  handbrakeYawDegrees: Number((handbrakeTurn.yaw * 180 / Math.PI).toFixed(1))
});
