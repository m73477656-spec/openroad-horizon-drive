import assert from 'node:assert/strict';
import { sampleVehicleSlope, availableLongitudinalTraction, vehicleAxleLoadDistribution, vehicleMaximumClimbAngle, vehicleUphillEnvelope, vehicleDownhillSpeedLimit, vehicleSteeringAngle, vehicleCorneringStiffness, progressiveTireLateralForce, combinedSlipLateralLimit, combinedSlipLongitudinalLimit, VEHICLE_CONTACT_HALF_LENGTH, VEHICLE_CONTACT_HALF_WIDTH } from '../../../src/vehicles/slope-physics.js';
import { terrainMeshHeightAt, World } from '../../../src/world/world.js';
import { Car } from '../../../src/vehicles/car.js';
import { CARS } from '../../../src/vehicles/cars.js';

const flatWorld = {
  heightAt: () => 12,
  surfaceHeightAt: () => 12,
  surfaceInfoAt: () => ({ type: 'asphalt', grip: 1, rolling: 0.08, speed: 1 }),
  surfaceAt: () => 'asphalt',
  environment: () => ({ grip: 1 }),
  resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0, type: '' })
};
const flat = sampleVehicleSlope(flatWorld, 0, 0, 0);

// Static prop impacts should dissipate nearly all normal and tangential speed,
// not reflect the car at the old 28% restitution setting.
const staticCollisionWorld = Object.create(World.prototype);
staticCollisionWorld.maxCollisionRadius = 1;
staticCollisionWorld.collisionGrid = new Map([
  ["0,0", [{ obstacle: { x: 0, z: 0, radius: 1, type: "tree" } }]]
]);
const propImpact = staticCollisionWorld.resolveVehicleCollision(0, 0, -10, 8, 1);
const grazingImpact = staticCollisionWorld.resolveVehicleCollision(0, 0, -1, 12, 1);
assert.ok(grazingImpact.hit, 'a glancing obstacle contact must be detected');
assert.ok(Math.abs(grazingImpact.vz) < 9.5,
  'a glancing impact must dissipate tangential motion instead of letting the car skate along the obstacle');
assert.ok(propImpact.hit, 'static obstacle contact must be detected');
assert.ok(propImpact.vx > 0 && propImpact.vx < 0.5,
  'static obstacle contact must have very low normal rebound');
assert.ok(Math.abs(propImpact.vz) < 1e-8,
  'static obstacle friction must remove tangential sliding on a strong impact');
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

const crossGrade = 0.30;
const crossSlope = sampleVehicleSlope({
  heightAt: (x, z) => -z * grade + x * crossGrade,
  surfaceHeightAt: (x, z) => -z * grade + x * crossGrade
}, 0, 0, 0);
const planeNormalLength = Math.sqrt(1 + grade * grade + crossGrade * crossGrade);
assert.ok(Math.abs(crossSlope.grade - grade) < 1e-9, 'four contacts must preserve longitudinal grade');
assert.ok(Math.abs(crossSlope.lateralGrade - crossGrade) < 1e-9, 'four contacts must detect cross-slope grade');
assert.ok(Math.abs(crossSlope.normalAcceleration - 9.81 / planeNormalLength) < 1e-9,
  'cross-slope must reduce available normal load');
assert.ok(Math.abs(crossSlope.lateralGravityAcceleration + 9.81 * crossGrade / planeNormalLength) < 1e-9,
  'gravity must act laterally on cross-slope');
const nearVertical = sampleVehicleSlope({
  heightAt: (_x, z) => -z * 5,
  surfaceHeightAt: (_x, z) => -z * 5
}, 0, 0, 0);
assert.ok(nearVertical.grade > 4.9 && nearVertical.angle > 1.35,
  'very steep surfaces must not be hidden by a low grade clamp');

const traction = availableLongitudinalTraction(uphill, 0.8);
assert.ok(traction > 0 && traction < 9.81 * 0.8, 'slope traction must be limited by the reduced normal force');

