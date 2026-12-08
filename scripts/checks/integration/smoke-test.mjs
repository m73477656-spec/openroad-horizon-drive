import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { CARS } from '../../../src/vehicles/cars.js';
import { Car, buildCarVisual, CAR_DESIGNS, rendererPartMatrix } from '../../../src/vehicles/car.js';
import { World, MAPS, WEATHER_TYPES, ROAD_LIFT, CHUNK_SIZE, WATER_LEVEL, generateChunkData, loopRoadSample, isDryFootprintAt } from '../../../src/world/world.js';
import { biomeAt, terrainHeight, terrainNormal, mapKind, riverInfoAt, lakeInfoAt, waterFeatureAt } from '../../../src/world/noise.js';
import { ROAD_TYPES } from '../../../src/world/road-types.js';
import { clamp } from '../../../src/core/math.js';
import { placeLandmarks } from '../../../src/world/landmarks.js';
import { Effects } from '../../../src/world/effects.js';

let bufferId=0,currentBuffer=null;const gpuBuffers=new Map();const gl={STATIC_DRAW:35044,DYNAMIC_DRAW:35048,ARRAY_BUFFER:34962,createBuffer:()=>({id:++bufferId}),bindBuffer(target,buffer){currentBuffer=buffer;},bufferData(target,data){if(currentBuffer)gpuBuffers.set(currentBuffer,{length:data.length});},deleteBuffer(buffer){gpuBuffers.delete(buffer);}};
const worldSource=await readFile(new URL('../../../src/world/world.js',import.meta.url),'utf8');
for(const styleName of ['Forty-eight silhouettes','Gas station: four-post canopy','School, two floors','Church nave','Town hall portico','Windmill cylinder','Water tower on four legs','Lighthouse, tapered tower','Bridge arch: deck','Tunnel portal','Factory with brick volume','Long warehouse and loading dock','Greenhouse frame','Marina building','Harbor crane lattice tower','L-shaped motel','Fast food, menu board','Convenience store','Watchtower','Three-silo complex','Barn + attached silo','Large suburban home','Row of connected townhouses','Bungalow with broad veranda','Two-storey alpine chalet','Stadium stand','Water treatment with two tanks'])assert.ok(worldSource.includes(styleName),`house generator must include ${styleName}`);
for(let design=22;design<48;design++)assert.ok(worldSource.includes(`style===${design}`),`house silhouette ${design} must have its own geometry branch`);
assert.ok(worldSource.includes('Math.floor(rand(seed,1800+i)*48)'),'building placement must select from 48 visible house designs');
assert.ok(worldSource.includes('Math.floor(rand(seed,1830+i)*48)'),'outer-city houses must also select from all 48 house designs');
assert.ok(worldSource.includes('function addRoadsideSprite')&&worldSource.includes('Math.floor(rand(seed,6600+i)*30)'),'roadside props must select from 30 variants');
assert.ok(worldSource.includes("baseCount=kind==='city'?86:kind==='village'?200+Math.floor(rand(seed,890)*31):180+Math.floor(rand(seed,890)*61)")&&worldSource.includes('density=[1,.64,.20,.02][detailLevel]')&&worldSource.includes('Math.max(1,Math.round(baseCount*density))')&&worldSource.includes('buildingCount=Math.max(1,baseBuildingCount)')&&worldSource.includes('function addLowLodHouse')&&worldSource.includes('function addLowLodUrbanBuilding'),'near chunks must retain the natural scatter baseline while far LODs simplify props and building geometry without reducing building count');
assert.ok(worldSource.includes("kind==='city'?27+Math.floor(rand(seed,990)*15):kind==='village'?6+Math.floor(rand(seed,990)*6):6+Math.floor(rand(seed,990)*9)"),'natural chunks must attempt 6–14 building lots');
for(let variant=14;variant<30;variant++)assert.ok(worldSource.includes(`variant===${variant}`),`roadside prop ${variant} must have its own geometry branch`);
assert.ok(worldSource.includes('placeLandmarks')&&worldSource.includes('poiCategory'),'deterministic point-of-interest placement must be integrated with chunk meshes and colliders');
const poiCategories=new Set();
for(const map of MAPS){let placed=0,total=0;for(let cz=-4;cz<=4;cz++)for(let cx=-4;cx<=4;cx++){const landmarks=placeLandmarks(`${cx},${cz}`,map.seed,(x,z)=>terrainHeight(x,z,map.seed));total++;if(landmarks.length){placed++;poiCategories.add(landmarks[0].category);}}if(map.seed!==211)assert.ok(placed/total>=.60,`${map.id} must place POIs in at least 60% of sampled natural chunks, got ${(placed/total*100).toFixed(1)}%`);}
assert.deepEqual([...poiCategories].sort(),['bridge','farm-cluster','gas-station','industrial-zone','lighthouse','ruins','tunnel','village-cluster'].sort(),'all eight POI categories must appear across the map presets');
assert.ok(worldSource.includes("roadLaneEnabled(index,seed=0,axis='horizontal')"),'natural route layouts must have axis-aware non-grid road topology');
assert.equal(CARS.length,70,'catalog must contain 70 cars');
assert.equal(new Set(CARS.map(c=>c.id)).size,CARS.length,'car ids must be unique');
for(const spec of CARS){assert.ok(spec.topSpeed>250);assert.ok(spec.power>=400);assert.ok(spec.handling>=7);}
const carGl={STATIC_DRAW:35044,DYNAMIC_DRAW:35048,ARRAY_BUFFER:34962,createBuffer:()=>({}),bindBuffer(){},bufferData(){},deleteBuffer(){}};const designs=new Set(),interiorStyles=new Set(),interiorPalettes=new Set();for(const spec of CARS){const visual=buildCarVisual(carGl,spec);designs.add(visual.design);interiorStyles.add(spec.interiorStyle);interiorPalettes.add(spec.interiorColor);assert.ok(visual.body?.count>350,'car body must contain detailed geometry');assert.ok(visual.wheels?.count>300,'wheels must contain detailed geometry');assert.ok(visual.interior?.count>180,'each car needs a detailed cockpit interior');assert.ok(visual.cockpit?.eye.every(Number.isFinite),'each car needs an individual cockpit camera');}assert.ok(interiorStyles.size>=6,'cars must use six cockpit layouts');assert.ok(interiorPalettes.size>=10,'cockpit leather palettes must be varied');assert.ok(designs.size>=15,`car catalogue should expose fifteen design families, got ${designs.size}`);assert.equal(CAR_DESIGNS.length,15);assert.equal(MAPS.length,13,'thirteen map presets required');assert.equal(WEATHER_TYPES.length,10,'ten weather types required');
for(const id of ['metroplex','green-country','biome-expedition'])assert.ok(MAPS.some(map=>map.id===id),`missing new map ${id}`);
for(const [x,z] of [[0,0],[120,120],[-1200,800],[5000,-3400]]){
 assert.ok(Number.isFinite(terrainHeight(x,z)),'terrain height must be finite');assert.ok(Number.isFinite(terrainHeight(x,z,17)),'seeded map height must be finite');
 const n=terrainNormal(x,z);assert.ok(Math.abs(Math.hypot(...n)-1)<1e-6,'terrain normals must be normalized');
}
const found=new Set();for(let z=-9000;z<=9000;z+=450)for(let x=-9000;x<=9000;x+=450)found.add(biomeAt(x,z));
for(const biome of ['plains','forest','desert','alpine','coast','canyon'])assert.ok(found.has(biome),`missing biome ${biome}`);
// Run the cold 25-sector benchmark in a child process so its cache warm-up
// cannot pollute the integration smoke test's independent terrain samples.
const benchmarkRun=spawnSync(process.execPath,[new URL('../performance/chunk-benchmark.mjs',import.meta.url).pathname],{encoding:'utf8',maxBuffer:4*1024*1024});
assert.equal(benchmarkRun.status,0,`25-sector benchmark must complete: ${benchmarkRun.stderr||benchmarkRun.error||''}`);
const benchmarkMetrics=JSON.parse(benchmarkRun.stdout.trim().split(/\r?\n/).at(-1));
const chunkGeneration25Ms=benchmarkMetrics.elapsedMs;
assert.ok(Number.isFinite(chunkGeneration25Ms)&&benchmarkMetrics.vertices>0,'25-sector generation benchmark must produce complete geometry');
const world=new World(gl);world.streamRadius=2;const spawn=world.spawnPoint();assert.ok(world.roadDistance(spawn.x,spawn.z)<.01,'spawn must sit on generated road');world.update(spawn.x,spawn.z);assert.equal(world.chunks.size,25,'smoke fixture should generate a 5x5 real-geometry sample');assert.equal(world.desiredChunks.size,25,'smoke fixture should contain 25 real geometry sectors; 9x9 state is covered by streaming-smoke-test');assert.ok([...world.chunks.values()].some(chunk=>(chunk.collisions||[]).some(object=>object.poiCategory)),'streamed chunk POIs must produce collision-backed landmarks');
const roadContact=world.surfaceHeightAt(spawn.x,spawn.z,spawn.yaw);assert.equal(world.surfaceAt(spawn.x,spawn.z,spawn.yaw),'asphalt');assert.ok(Math.abs((spawn.y+.015)-roadContact)<.002,'spawn height must align with the actual raised road surface');
const horizontalRoad=world.roadInfoAt(spawn.x,spawn.z,Math.PI/2),verticalRoad=world.roadInfoAt(spawn.x,spawn.z,0);assert.equal(horizontalRoad.shoulderOffset,-.045,'horizontal shoulder must match its road-ribbon elevation');assert.equal(verticalRoad.shoulderOffset,-.035,'vertical shoulder must match its crossing-ribbon elevation');for(const info of [horizontalRoad,verticalRoad]){const asphaltHeight=world.roadHeightAt(spawn.x,spawn.z,{...info,distance:0}),shoulderHeight=world.roadHeightAt(spawn.x,spawn.z,{...info,distance:info.asphaltHalfWidth+.1});assert.ok(Math.abs((shoulderHeight-asphaltHeight)-(info.shoulderOffset-info.roadOffset))<1e-6,'shoulder contact height must match the actual ribbon offset');}
const steerMatrix=rendererPartMatrix(0,0,0,0,0,0,0,.30,0),steeredForward=[-steerMatrix[8],-steerMatrix[10]];assert.ok(steeredForward[0]>.25&&steeredForward[1]<-.90,'positive front-wheel steering must yaw the wheel around vertical Y');assert.ok(Math.abs(steerMatrix[4])<1e-6&&Math.abs(steerMatrix[6])<1e-6,'steering must not tilt the wheel axis into camber');
for(const chunk of world.chunks.values()){assert.ok(chunk.terrain?.count>0);assert.ok(gpuBuffers.get(chunk.terrain.uv)?.length===chunk.terrain.count*2,'terrain must have texture coordinates');assert.ok(gpuBuffers.get(chunk.terrain.material)?.length===chunk.terrain.count*4,'terrain must upload four biome weights per vertex');if(chunk.road)assert.ok(chunk.road.count>0,'any generated road mesh must contain valid vertices');assert.ok(chunk.props?.count>0);if(chunk.buildings)assert.ok(chunk.buildings.count>0,'building walls should be a separate photo-textured mesh');if(chunk.buildingDetails)assert.ok(chunk.buildingDetails.count>0,'roof/window details should keep separate colored materials');if(chunk.trunks)assert.ok(chunk.trunks.count>0,'tree trunks should have an independent bark material');if(chunk.rocks)assert.ok(chunk.rocks.count>0,'rocks should have an independent photographic material');if(chunk.structures)assert.ok(chunk.structures.count>0,'street furniture should be separate from wall textures');assert.ok(['forest','grass','sand','rock','coast'].includes(chunk.terrainTexture));}
// Minimap road features must be sampled from the same centerline functions used by road geometry and tire queries.
assert.ok(worldSource.includes('segmentIntersectsAabb')&&worldSource.includes('Liang–Barsky'),'minimap route visibility must use Liang–Barsky segment/AABB clipping');
const mapProbeWorld=new World(gl);
for(const mapId of ['metroplex','green-country','azure-coast','biome-expedition']){mapProbeWorld.setMap(mapId);const p=mapProbeWorld.spawnPoint(),features=mapProbeWorld.mapRoadFeatures(p.x,p.z,480);assert.ok(features.length>=6,`minimap must expose real generated routes for ${mapId}`);for(const road of features){assert.ok(road.points.length>2);const point=road.points[Math.floor(road.points.length*.47)];assert.ok(mapProbeWorld.roadDistance(point[0],point[1])<.02,`minimap route must match generated road surface for ${mapId}`);}}
assert.deepEqual(Object.keys(ROAD_TYPES),['primary','secondary','diagonal','loop','highway','mountain','coastal'],'central road table must define all seven road types');
mapProbeWorld.setMap('alpine-crown');const alpineMinimapCenter=mapProbeWorld.spawnPoint(),alpineMinimapRoads=mapProbeWorld.mapRoadFeatures(alpineMinimapCenter.x,alpineMinimapCenter.z,1450);assert.ok(alpineMinimapRoads.some(road=>road.type==='mountain'),'Alpine minimap must retain mountain-pass roads after segment clipping');
let riverSample=null;for(let x=-400;x<=400;x+=4){const probe=riverInfoAt(x,0,MAPS[0].seed),feature=waterFeatureAt(x,probe.centerZ,MAPS[0].seed);if(feature?.type==='river'&&world.roadDistance(x,probe.centerZ)>8){riverSample={x,z:probe.centerZ,feature};break;}}
assert.ok(riverSample,'a deterministic river channel and water surface must exist in the sampled region');const riverContact=riverInfoAt(riverSample.x,riverSample.z,MAPS[0].seed);assert.ok(riverSample.feature.width>=4&&riverSample.feature.width<=12,'river width must stay between 4 and 12 metres');assert.ok(riverContact.carve>1.49&&riverContact.carve<=1.5,'river channel must cut approximately 1.5 metres');assert.ok(Math.abs((riverSample.feature.level-terrainHeight(riverSample.x,riverSample.z,MAPS[0].seed))-1.2)<.08,'river surface must sit about 1.2m above the carved bed');
const lakeProbe=lakeInfoAt(-3022,5455,MAPS[0].seed),lakeWater=waterFeatureAt(-3022,5455,MAPS[0].seed);assert.ok(lakeProbe&&lakeProbe.depth>=3&&lakeProbe.depth<=5,'lake basin must be 3–5 metres deep');assert.equal(lakeWater?.type,'lake','lake water must use its local water level');assert.ok(Math.abs((lakeWater.level-terrainHeight(-3022,5455,MAPS[0].seed))-1)<.12,'lake surface must sit one metre above the basin floor');
let bridgeChunk=generateChunkData(-1,-7,MAPS.find(map=>map.id==='alpine-crown').seed);assert.ok(bridgeChunk.bridgeCount>=1,'a river and road crossing must generate a visible bridge span');assert.ok(bridgeChunk.road.count>0&&bridgeChunk.water?.count>0,'river bridge chunk must contain both road and water geometry');const riverBridgeSpans=bridgeChunk.bridgeCount;bridgeChunk=null;
for(const check of [{map:'horizon-valley',type:'highway'},{map:'alpine-crown',type:'mountain'},{map:'azure-coast',type:'coastal'}]){
 mapProbeWorld.setMap(check.map);const center=mapProbeWorld.spawnPoint(),features=mapProbeWorld.mapRoadFeatures(center.x,center.z,1450),road=features.find(item=>item.type===check.type);
 assert.ok(road,`${check.type} centerline must appear on the ${check.map} minimap`);const index=Math.max(1,Math.min(road.points.length-2,Math.floor(road.points.length*.48))),point=road.points[index],before=road.points[index-1],after=road.points[index+1],dx=after[0]-before[0],dz=after[1]-before[1],yaw=Math.atan2(dx,-dz),info=mapProbeWorld.roadInfoAt(point[0],point[1],yaw);
 assert.equal(info.axis,check.type,`${check.type} centerline must be returned by roadInfoAt`);assert.ok(info.distance<.5,`${check.type} road query must project onto its centerline`);assert.equal(mapProbeWorld.surfaceAt(point[0],point[1],yaw),'asphalt',`${check.type} must be physically drivable`);
 const expected=mapProbeWorld._terrainMeshHeightAt(point[0],point[1])+ROAD_LIFT+(info.heightOffset||0)+info.roadOffset;assert.ok(Math.abs(mapProbeWorld.roadHeightAt(point[0],point[1],{...info,distance:0})-expected)<1e-6,`${check.type} road height must include its type offset`);
 const shoulder=mapProbeWorld.roadHeightAt(point[0]+info.normal[0]*(info.asphaltHalfWidth+.1),point[1]+info.normal[1]*(info.asphaltHalfWidth+.1),{...info,distance:info.asphaltHalfWidth+.1});assert.ok(Number.isFinite(shoulder),`${check.type} shoulder height must be finite`);
}
mapProbeWorld.dispose();
// Water triangles are clipped away from road beds so they cannot paint over asphalt.
const coastCheckWorld=new World(gl);coastCheckWorld.setMap('azure-coast');let coastalWater=generateChunkData(2,-2,coastCheckWorld.mapSeed);assert.ok(coastalWater.water?.count>300,'coastal chunk should generate a visible water mesh');let minWaterRoadDistance=Infinity;for(let i=0;i<coastalWater.water.position.length;i+=3){const x=coastalWater.water.position[i],z=coastalWater.water.position[i+2];minWaterRoadDistance=Math.min(minWaterRoadDistance,coastCheckWorld.roadDistance(x,z));}assert.ok(minWaterRoadDistance>=13.45,`water shoreline must be clipped clear of road texture, minimum distance ${minWaterRoadDistance.toFixed(2)}m`);coastalWater=null;coastCheckWorld.dispose();
let photoChunk=generateChunkData(0,0,MAPS[0].seed);assert.ok(photoChunk.terrain.uv instanceof Float32Array);assert.ok(photoChunk.road.uv instanceof Float32Array);assert.equal(photoChunk.roadTexture,undefined,'road material is assigned by the world uploader');assert.ok(photoChunk.structures?.count>0);assert.ok(photoChunk.trunks?.count>0);assert.ok(photoChunk.rocks?.count>0);assert.ok(photoChunk.buildings?.count>0);assert.ok(photoChunk.buildingDetails?.count>0);assert.equal(photoChunk.terrain.count,7776,'terrain mesh resolution must remain unchanged after CPU optimization');const photoUvVertices=photoChunk.terrain.uv.length/2;
const roadPositions=photoChunk.road.position;assert.ok(roadPositions?.length>0,'road vertex data must be generated before GPU upload');for(let i=0;i<roadPositions.length;i+=90){const x=roadPositions[i],y=roadPositions[i+1],z=roadPositions[i+2];assert.ok(y-terrainHeight(x,z)>.09,'terrain-conforming road ribbons must retain a small positive depth offset');}photoChunk=null;
// Curved roads are emitted into the chunk crossed by their actual centerline.
// The same center point and world-space photo UV must appear on both sides of a seam.
const seamWorld=new World(gl);seamWorld.setMap('horizon-valley');
// The seam test uses one exact road query rather than sweeping thousands of
// candidate points through roadInfoAt. Both adjacent ribbons must still emit
// the same world-space vertex and photo UV at the shared chunk plane.
const seamApprox=seamWorld.roadInfoAt(CHUNK_SIZE,250,Math.PI/2),seamInfo=seamWorld.roadInfoAt(CHUNK_SIZE,seamApprox.centerZ,Math.PI/2);
assert.ok(seamInfo.axis==='horizontal'&&seamInfo.row===0&&seamInfo.distance<.02,'horizontal seam probe must find row zero');
const seamPoint=[CHUNK_SIZE,seamWorld.heightAt(CHUNK_SIZE,seamInfo.centerZ)+ROAD_LIFT+seamInfo.shoulderOffset,seamInfo.centerZ];
let seamA=generateChunkData(0,1,MAPS[0].seed).road,seamB=generateChunkData(1,1,MAPS[0].seed).road;
const nearestVertex=(mesh,target)=>{let best=Infinity,index=-1;for(let i=0;i<mesh.position.length;i+=3){const d=Math.hypot(mesh.position[i]-target[0],mesh.position[i+1]-target[1],mesh.position[i+2]-target[2]);if(d<best){best=d;index=i;}}return {distance:best,position:mesh.position.slice(index,index+3),uv:mesh.uv.slice(index/3*2,index/3*2+2)};};
const seamVertexA=nearestVertex(seamA,seamPoint),seamVertexB=nearestVertex(seamB,seamPoint);
assert.ok(seamVertexA.distance<.002&&seamVertexB.distance<.002,'adjacent chunks must both emit the shared road seam vertex');
for(let i=0;i<3;i++)assert.ok(Math.abs(seamVertexA.position[i]-seamVertexB.position[i])<.001,'road seam vertices must be identical');
for(let i=0;i<2;i++)assert.ok(Math.abs(seamVertexA.uv[i]-seamVertexB.uv[i])<.001,'photo UVs must remain continuous across road chunk seams');seamA=null;seamB=null;
// A non-urban world must expose a diagonal road family rather than only a sparse grid.
const diagWorld=new World(gl);diagWorld.setMap('horizon-valley');const diagSlope=-.31,diagX=120,diagZ=diagSlope*diagX+54*Math.sin(diagX*.00112)+21*Math.sin(diagX*.00355)+9*Math.sin(diagX*.0081);
const diagonalInfo=diagWorld.roadInfoAt(diagX,diagZ,Math.atan2(1,-diagSlope));assert.equal(diagonalInfo.axis,'diagonal','open-world route topology must include a diagonal scenic route');
const loopSample=loopRoadSample(0,0,MAPS[0].seed,.3),loopYaw=Math.atan2(loopSample.tangent[0],-loopSample.tangent[1]),loopInfo=diagWorld.roadInfoAt(loopSample.x,loopSample.z,loopYaw);
assert.equal(loopInfo.axis,'loop','natural maps must contain an independent winding loop route');assert.ok(loopInfo.distance<.02,'loop route physics query must match the rendered centerline');assert.equal(diagWorld.surfaceAt(loopSample.x,loopSample.z,loopYaw),'asphalt','loop route must be physically drivable');
let loopChunk=generateChunkData(Math.floor(loopSample.x/CHUNK_SIZE),Math.floor(loopSample.z/CHUNK_SIZE),MAPS[0].seed);assert.ok(loopChunk.road?.count>0,'loop route must emit renderable road mesh in the sector crossed by its centerline');loopChunk=null;
seamWorld.dispose();diagWorld.dispose();
const spec=CARS[0],car=new Car(spec,{},spawn.x,spawn.z);car.y=spawn.y;assert.equal(world.surfaceAt(spawn.x,spawn.z,car.yaw),'asphalt','spawn should begin on a road');assert.ok(Math.abs((car.y+.375-.36)-roadContact)<.002,'body and wheel reference height should align with the road top');
for(let i=0;i<60*3;i++)car.update(1/60,{throttle:1,brake:0,steer:0,handbrake:false,boost:false},world);
assert.ok(car.speedKmh>100,`car should accelerate, got ${car.speedKmh} km/h; forward=${car.forwardSpeed.toFixed(2)}m/s, rpm=${car.engineRPM.toFixed(0)}, gear=${car.gear}, tc=${car.tractionControl.toFixed(2)}, slip=${car.wheelSlipRatio.map(v=>v.toFixed(2)).join('/')}, loads=${car.wheelNormalLoads.map(v=>Math.round(v)).join('/')}, surface=${car.surface}, grade=${car.slopeGrade.toFixed(3)}`);
assert.ok(car.speedKmh<=spec.topSpeed+10,`car must respect top speed, got ${car.speedKmh} km/h`);
const beforeBrake=car.speedKmh;
for(let i=0;i<60*3;i++)car.update(1/60,{throttle:0,brake:1,steer:0,handbrake:false,boost:false},world);
assert.ok(car.speedKmh<beforeBrake,'brakes must reduce speed');
const reverseCar=new Car(CARS[2],{},spawn.x,spawn.z);reverseCar.y=spawn.y;
for(let i=0;i<60*2;i++)reverseCar.update(1/60,{throttle:0,brake:1,steer:0,handbrake:false,boost:false},world);
assert.ok(reverseCar.forwardSpeed< -2,`S should engage reverse after stopping, got ${reverseCar.forwardSpeed.toFixed(2)} m/s`);assert.equal(reverseCar.gear,-1,'reverse gear must be displayed as R');
const reverseGearVerified=reverseCar.gear===-1,reverseSpeed=reverseCar.forwardSpeed;for(let i=0;i<60;i++)reverseCar.update(1/60,{throttle:1,brake:0,steer:0,handbrake:false,boost:false},world);
assert.ok(reverseCar.forwardSpeed>reverseSpeed,'W should brake reverse motion and return toward forward gear');
car.nitro=100;for(let i=0;i<60;i++)car.update(1/60,{throttle:1,brake:0,steer:0,handbrake:false,boost:true},world);assert.ok(car.nitro<100,'nitro must consume fuel');
car.visual={body:{name:'body'},details:{name:'details'},lights:{name:'lights'},wheels:{name:'wheels'},wheelRadius:.36};const wheelDraws=[];car.draw({drawMesh:(mesh,matrix)=>wheelDraws.push({mesh,matrix})},1,false);assert.equal(wheelDraws.length,7,'car render must draw body, details, lights and four wheels');for(let i=0;i<4;i++){const matrix=wheelDraws[i+3].matrix,bodyY=car.y,originDistance=Math.hypot(matrix[12]-car.x,matrix[13]-bodyY,matrix[14]-car.z),expectedDistance=Math.hypot(.86,.36+.015+car.wheelCompression[[2,0,3,1][i]],1.43);assert.ok(Math.abs(originDistance-expectedDistance)<.002,'each wheel must remain chassis-attached with bounded local suspension travel');}
const parkedWheelCar=new Car(CARS[0],{body:{},lights:{},wheels:{},wheelRadius:.36},spawn.x,spawn.z),parkedWheelDraws=[];parkedWheelCar.draw({drawMesh:(mesh,matrix)=>parkedWheelDraws.push(matrix)},0,false);const parkedWheelMatrices=[...parkedWheelCar._parkedWheelMatrices];assert.equal(parkedWheelMatrices.length,4,'parked car must cache all four wheel-local matrices');assert.ok(parkedWheelMatrices.every(Boolean),'each wheel needs its own matrix cache');parkedWheelDraws.length=0;parkedWheelCar.draw({drawMesh:(mesh,matrix)=>parkedWheelDraws.push(matrix)},0,false);for(let i=0;i<4;i++)assert.strictEqual(parkedWheelCar._parkedWheelMatrices[i],parkedWheelMatrices[i],'unchanged parked wheels must reuse their cached matrix');
// At a road edge, all four wheel bottoms stay on their own contact heights while remaining chassis-mounted.
const edgeInfo=seamInfo,edgeOffset=6,edgeX=CHUNK_SIZE+edgeInfo.normal[0]*edgeOffset,edgeZ=edgeInfo.centerZ+edgeInfo.normal[1]*edgeOffset,edgeYaw=Math.atan2(edgeInfo.tangent[0],-edgeInfo.tangent[1]);
const edgeCar=new Car(CARS[0],{},edgeX,edgeZ);edgeCar.y=world.surfaceHeightAt(edgeX,edgeZ,edgeYaw)-.015;edgeCar.yaw=edgeYaw;
for(let i=0;i<120;i++)edgeCar.update(1/60,{throttle:0,brake:0,steer:0,handbrake:false,boost:false},world);
const edgeSurfaces=[],edgeForward=[Math.sin(edgeYaw),-Math.cos(edgeYaw)],edgeRight=[Math.cos(edgeYaw),Math.sin(edgeYaw)];
for(const longitudinal of [-1,1])for(const lateral of [-1,1]){const wx=edgeX+edgeForward[0]*longitudinal*1.43+edgeRight[0]*lateral*.86,wz=edgeZ+edgeForward[1]*longitudinal*1.43+edgeRight[1]*lateral*.86;edgeSurfaces.push(world.surfaceAt(wx,wz,edgeYaw));}
assert.ok(edgeSurfaces.includes('asphalt')&&edgeSurfaces.some(type=>type!=='asphalt'),'transition test must straddle the asphalt edge');
const edgeDraws=[];edgeCar.visual={wheelRadius:.36};edgeCar.draw({drawMesh:(mesh,matrix)=>edgeDraws.push(matrix)},0,false);
const edgeWheelDiagnostics=[2,0,3,1].map((index,i)=>{const matrix=edgeDraws[i+3],bottom=matrix[13]-.36*Math.hypot(matrix[5],matrix[9]),actualGround=world.surfaceHeightAt(matrix[12],matrix[14],edgeYaw);return {storedError:bottom-edgeCar.wheelSurfaceHeights[index],actualError:bottom-actualGround,sampleDelta:edgeCar.wheelSurfaceHeights[index]-actualGround,center:[matrix[12],matrix[14]]};});
const edgeWheelErrors=edgeWheelDiagnostics.map(item=>item.storedError);
assert.ok(Math.max(...edgeWheelErrors.map(Math.abs))<.01,`wheel bottoms must track the road/terrain transition within 1 cm; diagnostics=${JSON.stringify({wheels:edgeWheelDiagnostics,pose:{x:edgeCar.x,y:edgeCar.y,z:edgeCar.z,pitch:edgeCar.pitch,roll:edgeCar.roll,verticalVelocity:edgeCar.verticalVelocity,pitchVelocity:edgeCar.pitchVelocity,rollVelocity:edgeCar.rollVelocity,compression:edgeCar.wheelCompression,telemetry:edgeCar.suspensionTelemetry,contact:edgeCar.chassisContactStats}})}`);
// Dynamic crossing test: move a car from the asphalt lane, across the shoulder,
// onto gravel. All four tire bottoms must continue following their sampled
// contact points while the suspension remains within its designed travel.
const transitionCar=new Car(CARS[0],{},CHUNK_SIZE+edgeInfo.normal[0]*2,edgeInfo.centerZ+edgeInfo.normal[1]*2);
transitionCar.visual={wheelRadius:.36};transitionCar.y=world.surfaceHeightAt(transitionCar.x,transitionCar.z,edgeYaw)-.015;transitionCar.yaw=edgeYaw;
let dynamicWheelError=0,maxWheelTravel=0,firstTransitionSurface='',lastTransitionSurface='';
for(let frame=0;frame<=160;frame++){
 const offset=2+frame*.055;
 transitionCar.x=CHUNK_SIZE+edgeInfo.normal[0]*offset;transitionCar.z=edgeInfo.centerZ+edgeInfo.normal[1]*offset;
 transitionCar.update(1/60,{throttle:0,brake:0,steer:0,handbrake:false,boost:false},world);
 const matrices=[];transitionCar.draw({drawMesh:(mesh,matrix)=>matrices.push(matrix)},frame/60,false);
 const bob=0; // visual wall-clock bob removed; chassis pose is driven only by physics
 const errors=[2,0,3,1].map((index,i)=>{const matrix=matrices[i+3];return matrix[13]-bob-.36*Math.hypot(matrix[5],matrix[9])-transitionCar.wheelSurfaceHeights[index];});
 dynamicWheelError=Math.max(dynamicWheelError,...errors.map(Math.abs));
 maxWheelTravel=Math.max(maxWheelTravel,...transitionCar.wheelCompression.map(Math.abs));
 if(frame===0)firstTransitionSurface=transitionCar.surface;if(frame===160)lastTransitionSurface=transitionCar.surface;
}
assert.equal(firstTransitionSurface,'asphalt','dynamic wheel test must begin on asphalt');
assert.notEqual(lastTransitionSurface,'asphalt','dynamic wheel test must end on a natural surface');
assert.ok(dynamicWheelError<.01,`each wheel must track its surface during a moving road exit within 1 cm; error=${(dynamicWheelError*100).toFixed(4)} cm`);
assert.ok(maxWheelTravel<=.1801,`individual suspension travel must remain bounded; got ${maxWheelTravel.toFixed(3)} m`);
// Repeat with the larger rally tyre radius used by a subset of the catalogue.
const rallyTransitionCar=new Car(CARS[15],{},CHUNK_SIZE+edgeInfo.normal[0]*2,edgeInfo.centerZ+edgeInfo.normal[1]*2);
rallyTransitionCar.visual={wheelRadius:.38};rallyTransitionCar.y=world.surfaceHeightAt(rallyTransitionCar.x,rallyTransitionCar.z,edgeYaw)-.015;rallyTransitionCar.yaw=edgeYaw;
let rallyWheelError=0,rallyMaxTravel=0;
for(let frame=0;frame<=160;frame++){
 const offset=2+frame*.055;rallyTransitionCar.x=CHUNK_SIZE+edgeInfo.normal[0]*offset;rallyTransitionCar.z=edgeInfo.centerZ+edgeInfo.normal[1]*offset;
 rallyTransitionCar.update(1/60,{throttle:0,brake:0,steer:0,handbrake:false,boost:false},world);
 const matrices=[];rallyTransitionCar.draw({drawMesh:(mesh,matrix)=>matrices.push(matrix)},frame/60,false);const bob=0; // visual wall-clock bob removed; chassis pose is driven only by physics
 const errors=[2,0,3,1].map((index,i)=>{const matrix=matrices[i+3];return matrix[13]-bob-.38*Math.hypot(matrix[5],matrix[9])-rallyTransitionCar.wheelSurfaceHeights[index];});
 rallyWheelError=Math.max(rallyWheelError,...errors.map(Math.abs));rallyMaxTravel=Math.max(rallyMaxTravel,...rallyTransitionCar.wheelCompression.map(Math.abs));
}
assert.ok(rallyWheelError<.01,`larger rally tyres must track their contact plane within 1 cm; error=${(rallyWheelError*100).toFixed(4)} cm`);
assert.ok(rallyMaxTravel<=.1801,`rally suspension travel must remain bounded; got ${rallyMaxTravel.toFixed(3)} m`);
// Wheel spin must use each visual tyre radius while both cars follow identical physics.
const spinStandard=new Car(CARS[0],{wheelRadius:.36},spawn.x,spawn.z),spinRally=new Car(CARS[0],{wheelRadius:.38},spawn.x,spawn.z);
spinStandard.y=spinRally.y=spawn.y;
for(let i=0;i<60;i++){const input={throttle:1,brake:0,steer:0,handbrake:false,boost:false};spinStandard.update(1/60,input,world);spinRally.update(1/60,input,world);}
const standardTravel=Math.hypot(spinStandard.x-spawn.x,spinStandard.z-spawn.z);
const rallyTravel=Math.hypot(spinRally.x-spawn.x,spinRally.z-spawn.z);
const spinRatio=(spinRally.wheelSpin/Math.max(.001,rallyTravel))/(spinStandard.wheelSpin/Math.max(.001,standardTravel));
assert.ok(spinRatio>.90&&spinRatio<1.00,
  `wheel rotation per metre must reflect the larger tyre radius (ratio=${spinRatio.toFixed(3)}, travel=${standardTravel.toFixed(2)}/${rallyTravel.toFixed(2)}m, speeds=${spinStandard.speedKmh}/${spinRally.speedKmh}km/h)`);
