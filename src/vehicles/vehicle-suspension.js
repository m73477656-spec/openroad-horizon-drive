const GRAVITY = 9.81;
const WHEELBASE_HALF = 1.43;
const TRACK_HALF = 0.86;
const BODY_MOUNT_Y = 0.62;
const REST_WHEEL_CENTER_Y = 0.375;
const MAX_BUMP_TRAVEL = 0.18;
const MAX_DROOP_TRAVEL = 0.18;
const SPRING_RATE = 30000;
const BUMP_STOP_RATE = 85000;
const SPRING_DAMPING_RATE = 6800;
const MAX_SPRING_FORCE_FACTOR = 2.4;
const DROOP_STOP_RATE = 52000;
const DROOP_STOP_MAX_FACTOR = 0.12;
const AIR_VERTICAL_DRAG = 0.0038;
const CONTACT_SKIN = 0.018;
const WHEEL_CONTACT_SKIN = 0.002;

export const VEHICLE_WHEEL_MOUNTS = Object.freeze([
  Object.freeze({ x: -TRACK_HALF, z: WHEELBASE_HALF, label: 'rear-left' }),
  Object.freeze({ x: TRACK_HALF, z: WHEELBASE_HALF, label: 'rear-right' }),
  Object.freeze({ x: -TRACK_HALF, z: -WHEELBASE_HALF, label: 'front-left' }),
  Object.freeze({ x: TRACK_HALF, z: -WHEELBASE_HALF, label: 'front-right' })
]);

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function rotateVehicleVector(x, y, z, yaw, pitch, roll) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const y1 = cp * y - sp * z;
  const z1 = sp * y + cp * z;
  const x2 = cr * x - sr * y1;
  const y2 = sr * x + cr * y1;
  return [
    cy * x2 - sy * z1,
    y2,
    sy * x2 + cy * z1
  ];
}

export function transformVehiclePoint(car, point) {
  const offset = rotateVehicleVector(
    point.x ?? point[0] ?? 0,
    point.y ?? point[1] ?? 0,
    point.z ?? point[2] ?? 0,
    finite(car?.yaw),
    finite(car?.pitch),
    finite(car?.roll)
  );
  return {
    x: finite(car?.x) + offset[0],
    y: finite(car?.y) + offset[1],
    z: finite(car?.z) + offset[2],
    offset
  };
}

function sampleSurfaceHeight(world, x, z, yaw) {
  const height = typeof world?.surfaceHeightAt === 'function'
    ? world.surfaceHeightAt(x, z, yaw)
    : world?.heightAt?.(x, z);
  return Number.isFinite(height) ? height : 0;
}

function suspensionInertia(mass, setup = {}) {
  const length = Math.max(3.8, finite(setup.length, 4.65));
  const width = Math.max(1.7, finite(setup.width, 1.95));
  const height = Math.max(1.1, finite(setup.height, 1.45));
  return {
    pitch: Math.max(650, mass * (length * length + height * height) / 12),
    roll: Math.max(320, mass * (width * width + height * height) / 12)
  };
}

export function createChassisGroundProbePoints(setup = {}) {
  const width = Math.max(1.7, finite(setup.width, 1.95));
  const sideX = Math.max(0.72, width * 0.47);
  const innerX = Math.min(0.68, width * 0.34);
  const points = [];

  // The main undertray and floor pan. The y-values match the lower faces of
  // the procedural body boxes, rather than the tyre contact plane.
  for (const z of [-1.12, 0, 1.12]) {
    for (const x of [-innerX, 0, innerX]) points.push({ x, y: 0.355, z });
  }

  // Front and rear bumpers; the rear diffuser is the lowest fixed detail.
  for (const x of [-width * 0.29, 0, width * 0.29]) {
    points.push({ x, y: 0.33, z: -2.37 });
    points.push({ x: x * 0.72, y: 0.295, z: 2.38 });
  }

  // Side sills are checked separately so a cross-slope cannot bury one side.
  for (const side of [-1, 1]) {
    for (const z of [-1.0, 0, 1.0]) {
      points.push({ x: side * sideX, y: 0.385, z });
    }
  }
  return points;
}