const flatAxles = vehicleAxleLoadDistribution({ drive: 'RWD' }, flat, 0);
const hillAxles = vehicleAxleLoadDistribution({ drive: 'RWD' }, uphill, 0);
assert.ok(Math.abs(flatAxles.frontShare - 0.52) < 1e-9, 'flat-ground static weight split must match the vehicle centre of gravity');
assert.ok(hillAxles.frontShare < flatAxles.frontShare, 'an uphill surface must transfer static load toward the rear axle');
assert.ok(hillAxles.rearShare > hillAxles.frontShare, 'rear axle load must increase on a steep uphill surface');
assert.equal(vehicleAxleLoadDistribution({ drive: 'FWD' }, uphill, 0).drivenShare, hillAxles.frontShare,
  'FWD traction must be limited by front axle normal load');
assert.equal(vehicleAxleLoadDistribution({ drive: 'RWD' }, uphill, 0).drivenShare, hillAxles.rearShare,
  'RWD traction must be limited by rear axle normal load');
assert.equal(vehicleAxleLoadDistribution({ drive: 'AWD' }, uphill, 0).drivenShare, 1,
  'AWD traction budget must include both loaded axles');
const brakingAxles = vehicleAxleLoadDistribution({ drive: 'FWD' }, flat, -8);
const accelerationAxles = vehicleAxleLoadDistribution({ drive: 'FWD' }, flat, 8);
assert.ok(brakingAxles.frontShare > flatAxles.frontShare, 'braking must transfer load toward the front axle');
assert.ok(accelerationAxles.frontShare < flatAxles.frontShare, 'acceleration must transfer load toward the rear axle');

const rwdLimit=vehicleMaximumClimbAngle({drive:'RWD'});
const awdLimit=vehicleMaximumClimbAngle({drive:'AWD'});
const offroadLimit=vehicleMaximumClimbAngle({drive:'AWD',design:'offroad'});
assert.ok(rwdLimit < awdLimit && awdLimit < offroadLimit,
  'AWD and off-road chassis must have higher but finite sustainable climb limits');
const awdEnvelopeAtLimit=vehicleUphillEnvelope({drive:'AWD'},awdLimit);
const awdEnvelopeAboveLimit=vehicleUphillEnvelope({drive:'AWD'},awdLimit+12*Math.PI/180);
assert.equal(awdEnvelopeAtLimit.driveFactor,0,
  'engine torque must fade to zero at the sustainable drivetrain grade limit');
assert.ok(awdEnvelopeAboveLimit.maxUphillSpeed < 1,
  'a powered vehicle must not carry high speed onto an impossible grade');
assert.ok(vehicleUphillEnvelope({drive:'AWD'},awdLimit+Math.PI/180).maxUphillSpeed < 1,
  'the uphill speed cap must engage immediately beyond the sustainable grade');
assert.ok(vehicleUphillEnvelope({drive:'AWD'},awdLimit+12*Math.PI/180).maxUphillSpeed <= 0.25,
  'a very excessive grade must reduce uphill motion to a crawl');


assert.equal(vehicleUphillEnvelope({drive:'AWD'},0).maxUphillSpeed,Infinity,
  'level-road speed must remain unaffected by the grade envelope');
assert.equal(availableLongitudinalTraction(uphill, -1), 0, 'negative grip must never create traction');
assert.equal(VEHICLE_CONTACT_HALF_LENGTH, 1.43, 'slope contact length must match the suspension layout');
assert.equal(VEHICLE_CONTACT_HALF_WIDTH, 0.86, 'slope contact width must match the suspension layout');

const lowSpeedSteering = vehicleSteeringAngle(1, 8, 1.08, 9.81);
const highwaySteering = vehicleSteeringAngle(1, 30, 1.08, 9.81);
const motorwaySteering = vehicleSteeringAngle(1, 50, 1.08, 9.81);
assert.ok(vehicleSteeringAngle(1, 35, 1.08, 9.81) > 0.015,
  'full steering input must retain useful road-wheel angle at highway speed without a large artificial minimum');
