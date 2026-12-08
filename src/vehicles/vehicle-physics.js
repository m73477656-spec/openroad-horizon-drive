const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;
const WHEELBASE = 2.86;
const TRACK_WIDTH = 1.72;
const CG_HEIGHT = 0.55;
const FRONT_STATIC_SHARE = 0.52;
const WHEEL_INERTIA = 1.55;
const WHEEL_LAYOUT = Object.freeze([
  { x: -TRACK_WIDTH * 0.5, z: WHEELBASE * 0.5, front: false, left: true },
  { x:  TRACK_WIDTH * 0.5, z: WHEELBASE * 0.5, front: false, left: false },
  { x: -TRACK_WIDTH * 0.5, z: -WHEELBASE * 0.5, front: true, left: true },
  { x:  TRACK_WIDTH * 0.5, z: -WHEELBASE * 0.5, front: true, left: false }
]);
const GEAR_RATIOS = Object.freeze([3.18, 2.19, 1.61, 1.26, 0.98, 0.76]);
const SPEC_TUNING = new WeakMap();

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}
function signOr(value, fallback = 1) {
  return Math.abs(value) > 1e-5 ? Math.sign(value) : fallback;
}
function moveToward(current, target, amount) {
  if (current < target) return Math.min(target, current + amount);
  return Math.max(target, current - amount);
}
function surfaceHeight(world, x, z, yaw) {
  const height = typeof world?.surfaceHeightAt === 'function'
    ? world.surfaceHeightAt(x, z, yaw)
    : world?.heightAt?.(x, z);
  return Number.isFinite(height) ? height : 0;
}

/**
 * Pacejka-shaped, normalized tyre-force curve. It is not a fitted road-tyre
 * Magic Formula data set; it gives a smooth, odd-symmetric force curve with a
 * configurable peak and a progressive post-peak fall-off.
 */
export function magicFormula(slip, stiffness, shape, curvature) {
  const x = clamp(finite(slip), -5, 5) * Math.max(0, finite(stiffness));
  const curved = x - finite(curvature) * (x - Math.atan(x));
  return Math.sin(Math.max(0, finite(shape)) * Math.atan(curved));
}

