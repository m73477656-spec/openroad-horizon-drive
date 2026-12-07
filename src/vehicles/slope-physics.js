// Compatibility entry point. All live vehicle dynamics now reside in vehicle-physics.js.
import {
  ackermannSteering as sourceAckermannSteering,
  computeWheelNormalLoads as sourceComputeWheelNormalLoads,
  magicFormula as sourceMagicFormula,
  sampleVehicleRoadPlane as sourceSampleVehicleRoadPlane,
  stepVehicleDynamics as sourceStepVehicleDynamics,
  VEHICLE_DYNAMICS_CONSTANTS as sourceVehicleDynamicsConstants
} from './vehicle-physics.js';

export const VEHICLE_CONTACT_HALF_LENGTH = 1.43;
export const VEHICLE_CONTACT_HALF_WIDTH = 0.86;
export const ackermannSteering = sourceAckermannSteering;
export const computeWheelNormalLoads = sourceComputeWheelNormalLoads;
export const magicFormula = sourceMagicFormula;
export const sampleVehicleRoadPlane = sourceSampleVehicleRoadPlane;
export const stepVehicleDynamics = sourceStepVehicleDynamics;
export const VEHICLE_DYNAMICS_CONSTANTS = sourceVehicleDynamicsConstants;