assert.equal(vehicleDownhillSpeedLimit({}, 15 * Math.PI / 180), Infinity,
  'normal road grades must not receive the steep-descent speed governor');
assert.ok(vehicleDownhillSpeedLimit({}, 45 * Math.PI / 180) < 24,
  'only steep downhill faces should receive a meaningful descent speed cap');
assert.ok(lowSpeedSteering > highwaySteering * 3,
  'steering lock must reduce with speed without collapsing to a near-zero angle');
assert.ok(lowSpeedSteering > 0.25,
  'parking-speed steering must provide enough wheel lock for an ordinary tight turn');
assert.ok(highwaySteering > 0.02 && motorwaySteering > 0.007 && motorwaySteering > 0
  && highwaySteering > motorwaySteering,
  'road-wheel angle must reduce continuously with speed instead of remaining pinned to a minimum');
const lowHandlingStiffness = vehicleCorneringStiffness({ mass: 1500, handling: 7.5 }, 1);
const highHandlingStiffness = vehicleCorneringStiffness({ mass: 1500, handling: 9.8 }, 1);
assert.ok(highHandlingStiffness > lowHandlingStiffness,
  'catalogue handling ratings must affect cornering response');
const smallSlipForce = progressiveTireLateralForce(0.01, 123000, 7652, 1);
const largeSlipForce = progressiveTireLateralForce(0.20, 123000, 7652, 1);
assert.ok(Math.abs(smallSlipForce) > 1100 && Math.abs(smallSlipForce) < 1300,
  'small slip angles must retain a responsive, near-linear tyre force');
assert.ok(Math.abs(largeSlipForce) > Math.abs(smallSlipForce) && Math.abs(largeSlipForce) < 7652,
  'tyre breakaway must saturate progressively without a hard force discontinuity');
assert.ok(Math.abs(progressiveTireLateralForce(-0.20, 123000, 7652, 1) + largeSlipForce) < 1e-8,
  'left and right tyre forces must remain symmetric');
assert.ok(Math.abs(combinedSlipLateralLimit(5000, 1, 0) - 5000) < 1e-8,
  'a tyre at zero longitudinal demand must retain its full lateral friction budget');
assert.ok(Math.abs(combinedSlipLateralLimit(5000, 1, 3000) - 4000) < 1e-8,
  'longitudinal drive force must consume the shared tyre friction budget');
assert.equal(combinedSlipLateralLimit(5000, 1, 5000), 0,
  'a tyre at its longitudinal friction limit must have no remaining lateral capacity');
assert.equal(combinedSlipLongitudinalLimit(5000, 1, 0), 5000,
  'a tyre with no lateral demand must retain its full longitudinal capacity');
assert.ok(Math.abs(combinedSlipLongitudinalLimit(5000, 1, 3000) - 4000) < 1e-8,
  'lateral cornering demand must reserve the matching share of longitudinal grip');

// Physics samples must interpolate the same two triangles that addTerrain emits.
const terrainStep = 240 / 36, meshTerrain = (x, z) => x * z;
const meshX = 2.1, meshZ = 4.4;
const gridX = Math.floor(meshX / terrainStep), gridZ = Math.floor(meshZ / terrainStep);
const x0 = gridX * terrainStep, z0 = gridZ * terrainStep;
const u = (meshX - x0) / terrainStep, v = (meshZ - z0) / terrainStep;
const a = meshTerrain(x0, z0), c = meshTerrain(x0, z0 + terrainStep);
const e = meshTerrain(x0 + terrainStep, z0 + terrainStep), d = meshTerrain(x0 + terrainStep, z0);
const expectedMeshHeight = u <= v
  ? (1 - v) * a + (v - u) * c + u * e
  : (1 - u) * a + v * e + (u - v) * d;
