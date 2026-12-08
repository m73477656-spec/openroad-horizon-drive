import {
  createChassisGroundProbePoints,
  transformVehiclePoint,
  VEHICLE_WHEEL_MOUNTS,
  VEHICLE_SUSPENSION_CONSTANTS
} from './vehicle-suspension.js';
import { evaluateTireForces, relaxationBlend, TIRE_MODEL_CONSTANTS, tyreFriction } from './vehicle-tire-model.js';
import {
  createPowertrainTuning,
  drivenWheelShares,
  engineTorqueAtRPM,
  ratioForGear,
  shiftAutomaticGear,
  POWERTRAIN_CONSTANTS
} from './vehicle-powertrain.js';

const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;
const WHEEL_INERTIA = 1.55;
const REFERENCE_WHEEL_RADIUS = 0.36;
const CG_HEIGHT = 0.55;
const FIXED_TIMESTEP = 1 / 120;
const MAX_FRAME_DELTA = 0.25;
const MAX_SUBSTEPS_PER_CALL = 32;
const NORMAL_LOAD_FILTER_SECONDS = 0.045;
const SPRING_RATE = 34_000;
const SPRING_DAMPING = 7_000;
const BUMP_STOP_RATE = 190_000;
const UNDERBODY_STIFFNESS = 220_000;
const UNDERBODY_DAMPING = 12_000;
const STATIC_LOAD_SHARE = 0.25;
const FRONT_BRAKE_BIAS = 0.62;
const SERVICE_BRAKE_TORQUE = 8_400;
const HANDBRAKE_TORQUE = 5_200;
const WHEELBASE = 2.86;
const TRACK_WIDTH = 1.72;
const EPSILON = 1e-9;
const TUNING_CACHE = new WeakMap();

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale(a, amount) {
  return [a[0] * amount, a[1] * amount, a[2] * amount];
}

function normalize(a, fallback = [0, 1, 0]) {
  const length = Math.hypot(a[0], a[1], a[2]);
  return length > EPSILON ? scale(a, 1 / length) : fallback.slice();
}

function surfaceHeight(world, x, z, yaw) {
  const value = typeof world?.surfaceHeightAt === 'function'
    ? world.surfaceHeightAt(x, z, yaw)
    : world?.heightAt?.(x, z);
  return Number.isFinite(value) ? value : 0;
}

function surfaceInfo(world, x, z, yaw) {
  const value = world?.surfaceInfoAt?.(x, z, yaw);
  if (value) return value;
  const type = world?.surfaceAt?.(x, z, yaw) || 'asphalt';
  const fallback = {
    asphalt: { grip: 1.04, rolling: 0.012 },
    shoulder: { grip: 0.92, rolling: 0.055 },
    gravel: { grip: 0.68, rolling: 0.14 },
    grass: { grip: 0.74, rolling: 0.11 },
    forest: { grip: 0.70, rolling: 0.13 },
    sand: { grip: 0.56, rolling: 0.20 }
  };
  return { type, ...(fallback[type] || fallback.grass) };
}

function vehicleBasis(car) {
  const forward = normalize(transformVehiclePoint(car, { x: 0, y: 0, z: -1 }).offset, [0, 0, -1]);
  const right = normalize(transformVehiclePoint(car, { x: 1, y: 0, z: 0 }).offset, [1, 0, 0]);
  const up = normalize(transformVehiclePoint(car, { x: 0, y: 1, z: 0 }).offset, [0, 1, 0]);
  const back = normalize(transformVehiclePoint(car, { x: 0, y: 0, z: 1 }).offset, [0, 0, 1]);
  return { forward, right, up, back };
}

function sampleRoadPlane(world, car, basis, wheelPositions) {
  const heights = wheelPositions.map(point => surfaceHeight(world, point.x, point.z, car.yaw));
  const rear = (heights[0] + heights[1]) * 0.5;
  const front = (heights[2] + heights[3]) * 0.5;
  const left = (heights[0] + heights[2]) * 0.5;
  const right = (heights[1] + heights[3]) * 0.5;
  const grade = (front - rear) / WHEELBASE;
  const lateralGrade = (right - left) / TRACK_WIDTH;
  const normal = normalize([
    -basis.forward[0] * grade - basis.right[0] * lateralGrade,
    1,
    -basis.forward[2] * grade - basis.right[2] * lateralGrade
  ]);
  const forwardTangent = normalize(
    add(basis.forward, scale(normal, -dot(basis.forward, normal))),
    basis.forward
  );
  const rightTangent = normalize(
    add(basis.right, scale(normal, -dot(basis.right, normal))),
    basis.right
  );
  return {
    heights,
    grade,
    lateralGrade,
    angle: Math.atan(grade),
    lateralAngle: Math.atan(lateralGrade),
    totalAngle: Math.atan(Math.hypot(grade, lateralGrade)),
    normal,
    normalY: normal[1],
    forwardTangent,
    rightTangent,
    gravityForward: -GRAVITY * forwardTangent[1],
    gravityRight: -GRAVITY * rightTangent[1]
  };
}

