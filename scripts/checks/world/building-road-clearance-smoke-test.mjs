import assert from 'node:assert/strict';
import { World, MAPS, generateChunkBuildingCollisionData } from '../../../src/world/world.js';

const world=new World(null);

// A building's broadphase circle must not block a car that is still outside
// its real rectangular footprint. This was the false collision that trapped
// the Metroplex road-departure test against a building corner.
const probeBuilding={x:56.44,z:-.88,radius:15.56,halfWidth:11.44,halfDepth:6,yaw:0,type:'building'};
world.collisionGrid.set('2,-1',[{obstacle:probeBuilding,chunkKey:'collision-probe'}]);
world.maxCollisionRadius=probeBuilding.radius;
const probeCarRadius=1.72,probeX=39.4,probeZ=1.3;
assert.ok(Math.hypot(probeX-probeBuilding.x,probeZ-probeBuilding.z)<probeCarRadius+probeBuilding.radius,
  'the probe point must lie inside the old conservative building circle');
const outsideBuilding=world.resolveVehicleCollision(probeX,probeZ,0,0,probeCarRadius);
assert.equal(outsideBuilding.hit,false,
  'a car outside the building rectangle must not hit its circumscribed broadphase circle');
assert.equal(outsideBuilding.x,probeX,'false-positive building collision must not displace the car');
const actualBuildingContact=world.resolveVehicleCollision(43.7,-.88,0,0,probeCarRadius);
assert.equal(actualBuildingContact.hit,true,'the actual building side must still block the car');
assert.ok(actualBuildingContact.x<43.7,'real building contact must push the car away from its footprint');
world.collisionGrid.clear();world.maxCollisionRadius=0;
world.collisionGrid.set('0,0',[{obstacle:{x:1.5,z:0,radius:1,type:'tree'},chunkKey:'tree-probe'}]);
world.maxCollisionRadius=1;
assert.equal(world.resolveVehicleCollision(0,0,0,0,probeCarRadius).hit,true,
  'round tree colliders must retain their circular collision behaviour');
world.collisionGrid.clear();world.maxCollisionRadius=0;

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