assert.ok(Math.abs(terrainMeshHeightAt(meshX, meshZ, meshTerrain) - expectedMeshHeight) < 1e-10,
  'physics terrain sample must use visible terrain triangle interpolation');

const syntheticWorld = Object.create(World.prototype);
syntheticWorld._terrainContactHeightCache = new Map();
syntheticWorld.heightAt = meshTerrain;
syntheticWorld.roadInfoAt = () => ({ distance: 100, halfWidth: 8 });
assert.ok(Math.abs(syntheticWorld.surfaceHeightAt(meshX, meshZ, 0) - expectedMeshHeight) < 1e-10,
  'World.surfaceHeightAt must use the visible terrain triangles off-road');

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
steepCar.pitch = Math.atan(1.8);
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
mildCar.pitch = Math.atan(0.08);
for (let frame = 0; frame < 120; frame++) {
  mildCar.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, mildWorld);
}
assert.ok(mildCar.forwardSpeed > 3, 'a drivable road grade must remain climbable');
assert.ok(mildCar.slopeAngle > 0, 'mild incline must be exposed to vehicle telemetry');

const controlledDownhillAngle = 42 * Math.PI / 180;
const controlledDownhillWorld = makePhysicsWorld(-Math.tan(controlledDownhillAngle));
function simulateDownhill(brakeInput) {
  const car = new Car(vehicleSpec, null, 0, 0);
  car.pitch = -controlledDownhillAngle;
  car.vz = -20;
  car.forwardSpeed = 20;
  for (let frame = 0; frame < 120; frame++) {
    // Isolate the brake/tyre-force law from suspension integration here. The
    // separate suspension regression checks that steep-plane wheel contacts
    // are maintained, while this test supplies an explicit four-tyre contact
    // state to compare brake force against coasting under identical conditions.
    car.suspensionTelemetry.groundedWheels = 4;
    car.update(1 / 60,
      { throttle: 0, brake: brakeInput, steer: 0, handbrake: false, boost: false },
      controlledDownhillWorld);
  }
  return car;
}
const downhillCoastCar = simulateDownhill(0);
const downhillBrakedCar = simulateDownhill(1);
assert.ok(downhillCoastCar.forwardSpeed > downhillBrakedCar.forwardSpeed + 1,
  `driver braking must reduce speed on a steep descent (coast=${downhillCoastCar.forwardSpeed.toFixed(2)} m/s, brake=${downhillBrakedCar.forwardSpeed.toFixed(2)} m/s)`);

// A single driven axle cannot use the full four-tyre normal-force budget.
// AWD retains a measurable climbing advantage without climbing excessive faces.
function simulateGrade(spec, angleDegrees, frames = 240, options = {}) {
  const gradeValue = Math.tan(angleDegrees * Math.PI / 180);
  const car = new Car(spec, null, 0, 0);
  car.yaw = 0;
  car.pitch = Math.atan(gradeValue);
  car.vz = -(options.startSpeed || 0);
  car.forwardSpeed = options.startSpeed || 0;
  const world = makePhysicsWorld(gradeValue);
  let speedAfterOneSecond = 0, maxUpwardVelocity = 0;
  for (let frame = 0; frame < frames; frame++) {
    car.update(1 / 60, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: options.boost === true }, world);
    if (frame === 59) speedAfterOneSecond = car.forwardSpeed;
    maxUpwardVelocity = Math.max(maxUpwardVelocity, car.verticalVelocity);
  }
  car.speedAfterOneSecond = speedAfterOneSecond;
  car.maxUpwardVelocity = maxUpwardVelocity;
  return car;
}
const rwdSpec = CARS.find(car => car.drive === 'RWD' && Number.isFinite(car.power) && Number.isFinite(car.mass));
const awdSpec = CARS.find(car => car.drive === 'AWD' && Number.isFinite(car.power) && Number.isFinite(car.mass));
assert.ok(rwdSpec && awdSpec, 'catalog must include RWD and AWD vehicles');