function getTuning(car) {
  const spec = car.spec || {};
  const cached = TUNING_CACHE.get(spec);
  const wheelRadius = clamp(finite(car.visual?.wheelRadius, finite(car.suspensionSetup?.wheelRadius, 0.36)), 0.30, 0.42);
  if (cached && cached.wheelRadius === wheelRadius) return cached;
  const tuning = createPowertrainTuning(spec, wheelRadius);
  TUNING_CACHE.set(spec, tuning);
  return tuning;
}

function localForwardSpeed(car) {
  return car.vx * Math.sin(car.yaw) - car.vz * Math.cos(car.yaw);
}

function localSideSpeed(car) {
  return car.vx * Math.cos(car.yaw) + car.vz * Math.sin(car.yaw);
}

function pointVelocity(car, omega, offset) {
  return add([finite(car.vx), finite(car.verticalVelocity), finite(car.vz)], cross(omega, offset));
}

function applyForceAtPoint(car, force, offset, basis, totals) {
  totals.force[0] += force[0];
  totals.force[1] += force[1];
  totals.force[2] += force[2];
  const moment = cross(offset, force);
  totals.pitchTorque += dot(moment, basis.right);
  totals.rollTorque += dot(moment, basis.back);
  // Positive game yaw turns the front of the vehicle toward +X, i.e. about -Y.
  totals.yawTorque -= moment[1];
}

function setFourWheelArrays(car) {
  for (const key of [
    'wheelAngularSpeed', 'wheelSlipRatio', 'wheelSlipAngle',
    'wheelNormalLoads', 'wheelLongitudinalForces',
    'wheelLateralForces', 'wheelSteeringAngles'
  ]) {
    if (!Array.isArray(car[key]) || car[key].length !== 4) car[key] = [0, 0, 0, 0];
  }
  if (!Array.isArray(car.wheelCompression) || car.wheelCompression.length !== 4) car.wheelCompression = [0, 0, 0, 0];
  if (!Array.isArray(car.wheelSurfaceHeights) || car.wheelSurfaceHeights.length !== 4) car.wheelSurfaceHeights = [0, 0, 0, 0];
  if (!Array.isArray(car._suspensionCompression) || car._suspensionCompression.length !== 4) car._suspensionCompression = [0, 0, 0, 0];
  if (!Array.isArray(car._tireNormalLoadFilter) || car._tireNormalLoadFilter.length !== 4) car._tireNormalLoadFilter = [0, 0, 0, 0];
}

function collisionSweep(car, world, startX, startZ, dt) {
  if (typeof world?.resolveVehicleCollision !== 'function') return;
  const dx = car.x - startX;
  const dz = car.z - startZ;
  const distance = Math.hypot(dx, dz);
  const steps = clamp(Math.ceil(distance / 0.55), 1, 12);
  let collision = { x: car.x, z: car.z, vx: car.vx, vz: car.vz, hit: false, impact: 0, type: '' };
  for (let index = 1; index <= steps; index++) {
    const t = index / steps;
    collision = world.resolveVehicleCollision(
      startX + dx * t,
      startZ + dz * t,
      car.vx,
      car.vz,
      1.72
    ) || collision;
    if (collision.hit) break;
  }
  car.x = collision.x;
  car.z = collision.z;
  car.vx = collision.vx;
  car.vz = collision.vz;
  if (collision.hit) {
    car.collisionImpulse = Math.max(finite(car.collisionImpulse), finite(collision.impact));
    car.collisionTimer = 0.24;
  }
}

