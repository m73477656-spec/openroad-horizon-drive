import assert from 'node:assert/strict';
import { MAPS } from '../../../src/world/world.js';
import { biomeAt, terrainHeight, riverInfoAt, lakeInfoAt, waterFeatureAt } from '../../../src/world/noise.js';

const seed = MAPS[0].seed;
let river = null;
for (let x = -400; x <= 400; x += 4) {
  const probe = riverInfoAt(x, 0, seed);
  const water = waterFeatureAt(x, probe.centerZ, seed);
  if (water?.type === 'river') { river = { x, z: probe.centerZ, water, probe: riverInfoAt(x, probe.centerZ, seed) }; break; }
}
assert.ok(river, 'a deterministic river channel must expose a water surface');
assert.ok(river.water.width >= 4 && river.water.width <= 12, 'river width must be 4–12 m');
assert.ok(river.probe.carve > 1.49 && river.probe.carve <= 1.5, 'river bed must be carved by about 1.5 m');
assert.ok(Math.abs(river.water.level - terrainHeight(river.x, river.z, seed) - 1.2) < .08, 'river surface must sit about 1.2 m above its carved bed');

const lake = lakeInfoAt(-3022, 5455, seed);
const lakeWater = waterFeatureAt(-3022, 5455, seed);
assert.ok(lake && lake.depth >= 3 && lake.depth <= 5, 'lake basin must be 3–5 m deep');
assert.equal(lakeWater?.type, 'lake', 'lake must expose a local water plane');
assert.ok(Math.abs(lakeWater.level - terrainHeight(-3022, 5455, seed) - 1) < .12, 'lake surface must sit about 1 m above its basin floor');

let alpinePeak = -Infinity;
for (let z = -3000; z <= 3000; z += 80) for (let x = -3000; x <= 3000; x += 80) {
  if (biomeAt(x, z, seed) === 'alpine') alpinePeak = Math.max(alpinePeak, terrainHeight(x, z, seed));
}
assert.ok(alpinePeak > 40, `alpine relief must exceed 40 m; observed ${alpinePeak.toFixed(1)} m`);
console.log('Terrain features smoke test passed:', { riverWidthM: +river.water.width.toFixed(2), lakeDepthM: +lake.depth.toFixed(2), alpinePeakM: +alpinePeak.toFixed(1) });
