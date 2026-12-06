import assert from 'node:assert/strict';
import { World, MAPS, generateChunkBuildingCollisionData } from '../../../src/world/world.js';

const world=new World(null);
let generatedChunks=0,checkedBuildings=0,violations=[];
const isBuilding=object=>object.type==='building'||object.type==='warehouse'||(object.type==='poi'&&(object.buildingType==='building'||object.buildingType==='warehouse'));
try{
 for(let mapIndex=0;mapIndex<MAPS.length;mapIndex++){
  const map=MAPS[mapIndex];if(mapIndex>0)world.setMap(map.id);
  const count=mapIndex===MAPS.length-1?76:77;
  for(let index=0;index<count;index++){
   const cx=(index%11)-5,cz=Math.floor(index/11)-3,chunk={collisions:generateChunkBuildingCollisionData(cx,cz,map.seed)};generatedChunks++;
   for(const object of chunk.collisions||[]){
    if(!isBuilding(object))continue;
    checkedBuildings++;
    const info=world.roadInfoAt(object.x,object.z);
    const clearance=info.halfWidth+(object.radius||0)*.5;
    if(info.distance<clearance)violations.push({map:map.id,chunk:`${cx},${cz}`,type:object.type,design:object.design??object.buildingType,x:+object.x.toFixed(2),z:+object.z.toFixed(2),distance:+info.distance.toFixed(2),required:+clearance.toFixed(2),axis:info.axis});
   }
  }
  console.log(`Building clearance audit: ${map.id} ${count} chunks`);
 }
 assert.equal(generatedChunks,1000,'the audit must generate exactly 1000 chunks across all 13 maps');
 assert.ok(checkedBuildings>1000,`audit must contain a meaningful building sample, got ${checkedBuildings}`);
 assert.equal(violations.length,0,`${violations.length} buildings overlap active road widths; first: ${JSON.stringify(violations.slice(0,8))}`);
 console.log('Building road-clearance smoke test passed:',{generatedChunks,maps:MAPS.length,checkedBuildings,violations:violations.length});
}finally{world.dispose();}
