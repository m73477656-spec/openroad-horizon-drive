// Compatibility entry point. All live vehicle dynamics now reside in vehicle-physics.js.
export const VEHICLE_CONTACT_HALF_LENGTH = 1.43;
export const VEHICLE_CONTACT_HALF_WIDTH = 0.86;
export {
  ackermannSteering,
  computeWheelNormalLoads,
  magicFormula,
  sampleVehicleRoadPlane,
  stepVehicleDynamics,
  VEHICLE_DYNAMICS_CONSTANTS
} from './vehicle-physics.js';
