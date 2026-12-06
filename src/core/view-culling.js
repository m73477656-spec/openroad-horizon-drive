// Shared view tests used by both rendering and chunk residency. Keeping these
// predicates in one module prevents a chunk from being evicted by a simpler
// approximation while the renderer still considers it visible.

function normalize3(x, y, z) {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

const frustumBasisCache = new WeakMap();

export function cameraFrustumBasis(camera, aspect = 1) {
  const position = camera?.position || [0, 0, 0];
  const target = camera?.target || [0, 0, -1];
  const fov = Number.isFinite(camera?.fov) && camera.fov > 0 ? camera.fov : Math.PI / 3.15;
  const aspectValue = Math.max(.01, Number(aspect) || 1);
  const cached = camera && typeof camera === 'object' ? frustumBasisCache.get(camera) : null;
  if (cached
    && cached.positionX === position[0] && cached.positionY === position[1] && cached.positionZ === position[2]
    && cached.targetX === target[0] && cached.targetY === target[1] && cached.targetZ === target[2]
    && cached.fov === fov && cached.aspect === aspectValue) return cached.basis;

  const forward = normalize3(
    target[0] - position[0],
    target[1] - position[1],
    target[2] - position[2]
  );

  // Match the renderer's horizontal camera-right vector. When looking almost
  // vertically, use a stable world-right axis rather than a zero-length basis.
  let right = [-forward[2], 0, forward[0]];
  const rightLength = Math.hypot(...right);
  right = rightLength > 1e-6
    ? right.map(value => value / rightLength)
    : [1, 0, 0];

  const up = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0]
  ];
  const tanVertical = Math.tan(fov * 0.5);
  const basis = {
    position,
    forward,
    right,
    up,
    tanVertical,
    tanHorizontal: tanVertical * aspectValue
  };
  if (camera && typeof camera === 'object') frustumBasisCache.set(camera, {
    positionX: position[0], positionY: position[1], positionZ: position[2],
    targetX: target[0], targetY: target[1], targetZ: target[2],
    fov, aspect: aspectValue, basis
  });
  return basis;
}

export function isTerrainChunkInView(camera, aspect, far, chunkX, chunkZ, radius = 170, extra = 0, chunkSize = 240) {
  if (!camera) return true;
  const position = camera.position || [0, 0, 0];
  let fx = (camera.target?.[0] ?? position[0]) - position[0];
  const targetZ = camera.target?.[2] ?? (position[2] - 1);
  let fz = targetZ - position[2];
  const forwardLength = Math.hypot(fx, fz) || 1;
  fx /= forwardLength;
  fz /= forwardLength;
  const rx = -fz, rz = fx;
  const cx = (chunkX + .5) * chunkSize;
  const cz = (chunkZ + .5) * chunkSize;
  const dx = cx - position[0], dz = cz - position[2];
  const visibleFar = Math.max(1, Number(far) || 1);
  const farSq = visibleFar * visibleFar;
  const expandedRadius = radius + extra;
  if (dx * dx + dz * dz > farSq) return false;
  const forward = dx * fx + dz * fz;
  if (forward < -expandedRadius - 150) return false;
  const side = Math.abs(dx * rx + dz * rz);
  const basis = cameraFrustumBasis(camera, aspect);
  const halfWidth = Math.max(expandedRadius, Math.max(0, forward) * basis.tanHorizontal * 1.4 + expandedRadius);
  return side <= halfWidth;
}

export function isSphereInView(bounds, camera, aspect, far, fallbackCenter = null, fallbackRadius = 0, extra = 0) {
  if (!camera) return true;
  const basis = cameraFrustumBasis(camera, aspect);
  const center = bounds?.center || fallbackCenter;
  const radiusValue = bounds?.radius;
  const radius = Number.isFinite(radiusValue) ? Math.max(0, radiusValue) : Math.max(0, fallbackRadius);
  if (!center || center.length < 3) return false;
  const dx = center[0] - basis.position[0];
  const dy = center[1] - basis.position[1];
  const dz = center[2] - basis.position[2];
  const forward = dx * basis.forward[0] + dy * basis.forward[1] + dz * basis.forward[2];
  const visibleFar = Math.max(1, Number(far) || 1) + extra;
  if (forward < -radius || forward > visibleFar + radius) return false;
  const depth = Math.max(0, forward);
  const side = Math.abs(dx * basis.right[0] + dy * basis.right[1] + dz * basis.right[2]);
  const vertical = Math.abs(dx * basis.up[0] + dy * basis.up[1] + dz * basis.up[2]);
  return side <= depth * basis.tanHorizontal * 1.4 + radius
    && vertical <= depth * basis.tanVertical * 1.4 + radius;
}