// Digital full throttle must not spend all rear-axle grip longitudinally when
// the driver asks for a normal road-speed corner. This was the cause of the
// permanent power-oversteer regression in the previous release.
const rwdCornerWorld=makePhysicsWorld(0);
const rwdCornerCar=new Car(rwdSpec,null,0,0);
rwdCornerCar.y=-0.015;
rwdCornerCar.vz=-20;
rwdCornerCar.forwardSpeed=20;
for(let frame=0;frame<240;frame++){
  rwdCornerCar.suspensionTelemetry.groundedWheels=4;
  rwdCornerCar.update(1/60,{throttle:1,brake:0,steer:0.22,handbrake:false,boost:false},rwdCornerWorld);
}
const rwdCornerSlip=Math.atan2(rwdCornerCar.sideSpeed,Math.max(1,Math.abs(rwdCornerCar.forwardSpeed)));
assert.ok(Math.abs(rwdCornerSlip)<0.13,
  `a rear-drive car must hold a normal full-throttle arc without sustained drift (slip=${(rwdCornerSlip*180/Math.PI).toFixed(1)} deg, v=${rwdCornerCar.forwardSpeed.toFixed(1)} m/s, yawRate=${rwdCornerCar.yawRate.toFixed(2)} rad/s)`);
assert.ok(Math.abs(rwdCornerCar.rearLateralForce)>250,
  'the rear axle must retain real lateral force while accelerating through a corner');
assert.equal('driftPoints' in rwdCornerCar, false,
  'cars must no longer expose a drift scoring mechanic');

// A standing launch with steering held must not spin the chassis in place.
const launchCar=new Car(rwdSpec,null,0,0);
launchCar.y=-0.015;
for(let frame=0;frame<120;frame++){
  launchCar.suspensionTelemetry.groundedWheels=4;
  launchCar.update(1/60,{throttle:1,brake:0,steer:1,handbrake:false,boost:false},flatWorld);
}
assert.ok(Math.abs(launchCar.yaw)<0.45,
  `a car must accelerate from rest without spinning around (yaw=${(launchCar.yaw*180/Math.PI).toFixed(1)} deg, yawRate=${launchCar.yawRate.toFixed(2)} rad/s)`);
assert.ok(Math.abs(launchCar.yawRate)<0.35,
  'low-speed launch yaw rate must remain bounded instead of snapping into a spin');

// Releasing the throttle on level ground must let rolling/engine resistance
// bring the vehicle to a complete stop instead of preserving speed indefinitely.
const coastingCar=new Car(rwdSpec,null,0,0);
coastingCar.y=-0.015;
coastingCar.vz=-18;
coastingCar.forwardSpeed=18;
for(let frame=0;frame<1500;frame++){
  coastingCar.suspensionTelemetry.groundedWheels=4;
  coastingCar.update(1/60,{throttle:0,brake:0,steer:0,handbrake:false,boost:false},flatWorld);
}
assert.ok(Math.abs(coastingCar.forwardSpeed)<0.2,
  `a car must come to rest after the driver releases the throttle (speed=${coastingCar.forwardSpeed.toFixed(2)} m/s)`);
const rwdModerate = simulateGrade(rwdSpec, 20);
const rwdComfortableGrade = simulateGrade(rwdSpec, 16, 240);
const rwdExcessive = simulateGrade(rwdSpec, 50);
const awdSteep = simulateGrade(awdSpec, 25);
const awdExcessive = simulateGrade(awdSpec, 58);
const awdNearWall = simulateGrade(awdSpec, 64);
const rwdHardLimit = simulateGrade(rwdSpec, vehicleMaximumClimbAngle(rwdSpec) * 180 / Math.PI + 1);
const awdHardLimit = simulateGrade(awdSpec, vehicleMaximumClimbAngle(awdSpec) * 180 / Math.PI + 1);
const boostedHighApproach = simulateGrade(awdSpec, 58, 300, { boost: true, startSpeed: 0 });
assert.ok(rwdModerate.forwardSpeed > 1, 'RWD must remain capable on a moderate 20-degree climb');
assert.ok(rwdComfortableGrade.forwardSpeed > 5,
  'a normal road car must build useful speed on a moderate 16-degree asphalt grade');
