import assert from 'node:assert/strict';
import { World, CHUNK_SIZE } from '../../../src/world/world.js';
import { Renderer } from '../../../src/rendering/renderer.js';

const gl={deleteBuffer(){}};
const world=new World(gl);
world.progressive=true;world.workerEnabled=false;
const makeChunk=()=>({collisions:[],props:{count:1},trunks:{count:1},terrain:null,road:null,rocks:null,buildings:null,buildingDetails:null,structures:null,water:null});
const commitDesired=()=>{
 for(const key of world.desiredChunks){
  if(world.chunks.has(key))continue;
  const chunk=makeChunk();world.chunks.set(key,chunk);world._addCollisionChunk(key,chunk);
 }
 // Simulate the following animation frames while the bounded cleanup queue drains.
 for(let frame=0;frame<16&&world._flushStaleChunks()>0;frame++){}
};
const cameraAt=(x,z,yaw)=>({
 position:[x-Math.sin(yaw)*12,6,z+Math.cos(yaw)*12],
 target:[x+Math.sin(yaw)*2,1.12,z-Math.cos(yaw)*2],
 fov:Math.PI/3.15
});
const updateWithView=(x,z,yaw,speed)=>world.update(x,z,yaw,speed,cameraAt(x,z,yaw),16/9);
try{
 const spawn=world.spawnPoint();assert.equal(world.environment().fogFar,1000,'clear-weather atmosphere must fade the enlarged streaming ring over 1 km');updateWithView(spawn.x,spawn.z,0,250);
 assert.equal(world.isReady,false,'startup must wait until the complete near 3x3 ring is committed');
 assert.equal(world.pendingJobs[0].key,world.chunkKey(world.center[0],world.center[1]),'the current sector must be generated first');
 assert.equal(world.pendingJobs[1].cz,world.center[1]-1,'the road-ahead sector must be prioritized for the default northbound heading');
 commitDesired();
 assert.equal(world.isReady,true,'startup becomes ready only after all nine near sectors are committed');
 assert.equal(world.streamRadius,4,'stream ring must have radius four chunks');
 assert.equal(world.desiredChunks.size,81,'the active stream ring must contain 81 desired chunks');
 assert.equal(world.chunks.size,81,'initial ring must commit all 81 chunks');
 const checkNearRing=()=>{
  const cx=world.center[0],cz=world.center[1];
  for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
   const key=world.chunkKey(cx+dx,cz+dz),chunk=world.chunks.get(key);
   assert.ok(chunk&&!chunk._stale,`near 3x3 sector ${key} must remain committed`);
   assert.ok((chunk.props?.count||0)>0||(chunk.trunks?.count||0)>0,`near sector ${key} must contain foliage/trunk geometry`);
  }
 };
 checkNearRing();
 // Exercise the 200 km/h / 30 s trajectory through seven chunk boundaries.
 const transitions=Math.ceil((200/3.6*30)/CHUNK_SIZE);
 for(let step=1;step<=transitions;step++){
  updateWithView(spawn.x+step*CHUNK_SIZE,spawn.z,Math.PI/2,200);
  // Before the first replacement is committed, old chunks must remain resident.
  assert.ok([...world._staleChunks.keys()].every(key=>world.chunks.has(key)),'eviction must wait for replacement commit');
  commitDesired();checkNearRing();
  assert.equal(world.desiredChunks.size,81,'active ring must remain 9x9 while driving');
  const rendererNow=Object.create(Renderer.prototype);rendererNow.currentCamera=cameraAt(spawn.x+step*CHUNK_SIZE,spawn.z,Math.PI/2);rendererNow.currentFogFar=1000;rendererNow.width=1280;rendererNow.height=720;
  const terrainNow=new Set(rendererNow.collectVisibleChunks(world).map(([key])=>key));
  const buildingsNow=new Set(rendererNow.collectBuildingChunks(world).map(([key])=>key));
  for(const [key,chunk] of world.chunks){
   if(!world.desiredChunks.has(key))assert.ok(terrainNow.has(key)||buildingsNow.has(key),`stale sector ${key} may remain only while the renderer can still show it`);
  }
 }
 assert.equal(world._staleChunks.size,0,'departed sectors behind the forward camera must be released instead of being held in a radial 1.7km disk');
 // A stale sector must still be retained when free-look turns the camera back
 // toward it, then released again as soon as it leaves the actual render frustum.
 const cameraX=(world.center[0]+.5)*CHUNK_SIZE,cameraZ=(world.center[1]+.5)*CHUNK_SIZE,staleCx=world.center[0]-4,staleCz=world.center[1],staleKey=world.chunkKey(staleCx,staleCz);
 const staleChunk={...makeChunk(),_stale:true,buildingBounds:{center:[(staleCx+.5)*CHUNK_SIZE,24,(staleCz+.5)*CHUNK_SIZE],radius:CHUNK_SIZE*.7}};
 world.chunks.set(staleKey,staleChunk);world._staleChunks.set(staleKey,staleChunk);
 world.streamYaw=-Math.PI/2;world.setRenderView({position:[cameraX,5,cameraZ],target:[cameraX-1,5,cameraZ],fov:Math.PI/3},1280/720);world._flushStaleChunks();
 assert.equal(world.chunks.has(staleKey),true,'a stale sector still inside the turned camera frustum must remain resident');
 const rendererProbe=Object.create(Renderer.prototype);rendererProbe.currentCamera={position:[cameraX,5,cameraZ],target:[cameraX-1,5,cameraZ],fov:Math.PI/3};rendererProbe.currentFogFar=1000;rendererProbe.width=1280;rendererProbe.height=720;
 const visibleRetained=rendererProbe.collectVisibleChunks(world).some(([key,chunk])=>key===staleKey&&chunk._stale);
 assert.ok(visibleRetained,'a stale sector retained for free-look must also remain in the render list');
 world.streamYaw=Math.PI/2;world.setRenderView({position:[cameraX,5,cameraZ],target:[cameraX+1,5,cameraZ],fov:Math.PI/3},1280/720);world._flushStaleChunks();
 assert.equal(world.chunks.has(staleKey),false,'the same stale sector must be released when the camera turns away from it');
 // Verify nearest-ready upload sorting without allocating or uploading GPU buffers.
 const cx=world.center[0],cz=world.center[1],nearKey=world.chunkKey(cx-1,cz),midKey=world.chunkKey(cx,cz),farKey=world.chunkKey(cx+1,cz);
 // Simulate worker completion before the car moves. The queue must re-rank
 // these same results against the new center rather than trust their old distance.
 world.completedUploads=[{key:farKey,distance:0},{key:midKey,distance:0},{key:nearKey,distance:99}];
 world.uploadQueue=[{data:{key:farKey},distance:0},{data:{key:midKey},distance:0},{data:{key:nearKey},distance:99}];
 world.center=[cx-1,cz];
 world.processUploads(0);
 assert.deepEqual(world.completedUploads.map(item=>item.key),[nearKey,midKey,farKey],'completed worker results must be re-ranked by current player distance');
 assert.deepEqual(world.uploadQueue.map(item=>item.data.key),[nearKey,midKey,farKey],'partially uploaded sectors must be re-ranked by current player distance');
 world.center=[cx,cz];
 world.completedUploads=[];world.uploadQueue=[];
 // A worker result must not enter the render map after terrain+road alone.
 // All nine render layers have to be uploaded before an atomic sector commit.
 const uploadGl={ARRAY_BUFFER:1,STATIC_DRAW:2,NO_ERROR:0,createBuffer(){return {};},bindBuffer(){},bufferData(){},getError(){return 0;},deleteBuffer(){}};
 const makeMesh=()=>({count:3,position:new Float32Array(9),normal:new Float32Array(9),color:new Float32Array(9),uv:new Float32Array(6),material:null});
 const uploadWorld=new World(uploadGl),uploadKey='0,0';uploadWorld.desiredChunks.add(uploadKey);
 uploadWorld.completedUploads.push({ok:true,key:uploadKey,version:uploadWorld.worldVersion,collisions:[],terrain:makeMesh(),road:null,props:null,trunks:null,rocks:null,buildings:makeMesh(),buildingDetails:null,structures:null,water:null});
 uploadWorld.processUploads(1);assert.equal(uploadWorld.chunks.has(uploadKey),false,'sector must remain unpublished after its first real mesh upload');
 uploadWorld.processUploads(1);assert.equal(uploadWorld.chunks.has(uploadKey),false,'sector must remain unpublished after its building mesh upload while trailing layers are unfinished');
 uploadWorld.processUploads(1);assert.equal(uploadWorld.chunks.has(uploadKey),true,'sector must commit only after all nine layers are traversed and both real meshes are ready');
 assert.equal(uploadWorld.lastFrameUploadedBytes,0,'empty/null render layers must not consume the GPU byte budget');
 uploadWorld.dispose();
 // Replacing an active chunk with a coarser LOD must also be atomic: retain the
 // old, complete mesh until all nine layers of the new representation are ready.
 const downgradeWorld=new World(uploadGl),downgradeKey='0,0',oldChunk={collisions:[],_lod:0,_gpuBytes:0,terrain:null,road:null,props:null,trunks:null,rocks:null,buildings:null,buildingDetails:null,structures:null,water:null};
 downgradeWorld.desiredChunks.add(downgradeKey);downgradeWorld.desiredChunkLods.set(downgradeKey,2);downgradeWorld.chunks.set(downgradeKey,oldChunk);
 assert.equal(downgradeWorld._acceptCompletedChunk({ok:true,key:downgradeKey,version:downgradeWorld.worldVersion,lod:2,collisions:[],terrain:makeMesh(),road:null,props:null,trunks:null,rocks:null,buildings:makeMesh(),buildingDetails:null,structures:null,water:null}),true,'a current coarser LOD must be accepted when the active sector is too detailed');
 for(let i=0;i<2;i++){downgradeWorld.processUploads(1);assert.equal(downgradeWorld.chunks.get(downgradeKey),oldChunk,`old sector must remain visible until both real replacement meshes are uploaded (stage ${i+1}/2)`);}
 downgradeWorld.processUploads(1);assert.notEqual(downgradeWorld.chunks.get(downgradeKey),oldChunk,'the new LOD must replace the old sector only after all layers are complete');
 assert.equal(downgradeWorld.chunks.get(downgradeKey)._lod,2,'the committed replacement must carry the target LOD');
 downgradeWorld.dispose();
 // A sector that was once near must be scheduled back down after it moves away.
 const lodWorld=new World(gl);lodWorld.progressive=true;lodWorld.center=[0,0];lodWorld.streamPosition=[CHUNK_SIZE*.5,CHUNK_SIZE*.5];
 for(let dz=-4;dz<=4;dz++)for(let dx=-4;dx<=4;dx++){const key=`${dx},${dz}`;lodWorld.chunks.set(key,{collisions:[],_lod:0,_gpuBytes:0});}
 lodWorld.update(CHUNK_SIZE*3.5,CHUNK_SIZE*.5,0,200);
 assert.equal(lodWorld.desiredChunkLods.get('0,0'),2,'the original center sector must target a coarser LOD after the player moves three chunks east');
 assert.ok(lodWorld.pendingJobs.some(job=>job.key==='0,0'&&job.lod===2),'coarser LOD jobs must be queued instead of leaving upgraded geometry resident forever');
 lodWorld.dispose();
 // LOD updates must be evaluated while the car moves inside one chunk, not
 // only on a boundary crossing. Moving away should downgrade without a seam.
 const intrachunkWorld=new World(gl);intrachunkWorld.progressive=true;intrachunkWorld.center=[0,0];intrachunkWorld.streamPosition=[CHUNK_SIZE*.95,CHUNK_SIZE*.5];
 const intrachunkKey='2,0';intrachunkWorld.desiredChunks.add(intrachunkKey);intrachunkWorld.desiredChunkLods.set(intrachunkKey,0);intrachunkWorld.chunks.set(intrachunkKey,{collisions:[],_lod:0,_gpuBytes:0});
 intrachunkWorld.update(CHUNK_SIZE*.80,CHUNK_SIZE*.5,0,80);
 assert.deepEqual(intrachunkWorld.center,[0,0],'the intrachunk LOD test must not cross a sector boundary');
 assert.equal(intrachunkWorld.desiredChunkLods.get(intrachunkKey),1,'a chunk moving beyond the LOD hysteresis threshold must downgrade within the same player sector');
 assert.ok(intrachunkWorld.pendingJobs.some(job=>job.key===intrachunkKey&&job.lod===1),'intrachunk LOD changes must schedule a matching geometry replacement');
 intrachunkWorld.dispose();
 // A failed high-detail upload must not be re-requested every frame. The
 // coarser fallback stays pinned until the sector leaves that LOD band.
 const fallbackWorld=new World(gl);fallbackWorld.progressive=true;fallbackWorld.desiredChunks.add('0,0');fallbackWorld.desiredChunkLods.set('0,0',0);
 const savedWarn=console.warn;console.warn=()=>{};
 try{fallbackWorld._retryAtLowerLod({data:{key:'0,0'},lod:0},'simulated geometry budget');}finally{console.warn=savedWarn;}
 fallbackWorld.update(CHUNK_SIZE*.5,CHUNK_SIZE*.5,0,80);
 assert.equal(fallbackWorld.desiredChunkLods.get('0,0'),1,'a budget fallback must remain at the coarser LOD rather than immediately re-requesting LOD 0');
 assert.ok(fallbackWorld.pendingJobs.some(job=>job.key==='0,0'&&job.lod===1),'the replacement job must use the pinned fallback LOD');
 fallbackWorld.update(CHUNK_SIZE*2.5,CHUNK_SIZE*.5,0,80);
 assert.equal(fallbackWorld.lodFallbacks.has('0,0'),false,'fallback pin must clear after the sector naturally leaves its LOD band');
 fallbackWorld.update(CHUNK_SIZE*.5,CHUNK_SIZE*.5,0,80);
 assert.equal(fallbackWorld.desiredChunkLods.get('0,0'),0,'higher detail may be retried after returning to the near LOD band');
 fallbackWorld.dispose();
 // A sector already being generated must not be dispatched again after a centre
 // move queues the same key. Once the in-flight result is staged, its duplicate
 // queued request is retired instead of consuming another worker slot.
 const schedulerWorld=new World(gl),schedulerKey='0,0',schedulerJob={cx:0,cz:0,key:schedulerKey,version:schedulerWorld.worldVersion,mapSeed:0,lod:0};
 const sentJobs=[],schedulerSlot={busy:true,job:schedulerJob,worker:{postMessage(job){sentJobs.push(job);},terminate(){}}};
 schedulerWorld.workerEnabled=true;schedulerWorld.workerPool=[schedulerSlot];schedulerWorld.desiredChunks.add(schedulerKey);schedulerWorld.desiredChunkLods.set(schedulerKey,0);schedulerWorld.pendingJobs=[{...schedulerJob}];schedulerWorld.inFlightJobs.set(schedulerKey,schedulerSlot);
 schedulerWorld._dispatchWorkerJobs();assert.equal(sentJobs.length,0,'an in-flight chunk key must never be dispatched to a second worker');
 schedulerWorld._onWorkerMessage(schedulerSlot,{ok:true,key:schedulerKey,version:schedulerWorld.worldVersion,lod:0,collisions:[]});
 assert.equal(schedulerWorld.pendingJobs.some(job=>job.key===schedulerKey),false,'a completed/staged chunk must retire its duplicate queued request');
 assert.equal(schedulerWorld.completedUploads.filter(data=>data.key===schedulerKey).length,1,'only one completed result per chunk may be staged');
 schedulerWorld.dispose();
 // A synchronous postMessage failure must release the worker slot and continue
 // with the bounded progressive fallback instead of leaving a chunk in-flight forever.
 const failingWorld=new World(gl),failedKey='2,3',failedJob={cx:2,cz:3,key:failedKey,version:failingWorld.worldVersion,mapSeed:0,lod:0};
 const failedSlot={busy:false,job:null,worker:{postMessage(){throw new Error('simulated clone failure');},terminate(){}}};
 failingWorld.workerEnabled=true;failingWorld.workerPool=[failedSlot];failingWorld.desiredChunks.add(failedKey);failingWorld.desiredChunkLods.set(failedKey,failedJob.lod);failingWorld.pendingJobs=[failedJob];
 const savedConsoleError=console.error;console.error=()=>{};
 try{failingWorld._dispatchWorkerJobs();}finally{console.error=savedConsoleError;}
 assert.equal(failingWorld.workerEnabled,false,'a failed worker pool must fall back to progressive generation');
 assert.equal(failedSlot.busy,false,'a failed postMessage must release its slot');
 assert.ok(failingWorld.pendingJobs.some(job=>job.key===failedKey),'the failed chunk must be requeued for fallback generation');
 failingWorld.dispose();
 const worldSource=await (await import('node:fs/promises')).readFile(new URL('../../../src/world/world.js',import.meta.url),'utf8');
 assert.ok(worldSource.includes('if(pending.index===parts.length&&!pending.committed)'),'chunk publication must wait until all render-layer uploads complete');
 // Stale sector GPU resources are released in bounded batches to avoid