function sampleWheelContactFrame(car, world, setup = {}) {
  const radius = Math.max(0.30, finite(setup.wheelRadius, 0.405));
  const yaw = finite(car?.yaw), pitch = finite(car?.pitch), roll = finite(car?.roll);
  const upY = Math.max(0.32, Math.cos(pitch) * Math.cos(roll));
  const wheelY = radius + 0.015;
  const previous = Array.isArray(car?._suspensionCompression) ? car._suspensionCompression : car?.wheelCompression || [0,0,0,0];
  const wheelOffsets = [], groundHeights = [];
  for (let index = 0; index < VEHICLE_WHEEL_MOUNTS.length; index++) {
    const mount = VEHICLE_WHEEL_MOUNTS[index];
    const compression = Math.max(-MAX_DROOP_TRAVEL, Math.min(MAX_BUMP_TRAVEL, finite(previous[index])));
    const offset = rotateVehicleVector(mount.x, wheelY + compression, mount.z, yaw, pitch, roll);
    wheelOffsets.push(offset);
    groundHeights.push(sampleSurfaceHeight(world, finite(car?.x) + offset[0], finite(car?.z) + offset[2], yaw));
  }

  const rear = (groundHeights[0] + groundHeights[1]) * 0.5;
  const front = (groundHeights[2] + groundHeights[3]) * 0.5;
  const left = (groundHeights[0] + groundHeights[2]) * 0.5;
  const right = (groundHeights[1] + groundHeights[3]) * 0.5;
  const rearX = (wheelOffsets[0][0] + wheelOffsets[1][0]) * 0.5;
  const rearZ = (wheelOffsets[0][2] + wheelOffsets[1][2]) * 0.5;
  const frontX = (wheelOffsets[2][0] + wheelOffsets[3][0]) * 0.5;
  const frontZ = (wheelOffsets[2][2] + wheelOffsets[3][2]) * 0.5;
  const leftCenterX = (wheelOffsets[0][0] + wheelOffsets[2][0]) * 0.5;
  const leftCenterZ = (wheelOffsets[0][2] + wheelOffsets[2][2]) * 0.5;
  const rightCenterX = (wheelOffsets[1][0] + wheelOffsets[3][0]) * 0.5;
  const rightCenterZ = (wheelOffsets[1][2] + wheelOffsets[3][2]) * 0.5;
  const forwardX = Math.sin(yaw), forwardZ = -Math.cos(yaw);
  const lateralX = Math.cos(yaw), lateralZ = Math.sin(yaw);
  const longitudinalSpan = (frontX - rearX) * forwardX + (frontZ - rearZ) * forwardZ;
  const lateralSpan = (rightCenterX - leftCenterX) * lateralX + (rightCenterZ - leftCenterZ) * lateralZ;
  const longitudinalGrade = (front - rear) / Math.max(0.5, longitudinalSpan);
  const lateralGrade = (right - left) / Math.max(0.5, lateralSpan);
  const normalY = 1 / Math.sqrt(1 + longitudinalGrade * longitudinalGrade + lateralGrade * lateralGrade);
  // A tyre radius is measured normal to the road plane, not vertically.
  // On a slope, the wheel centre therefore needs a larger vertical offset:
  // r / n_y. The wheel's axle direction reduces the effective radius when the
  // terrain normal has a component along the axle (cross-slope / body roll).
  const forwardNormalX = Math.sin(yaw);
  const forwardNormalZ = -Math.cos(yaw);
  const rightNormalX = Math.cos(yaw);
  const rightNormalZ = Math.sin(yaw);
  const gradeLength = 1 / normalY;
  const surfaceNormalX = -(forwardNormalX * longitudinalGrade + rightNormalX * lateralGrade) / gradeLength;
  const surfaceNormalZ = -(forwardNormalZ * longitudinalGrade + rightNormalZ * lateralGrade) / gradeLength;
  const axle = rotateVehicleVector(1, 0, 0, yaw, pitch, roll);
  const normalAlongAxle = surfaceNormalX * axle[0] + normalY * axle[1] + surfaceNormalZ * axle[2];
  const radialProjection = Math.sqrt(Math.max(0.04, 1 - normalAlongAxle * normalAlongAxle));
  const radialSupport = Math.max(0.2, Math.min(2.5, radialProjection / normalY));
  return { radius, yaw, pitch, roll, upY, normalY, radialSupport, groundHeights, wheelOffsets, longitudinalGrade, lateralGrade };
}