const handbrakeSmokeCar=new Car(CARS[18],{},spawn.x,spawn.z);for(let i=0;i<60*6;i++)handbrakeSmokeCar.update(1/60,{throttle:1,brake:0,steer:0,handbrake:false,boost:false},world);const beforeHandbrakeSpeed=handbrakeSmokeCar.forwardSpeed;for(let i=0;i<60*2;i++)handbrakeSmokeCar.update(1/60,{throttle:1,brake:0,steer:1,handbrake:true,boost:false},world);assert.ok(Math.abs(handbrakeSmokeCar.forwardSpeed)<beforeHandbrakeSpeed,'Space must brake even when the accelerator is held');assert.equal('driftPoints' in handbrakeSmokeCar,false,'drift scoring must be removed from every vehicle');

const expectedCollisionCount=[...world.chunks.values()].reduce((sum,chunk)=>sum+(chunk.collisions?.length||0),0),indexedCollisionCount=[...world.collisionGrid.values()].reduce((sum,bucket)=>sum+bucket.length,0);assert.equal(indexedCollisionCount,expectedCollisionCount,'spatial collision index must contain every active object exactly once');const collisionReach=Math.max(1,Math.ceil((2.15+world.maxCollisionRadius)/24)),spawnCellX=Math.floor(spawn.x/24),spawnCellZ=Math.floor(spawn.z/24);let nearbyCollisionCandidates=0;for(let dz=-collisionReach;dz<=collisionReach;dz++)for(let dx=-collisionReach;dx<=collisionReach;dx++)nearbyCollisionCandidates+=(world.collisionGrid.get(`${spawnCellX+dx},${spawnCellZ+dz}`)||[]).length;assert.ok(nearbyCollisionCandidates<expectedCollisionCount*.18,`broadphase should inspect a small local subset: ${nearbyCollisionCandidates}/${expectedCollisionCount}`);assert.equal(world.collisionChunkKeys.size,[...world.chunks.values()].filter(chunk=>chunk.collisions?.length).length,'each collidable active sector must have a removable collision-index entry');const probeChunkKey=[...world.chunks.keys()][0],probeChunk=world.chunks.get(probeChunkKey),beforeIndexCount=[...world.collisionGrid.values()].reduce((sum,bucket)=>sum+bucket.length,0);world._removeCollisionChunk(probeChunkKey);const removedIndexCount=[...world.collisionGrid.values()].reduce((sum,bucket)=>sum+bucket.length,0);assert.equal(removedIndexCount,beforeIndexCount-probeChunk.collisions.length,'evicted sectors must remove all collision hash entries');world._addCollisionChunk(probeChunkKey,probeChunk);assert.equal([...world.collisionGrid.values()].reduce((sum,bucket)=>sum+bucket.length,0),beforeIndexCount,'reloaded sectors must restore collision entries without duplicates');const obstacleChunk=[...world.chunks.values()].find(chunk=>chunk.collisions?.length>0);assert.ok(obstacleChunk,'generated sectors must expose collision objects');const obstacle=obstacleChunk.collisions[0];const collision=world.resolveVehicleCollision(obstacle.x,obstacle.z,0,0,1.5);assert.ok(collision.hit,'vehicle collision solver must detect obstacles');assert.ok(Math.hypot(collision.x-obstacle.x,collision.z-obstacle.z)>obstacle.radius,'collision solver must push vehicle outside obstacle');
const probe=new Car(CARS[0],{},obstacle.x,obstacle.z+obstacle.radius+1.78+.03);probe.y=world.surfaceHeightAt(probe.x,probe.z,probe.yaw)-.015;probe.vz=-10;probe.update(1/60,{throttle:0,brake:0,steer:0,handbrake:false,boost:false},world);assert.ok(probe.collisionTimer>0,'car integration must apply world collisions');
const collisionObjects=[...world.chunks.values()].reduce((n,c)=>n+(c.collisions?.length||0),0);const buildings=[...world.chunks.values()].reduce((n,c)=>n+(c.collisions||[]).filter(o=>o.type==='building'||o.type==='warehouse').length,0);assert.ok(collisionObjects>1200,`world should produce abundant collidable props, got ${collisionObjects}`);assert.ok(buildings>=25,`world should contain many buildings, got ${buildings}`);
world.update(spawn.x+CHUNK_SIZE,spawn.z);for(let cleanupFrame=0;cleanupFrame<64&&world._staleChunks.size;cleanupFrame++)world._flushStaleChunks();assert.equal(world.desiredChunks.size,25,'smoke fixture should keep its 5x5 full-geometry sample after moving');assert.equal(world.chunks.size,25,'sectors outside both the desired ring and the active render frustum must be released over successive bounded cleanup frames');assert.equal(world._staleChunks.size,0,'off-view departed sectors must not remain in the stale retention buffer');assert.ok([...world.chunks.keys()].every(key=>world.desiredChunks.has(key)),'only desired or currently renderable sectors may remain resident');const activeCollisionCount=[...world.chunks.values()].reduce((sum,chunk)=>sum+(chunk.collisions?.length||0),0),streamedCollisionCount=[...world.collisionGrid.values()].reduce((sum,bucket)=>sum+bucket.length,0);assert.equal(streamedCollisionCount,activeCollisionCount,'spatial hash must remove evicted chunk colliders and add newly streamed colliders');assert.equal(world.collisionChunkKeys.size,[...world.chunks.values()].filter(chunk=>chunk.collisions?.length).length,'collision index ownership must track streamed chunk lifetime');
// Explicit road-departure test: a car starting on an urban street must be able to cross the shoulder without lane-centering snapback.
const departureWorld=new World(gl);departureWorld.streamRadius=2;departureWorld.setMap('metroplex');const departurePoint=departureWorld.spawnPoint();departureWorld.update(departurePoint.x,departurePoint.z);
const departureCar=new Car(CARS[0],{},departurePoint.x,departurePoint.z);departureCar.y=departurePoint.y;
assert.equal(departureWorld.surfaceAt(departureCar.x,departureCar.z),'asphalt');let departureFrame=-1,maxDepartureDistance=0,maxDepartureSpeed=0,departureCollisionFrames=0,departureFrameNow=0;const firstDepartureHits=[],lastDepartureHits=[];const originalDepartureCollision=departureWorld.resolveVehicleCollision.bind(departureWorld);departureWorld.resolveVehicleCollision=(x,z,vx,vz,radius)=>{const hit=originalDepartureCollision(x,z,vx,vz,radius);if(hit?.hit){const cellX=Math.floor(x/24),cellZ=Math.floor(z/24),reach=Math.max(1,Math.ceil((radius+departureWorld.maxCollisionRadius)/24)),nearby=[];for(let dz=-reach;dz<=reach;dz++)for(let dx=-reach;dx<=reach;dx++)for(const record of departureWorld.collisionGrid.get(`${cellX+dx},${cellZ+dz}`)||[]){const o=record.obstacle,distance=Math.hypot(x-o.x,z-o.z);if(distance<radius+(o.radius||0)+.08)nearby.push({type:o.type,x:Number(o.x.toFixed(2)),z:Number(o.z.toFixed(2)),radius:o.radius,chunkKey:record.chunkKey,distance:Number(distance.toFixed(2))});}const sample={frame:departureFrameNow,x:Number(x.toFixed(2)),z:Number(z.toFixed(2)),resultX:Number(hit.x.toFixed(2)),resultZ:Number(hit.z.toFixed(2)),impact:Number((hit.impact||0).toFixed(2)),type:hit.type,nearby:nearby.slice(0,4)};if(firstDepartureHits.length<5)firstDepartureHits.push(sample);lastDepartureHits.push(sample);if(lastDepartureHits.length>5)lastDepartureHits.shift();}return hit;};
for(let i=0;i<240;i++){departureFrameNow=i;departureCar.update(1/60,{throttle:1,brake:0,steer:.18,handbrake:false,boost:false},departureWorld);maxDepartureSpeed=Math.max(maxDepartureSpeed,Math.abs(departureCar.forwardSpeed));if(departureCar.collisionTimer>0)departureCollisionFrames++;departureWorld.update(departureCar.x,departureCar.z);const distance=departureWorld.roadDistance(departureCar.x,departureCar.z);maxDepartureDistance=Math.max(maxDepartureDistance,distance);if(departureFrame<0&&distance>8.35)departureFrame=i;}
assert.ok(departureFrame>=0,`vehicle must leave the road under steering input, got frame ${departureFrame}; distance=${maxDepartureDistance.toFixed(2)}m, speed=${departureCar.forwardSpeed.toFixed(2)}m/s, yaw=${(departureCar.yaw*180/Math.PI).toFixed(1)}deg, yawRate=${departureCar.yawRate.toFixed(3)}rad/s, steer=${departureCar.steer.toFixed(2)}, steeringAngle=${(departureCar.steeringAngle*180/Math.PI).toFixed(1)}deg, frontForce=${Math.round(departureCar.frontLateralForce)}, rearForce=${Math.round(departureCar.rearLateralForce)}, sideSpeed=${departureCar.sideSpeed.toFixed(2)}m/s, maxSpeed=${maxDepartureSpeed.toFixed(2)}m/s, collisionFrames=${departureCollisionFrames}, collisionImpulse=${departureCar.collisionImpulse.toFixed(2)}, pos=${departureCar.x.toFixed(1)}/${departureCar.z.toFixed(1)}, firstHits=${JSON.stringify(firstDepartureHits)}, lastHits=${JSON.stringify(lastDepartureHits)}`);assert.equal(departureCar.surface,departureWorld.surfaceAt(departureCar.x,departureCar.z,departureCar.yaw),'surface label must match the final integrated vehicle position');
assert.ok(maxDepartureDistance>8.35,'vehicle must physically cross the road boundary even if it later meets another route');departureWorld.dispose();
// Off-road freedom test: the car must leave asphalt under steering and remain controllable on terrain.
// This physics-only off-road test samples procedural surfaces directly; chunk streaming is covered separately above.
world.setMap('green-country');const offroadSpawn=world.spawnPoint();
const offroadStart={x:offroadSpawn.x+42,z:offroadSpawn.z+38},offroadCar=new Car(CARS[0],{},offroadStart.x,offroadStart.z);offroadCar.y=world.surfaceHeightAt(offroadCar.x,offroadCar.z,offroadCar.yaw)-.015;
assert.notEqual(world.surfaceAt(offroadCar.x,offroadCar.z),'asphalt','off-road test must begin outside the road surface');
let offroadPathLength=0,previousOffroadPoint={x:offroadCar.x,z:offroadCar.z};
for(let i=0;i<60*4;i++){
  offroadCar.update(1/60,{throttle:1,brake:0,steer:.22,handbrake:false,boost:false},world);
  offroadPathLength+=Math.hypot(offroadCar.x-previousOffroadPoint.x,offroadCar.z-previousOffroadPoint.z);
  previousOffroadPoint={x:offroadCar.x,z:offroadCar.z};
}
const offroadDistanceFromStart=Math.hypot(offroadCar.x-offroadStart.x,offroadCar.z-offroadStart.z);
assert.ok(offroadPathLength>18,
  `car must travel across terrain even on a curved path, path=${offroadPathLength.toFixed(1)} m`);
