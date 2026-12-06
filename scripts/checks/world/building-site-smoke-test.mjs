import assert from 'node:assert/strict';
import { generateChunkData, MAPS, sampleBuildingSiteProfile, MAX_BUILDING_SITE_RELIEF } from '../../../src/world/world.js';

const flat=sampleBuildingSiteProfile(10,20,8,6,()=>14);
assert.equal(flat.relief,0,'flat sites must have zero relief');
assert.ok(Math.abs(flat.baseHeight-14.18)<1e-9,'the foundation must lift the building slightly above the highest sampled ground');
assert.equal(flat.perimeter.length,18,'the foundation perimeter must follow the terrain grid at half-cell intervals');

const gentle=sampleBuildingSiteProfile(0,0,10,8,(x,z)=>x*.10+z*.015);
assert.ok(gentle.relief<=MAX_BUILDING_SITE_RELIEF,'gentle sites should remain within the foundation threshold');
assert.ok(gentle.baseHeight>gentle.maxHeight,'the building base must sit above the complete sampled footprint');
const steep=sampleBuildingSiteProfile(0,0,10,8,(x)=>x*.28);
assert.ok(steep.relief>MAX_BUILDING_SITE_RELIEF,'steep lots must be distinguishable and rejected by the placement rule');

// A terrain-grid vertex inside the building footprint must affect both the
// exact mesh-surface foundation height and the site-relief rejection calculation.
const gridStep=240/36,ridgeX=gridStep,ridgeZ=gridStep;
const ridge=(px,pz)=>Math.abs(px-ridgeX)<1e-5&&Math.abs(pz-ridgeZ)<1e-5?18:10;
const ridgeProfile=sampleBuildingSiteProfile(gridStep*.8,gridStep*.8,gridStep,gridStep,ridge);
assert.ok(ridgeProfile.baseHeight>=18.18,'a terrain-grid peak anywhere in the intersecting footprint cells must lift the building above it');
assert.ok(ridgeProfile.baseHeight>ridgeProfile.maxHeight,'the safe base height must include the highest terrain point under the footprint and a clearance margin');
assert.ok(ridgeProfile.relief>MAX_BUILDING_SITE_RELIEF,'a sharp grid-aligned ridge must be rejected rather than leaving the building partly buried or floating');

// A tall terrain-grid point outside the footprint can influence the triangle
// inside it, but the building must use the height at the clipped intersection,
// not the remote corner height of the whole cell.
const outsideX=gridStep*10,outsideZ=gridStep*20;
const outsidePeak=(px,pz)=>Math.abs(px-outsideX)<1e-5&&Math.abs(pz-outsideZ)<1e-5?30:0;
const clippedProfile=sampleBuildingSiteProfile(outsideX+gridStep*.85,outsideZ+gridStep*.85,gridStep*.05,gridStep*.05,outsidePeak);
assert.ok(clippedProfile.baseHeight<10,'a high grid corner outside the footprint must not lift a nearby building to the full corner height');
assert.ok(clippedProfile.baseHeight>clippedProfile.maxHeight,'the clipped terrain surface still needs a small foundation clearance');

let checked=0,withSiteData=0;
for(const map of MAPS){
  const chunk=generateChunkData(0,0,map.seed,0);
  assert.ok(chunk.buildings?.position?.length>0,`${map.name}: expected solid building mesh vertices`);
  assert.ok(chunk.buildings.position.every(Number.isFinite),`${map.name}: building mesh must not contain non-finite vertices`);
  for(const item of chunk.collisions||[]){
    if(!['building','warehouse','poi'].includes(item.type)&&!item.poiName)continue;
    checked++;
    if(Number.isFinite(item.baseHeight)&&Number.isFinite(item.groundRelief)){
      withSiteData++;
      assert.ok(item.groundRelief>=0&&item.groundRelief<=MAX_BUILDING_SITE_RELIEF,`${map.name}: building must be placed only on an accepted site`);
    }
  }
}
assert.ok(withSiteData>0,'generated buildings must include site-profile metadata');
console.log('Building site/foundation smoke test passed:',{maps:MAPS.length,collisionAnchors:checked,siteProfiles:withSiteData,flatAndSlopedFootprints:true,solidMeshVertices:true});