/** Refresh visual wheel travel after chassis ground correction, without applying another force step. */
export function refreshWheelSuspensionVisuals(car, world, setup = {}) {
  const frame = sampleWheelContactFrame(car, world, setup);
  const { radius, yaw, pitch, roll, upY, normalY, radialSupport, groundHeights } = frame;
  const compression = [];
  let groundedWheels = 0;
  for (let index = 0; index < VEHICLE_WHEEL_MOUNTS.length; index++) {
    const mount = VEHICLE_WHEEL_MOUNTS[index];
    const mountOffset = rotateVehicleVector(mount.x, BODY_MOUNT_Y, mount.z, yaw, pitch, roll);
    const mountWorldY = finite(car?.y) + mountOffset[1];
    const wheelCenterWorldY = groundHeights[index] + radius * radialSupport;
    const requiredLocalCenter = BODY_MOUNT_Y + (wheelCenterWorldY - mountWorldY) / upY;
    const rawCompression = requiredLocalCenter - (radius + 0.015);
    if (rawCompression >= -MAX_DROOP_TRAVEL) groundedWheels++;
    compression.push(Math.max(-MAX_DROOP_TRAVEL, Math.min(MAX_BUMP_TRAVEL, rawCompression)));
  }
  car.wheelCompression = compression;
  car._suspensionCompression = compression.slice();
  car.wheelSurfaceHeights = groundHeights.slice();
  car._suspensionInitialized = true;
  car.suspensionTelemetry = {
    ...(car.suspensionTelemetry || {}),
    groundedWheels,
    normalY,
    wheelSupportY: radialSupport,
    longitudinalGrade: frame.longitudinalGrade,
    lateralGrade: frame.lateralGrade,
    averageCompression: compression.reduce((sum, value) => sum + value, 0) * 0.25
  };
  return car.suspensionTelemetry;
}