assert.ok(rwdExcessive.forwardSpeed < 0.5, 'RWD must lose sustainable drive beyond its driven-axle friction limit');
assert.ok(awdSteep.forwardSpeed > 1, 'AWD must remain capable on a moderate 25-degree climb');
assert.ok(awdExcessive.forwardSpeed < 0.5, 'AWD must lose sustainable uphill drive when gravity exceeds tyre traction at 58 degrees');
assert.ok(awdNearWall.forwardSpeed < 0.5, 'AWD must not sustain an almost vertical 64-degree climb');
assert.ok(rwdHardLimit.forwardSpeed < 0.5,
  'RWD must not climb even one degree beyond its published hard angle limit');
assert.ok(awdHardLimit.forwardSpeed < 0.5,
  'AWD must not climb even one degree beyond its published hard angle limit');
assert.ok(boostedHighApproach.speedAfterOneSecond < 0.5,
  `boost must not create uphill acceleration beyond the available tyre friction (v=${boostedHighApproach.speedAfterOneSecond.toFixed(2)} m/s)`);
assert.ok(boostedHighApproach.forwardSpeed < 0.5,
  'boost must not override a physically insufficient tyre force budget');
const momentumAngle = vehicleMaximumClimbAngle(rwdSpec) + Math.PI / 180;
const momentumWorld = makePhysicsWorld(Math.tan(momentumAngle));
const momentumCar = new Car(rwdSpec, null, 0, 0);
momentumCar.y = -0.015;
momentumCar.vz = -18;
momentumCar.forwardSpeed = 18;
for (let frame = 0; frame < 24; frame++) {
  momentumCar.suspensionTelemetry.groundedWheels = 4;
  momentumCar.update(1 / 60,
    { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }, momentumWorld);
}
assert.ok(momentumCar.forwardSpeed <= 0.01,
  'momentum must not carry a car uphill past its hard climb-angle limit');
assert.equal(momentumCar.slopeDriveFactor, 0,
  'the uphill engine drive factor must be zero above the hard angle');

assert.ok(boostedHighApproach.maxUpwardVelocity < 2.25,
  `a traction-limited steep climb may have a small suspension impulse but must not launch vertically (vy=${boostedHighApproach.maxUpwardVelocity.toFixed(2)} m/s)`);

// A vehicle must not bypass the climb ceiling by travelling across a steep
// cross-slope: the controller follows the terrain gravity vector, not yaw alone.
const crossSteepWorld = {
  heightAt: (x) => x * 0.8,
  surfaceHeightAt: (x) => x * 0.8,
  surfaceInfoAt: () => ({ type: 'asphalt', grip: 1, rolling: 0.08, speed: 1 }),
  surfaceAt: () => 'asphalt',
  environment: () => ({ grip: 1 }),
  resolveVehicleCollision: (x, z, vx, vz) => ({ x, z, vx, vz, hit: false, impact: 0, type: '' })
};
const crossSlopeCar = new Car(awdSpec, null, 0, 0);
crossSlopeCar.vx = 12; // rightward motion is uphill on this terrain plane
let maximumCrossSlopeUphillTravel = 0;
for (let frame = 0; frame < 36; frame++) {
  crossSlopeCar.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }, crossSteepWorld);
  maximumCrossSlopeUphillTravel = Math.max(maximumCrossSlopeUphillTravel, crossSlopeCar.x);
}
assert.ok(crossSlopeCar.slopeTotalAngle > awdLimit,
  'cross-slope test surface must exceed the old catalogue grade guideline');
