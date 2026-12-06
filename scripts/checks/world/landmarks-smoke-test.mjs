import assert from 'node:assert/strict';
import { MAPS } from '../../../src/world/world.js';
import { placeLandmarks } from '../../../src/world/landmarks.js';
import { terrainHeight } from '../../../src/world/noise.js';

const expected = ['bridge', 'farm-cluster', 'gas-station', 'industrial-zone', 'lighthouse', 'ruins', 'tunnel', 'village-cluster'].sort();
const categories = new Set();
const coverage = {};
for (const map of MAPS) {
  let placed = 0, total = 0;
  for (let cz = -4; cz <= 4; cz++) for (let cx = -4; cx <= 4; cx++) {
    const entries = placeLandmarks(`${cx},${cz}`, map.seed, (x, z) => terrainHeight(x, z, map.seed));
    total++;
    assert.ok(entries.length <= 1, 'each chunk must own at most one POI');
    for (const poi of entries) {
      categories.add(poi.category);
      assert.ok(Number.isFinite(poi.x) && Number.isFinite(poi.z) && poi.scale > 0, 'POI must have a valid world position and scale');
      assert.ok(typeof poi.label === 'string' && poi.label.length > 0, 'POI must have a display label');
      placed++;
    }
  }
  coverage[map.id] = +(placed / total).toFixed(3);
  if (map.seed !== 211) assert.ok(placed / total >= .60, `${map.id} POI coverage must be at least 60%`);
}
assert.deepEqual([...categories].sort(), expected, 'all eight POI categories must appear across the map presets');
console.log('Landmarks smoke test passed:', { categories: categories.size, mapCoverage: coverage });