function fixedStep(car, dt, controls, world, frameEnvironment) {
  const tuning = getTuning(car);
  const mass = Math.max(650, finite(car.spec?.mass, tuning.mass));
  const radius = tuning.wheelRadius;
  const wheelRotationalInertia = wheelInertiaForRadius(radius);
  const basis = vehicleBasis(car);
  const wheelPositions = VEHICLE_WHEEL_MOUNTS.map(mount =>
    transformVehiclePoint(car, { x: mount.x, y: 0, z: mount.z })
  );
  const plane = sampleRoadPlane(world, car, basis, wheelPositions);
  const environment = frameEnvironment || world.environment?.() || { grip: 1 };
  const weatherGrip = finite(environment.grip, 1);
  const forwardSpeed = localForwardSpeed(car);
  const sideSpeed = localSideSpeed(car);
  const speed = Math.hypot(car.vx, car.vz);
  const dynamicPressure = 0.5 * AIR_DENSITY * speed * speed;
  const downforce = dynamicPressure * tuning.downforceArea;
  const dragMagnitude = dynamicPressure * tuning.dragArea;
  const controlsSafe = controls || {};
  const throttle = clamp(finite(controlsSafe.throttle), 0, 1);
  const brake = clamp(finite(controlsSafe.brake), 0, 1);
  const handbrake = controlsSafe.handbrake === true;
  const steerTarget = clamp(finite(controlsSafe.steer), -1, 1);
  const startX = car.x, startZ = car.z;

  const steerRate = steeringResponseRate(car.steer, steerTarget, speed);
  car.steer += (steerTarget - finite(car.steer)) * (1 - Math.exp(-steerRate * dt));
  const steering = ackermannSteering(car.steer, speed);
  car.steeringAngle = steering.center;
  car.wheelSteeringAngles = steering.wheels.slice();

  const reversing = !handbrake && brake > 0.05 && forwardSpeed < 0.8;
  const brakingReverse = forwardSpeed < -0.8 && throttle > 0.05 && !handbrake;
  const engineInput = brakingReverse ? 0 : reversing ? brake : throttle;
  const serviceBrake = reversing ? 0 : brakingReverse ? throttle : brake;
  const boost = controlsSafe.boost === true && !handbrake && engineInput > 0.25 && finite(car.nitro, 100) > 0;
  car.boosting = boost;

  if (car._physicsInitialized !== true) {
    const initialOmega = forwardSpeed / radius;
    car.wheelAngularSpeed = [initialOmega, initialOmega, initialOmega, initialOmega];
    car._physicsInitialized = true;
  }

  const driveShares = drivenWheelShares(car.spec?.drive);
  const drivenOmega = car.wheelAngularSpeed.reduce((sum, value, index) => sum + value * driveShares[index], 0);
  const gearRatioNow = ratioForGear(tuning, car.gear, reversing);
  const shaftRPM = Math.abs(drivenOmega * tuning.finalDrive * gearRatioNow * 60 / (Math.PI * 2));
  const clutchSlip = tuning.electric ? 0 : clamp(1 - speed / 7, 0, 1);
  const targetRPM = tuning.electric
    ? shaftRPM
    : Math.max(tuning.idleRPM, shaftRPM) + engineInput * 2_100 * clutchSlip;
  const rpmBlend = 1 - Math.exp(-9 * dt);
  car.engineRPM = finite(car.engineRPM, tuning.idleRPM) + (clamp(targetRPM, tuning.idleRPM, tuning.redlineRPM * 1.04) - finite(car.engineRPM, tuning.idleRPM)) * rpmBlend;
  shiftAutomaticGear(car, tuning, speed, car.engineRPM, reversing, dt);
  const ratio = ratioForGear(tuning, car.gear, reversing);
  const torqueAtEngine = engineTorqueAtRPM(tuning, car.engineRPM) *
    (boost ? 1 + POWERTRAIN_CONSTANTS.boostTorqueFactor * clamp(finite(car.spec?.boost, 1), 0.85, 1.15) : 1) * engineInput;
  const shiftFactor = car._shiftTimer > 0 ? 0.68 : 1;
  const driveTorque = torqueAtEngine * ratio * tuning.finalDrive * 0.88 * shiftFactor;
  const engineBrakeTorque = !tuning.electric && engineInput < 0.02 && serviceBrake < 0.02 && !handbrake && !reversing
    ? engineTorqueAtRPM(tuning, car.engineRPM) * ratio * tuning.finalDrive * POWERTRAIN_CONSTANTS.engineBrakeFactor
    : 0;

  const inertiaPitch = Math.max(650, mass * (4.65 * 4.65 + 1.45 * 1.45) / 12);
  const inertiaRoll = Math.max(320, mass * (1.95 * 1.95 + 1.45 * 1.45) / 12);
  const inertiaYaw = Math.max(900, mass * (WHEELBASE * WHEELBASE + TRACK_WIDTH * TRACK_WIDTH) / 12);
  const totals = { force: [0, -mass * GRAVITY - downforce, 0], pitchTorque: 0, rollTorque: 0, yawTorque: 0 };
  const normalLoads = new Array(4).fill(0);
  const compression = new Array(4).fill(0);
  const surfaces = new Array(4);
  let totalNormalLoad = 0;
  let groundedWheels = 0;
  let tractionControl = 0;
  let absActive = false;
  let frontLateralForce = 0;
  let rearLateralForce = 0;
  let wheelForceTelemetry = [];

  // VehicleCollisionSystem emits an angular velocity impulse between fixed
  // steps. Consume it once into the rigid body's persistent yaw velocity.
  car.yawRate = finite(car.yawRate) + finite(car.collisionYawRate);
  car.collisionYawRate = 0;
  const omegaWorld = add(
    add(scale(basis.right, finite(car.pitchVelocity)), [0, -finite(car.yawRate), 0]),
    scale(basis.back, finite(car.rollVelocity))
  );

  for (let index = 0; index < VEHICLE_WHEEL_MOUNTS.length; index++) {
    const mount = VEHICLE_WHEEL_MOUNTS[index];
    const wheelPosition = wheelPositions[index];
    const groundHeight = plane.heights[index];
    const localAxle = normalize(transformVehiclePoint(car, { x: 1, y: 0, z: 0 }).offset, basis.right);
    const verticalSupport = Math.sqrt(Math.max(0.04, 1 - localAxle[1] * localAxle[1]));
    const targetWheelCenterY = groundHeight + radius * verticalSupport;
    const mountPoint = transformVehiclePoint(car, { x: mount.x, y: VEHICLE_SUSPENSION_CONSTANTS.bodyMountY, z: mount.z });
    const upFactor = Math.max(0.35, basis.up[1]);
    const rawCompression = (targetWheelCenterY - mountPoint.y) / upFactor
      - (radius + 0.015 - VEHICLE_SUSPENSION_CONSTANTS.bodyMountY);
    const previousCompression = finite(car._suspensionCompression[index]);
    const rate = (rawCompression - previousCompression) / dt;
    const clampedCompression = clamp(rawCompression, -VEHICLE_SUSPENSION_CONSTANTS.maxDroopTravel, VEHICLE_SUSPENSION_CONSTANTS.maxBumpTravel);
    compression[index] = clampedCompression;
    surfaces[index] = surfaceInfo(world, wheelPosition.x, wheelPosition.z, car.yaw);

    const grounded = rawCompression >= -VEHICLE_SUSPENSION_CONSTANTS.maxDroopTravel;
    if (grounded) {
      groundedWheels++;
      const preload = mass * GRAVITY * STATIC_LOAD_SHARE;
      const bumpStop = Math.max(0, rawCompression - VEHICLE_SUSPENSION_CONSTANTS.maxBumpTravel) * BUMP_STOP_RATE;
      const force = clamp(preload + SPRING_RATE * clampedCompression + SPRING_DAMPING * rate + bumpStop, 0, mass * GRAVITY * 5);
      normalLoads[index] = force;
      totalNormalLoad += force;
    } else {
      // An extended wheel is airborne: it has no road contact and no artificial tether force.
      normalLoads[index] = 0;
    }

    const contactOffset = transformVehiclePoint(car, { x: mount.x, y: -CG_HEIGHT, z: mount.z }).offset;
    if (normalLoads[index] > 0.01) applyForceAtPoint(car, scale(plane.normal, normalLoads[index]), contactOffset, basis, totals);

    const pointSpeed = pointVelocity(car, omegaWorld, contactOffset);
    const mu = tyreFriction(surfaces[index].grip, weatherGrip, car.spec?.grip);
    const normalLoad = Math.max(0, normalLoads[index]);
    if (!grounded || normalLoad <= 1) {
      car._tireNormalLoadFilter[index] = 0;
      car.wheelSlipRatio[index] = 0;
      car.wheelSlipAngle[index] = 0;
      car.wheelLongitudinalForces[index] = 0;
      car.wheelLateralForces[index] = 0;
      car.wheelNormalLoads[index] = 0;
      car._suspensionCompression[index] = clampedCompression;
      continue;
    }

    const steerAngle = steering.wheels[index] || 0;
    const cosSteer = Math.cos(steerAngle), sinSteer = Math.sin(steerAngle);
    const wheelForward = normalize(add(scale(plane.forwardTangent, cosSteer), scale(plane.rightTangent, sinSteer)), plane.forwardTangent);
    const wheelRight = normalize(add(scale(plane.rightTangent, cosSteer), scale(plane.forwardTangent, -sinSteer)), plane.rightTangent);
    const longitudinalVelocity = dot(pointSpeed, wheelForward);
    const lateralVelocity = dot(pointSpeed, wheelRight);
    const slipDenominator = Math.max(2, Math.abs(longitudinalVelocity));
    const slipRatioBefore = clamp((car.wheelAngularSpeed[index] * radius - longitudinalVelocity) / slipDenominator, -3, 3);
    const brakeShare = mount.front ? FRONT_BRAKE_BIAS * 0.5 : (1 - FRONT_BRAKE_BIAS) * 0.5;
    let brakeTorque = serviceBrake * SERVICE_BRAKE_TORQUE * brakeShare
      + (handbrake && !mount.front ? HANDBRAKE_TORQUE : 0);
    if (serviceBrake > 0 && slipRatioBefore < -0.22) {
      brakeTorque *= 0.38;
      absActive = true;
    }

    const initialDriveSlip = Math.max(0, slipRatioBefore);
    const tcScale = driveShares[index] > 0 && !handbrake
      ? clamp(1 - Math.max(0, initialDriveSlip - 0.12) * 2.2, 0.16, 1)
      : 1;
    tractionControl = Math.max(tractionControl, 1 - tcScale);
    const perWheelDriveTorque = driveTorque * driveShares[index] * tcScale;
    const perWheelEngineBrake = engineBrakeTorque * driveShares[index];
    const direction = Math.abs(car.wheelAngularSpeed[index]) > 0.05
      ? Math.sign(car.wheelAngularSpeed[index])
      : Math.abs(longitudinalVelocity) > 0.05 ? Math.sign(longitudinalVelocity) : 0;
    const netDriveTorque = perWheelDriveTorque - perWheelEngineBrake * direction;

    const rawSlipAngle = Math.atan2(lateralVelocity, Math.max(1, Math.abs(longitudinalVelocity)));
    const slipBlend = relaxationBlend(longitudinalVelocity, dt, TIRE_MODEL_CONSTANTS.relaxationLength);
    const previousSlipAngle = finite(car.wheelSlipAngle[index]);
    const slipAngle = previousSlipAngle + (rawSlipAngle - previousSlipAngle) * slipBlend;
    const previousTireLoad = Math.max(0, finite(car._tireNormalLoadFilter[index]));
    const loadBlend = 1 - Math.exp(-dt / NORMAL_LOAD_FILTER_SECONDS);
    const tireNormalLoad = previousTireLoad > 1
      ? previousTireLoad + (normalLoad - previousTireLoad) * loadBlend
      : normalLoad;
    car._tireNormalLoadFilter[index] = tireNormalLoad;
    const tire = evaluateTireForces({
      slipRatio: slipRatioBefore,
      slipAngle,
      normalLoad: tireNormalLoad,
      friction: mu,
      longitudinalStiffness: 92_000,
      corneringStiffnessRatio: clamp(10 * tuning.handling, 8, 12)
    });
    let longitudinalForce = tire.longitudinal;
    let lateralForce = tire.lateral;
    const rollingResistance = Math.max(0, finite(surfaces[index]?.rolling, 0.012)) * normalLoad;
    if (Math.abs(longitudinalVelocity) > 0.05) {
      longitudinalForce -= Math.sign(longitudinalVelocity) * rollingResistance;
    }

    const tireForce = add(scale(wheelForward, longitudinalForce), scale(wheelRight, lateralForce));
    applyForceAtPoint(car, tireForce, contactOffset, basis, totals);
    if (mount.front) frontLateralForce += lateralForce;
    else rearLateralForce += lateralForce;

    const oldOmega = finite(car.wheelAngularSpeed[index]);
    const brakeDirection = Math.abs(oldOmega) > 0.05 ? Math.sign(oldOmega) : Math.sign(longitudinalVelocity);
    const brakeStepTorque = brakeTorque * brakeDirection;
    let nextOmega = oldOmega + (netDriveTorque - brakeStepTorque - tire.longitudinal * radius) / wheelRotationalInertia * dt;
    if (brakeTorque > 0 && brakeDirection !== 0 && nextOmega * brakeDirection < 0) nextOmega = 0;
    car.wheelAngularSpeed[index] = clamp(nextOmega, -520, 520);

    car.wheelSlipRatio[index] = slipRatioBefore;
    car.wheelSlipAngle[index] = slipAngle;
    car.wheelNormalLoads[index] = normalLoad;
    car.wheelLongitudinalForces[index] = longitudinalForce;
    car.wheelLateralForces[index] = lateralForce;
    car.wheelSteeringAngles[index] = steerAngle;
    wheelForceTelemetry.push({
      normalLoad: tireNormalLoad,
      suspensionLoad: normalLoad,
      longitudinal: longitudinalForce,
      lateral: lateralForce,
      slipRatio: slipRatioBefore,
      slipAngle
    });
    if (serviceBrake > 0 && slipRatioBefore < -0.2) absActive = true;
    car._suspensionCompression[index] = clampedCompression;
  }

  // The undertray is a unilateral contact surface, not a second suspension.
  // Its penalty forces are applied at the actual probe point in this same step.
  let chassisContacts = 0;
  let maxPenetration = 0;
  let residualPenetration = 0;
  const probes = car._chassisGroundPoints || createChassisGroundProbePoints(car.suspensionSetup);
  for (const probe of probes) {
    const point = transformVehiclePoint(car, probe);
    const ground = surfaceHeight(world, point.x, point.z, car.yaw);
    const penetration = ground + VEHICLE_SUSPENSION_CONSTANTS.contactSkin - point.y;
    if (penetration <= 0) continue;
    chassisContacts++;
    maxPenetration = Math.max(maxPenetration, penetration);
    const offset = point.offset;
    const pointSpeed = pointVelocity(car, omegaWorld, offset);
    const normalSpeed = dot(pointSpeed, plane.normal);
    const forceMagnitude = clamp(
      penetration * UNDERBODY_STIFFNESS + Math.max(0, -normalSpeed) * UNDERBODY_DAMPING,
      0,
      mass * GRAVITY * 5
    );
    applyForceAtPoint(car, scale(plane.normal, forceMagnitude), offset, basis, totals);
  }

  const drag = speed > 0.05 ? scale([car.vx, 0, car.vz], -dragMagnitude / speed) : [0, 0, 0];
  totals.force[0] += drag[0];
  totals.force[2] += drag[2];

  const acceleration = scale(totals.force, 1 / mass);
  const previousVx = car.vx, previousVz = car.vz;
  car.vx += acceleration[0] * dt;
  car.verticalVelocity += acceleration[1] * dt;
  car.vz += acceleration[2] * dt;
  // Mild aerodynamic angular damping remains in free flight; grounded damping
  // is generated by the four real spring/damper forces above.
  car.pitchVelocity += totals.pitchTorque / inertiaPitch * dt;
  car.rollVelocity += totals.rollTorque / inertiaRoll * dt;
  car.yawRate += totals.yawTorque / inertiaYaw * dt;
  const angularAirDamping = Math.exp(-0.12 * dt);
  car.pitchVelocity *= angularAirDamping;
  car.rollVelocity *= angularAirDamping;

  car.x += car.vx * dt;
  car.y += car.verticalVelocity * dt;
  car.z += car.vz * dt;
  car.pitch += car.pitchVelocity * dt;
  car.roll += car.rollVelocity * dt;
  car.yaw += car.yawRate * dt;
  collisionSweep(car, world, startX, startZ, dt);

  car.speedKmh = Math.round(Math.hypot(car.vx, car.vz) * 3.6);
  car.forwardSpeed = localForwardSpeed(car);
  car.sideSpeed = localSideSpeed(car);
  residualPenetration = 0;
  for (const probe of probes) {
    const point = transformVehiclePoint(car, probe);
    residualPenetration = Math.max(residualPenetration,
      surfaceHeight(world, point.x, point.z, car.yaw) + VEHICLE_SUSPENSION_CONSTANTS.contactSkin - point.y);
  }
  const forwardAcceleration = (car.vx - previousVx) * Math.sin(car.yaw) / dt
    - (car.vz - previousVz) * Math.cos(car.yaw) / dt;
  const sideAcceleration = (car.vx - previousVx) * Math.cos(car.yaw) / dt
    + (car.vz - previousVz) * Math.sin(car.yaw) / dt;
  car.longitudinalG = clamp(forwardAcceleration / GRAVITY, -5, 5);
  car.lateralG = clamp(sideAcceleration / GRAVITY, -5, 5);
  car.slopeAngle = plane.angle;
  car.slopeGrade = plane.grade;
  car.slopeLateralGrade = plane.lateralGrade;
  car.slopeTotalAngle = plane.totalAngle;
  car.slopeGravityAcceleration = plane.gravityForward;
  car.frontSlipAngle = (car.wheelSlipAngle[2] + car.wheelSlipAngle[3]) * 0.5;
  car.rearSlipAngle = (car.wheelSlipAngle[0] + car.wheelSlipAngle[1]) * 0.5;
  car.frontLateralForce = frontLateralForce;
  car.rearLateralForce = rearLateralForce;
  car.effectiveGrip = totalNormalLoad > 1 ? car.wheelNormalLoads.reduce((sum, load, index) =>
    sum + load * tyreFriction(surfaces[index]?.grip, weatherGrip, car.spec?.grip), 0) / totalNormalLoad : 0;
  car.availableTraction = totalNormalLoad > 0 ? car.wheelNormalLoads.reduce((sum, load, index) => sum + load * tyreFriction(surfaces[index]?.grip, weatherGrip, car.spec?.grip), 0) / mass : 0;
  car.availableDriveTraction = car.availableTraction;
  car.maximumClimbAngle = Math.PI * 0.5;
  car.slopeDriveFactor = 1;
  car.slopeSpeedLimit = Infinity;
  car.surface = surfaces.reduce((best, item) => item?.grip < best.grip ? item : best, surfaces[0] || { type: 'asphalt', grip: 1 }).type || 'asphalt';
  car.rpm = tuning.redlineRPM > 0
    ? clamp((car.engineRPM - tuning.idleRPM) / (tuning.redlineRPM - tuning.idleRPM), 0, 1)
    : 0;
  car.wheelSpin += car.wheelAngularSpeed.reduce((sum, value) => sum + value, 0) * 0.25 * dt;
  car.nitro = boost
    ? Math.max(0, finite(car.nitro, 100) - POWERTRAIN_CONSTANTS.boostDrainPerSecond * dt)
    : Math.min(100, finite(car.nitro, 100) + 4.8 * dt);
  car.tractionControl = tractionControl;
  car.absActive = absActive;
  car.downforce = downforce;
  car.airDrag = dragMagnitude;
  car._lastWheelForces = wheelForceTelemetry;
  car.wheelCompression = compression;
  car._suspensionCompression = compression;
  car.wheelSurfaceHeights = plane.heights.slice();
  car._suspensionInitialized = true;
  car.suspensionTelemetry = {
    groundedWheels,
    normalY: plane.normalY,
    longitudinalGrade: plane.grade,
    lateralGrade: plane.lateralGrade,
    averageCompression: compression.reduce((sum, value) => sum + value, 0) * 0.25
  };
  car.chassisContactStats = {
    contacts: chassisContacts,
    maxPenetration,
    residualPenetration: Math.max(0, residualPenetration)
  };
  car._lastNormalLoad = totalNormalLoad;
  car._lastAcceleration = acceleration;
}

