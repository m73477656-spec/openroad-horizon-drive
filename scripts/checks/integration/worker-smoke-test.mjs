import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const startedAt=Date.now();
const worker=new Worker(new URL('../../adapters/worker-node-adapter.mjs',import.meta.url),{type:'module'});
const result=await new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(new Error('chunk worker timed out')),20000);
  worker.once('message',message=>{clearTimeout(timeout);resolve(message);});
  worker.once('error',reject);
  worker.postMessage({cx:0,cz:0,key:'0,0',version:7,mapSeed:0});
});
await worker.terminate();
assert.equal(result.ok,true,result.error||'worker should return a valid chunk');
assert.equal(result.key,'0,0');assert.equal(result.version,7);
for(const name of ['terrain','road','props','trunks','rocks','buildings','buildingDetails','structures']){
  assert.ok(result[name]?.count>0,`${name} mesh should be generated in worker`);
  for(const field of ['position','normal','uv'])assert.ok(result[name][field] instanceof Float32Array,`${name}.${field} should be transferred as a Float32Array`);
  assert.ok(result[name].colorNormalized===true&&result[name].color instanceof Uint8Array || result[name].colorNormalized!==true&&result[name].color instanceof Float32Array,`${name}.color must use a renderer-supported normalized Uint8Array or Float32Array`);
}
assert.ok(result.terrain.material instanceof Float32Array,'terrain biome weights must be transferred separately');assert.equal(result.terrain.material.length,result.terrain.count*4);for(let i=0;i<result.terrain.count;i++){const w=result.terrain.material.subarray(i*4,i*4+4),sum=w[0]+w[1]+w[2]+w[3];assert.ok(sum>=0&&sum<=1.00001,'four transferred weights must be normalized; coast is the implicit remainder');}assert.equal(result.road.material,null,'non-terrain meshes must not allocate redundant material buffers');
assert.ok(result.buildings?.count>0,'photo-textured building-wall mesh must be generated');assert.ok(result.buildingDetails?.count>0,'building details must remain on a separate material mesh');assert.ok(result.structures?.count>0,'street furniture must remain separate from brick walls');
assert.ok(result.collisions.length>0,'worker must transfer collision metadata');
console.log('Worker smoke test passed:',{generationMs:Date.now()-startedAt,transferredMeshes:['terrain','road','foliage','bark','rock','building-walls','building-details','street-furniture'],terrainVertices:result.terrain.count,roadVertices:result.road.count,collisions:result.collisions.length,texture:result.terrainTexture});
