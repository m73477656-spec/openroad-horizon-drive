import assert from 'node:assert/strict';
import { generateChunkData, CHUNK_GEOMETRY_BUDGET_BYTES, CHUNK_SIZE, MAPS, World } from '../../../src/world/world.js';

const maps=MAPS.filter(map=>[0,211,223,239].includes(map.seed));
const mib=bytes=>(bytes/1024/1024).toFixed(2);
const reports=[];
const meshBytes=chunk=>{
 let bytes=0;
 for(const name of ['terrain','road','props','trunks','rocks','buildings','buildingDetails','structures','water']){
  const mesh=chunk[name];if(!mesh)continue;
  for(const field of ['position','normal','color','uv','material'])bytes+=mesh[field]?.byteLength||0;
 }
 return bytes;
};

for(const map of maps){
 const world=new World({deleteBuffer(){}});
 world.map=map;world.mapSeed=map.seed;world.environmentResult.fogFar=1000;
 // Simulate a straight 200 km/h drive across seven chunk boundaries. The active
 // 9x9 ring is centred on sector 7; all sectors visited in the previous six
 // rings are candidate stale residents, but only those still inside the exact
 // renderer far envelope are counted against GPU memory.
 const centerX=7,centerZ=0,playerX=(centerX+.5)*CHUNK_SIZE,playerZ=(centerZ+.5)*CHUNK_SIZE;
 world.center=[centerX,centerZ];world.streamPosition=[playerX,playerZ];world.streamYaw=Math.PI/2;
 let activeBytes=0,staleBytes=0,maxChunkBytes=0,lodBytes=[0,0,0,0],activeChunks=0,retainedChunks=0;
 for(let dz=-4;dz<=4;dz++)for(let dx=-4;dx<=4;dx++){
  const cx=centerX+dx,cz=centerZ+dz,key=`${cx},${cz}`;
  const distance=Math.hypot((cx+.5)*CHUNK_SIZE-playerX,(cz+.5)*CHUNK_SIZE-playerZ)/CHUNK_SIZE;
  const lod=distance<=1.5?0:distance<=2.8?1:distance<=3.8?2:3;
  let chunk=generateChunkData(cx,cz,map.seed,lod);const bytes=meshBytes(chunk);
  if(lod>0)assert.ok(!(chunk.collisions||[]).some(item=>item.type==='billboard'),`${map.name} LOD ${lod}: omitted billboard meshes must not leave invisible colliders`);
  if(lod>0&&map.seed===223)assert.ok((chunk.collisions||[]).some(item=>item.type==='silo')?(chunk.buildings?.count||0)>0:true,'far LOD farm silos must be represented in the simplified building mesh');
  activeBytes+=bytes;lodBytes[lod]+=bytes;maxChunkBytes=Math.max(maxChunkBytes,bytes);activeChunks++;chunk=null;
 }
 // Union of all 9x9 windows visited while moving east from sectors 0 through 7.
 // At the final position, old sector columns -4 through 2 are stale candidates.
 for(let cx=-4;cx<=2;cx++)for(let cz=-4;cz<=4;cz++){
  const key=`${cx},${cz}`;
  // Skip sectors whose terrain and a conservative 1.1-chunk building sphere
  // are both outside the current camera frustum; their actual building bounds
  // cannot expand farther than this because placements are chunk-owned.
  const conservative={buildingBounds:{center:[(cx+.5)*CHUNK_SIZE,40,(cz+.5)*CHUNK_SIZE],radius:CHUNK_SIZE*1.1}};
  if(!world._isWithinRenderRetention(key,conservative))continue;
  let stale=generateChunkData(cx,cz,map.seed,3);const bytes=meshBytes(stale);
  if(world._isWithinRenderRetention(key,stale)){staleBytes+=bytes;retainedChunks++;}
  stale=null;
 }
 assert.equal(activeChunks,81,`${map.name}: active ring must contain 81 sectors`);
 assert.ok(activeBytes<=CHUNK_GEOMETRY_BUDGET_BYTES,`${map.name}: ${mib(activeBytes)} MiB active grid exceeds ${mib(CHUNK_GEOMETRY_BUDGET_BYTES)} MiB`);
 assert.ok(activeBytes+staleBytes<=CHUNK_GEOMETRY_BUDGET_BYTES,`${map.name}: active grid + ${retainedChunks} still-renderable stale sectors (${mib(activeBytes+staleBytes)} MiB) exceeds ${mib(CHUNK_GEOMETRY_BUDGET_BYTES)} MiB`);
 reports.push({map:map.name,activeChunks,activeMiB:mib(activeBytes),retainedStaleChunks:retainedChunks,retainedStaleMiB:mib(staleBytes),handoffMiB:mib(activeBytes+staleBytes),maxChunkMiB:mib(maxChunkBytes),lod0MiB:mib(lodBytes[0]),lod1MiB:mib(lodBytes[1]),lod2MiB:mib(lodBytes[2]),lod3MiB:mib(lodBytes[3])});
 world.dispose();
}
global.gc?.();
 console.log('Chunk geometry budget smoke test passed:',{budgetMiB:mib(CHUNK_GEOMETRY_BUDGET_BYTES),maps:reports});