assert.ok(offroadDistanceFromStart>8,
  `off-road steering must not trap the car in a tiny circle (displacement=${offroadDistanceFromStart.toFixed(1)} m)`);
assert.ok(Number.isFinite(offroadCar.pitch)&&Number.isFinite(offroadCar.roll),'suspension pitch and roll must remain finite');
assert.ok(Math.abs(offroadCar.roll)<.3&&Math.abs(offroadCar.pitch)<.3,'body suspension angles must stay bounded');
// All non-asphalt surfaces should trigger tyre dust; the obsolete 'offroad' label never existed.
const effectsSource=await readFile(new URL('../../../src/world/effects.js',import.meta.url),'utf8');assert.ok(effectsSource.includes("car.surface!=='asphalt'&&car.surface!=='shoulder'"),'off-road dust must use real surface names');
assert.ok(effectsSource.includes('alpha:.38'),'weather and tyre particles must render translucently');
const wheelSource=await readFile(new URL('../../../src/vehicles/car.js',import.meta.url),'utf8');assert.ok(wheelSource.includes('steerAngle=axle<0?'),'only the front axle must steer');assert.ok(!wheelSource.includes('mul(RY, mul(RZ, RX))'),'wheel steering must not use a Z-axis steering matrix');
const mapSpawns=new Set(),mapProbe=new World(gl,{worker:true});for(const map of MAPS){mapProbe.setMap(map.id);const point=mapProbe.spawnPoint();assert.ok(mapProbe.roadDistance(point.x,point.z)<.01,`spawn must align with road on ${map.name}`);mapSpawns.add(`${point.x.toFixed(1)},${point.z.toFixed(1)}`);}assert.ok(mapSpawns.size>=9,'map presets must generate noticeably different road locations');mapProbe.dispose();

