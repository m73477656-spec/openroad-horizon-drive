import assert from 'node:assert/strict';
import { World, CHUNK_SIZE } from '../../../src/world/world.js';
import { Renderer } from '../../../src/rendering/renderer.js';
import { cameraFrustumBasis } from '../../../src/core/view-culling.js';

const cacheProbeCamera = { position: [1, 2, 3], target: [4, 5, 6], fov: Math.PI / 3 };
const cachedBasis = cameraFrustumBasis(cacheProbeCamera, 16 / 9);
assert.equal(cameraFrustumBasis(cacheProbeCamera, 16 / 9), cachedBasis, 'unchanged camera frustum basis should be reused');
cacheProbeCamera.target[0] += 0.01;
assert.notEqual(cameraFrustumBasis(cacheProbeCamera, 16 / 9), cachedBasis, 'camera movement must invalidate the cached frustum basis');

const gl = { deleteBuffer() {} };
const world = new World(gl);
const renderer = Object.create(Renderer.prototype);
let seed = 0x5eed1234;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 0x100000000;
};
const range = (min, max) => min + (max - min) * random();

try {
  world.environmentResult.fogFar = 1100;
  let cameraCases = 0;
  let chunkCases = 0;
  let visibleTerrainCases = 0;
  let visibleBuildingCases = 0;

  for (let sample = 0; sample < 240; sample++) {
    const position = [range(-2200, 2200), range(2, 180), range(-2200, 2200)];
    const yaw = range(-Math.PI, Math.PI);
    const pitch = range(-1.35, 1.35);
    const horizontal = Math.cos(pitch);
    const camera = {
      position,
      target: [
        position[0] + Math.sin(yaw) * horizontal * 100,
        position[1] + Math.sin(pitch) * 100,
        position[2] - Math.cos(yaw) * horizontal * 100
      ],
      fov: range(Math.PI / 5, Math.PI / 2.2)
    };
    const aspect = range(.65, 2.5);
    renderer.currentCamera = camera;
    renderer.currentFogFar = world.environmentResult.fogFar;
    renderer.width = aspect * 900;
    renderer.height = 900;
    world.setRenderView(camera, aspect);

    world.chunks.clear();
    world._staleChunks.clear();
    for (let i = 0; i < 120; i++) {
      const cx = Math.floor(range(-18, 19));
      const cz = Math.floor(range(-18, 19));
      const key = world.chunkKey(cx, cz);
      const center = [
        (cx + .5) * CHUNK_SIZE + range(-70, 70),
        range(-35, 260),
        (cz + .5) * CHUNK_SIZE + range(-70, 70)
      ];
      const radius = range(4, 150);
      const chunk = {
        terrain: {}, buildings: {}, buildingDetails: null,
        buildingBounds: { center, radius }, _stale: true,
        collisions: [], _gpuBytes: 0
      };
      world.chunks.set(key, chunk);
      world._staleChunks.set(key, chunk);
    }

    const terrainVisible = new Set(renderer.collectVisibleChunks(world).map(([key]) => key));
    const buildingsVisible = new Set(renderer.collectBuildingChunks(world).map(([key]) => key));
    for (const [key, chunk] of world.chunks) {
      const renderWouldDraw = terrainVisible.has(key) || buildingsVisible.has(key);
      const managerWouldRetain = world._isWithinRenderRetention(key, chunk);
      assert.equal(
        managerWouldRetain,
        renderWouldDraw,
        `retention/render mismatch at sample=${sample}, chunk=${key}, pitch=${pitch.toFixed(3)}, fov=${camera.fov.toFixed(3)}, aspect=${aspect.toFixed(3)}`
      );
      if (terrainVisible.has(key)) visibleTerrainCases++;
      if (buildingsVisible.has(key)) visibleBuildingCases++;
      chunkCases++;
    }
    cameraCases++;
  }

  // Explicitly verify a tall building above the horizon is not evicted when
  // its ground-level terrain chunk is outside the terrain frustum.
  const tallCamera = {
    position: [0, 8, 0], target: [0, 6, -100], fov: Math.PI / 3
  };
  renderer.currentCamera = tallCamera;
  renderer.currentFogFar = 1100;
  renderer.width = 1280; renderer.height = 720;
  world.environmentResult.fogFar = 1100;
  world.setRenderView(tallCamera, 1280 / 720);
  const tallKey = '0,-4';
  const tallChunk = {
    terrain: {}, buildings: {}, buildingDetails: null,
    buildingBounds: { center: [120, 170, -840], radius: 90 },
    collisions: [], _gpuBytes: 0, _stale: true
  };
  world.chunks.clear(); world._staleChunks.clear();
  world.chunks.set(tallKey, tallChunk); world._staleChunks.set(tallKey, tallChunk);
  assert.ok(renderer.collectBuildingChunks(world).some(([key]) => key === tallKey), 'renderer must see the tall building over the horizon');
  assert.equal(world._isWithinRenderRetention(tallKey, tallChunk), true, 'chunk manager must retain a tall building visible above the horizon');

  console.log('Visibility/retention parity smoke test passed:', {
    cameraCases, chunkCases, visibleTerrainCases, visibleBuildingCases,
    pitchRange: '±1.35 rad', aspectRange: '0.65–2.5',
    rendererAndRetentionSharePredicate: true
  });
} finally {
  world.dispose();
}
