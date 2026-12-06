import { generateChunkData, MAPS } from '../../../src/world/world.js';

const fields = ['terrain','road','props','trunks','rocks','buildings','buildingDetails','structures','water'];
// Warm one throwaway sector to remove first-call JIT and module-init noise.
generateChunkData(-99, -99, MAPS[0].seed);
const start = performance.now();
let vertices = 0;
let collisions = 0;
for (let cz = -8; cz <= -4; cz++) {
  for (let cx = 10; cx <= 14; cx++) {
    const chunk = generateChunkData(cx, cz, MAPS[0].seed);
    vertices += fields.reduce((sum, name) => sum + (chunk[name]?.position?.length || 0), 0);
    collisions += chunk.collisions.length;
  }
}
process.stdout.write(JSON.stringify({ elapsedMs: performance.now() - start, vertices, collisions }) + '\n');