assert.ok(maximumCrossSlopeUphillTravel < 6,
  `tyre forces must naturally slow diagonal uphill motion (travel=${maximumCrossSlopeUphillTravel.toFixed(2)} m)`);


// Steering must build angular velocity through tyre forces, not instantaneously
// assign heading from the steering angle.
const immediateTurnCar = new Car(vehicleSpec, null, 0, 0);
immediateTurnCar.y = 11.985;
immediateTurnCar.update(1 / 60, { throttle: 1, brake: 0, steer: 1, handbrake: false, boost: false }, flatWorld);
assert.ok(Math.abs(immediateTurnCar.yaw) < 0.01,
  'one steering input frame must not instantaneously rotate the vehicle heading');
assert.ok(Math.abs(immediateTurnCar.yawRate) < 0.15,
  'initial yaw rate must build from cornering force instead of a kinematic steering assignment');

const corneringCar = new Car(vehicleSpec, null, 0, 0);
corneringCar.y = 11.985;
for (let frame = 0; frame < 60; frame++) {
  corneringCar.update(1 / 60, { throttle: 1, brake: 0, steer: 0.8, handbrake: false, boost: false }, flatWorld);
}
const sustainedYawRate = corneringCar.yawRate;
for (let frame = 0; frame < 18; frame++) {
  corneringCar.update(1 / 60, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }, flatWorld);
}
assert.ok(sustainedYawRate > 0.1, 'sustained steering must build measurable angular momentum');
assert.ok(Math.abs(corneringCar.yawRate) > 0.015,
  'yaw angular momentum must persist briefly after steering input is released');

// At road speed, a moderate steering input must create a clear, symmetric turn.
// The displayed front wheels must use the exact same angle as the tyre model.
function simulateRoadSpeedTurn(direction, initialSpeed = 35) {
  const car = new Car(vehicleSpec, null, 0, 0);
  car.y = 11.985;
  car.vz = -initialSpeed;
  car.forwardSpeed = initialSpeed;
  for (let frame = 0; frame < 90; frame++) {
    car.update(1 / 60, {
      throttle: 0, brake: 0, steer: direction * 0.45, handbrake: false, boost: false
    }, flatWorld);
  }
  return car;
}
const rightRoadTurn = simulateRoadSpeedTurn(1);
const leftRoadTurn = simulateRoadSpeedTurn(-1);

// A normal low-speed turn must not be throttled by an arbitrary yaw-rate cap.
const lowSpeedTurnCar = new Car(vehicleSpec, null, 0, 0);
lowSpeedTurnCar.y = 11.985;
lowSpeedTurnCar.vz = -8;
lowSpeedTurnCar.forwardSpeed = 8;
for (let frame = 0; frame < 60; frame++) {
  lowSpeedTurnCar.suspensionTelemetry.groundedWheels = 4;
  lowSpeedTurnCar.update(1 / 60,
    { throttle: 0, brake: 0, steer: 0.7, handbrake: false, boost: false }, flatWorld);
}
assert.ok(lowSpeedTurnCar.steeringAngle > 0.25,
  'front wheels must turn far enough at urban speeds');
assert.ok(lowSpeedTurnCar.yawRate > 0.18 && lowSpeedTurnCar.yawRate < 0.36,
  'a low-speed corner must rotate the chassis clearly without spinning it');
assert.ok(rightRoadTurn.steeringAngle > 0.003 && leftRoadTurn.steeringAngle < -0.003,
  'front wheel angle must be proportional to steering input and follow both directions');
assert.ok(rightRoadTurn.yawRate > 0.04 && rightRoadTurn.yawRate < 0.35
  && leftRoadTurn.yawRate < -0.04 && leftRoadTurn.yawRate > -0.35,
  'moderate steering must create a stable, symmetric yaw response without kinematic yaw snapping');
assert.ok(rightRoadTurn.x > 1.5 && leftRoadTurn.x < -1.5,
  'the car trajectory must bend decisively in the requested direction, not continue straight');