// Biome elevation envelopes, mean contrast and road-grade budget for the v0.12 terrain pass.
const biomeElevationStats=Object.create(null);
for(let z=-3000;z<=3000;z+=40)for(let x=-3000;x<=3000;x+=40){const biome=biomeAt(x,z,MAPS[0].seed),elevation=terrainHeight(x,z,MAPS[0].seed);if(biome==='coast'&&elevation<=WATER_LEVEL+.35)continue;const stat=biomeElevationStats[biome]||(biomeElevationStats[biome]={min:Infinity,max:-Infinity,sum:0,count:0,above40:0});stat.min=Math.min(stat.min,elevation);stat.max=Math.max(stat.max,elevation);stat.sum+=elevation;stat.count++;if(elevation>40)stat.above40++;}
for(const biome of ['plains','forest','desert','alpine','canyon','coast'])assert.ok(biomeElevationStats[biome]?.count>0,`height audit must sample ${biome}`);
assert.ok(biomeElevationStats.plains.min>=-2.1&&biomeElevationStats.plains.max<10,`plains must stay in [-2,10), got ${biomeElevationStats.plains.min.toFixed(1)}..${biomeElevationStats.plains.max.toFixed(1)}`);
assert.ok(biomeElevationStats.forest.min>=1.9&&biomeElevationStats.forest.max<=22.1,'forest terrain must stay in its +2..+22m band');
assert.ok(biomeElevationStats.desert.min>=-3.1&&biomeElevationStats.desert.max<=18.1,'desert terrain must stay in its -3..+18m band');
assert.ok(biomeElevationStats.alpine.min>=7.9&&biomeElevationStats.alpine.max<=75.1&&biomeElevationStats.alpine.above40/biomeElevationStats.alpine.count>.30,'alpine must reach over 40m in more than 30% of samples');
assert.ok(biomeElevationStats.canyon.min>=-8.1&&biomeElevationStats.canyon.max<=25.1,'canyon terrain must stay in its -8..+25m band');
assert.ok(biomeElevationStats.coast.min>=-4.1&&biomeElevationStats.coast.max<=12.1,'coastal land must stay in its -4..+12m band');
const biomeMeans=Object.values(biomeElevationStats).map(stat=>stat.sum/stat.count),biomeContrast=Math.max(...biomeMeans)-Math.min(...biomeMeans);assert.ok(biomeContrast>20,`mean biome height contrast must exceed 20m, got ${biomeContrast.toFixed(1)}`);
const slopeWorld=new World(gl);let maxRoadSlope=0;for(const map of MAPS){slopeWorld.setMap(map.id);const center=slopeWorld.spawnPoint();for(const road of slopeWorld.mapRoadFeatures(center.x,center.z,760)){for(let i=1;i<road.points.length;i++){const a=road.points[i-1],b=road.points[i],distance=Math.hypot(b[0]-a[0],b[1]-a[1]);if(distance<1)continue;maxRoadSlope=Math.max(maxRoadSlope,Math.abs(slopeWorld.heightAt(b[0],b[1])-slopeWorld.heightAt(a[0],a[1]))/distance);}}}assert.ok(maxRoadSlope<=.08,`generated road grade must remain at or below 8%, got ${(maxRoadSlope*100).toFixed(2)}%`);slopeWorld.dispose();
// Five steep-road contact runs use the requested map/coordinate anchors, then
// project each anchor onto its actual generated centerline and measure grade along
// the road tangent (some preset anchors intentionally fall beside the ribbon).
const steepSections=[
 {name:'alpine-pass',map:'alpine-crown',x:800,z:800,dx:20},
 {name:'canyon-rim',map:'copper-canyon',x:-400,z:400,dx:15},
 {name:'coast-cliff',map:'azure-coast',x:200,z:-600,dx:10},
 {name:'village-hill',map:'green-country',x:300,z:300,dx:25},
 {name:'expedition-alp',map:'biome-expedition',x:120,z:500,dx:30},
];
const steepWorld=new World(gl),steepVisual=buildCarVisual(gl,CARS[0]),wrapAngle=value=>Math.atan2(Math.sin(value),Math.cos(value));let steepSectionsPassed=0,steepMaxWheelError=0,steepMaxWheelTravel=0,steepMaxPitch=0,steepMaxRoll=0;
for(const section of steepSections){
 steepWorld.setMap(section.map);const road=steepWorld.roadInfoAt(section.x,section.z),cx=road.centerX,cz=road.centerZ,tx=road.tangent[0],tz=road.tangent[1],yaw=Math.atan2(tx,-tz);
 assert.ok(steepWorld.roadDistance(cx,cz)<.01,`${section.name}: projected start must lie on a generated road`);
 const h0=steepWorld.surfaceHeightAt(cx-tx*section.dx,cz-tz*section.dx,yaw),h1=steepWorld.surfaceHeightAt(cx+tx*section.dx,cz+tz*section.dx,yaw),slope=Math.abs(h1-h0)/(2*section.dx);
 assert.ok(slope>.015&&slope<.09,`${section.name}: road slope must be 1.5–9%, got ${(slope*100).toFixed(2)}%`);
 const car=new Car(CARS[0],steepVisual,cx,cz);car.y=steepWorld.surfaceHeightAt(cx,cz,yaw)-.015;car.yaw=yaw;assert.equal(steepWorld.surfaceAt(car.x,car.z,yaw),'asphalt',`${section.name}: car must start on asphalt`);
 let wheelError=0,maxWheelTravel=0,maxPitch=0,maxRoll=0,lastSurface=car.surface;
 for(let frame=0;frame<120;frame++){
  const current=steepWorld.roadInfoAt(car.x,car.z,car.yaw);let targetYaw=Math.atan2(current.tangent[0],-current.tangent[1]);if(Math.cos(targetYaw-car.yaw)<0)targetYaw=wrapAngle(targetYaw+Math.PI);targetYaw=wrapAngle(targetYaw-current.offset*.012);
  const steer=clamp(wrapAngle(targetYaw-car.yaw)*1.6,-1,1);car.update(1/60,{throttle:.35,brake:0,steer,handbrake:false,boost:false},steepWorld);lastSurface=car.surface;
  const matrices=[];car.draw({drawMesh:(mesh,matrix)=>matrices.push(matrix)},frame/60,false);const bob=0,errors=[2,0,3,1].map((index,i)=>matrices[i+3][13]-bob-(steepVisual.wheelRadius||.36)*Math.hypot(matrices[i+3][5],matrices[i+3][9])-car.wheelSurfaceHeights[index]);
  wheelError=Math.max(wheelError,...errors.map(Math.abs));maxWheelTravel=Math.max(maxWheelTravel,...car.wheelCompression.map(Math.abs));maxPitch=Math.max(maxPitch,Math.abs(car.pitch));maxRoll=Math.max(maxRoll,Math.abs(car.roll));
 }
 assert.ok(lastSurface==='asphalt'||lastSurface==='shoulder',`${section.name}: car should remain on the drivable road, ended on ${lastSurface}`);
 assert.ok(wheelError<.01,`${section.name}: wheel contact error must stay below 1cm, got ${(wheelError*100).toFixed(3)}cm`);
 assert.ok(maxWheelTravel<=.1801,`${section.name}: suspension travel exceeded 0.18m, got ${maxWheelTravel.toFixed(3)}m`);
 assert.ok(maxPitch<=1.12&&maxRoll<=.96,`${section.name}: chassis angles exceeded physical pitch/roll limits`);assert.ok(car.chassisContactStats.residualPenetration<.035,`${section.name}: chassis must remain above the surface envelope`);
 steepMaxWheelError=Math.max(steepMaxWheelError,wheelError);steepMaxWheelTravel=Math.max(steepMaxWheelTravel,maxWheelTravel);steepMaxPitch=Math.max(steepMaxPitch,maxPitch);steepMaxRoll=Math.max(steepMaxRoll,maxRoll);steepSectionsPassed++;
}
steepWorld.dispose();

