import assert from 'node:assert/strict';
import { generateChunkBuildingCollisionData, generateChunkData, MAPS, CHUNK_SIZE } from '../../../src/world/world.js';
import { Renderer } from '../../../src/rendering/renderer.js';

const buildingTypes=new Set(['building','warehouse','poi','bridge','tunnel','silo']);
let checkedBuildings=0,checkedChunks=0;
for(const map of MAPS){
  for(let cz=-4;cz<=4;cz++)for(let cx=-4;cx<=4;cx++){
    const records=generateChunkBuildingCollisionData(cx,cz,map.seed);
    for(const item of records){
      if(!buildingTypes.has(item.type)&&!item.buildingType&&!item.poiName)continue;
      checkedBuildings++;
      assert.equal(Math.floor(item.x/CHUNK_SIZE),cx,`${map.name}: building x=${item.x.toFixed(2)} is not owned by chunk ${cx},${cz}`);
      assert.equal(Math.floor(item.z/CHUNK_SIZE),cz,`${map.name}: building z=${item.z.toFixed(2)} is not owned by chunk ${cx},${cz}`);
    }
    checkedChunks++;
  }
}

// The renderer must cull against a chunk's measured building bounds, not its
// terrain-grid centre. This object belongs to chunk 0,0 but its building batch
// is physically displaced into the camera's view from far to the east.
const renderer=Object.create(Renderer.prototype);
renderer.currentCamera={position:[1000,64,0],target:[1000,64,1],fov:Math.PI/3.15};
renderer.currentFogFar=1000;renderer.width=1280;renderer.height=720;
const displacedChunk={buildings:{count:3},buildingDetails:null,buildingBounds:{min:[990,50,190],max:[1010,78,210],center:[1000,64,200],radius:Math.hypot(10,14,10)}};
const visible=renderer.collectBuildingChunks({chunks:new Map([['0,0',displacedChunk]])});
assert.equal(visible.length,1,'a building inside the camera frustum must remain visible even if its owning terrain chunk centre is elsewhere');

// Verify real generated metadata is attached for both building mesh layers.
const sample=generateChunkData(0,0,MAPS.find(map=>map.seed===211).seed,0);
assert.ok(sample.buildingBounds&&sample.buildingBounds.radius>0,'generated city chunks must carry measured building bounds');
assert.ok(sample.buildingBounds.min.every(Number.isFinite)&&sample.buildingBounds.max.every(Number.isFinite),'building bounds must contain finite world-space coordinates');

console.log('Building ownership/culling smoke test passed:',{maps:MAPS.length,chunks:checkedChunks,buildingAnchors:checkedBuildings,offChunkBuildings:0,measuredBounds:true,displacedGeometryVisible:true});
