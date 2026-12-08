const GEAR_RATIOS = Object.freeze([3.18, 2.19, 1.61, 1.26, 0.98, 0.76]);
const ENGINE_TORQUE_MULTIPLIER = 1.18;
const ENGINE_BRAKE_FACTOR = 0.012;
const BOOST_TORQUE_FACTOR = 0.42;
const BOOST_DRAIN_PER_SECOND = 28;
const UPSHIFT_DURATION = 0.12;
const DOWNSHIFT_DURATION = 0.10;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

export function createPowertrainTuning(spec = {}, wheelRadius = 0.36) {
  const powerW = Math.max(35_000, finite(spec.power, 500) * 745.7);
  const electric = /electric|электр/i.test(String(spec.design || '') + ' ' + String(spec.type || ''));
  const redlineRPM = electric ? 16_000 : 7_200;
  const peakRPM = electric ? 7_000 : 5_500;
  const peakTorque = powerW / (peakRPM * Math.PI * 2 / 60) * (electric ? 1.08 : 1.12) * ENGINE_TORQUE_MULTIPLIER;
  const radius = clamp(finite(wheelRadius, 0.36), 0.30, 0.42);
  const topSpeed = clamp(finite(spec.topSpeed, 280) / 3.6, 40, 125);
  const finalDrive = clamp(
    (redlineRPM * Math.PI * 2 / 60) /
      (Math.max(1, topSpeed / radius) * GEAR_RATIOS[GEAR_RATIOS.length - 1]),
    2.0,
    electric ? 8.5 : 5.8
  );
  const design = String(spec.design || spec.type || '').toLowerCase();
  const downforceArea = /track|hyper|prototype|wedge|race|трек|гипер/.test(design) ? 0.88 : 0.52;
  const dragArea = clamp(
    2 * powerW * 0.86 / (1.225 * topSpeed ** 3),
    0.38,
    1.85
  );
  return {
    powerW,
    peakTorque,
    peakRPM,
    redlineRPM,
    idleRPM: electric ? 0 : 850,
    electric,
    finalDrive,
    dragArea,
    downforceArea,
    wheelRadius: radius,
    mass: Math.max(650, finite(spec.mass, 1500)),
    handling: clamp(finite(spec.handling, 8.5) / 8.5, 0.72, 1.25)
  };
}

export function engineTorqueAtRPM(tuning, rpm) {
  const value = Math.max(0, finite(rpm));
  if (tuning.electric) {
    const fade = clamp((value - tuning.peakRPM) / Math.max(1, tuning.redlineRPM - tuning.peakRPM), 0, 1);
    return tuning.peakTorque * (1 - 0.78 * fade);
  }
  const normalized = clamp(value / tuning.peakRPM, 0.12, 1.3);
  let curve = 0.70 + 0.30 * Math.sin(Math.min(1, normalized) * Math.PI * 0.5);
  if (normalized > 1) curve *= clamp(1 - (normalized - 1) * 0.62, 0.72, 1);
  return tuning.peakTorque * curve;
}

export function ratioForGear(tuning, gear, reversing = false) {
  if (reversing) return -2.85;
  if (tuning.electric) return GEAR_RATIOS[GEAR_RATIOS.length - 1];
  const index = clamp(Math.floor(finite(gear, 1)) - 1, 0, GEAR_RATIOS.length - 1);
  return GEAR_RATIOS[index];
}

export function shiftAutomaticGear(car, tuning, speed, engineRPM, reversing, dt) {
  if (reversing) {
    car.gear = -1;
    car._shiftTimer = Math.max(0, finite(car._shiftTimer) - dt);
    return;
  }
  if (car.gear < 1 || car.gear > GEAR_RATIOS.length) car.gear = 1;
  if (tuning.electric) {
    car.gear = 1;
    car._shiftTimer = 0;
    return;
  }
  car._shiftTimer = Math.max(0, finite(car._shiftTimer) - dt);
  if (car._shiftTimer > 0) return;
  if (engineRPM > tuning.redlineRPM * 0.94 && car.gear < GEAR_RATIOS.length && speed > 5) {
    car.gear++;
    car._shiftTimer = UPSHIFT_DURATION;
  } else if (engineRPM < tuning.peakRPM * 0.43 && car.gear > 1 && speed < 55) {
    car.gear--;
    car._shiftTimer = DOWNSHIFT_DURATION;
  }
}

export function drivenWheelShares(layout) {
  const drive = String(layout || 'RWD').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (drive.includes('AWD') || drive.includes('4WD') || drive.includes('4X4')) return [0.25, 0.25, 0.25, 0.25];
  if (drive === 'FWD' || drive.includes('FRONT')) return [0, 0, 0.5, 0.5];
  return [0.5, 0.5, 0, 0];
}

export const POWERTRAIN_CONSTANTS = Object.freeze({
  gearRatios: GEAR_RATIOS,
  combustionEfficiency: 0.88,
  reverseRatio: -2.85,
  engineTorqueMultiplier: ENGINE_TORQUE_MULTIPLIER,
  engineBrakeFactor: ENGINE_BRAKE_FACTOR,
  boostTorqueFactor: BOOST_TORQUE_FACTOR,
  boostDrainPerSecond: BOOST_DRAIN_PER_SECOND,
  boostDurationSeconds: 100 / BOOST_DRAIN_PER_SECOND,
  upshiftDuration: UPSHIFT_DURATION,
  downshiftDuration: DOWNSHIFT_DURATION
});