export function magicFormula(slip, stiffness, shape, curvature) {
  const x = clamp(finite(slip), -5, 5) * Math.max(0, finite(stiffness));
  const curved = x - finite(curvature) * (x - Math.atan(x));
  return Math.sin(Math.max(0, finite(shape)) * Math.atan(curved));
}

export function wheelInertiaForRadius(radius) {
  const wheelRadius = clamp(finite(radius, REFERENCE_WHEEL_RADIUS), 0.30, 0.42);
  return WHEEL_INERTIA * (wheelRadius / REFERENCE_WHEEL_RADIUS) ** 2;
}

export function steeringResponseRate(current, target, speed) {
  const currentSteer = finite(current);
  const targetSteer = clamp(finite(target), -1, 1);
  const fade = clamp(Math.abs(finite(speed)) / 55, 0, 1);
  const returning = Math.abs(targetSteer) < Math.abs(currentSteer) || currentSteer * targetSteer < 0;
  return returning ? 18 : 12 - 5 * fade;
}

export function ackermannSteering(input, speed, wheelbase = WHEELBASE, track = TRACK_WIDTH) {
  const steer = clamp(finite(input), -1, 1);
  const velocity = Math.abs(finite(speed));
  const fade = clamp(velocity / 62, 0, 1);
  const maximum = (37 - 25 * Math.pow(fade, 0.78)) * Math.PI / 180;
  const center = steer * maximum;
  if (Math.abs(center) < 1e-5) return { center: 0, wheels: [0, 0, 0, 0] };
  const radius = Math.max(1, Math.max(1.5, wheelbase) / Math.tan(Math.abs(center)));
  const inner = Math.atan(Math.max(1.5, wheelbase) / Math.max(0.35, radius - Math.max(0.5, track) * 0.5));
  const outer = Math.atan(Math.max(1.5, wheelbase) / (radius + Math.max(0.5, track) * 0.5));
  const left = steer > 0 ? outer : -inner;
  const right = steer > 0 ? inner : -outer;
  return { center, wheels: [0, 0, left, right] };
}