// Secondary country routes must be recognized by road queries and surface physics.
const routeTestWorld=new World(gl);routeTestWorld.setMap('green-country');
const routeSpacing=routeTestWorld.roadSpacing(),routeRow=0,routeSamples=[];
for(let x=-1800;x<=1800;x+=180){
 let coarse={distance:Infinity,z:routeSpacing*.5};
 for(let dz=-145;dz<=145;dz+=8){const z=routeSpacing*.5+dz,info=routeTestWorld.roadInfoAt(x,z,Math.PI/2);if(info.axis==='horizontal'&&info.row===routeRow&&info.distance<coarse.distance)coarse={distance:info.distance,z};}
 let best=coarse;
 for(let z=coarse.z-9;z<=coarse.z+9;z+=.25){const info=routeTestWorld.roadInfoAt(x,z,Math.PI/2);if(info.axis==='horizontal'&&info.row===routeRow&&info.distance<best.distance)best={distance:info.distance,z};}
 routeSamples.push(best);assert.ok(best.distance<.60,'country scenic routes must remain continuous and queryable');
}
assert.ok(Math.max(...routeSamples.map(v=>v.z))-Math.min(...routeSamples.map(v=>v.z))>55,'country route should make large scenic bends rather than run as a straight grid line');
assert.ok(routeTestWorld.roadDistance(0,routeSamples[3].z)<Infinity,'road distance query must remain finite');
routeTestWorld.dispose();