/** Fit the local road plane from four wheel contact samples. */
export function sampleVehicleRoadPlane(world, x, z, yaw) {
  const safeYaw = finite(yaw);
  const forwardX = Math.sin(safeYaw);
  const forwardZ = -Math.cos(safeYaw);
  const rightX = Math.cos(safeYaw);
  const rightZ = Math.sin(safeYaw);
  const sample = (longitudinal, lateral) => surfaceHeight(
    world,
    finite(x) + forwardX * longitudinal + rightX * lateral,
    finite(z) + forwardZ * longitudinal + rightZ * lateral,
    safeYaw
  );
  const rearLeft = sample(-WHEELBASE * 0.5, -TRACK_WIDTH * 0.5);
  const rearRight = sample(-WHEELBASE * 0.5, TRACK_WIDTH * 0.5);
  const frontLeft = sample(WHEELBASE * 0.5, -TRACK_WIDTH * 0.5);
  const frontRight = sample(WHEELBASE * 0.5, TRACK_WIDTH * 0.5);
  const rear = (rearLeft + rearRight) * 0.5;
  const front = (frontLeft + frontRight) * 0.5;
  const left = (rearLeft + frontLeft) * 0.5;
  const right = (rearRight + frontRight) * 0.5;
  const grade = (front - rear) / WHEELBASE;
  const lateralGrade = (right - left) / TRACK_WIDTH;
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

/** Return per-corner normal loads after longitudinal and lateral load transfer. */
export function computeWheelNormalLoads({
  mass = 1500,
  normalY = 1,
  longitudinalAcceleration = 0,
  lateralAcceleration = 0,
  downforce = 0,
  grounded = [true, true, true, true]
} = {}) {
  const vehicleMass = Math.max(1, finite(mass, 1500));
  const total = Math.max(0, vehicleMass * GRAVITY * clamp(finite(normalY, 1), 0.05, 1) + Math.max(0, finite(downforce)));
  const longitudinalTransfer = vehicleMass * clamp(finite(longitudinalAcceleration), -18, 18)
    * CG_HEIGHT / WHEELBASE;
  const lateralTransfer = vehicleMass * clamp(finite(lateralAcceleration), -18, 18)
    * CG_HEIGHT / TRACK_WIDTH;
  const frontTotal = clamp(total * FRONT_STATIC_SHARE - longitudinalTransfer, 0, total);
  const rearTotal = total - frontTotal;
  const result = WHEEL_LAYOUT.map((wheel, index) => {
    if (!grounded[index]) return 0;
    const axleLoad = wheel.front ? frontTotal : rearTotal;
    const lateralShare = wheel.left ? lateralTransfer : -lateralTransfer;
    return Math.max(0, axleLoad * 0.5 + lateralShare * 0.5);
  });
  const sum = result.reduce((value, load) => value + load, 0);
  if (sum > total && sum > 0) {
    const scale = total / sum;
    for (let i = 0; i < result.length; i++) result[i] *= scale;
  }
  return result;
}

/** Speed-sensitive rack angle plus exact inner/outer Ackermann front wheel angles. */
export function ackermannSteering(input, speed, wheelbase = WHEELBASE, track = TRACK_WIDTH) {
  const steer = clamp(finite(input), -1, 1);
  const velocity = Math.abs(finite(speed));
  const fade = clamp(velocity / 62, 0, 1);
  const maximum = (34 - 25 * Math.pow(fade, 0.72)) * Math.PI / 180;
  const center = steer * maximum;
  if (Math.abs(center) < 1e-5) return { center: 0, wheels: [0, 0, 0, 0] };
  const radius = Math.max(1, Math.max(1.5, wheelbase) / Math.tan(Math.abs(center)));
  const inner = Math.atan(Math.max(1.5, wheelbase) / Math.max(0.35, radius - Math.max(0.5, track) * 0.5));
  const outer = Math.atan(Math.max(1.5, wheelbase) / (radius + Math.max(0.5, track) * 0.5));
  const left = steer > 0 ? outer : -inner;
  const right = steer > 0 ? inner : -outer;
  return { center, wheels: [0, 0, left, right] };
}

function getTuning(spec = {}) {
  if (spec && typeof spec === 'object' && SPEC_TUNING.has(spec)) return SPEC_TUNING.get(spec);
  const powerW = Math.max(35_000, finite(spec.power, 500) * 745.7);
  const electric = /electric|электр/i.test(String(spec.design || '') + ' ' + String(spec.type || ''));
  const redlineRPM = electric ? 13_500 : 7_200;
  const peakRPM = electric ? 7_000 : 5_850;
  const peakTorque = powerW / (peakRPM * Math.PI * 2 / 60) * 1.12;
  const wheelRadius = clamp(finite(spec.wheelRadius, 0.36), 0.30, 0.42);
  const topSpeed = clamp(finite(spec.topSpeed, 280) / 3.6, 40, 125);
  const finalDrive = (redlineRPM * Math.PI * 2 / 60)
    / (Math.max(1, topSpeed / wheelRadius) * GEAR_RATIOS[GEAR_RATIOS.length - 1]);
  const design = String(spec.design || spec.type || '').toLowerCase();
  const downforceArea = /track|hyper|prototype|wedge|race|трек|гипер/.test(design) ? 0.92 : 0.48;
  const cdArea = clamp(2 * powerW * 0.86 / (AIR_DENSITY * topSpeed ** 3), 0.42, 1.72);
  const tuning = {
    powerW,
    redlineRPM,
    peakRPM,
    peakTorque,
    idleRPM: electric ? 0 : 850,
    electric,
    finalDrive: clamp(finalDrive, 2.2, electric ? 8.5 : 5.6),
    downforceArea,
    cdArea,
    wheelRadius,
    mass: Math.max(650, finite(spec.mass, 1500)),
    handling: clamp(finite(spec.handling, 8.5) / 8.5, 0.78, 1.22),
    drive: String(spec.drive || 'RWD').toUpperCase()
  };
  if (spec && typeof spec === 'object') SPEC_TUNING.set(spec, tuning);
  return tuning;
}

function readSurface(world, x, z, yaw) {
  const info = world?.surfaceInfoAt?.(x, z, yaw);
  if (info) return info;
  const type = world?.surfaceAt?.(x, z, yaw) || 'asphalt';
  const fallback = {
    asphalt: { grip: 1.08, rolling: 0.016 },
    shoulder: { grip: 0.94, rolling: 0.035 },
    gravel: { grip: 0.78, rolling: 0.045 },
    grass: { grip: 0.72, rolling: 0.06 },
    forest: { grip: 0.66, rolling: 0.07 },
    sand: { grip: 0.58, rolling: 0.11 }
  };
  return { type, ...(fallback[type] || fallback.grass) };
}

function groundedMask(car, world) {
  const compression = car.wheelCompression || car._suspensionCompression;
  if (car._suspensionInitialized === true && Array.isArray(compression) && compression.length >= 4) {
    return WHEEL_LAYOUT.map((_, index) => finite(compression[index], -0.18) > -0.172);
  }
  if (finite(car.suspensionTelemetry?.groundedWheels) > 0) {
    return WHEEL_LAYOUT.map(() => true);
  }
  const ground = surfaceHeight(world, finite(car.x), finite(car.z), finite(car.yaw));
  return WHEEL_LAYOUT.map(() => Math.abs(finite(car.y) - (ground - 0.015)) < 0.8);
}

function drivenWheelShares(layout) {
  const drive = String(layout || '').replace(/[^A-Z0-9]/g, '');
  if (drive.includes('AWD') || drive.includes('4WD') || drive.includes('4X4')) return [0.25, 0.25, 0.25, 0.25];
  if (drive === 'FWD' || drive.includes('FRONT')) return [0, 0, 0.5, 0.5];
  return [0.5, 0.5, 0, 0];
}

function tyreGrip(surface, weatherGrip, vehicleGrip) {
  const surfaceMu = Math.max(0.2, finite(surface.grip, 1));
  // Weather changes the limit, but does not collapse a normal road into ice.
  const weatherFactor = 0.55 + 0.45 * clamp(finite(weatherGrip, 1), 0, 1);
  // Performance road tyres need a dry peak close to a real semi-slick tyre.
  // Weather still scales that peak down; the floor prevents a paved surface
  // from becoming an uncontrollable zero-grip plane in heavy precipitation.
  return clamp(surfaceMu * (Math.max(5, finite(vehicleGrip, 8.5)) / 8.5) * 1.56 * weatherFactor, 0.42, 1.85);
}

function integrateWheelRotation(car, index, driveTorque, brakeTorque, step, radius, longitudinalSpeed) {
  const omega = finite(car.wheelAngularSpeed[index]);
  const oldForce = finite(car.wheelLongitudinalForces[index]);
  const brakeSign = Math.abs(omega) > 1e-5
    ? Math.sign(omega)
    : (Math.abs(longitudinalSpeed) > 1e-5 ? Math.sign(longitudinalSpeed) : 0);
  const wheelTorque = driveTorque - brakeTorque * brakeSign - oldForce * radius;
  let next = clamp(omega + wheelTorque / WHEEL_INERTIA * step, -420, 420);
  // A brake torque must not reverse a nearly stopped wheel. Without this
  // static-friction guard, the discrete wheel integrator can flip its sign at
  // parking speed and inject a small reverse tyre force on every substep.
  if (brakeTorque > 0 && brakeSign !== 0 && next * brakeSign < 0) next = 0;
  car.wheelAngularSpeed[index] = next;
  return next;
}

function engineTorqueAtRPM(tuning, rpm) {
  if (tuning.idleRPM === 0) {
    const normalized = clamp(rpm / tuning.peakRPM, 0, 1.25);
    return tuning.peakTorque * (normalized <= 0.78 ? 1 : clamp(1 - (normalized - 0.78) * 1.4, 0.25, 1));
  }
  const normalized = clamp(rpm / tuning.peakRPM, 0.12, 1.25);
  let curve = 0.72 + 0.28 * Math.sin(Math.min(1, normalized) * Math.PI * 0.5);
  if (normalized > 1) curve *= clamp(1 - (normalized - 1) * 0.55, 0.82, 1);
  return tuning.peakTorque * curve;
}

function chooseGear(car, tuning, speed, engineRPM, reverse, step) {
  if (tuning.electric && !reverse) { car.gear = 1; car._shiftTimer = 0; return GEAR_RATIOS[GEAR_RATIOS.length - 1]; }
  if (reverse) {
    car.gear = -1;
    car._shiftTimer = Math.max(0, finite(car._shiftTimer) - step);
    return -2.85;
  }
  if (car.gear < 1 || car.gear > GEAR_RATIOS.length) car.gear = 1;
  car._shiftTimer = Math.max(0, finite(car._shiftTimer) - step);
  if (car._shiftTimer <= 0) {
    if (engineRPM > tuning.redlineRPM * 0.94 && car.gear < GEAR_RATIOS.length && speed > 5) {
      car.gear++;
      car._shiftTimer = 0.14;
    } else if (engineRPM < tuning.peakRPM * 0.46 && car.gear > 1 && speed < 52) {
      car.gear--;
      car._shiftTimer = 0.12;
    }
  }
  return GEAR_RATIOS[car.gear - 1];
}

/**
 * Four-wheel rigid-body vehicle dynamics.
 *
 * Each contact patch has its own slip ratio, slip angle, wheel inertia, brake
 * torque, normal load and combined-slip tyre force. The chassis receives the
 * four forces and moments; yaw is integrated from tyre torque, never assigned
 * from the steering angle.
 */
export function stepVehicleDynamics(car, dt, input, world, frameEnvironment = null) {
  if (!car || !world) return;
  const frameTime = clamp(finite(dt, 1 / 60), 0, 0.04);
  if (frameTime <= 0) return;
  const tuning = car._physicsTuning && car._physicsTuningSpec === car.spec
    ? car._physicsTuning
    : (car._physicsTuningSpec = car.spec, car._physicsTuning = getTuning({ ...car.spec, wheelRadius: car.visual?.wheelRadius || car.suspensionSetup?.wheelRadius || 0.36 }));
  const mass = Math.max(650, finite(car.spec?.mass, tuning.mass));
  const radius = clamp(finite(car.visual?.wheelRadius, tuning.wheelRadius), 0.30, 0.42);
  const controls = input || {};
  const throttleInput = clamp(finite(controls.throttle), 0, 1);
  const brakeInput = clamp(finite(controls.brake), 0, 1);
  const handbrake = controls.handbrake === true;
  const driveShares = drivenWheelShares(car.spec?.drive);
  const worldEnvironment = frameEnvironment || world.environment?.() || { grip: 1 };
  const weatherGrip = finite(worldEnvironment.grip, 1);
  const substeps = clamp(Math.ceil(frameTime / (1 / 240)), 1, 12);
  const step = frameTime / substeps;

  if (!Array.isArray(car.wheelAngularSpeed) || car.wheelAngularSpeed.length !== 4) car.wheelAngularSpeed = [0, 0, 0, 0];
  if (!Array.isArray(car.wheelSlipRatio) || car.wheelSlipRatio.length !== 4) car.wheelSlipRatio = [0, 0, 0, 0];
  if (!Array.isArray(car.wheelSlipAngle) || car.wheelSlipAngle.length !== 4) car.wheelSlipAngle = [0, 0, 0, 0];
  if (!Array.isArray(car.wheelNormalLoads) || car.wheelNormalLoads.length !== 4) car.wheelNormalLoads = [0, 0, 0, 0];
  if (!Array.isArray(car.wheelLongitudinalForces) || car.wheelLongitudinalForces.length !== 4) car.wheelLongitudinalForces = [0, 0, 0, 0];
  if (!Array.isArray(car.wheelLateralForces) || car.wheelLateralForces.length !== 4) car.wheelLateralForces = [0, 0, 0, 0];
  if (!Array.isArray(car.wheelSteeringAngles) || car.wheelSteeringAngles.length !== 4) car.wheelSteeringAngles = [0, 0, 0, 0];

  let forwardSpeed = finite(car.vx) * Math.sin(finite(car.yaw)) - finite(car.vz) * Math.cos(finite(car.yaw));
  let sideSpeed = finite(car.vx) * Math.cos(finite(car.yaw)) + finite(car.vz) * Math.sin(finite(car.yaw));
  let yawRate = finite(car.yawRate) + finite(car.collisionYawRate);
  car.collisionYawRate = 0;

  if (car._physicsInitialized !== true) {
    for (let index = 0; index < 4; index++) car.wheelAngularSpeed[index] = forwardSpeed / radius;
    car._physicsInitialized = true;
  }

  const grounded = groundedMask(car, world);
  const contactRatio = grounded.filter(Boolean).length / 4;
  let surface = readSurface(world, car.x, car.z, car.yaw);
  let grip = tyreGrip(surface, weatherGrip, car.spec?.grip);
  const steerTarget = clamp(finite(controls.steer), -1, 1);
  let tractionControl = 0;
  let absActive = false;
  let totalNormalLoad = 0;

  for (let substep = 0; substep < substeps; substep++) {
    const speed = Math.hypot(forwardSpeed, sideSpeed);
    const plane = sampleVehicleRoadPlane(world, car.x, car.z, car.yaw);
    surface = readSurface(world, car.x, car.z, car.yaw);
    grip = tyreGrip(surface, weatherGrip, car.spec?.grip);
    const aeroDynamicPressure = 0.5 * AIR_DENSITY * speed * speed;
    const downforce = aeroDynamicPressure * tuning.downforceArea;
    const dragMagnitude = aeroDynamicPressure * tuning.cdArea;
    const groundMask = groundedMask(car, world);
    const groundCount = groundMask.filter(Boolean).length;
    const groundFraction = groundCount / 4;

    car.steer += (steerTarget - finite(car.steer)) * (1 - Math.exp(-10 * step));
    const steering = ackermannSteering(car.steer, speed);
    car.steeringAngle = steering.center;
    car.wheelSteeringAngles = steering.wheels.slice();

    const reversing = !handbrake && brakeInput > 0.05 && forwardSpeed < 0.85;
    const engineInput = handbrake ? 0 : (reversing ? brakeInput : throttleInput);
    const serviceBrake = reversing ? 0 : brakeInput;
    const boost = controls.boost === true && !handbrake && engineInput > 0.25 && finite(car.nitro, 100) > 0;
    car.boosting = boost;

    const drivenOmega = car.wheelAngularSpeed.reduce((sum, omega, index) => sum + omega * driveShares[index], 0);
    const shaftGearRatio = reversing ? 2.85 : (tuning.electric ? GEAR_RATIOS[GEAR_RATIOS.length - 1] : (car.gear > 0 ? GEAR_RATIOS[car.gear - 1] : 2.85));
    const shaftRPM = Math.abs(drivenOmega * tuning.finalDrive * shaftGearRatio * 60 / (Math.PI * 2));
    const clutchSlip = clamp(1 - speed / 9, 0, 1);
    const idleRPM = tuning.idleRPM;
    const targetRPM = tuning.idleRPM === 0
      ? shaftRPM
      : Math.max(idleRPM, shaftRPM) + engineInput * 2800 * clutchSlip;
    car.engineRPM = moveToward(
      finite(car.engineRPM, idleRPM),
      clamp(targetRPM, idleRPM, tuning.redlineRPM * 1.08),
      (tuning.redlineRPM * 5.5) * step
    );

    const ratio = chooseGear(car, tuning, speed, car.engineRPM, reversing, step);
    const engineTorque = engineTorqueAtRPM(tuning, car.engineRPM)
      * (boost ? 1 + 0.18 * clamp(finite(car.spec?.boost, 1), 0.7, 1.3) : 1)
      * engineInput;
    const shiftFactor = car._shiftTimer > 0 ? 0.62 : 1;
    const totalDriveTorque = engineTorque * ratio * tuning.finalDrive * 0.90 * shiftFactor;
    const brakeBiasFront = 0.62;
    const averageLongitudinalAcceleration = finite(car.longitudinalG) * GRAVITY;
    const averageLateralAcceleration = finite(car.lateralG) * GRAVITY;
    const normalLoads = computeWheelNormalLoads({
      mass,
      normalY: plane.normalY,
      longitudinalAcceleration: averageLongitudinalAcceleration,
      lateralAcceleration: averageLateralAcceleration,
      downforce,
      grounded: groundMask
    });
    totalNormalLoad = normalLoads.reduce((sum, load) => sum + load, 0);
    const wheelForces = [];
    let sumForwardForce = 0;
    let sumRightForce = 0;
    let yawMoment = 0;
    let driveBudget = 0;
    let frontLateralForce = 0;
    let rearLateralForce = 0;

    for (let index = 0; index < 4; index++) {
      const wheel = WHEEL_LAYOUT[index];
      const steerAngle = steering.wheels[index];
      const pointForwardSpeed = forwardSpeed - yawRate * wheel.x;
      const pointRightSpeed = sideSpeed - yawRate * wheel.z;
      const wheelForwardSpeed = pointForwardSpeed * Math.cos(steerAngle)
        + pointRightSpeed * Math.sin(steerAngle);
      const wheelRightSpeed = -pointForwardSpeed * Math.sin(steerAngle)
        + pointRightSpeed * Math.cos(steerAngle);
      const normalLoad = normalLoads[index];
      const loadSensitivity = normalLoad > 1
        ? clamp(Math.pow(Math.max(0.18, normalLoad / (mass * GRAVITY * 0.25)), -0.075), 0.86, 1.12)
        : 1;
      const wheelGrip = grip * loadSensitivity;
      const frictionLimit = wheelGrip * normalLoad;
      const slipDenominator = Math.max(2.5, Math.abs(wheelForwardSpeed));
      const initialSlipRatio = (car.wheelAngularSpeed[index] * radius - wheelForwardSpeed) / slipDenominator;
      const absScale = serviceBrake > 0 && initialSlipRatio < -0.18 ? 0.28 : 1;
      if (absScale < 1) absActive = true;
      const brakeShare = wheel.front ? brakeBiasFront * 0.5 : (1 - brakeBiasFront) * 0.5;
      const brakeTorque = handbrake
        ? (wheel.front ? 0 : 4_800)
        : serviceBrake * 8_600 * brakeShare * absScale;

      const spinSign = signOr(car.wheelAngularSpeed[index], signOr(wheelForwardSpeed));
      const driveSlip = Math.max(0, initialSlipRatio);
      const tcScale = driveShares[index] > 0
        ? clamp(1 - Math.max(0, driveSlip - 0.12) * 1.55, 0.16, 1)
        : 1;
      tractionControl = Math.max(tractionControl, 1 - tcScale);
      const wheelDriveTorque = totalDriveTorque * driveShares[index] * tcScale;
      const wheelOmega = integrateWheelRotation(
        car, index, wheelDriveTorque, brakeTorque, step, radius, wheelForwardSpeed
      );

      const slipRatio = clamp((wheelOmega * radius - wheelForwardSpeed) / slipDenominator, -2.5, 2.5);
      const targetSlipAngle = Math.atan2(wheelRightSpeed, Math.max(1.0, Math.abs(wheelForwardSpeed)));
      const relaxationTime = clamp(0.42 / Math.max(4, Math.abs(wheelForwardSpeed)), 0.025, 0.16);
      car.wheelSlipAngle[index] += (targetSlipAngle - car.wheelSlipAngle[index])
        * (1 - Math.exp(-step / relaxationTime));
      const slipAngle = car.wheelSlipAngle[index];
      let longitudinalForce = frictionLimit * magicFormula(slipRatio, 10.5, 1.65, 0.97);
      // Slip-angle cornering forces are not reliable at walking speed: the
      // low-speed kinematic slip estimate otherwise lets a stationary car
      // generate a full tyre force and pivot around its centre. Blend the
      // lateral response in with forward wheel speed; longitudinal traction
      // and braking remain available from rest.
      const lowSpeedCornering = clamp(Math.hypot(wheelForwardSpeed, wheelRightSpeed) / 2.5, 0, 1);
      let lateralForce = -frictionLimit * magicFormula(slipAngle, 7.8 * tuning.handling, 1.34, -1.55)
        * signOr(wheelForwardSpeed) * lowSpeedCornering;
      const combined = frictionLimit > 1e-5
        ? Math.hypot(longitudinalForce / frictionLimit, lateralForce / frictionLimit)
        : 0;
      if (combined > 1) {
        longitudinalForce /= combined;
        lateralForce /= combined;
      }
      if (normalLoad <= 1) {
        longitudinalForce = 0;
        lateralForce = 0;
      }

      const bodyForwardForce = longitudinalForce * Math.cos(steerAngle) - lateralForce * Math.sin(steerAngle);
      const bodyRightForce = longitudinalForce * Math.sin(steerAngle) + lateralForce * Math.cos(steerAngle);
      sumForwardForce += bodyForwardForce;
      sumRightForce += bodyRightForce;
      yawMoment += -wheel.x * bodyForwardForce - wheel.z * bodyRightForce;
      if (wheel.front) frontLateralForce += lateralForce;
      else rearLateralForce += lateralForce;
      driveBudget += driveShares[index] * frictionLimit;

      car.wheelSlipRatio[index] = slipRatio;
      car.wheelNormalLoads[index] = normalLoad;
      car.wheelLongitudinalForces[index] = longitudinalForce;
      car.wheelLateralForces[index] = lateralForce;
      wheelForces.push({ longitudinalForce, lateralForce, normalLoad, slipRatio, slipAngle });
      car.wheelSteeringAngles[index] = steerAngle;
      if (serviceBrake > 0 && slipRatio < -0.20) absActive = true;
    }

    const gravityForward = plane.gravityForward * groundFraction * mass;
    const gravityRight = plane.gravityRight * groundFraction * mass;
    const dragForward = speed > 0.05 ? -dragMagnitude * forwardSpeed / speed : 0;
    const dragRight = speed > 0.05 ? -dragMagnitude * sideSpeed / speed : 0;
    const rolling = Math.max(0, finite(surface.rolling, 0.016)) * totalNormalLoad;
    const rollingForward = speed > 0.05 ? -rolling * forwardSpeed / speed : 0;
    const rollingRight = speed > 0.05 ? -rolling * sideSpeed / speed : 0;
    // Grounded engine/rolling resistance acts on the vehicle's longitudinal
    // motion instead of braking only the driven axle. This avoids the false
    // forward push that can arise when free-rolling wheels lag behind a sharply
    // decelerating chassis in the low-speed slip-ratio approximation.
    const coastActive = throttleInput <= 0.02 && brakeInput <= 0.02
      && !handbrake && groundCount > 0;
    const coastDeceleration = coastActive ? 0.65 + Math.abs(forwardSpeed) * 0.035 : 0;
    const coastForceLimit = Math.min(
      mass * coastDeceleration * groundFraction,
      totalNormalLoad * grip * 0.22
    );
    const coastForce = Math.abs(forwardSpeed) > 0.05
      ? -Math.sign(forwardSpeed) * Math.min(coastForceLimit, mass * Math.abs(forwardSpeed) / step)
      : 0;
    const totalForwardForce = sumForwardForce + gravityForward + dragForward + rollingForward + coastForce;
    const totalRightForce = sumRightForce + gravityRight + dragRight + rollingRight;
    const previousForward = forwardSpeed;
    const previousSide = sideSpeed;
    const yawInertia = Math.max(1_000, mass * (WHEELBASE ** 2 + TRACK_WIDTH ** 2) / 12);
    const forwardAcceleration = totalForwardForce / mass + yawRate * sideSpeed;
    const rightAcceleration = totalRightForce / mass - yawRate * forwardSpeed;
    const yawAcceleration = yawMoment / yawInertia;

    forwardSpeed += forwardAcceleration * step;
    sideSpeed += rightAcceleration * step;
    yawRate += yawAcceleration * step;
    if (groundCount > 0) {
      // The tyre slip-angle approximation can overstate yaw authority while a
      // car is still launching. Bound grounded yaw response by rolling speed;
      // airborne angular momentum remains unrestricted.
      const rollingSpeed = Math.abs(forwardSpeed);
      // Keep yaw response restrained during launch, then progressively open
      // the limit at road speed so normal steering can still leave the road
      // and follow a real corner rather than being capped at parking response.
      const yawRateLimit = Math.min(
        1.1,
        0.025 + rollingSpeed * 0.0125 + Math.max(0, rollingSpeed - 18) * 0.06
      );
      yawRate = clamp(yawRate, -yawRateLimit, yawRateLimit);
    }
    const maxForward = Math.max(0, finite(car.spec?.topSpeed, 320) / 3.6 * 1.08);
    forwardSpeed = clamp(forwardSpeed, -18, maxForward);
    sideSpeed = clamp(sideSpeed, -45, 45);
    yawRate = clamp(yawRate, -3.2, 3.2);
    car.yaw = finite(car.yaw) + yawRate * step;
    const forwardX = Math.sin(car.yaw);
    const forwardZ = -Math.cos(car.yaw);
    const rightX = Math.cos(car.yaw);
    const rightZ = Math.sin(car.yaw);
    car.vx = forwardX * forwardSpeed + rightX * sideSpeed;
    car.vz = forwardZ * forwardSpeed + rightZ * sideSpeed;
    car.x = finite(car.x) + car.vx * step;
    car.z = finite(car.z) + car.vz * step;
    car.yawRate = yawRate;
    car.longitudinalG = clamp(((forwardSpeed - previousForward) / step - yawRate * sideSpeed) / GRAVITY, -4, 4);
    car.lateralG = clamp(((sideSpeed - previousSide) / step + yawRate * forwardSpeed) / GRAVITY, -4, 4);
    car.slopeAngle = plane.angle;
    car.slopeGrade = plane.grade;
    car.slopeLateralGrade = plane.lateralGrade;
    car.slopeTotalAngle = plane.totalAngle;
    car.slopeGravityAcceleration = plane.gravityForward;
    car.frontSlipAngle = (car.wheelSlipAngle[2] + car.wheelSlipAngle[3]) * 0.5;
    car.rearSlipAngle = (car.wheelSlipAngle[0] + car.wheelSlipAngle[1]) * 0.5;
    car.frontLateralForce = frontLateralForce;
    car.rearLateralForce = rearLateralForce;
    car.effectiveGrip = grip;
    car.availableTraction = totalNormalLoad > 0 ? grip * totalNormalLoad / mass : 0;
    car.availableDriveTraction = totalNormalLoad > 0 ? driveBudget / mass : 0;
    car.maximumClimbAngle = Math.PI * 0.5;
    car.slopeDriveFactor = 1;
    car.slopeSpeedLimit = Infinity;
    car.surface = surface.type || 'asphalt';
    car.speedKmh = Math.round(Math.hypot(car.vx, car.vz) * 3.6);
    car.rpm = tuning.redlineRPM > 0
      ? clamp((car.engineRPM - tuning.idleRPM) / (tuning.redlineRPM - tuning.idleRPM), 0, 1)
      : 0;
    car.wheelSpin += car.wheelAngularSpeed.reduce((sum, value) => sum + value, 0) * 0.25 * step;
    if (boost) car.nitro = Math.max(0, finite(car.nitro, 100) - 24 * step);
    else car.nitro = Math.min(100, finite(car.nitro, 100) + 4.8 * step);
    car.tractionControl = tractionControl;
    car.absActive = absActive;
    car.downforce = downforce;
    car.airDrag = dragMagnitude;
    car._lastWheelForces = wheelForces;
  }

  car.forwardSpeed = forwardSpeed;
  car.sideSpeed = sideSpeed;
  car.yawRate = yawRate;
  car.speedKmh = Math.round(Math.hypot(car.vx, car.vz) * 3.6);
  car.rpm = clamp(finite(car.rpm), 0, 1);
  return {
    grounded,
    grip,
    surface,
    totalNormalLoad,
    wheelNormalLoads: car.wheelNormalLoads.slice(),
    speedKmh: car.speedKmh
  };
}

export const VEHICLE_DYNAMICS_CONSTANTS = Object.freeze({
  gravity: GRAVITY,
  wheelbase: WHEELBASE,
  trackWidth: TRACK_WIDTH,
  centerOfGravityHeight: CG_HEIGHT,
  wheelInertia: WHEEL_INERTIA,
  airDensity: AIR_DENSITY,
  wheels: WHEEL_LAYOUT
});