export function sampleVehicleRoadPlane(world, x, z, yaw) {
  const safeYaw = finite(yaw);
  const forward = [Math.sin(safeYaw), 0, -Math.cos(safeYaw)];
  const right = [Math.cos(safeYaw), 0, Math.sin(safeYaw)];
  const sample = (longitudinal, lateral) => surfaceHeight(
    world,
    finite(x) + forward[0] * longitudinal + right[0] * lateral,
    finite(z) + forward[2] * longitudinal + right[2] * lateral,
    safeYaw
  );
  const rearLeft = sample(-WHEELBASE * 0.5, -TRACK_WIDTH * 0.5);
  const rearRight = sample(-WHEELBASE * 0.5, TRACK_WIDTH * 0.5);
  const frontLeft = sample(WHEELBASE * 0.5, -TRACK_WIDTH * 0.5);
  const frontRight = sample(WHEELBASE * 0.5, TRACK_WIDTH * 0.5);
  const rear = (rearLeft + rearRight) * 0.5;
  const front = (frontLeft + frontRight) * 0.5;
  const left = (rearLeft + frontLeft) * 0.5;
  const rightHeight = (rearRight + frontRight) * 0.5;
  const grade = (front - rear) / WHEELBASE;
  const lateralGrade = (rightHeight - left) / TRACK_WIDTH;
  const normalLength = Math.sqrt(1 + grade * grade + lateralGrade * lateralGrade);
  const normalY = 1 / normalLength;
  return {
    grade,
    lateralGrade,
    angle: Math.atan(grade),
    lateralAngle: Math.atan(lateralGrade),
    totalAngle: Math.atan(Math.hypot(grade, lateralGrade)),
    normalY,
    gravityForward: -GRAVITY * grade * normalY,
    gravityRight: -GRAVITY * lateralGrade * normalY,
    contactHeights: [rearLeft, rearRight, frontLeft, frontRight]
  };
}

