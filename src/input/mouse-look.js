import { clamp } from '../core/math.js';

const YAW_RATE = .0037;
const PITCH_RATE = .0027;

// Mouse-look follows the same convention in every camera: dragging right
// turns the view to the right. In chase view this means orbiting the camera
// around the car's left side so its view direction rotates right.
export function applyMouseLookDelta(state, deltaX, deltaY, sensitivity = 1) {
  const dx = Number.isFinite(deltaX) ? deltaX : 0;
  const dy = Number.isFinite(deltaY) ? deltaY : 0;
  const scale = clamp(Number.isFinite(Number(sensitivity)) ? Number(sensitivity) : 1, .25, 2.5);

  if (state.cameraMode === 0) {
    return {
      ...state,
      orbitYaw: (state.orbitYaw || 0) + dx * YAW_RATE * scale,
      orbitPitch: clamp((state.orbitPitch ?? .22) + dy * PITCH_RATE * scale, -.14, .88)
    };
  }

  const yawLimit = state.cameraMode === 1 ? Math.PI / 2 : Math.PI / 3;
  const pitchLimit = state.cameraMode === 1 ? Math.PI / 4 : Math.PI / 6;
  return {
    ...state,
    freeLookYaw: clamp((state.freeLookYaw || 0) + dx * YAW_RATE * scale, -yawLimit, yawLimit),
    freeLookPitch: clamp((state.freeLookPitch || 0) - dy * PITCH_RATE * scale, -pitchLimit, pitchLimit)
  };
}