// issuing dozens of WebGL deletes in a single frame during chunk handoffs.
const releaseWorld=new World(gl);
const released=[];
releaseWorld._isWithinRenderRetention=()=>false;
releaseWorld._deleteChunk=chunk=>released.push(chunk.id);
for(let index=0;index<5;index++){
 const key=`stale-${index}`,chunk={id:index};
 releaseWorld.chunks.set(key,chunk);releaseWorld._staleChunks.set(key,chunk);
}
assert.equal(releaseWorld._flushStaleChunks(),2,'one flush must release no more than two stale chunks');
assert.equal(released.length,2);
assert.equal(releaseWorld._staleChunks.size,3,'remaining stale chunks must be retained for later frames');
assert.equal(releaseWorld._flushStaleChunks(),2);
assert.equal(releaseWorld._flushStaleChunks(),1);
assert.equal(releaseWorld._staleChunks.size,0,'all stale chunks must eventually be released');
releaseWorld.dispose();

console.log('Streaming continuity smoke test passed:',{simulatedSeconds:30,speedKmh:200,chunkTransitions:transitions,desiredChunks:world.desiredChunks.size,residentChunks:world.chunks.size,staleBuffer:world._staleChunks.size,near3x3Ready:true,nearestUploadsFirst:true,staleChunksRemainDrawable:visibleRetained});
}finally{world.dispose();}
