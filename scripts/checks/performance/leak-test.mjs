import assert from 'node:assert/strict';
import { CARS } from '../../../src/vehicles/cars.js';
import { Car } from '../../../src/vehicles/car.js';
import { visualCache, visualFor, copyVehicleState } from '../../../src/vehicles/vehicle-cache.js';
import { World, MAPS } from '../../../src/world/world.js';
import { TextureBank } from '../../../src/rendering/textures.js';

let bufferId = 0;
let textureId = 0;
const gl = {
  STATIC_DRAW: 35044, DYNAMIC_DRAW: 35048, ARRAY_BUFFER: 34962,
  TEXTURE_2D: 3553, RGBA: 6408, UNSIGNED_BYTE: 5121,
  TEXTURE_MIN_FILTER: 10241, TEXTURE_MAG_FILTER: 10240,
  TEXTURE_WRAP_S: 10242, TEXTURE_WRAP_T: 10243,
  LINEAR: 9729, LINEAR_MIPMAP_LINEAR: 9987, REPEAT: 10497,
  createBuffer: () => ({ bufferId: ++bufferId }),
  bindBuffer() {}, bufferData() {}, deleteBuffer() {},
  createTexture: () => ({ textureId: ++textureId }),
  bindTexture() {}, texImage2D() {}, texParameteri() {}, generateMipmap() {}, deleteTexture() {}
};

const renderer = { textureBank: new TextureBank(gl) };
const world = new World(gl);
const initialSpawn = world.spawnPoint();
world.update(initialSpawn.x, initialSpawn.z);
assert.equal(world.chunks.size, 81, 'initial world must stabilize to 81 streamed sectors');

let selected = new Car(CARS[0], visualFor(gl, CARS[0]), initialSpawn.x, initialSpawn.z);
// Warm the real application visual cache with the complete 70-car catalog;
// subsequent garage cycles must reuse these exact cached GPU mesh records.
for (const spec of CARS) visualFor(gl, spec);
assert.equal(visualCache.size, 70, 'visual cache should contain one entry per catalog vehicle');
const textureCount = renderer.textureBank.uniqueItems.length;
assert.ok(textureCount > 0, 'texture bank must contain shared photo texture resources');

if (global.gc) global.gc();
const rssBefore = process.memoryUsage().rss;
const heapBefore = process.memoryUsage().heapUsed;
const memorySamples = [];
for (let cycle = 0; cycle < 100; cycle++) {
  const nextMap = MAPS[(cycle + 1) % MAPS.length];
  world.setMap(nextMap.id);

  const spec = CARS[(cycle * 17) % CARS.length];
  selected.wheelSpin += .05;
  selected.speedKmh = 80 + cycle % 120;
  selected.wheelCompression = [cycle * .001, .02, .03, .04];
  selected.wheelSurfaceHeights = [1, 2, 3, 4];
  const next = copyVehicleState(new Car(spec, visualFor(gl, spec), selected.x, selected.z), selected);
  assert.equal(next.speedKmh, selected.speedKmh, 'car selection must preserve speed');
  assert.equal(next.wheelSpin, selected.wheelSpin, 'car selection must preserve wheel rotation');
  assert.deepEqual(next.wheelCompression, selected.wheelCompression, 'car selection must preserve all suspension values');
  assert.deepEqual(next.wheelSurfaceHeights, selected.wheelSurfaceHeights, 'car selection must preserve all wheel surface samples');
  selected = next;

  assert.ok(visualCache.size <= 70, `visual cache must remain bounded, got ${visualCache.size}`);
  assert.equal(renderer.textureBank.uniqueItems.length, textureCount, 'texture resources must not grow during map/car selection');
  if ((cycle + 1) % 20 === 0) {
    if (global.gc) global.gc();
    memorySamples.push(process.memoryUsage().rss);
  }
}

// Re-stabilize after the 100 map switches and ensure old collision records do
// not survive the final map transition.
world.setMap(MAPS[0].id);
const finalSpawn = world.spawnPoint();
world.update(finalSpawn.x, finalSpawn.z);
assert.equal(world.chunks.size, 81, 'world must return to exactly 81 active sectors after map switching');
assert.equal(world.collisionChunkKeys.size, world.chunks.size, 'every active chunk must have one collision-index record set');

const activeCollisionObjects = new Set();
for (const chunk of world.chunks.values()) for (const obstacle of chunk.collisions || []) activeCollisionObjects.add(obstacle);
let indexedCollisionCount = 0;
for (const bucket of world.collisionGrid.values()) {
  for (const record of bucket) {
    indexedCollisionCount++;
    assert.ok(activeCollisionObjects.has(record.obstacle), 'collision index must not retain an object from an evicted chunk');
  }
}
assert.equal(indexedCollisionCount, activeCollisionObjects.size, 'collision-grid records must exactly match active chunk colliders');
assert.equal(visualCache.size, 70, 'visual cache should remain exactly bounded by the 70-car catalog');
assert.equal(renderer.textureBank.uniqueItems.length, textureCount, 'texture bank uniqueItems must stay constant');

if (global.gc) global.gc();
const rssAfter = process.memoryUsage().rss;
const heapAfter = process.memoryUsage().heapUsed;
const sampleRange = Math.max(...memorySamples) - Math.min(...memorySamples);
assert.ok(sampleRange < 48 * 1024 * 1024, `RSS must plateau during 100 selection cycles, sample range was ${(sampleRange / 1048576).toFixed(1)} MiB`);
assert.ok(rssAfter - rssBefore < 96 * 1024 * 1024, `RSS must not grow linearly across 100 cycles, grew ${((rssAfter - rssBefore) / 1048576).toFixed(1)} MiB`);

const report = {
  cycles: 100,
  visualCache: visualCache.size,
  chunks: world.chunks.size,
  activeCollisions: activeCollisionObjects.size,
  indexedCollisions: indexedCollisionCount,
  collisionBuckets: world.collisionGrid.size,
  textureResources: renderer.textureBank.uniqueItems.length,
  rssDeltaMiB: +((rssAfter - rssBefore) / 1048576).toFixed(1),
  rssSampleRangeMiB: +(sampleRange / 1048576).toFixed(1),
  heapDeltaMiB: +((heapAfter - heapBefore) / 1048576).toFixed(1)
};
world.dispose();
renderer.textureBank.dispose();
console.log('Leak test passed:', report);