// Dedicated urban, rural and all-biomes map generation.
const city=MAPS.find(map=>map.id==='metroplex'),village=MAPS.find(map=>map.id==='green-country'),expedition=MAPS.find(map=>map.id==='biome-expedition');
assert.equal(mapKind(city.seed),'city');assert.equal(mapKind(village.seed),'village');assert.equal(mapKind(expedition.seed),'all-biomes');
let cityChunk=generateChunkData(0,0,city.seed),villageChunk=generateChunkData(0,0,village.seed),standardChunk=generateChunkData(0,0,MAPS[0].seed);
assert.ok(cityChunk.road.count>standardChunk.road.count*1.7,'city should have a denser street grid');
const cityHeights=[],villageHeights=[];for(let z=-600;z<=600;z+=40)for(let x=-600;x<=600;x+=40){cityHeights.push(terrainHeight(x,z,city.seed));villageHeights.push(terrainHeight(x,z,village.seed));}
const deviation=values=>{const avg=values.reduce((sum,value)=>sum+value,0)/values.length;return Math.sqrt(values.reduce((sum,value)=>sum+(value-avg)**2,0)/values.length);};
assert.ok(deviation(villageHeights)>deviation(cityHeights)*2,'village terrain should be significantly more rolling than the city');
const cityBuildings=cityChunk.collisions.filter(o=>o.type==='building').length,villageBuildings=villageChunk.collisions.filter(o=>o.type==='building'||o.type==='warehouse').length;
assert.ok(cityBuildings>=4,`city should generate dense building blocks, got ${cityBuildings}`);
assert.ok(villageBuildings>=3,`village should generate farmhouses and workshops, got ${villageBuildings}`);
// T-16 geometry budget: compare representative 0,0 sectors against the archived v0.11.0 meshes.
const vertexBaseline={ 'horizon-valley':110679,'metroplex':253062,'alpine-crown':96201,'green-country':164952,'azure-coast':59472,'copper-canyon':67689,'biome-expedition':120861 };
const vertexSamples=[['horizon-valley',standardChunk],['metroplex',cityChunk],['green-country',villageChunk]];
const carSourceForSurface=await readFile(new URL('../../../src/vehicles/car.js',import.meta.url),'utf8');assert.ok(!carSourceForSurface.includes('this.surface=world.surfaceAt(this.x,this.z,this.yaw)'),'Car.update must not re-query the surface after collision; Effects reuses car.surface');
for(const id of ['alpine-crown','azure-coast','copper-canyon','biome-expedition']){const spec=MAPS.find(map=>map.id===id);vertexSamples.push([id,generateChunkData(0,0,spec.seed)]);}
const vertexFields=['terrain','road','props','trunks','rocks','buildings','buildingDetails','structures','water'];
let vertexBudgetMaxGrowth=0;
for(const [id,chunk] of vertexSamples){const vertices=vertexFields.reduce((sum,name)=>sum+(chunk[name]?.count||0),0),growth=(vertices/vertexBaseline[id]-1)*100;vertexBudgetMaxGrowth=Math.max(vertexBudgetMaxGrowth,growth);assert.ok(vertices<=vertexBaseline[id]*1.25,`${id} vertex growth must stay within +25%, baseline=${vertexBaseline[id]}, current=${vertices}, growth=${growth.toFixed(1)}%`);}
cityChunk=null;villageChunk=null;standardChunk=null;for(let i=3;i<vertexSamples.length;i++)vertexSamples[i][1]=null;
const districtBiomes=new Set([[120,120], [500,100],[-250,120],[120,500],[120,-250],[-260,-260]].map(([x,z])=>biomeAt(x,z,expedition.seed)));
assert.deepEqual([...districtBiomes].sort(),['alpine','canyon','coast','desert','forest','plains'].sort(),'biome expedition must expose all six biomes in the starting region');
for(const map of [city,village,expedition]){world.setMap(map.id);const point=world.spawnPoint();assert.ok(world.roadDistance(point.x,point.z)<.01,`special-map spawn must sit on road: ${map.id}`);assert.ok(Number.isFinite(world.heightAt(point.x,point.z)));}
// Coastal sectors contain water on-screen; verify every collision-backed sprite/building
// footprint stays on dry land, and that no visible object mesh vertex sinks below sea level.
const coastalSeeds=[[ -2,-3],[-1,-3],[0,-2],[1,-2],[-2,-1],[-1,-1]];let coastalObjects=0,coastalWaterSectors=0;
for(const [cx,cz] of coastalSeeds){
 let chunk=generateChunkData(cx,cz,MAPS.find(m=>m.id==='azure-coast').seed);if(chunk.water)coastalWaterSectors++;
 for(const object of chunk.collisions){coastalObjects++;const ground=terrainHeight(object.x,object.z,63);assert.ok(ground>WATER_LEVEL+.32,`coastal ${object.type} origin must not be underwater`);assert.ok(isDryFootprintAt(object.x,object.z,Math.max(1,object.radius),63,(x,z)=>terrainHeight(x,z,63),ground),`coastal ${object.type} footprint must remain on dry land`);}
 for(const name of ['props','trunks','rocks','buildings','buildingDetails','structures']){const mesh=chunk[name];if(!mesh)continue;for(let i=1;i<mesh.position.length;i+=3)if(mesh.position[i]<=WATER_LEVEL+.02)throw new Error(`coastal ${name} vertex must not render below the sea plane`);}chunk=null;
}
assert.ok(coastalWaterSectors>=4&&coastalObjects>100,'coastal sprite placement test must cover several genuine water sectors');
// Broader 7x7 shoreline audit catches occasional deterministic sprite placements on narrow coastal strips.
let wideCoastSectors=0,wideCoastObjects=0,wideCoastMeshVertices=0;const coastSeed=MAPS.find(m=>m.id==='azure-coast').seed;
for(let cz=-5;cz<=1;cz++)for(let cx=-4;cx<=2;cx++){let chunk=generateChunkData(cx,cz,coastSeed);if(chunk.water)wideCoastSectors++;for(const object of chunk.collisions){wideCoastObjects++;const ground=terrainHeight(object.x,object.z,coastSeed);assert.ok(ground>WATER_LEVEL+.32,`wide coast ${object.type} origin must not spawn in water at ${cx},${cz}`);assert.ok(isDryFootprintAt(object.x,object.z,Math.max(1,object.radius),coastSeed,(x,z)=>terrainHeight(x,z,coastSeed),ground),`wide coast ${object.type} footprint must remain dry at ${cx},${cz}`);}for(const name of ['props','trunks','rocks','buildings','buildingDetails','structures']){const mesh=chunk[name];if(!mesh)continue;for(let i=1;i<mesh.position.length;i+=3){wideCoastMeshVertices++;if(mesh.position[i]<=WATER_LEVEL+.02)throw new Error(`wide coast ${name} sprite geometry must not cross sea level at ${cx},${cz}`);}}chunk=null;}
assert.ok(wideCoastSectors>=12&&wideCoastObjects>500&&wideCoastMeshVertices>10000,'wide shoreline audit must cover many sectors, props and sprite vertices');
// T-19: environment() reuses its result, sky object and all nested colour/vector arrays.
world.setWeather('rain');const pooledEnvironment=world.environment(),pooledSky=pooledEnvironment.sky,pooledEnvironmentRefs=[pooledEnvironment.lightDirection,pooledEnvironment.fog,pooledSky.horizon,pooledSky.zenith,pooledSky.sunDirection];
for(const weather of WEATHER_TYPES){world.setWeather(weather.id);world.updateEnvironment(.25);const current=world.environment();assert.strictEqual(current,pooledEnvironment,'environment() must reuse its result object');assert.strictEqual(current.sky,pooledSky,'environment() must reuse its sky object');[current.lightDirection,current.fog,current.sky.horizon,current.sky.zenith,current.sky.sunDirection].forEach((value,index)=>assert.strictEqual(value,pooledEnvironmentRefs[index],'environment() must retain nested array identities'));}
// T-19: Effects must reuse its MeshBuilder and backing arrays across updates.
world.setWeather('rain');const pooledEffects=new Effects(gl),effectCar={x:spawn.x,y:spawn.y,z:spawn.z,yaw:0,vx:0,vz:0,surface:'asphalt',speedKmh:0,boosting:false};
pooledEffects.update(effectCar,world,null,1/60);const effectsBuilder=pooledEffects.builder,effectsArrays=[effectsBuilder.positions,effectsBuilder.normals,effectsBuilder.colors,effectsBuilder.uvs],effectsGpuArrays=Object.values(pooledEffects.typedArrays);assert.ok(effectsBuilder.positions.length>0,'rain effects should populate the pooled builder');
world.setWeather('dust');pooledEffects.update(effectCar,world,null,1/60);assert.strictEqual(pooledEffects.builder,effectsBuilder,'Effects.update must not allocate a new MeshBuilder');[effectsBuilder.positions,effectsBuilder.normals,effectsBuilder.colors,effectsBuilder.uvs].forEach((value,index)=>assert.strictEqual(value,effectsArrays[index],'Effects.update must retain all builder array identities'));Object.values(pooledEffects.typedArrays).forEach((value,index)=>assert.ok(value===effectsGpuArrays[index],'Effects.update must reuse GPU staging arrays after initial capacity is established'));pooledEffects.dispose();
for(const weather of WEATHER_TYPES){world.setWeather(weather.id);if(weather.id==='storm')world.weatherTimer=Math.PI/(2*1.37);const env=world.environment();assert.ok(env.grip>0&&env.grip<=1,`weather grip must be valid for ${weather.id}`);assert.ok(['none','rain','snow','dust'].includes(env.precipitation));assert.ok(env.sky.cloudCover>=0&&env.sky.cloudCover<=1,`cloud coverage must be normalized for ${weather.id}`);assert.ok(env.cloudShadow>=0&&env.cloudShadow<=1,`cloud shadows must be normalized for ${weather.id}`);if(weather.id==='night')assert.ok(env.headlightPower>1,'night mode must enable directional headlights');if(weather.id==='storm'){assert.ok(env.lightning>.8,'storm mode must produce a lightning exposure pulse');assert.equal(env.sky.lightning,env.lightning,'sky clouds must receive storm flash');}}
// Browser file:// mode cannot start module Workers; its progressive fallback must still render a first frame immediately.
const progressiveWorld=new World(gl,{worker:true,workerCount:2});const progressiveSpawn=progressiveWorld.spawnPoint();progressiveWorld.update(progressiveSpawn.x,progressiveSpawn.z);assert.equal(progressiveWorld.chunks.size,0,'progressive startup must not synchronously block on all 25 chunks');assert.equal(progressiveWorld.pendingJobs.length,81,'progressive startup should queue the 81 nearby sectors');progressiveWorld.processUploads(1);assert.equal(progressiveWorld.chunks.size,0,'terrain alone is not committed before its road mesh is ready');progressiveWorld.processUploads(1);assert.equal(progressiveWorld.chunks.size,0,'terrain and road alone must not publish a sector with missing props/trunks');assert.equal(progressiveWorld.processUploads(7),1,'a sector becomes visible only after all nine render layers are uploaded');assert.equal(progressiveWorld.chunks.size,1,'first complete progressive sector should become available atomically');assert.equal(progressiveWorld.processUploads(9),1,'the next sector should commit after all nine mesh layers are uploaded');assert.equal(progressiveWorld.chunks.size,2,'the next complete sector should become visible atomically');progressiveWorld.dispose();assert.equal(progressiveWorld.collisionGrid.size,0,'disposing world must release collision spatial buckets');
world.dispose();assert.equal(world.collisionGrid.size,0,'disposing active world must clear collision spatial buckets');
console.log('Smoke tests passed:',{houseDesigns:48,roadsideSpriteVariants:30,poiCategories:poiCategories.size,vertexBudgetMaxGrowthPct:+vertexBudgetMaxGrowth.toFixed(1),chunkGeneration25Ms:+chunkGeneration25Ms.toFixed(1),minimapRealRoutes:true,biomeContrastM:+biomeContrast.toFixed(1),maxRoadSlope:+maxRoadSlope.toFixed(4),alpineAbove40Share:+(biomeElevationStats.alpine.above40/biomeElevationStats.alpine.count).toFixed(3),waterRoadClearanceM:+minWaterRoadDistance.toFixed(2),riverWidthM:+riverSample.feature.width.toFixed(2),lakeDepthM:+lakeProbe.depth.toFixed(2),riverBridgeSpans,reverseGear:reverseGearVerified,routeTopology:'curved-diagonal-loop',roadSeamUvContinuous:true,wheelTransitionMaxErrorCm:1,dynamicWheelErrorCm:+(dynamicWheelError*100).toFixed(5),rallyWheelErrorCm:+(rallyWheelError*100).toFixed(5),maxWheelTravelCm:+(Math.max(maxWheelTravel,rallyMaxTravel)*100).toFixed(2),wheelRadiiTested:[.36,.38],cars:CARS.length,designFamilies:designs.size,interiorStyles:interiorStyles.size,interiorPalettes:interiorPalettes.size,maps:MAPS.length,mapSpawnVariants:mapSpawns.size,weathers:WEATHER_TYPES.length,biomes:[...found],photoUvVertices,loadedSectors:25,coastalWaterSectors,coastalObjects,wideCoastSectors,wideCoastObjects,wideCoastMeshVertices,steepSectionsPassed,steepMaxWheelErrorCm:+(steepMaxWheelError*100).toFixed(4),steepMaxWheelTravelM:+steepMaxWheelTravel.toFixed(4),steepMaxPitch:+steepMaxPitch.toFixed(4),steepMaxRoll:+steepMaxRoll.toFixed(4),collisionIndexEntries:streamedCollisionCount,nearbyCollisionCandidates,acceleratedTo:beforeBrake,finalBrakeSpeed:car.speedKmh,roadExitFrame:departureFrame,offroadTravel:+offroadDistanceFromStart.toFixed(2),offroadPathLength:+offroadPathLength.toFixed(2),cityBuildings,villageBuildings,expeditionBiomes:[...districtBiomes],collisionObjects,buildings});
