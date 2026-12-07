// Compatibility entry point. All live vehicle dynamics now reside in vehicle-physics.js.
export {
  ackermannSteering,
  computeWheelNormalLoads,
  magicFormula,
  sampleVehicleRoadPlane,
  stepVehicleDynamics,
  VEHICLE_DYNAMICS_CONSTANTS
} from './vehicle-physics.js';