export function stepFourWheelSuspension(car, world, dt, setup = {}) {
  const step = Math.max(0.001, Math.min(0.04, finite(dt, 1 / 60)));
  const mass = Math.max(500, finite(car?.spec?.mass, 1500));
  const frame = sampleWheelContactFrame(car, world, setup);
  const {
    yaw, pitch, roll, upY, normalY, radialSupport,
    groundHeights, wheelOffsets, longitudinalGrade, lateralGrade
  } = frame;
  const inertia = suspensionInertia(mass, setup);
  let totalVerticalForce = 0, pitchTorque = 0, rollTorque = 0, groundedWheels = 0;
  const compression = new Array(4);
  const compressionRate = new Array(4);
  const previous = Array.isArray(car._suspensionCompression) ? car._suspensionCompression : [0, 0, 0, 0];
  const initialized = car._suspensionInitialized === true;

  for (let index = 0; index < VEHICLE_WHEEL_MOUNTS.length; index++) {
    const mount = VEHICLE_WHEEL_MOUNTS[index];
    const offset = rotateVehicleVector(mount.x, BODY_MOUNT_Y, mount.z, yaw, pitch, roll);
    const mountWorldY = finite(car.y) + offset[1];
    const wheelCenterWorldY = groundHeights[index] + frame.radius * radialSupport;
    const requiredLocalCenter = BODY_MOUNT_Y + (wheelCenterWorldY - mountWorldY) / upY;
    const rawCompression = requiredLocalCenter - (frame.radius + 0.015);
    const wheelCompression = Math.max(-MAX_DROOP_TRAVEL, Math.min(MAX_BUMP_TRAVEL, rawCompression));
    const rate = initialized ? (wheelCompression - finite(previous[index], wheelCompression)) / step : 0;
    compression[index] = wheelCompression;
    compressionRate[index] = rate;

    const normalLoad = mass * GRAVITY * 0.25 / Math.max(0.32, normalY);
    if (rawCompression < -MAX_DROOP_TRAVEL) {
      // The top-out stop keeps a fully extended wheel mechanically linked to
      // the chassis. It creates a bounded downward pull on the body, but never
      // grants tyre traction while the wheel itself is airborne.
      const overDroop = -MAX_DROOP_TRAVEL - rawCompression;
      const droopForce = Math.min(
        normalLoad * DROOP_STOP_MAX_FACTOR,
        overDroop * DROOP_STOP_RATE + Math.max(0, -rate) * 950
      );
      const verticalForce = -droopForce * normalY;
      totalVerticalForce += verticalForce;
      pitchTorque -= mount.z * verticalForce;
      rollTorque += mount.x * verticalForce;
      continue;
    }
    groundedWheels++;

    const springForce = normalLoad + wheelCompression * SPRING_RATE + rate * SPRING_DAMPING_RATE;
    const bumpStopForce = Math.max(0, rawCompression - MAX_BUMP_TRAVEL) * BUMP_STOP_RATE;
    const forceAlongNormal = Math.max(0, Math.min(normalLoad * MAX_SPRING_FORCE_FACTOR, springForce + bumpStopForce));
    const verticalForce = forceAlongNormal * normalY;
    totalVerticalForce += verticalForce;
    // Pitch and roll are chassis-local rotations; use local wheelbase/track
    // lever arms so turning the vehicle does not rotate suspension torque axes.
    pitchTorque -= mount.z * verticalForce;
    rollTorque += mount.x * verticalForce;
  }

  car._suspensionCompression = compression;
  car._suspensionInitialized = true;
  car.wheelCompression = compression.slice();
  car.wheelSurfaceHeights = groundHeights.slice();

  const verticalSpeed = finite(car.verticalVelocity);
  // There is no artificial low terminal-speed clamp or lift. Quadratic air drag
  // gives a believable terminal fall speed while preserving full gravity.
  const verticalAcceleration = totalVerticalForce / mass - GRAVITY
    - AIR_VERTICAL_DRAG * verticalSpeed * Math.abs(verticalSpeed);
  car.verticalVelocity = Math.max(-60, Math.min(35, verticalSpeed + verticalAcceleration * step));
  // When three or four tyres are supporting the car, quickly dissipate upward
  // rebound instead of letting a compressed suspension turn a crest into a jump.
  if (groundedWheels >= 3 && car.verticalVelocity > 0) {
    car.verticalVelocity *= Math.exp(-5.5 * step);
  }
  car.y = finite(car.y) + car.verticalVelocity * step;

  car.pitchVelocity = finite(car.pitchVelocity) + pitchTorque / inertia.pitch * step;
  car.rollVelocity = finite(car.rollVelocity) + rollTorque / inertia.roll * step;
  // Grounded suspension damps body oscillation. In free flight, angular momentum
  // is retained and only weak aerodynamic damping acts on pitch and roll.
  const contactRatio = groundedWheels / VEHICLE_WHEEL_MOUNTS.length;
  car.pitchVelocity *= Math.exp(-(0.22 + 5.4 * contactRatio) * step);
  car.rollVelocity *= Math.exp(-(0.22 + 6.0 * contactRatio) * step);
  const nextPitch = pitch + car.pitchVelocity * step;
  const nextRoll = roll + car.rollVelocity * step;
  // Grounded contact keeps the chassis within its stable support envelope.
  // In free flight, however, orientation is not clamped: a car may continue
  // pitching/rolling from an impact or launch until external forces act on it.
  car.pitch = groundedWheels > 0
    ? Math.max(-1.12, Math.min(1.12, nextPitch))
    : nextPitch;
  car.roll = groundedWheels > 0
    ? Math.max(-0.96, Math.min(0.96, nextRoll))
    : nextRoll;
  if (groundedWheels > 0 && Math.abs(car.pitch) >= 1.12) car.pitchVelocity = 0;
  if (groundedWheels > 0 && Math.abs(car.roll) >= 0.96) car.rollVelocity = 0;

  car.suspensionTelemetry = {
    groundedWheels,
    normalY,
    wheelSupportY: radialSupport,
    longitudinalGrade,
    lateralGrade,
    averageCompression: compression.reduce((sum, value) => sum + value, 0) * 0.25
  };
  return car.suspensionTelemetry;
}