/**
 * Fixed-step rigid-body integration. The accumulator decouples simulation time
 * from render cadence: all contacts and forces are solved at 120 Hz regardless
 * of whether the browser renders at 30, 60, 90, 120 or 144 frames per second.
 */
export function stepVehicleDynamics(car, frameTime, input, world, frameEnvironment = null) {
  if (!car || !world) return null;
  const delta = clamp(finite(frameTime), 0, MAX_FRAME_DELTA);
  if (delta <= 0) return null;
  setFourWheelArrays(car);
  if (!Array.isArray(car._chassisGroundPoints)) {
    car._chassisGroundPoints = createChassisGroundProbePoints(car.suspensionSetup);
  }
  car._physicsAccumulator = clamp(finite(car._physicsAccumulator) + delta, 0, MAX_FRAME_DELTA + FIXED_TIMESTEP);
  let steps = 0;
  while (car._physicsAccumulator + EPSILON >= FIXED_TIMESTEP && steps < MAX_SUBSTEPS_PER_CALL) {
    fixedStep(car, FIXED_TIMESTEP, input, world, frameEnvironment);
    car._physicsAccumulator -= FIXED_TIMESTEP;
    steps++;
  }
  car._physicsAccumulator = Math.max(0, car._physicsAccumulator);
  car.collisionImpulse = Math.max(0, finite(car.collisionImpulse) - delta * 18);
  car.collisionTimer = Math.max(0, finite(car.collisionTimer) - delta);
  const surface = world.surfaceInfoAt?.(car.x, car.z, car.yaw);
  if (surface?.type) car.surface = surface.type;
  return {
    steps,
    accumulator: car._physicsAccumulator,
    speedKmh: car.speedKmh,
    groundedWheels: car.suspensionTelemetry?.groundedWheels || 0
  };
}

export const VEHICLE_DYNAMICS_CONSTANTS = Object.freeze({
  gravity: GRAVITY,
  fixedTimestep: FIXED_TIMESTEP,
  wheelbase: WHEELBASE,
  trackWidth: TRACK_WIDTH,
  centerOfGravityHeight: CG_HEIGHT,
  wheelInertia: WHEEL_INERTIA,
  airDensity: AIR_DENSITY,
  relaxationLength: TIRE_MODEL_CONSTANTS.relaxationLength,
  normalLoadFilterSeconds: NORMAL_LOAD_FILTER_SECONDS,
  wheelInertiaAtReferenceRadius: WHEEL_INERTIA,
  referenceWheelRadius: REFERENCE_WHEEL_RADIUS,
  corneringStiffnessRatio: TIRE_MODEL_CONSTANTS.corneringStiffnessRatio,
  wheels: VEHICLE_WHEEL_MOUNTS
});
