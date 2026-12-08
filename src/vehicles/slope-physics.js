// Compatibility facade. Live dynamics are implemented by the fixed-step vehicle solver.
import {
  ackermannSteering as sourceAckermannSteering,
  magicFormula as sourceMagicFormula,
  sampleVehicleRoadPlane as sourceSampleVehicleRoadPlane,
  stepVehicleDynamics as sourceStepVehicleDynamics,
  VEHICLE_DYNAMICS_CONSTANTS as sourceVehicleDynamicsConstants
} from './vehicle-physics.js';

export const VEHICLE_CONTACT_HALF_LENGTH = 1.43;
export const VEHICLE_CONTACT_HALF_WIDTH = 0.86;
export const ackermannSteering = sourceAckermannSteering;
export const magicFormula = sourceMagicFormula;
export const sampleVehicleRoadPlane = sourceSampleVehicleRoadPlane;
export const stepVehicleDynamics = sourceStepVehicleDynamics;
export const VEHICLE_DYNAMICS_CONSTANTS = sourceVehicleDynamicsConstants;
