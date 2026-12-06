import assert from 'node:assert/strict';
import { generateChunkData, MAPS } from '../../../src/world/world.js';

const maps=MAPS;
const sectors=[[0,0],[-3,-2],[4,1],[2,-4]];
const buildingTypes=new Set(['building','warehouse','poi','bridge','tunnel','silo']);
let checkedSectors=0,checkedBuildings=0,stableFarMeshes=0;
const meshFields=['position','normal','color','uv','material'];
function assertSameMesh(a,b,label){
 assert.equal(a?.count??0,b?.count??0,`${label}: triangle count must remain stable across far LODs`);
 for(const field of meshFields){
  const left=a?.[field],right=b?.[field];
  assert.equal(left?.byteLength??0,right?.byteLength??0,`${label}: ${field} buffer length changed`);
  if(left&&right)assert.equal(Buffer.compare(Buffer.from(left.buffer,left.byteOffset,left.byteLength),Buffer.from(right.buffer,right.byteOffset,right.byteLength)),0,`${label}: ${field} buffer must be byte-identical across far LODs`);
 }
}
const signature=chunk=>(chunk.collisions||[])
 .filter(item=>buildingTypes.has(item.type)||item.buildingType)
 .map(item=>[
  item.x,item.z,item.type,item.buildingType||'',item.radius||0,item.height||0,
  item.design??'',item.poiCategory||'',item.poiName||''
 ].join('|')).sort();

for(const map of maps){
 for(const [cx,cz] of sectors){
  let expected=null,referenceBuildings=null,referenceDetails=null;
  for(let lod=0;lod<4;lod++){
   const chunk=generateChunkData(cx,cz,map.seed,lod),actual=signature(chunk);
   if(expected===null)expected=actual;
   else assert.deepEqual(actual,expected,`${map.name} sector ${cx},${cz}: building placements/collisions changed at LOD ${lod}`);
   assert.ok((chunk.buildings?.count||0)>0,`${map.name} sector ${cx},${cz}: LOD ${lod} must keep its building silhouettes`);
   if(lod===0){referenceBuildings=chunk.buildings;referenceDetails=chunk.buildingDetails;}
   else{
    assert.ok((chunk.buildingDetails?.count||0)>0,`${map.name} LOD ${lod}: facade details must never collapse to a wireframe/outline-only proxy`);
    assertSameMesh(referenceBuildings,chunk.buildings,`${map.name} sector ${cx},${cz} LOD ${lod} building body`);
    assertSameMesh(referenceDetails,chunk.buildingDetails,`${map.name} sector ${cx},${cz} LOD ${lod} facade`);
    stableFarMeshes++;
   }
   checkedBuildings+=actual.length;
  }
  checkedSectors++;
 }
}
console.log('Building LOD continuity smoke test passed:',{maps:maps.length,sectors:checkedSectors,lodLevels:4,buildingRecordsChecked:checkedBuildings,stablePlacements:true,stableBuildingMeshesAcrossAllLods:stableFarMeshes,facadeDetailsPresentAtAllLods:true,geometryByteIdenticalAcrossAllLods:true});