function wheelGroundContactPoints(car) {
  const radius = Math.max(0.30, finite(car?.suspensionSetup?.wheelRadius, 0.405));
  const yaw = finite(car?.yaw), pitch = finite(car?.pitch), roll = finite(car?.roll);
  const localVerticalY = rotateVehicleVector(0, 1, 0, yaw, pitch, roll)[1];
  const localVerticalZ = rotateVehicleVector(0, 0, 1, yaw, pitch, roll)[1];
  const radialSupport = Math.max(0.2, Math.hypot(localVerticalY, localVerticalZ));
  const compression = Array.isArray(car?.wheelCompression) ? car.wheelCompression : [0,0,0,0];
  const contacts = [];
  for (let index = 0; index < VEHICLE_WHEEL_MOUNTS.length; index++) {
    // In normal travel the spring force supports the tyre. A rigid ground
    // projection is reserved for a suspension that has reached its bump stop;
    // otherwise the solver would bypass the spring and hold the chassis up.
    if (finite(compression[index]) < MAX_BUMP_TRAVEL - 0.001) continue;
    const mount = VEHICLE_WHEEL_MOUNTS[index];
    const wheelCenterY = radius + 0.015 + MAX_BUMP_TRAVEL;
    // Find the lowest point on the tyre circle in the world vertical direction.
    contacts.push({
      x: mount.x,
      y: wheelCenterY - radius * localVerticalY / radialSupport,
      z: mount.z - radius * localVerticalZ / radialSupport
    });
  }
  return contacts;
}

