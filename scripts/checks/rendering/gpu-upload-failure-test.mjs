import assert from 'node:assert/strict';
import { World } from '../../../src/world/world.js';

let nextBufferId=0,currentBuffer=null,error=0,failNextUpload=true;
const liveBuffers=new Set();
const gl={
 ARRAY_BUFFER:34962,STATIC_DRAW:35044,NO_ERROR:0,
 createBuffer(){const buffer={id:++nextBufferId};liveBuffers.add(buffer);return buffer;},
 bindBuffer(_target,buffer){currentBuffer=buffer;},
 bufferData(){if(failNextUpload){failNextUpload=false;error=0x0505;}},
 getError(){const result=error;error=0;return result;},
 deleteBuffer(buffer){liveBuffers.delete(buffer);},
};
const world=new World(gl),key='0,0';
world.center=[0,0];world.desiredChunks.add(key);
const data=new Float32Array(9);
world.completedUploads.push({ok:true,key,version:world.worldVersion,lod:0,collisions:[],terrain:{count:3,position:data,normal:data,color:data,uv:new Float32Array(6)},road:null,props:null,trunks:null,rocks:null,buildings:null,buildingDetails:null,structures:null,water:null});
const previousWarn=console.warn;console.warn=()=>{};
try{
 world.processUploads(1);
 assert.equal(world.chunks.has(key),false,'failed GPU uploads must never publish incomplete sectors');
 assert.equal(world.failedUploads,1,'failed upload must be counted');
 assert.equal(world.gpuGeometryBytes,0,'partial geometry must be removed from the GPU byte ledger');
 assert.equal(liveBuffers.size,0,'all partially allocated buffers must be deleted after a failed upload');
 assert.equal(world.pendingJobs[0]?.lod,1,'a failed full-detail sector must be retried at the next lower LOD');

 world.gpuGeometryBudgetBytes=10;world.gpuGeometryBytes=12;
 const stale={_gpuBytes:12};world.chunks.set('1,0',stale);world._staleChunks.set('1,0',stale);
 assert.equal(world._evictStaleForBudget(4),true,'stale chunks should be reclaimed before refusing a new allocation');
 assert.equal(world.chunks.has('1,0'),false,'evicted stale chunk must leave the resident map');
 assert.equal(world.gpuGeometryBytes,0,'stale eviction must decrement the geometry byte ledger');
 console.log('GPU upload failure test passed: partial buffers cleaned, sector retried at lower LOD, stale geometry reclaimed');
}finally{console.warn=previousWarn;world.dispose();}