assert.ok(Math.abs(rightRoadTurn.x + leftRoadTurn.x) < 0.05
  && Math.abs(rightRoadTurn.z - leftRoadTurn.z) < 0.05,
  'left and right steering must be symmetric rather than pulling the car to one side');

const handbrakeCar = new Car(rwdSpec, null, 0, 0);
handbrakeCar.y = -0.015;
handbrakeCar.vz = -12;
handbrakeCar.forwardSpeed = 12;
for (let frame = 0; frame < 90; frame++) {
  handbrakeCar.suspensionTelemetry.groundedWheels = 4;
  handbrakeCar.update(1 / 60,
    { throttle: 1, brake: 0, steer: 0, handbrake: true, boost: false }, flatWorld);
}
assert.ok(Math.abs(handbrakeCar.forwardSpeed) < 1,
  'Space must act as a stable brake rather than a rear-grip drift trigger');

const lateralSlideCar = new Car(vehicleSpec, null, 0, 0);
lateralSlideCar.y = 11.985;
lateralSlideCar.vx = 8;
for (let frame = 0; frame < 90; frame++) {
  lateralSlideCar.update(1 / 60,
    { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }, flatWorld);
}
assert.ok(Math.abs(lateralSlideCar.sideSpeed) < 2.5,
  `sideways velocity must recover quickly on asphalt instead of feeling icy (side=${lateralSlideCar.sideSpeed.toFixed(2)} m/s)`);

// An airborne vehicle must not gain engine, braking, or cornering force from the
// terrain plane underneath it. Its horizontal momentum is reduced only by air drag.
const airborneCar = new Car(vehicleSpec, null, 0, 0);
airborneCar.y = 80;
airborneCar.vz = -25;
airborneCar.forwardSpeed = 25;
const airborneWorld = makePhysicsWorld(1);
for (let frame = 0; frame < 120; frame++) {
  airborneCar.update(1 / 60, { throttle: 1, brake: 0, steer: 1, handbrake: false, boost: false }, airborneWorld);
}
assert.equal(airborneCar.suspensionTelemetry.groundedWheels, 0, 'airborne test vehicle must remain out of ground contact');
assert.equal(airborneCar.availableDriveTraction, 0, 'an airborne vehicle must not have tyre drive traction');
assert.ok(airborneCar.forwardSpeed < 25 && airborneCar.forwardSpeed > 20,
  'airborne horizontal momentum must decay slightly through aerodynamic drag, not slope gravity');
assert.ok(Math.abs(airborneCar.yaw) < 0.02 && Math.abs(airborneCar.yawRate) < 0.02,
  'an airborne car must not steer as though its tyres were still touching the surface');

const severeWeatherCar = new Car(vehicleSpec, null, 0, 0);
severeWeatherCar.y = 11.985;
severeWeatherCar.update(1 / 60,
  { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false },
  flatWorld, { grip: 0.4 });
assert.ok(severeWeatherCar.effectiveGrip > 1.1,
  'severe weather must not reduce asphalt grip to an icy, uncontrollable level');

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
  mildInclineSpeed: Number(mildCar.forwardSpeed.toFixed(3)),
  rwdModerateClimb: Number(rwdModerate.forwardSpeed.toFixed(3)),
  rwdSteepClimb: Number(rwdExcessive.forwardSpeed.toFixed(3)),
  awdSteepClimb: Number(awdSteep.forwardSpeed.toFixed(3)),
  awdExcessiveClimb: Number(awdExcessive.forwardSpeed.toFixed(3)),
  boosted38DegreeApproach: Number(boostedHighApproach.forwardSpeed.toFixed(3)),
  boosted38DegreeSpeedAfter1s: Number(boostedHighApproach.speedAfterOneSecond.toFixed(3)),
  maxUpwardVelocityOnSteepGrade: Number(boostedHighApproach.maxUpwardVelocity.toFixed(3))
});