export function resolveChassisTerrainContacts(car, world, dt, probes = car?._chassisGroundPoints || []) {
  const sample = typeof world?.surfaceHeightAt === 'function'
    ? world.surfaceHeightAt.bind(world)
    : typeof world?.heightAt === 'function' ? world.heightAt.bind(world) : null;
  if (!sample || !Array.isArray(probes) || !probes.length) {
    car.chassisContactStats = { contacts: 0, maxPenetration: 0, residualPenetration: 0 };
    return car.chassisContactStats;
  }

  const step = Math.max(0.001, Math.min(0.04, finite(dt, 1 / 60)));
  const mass = Math.max(500, finite(car?.spec?.mass, 1500));
  const inertia = suspensionInertia(mass, car?.suspensionSetup);
  const invMass = 1 / mass;
  let contacts = 0, maxPenetration = 0, residualPenetration = 0;

  // Project the chassis out of the triangulated ground with a small number of
  // sequential rigid-body corrections. Each contact can translate, pitch and
  // roll the chassis according to its effective mass and lever arm.
  let wheelContacts = 0;
  for (let iteration = 0; iteration < 3; iteration++) {
    let iterationContacts = 0;
    const contactPoints = [...probes, ...wheelGroundContactPoints(car)];
    for (let pointIndex = 0; pointIndex < contactPoints.length; pointIndex++) {
      const point = contactPoints[pointIndex];
      const isWheel = pointIndex >= probes.length;
      const transformed = transformVehiclePoint(car, point);
      const ground = sample(transformed.x, transformed.z, finite(car.yaw));
      if (!Number.isFinite(ground)) continue;
      const penetration = ground + (isWheel ? WHEEL_CONTACT_SKIN : CONTACT_SKIN) - transformed.y;
      if (penetration <= 0.002) continue;
      iterationContacts++;
      contacts++;
      if (isWheel) wheelContacts++;
      if (iteration === 0) maxPenetration = Math.max(maxPenetration, penetration);
      // The chassis angles are local X/Z rotations, so their contact Jacobians
      // use the probe's local longitudinal/lateral offsets.
      const pitchJacobian = -point.z, rollJacobian = point.x;
      const inverseEffectiveMass = invMass
        + pitchJacobian * pitchJacobian / inertia.pitch
        + rollJacobian * rollJacobian / inertia.roll;
      if (inverseEffectiveMass <= 0) continue;
      const lambda = penetration * 0.62 / inverseEffectiveMass;
      let moveY = lambda * invMass;
      let movePitch = pitchJacobian * lambda / inertia.pitch;
      let moveRoll = rollJacobian * lambda / inertia.roll;
      const scale = Math.min(
        1,
        0.045 / Math.max(0.045, Math.abs(moveY)),
        0.045 / Math.max(0.045, Math.abs(movePitch)),
        0.045 / Math.max(0.045, Math.abs(moveRoll))
      );
      moveY *= scale;
      movePitch *= scale;
      moveRoll *= scale;
      car.y += moveY;
      car.pitch = Math.max(-1.12, Math.min(1.12, car.pitch + movePitch));
      car.roll = Math.max(-0.96, Math.min(0.96, car.roll + moveRoll));

      const pointVerticalVelocity = finite(car.verticalVelocity)
        + pitchJacobian * finite(car.pitchVelocity)
        + rollJacobian * finite(car.rollVelocity);
      if (pointVerticalVelocity < 0) {
        const impulse = -pointVerticalVelocity / inverseEffectiveMass;
        car.verticalVelocity += impulse * invMass;
        car.pitchVelocity = finite(car.pitchVelocity) + pitchJacobian * impulse / inertia.pitch;
        car.rollVelocity = finite(car.rollVelocity) + rollJacobian * impulse / inertia.roll;
      }
    }
    if (!iterationContacts) break;
  }

  // Measure the remaining overlap after the final correction pass.
  const finalWheelPoints = wheelGroundContactPoints(car);
  const finalContactPoints = [...probes, ...finalWheelPoints];
  for (let pointIndex = 0; pointIndex < finalContactPoints.length; pointIndex++) {
    const point = finalContactPoints[pointIndex];
    const isWheel = pointIndex >= probes.length;
    const transformed = transformVehiclePoint(car, point);
    const ground = sample(transformed.x, transformed.z, finite(car.yaw));
    if (Number.isFinite(ground)) {
      residualPenetration = Math.max(residualPenetration, ground + (isWheel ? WHEEL_CONTACT_SKIN : CONTACT_SKIN) - transformed.y);
    }
  }
  car.chassisContactStats = {
    contacts,
    wheelContacts,
    maxPenetration,
    residualPenetration: Math.max(0, residualPenetration)
  };
  return car.chassisContactStats;
}

export const VEHICLE_SUSPENSION_CONSTANTS = Object.freeze({
  gravity: GRAVITY,
  wheelbaseHalf: WHEELBASE_HALF,
  trackHalf: TRACK_HALF,
  bodyMountY: BODY_MOUNT_Y,
  restWheelCenterY: REST_WHEEL_CENTER_Y,
  maxBumpTravel: MAX_BUMP_TRAVEL,
  maxDroopTravel: MAX_DROOP_TRAVEL,
  springRate: SPRING_RATE,
  springDampingRate: SPRING_DAMPING_RATE,
  maxSpringForceFactor: MAX_SPRING_FORCE_FACTOR,
  droopStopRate: DROOP_STOP_RATE,
  droopStopMaxFactor: DROOP_STOP_MAX_FACTOR,
  airVerticalDrag: AIR_VERTICAL_DRAG,
  contactSkin: CONTACT_SKIN
});
