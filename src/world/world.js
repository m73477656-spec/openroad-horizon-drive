import { MeshBuilder, deleteMesh, uploadMeshData } from '../rendering/mesh.js';
import { terrainHeight, terrainNormal, biomeAt, biomeData, fbm, mapKind, waterFeatureAt, riverInfoAt, coastalRoadCenterZ } from './noise.js';
import { clamp, hash2, lerp, smoothstep } from '../core/math.js';
import { ROAD_TYPES } from './road-types.js';
import { placeLandmarks } from './landmarks.js';
import { isTerrainChunkInView, isSphereInView } from '../core/view-culling.js';

export const CHUNK_SIZE = 240;
const CHUNK_CULL_RADIUS = 170;
export const MAPS = [
 {id:'horizon-valley',name:'HORIZON VALLEY',tag:'РАВНИНЫ И ПЛАВНЫЕ ПЕРЕВАЛЫ',seed:0},
 {id:'alpine-crown',name:'ALPINE CROWN',tag:'ВЫСОКОГОРНЫЕ ДОРОГИ',seed:17},
 {id:'redline-desert',name:'REDLINE DESERT',tag:'ПЕСКИ И КАМЕННЫЕ ДЮНЫ',seed:31},
 {id:'emerald-run',name:'EMERALD RUN',tag:'ГУСТЫЕ ЛЕСА И ДОЛИНЫ',seed:47},
 {id:'azure-coast',name:'AZURE COAST',tag:'ПОБЕРЕЖЬЕ И ПРИБРЕЖНЫЕ СКАЛЫ',seed:63},
 {id:'copper-canyon',name:'COPPER CANYON',tag:'КРАСНЫЕ УЩЕЛЬЯ',seed:79},
 {id:'neon-basin',name:'NEON BASIN',tag:'НИЗИНЫ И ИНДУСТРИАЛЬНЫЕ ПЛАТО',seed:97},
 {id:'snowline',name:'SNOWLINE',tag:'СЕВЕРНЫЕ ХРЕБТЫ',seed:113},
 {id:'volcanic-reach',name:'VOLCANIC REACH',tag:'ТЁМНЫЕ КАМНИ И ЖЁСТКИЙ РЕЛЬЕФ',seed:131},
 {id:'wildlands',name:'WILDLANDS',tag:'СМЕШАННЫЕ БИОМЫ И ДЛИННЫЕ ТРАССЫ',seed:149},
 {id:'metroplex',name:'METROPLEX',tag:'БОЛЬШОЙ ГОРОД · НЕБОСКРЁБЫ И КОЛЬЦЕВЫЕ РАЗВЯЗКИ',seed:211},
 {id:'green-country',name:'GREEN COUNTRY',tag:'ДЕРЕВНЯ · ФЕРМЫ И ХОЛМИСТЫЕ ДОРОГИ',seed:223},
 {id:'biome-expedition',name:'BIOME EXPEDITION',tag:'ВСЕ ШЕСТЬ БИОМОВ В ОДНОМ МИРЕ',seed:239}
];
export const WEATHER_TYPES = [
 {id:'clear',name:'ЯСНО'}, {id:'overcast',name:'ПАСМУРНО'}, {id:'rain',name:'ДОЖДЬ'}, {id:'storm',name:'ГРОЗА'},
 {id:'fog',name:'ТУМАН'}, {id:'snow',name:'СНЕГ'}, {id:'blizzard',name:'МЕТЕЛЬ'}, {id:'dust',name:'ПЫЛЬНАЯ БУРЯ'},
 {id:'goldenhour',name:'ЗОЛОТОЙ ЧАС'}, {id:'night',name:'ЯСНАЯ НОЧЬ'}
];
const SEGMENTS = 36;
const ROAD_STEPS = SEGMENTS * 2;
const ROAD_HALF_WIDTH = 5.7;
const LOOP_SPACING = 1200;
const LOOP_SEGMENTS = 176;
const COLLISION_CELL_SIZE = 24;
// A modest raised road bed keeps the car's suspension within a realistic range.
// The ribbon now follows the sampled terrain across its full width, so it no
// longer needs a 72 cm lift to hide terrain triangles underneath it.
export const ROAD_LIFT = 0.16;
export const WATER_LEVEL = -4.9;
const PROP_WATER_CLEARANCE = 1.15;
const WEATHER_CLOUD_COVER={clear:.28,overcast:.88,rain:.96,storm:1,fog:.83,snow:.89,blizzard:.98,dust:.78,goldenhour:.38,night:.46};
const WEATHER_CLOUD_SHADOW={clear:.18,overcast:.50,rain:.72,storm:.78,fog:.24,snow:.50,blizzard:.69,dust:.54,goldenhour:.25,night:.10};
const WEATHER_GRIP={clear:1,overcast:.98,rain:.78,storm:.66,fog:.94,snow:.64,blizzard:.48,dust:.82,goldenhour:1,night:.94};
const WEATHER_WETNESS={clear:0,overcast:.20,rain:.82,storm:.96,snow:.18,blizzard:.24};
const CLOUDY_WEATHER=new Set(['overcast','rain','storm','fog','snow','blizzard','dust']);
const RAIN_WEATHER=new Set(['rain','storm']);
const SNOW_WEATHER=new Set(['snow','blizzard']);
const RAIN_OR_BLIZZARD_WEATHER=new Set(['rain','blizzard']);
const SKY_PALETTE={cloudHorizon:[.34,.39,.42],cloudZenith:[.20,.25,.30],goldHorizon:[.92,.43,.20],goldZenith:[.34,.22,.30],nightHorizon:[.035,.065,.12],nightZenith:[.006,.014,.045],stormHorizon:[.16,.20,.25],stormZenith:[.08,.12,.17],flashHorizon:[.72,.80,.88],flashZenith:[.60,.72,.84]};
export function isDryLandAt(x,z,mapSeed=0,clearance=PROP_WATER_CLEARANCE){return terrainHeight(x,z,mapSeed)>WATER_LEVEL+clearance;}
export function isDryFootprintAt(x,z,radius,mapSeed=0,heightAt=terrainHeight,baseHeight=undefined){
  // Test the complete base footprint, not just an object's origin. The fast
  // elevation margin avoids extra samples on high ground; near shorelines eight
  // radial samples prevent large trees/buildings from hanging over shallow water.
  const center=baseHeight??heightAt(x,z),shore=WATER_LEVEL+.32,required=WATER_LEVEL+PROP_WATER_CLEARANCE;
  if(center<=required)return false;
  const r=Math.max(1.0,radius||1);
  if(center>required+r*.24+.45)return true;
  const diag=r*.70710678;
  const samples=[[r,0],[-r,0],[0,r],[0,-r],[diag,diag],[-diag,diag],[diag,-diag],[-diag,-diag]];
  for(const [dx,dz] of samples)if(heightAt(x+dx,z+dz)<=shore)return false;
  return true;
}

// Building bases follow the actual triangulated terrain surface. The visible ground
// is made from two linear triangles per globally aligned terrain cell, so sample the
// clipped triangle/footprint intersection instead of unrelated cell corners. This
// avoids both terrain cutting through walls and houses being lifted by a high point
// that is outside their footprint.
export const MAX_BUILDING_SITE_RELIEF=2.6;
const STATIC_COLLISION_RESTITUTION = 0.015;
const STATIC_COLLISION_FRICTION = 1.50;
const TERRAIN_GRID_STEP=CHUNK_SIZE/SEGMENTS;
const BUILDING_FOUNDATION_LIFT=.18;
export function terrainMeshHeightAt(x,z,heightAt=terrainHeight){
  const gx=Math.floor(x/TERRAIN_GRID_STEP),gz=Math.floor(z/TERRAIN_GRID_STEP);
  const x0=gx*TERRAIN_GRID_STEP,z0=gz*TERRAIN_GRID_STEP,u=clamp((x-x0)/TERRAIN_GRID_STEP,0,1),v=clamp((z-z0)/TERRAIN_GRID_STEP,0,1);
  const x1=x0+TERRAIN_GRID_STEP,z1=z0+TERRAIN_GRID_STEP;
  const a=heightAt(x0,z0),c=heightAt(x0,z1),e=heightAt(x1,z1),d=heightAt(x1,z0);
  return u<=v?(1-v)*a+(v-u)*c+u*e:(1-u)*a+v*e+(u-v)*d;
}
function uniqueSortedInRange(values,min,max){
  values.sort((a,b)=>a-b);const result=[];
  for(const value of values)if(value>=min-1e-7&&value<=max+1e-7&&(!result.length||Math.abs(value-result[result.length-1])>1e-6))result.push(value);
  return result;
}
export function sampleBuildingSiteProfile(x,z,halfWidth,halfDepth,heightAt=terrainHeight){
  const hw=Math.max(.5,halfWidth),hd=Math.max(.5,halfDepth),minX=x-hw,maxX=x+hw,minZ=z-hd,maxZ=z+hd;
  const perimeter=[];let minHeight=Infinity,maxHeight=-Infinity;
  const include=(px,pz)=>{
    const y=terrainMeshHeightAt(px,pz,heightAt);
    minHeight=Math.min(minHeight,y);maxHeight=Math.max(maxHeight,y);return y;
  };
  // A piecewise-linear terrain triangle has no interior extrema. Its extrema
  // over the clipped footprint can occur only at terrain grid vertices inside
  // the rectangle, or where a grid edge/diagonal intersects its boundary.
  const firstGridX=Math.ceil((minX-1e-7)/TERRAIN_GRID_STEP),lastGridX=Math.floor((maxX+1e-7)/TERRAIN_GRID_STEP);
  const firstGridZ=Math.ceil((minZ-1e-7)/TERRAIN_GRID_STEP),lastGridZ=Math.floor((maxZ+1e-7)/TERRAIN_GRID_STEP);
  for(let gx=firstGridX;gx<=lastGridX;gx++)for(let gz=firstGridZ;gz<=lastGridZ;gz++)include(gx*TERRAIN_GRID_STEP,gz*TERRAIN_GRID_STEP);
  const addVerticalBoundary=xEdge=>{
    const values=[minZ,maxZ],gx=Math.floor(xEdge/TERRAIN_GRID_STEP),cellX=gx*TERRAIN_GRID_STEP,offset=xEdge-cellX;
    for(let gz=Math.floor(minZ/TERRAIN_GRID_STEP);gz<=Math.floor(maxZ/TERRAIN_GRID_STEP);gz++){
      const cellZ=gz*TERRAIN_GRID_STEP;values.push(cellZ,cellZ+offset);
    }
    for(const zEdge of uniqueSortedInRange(values,minZ,maxZ))include(xEdge,zEdge);
  };
  const addHorizontalBoundary=zEdge=>{
    const values=[minX,maxX],gz=Math.floor(zEdge/TERRAIN_GRID_STEP),cellZ=gz*TERRAIN_GRID_STEP,offset=zEdge-cellZ;
    for(let gx=Math.floor(minX/TERRAIN_GRID_STEP);gx<=Math.floor(maxX/TERRAIN_GRID_STEP);gx++){
      const cellX=gx*TERRAIN_GRID_STEP;values.push(cellX,cellX+offset);
    }
    for(const xEdge of uniqueSortedInRange(values,minX,maxX))include(xEdge,zEdge);
  };
  addVerticalBoundary(minX);addVerticalBoundary(maxX);addHorizontalBoundary(minZ);addHorizontalBoundary(maxZ);
  // Perimeter samples at half-cell intervals produce a smooth foundation skirt;
  // their heights use the same triangle interpolation as the visible terrain.
  const corners=[[-hw,-hd],[hw,-hd],[hw,hd],[-hw,hd]];
  for(let edge=0;edge<4;edge++){
    const a=corners[edge],b=corners[(edge+1)%4],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const segments=Math.max(1,Math.ceil(length/(TERRAIN_GRID_STEP*.5)));
    for(let step=0;step<segments;step++){
      const t=step/segments,px=x+a[0]+(b[0]-a[0])*t,pz=z+a[1]+(b[1]-a[1])*t;
      perimeter.push({x:px,z:pz,y:terrainMeshHeightAt(px,pz,heightAt)});
    }
  }
  if(!Number.isFinite(minHeight)||!Number.isFinite(maxHeight)){
    const fallback=terrainMeshHeightAt(x,z,heightAt);minHeight=fallback;maxHeight=fallback;
  }
  const relief=maxHeight-minHeight;
  return {baseHeight:maxHeight+BUILDING_FOUNDATION_LIFT,minHeight,maxHeight,relief:relief<1e-8?0:relief,perimeter,minX,maxX,minZ,maxZ};
}
function addBuildingFoundation(builder,profile,color=[.30,.29,.26]){
  if(!profile?.perimeter?.length)return;
  const points=profile.perimeter,top=profile.baseHeight;
  const bottom=Math.max(profile.minHeight-1.5,WATER_LEVEL+.035);
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    builder.quad([a.x,bottom,a.z],[a.x,top,a.z],[b.x,top,b.z],[b.x,bottom,b.z],color);
  }
}
function buildingSiteIsUsable(profile){
  return !!profile&&profile.minHeight>WATER_LEVEL+PROP_WATER_CLEARANCE&&profile.relief<=MAX_BUILDING_SITE_RELIEF;
}
function createHeightSampler(mapSeed){
  // Chunk-local memoization reuses exactly sampled coordinates across terrain,
  // road ribbons, markings, props, footpaths and water shoreline generation.
  const cache=new Map();
  return (x,z)=>{
    const qx=Math.round(x*100),qz=Math.round(z*100);let row=cache.get(qx);
    if(!row){row=new Map();cache.set(qx,row);}
    if(row.has(qz))return row.get(qz);
    const value=terrainHeight(x,z,mapSeed);row.set(qz,value);return value;
  };
}

function rand(seed, i) { return hash2(seed * 1.37 + i * 17.13, seed * .73 - i * 3.11, seed + 19); }
function roadRouteStyle(seed=0){
  const kind=mapKind(seed);
  if(kind==='city')return -1;
  if(kind==='village')return 4;
  if(kind==='all-biomes')return 2;
  return Math.abs(Math.floor(seed*.173+2))%5;
}
function isHighwayMap(seed){return seed===0||seed===149;}
function isMountainMap(seed){return seed===17||seed===113||seed===79;}
function isCoastalMap(seed){return seed===63;}
function roadTypeData(axis,secondary=false){return axis==='horizontal'||axis==='vertical'?(secondary?ROAD_TYPES.secondary:ROAD_TYPES.primary):(ROAD_TYPES[axis]||ROAD_TYPES.primary);}
function diagonalRoadSpacing(seed=0){return roadGridSpacing(seed)*1.18;}
function diagonalRoadSlope(seed=0){return [-.46,.72,-.31,.61,.44][roadRouteStyle(seed)]||.38;}
function diagonalRoadCenterZ(x,lane,seed=0){
  const spacing=diagonalRoadSpacing(seed),phase=seed*.29+lane*.63,slope=diagonalRoadSlope(seed);
  return lane*spacing+slope*x+54*Math.sin(x*.00112+phase)+21*Math.sin(x*.00355-lane*.47+phase*.6)+9*Math.sin(x*.0081+lane);
}
const loopParamCache=new Map();
function loopRoadParams(ix,iz,seed=0){
  const key=`${seed}|${ix}|${iz}`,cached=loopParamCache.get(key);if(cached)return cached;
  const h0=hash2(ix*17.13+seed*.071,iz*29.71-seed*.037,seed+811),h1=hash2(ix*31.7-seed*.053,iz*13.91+seed*.11,seed+977),h2=hash2(ix*7.23+seed*.13,iz*23.17-seed*.09,seed+1217);
  const style=roadRouteStyle(seed),rxBase=[322,370,292,348,305][style],rzBase=[258,238,330,292,348][style];
  const params={cx:(ix+.5)*LOOP_SPACING+(h0-.5)*100,cz:(iz+.5)*LOOP_SPACING+(h1-.5)*100,rx:rxBase+42*h2,rz:rzBase+38*h0,phase:h1*Math.PI*2,warpX:16+18*h2,warpZ:14+16*h0};
  loopParamCache.set(key,params);if(loopParamCache.size>4096){const keys=loopParamCache.keys();for(let i=0;i<512;i++){const next=keys.next();if(next.done)break;loopParamCache.delete(next.value);}}return params;
}
function loopRoadPoint(t,p){
  const rx=1+.075*Math.sin(3*t+p.phase)+.032*Math.cos(5*t-p.phase*.8),rz=1+.082*Math.cos(2*t-p.phase)+.036*Math.sin(4*t+p.phase*.7);
  return [p.cx+p.rx*rx*Math.cos(t)+p.warpX*Math.sin(2*t+p.phase),p.cz+p.rz*rz*Math.sin(t)+p.warpZ*Math.sin(3*t-p.phase)];
}
export function loopRoadSample(ix,iz,seed=0,t=0){
  const params=loopRoadParams(ix,iz,seed),point=loopRoadPoint(t,params),h=.001,prev=loopRoadPoint(t-h,params),next=loopRoadPoint(t+h,params),dx=next[0]-prev[0],dz=next[1]-prev[1],length=Math.hypot(dx,dz)||1;
  return {...params,x:point[0],z:point[1],tangent:[dx/length,dz/length]};
}
function loopRoadInfo(x,z,ix,iz,seed=0){
  const params=loopRoadParams(ix,iz,seed);let t=Math.atan2((z-params.cz)/params.rz,(x-params.cx)/params.rx);
  for(let iter=0;iter<5;iter++){
    const h=.002,p=loopRoadPoint(t,params),a=loopRoadPoint(t-h,params),b=loopRoadPoint(t+h,params);
    const dx=(b[0]-a[0])/(2*h),dz=(b[1]-a[1])/(2*h),ddx=(b[0]-2*p[0]+a[0])/(h*h),ddz=(b[1]-2*p[1]+a[1])/(h*h);
    const rx=p[0]-x,rz=p[1]-z,den=dx*dx+dz*dz+rx*ddx+rz*ddz;
    if(Math.abs(den)<1e-6)break;t-=clamp((rx*dx+rz*dz)/den,-.28,.28);
  }
  const p=loopRoadPoint(t,params),before=loopRoadPoint(t-.002,params),after=loopRoadPoint(t+.002,params),dx=after[0]-before[0],dz=after[1]-before[1],length=Math.hypot(dx,dz)||1;
  const tangent=[dx/length,dz/length],normal=[-tangent[1],tangent[0]],offset=(x-p[0])*normal[0]+(z-p[1])*normal[1];
  return {distance:Math.abs(offset),offset,tangent,normal,axis:'loop',loopX:ix,loopZ:iz,centerX:p[0],centerZ:p[1],...ROAD_TYPES.loop};
}
function nearestLoopRoadLowerBound(x,z,seed=0){
  const ix0=Math.floor(x/LOOP_SPACING),iz0=Math.floor(z/LOOP_SPACING);let best=Infinity;
  for(let iz=iz0-1;iz<=iz0+1;iz++)for(let ix=ix0-1;ix<=ix0+1;ix++){
    const p=loopRoadParams(ix,iz,seed),padX=p.rx*.107+p.warpX+8,padZ=p.rz*.118+p.warpZ+8;
    if(Math.abs(x-p.cx)>p.rx+padX||Math.abs(z-p.cz)>p.rz+padZ)continue;
    const radial=Math.hypot((x-p.cx)/p.rx,(z-p.cz)/p.rz);
    const deformation=Math.hypot(p.rx*.107+p.warpX,p.rz*.118+p.warpZ)+1;
    const bound=Math.max(0,Math.abs(radial-1)*Math.min(p.rx,p.rz)-deformation);if(bound<best)best=bound;
  }
  return best;
}
function nearestLoopRoadInfo(x,z,seed=0){
  // Cheap radial preselection over the 3x3 loop neighbourhood, then perform
  // the precise Newton projection only once for the most likely loop.
  const ix0=Math.floor(x/LOOP_SPACING),iz0=Math.floor(z/LOOP_SPACING);let bestApprox=Infinity,bestIx=ix0,bestIz=iz0;
  for(let iz=iz0-1;iz<=iz0+1;iz++)for(let ix=ix0-1;ix<=ix0+1;ix++){
    const p=loopRoadParams(ix,iz,seed),angle=Math.atan2((z-p.cz)/p.rz,(x-p.cx)/p.rx),nearest=loopRoadPoint(angle,p),distance=Math.hypot(x-nearest[0],z-nearest[1]);
    if(distance<bestApprox){bestApprox=distance;bestIx=ix;bestIz=iz;}
  }
  return loopRoadInfo(x,z,bestIx,bestIz,seed);
}

function roadGridSpacing(seed=0){
  const kind=mapKind(seed);
  if(kind==='city')return 60;
  if(kind==='village')return 390;
  if(kind==='all-biomes')return 460;
  return [420,500,370,470,400][roadRouteStyle(seed)];
}
function mod(value,base){return ((value%base)+base)%base;}
function roadLaneIsSecondary(index,seed=0){return mapKind(seed)!=='city'&&Math.abs(index)%3===2;}
function roadLaneEnabled(index,seed=0,axis='horizontal'){
  const kind=mapKind(seed);if(kind==='city')return true;
  const style=roadRouteStyle(seed),vertical=axis==='vertical';
  if(axis==='diagonal'){
    const steps=[4,5,4,6,4],offsets=[1,2,0,3,1];
    return mod(index,steps[style])===offsets[style];
  }
  // Each natural map has a different road topology: long scenic spines, sparse
  // cross-country links and occasional connectors instead of a rectangular grid.
  if(index===0)return true;
  if(kind==='village'||style===4)return vertical?mod(index,5)===1:mod(index,7)===0||mod(index,7)===2;
  if(style===3)return vertical?mod(index,6)===0:mod(index,5)===0;
  if(style===2)return vertical?mod(index,4)===0:([0,1,3].includes(mod(index,5)));
  if(style===1)return vertical?mod(index,4)===1:mod(index,3)===0;
  return vertical?mod(index,5)===0:mod(index,4)!==2;
}
function nearestRoadLane(index,seed=0,axis='horizontal'){
  let best=0,bestDistance=Infinity;for(let lane=Math.floor(index)-5;lane<=Math.ceil(index)+5;lane++){if(!roadLaneEnabled(lane,seed,axis))continue;const distance=Math.abs(lane-index);if(distance<bestDistance){best=lane;bestDistance=distance;}}return best;
}
function routeWave(value,lane,seed,axis){
  const style=roadRouteStyle(seed),phase=seed*.37+lane*.71+(axis==='vertical'?2.13:0),sign=axis==='vertical'?-1:1;
  if(style===0)return 72*Math.sin(value*.00115+phase)+34*Math.sin(value*.00335-lane*.39+phase*.7)+13*Math.sin(value*.0077+lane);
  if(style===1)return 102*Math.sin(value*.00082+phase)+31*Math.sin(value*.0037+lane*.52-phase*.4)+12*Math.sin(value*.0091)+sign*value*.018;
  if(style===2)return 58*Math.sin(value*.00175+phase)+42*Math.sin(value*.00285-lane*.31)+17*Math.sin(value*.0081+phase)+22*Math.sin(value*.00043+lane);
  if(style===3)return 92*Math.sin(value*.00093+phase)+28*Math.sin(value*.00415+lane*.42)+15*Math.sin(value*.0082-phase)+sign*18*Math.sin(value*.00031+phase);
  return 54*Math.sin(value*.00205+phase)+45*Math.sin(value*.00495-lane*.28)+18*Math.sin(value*.0102+phase*.5)+24*Math.sin(value*.00047-lane);
}
function roadCenterZ(x, row, seed=0) {
  const kind=mapKind(seed),spacing=roadGridSpacing(seed),base=row*spacing+spacing*.5,phase=seed*.37;
  if(kind==='city')return base+2.4*Math.sin(x*.0018+row*.7+phase)+.8*Math.sin(x*.006+phase);
  if(kind==='village')return base+routeWave(x,row,seed,'horizontal')+8*Math.sin(x*.00058+row*.31);
  if(kind==='all-biomes')return base+routeWave(x,row,seed,'horizontal')+12*Math.sin(x*.00072+row*.8);
  return base+routeWave(x,row,seed,'horizontal');
}
function roadCenterX(z, col, seed=0) {
  const kind=mapKind(seed),spacing=roadGridSpacing(seed),base=col*spacing+spacing*.5,phase=seed*.29;
  if(kind==='city')return base+2.2*Math.sin(z*.0017+col*.8-phase)+.7*Math.sin(z*.006+phase);
  if(kind==='village')return base+routeWave(z,col,seed,'vertical')+7*Math.sin(z*.00063+col*.42);
  if(kind==='all-biomes')return base+routeWave(z,col,seed,'vertical')+10*Math.sin(z*.00081+col*.61);
  return base+routeWave(z,col,seed,'vertical');
}
function distanceToBaseRoad(x,z,seed=0,maxRelevantDistance=Infinity){
  // Allocation-free broad phase used by procedural placement and water clipping.
  // Exact Newton projection remains in roadInfoAt() for vehicle contact physics.
  const spacing=roadGridSpacing(seed),row0=Math.round((z-spacing*.5)/spacing),col0=Math.round((x-spacing*.5)/spacing),kind=mapKind(seed);
  let best=Infinity;
  const laneRadius=kind==='city'?1:2;
  for(let i=-laneRadius;i<=laneRadius;i++){
    const row=row0+i;if(roadLaneEnabled(row,seed,'horizontal')){const d=Math.abs(z-roadCenterZ(x,row,seed));if(d<best)best=d;}
    const col=col0+i;if(roadLaneEnabled(col,seed,'vertical')){const d=Math.abs(x-roadCenterX(z,col,seed));if(d<best)best=d;}
  }
  if(kind!=='city'&&best>8.5&&(maxRelevantDistance===Infinity||best>=maxRelevantDistance)){
    const diagSpacing=diagonalRoadSpacing(seed),projection=z-diagonalRoadSlope(seed)*x,diag0=Math.round(projection/diagSpacing);
    for(let i=-2;i<=2;i++){
      const lane=diag0+i;if(!roadLaneEnabled(lane,seed,'diagonal'))continue;
      const center=diagonalRoadCenterZ(x,lane,seed),slope=(diagonalRoadCenterZ(x+1,lane,seed)-diagonalRoadCenterZ(x-1,lane,seed))*.5;
      const d=Math.abs(z-center)/Math.hypot(1,slope);if(d<best)best=d;
    }
    // Only refine a loop if its bounding ellipse could be closer than the best
    // straight route. This skips almost all loop work for ordinary vegetation.
    const ix0=Math.floor(x/LOOP_SPACING),iz0=Math.floor(z/LOOP_SPACING);
    for(let iz=iz0-1;iz<=iz0+1;iz++)for(let ix=ix0-1;ix<=ix0+1;ix++){
      const p=loopRoadParams(ix,iz,seed),padX=p.rx*.107+p.warpX+8,padZ=p.rz*.118+p.warpZ+8;
      if(Math.abs(x-p.cx)>p.rx+padX||Math.abs(z-p.cz)>p.rz+padZ)continue;
      const nx=(x-p.cx)/p.rx,nz=(z-p.cz)/p.rz,radial=Math.hypot(nx,nz);
      const deformation=Math.hypot(p.rx*.107+p.warpX,p.rz*.118+p.warpZ)+1;
      const lowerBound=Math.max(0,Math.abs(radial-1)*Math.min(p.rx,p.rz)-deformation);
      if(lowerBound>Math.min(best+24,maxRelevantDistance))continue;
      let t=Math.atan2(nz,nx);
      for(let it=0;it<3;it++){
        const h=.003,pt=loopRoadPoint(t,p),a=loopRoadPoint(t-h,p),b=loopRoadPoint(t+h,p);
        const dx=(b[0]-a[0])/(2*h),dz=(b[1]-a[1])/(2*h),ddx=(b[0]-2*pt[0]+a[0])/(h*h),ddz=(b[1]-2*pt[1]+a[1])/(h*h),rx=pt[0]-x,rz=pt[1]-z,den=dx*dx+dz*dz+rx*ddx+rz*ddz;
        if(Math.abs(den)<1e-6)break;t-=clamp((rx*dx+rz*dz)/den,-.35,.35);
      }
      const pt=loopRoadPoint(t,p),d=Math.hypot(x-pt[0],z-pt[1]);if(d<best)best=d;
    }
  }
  return best;
}
function distanceToRoad(x,z,seed=0){
  let best=distanceToBaseRoad(x,z,seed);
  if(isMountainMap(seed))best=Math.min(best,mountainRoadInfo(x,z,seed).distance);
  if(isCoastalMap(seed)){
    const e=3.0,center=coastalRoadCenterZ(x,seed),slope=(coastalRoadCenterZ(x+e,seed)-coastalRoadCenterZ(x-e,seed))/(2*e);
    best=Math.min(best,Math.abs(z-center)/Math.hypot(1,slope));
  }
  if(isHighwayMap(seed)){
    const e=3.0,center=highwayCenterZ(x,seed),slope=(highwayCenterZ(x+e,seed)-highwayCenterZ(x-e,seed))/(2*e);
    best=Math.min(best,Math.abs(z-center)/Math.hypot(1,slope));
  }
  return best;
}
function isRoadClearanceAtLeast(x,z,seed,minDistance){
  // Generic scatter keeps the original allocation-free distance threshold; only
  // building/roadside footprints use the width-aware rect/circle placement below.
  if(distanceToBaseRoad(x,z,seed,minDistance)<minDistance)return false;
  if(isMountainMap(seed)&&mountainRoadInfo(x,z,seed).distance<minDistance)return false;
  if(isCoastalMap(seed)){
    const e=3.0,center=coastalRoadCenterZ(x,seed),slope=(coastalRoadCenterZ(x+e,seed)-coastalRoadCenterZ(x-e,seed))/(2*e);
    if(Math.abs(z-center)/Math.hypot(1,slope)<minDistance)return false;
  }
  if(isHighwayMap(seed)){
    const e=3.0,center=highwayCenterZ(x,seed),slope=(highwayCenterZ(x+e,seed)-highwayCenterZ(x-e,seed))/(2*e);
    if(Math.abs(z-center)/Math.hypot(1,slope)<minDistance)return false;
  }
  return true;
}
const MAX_ROAD_HALF_WIDTH=8.2;
function maxRoadHalfWidthForMap(seed){return isHighwayMap(seed)?MAX_ROAD_HALF_WIDTH:6.55;}
function isRoadClearRect(point,halfWidth,halfDepth,seed,kind='nature',yaw=0){
  const roadHalfWidth=maxRoadHalfWidthForMap(seed),margin=kind==='city'?4:6,radius=Math.hypot(halfWidth,halfDepth),safeCenter=roadHalfWidth+margin+radius,cornerThreshold=roadHalfWidth+margin;
  // A threshold query is cheaper than exact loop projection. The maximum road
  // half-width is a conservative bound for all seven road families (including highway).
  if(isRoadClearanceAtLeast(point.x,point.z,seed,safeCenter))return true;
  const cos=Math.cos(yaw),sin=Math.sin(yaw),samples=[[0,0],[-halfWidth,-halfDepth],[halfWidth,-halfDepth],[halfWidth,halfDepth],[-halfWidth,halfDepth]];
  for(const [lx,lz] of samples){
    const px=point.x+lx*cos-lz*sin,pz=point.z+lx*sin+lz*cos;
    if(!isRoadClearanceAtLeast(px,pz,seed,cornerThreshold))return false;
  }
  return true;
}
function isRoadClearCircle(point,radius,seed,clearance=2){
  const roadHalfWidth=maxRoadHalfWidthForMap(seed),edgeThreshold=roadHalfWidth+clearance+radius*.4,safeCenter=roadHalfWidth+clearance+radius;
  if(isRoadClearanceAtLeast(point.x,point.z,seed,safeCenter))return true;
  if(!isRoadClearanceAtLeast(point.x,point.z,seed,roadHalfWidth+clearance))return false;
  for(let i=0;i<8;i++){
    const angle=i/8*Math.PI*2,px=point.x+Math.cos(angle)*radius,pz=point.z+Math.sin(angle)*radius;
    if(!isRoadClearanceAtLeast(px,pz,seed,edgeThreshold))return false;
  }
  return true;
}

function laneIndicesForChunk(crossChunk,alongChunk,spacing,seed=0,axis='horizontal'){
  const alongStart=alongChunk*CHUNK_SIZE,alongEnd=alongStart+CHUNK_SIZE,crossStart=crossChunk*CHUNK_SIZE-7,crossEnd=(crossChunk+1)*CHUNK_SIZE+7;
  const kind=mapKind(seed),diag=axis==='diagonal',step=diag?diagonalRoadSpacing(seed):spacing;
  const alongMid=(alongStart+alongEnd)*.5,projected=diag?diagonalRoadSlope(seed)*alongMid:0;
  const first=Math.floor((crossStart-projected-220-step*.5)/step),last=Math.ceil((crossEnd-projected+220-step*.5)/step),indices=[];
  const at=(u,lane)=>axis==='horizontal'?roadCenterZ(u,lane,seed):axis==='vertical'?roadCenterX(u,lane,seed):diagonalRoadCenterZ(u,lane,seed);
  for(let lane=first;lane<=last;lane++){
    if(!roadLaneEnabled(lane,seed,axis))continue;
    let min=Infinity,max=-Infinity;
    for(let sample=0;sample<=16;sample++){
      const u=lerp(alongStart,alongEnd,sample/16),v=at(u,lane);min=Math.min(min,v);max=Math.max(max,v);
    }
    if(max>=crossStart&&min<=crossEnd)indices.push(lane);
  }
  return indices;
}

function mixColor(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function mixColorInto(out,a,b,t){out[0]=lerp(a[0],b[0],t);out[1]=lerp(a[1],b[1],t);out[2]=lerp(a[2],b[2],t);return out;}

const TERRAIN_MATERIAL_WEIGHTS={plains:[1,0,0,0],forest:[0,1,0,0],desert:[0,0,1,0],alpine:[0,0,0,1],canyon:[0,0,0,1],coast:[0,0,0,0]};
function addTerrain(builder,cx,cz,mapSeed=0,heightAt=terrainHeight){
  const startX=cx*CHUNK_SIZE,startZ=cz*CHUNK_SIZE,step=CHUNK_SIZE/SEGMENTS;
  // Sample one shared height grid with a one-cell border. Reusing those samples for
  // vertex normals avoids four extra multi-octave terrain evaluations per vertex.
  const stride=SEGMENTS+3,heights=new Float32Array(stride*stride);
  for(let z=0;z<stride;z++)for(let x=0;x<stride;x++)heights[z*stride+x]=heightAt(startX+(x-1)*step,startZ+(z-1)*step);
  const grid=[];
  for(let z=1;z<=SEGMENTS+1;z++)for(let x=1;x<=SEGMENTS+1;x++){
    const idx=z*stride+x,h=heights[idx],dx=heights[idx+1]-heights[idx-1],dz=heights[idx+stride]-heights[idx-stride];
    const inv=1/Math.hypot(dx,step*2,dz),normal=[-dx*inv,step*2*inv,-dz*inv];
    const wx=startX+(x-1)*step,wz=startZ+(z-1)*step,vertexBiome=biomeAt(wx,wz,mapSeed),biome=biomeData(vertexBiome);
    const detail=(fbm(wx*.045,wz*.045,8)+1)*.5;
    const detail2=hash2(Math.floor(wx*.29),Math.floor(wz*.29),29);
    const altitude=clamp((h+2)/18,0,1),slope=1-normal[1];
    let color=mixColor(biome.ground,biome.high,clamp(altitude*.48+detail*.25,0,1));
    if(slope>.22)color=mixColor(color,[.39,.38,.34],clamp(slope*1.3,0,.7));
    const variation=(detail-.5)*.10+(detail2-.5)*.035;
    color=color.map(v=>clamp(v+variation,0,1));
    grid.push({p:[wx,h,wz],n:normal,c:color,material:TERRAIN_MATERIAL_WEIGHTS[vertexBiome]||TERRAIN_MATERIAL_WEIGHTS.plains,uv:[wx,wz]});
  }
  for(let z=0;z<SEGMENTS;z++)for(let x=0;x<SEGMENTS;x++){
    const a=z*(SEGMENTS+1)+x,d=a+1,c=a+(SEGMENTS+1),e=c+1,A=grid[a],D=grid[d],C=grid[c],E=grid[e];
    // UVs stay in world XZ and normalized biome weights interpolate component-wise.
    // This blends the actual two biomes at a boundary (e.g. grass directly into sand)
    // without ever inventing an unrelated intermediate material from a numeric ID.
    builder.tri(A.p,C.p,E.p,mixColor(A.c,E.c,.5),[A.material,C.material,E.material],[A.uv,C.uv,E.uv]);
    builder.tri(A.p,E.p,D.p,mixColor(A.c,D.c,.5),[A.material,E.material,D.material],[A.uv,E.uv,D.uv]);
  }
}

// Road vertices sample the terrain under both edges and sit well above the terrain mesh.
// The old centerline-only height could dip below interpolated terrain triangles on slopes,
// causing depth-buffer z-fighting and the characteristic road shimmer.
function prepareRoadPath(points,mapSeed=0,heightAt=terrainHeight){
  for (let i = 0; i < points.length; i++) {
    const point=points[i];point[1]=heightAt(point[0],point[2])+ROAD_LIFT;
  }
}

function roadSegmentInChunk(a,b,axis,crossChunk,alongChunk=0){
  const mx=(a[0]+b[0])*.5,mz=(a[2]+b[2])*.5;
  if(['loop','highway','mountain','coastal'].includes(axis))return Math.floor(mx/CHUNK_SIZE)===crossChunk&&Math.floor(mz/CHUNK_SIZE)===alongChunk;
  const cross=axis==='vertical'?mx:mz;return Math.floor(cross/CHUNK_SIZE)===crossChunk;
}

function addRibbon(builder,points,halfWidth,color,yOffset=0,mapSeed=0,axis='horizontal',crossChunk=0,alongChunk=0,heightAt=terrainHeight){
  const acrossSteps=4;
  const edges = points.map((point, i) => {
    const before = points[Math.max(0, i - 1)], after = points[Math.min(points.length - 1, i + 1)];
    const dx = after[0] - before[0], dz = after[2] - before[2], length = Math.hypot(dx, dz) || 1;
    const nx = -dz / length, nz = dx / length;
    const cross=[];
    for(let j=0;j<=acrossSteps;j++){
      const side=lerp(-halfWidth,halfWidth,j/acrossSteps),x=point[0]+nx*side,z=point[2]+nz*side;
      cross.push([x,heightAt(x,z)+ROAD_LIFT+yOffset,z]);
    }
    return cross;
  });
  // Each segment is assigned to the chunk containing its actual curved centreline,
  // not to the lane's nominal grid row. This prevents missing road sections when a
  // winding route crosses a chunk boundary. Shared halo samples keep both ends exact.
  for (let i = 1; i < edges.length - 2; i++) {
    const a=points[i],b=points[i+1];
    if(!roadSegmentInChunk(a,b,axis,crossChunk,alongChunk))continue;
    for(let j=0;j<acrossSteps;j++)builder.quad(edges[i][j],edges[i+1][j],edges[i+1][j+1],edges[i][j+1],color);
  }
}

function addRoadMarkings(builder,points,yOffset=.05,mapSeed=0,axis='horizontal',crossChunk=0,alongChunk=0,heightAt=terrainHeight,edgeOffset=5.35){
  const yAt=(point,side,nx,nz,extra=0)=>{const x=point[0]+nx*side,z=point[2]+nz*side;return [x,heightAt(x,z)+ROAD_LIFT+yOffset+extra,z];};
  for (let i = 2; i < points.length - 2; i += 6) {
    const a = points[i], b = points[Math.min(i + 2, points.length - 2)];
    if(!roadSegmentInChunk(a,b,axis,crossChunk,alongChunk))continue;
    const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz) || 1;
    const nx = -dz / length, nz = dx / length;
    builder.quad(yAt(a,.07,nx,nz),yAt(b,.07,nx,nz),yAt(b,-.07,nx,nz),yAt(a,-.07,nx,nz),[.64,.62,.48]);
  }
  for (let i = 2; i < points.length - 2; i += 8) {
    const a = points[i], b = points[i + 1], dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz) || 1;
    if(!roadSegmentInChunk(a,b,axis,crossChunk,alongChunk))continue;
    const nx = -dz / length, nz = dx / length;
    for (const side of [-edgeOffset, edgeOffset]) {
      const q = (point, along) => {const x=point[0]+nx*side+dx/length*along,z=point[2]+nz*side+dz/length*along;return [x,heightAt(x,z)+ROAD_LIFT+yOffset+.012,z];};
      builder.quad(q(a, 0), q(b, 0), q(b, .04), q(a, .04), [.73, .72, .65]);
    }
  }
}

function buildLoopRoad(builder,params,mapSeed,cx,cz,heightAt=terrainHeight){
  const points=[];
  for(let i=-1;i<=LOOP_SEGMENTS+1;i++){const [x,z]=loopRoadPoint(i/LOOP_SEGMENTS*Math.PI*2,params);points.push([x,0,z]);}
  prepareRoadPath(points,mapSeed,heightAt);
  // Scenic loops sit a little above older connector roads at crossings, preventing
  // coplanar z-fighting while the suspension samples the same explicit offsets.
  addRibbon(builder,points,6.55,[.25,.26,.24],0,mapSeed,'loop',cx,cz,heightAt);
  addRibbon(builder,points,ROAD_HALF_WIDTH,[.075,.083,.091],.045,mapSeed,'loop',cx,cz,heightAt);
  addRoadMarkings(builder,points,.08,mapSeed,'loop',cx,cz,heightAt);
}

function highwayCenterZ(x,seed=0){
  const spacing=roadGridSpacing(seed),phase=seed*.021;
  return spacing*1.5+40*Math.sin(x*.00062+phase)+12*Math.sin(x*.0014-phase*.4);
}
function highwayBridgeOffset(x,z,seed=0){
  const distance=distanceToBaseRoad(x,z,seed);
  return distance<180?8*(1-smoothstep(18,180,distance)):0;
}
const MOUNTAIN_LEG_LENGTH=82.63,MOUNTAIN_TURN_RADIUS=18,MOUNTAIN_TURN_LENGTH=Math.PI*MOUNTAIN_TURN_RADIUS,MOUNTAIN_CYCLE=MOUNTAIN_LEG_LENGTH+MOUNTAIN_TURN_LENGTH,MOUNTAIN_TOTAL=MOUNTAIN_LEG_LENGTH*4+MOUNTAIN_TURN_LENGTH*3;
function mountainRouteParams(seed){return {baseX:120+(seed%5)*9,baseZ:-70+(seed%3)*16,leg:MOUNTAIN_LEG_LENGTH,radius:MOUNTAIN_TURN_RADIUS};}
function mountainRoutePoint(distance,seed){
  const p=mountainRouteParams(seed),s=clamp(distance,0,MOUNTAIN_TOTAL),cycle=MOUNTAIN_CYCLE,leg=Math.min(3,Math.floor(s/cycle)),local=s-leg*cycle,dir=leg%2===0?1:-1,startX=p.baseX-dir*p.leg*.5,endX=p.baseX+dir*p.leg*.5,lineZ=p.baseZ+leg*p.radius*2;
  if(local<=p.leg){const x=startX+dir*local;return {x,z:lineZ,tangent:[dir,0],distance:s,leg,turn:false};}
  const phi=(local-p.leg)/p.radius,centerZ=lineZ+p.radius;
  return {x:endX+dir*p.radius*Math.sin(phi),z:centerZ-p.radius*Math.cos(phi),tangent:[dir*Math.cos(phi),Math.sin(phi)],distance:s,leg,turn:true};
}
function mountainRoadInfo(x,z,seed){
  const p=mountainRouteParams(seed),candidates=[];
  for(let leg=0;leg<4;leg++){
    const dir=leg%2===0?1:-1,startX=p.baseX-dir*p.leg*.5,endX=p.baseX+dir*p.leg*.5,lineZ=p.baseZ+leg*p.radius*2;
    const along=clamp((x-startX)*dir,0,p.leg),cx=startX+dir*along,cz=lineZ,tangent=[dir,0],normal=[0,dir],offset=(x-cx)*normal[0]+(z-cz)*normal[1];
    candidates.push({distance:Math.abs(offset),offset,tangent,normal,centerX:cx,centerZ:cz,routeDistance:leg*MOUNTAIN_CYCLE+along});
    if(leg<3){
      const arcX=endX,centerZ=lineZ+p.radius,rawPhi=Math.atan2(dir*(x-arcX)/p.radius,(centerZ-z)/p.radius),phi=clamp(rawPhi,0,Math.PI),acx=arcX+dir*p.radius*Math.sin(phi),acz=centerZ-p.radius*Math.cos(phi),at=[dir*Math.cos(phi),Math.sin(phi)],an=[-at[1],at[0]],ao=(x-acx)*an[0]+(z-acz)*an[1];
      candidates.push({distance:Math.abs(ao),offset:ao,tangent:at,normal:an,centerX:acx,centerZ:acz,routeDistance:leg*MOUNTAIN_CYCLE+p.leg+phi*p.radius});
    }
  }
  const best=candidates.reduce((a,b)=>b.distance<a.distance?b:a,candidates[0]);
  return { ...best,axis:'mountain',...ROAD_TYPES.mountain };
}
function addOffsetStripe(builder,points,side,width,color,yOffset,mapSeed,axis,cx,cz,heightAt,stride=1){
  for(let i=0;i<points.length-1;i+=stride){const a=points[i],b=points[i+1];if(!roadSegmentInChunk(a,b,axis,cx,cz))continue;const dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz)||1,nx=-dz/length,nz=dx/length;
    const q=(point,offset)=>{const x=point[0]+nx*offset,z=point[2]+nz*offset;return [x,heightAt(x,z)+ROAD_LIFT+yOffset,z];};
    builder.quad(q(a,side-width*.5),q(b,side-width*.5),q(b,side+width*.5),q(a,side+width*.5),color);
  }
}
function addHighwayGuardrails(builder,points,mapSeed,cx,cz,heightAt){
  for(let i=0;i<points.length-1;i++){const a=points[i],b=points[i+1];if(!roadSegmentInChunk(a,b,'highway',cx,cz))continue;const dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz)||1,nx=-dz/length,nz=dx/length;
    for(const side of [-1,1]){const x0=a[0]+nx*side*7.95,z0=a[2]+nz*side*7.95,x1=b[0]+nx*side*7.95,z1=b[2]+nz*side*7.95,y0=heightAt(x0,z0)+ROAD_LIFT+.02,y1=heightAt(x1,z1)+ROAD_LIFT+.02;
      builder.quad([x0,y0,z0],[x1,y1,z1],[x1,y1+.78,z1],[x0,y0+.78,z0],[.38,.43,.45]);
      if(i%3===0){const px=(x0+x1)*.5,pz=(z0+z1)*.5,py=(y0+y1)*.5;builder.quad([px-.055,py-.05,pz-.055],[px+.055,py-.05,pz+.055],[px+.055,py+.72,pz+.055],[px-.055,py+.72,pz-.055],[.28,.32,.34]);}
    }
  }
}
function addRetainingWalls(builder,points,seed,cx,cz,heightAt){
  for(let i=0;i<points.length-1;i++){const a=points[i],b=points[i+1],s=(a[3]||0);if(s%MOUNTAIN_CYCLE<MOUNTAIN_LEG_LENGTH)continue;if(!roadSegmentInChunk(a,b,'mountain',cx,cz))continue;
    const dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz)||1,nx=dz/length,nz=-dx/length,side=(Math.floor(s/MOUNTAIN_CYCLE)%2===0)?-1:1;
    const x0=a[0]+nx*side*5.35,z0=a[2]+nz*side*5.35,x1=b[0]+nx*side*5.35,z1=b[2]+nz*side*5.35,y0=heightAt(x0,z0)+ROAD_LIFT,y1=heightAt(x1,z1)+ROAD_LIFT;
    builder.quad([x0,y0,z0],[x1,y1,z1],[x1,y1+2.5,z1],[x0,y0+2.5,z0],[.42,.39,.34]);
  }
}
function buildSpecialRoadPath(builder,points,type,mapSeed,cx,cz,heightAt){
  const config=ROAD_TYPES[type],roadHeight=type==='highway'?(x,z)=>heightAt(x,z)+highwayBridgeOffset(x,z,mapSeed):heightAt;
  prepareRoadPath(points,mapSeed,roadHeight);
  addRibbon(builder,points,config.halfWidth,[.25,.26,.24],config.shoulderOffset,mapSeed,type,cx,cz,roadHeight);
  addRibbon(builder,points,config.asphaltHalfWidth,[.07,.085,.10],config.roadOffset,mapSeed,type,cx,cz,roadHeight);
  addRoadMarkings(builder,points,config.roadOffset+.035,mapSeed,type,cx,cz,roadHeight,config.asphaltHalfWidth-.35);
  if(type==='highway'){
    addOffsetStripe(builder,points,-.17,.10,[.88,.77,.39],.075,mapSeed,type,cx,cz,roadHeight,1);
    addOffsetStripe(builder,points,.17,.10,[.88,.77,.39],.075,mapSeed,type,cx,cz,roadHeight,1);
    addOffsetStripe(builder,points,-3.75,.07,[.78,.79,.75],.075,mapSeed,type,cx,cz,roadHeight,6);
    addOffsetStripe(builder,points,3.75,.07,[.78,.79,.75],.075,mapSeed,type,cx,cz,roadHeight,6);
    addHighwayGuardrails(builder,points,mapSeed,cx,cz,roadHeight);
  }
  if(type==='mountain')addRetainingWalls(builder,points,mapSeed,cx,cz,roadHeight);
}
function buildSpecialRoads(builder,cx,cz,mapSeed,heightAt){
  const sx=cx*CHUNK_SIZE,sz=cz*CHUNK_SIZE;
  if(isHighwayMap(mapSeed)){
    const path=[];for(let x=sx-48;x<=sx+CHUNK_SIZE+48;x+=8)path.push([x,0,highwayCenterZ(x,mapSeed)]);
    buildSpecialRoadPath(builder,path,'highway',mapSeed,cx,cz,heightAt);
  }
  if(isMountainMap(mapSeed)){
    const path=[];for(let distance=0;distance<=MOUNTAIN_TOTAL;distance+=5){const point=mountainRoutePoint(distance,mapSeed);path.push([point.x,0,point.z,distance]);}
    if(path.at(-1)?.[3]!==MOUNTAIN_TOTAL){const point=mountainRoutePoint(MOUNTAIN_TOTAL,mapSeed);path.push([point.x,0,point.z,MOUNTAIN_TOTAL]);}
    buildSpecialRoadPath(builder,path,'mountain',mapSeed,cx,cz,heightAt);
  }
  if(isCoastalMap(mapSeed)){
    const path=[];for(let x=sx-48;x<=sx+CHUNK_SIZE+48;x+=8)path.push([x,0,coastalRoadCenterZ(x,mapSeed)]);
    buildSpecialRoadPath(builder,path,'coastal',mapSeed,cx,cz,heightAt);
  }
}

function nearestBaseRoadInfo(x,z,seed){
  const spacing=roadGridSpacing(seed),row=Math.round((z-spacing*.5)/spacing),col=Math.round((x-spacing*.5)/spacing),kind=mapKind(seed),e=CHUNK_SIZE/ROAD_STEPS,laneRadius=kind==='city'?1:2,candidates=[];
  for(let r=row-laneRadius;r<=row+laneRadius;r++)if(roadLaneEnabled(r,seed,'horizontal')){
    const centerZ=roadCenterZ(x,r,seed),offset=z-centerZ,slope=(roadCenterZ(x+e,r,seed)-roadCenterZ(x-e,r,seed))/(2*e),inv=1/Math.hypot(1,slope);
    candidates.push({distance:Math.abs(offset)*inv,offset,tangent:[inv,slope*inv],normal:[-slope*inv,inv],axis:'horizontal',row:r,centerX:x,centerZ,...roadTypeData('horizontal',roadLaneIsSecondary(r,seed))});
  }
  for(let c=col-laneRadius;c<=col+laneRadius;c++)if(roadLaneEnabled(c,seed,'vertical')){
    const centerX=roadCenterX(z,c,seed),offset=x-centerX,slope=(roadCenterX(z+e,c,seed)-roadCenterX(z-e,c,seed))/(2*e),inv=1/Math.hypot(1,slope);
    candidates.push({distance:Math.abs(offset)*inv,offset,tangent:[slope*inv,inv],normal:[inv,-slope*inv],axis:'vertical',column:c,centerX,centerZ:z,...{...roadTypeData('vertical',roadLaneIsSecondary(c,seed)),roadOffset:.025,shoulderOffset:-.035}});
  }
  if(kind!=='city'){
    const diagSpacing=diagonalRoadSpacing(seed),baseLane=Math.round((z-diagonalRoadSlope(seed)*x)/diagSpacing);
    for(let d=-2;d<=2;d++){
      const lane=baseLane+d;if(!roadLaneEnabled(lane,seed,'diagonal'))continue;
      const centerZ=diagonalRoadCenterZ(x,lane,seed),offset=z-centerZ,slope=(diagonalRoadCenterZ(x+e,lane,seed)-diagonalRoadCenterZ(x-e,lane,seed))/(2*e),inv=1/Math.hypot(1,slope);
      candidates.push({distance:Math.abs(offset)*inv,offset,tangent:[inv,slope*inv],normal:[-slope*inv,inv],axis:'diagonal',lane,centerX:x,centerZ,...ROAD_TYPES.diagonal});
    }
  }
  return candidates.reduce((best,item)=>item.distance<best.distance?item:best,candidates[0]||{distance:Infinity,tangent:[0,1],normal:[1,0],axis:'none',centerX:x,centerZ:z,...ROAD_TYPES.primary});
}
function addRiverBridgeSpans(builder,cx,cz,mapSeed,heightAt){
  if(mapKind(mapSeed)==='city'||mapKind(mapSeed)==='village')return 0;
  const sx=cx*CHUNK_SIZE,sz=cz*CHUNK_SIZE;let count=0,last=null;
  for(let x=sx-12;x<=sx+CHUNK_SIZE+12;x+=4){
    const river=riverInfoAt(x,0,mapSeed),z=river.centerZ,road=nearestBaseRoadInfo(x,z,mapSeed),parallel=Math.abs(road.tangent[0]*river.tangent[0]+road.tangent[1]*river.tangent[1]);
    if(road.distance>5.5||parallel>.72)continue;
    const crossX=road.axis==='vertical'?road.centerX:x,crossZ=road.axis==='horizontal'?road.centerZ:road.axis==='diagonal'?road.centerZ:z;
    if(Math.floor(crossX/CHUNK_SIZE)!==cx||Math.floor(crossZ/CHUNK_SIZE)!==cz)continue;
    if(last&&Math.hypot(crossX-last[0],crossZ-last[1])<30)continue;
    const tangent=road.tangent,normal=road.normal,span=river.halfWidth+4.5,half=road.asphaltHalfWidth,deckY=heightAt(crossX,crossZ)+ROAD_LIFT+road.roadOffset+.075;
    const point=(along,side,y=deckY)=>[crossX+tangent[0]*along+normal[0]*side,y,crossZ+tangent[1]*along+normal[1]*side];
    builder.quad(point(-span,-half),point(span,-half),point(span,half),point(-span,half),[.10,.12,.13]);
    for(const side of [-1,1]){
      const edge=side*(half+.42),topEdge=side*(half+.42),inner=side*(half-.18);
      builder.quad(point(-span,edge),point(span,edge),point(span,edge,deckY+.78),point(-span,edge,deckY+.78),[.42,.45,.45]);
      builder.quad(point(-span,inner,deckY-.34),point(span,inner,deckY-.34),point(span,inner,deckY-.08),point(-span,inner,deckY-.08),[.28,.31,.31]);
    }
    for(let post=-1;post<=1;post+=2){const along=post*span*.78;for(const side of [-1,1])builder.quad(point(along,side*(half+.50)),point(along+.16,side*(half+.50)),point(along+.16,side*(half+.50),deckY+.92),point(along,side*(half+.50),deckY+.92),[.32,.35,.36]);}
    last=[crossX,crossZ];count++;
  }
  return count;
}

function buildRoads(gl,cx,cz,mapSeed=0,heightAt=terrainHeight,detailLevel=0){
  const builder=new MeshBuilder(),sx=cx*CHUNK_SIZE,sz=cz*CHUNK_SIZE,steps=detailLevel>=3?10:detailLevel>=2?18:detailLevel===1?26:ROAD_STEPS,kind=mapKind(mapSeed),spacing=roadGridSpacing(mapSeed);
  // Build every road ribbon from the same triangulated terrain surface used by
  // tyre contact queries. This avoids smoothing the ground differently beneath roads.
  const meshHeightAt=(x,z)=>terrainMeshHeightAt(x,z,heightAt);
  const buildPath=(lane,axis)=>{
    const vertical=axis==='vertical',diag=axis==='diagonal',crossChunk=vertical?cx:cz,path=[];
    for(let i=-1;i<=steps+1;i++){
      const along=(vertical?sz:sx)+i/steps*CHUNK_SIZE;
      path.push(vertical?[roadCenterX(along,lane,mapSeed),0,along]:[along,0,diag?diagonalRoadCenterZ(along,lane,mapSeed):roadCenterZ(along,lane,mapSeed)]);
    }
    prepareRoadPath(path,mapSeed,meshHeightAt);
    const secondary=roadLaneIsSecondary(lane,mapSeed),roadType=roadTypeData(axis,secondary),half=roadType.halfWidth,asphaltHalf=roadType.asphaltHalfWidth;
    const shoulderOffset=vertical&&axis!=='diagonal'?-.035:roadType.shoulderOffset,roadOffset=vertical&&axis!=='diagonal'?.025:roadType.roadOffset,markingOffset=roadOffset+.035;
    addRibbon(builder,path,half,[.25,.26,.24],shoulderOffset,mapSeed,axis,crossChunk,0,meshHeightAt);
    addRibbon(builder,path,asphaltHalf,secondary?[.085,.091,.097]:[.075,.083,.091],roadOffset,mapSeed,axis,crossChunk,0,meshHeightAt);
    addRoadMarkings(builder,path,markingOffset,mapSeed,axis,crossChunk,0,meshHeightAt,asphaltHalf-.35);
  };
  const horizontalLanes=laneIndicesForChunk(cz,cx,spacing,mapSeed,'horizontal'),verticalLanes=laneIndicesForChunk(cx,cz,spacing,mapSeed,'vertical');
  for(const row of horizontalLanes)buildPath(row,'horizontal');
  for(const col of verticalLanes)buildPath(col,'vertical');
  if(kind!=='city'){
    for(const lane of laneIndicesForChunk(cz,cx,diagonalRoadSpacing(mapSeed),mapSeed,'diagonal'))buildPath(lane,'diagonal');
    const ix0=Math.floor((sx+CHUNK_SIZE*.5)/LOOP_SPACING),iz0=Math.floor((sz+CHUNK_SIZE*.5)/LOOP_SPACING);
    for(let iz=iz0-1;iz<=iz0+1;iz++)for(let ix=ix0-1;ix<=ix0+1;ix++){
      const params=loopRoadParams(ix,iz,mapSeed),pad=82;
      if(params.cx+params.rx+pad<sx||params.cx-params.rx-pad>sx+CHUNK_SIZE||params.cz+params.rz+pad<sz||params.cz-params.rz-pad>sz+CHUNK_SIZE)continue;
      buildLoopRoad(builder,params,mapSeed,cx,cz,meshHeightAt);
    }
  }
  buildSpecialRoads(builder,cx,cz,mapSeed,meshHeightAt);
  const bridgeCount=addRiverBridgeSpans(builder,cx,cz,mapSeed,meshHeightAt),mesh=builder.toMesh(gl);if(mesh)mesh.bridgeCount=bridgeCount;
  return mesh;
}

function addTree(trunkBuilder, foliageBuilder, x, y, z, scale, biome, seed, detailLevel=0) {
  const foliage = biome.tree;
  const lod=Math.max(0,Math.min(3,detailLevel|0));
  // Preserve every deterministic tree placement while reducing polygon count
  // for trees that are rendered farther from the player.
  const sphereSegments=[6,5,4,4][lod],sphereRings=[4,3,3,2][lod],coneSegments=[6,5,4,4][lod],trunkSegments=[8,7,6,5][lod];
  const trunk = [.21 + rand(seed, 4) * .09, .14 + rand(seed, 5) * .07, .075];
  const lean = (rand(seed, 8) - .5) * scale * .12;
  trunkBuilder.cylinder(x, y + scale * .52, z, scale * .12, scale * 1.05, trunk, trunkSegments, scale * .075);
  if (biome.name === 'КРАСНАЯ ПУСТЫНЯ') {
    trunkBuilder.cylinder(x, y + scale * .94, z, scale * .17, scale * .9, [.29, .37, .14], trunkSegments, scale * .13);
    trunkBuilder.cylinder(x + scale * .18, y + scale * .88, z + lean, scale * .13, scale * .54, [.30, .39, .15], trunkSegments, scale * .10);
    trunkBuilder.cylinder(x - scale * .18, y + scale * .70, z - lean, scale * .12, scale * .47, [.28, .36, .13], trunkSegments, scale * .09);
    return;
  }
  if (biome.name === 'СЕВЕРНЫЙ ХРЕБЕТ') {
    for (let k = 0; k < 4; k++) {
      const crown = scale * (.48 - k * .085), cy = y + scale * (.58 + k * .27);
      foliageBuilder.cone(x + lean * k * .25, cy, z, crown, scale * .88, mixColor(foliage, [.045, .12, .09], k * .12), coneSegments);
    }
    return;
  }
  if (biome.name === 'ЛАЗУРНОЕ ПОБЕРЕЖЬЕ') {
    trunkBuilder.cylinder(x, y + scale * .87, z, scale * .085, scale * 1.55, [.43, .31, .17], trunkSegments, scale * .045);
    for (let k = 0; k < 7; k++) {
      const a = k * Math.PI * 2 / 7, ex = x + Math.cos(a) * scale * .65, ez = z + Math.sin(a) * scale * .65;
      foliageBuilder.cone(ex, y + scale * (1.52 - Math.abs(Math.sin(a)) * .08), ez, scale * .16, scale * .65, mixColor(foliage, [.07, .20, .13], .24), coneSegments);
    }
    return;
  }
  // Four broadleaf silhouettes vary the canopy profile and break up repeated tree lines.
  const crownY=y+scale*.88,style=Math.floor(rand(seed,24)*6),leafA=mixColor(foliage,[.36,.47,.21],.18),leafB=mixColor(foliage,[.04,.17,.09],.14),leafC=mixColor(foliage,[.53,.58,.28],.16);
  if(style===0){
    foliageBuilder.sphere(x,crownY,z,scale*.48,foliage,sphereSegments,sphereRings);foliageBuilder.sphere(x+scale*.27,crownY-scale*.12,z-scale*.12,scale*.32,leafA,sphereSegments,sphereRings);foliageBuilder.sphere(x-scale*.24,crownY-scale*.09,z+scale*.17,scale*.30,leafB,sphereSegments,sphereRings);foliageBuilder.sphere(x+lean,crownY+scale*.22,z+scale*.08,scale*.25,leafC,sphereSegments,sphereRings);
  }else if(style===1){
    foliageBuilder.sphere(x,crownY+scale*.12,z,scale*.55,leafA,sphereSegments,sphereRings);for(let k=0;k<5;k++){const a=k*Math.PI*2/5;foliageBuilder.sphere(x+Math.cos(a)*scale*.38,crownY-scale*.05,z+Math.sin(a)*scale*.38,scale*.29,k%2?leafB:foliage,sphereSegments,sphereRings);}foliageBuilder.sphere(x,crownY+scale*.43,z,scale*.24,leafC,sphereSegments,sphereRings);
  }else if(style===2){
    foliageBuilder.sphere(x,crownY+scale*.25,z,scale*.37,leafA,sphereSegments,sphereRings);foliageBuilder.sphere(x+scale*.12,crownY+scale*.66,z-scale*.05,scale*.30,foliage,sphereSegments,sphereRings);foliageBuilder.sphere(x-scale*.18,crownY-scale*.12,z+scale*.08,scale*.34,leafB,sphereSegments,sphereRings);foliageBuilder.sphere(x+scale*.34,crownY+scale*.08,z-scale*.12,scale*.26,leafC,sphereSegments,sphereRings);
  }else if(style===3){
    trunkBuilder.cylinder(x,y+scale*.80,z,scale*.055,scale*.92,[.20,.13,.075],trunkSegments,scale*.04);for(let k=0;k<4;k++){const a=k*Math.PI*.5+.35,ex=x+Math.cos(a)*scale*.32,ez=z+Math.sin(a)*scale*.32;foliageBuilder.sphere(ex,crownY+scale*.13+(k%2)*scale*.09,ez,scale*.36,k%2?leafC:leafB,sphereSegments,sphereRings);}
  }else if(style===4){
    foliageBuilder.cone(x,crownY+scale*.42,z,scale*.58,scale*.92,leafB,coneSegments);foliageBuilder.cone(x+lean*.5,crownY+scale*.88,z,scale*.39,scale*.72,leafA,coneSegments);
  }else{
    foliageBuilder.sphere(x,crownY+scale*.18,z,scale*.57,leafB,sphereSegments,sphereRings);foliageBuilder.sphere(x+scale*.18,crownY+scale*.46,z-scale*.12,scale*.34,leafC,sphereSegments,sphereRings);foliageBuilder.sphere(x-scale*.30,crownY-scale*.08,z+scale*.16,scale*.28,leafA,sphereSegments,sphereRings);
  }
}

function addRock(builder, x, y, z, scale, color, seed, detailLevel=0) {
  const segments=[5,4,4,3][Math.max(0,Math.min(3,detailLevel|0))],rings=[3,3,2,2][Math.max(0,Math.min(3,detailLevel|0))];
  // The low hemisphere of the blended sphere extends 0.42 * scale below its base.
  // Reject it when that visible geometry would enter the sea even if its origin is dry.
  if(y-scale*.42<=WATER_LEVEL+.08)return false;
  const shade = .82 + rand(seed, 2) * .27;
  const c = color.map(v => v * shade);
  builder.sphere(x, y + scale * .30, z, scale * .72, c, segments, rings);
  builder.box(x + scale * .12, y + scale * .18, z - scale * .08, scale * 1.15, scale * .34, scale * .78, color.map(v => v * .86));
  builder.sphere(x - scale * .35, y + scale * .24, z + scale * .24, scale * .34, color.map(v => v * 1.06), Math.max(3,segments-1), Math.max(2,rings-1));
  return true;
}

function addGrassClump(builder,x,y,z,scale,color,seed,detailLevel=0){
  const lod=Math.max(0,Math.min(3,detailLevel|0)),style=Math.floor(rand(seed,1)*5),bladeTable=[[6,5,3,8,4],[4,4,2,5,3],[3,3,2,4,2],[2,2,1,3,2]][lod],blades=bladeTable[style],wind=(rand(seed,2)-.5)*.22;
  for(let i=0;i<blades;i++){
    const a=rand(seed,10+i)*Math.PI*2,rad=scale*(.05+rand(seed,20+i)*.17),bx=x+Math.cos(a)*rad,bz=z+Math.sin(a)*rad;
    const h=scale*(style===0?.48+rand(seed,30+i)*.50:style===1?.32+rand(seed,30+i)*.36:style===2?.25+rand(seed,30+i)*.32:style===3?.58+rand(seed,30+i)*.54:.34+rand(seed,30+i)*.38);
    const width=scale*(style===0?.045:style===1?.065:style===2?.09:style===3?.038:.075),lean=wind+(.10+rand(seed,40+i)*.22)*Math.cos(a+.6);
    const dx=Math.cos(a)*width,dz=Math.sin(a)*width,tip=[bx+Math.cos(a+.55)*h*lean,y+h,bz+Math.sin(a+.55)*h*lean];
    const tint=mixColor(color,style===2||style===4?[.63,.54,.26]:style===3?[.48,.62,.27]:[.55,.68,.31],rand(seed,50+i)*.34);
    builder.tri([bx-dx,y,bz-dz],[bx+dx,y,bz+dz],tip,tint);
    if(style!==2&&style!==4){const a2=a+Math.PI*.5,dx2=Math.cos(a2)*width*.72,dz2=Math.sin(a2)*width*.72;builder.tri([bx-dx2,y,bz-dz2],[bx+dx2,y,bz+dz2],[tip[0]-Math.sin(a)*h*.10,tip[1]*.985,tip[2]+Math.cos(a)*h*.10],mixColor(tint,[.20,.29,.12],.18));}
  }
}

function addShrub(builder, x, y, z, scale, color, seed, detailLevel=0) {
  const lod=Math.max(0,Math.min(3,detailLevel|0)),segments=[5,4,4,3][lod],rings=[3,3,2,2][lod];
  const style=Math.floor(rand(seed,4)*4),tint=mixColor(color,[.54,.48,.27],rand(seed,3)*.3),dark=mixColor(tint,[.08,.20,.10],.28),light=mixColor(tint,[.72,.67,.35],.22);
  if(style===0){builder.sphere(x,y+scale*.26,z,scale*.31,tint,segments,rings);builder.sphere(x+scale*.22,y+scale*.22,z+scale*.08,scale*.23,dark,segments,rings);builder.sphere(x-scale*.2,y+scale*.18,z-scale*.12,scale*.2,light,segments,rings);}
  else if(style===1){for(let i=0;i<5;i++){const a=i*Math.PI*2/5,r=scale*(.16+rand(seed,20+i)*.08);builder.sphere(x+Math.cos(a)*r,y+scale*(.24+rand(seed,30+i)*.12),z+Math.sin(a)*r,scale*(.18+rand(seed,40+i)*.05),i%2?dark:tint,segments,rings);}}
  else if(style===2){builder.cone(x,y+scale*.43,z,scale*.34,scale*.78,dark,Math.max(3,segments+1));builder.cone(x+scale*.12,y+scale*.65,z-scale*.08,scale*.25,scale*.58,light,Math.max(3,segments+1));}
  else{builder.sphere(x,y+scale*.22,z,scale*.29,tint,segments,rings);for(let i=0;i<4;i++){const a=i*Math.PI*.5;builder.sphere(x+Math.cos(a)*scale*.25,y+scale*.36,z+Math.sin(a)*scale*.25,scale*.17,light,segments,rings);}}
}

function houseDimensions(size,style){
  if(style>=22){
    return {width:size*([1.9,1.75,1.35,1.65,1.2,1.15,1.25,1.1,1.35,1.8,2.4,2.5,1.65,1.6,1.7,1.85,1.35,1.5,1.05,1.3,2.2,1.8,2.0,1.15,1.5,1.8][style-22]),depth:size*([1.55,1.45,1.6,1.25,1.2,1.2,1.15,1.1,1.45,1.35,1.2,1.4,1.55,1.3,1.15,1.4,1.25,1.5,1.15,1.6,1.25,1.45,1.4,1.1,1.2,1.6][style-22])};
  }
  return {width:size*([1,1.38,1.12,1.28,1.06,.94,1.42,1.20,1.06,1.62,.98,1.10,1.48,1.02,1.72,1.26,1.26,1.44,1.78,1.12,1.58,1.36][style%22]),depth:size*([.95,1.15,1.12,1.02,1.16,1.0,1.10,1.08,.92,1.18,1.26,1.18,1.16,.98,1.32,1.10,1.18,1.10,1.28,1.34,1.12,1.42][style%22])};
}
function urbanBuildingDimensions(seed,variant){
  const style=variant%8;
  return {width:style===3?13+rand(seed,1)*8:11+rand(seed,1)*14,depth:style===3?13+rand(seed,2)*8:10+rand(seed,2)*13};
}

function addHouse(wallsBuilder, detailBuilder, x, y, z, size, seed, variant = 0, siteProfile = null) {
  // Forty-eight silhouettes: legacy rural/urban forms plus civic, industrial,
  // transport, coastal and utility landmarks. All stay in the shared chunk meshes.
  const style=((variant%48)+48)%48;
  const wallPalettes=[[.50,.43,.32],[.66,.57,.42],[.43,.46,.44],[.46,.24,.17],[.39,.43,.42],[.68,.69,.65],[.54,.47,.34],[.76,.65,.48],[.56,.48,.40],[.62,.60,.52],[.38,.43,.39],[.40,.42,.45],[.56,.61,.62],[.70,.62,.48],[.48,.37,.29],[.72,.69,.60],[.34,.27,.21],[.62,.68,.70],[.42,.43,.40],[.72,.79,.78],[.53,.42,.29],[.46,.40,.33]];
  const wallBase=wallPalettes[style%22],wall=wallBase.map((v,i)=>clamp(v+(rand(seed,i+1)-.5)*.12,0,1));
  const roofPalettes=[[.18,.20,.22],[.23,.25,.26],[.19,.22,.24],[.34,.12,.09],[.16,.19,.24],[.22,.25,.27],[.30,.22,.15],[.52,.29,.15],[.22,.18,.16],[.28,.31,.33],[.24,.28,.24],[.20,.24,.29],[.12,.19,.22],[.28,.22,.18],[.19,.15,.13],[.36,.31,.24],[.16,.13,.11],[.10,.18,.23],[.20,.22,.24],[.22,.29,.32],[.24,.18,.13],[.25,.27,.24]],roof=roofPalettes[style%22];
  const {width:w,depth:d}=houseDimensions(size,style);
  addBuildingFoundation(wallsBuilder,siteProfile);
  const h=size*([.82,.82,.76,1.0,1.12,.78,.88,.94,1.18,.72,.92,1.06,.90,1.28,.78,1.12,1.18,1.30,.88,.82,.94,1.16][style%22]);
  const pitched=[0,3,4,6,7,8,10,11,12,13,14,15,16,19,21].includes(style);
  if(style>=22){
    // The shared footprint dimensions above are also used by road clearance.
    const tall=size*([.62,1.35,1.25,1.55,1.0,1.15,1.9,1.45,1.55,1.3,1.15,.95,.9,1.35,2.1,.82,1.25,1.05,1.75,1.55,1.15,1.25,.78,.82,1.55,1.0][style-22]);
    const dark=[.18,.21,.22],trim=[.64,.59,.46],glass=[.10,.24,.29],metal=[.35,.39,.40],warm=[.76,.67,.48];
    const body=style===22?[.72,.70,.60]:style===23?[.72,.66,.52]:style===24?[.66,.62,.56]:style===26?[.52,.55,.53]:style===28?[.78,.75,.62]:wall;
    wallsBuilder.box(x,y+tall*.44,z,w,tall*.88,d,body);
    detailBuilder.box(x,y+tall*.91,z,w*1.06,.15,d*1.06,roof);
    // Variant-specific landmark geometry. Facades and roofs remain separate meshes.
    if(style===22){ // Gas station: four-post canopy, pumps, screens and price pylon.
      detailBuilder.box(x,y+tall*1.2,z-d*.22,w*1.45,.18,d*.88,[.82,.81,.72]);
      for(const sx of [-1,1])for(const sz of [-1,1])detailBuilder.box(x+sx*w*.58,y+tall*.70,z+sz*d*.48,.12,tall*1.25,.12,metal);
      const pumps=2+Math.floor(rand(seed,22)*3);for(let i=0;i<pumps;i++){const px=x-w*.42+(i/(pumps-1||1))*w*.84;detailBuilder.box(px,y+tall*.30,z-d*.48,.34,.68,.28,[.80,.79,.69]);detailBuilder.box(px,y+tall*.52,z-d*.635,.23,.13,.025,glass);}
      detailBuilder.box(x+w*.72,y+tall*.84,z+d*.18,.22,tall*1.55,.22,metal);detailBuilder.box(x+w*.72,y+tall*1.36,z+d*.18,.72,.46,.10,[.78,.17,.10]);
    }else if(style===23){ // School, two floors, courtyard, flagpole and bell tower.
      detailBuilder.box(x,y+tall*.53,z,w*1.02,tall*.045,d*1.16,[.39,.42,.40]);
      for(let floor=0;floor<2;floor++)for(let col=0;col<5;col++)detailBuilder.box(x-w*.40+col*w*.20,y+tall*(.31+floor*.43),z-d*.515,.30,.42,.035,glass);
      detailBuilder.box(x+w*.36,y+tall*1.22,z+d*.32,w*.22,tall*.75,d*.22,body);detailBuilder.cone(x+w*.36,y+tall*1.66,z+d*.32,w*.18,.46,roof,4);
      detailBuilder.cylinder(x-w*.68,y+tall*.9,z+d*.45,.035,tall*1.8,metal,7,.035);detailBuilder.quad([x-w*.66,y+tall*1.72,z+d*.45],[x-w*.33,y+tall*1.63,z+d*.45],[x-w*.33,y+tall*1.48,z+d*.45],[x-w*.66,y+tall*1.56,z+d*.45],[.76,.16,.12]);
    }else if(style===24){ // Church nave, pitched roof, spire/cross and stained glass.
      detailBuilder.quad([x-w*.62,y+tall*.82,z-d*.58],[x,y+tall*1.38,z-d*.58],[x,y+tall*1.38,z+d*.58],[x-w*.62,y+tall*.82,z+d*.58],roof);
      detailBuilder.quad([x,y+tall*1.38,z-d*.58],[x+w*.62,y+tall*.82,z-d*.58],[x+w*.62,y+tall*.82,z+d*.58],[x,y+tall*1.38,z+d*.58],roof);
      detailBuilder.box(x,y+tall*1.42,z-d*.70,w*.23,tall*.92,d*.22,body);detailBuilder.cone(x,y+tall*2.03,z-d*.70,w*.20,.85,roof,8);
      detailBuilder.cylinder(x,y+tall*2.42,z-d*.70,.035,.54,metal,6,.035);detailBuilder.box(x,y+tall*2.48,z-d*.70,.38,.045,.045,warm);detailBuilder.box(x,y+tall*2.39,z-d*.70,.045,.28,.045,warm);
      detailBuilder.box(x,y+tall*.43,z-d*.595,.42,.56,.035,[.18,.38,.48]);detailBuilder.box(x,y+tall*.43,z-d*.62,.06,.62,.04,warm);
    }else if(style===25){ // Town hall portico and clock tower.
      for(let i=0;i<4;i++)detailBuilder.cylinder(x-w*.36+i*w*.24,y+tall*.48,z-d*.67,.10,tall*.96,trim,10,.10);
      detailBuilder.box(x,y+tall*.98,z-d*.68,w*.98,.16,.24,roof);detailBuilder.box(x+w*.30,y+tall*1.48,z+d*.22,w*.32,tall*1.7,d*.32,body);
      detailBuilder.box(x+w*.30,y+tall*2.02,z+d*.045,.44,.44,.035,[.88,.83,.65]);detailBuilder.cylinder(x+w*.30,y+tall*2.02,z+d*.015,.025,.025,[.22,.22,.20],8,.025);
      detailBuilder.cone(x+w*.30,y+tall*2.40,z+d*.22,w*.22,.55,roof,4);
    }else if(style===26){ // Windmill cylinder and four slanted blades.
      wallsBuilder.cylinder(x,y+tall*.80,z,w*.30,tall*1.6,body,14,w*.20);
      detailBuilder.cylinder(x,y+tall*1.45,z-d*.225,.17,.12,metal,10,.17);
      for(let i=0;i<4;i++){const a=i*Math.PI*.5+.28,dx=Math.cos(a)*tall*.68,dy=Math.sin(a)*tall*.68;detailBuilder.quad([x-dx*.10,y+tall*1.45-dy*.10,z-d*.31],[x+dx,y+tall*1.45+dy,z-d*.31],[x+dx+dy*.10,y+tall*1.45+dy-dx*.10,z-d*.31],[x-dx*.10,y+tall*1.45-dy*.10,z-d*.31-.05],warm);}
    }else if(style===27){ // Water tower on four legs, spherical tank and ladder.
      for(const sx of [-1,1])for(const sz of [-1,1])detailBuilder.box(x+sx*w*.32,y+tall*.62,z+sz*d*.32,.14,tall*1.15,.14,metal);
      detailBuilder.sphere(x,y+tall*1.38,z,Math.min(w,d)*.43,[.56,.63,.64],12,8);detailBuilder.cylinder(x,y+tall*1.58,z,Math.min(w,d)*.43,.20,roof,14,.43);
      detailBuilder.cylinder(x+w*.45,y+tall*.68,z-d*.35,.045,tall*1.32,metal,7,.045);for(let r=0;r<8;r++)detailBuilder.box(x+w*.45,y+tall*(.18+r*.15),z-d*.37,.22,.035,.06,trim);
    }else if(style===28){ // Lighthouse, tapered tower, three bands, lantern and gallery.
      wallsBuilder.cone(x,y+tall*.62,z,w*.42,tall*1.24,body,16);for(let band=0;band<3;band++)detailBuilder.cylinder(x,y+tall*(.40+band*.36),z,w*(.40-band*.035),.11,band===1?[.80,.18,.13]:trim,16,w*(.40-band*.035));
      detailBuilder.cylinder(x,y+tall*1.36,z,w*.27,.55,glass,12,w*.27);detailBuilder.cylinder(x,y+tall*1.68,z,w*.36,.10,metal,12,w*.36);detailBuilder.cone(x,y+tall*1.91,z,w*.34,.42,roof,12);
      for(let i=0;i<8;i++){const a=i*Math.PI/4;detailBuilder.box(x+Math.cos(a)*w*.35,y+tall*1.54,z+Math.sin(a)*w*.35,.07,.18,.07,metal);}
    }else if(style===29){ // Bridge arch: deck, piers and segmented arch ribs.
      detailBuilder.box(x,y+tall*.55,z,w*1.9,.26,d*.56,[.48,.49,.47]);for(const sx of [-1,1])detailBuilder.box(x+sx*w*.78,y+tall*.24,z,.52,tall*.48,d*.58,metal);
      for(const side of [-1,1])for(let i=0;i<7;i++){const t=i/6,a=Math.PI*(.08+.84*t),px=x-w*.72+t*w*1.44,py=y+tall*(.18+.46*Math.sin(a));detailBuilder.box(px,py,z+side*d*.30,w*.16,.25,.22,trim);}
      detailBuilder.box(x,y+tall*.77,z,w*1.86,.11,d*.60,warm);
    }else if(style===30){ // Tunnel portal with concrete frame, hazard bands and fans.
      detailBuilder.box(x,y+tall*.60,z-d*.42,w*1.12,tall*1.18,.46,[.48,.50,.49]);detailBuilder.box(x,y+tall*.38,z-d*.68,w*.74,tall*.76,.10,dark);
      for(const side of [-1,1])detailBuilder.box(x+side*w*.49,y+tall*.52,z-d*.70,.17,tall*1.12,.20,warm);
      for(let i=0;i<3;i++)detailBuilder.cylinder(x-w*.28+i*w*.28,y+tall*1.03,z-d*.45,.12,.10,metal,10,.12);
    }else if(style===31){ // Factory with brick volume and two chimneys.
      for(let i=0;i<2;i++){const cx=x-w*.28+i*w*.56;detailBuilder.cylinder(cx,y+tall*1.50,z+d*.20,w*.09,tall*1.55,[.40,.29,.22],12,w*.12);detailBuilder.box(cx,y+tall*2.28,z+d*.20,w*.27,.16,w*.27,[.20,.21,.20]);}
      for(let bay=0;bay<5;bay++)detailBuilder.box(x-w*.40+bay*w*.20,y+tall*.54,z-d*.51,.35,.65,.035,glass);
    }else if(style===32){ // Long warehouse and loading dock.
      wallsBuilder.box(x,y+tall*.44,z,w*1.65,tall*.88,d,body);detailBuilder.quad([x-w*.86,y+tall*.90,z-d*.52],[x,y+tall*1.18,z-d*.52],[x,y+tall*1.18,z+d*.52],[x-w*.86,y+tall*.90,z+d*.52],roof);detailBuilder.quad([x,y+tall*1.18,z-d*.52],[x+w*.86,y+tall*.90,z-d*.52],[x+w*.86,y+tall*.90,z+d*.52],[x,y+tall*1.18,z+d*.52],roof);
      for(let bay=0;bay<4;bay++){const bx=x-w*.62+bay*w*.41;detailBuilder.box(bx,y+tall*.34,z-d*.53,w*.26,tall*.58,.05,dark);detailBuilder.box(bx,y+tall*.06,z-d*.76,w*.30,.12,.55,metal);}
    }else if(style===33){ // Greenhouse frame and glass panels.
      for(const sx of [-1,1])for(let i=0;i<5;i++)detailBuilder.box(x+sx*w*.45,y+tall*.52,z-d*.48+i*d*.24,.07,tall*1.05,.07,metal);
      detailBuilder.quad([x-w*.5,y+tall*.9,z-d*.5],[x,y+tall*1.34,z-d*.5],[x,y+tall*1.34,z+d*.5],[x-w*.5,y+tall*.9,z+d*.5],[.25,.43,.39]);detailBuilder.quad([x,y+tall*1.34,z-d*.5],[x+w*.5,y+tall*.9,z-d*.5],[x+w*.5,y+tall*.9,z+d*.5],[x,y+tall*1.34,z+d*.5],[.30,.50,.43]);
      for(let i=0;i<4;i++)detailBuilder.box(x-w*.36+i*w*.24,y+tall*.50,z-d*.54,.025,tall*.85,.035,[.18,.37,.35]);
    }else if(style===34){ // Marina building with dock and mooring posts.
      detailBuilder.box(x,y+tall*.12,z+d*.72,w*1.65,.16,d*.62,[.48,.40,.27]);for(let i=0;i<5;i++)detailBuilder.box(x-w*.72+i*w*.36,y+tall*.20,z+d*1.02,.14,.80,.14,metal);
      detailBuilder.box(x,y+tall*.28,z+d*1.05,w*1.5,.08,.08,warm);detailBuilder.box(x,y+tall*.58,z-d*.54,w*.76,tall*.45,.05,glass);
    }else if(style===35){ // Harbor crane lattice tower, boom and counterweight.
      for(const sx of [-1,1])for(const sz of [-1,1])detailBuilder.box(x+sx*w*.30,y+tall*.75,z+sz*d*.26,.12,tall*1.5,.12,metal);
      for(let level=0;level<6;level++)detailBuilder.box(x,y+tall*(.2+level*.22),z,w*.78,.06,d*.72,trim);
      detailBuilder.box(x+w*.62,y+tall*1.55,z,w*1.25,.20,.22,[.78,.58,.22]);detailBuilder.box(x-w*.58,y+tall*1.42,z,w*.32,.48,.38,dark);
      detailBuilder.cylinder(x+w*1.05,y+tall*.90,z,.035,tall*.9,metal,6,.035);
    }else if(style===36){ // L-shaped motel: two wings and repeated rooms/parking bays.
      wallsBuilder.box(x-w*.24,y+tall*.42,z,w*.52,tall*.84,d,body);wallsBuilder.box(x+w*.34,y+tall*.42,z+d*.24,w*.34,tall*.84,d*.52,body);
      for(let room=0;room<7;room++){detailBuilder.box(x-w*.46+room*w*.145,y+tall*.44,z-d*.53,w*.10,.46,.04,glass);detailBuilder.box(x-w*.46+room*w*.145,y+tall*.15,z-d*.72,w*.10,.08,.08,warm);}
      for(let bay=0;bay<4;bay++)detailBuilder.box(x-w*.45+bay*w*.30,y+.025,z-d*.95,w*.18,.035,d*.17,[.82,.78,.63]);
    }else if(style===37){ // Fast food, menu board and rooftop sign.
      detailBuilder.box(x,y+tall*.38,z-d*.58,w*.52,tall*.30,.05,glass);detailBuilder.box(x,y+tall*1.18,z,w*.9,.45,.18,[.78,.17,.10]);detailBuilder.box(x+w*.66,y+tall*.72,z-d*.20,.10,tall*1.1,.10,metal);detailBuilder.box(x+w*.66,y+tall*1.05,z-d*.20,.70,.58,.12,[.16,.20,.18]);
    }else if(style===38){ // Convenience store with neon and two pumps.
      detailBuilder.box(x,y+tall*.48,z-d*.56,w*.78,tall*.50,.05,[.12,.31,.36]);detailBuilder.box(x,y+tall*1.04,z-d*.60,w*1.08,.14,.08,[.15,.67,.66]);
      for(const sx of [-1,1]){detailBuilder.box(x+sx*w*.52,y+tall*.24,z-d*.96,.28,.48,.24,[.79,.77,.66]);detailBuilder.box(x+sx*w*.52,y+tall*.40,z-d*1.10,.18,.09,.02,glass);}
    }else if(style===39){ // Watchtower with raised platform and ladder.
      for(const sx of [-1,1])for(const sz of [-1,1])detailBuilder.box(x+sx*w*.36,y+tall*.74,z+sz*d*.36,.12,tall*1.5,.12,trim);detailBuilder.box(x,y+tall*1.45,z,w*1.10,.15,d*1.10,metal);detailBuilder.box(x,y+tall*1.78,z,w*.82,.55,d*.82,body);
      detailBuilder.box(x+w*.58,y+tall*.60,z,.10,tall*1.2,.10,trim);for(let r=0;r<7;r++)detailBuilder.box(x+w*.58,y+tall*(.14+r*.18),z,.34,.035,.05,warm);
    }else if(style===40){ // Three-silo complex with connecting gallery.
      for(let i=0;i<3;i++){const sx=x+(i-1)*w*.47;detailBuilder.cylinder(sx,y+tall*.70,z,w*.22,tall*1.4,[.63,.65,.62],14,w*.22);detailBuilder.cone(sx,y+tall*1.55,z,w*.23,.38,roof,12);}
      detailBuilder.box(x,y+tall*.86,z+d*.30,w*1.45,.16,.24,metal);
    }else if(style===41){ // Barn + attached silo.
      detailBuilder.box(x-w*.17,y+tall*.35,z-d*.52,w*.56,tall*.60,.05,[.56,.15,.10]);detailBuilder.quad([x-w*.50,y+tall*.72,z-d*.58],[x-w*.17,y+tall*1.20,z-d*.58],[x-w*.17,y+tall*1.20,z+d*.58],[x-w*.50,y+tall*.72,z+d*.58],roof);
      detailBuilder.cylinder(x+w*.48,y+tall*.64,z+d*.10,w*.22,tall*1.28,[.58,.62,.60],12,w*.22);detailBuilder.cone(x+w*.48,y+tall*1.30,z+d*.10,w*.23,.36,roof,10);
    }else if(style===42){ // Large suburban home, two floors, double garage and drive.
      wallsBuilder.box(x,y+tall*.66,z,w,tall*1.32,d*.72,body);detailBuilder.box(x-w*.22,y+tall*.28,z-d*.40,w*.34,.55,.05,dark);detailBuilder.box(x+w*.22,y+tall*.28,z-d*.40,w*.34,.55,.05,dark);
      for(let floor=0;floor<2;floor++)for(let col=0;col<3;col++)detailBuilder.box(x-w*.34+col*w*.34,y+tall*(.42+floor*.48),z-d*.39,.26,.34,.035,glass);
      detailBuilder.box(x,y+.06,z-d*1.0,w*.55,.10,d*.75,[.42,.43,.41]);
    }else if(style===43){ // Row of connected townhouses.
      for(let unit=0;unit<4;unit++){const ux=x-w*.39+unit*w*.26;wallsBuilder.box(ux,y+tall*.48,z,w*.25,tall*.96,d,unit%2?body:body.map(v=>Math.min(1,v*1.12)));detailBuilder.quad([ux-w*.14,y+tall*.98,z-d*.55],[ux,y+tall*1.3,z-d*.55],[ux,y+tall*1.3,z+d*.55],[ux-w*.14,y+tall*.98,z+d*.55],roof);detailBuilder.quad([ux,y+tall*1.3,z-d*.55],[ux+w*.14,y+tall*.98,z-d*.55],[ux+w*.14,y+tall*.98,z+d*.55],[ux,y+tall*1.3,z+d*.55],roof);}
    }else if(style===44){ // Bungalow with broad veranda.
      detailBuilder.box(x,y+tall*.12,z-d*.68,w*1.28,.14,d*.55,trim);for(let post=0;post<6;post++)detailBuilder.box(x-w*.52+post*w*.21,y+tall*.54,z-d*.88,.08,tall*.98,.08,trim);detailBuilder.box(x,y+tall*1.05,z-d*.88,w*1.34,.12,.18,roof);
    }else if(style===45){ // Two-storey alpine chalet, stacked balconies and stone base.
      detailBuilder.box(x,y+tall*.16,z,w*1.12,.34,d*1.08,[.34,.34,.31]);for(let floor=0;floor<2;floor++){detailBuilder.box(x,y+tall*(.62+floor*.46),z-d*.64,w*.92,.11,.22,trim);for(let post=0;post<7;post++)detailBuilder.box(x-w*.43+post*w*.143,y+tall*(.72+floor*.46),z-d*.76,.045,.32,.045,trim);}
      detailBuilder.quad([x-w*.61,y+tall*1.0,z-d*.55],[x,y+tall*1.48,z-d*.55],[x,y+tall*1.48,z+d*.55],[x-w*.61,y+tall*1.0,z+d*.55],roof);detailBuilder.quad([x,y+tall*1.48,z-d*.55],[x+w*.61,y+tall*1.0,z-d*.55],[x+w*.61,y+tall*1.0,z+d*.55],[x,y+tall*1.48,z+d*.55],roof);
    }else if(style===46){ // Stadium stand, six seating tiers, canopy and floodlights.
      for(let row=0;row<6;row++)detailBuilder.box(x,y+tall*(.12+row*.11),z+d*(.32-row*.12),w*(1-row*.07),.16,d*.16,[.48,.49,.46]);detailBuilder.box(x,y+tall*.88,z-d*.12,w*1.05,.16,d*.24,metal);
      for(const sx of [-1,1])detailBuilder.box(x+sx*w*.58,y+tall*1.22,z-d*.2,.12,tall*1.3,.12,metal);
      detailBuilder.box(x,y+tall*1.62,z-d*.2,w*1.35,.12,.20,metal);
    }else if(style===47){ // Water treatment with two tanks, pipework and fence.
      for(const sx of [-1,1]){detailBuilder.cylinder(x+sx*w*.28,y+tall*.50,z,w*.22,tall,[.60,.65,.64],16,w*.22);detailBuilder.cylinder(x+sx*w*.28,y+tall*1.02,z,w*.22,.10,metal,16,w*.22);}
      detailBuilder.box(x,y+tall*.42,z+d*.40,w*1.3,.22,.18,metal);for(let side=-1;side<=1;side+=2)detailBuilder.box(x+side*w*.64,y+tall*.30,z,.06,tall*.6,.06,trim);
    }
    return {x,z,radius:Math.max(w,d)*.70,halfWidth:w*.5,halfDepth:d*.5,yaw:0,type:style===29?'bridge':style===30?'tunnel':style===31||style===32||style===47?'warehouse':'building',height:tall*2.55,design:style};
  }
  wallsBuilder.box(x,y+h*.46,z,w,h*.92,d,wall);
  detailBuilder.box(x,y+h*.055,z,w*1.09,h*.11,d*1.06,[.29,.29,.27]);
  if(pitched){
    const eaveY=y+h*.91,ridgeY=y+h*1.37,front=z-d*.59,back=z+d*.59;
    // Two textured roof planes and triangular end caps create a clear pitched silhouette.
    detailBuilder.quad([x-w*.59,eaveY,front],[x,ridgeY,front],[x,ridgeY,back],[x-w*.59,eaveY,back],roof);
    detailBuilder.quad([x,ridgeY,front],[x+w*.59,eaveY,front],[x+w*.59,eaveY,back],[x,ridgeY,back],roof.map(v=>Math.min(1,v*1.12)));
    detailBuilder.tri([x-w*.52,eaveY,front],[x,ridgeY,front],[x+w*.52,eaveY,front],wall.map(v=>Math.min(1,v*1.12)));
    detailBuilder.tri([x-w*.52,eaveY,back],[x+w*.52,eaveY,back],[x,ridgeY,back],wall.map(v=>v*.84));
    detailBuilder.box(x,y+h*1.37,z,size*.11,.10,d*1.22,roof.map(v=>Math.min(1,v*1.2)));
  }else{
    // Flat roof with a parapet and equipment on modern / service buildings.
    detailBuilder.box(x,y+h*.96,z,w*1.16,h*.13,d*1.12,roof);
    detailBuilder.box(x,y+h*1.07,z,w*.18,h*.06,d*1.15,roof.map(v=>Math.min(1,v*1.18)));
    for(const side of [-1,1])detailBuilder.box(x+side*w*.43,y+h*1.04,z,w*.06,h*.18,d*1.08,roof.map(v=>Math.min(1,v*1.26)));
  }
  // Front door, material frame and canopy.
  detailBuilder.box(x,y+h*.29,z-d*.505,size*.25,h*.56,.035,[.12,.10,.08]);
  detailBuilder.box(x,y+h*.31,z-d*.528,size*.20,h*.50,.022,style===5?[.12,.20,.23]:[.23,.16,.10]);
  detailBuilder.box(x,y+h*.61,z-d*.58,size*.42,.08,size*.24,roof);
  // Three-part side windows, with style-specific glass proportions and trim.
  for(const side of [-1,1]){
    const wx=x+side*w*.28,wide=style===5?size*.34:size*.27,tall=style===4?size*.32:size*.26;
    detailBuilder.box(wx,y+h*.48,z-d*.51,wide,tall,.035,[.12,.17,.18]);
    detailBuilder.box(wx,y+h*.48,z-d*.535,wide*.78,tall*.78,.025,style===5?[.24,.45,.50]:[.20,.43,.49]);
    detailBuilder.box(wx,y+h*.48,z-d*.55,.025,tall*.92,.018,[.74,.69,.55]);
    detailBuilder.box(wx,y+h*.48,z-d*.55,wide*.92,.025,.018,[.74,.69,.55]);
    detailBuilder.box(wx,y+h*.34,z-d*.56,wide*1.14,.045,.08,[.53,.48,.39]);
  }
  // Corner posts and chimney give the smaller houses a readable silhouette.
  for(const sx of [-1,1])for(const sz of [-1,1])detailBuilder.box(x+sx*w*.46,y+h*.48,z+sz*d*.46,size*.075,h*.96,size*.075,style===3?[.27,.16,.12]:[.32,.29,.24]);
  if([0,3,4,6,7,10,11,12,13,14,15,16,19,21].includes(style))detailBuilder.box(x+w*.32,y+h*1.16,z+d*.28,size*.16,h*.38,size*.15,[.32,.28,.23]);

  if(style===1){
    // Diner / service station canopy, columns and pump islands.
    detailBuilder.box(x,y+h*1.18,z-d*.86,w*1.6,.20,d*.72,[.82,.79,.67]);
    detailBuilder.box(x,y+h*1.30,z-d*.86,w*1.56,.055,d*.69,[.72,.18,.10]);
    for(const sx of [-.58,0,.58]){
      detailBuilder.box(x+sx*w,y+h*.79,z-d*.85,.10,h*.72,.10,[.68,.67,.59]);
      detailBuilder.box(x+sx*w,y+h*.38,z-d*1.20,size*.16,size*.55,size*.15,[.74,.70,.58]);
      detailBuilder.box(x+sx*w,y+h*.60,z-d*1.20,size*.17,size*.08,size*.16,[.20,.36,.38]);
    }
  }else if(style===2){
    // Workshop with oversized sectional garage door and sign fascia.
    detailBuilder.box(x,y+h*.34,z-d*.515,w*.62,h*.56,.045,[.10,.13,.15]);
    for(let i=0;i<6;i++)detailBuilder.box(x,y+h*(.12+i*.085),z-d*.548,w*.58,.025,.02,[.39,.43,.43]);
    detailBuilder.box(x,y+h*1.11,z-d*.53,w*.72,.17,.06,[.82,.48,.14]);
  }else if(style===3){
    // Red timber barn: wide double doors, cross braces and loft window.
    detailBuilder.box(x,y+h*.34,z-d*.548,w*.54,h*.56,.045,[.25,.075,.055]);
    for(const side of [-1,1]){
      detailBuilder.box(x+side*w*.135,y+h*.34,z-d*.575,.055,h*.52,.03,[.72,.48,.31]);
      detailBuilder.box(x+side*w*.135,y+h*.34,z-d*.59,w*.24,.035,.025,[.72,.48,.31]);
      detailBuilder.box(x+side*w*.135,y+h*.34,z-d*.59,w*.20,h*.025,.025,[.72,.48,.31]);
    }
    detailBuilder.box(x,y+h*.79,z-d*.57,size*.28,size*.18,.035,[.16,.24,.26]);
  }else if(style===4){
    // Alpine chalet balcony and exposed timber beams below the roofline.
    detailBuilder.box(x,y+h*.67,z-d*.62,w*.88,.13,size*.30,[.40,.31,.23]);
    for(let post=0;post<7;post++)detailBuilder.box(x-w*.40+post*w*.133,y+h*.79,z-d*.72,.055,.48,.055,[.28,.20,.14]);
    detailBuilder.box(x,y+h*.98,z-d*.72,w*.92,.055,.055,[.28,.20,.14]);
    for(const side of [-1,1])detailBuilder.box(x+side*w*.48,y+h*.53,z-d*.51,.11,h*.82,.12,[.24,.19,.14]);
  }else if(style===5){
    // Contemporary glass facade, floating entrance canopy and rooftop solar panels.
    detailBuilder.box(x,y+h*.48,z-d*.565,w*.82,h*.40,.035,[.10,.21,.25]);
    for(let mullion=0;mullion<5;mullion++)detailBuilder.box(x-w*.38+mullion*w*.19,y+h*.48,z-d*.59,.045,h*.42,.025,[.63,.68,.67]);
    detailBuilder.box(x,y+h*1.10,z-d*.78,w*.86,.10,d*.36,[.55,.58,.58]);
    for(let panel=0;panel<3;panel++)detailBuilder.box(x-w*.28+panel*w*.28,y+h*1.09,z+d*.12,size*.22,.035,size*.32,[.075,.13,.20]);
  }else if(style===6){
    // Farmhouse veranda with porch deck, railing and four timber supports.
    detailBuilder.box(x,y+h*.08,z-d*.80,w*1.18,.13,d*.62,[.42,.34,.24]);
    for(const side of [-1,1])for(let post=0;post<2;post++)detailBuilder.box(x+side*w*.48,y+h*.48,z-d*(.98-post*.20),.12,h*.84,.12,[.36,.27,.18]);
    detailBuilder.box(x,y+h*.76,z-d*.98,w*1.02,.08,.10,[.36,.27,.18]);
    for(let rail=0;rail<4;rail++)detailBuilder.box(x,y+h*(.22+rail*.11),z-d*.99,w*.92,.035,.045,[.49,.39,.27]);
  }else if(style===7){
    // Mediterranean villa: shaded loggia, broad parapet and warm stone columns.
    detailBuilder.box(x,y+h*.56,z-d*.62,w*.92,.12,.16,[.83,.73,.56]);
    for(const sx of [-1,1])for(let post=0;post<3;post++)detailBuilder.box(x+sx*w*.42,y+h*.42,z-d*(.82-post*.28),.13,h*.78,.13,[.82,.75,.61]);
    detailBuilder.box(x,y+h*.95,z-d*.70,w*1.04,.12,d*.26,roof);detailBuilder.box(x,y+h*.30,z-d*.80,w*.72,.07,.08,[.54,.39,.26]);
  }else if(style===8){
    // Narrow two-storey rowhouse with projecting bay window and balcony.
    detailBuilder.box(x,y+h*.82,z-d*.56,w*.62,h*.30,.09,[.16,.25,.29]);detailBuilder.box(x,y+h*.98,z-d*.67,w*.80,.07,.45,[.25,.22,.19]);
    for(const sx of [-1,1])detailBuilder.box(x+sx*w*.30,y+h*.72,z-d*.73,.045,.42,.05,[.72,.67,.55]);
    detailBuilder.box(x,y+h*.60,z-d*.78,w*.92,.055,.08,[.28,.26,.23]);
  }else if(style===9){
    // Low roadside motel: repeated doors, lit room signs and a long front canopy.
    detailBuilder.box(x,y+h*.67,z-d*.58,w*.98,.12,.38,[.70,.61,.47]);
    for(let room=0;room<5;room++){const rx=x-w*.40+room*w*.20;detailBuilder.box(rx,y+h*.42,z-d*.555,w*.13,h*.44,.035,[.13,.20,.24]);detailBuilder.box(rx,y+h*.67,z-d*.58,w*.16,.035,.045,[.82,.70,.38]);}
    detailBuilder.box(x,y+h*1.12,z-d*.70,w*.75,.13,.12,[.68,.16,.09]);
  }else if(style===10){
    // Lakeside cabin with a long timber deck, steps and broad windows.
    detailBuilder.box(x,y+h*.08,z-d*.76,w*1.24,.12,d*.55,[.35,.28,.19]);detailBuilder.box(x,y+h*.23,z-d*1.04,w*.42,.12,.42,[.48,.39,.27]);
    for(const sx of [-1,1])for(let post=0;post<3;post++)detailBuilder.box(x+sx*w*.48,y+h*.48,z-d*(.90-post*.16),.09,h*.82,.09,[.27,.22,.16]);
    detailBuilder.box(x,y+h*.50,z-d*.55,w*.65,h*.34,.035,[.13,.26,.31]);
  }else if(style===11){
    // A-frame lodge: high triangular roof, front glazing and timber braces.
    detailBuilder.quad([x-w*.58,y+h*.06,z-d*.57],[x,y+h*1.43,z-d*.57],[x,y+h*1.43,z+d*.57],[x-w*.58,y+h*.06,z+d*.57],roof);
    detailBuilder.quad([x,y+h*1.43,z-d*.57],[x+w*.58,y+h*.06,z-d*.57],[x+w*.58,y+h*.06,z+d*.57],[x,y+h*1.43,z+d*.57],roof.map(v=>Math.min(1,v*1.12)));
    detailBuilder.tri([x-w*.36,y+h*.12,z-d*.59],[x,y+h*1.28,z-d*.59],[x+w*.36,y+h*.12,z-d*.59],[.16,.28,.32]);
    detailBuilder.box(x,y+h*.24,z-d*.61,w*.24,h*.36,.04,[.11,.19,.22]);
  }else if(style===12){
    // Contemporary terrace with a glass frontage and roof pergola.
    detailBuilder.box(x,y+h*.52,z-d*.60,w*.80,h*.36,.04,[.10,.20,.24]);
    for(let post=0;post<5;post++)detailBuilder.box(x-w*.42+post*w*.21,y+h*.97,z-d*.79,.055,.75,.055,[.31,.34,.34]);
    detailBuilder.box(x,y+h*1.35,z-d*.79,w*.96,.08,.10,roof);detailBuilder.box(x,y+h*.78,z-d*.83,w*.92,.08,.10,[.68,.67,.61]);
  }else if(style===13){
    // Suburban duplex: two entrances and mirrored windows.
    for(const side of [-1,1]){detailBuilder.box(x+side*w*.25,y+h*.30,z-d*.54,w*.20,h*.45,.035,[.20,.16,.13]);detailBuilder.box(x+side*w*.25,y+h*.63,z-d*.55,w*.25,h*.22,.035,[.16,.30,.34]);}
    detailBuilder.box(x,y+h*.49,z-d*.59,.10,h*.90,.10,[.72,.67,.55]);detailBuilder.box(x,y+h*.12,z-d*.72,w*1.12,.10,d*.24,[.42,.37,.29]);
  }else if(style===14){
    // Roadside lodge with wraparound deck, covered entrance and stone chimney.
    detailBuilder.box(x,y+h*.10,z-d*.79,w*1.22,.13,d*.48,[.34,.25,.17]);detailBuilder.box(x,y+h*.92,z-d*.64,w*1.25,.12,d*.44,roof);
    for(const side of [-1,1]){detailBuilder.box(x+side*w*.49,y+h*.49,z-d*.81,.10,h*.88,.10,[.30,.24,.18]);detailBuilder.box(x+side*w*.48,y+h*1.08,z+d*.31,.22,h*.64,.24,[.37,.34,.29]);}
    for(let rail=0;rail<5;rail++)detailBuilder.box(x-w*.46+rail*w*.23,y+h*.34,z-d*.98,.045,.40,.045,[.47,.36,.25]);
  }else if(style===15){
    // Mediterranean hacienda with tiled veranda and stone columns.
    detailBuilder.box(x,y+h*.16,z-d*.70,w*1.24,.12,d*.62,[.55,.43,.29]);
    for(const side of [-1,1])for(let post=0;post<3;post++)detailBuilder.cylinder(x+side*w*.42,y+h*.46,z-d*(.92-post*.27),.085,h*.84,[.78,.69,.53],10,.085);
    detailBuilder.box(x,y+h*.92,z-d*.74,w*1.12,.15,d*.42,[.43,.19,.12]);detailBuilder.box(x,y+h*.53,z-d*.55,w*.45,h*.44,.045,[.12,.25,.27]);
  }else if(style===16){
    // Japanese-inspired machiya: deep tiled gable roof, lattice screens and timber canopy.
    detailBuilder.box(x,y+h*.53,z-d*.58,w*.76,h*.58,.045,[.18,.13,.10]);
    for(let side=-1;side<=1;side++)for(let slat=0;slat<6;slat++)detailBuilder.box(x+side*w*.22,y+h*(.27+slat*.075),z-d*.62,.035,.028,.035,[.70,.57,.39]);
    detailBuilder.box(x,y+h*1.12,z-d*.72,w*1.16,.12,d*.30,[.30,.19,.13]);
  }else if(style===17){
    // Cantilevered alpine glass lodge with a flat overhang and panoramic glazing.
    detailBuilder.box(x,y+h*.52,z-d*.58,w*.91,h*.40,.05,[.10,.23,.29]);
    detailBuilder.box(x,y+h*1.08,z-d*.60,w*1.30,.13,d*1.20,[.28,.31,.34]);
    for(let post=0;post<5;post++)detailBuilder.box(x-w*.39+post*w*.195,y+h*.50,z-d*.62,.045,h*.64,.035,[.64,.69,.69]);
    detailBuilder.box(x,y+h*.10,z-d*.65,w*1.22,.11,d*.92,[.36,.33,.28]);
  }else if(style===18){
    // Industrial sawtooth workshop with loading docks and roof monitors.
    detailBuilder.box(x,y+h*.32,z-d*.58,w*.62,h*.50,.05,[.10,.14,.16]);
    for(let bay=0;bay<3;bay++){const bx=x-w*.34+bay*w*.34;detailBuilder.box(bx,y+h*.48,z-d*.615,w*.25,h*.62,.045,[.12,.17,.19]);detailBuilder.box(bx,y+h*.15,z-d*.65,w*.22,.06,.02,[.72,.43,.18]);}
    for(let roof=0;roof<4;roof++)detailBuilder.box(x-w*.40+roof*w*.26,y+h*1.05,z,w*.18,.34,d*.95,[.29,.33,.34]);
  }else if(style===19){
    // Coastal stilt house with a raised timber deck, stairs and broad shaded porch.
    for(const side of [-1,1])for(const fore of [-1,1])detailBuilder.box(x+side*w*.43,y+h*.20,z+fore*d*.40,.12,h*.42,.12,[.36,.28,.20]);
    detailBuilder.box(x,y+h*.23,z,w*1.24,.13,d*1.18,[.53,.42,.29]);detailBuilder.box(x,y+h*.96,z-d*.58,w*1.18,.10,d*.42,[.77,.69,.51]);
    for(let rail=0;rail<6;rail++)detailBuilder.box(x-w*.43+rail*w*.17,y+h*.48,z-d*.91,.045,.38,.045,[.72,.63,.46]);
  }else if(style===20){
    // Split-level suburban house with an attached garage and stepped roofline.
    detailBuilder.box(x-w*.24,y+h*.22,z-d*.54,w*.42,h*.48,.045,[.10,.13,.15]);
    detailBuilder.box(x+w*.25,y+h*.75,z-d*.62,w*.52,h*.36,.045,[.16,.25,.29]);
    detailBuilder.box(x+w*.25,y+h*.30,z-d*.59,w*.48,.08,.05,[.76,.73,.66]);
    detailBuilder.box(x-w*.24,y+h*1.02,z-d*.70,w*.48,.12,d*.48,roof);
  }else if(style===21){
    // Stone farmhouse with porch, external stairs and a small attached grain silo.
    detailBuilder.box(x,y+h*.50,z-d*.56,w*.86,h*.42,.045,[.39,.36,.30]);
    detailBuilder.cylinder(x+w*.57,y+h*.58,z+d*.05,size*.23,h*1.16,[.55,.53,.47],12,size*.23);
    detailBuilder.cone(x+w*.57,y+h*1.19,z+d*.05,size*.25,.32,roof,10);
    detailBuilder.box(x,y+h*.17,z-d*.78,w*1.18,.12,d*.48,[.41,.33,.24]);
  }
  return {x,z,radius:Math.max(w,d)*.75,halfWidth:w*.5,halfDepth:d*.5,yaw:0,type:style===2?'warehouse':'building',height:h*1.55,design:style};
}
function addUrbanBuilding(walls,details,x,y,z,seed,variant=0,districtRadius=0,detailLevel=0,siteProfile=null){
  const style=variant%8,{width,depth}=urbanBuildingDimensions(seed,variant);
  addBuildingFoundation(walls,siteProfile);
  const floorRanges=[[8,15],[4,8],[6,11],[3,6],[5,10],[3,7],[9,16],[2,5]],range=floorRanges[style];
  const floors=range[0]+Math.floor(rand(seed,3)*(range[1]-range[0]+1)),floorH=2.8+rand(seed,4)*.65,height=floors*floorH;
  const palette=[[.34,.39,.43],[.48,.45,.39],[.28,.34,.37],[.55,.52,.46],[.31,.36,.34],[.43,.42,.38],[.25,.33,.38],[.51,.48,.42]][style];
  const wall=palette.map((v,i)=>clamp(v+(rand(seed,5+i)-.5)*.09,0,1));
  const roof=[[.13,.16,.19],[.24,.25,.26],[.30,.25,.20],[.20,.24,.27],[.15,.18,.20],[.29,.25,.21],[.13,.19,.24],[.25,.26,.23]][style];
  if(style===3){walls.cylinder(x,y+height*.5,z,Math.min(width,depth)*.48,height,wall,18,Math.min(width,depth)*.43);}
  else if(style===2){walls.box(x,y+height*.31,z,width*1.12,height*.62,depth*1.12,wall);walls.box(x,y+height*.76,z,width*.78,height*.45,depth*.78,wall.map(v=>Math.min(1,v*1.08)));}
  else if(style===6){walls.box(x-width*.24,y+height*.5,z,width*.43,height,depth,wall);walls.box(x+width*.24,y+height*.42,z,width*.43,height*.84,depth*.92,wall.map(v=>Math.min(1,v*1.12)));}
  else walls.box(x,y+height*.5,z,width,height,depth,wall);
  details.box(x,y+height+.22,z,width*1.04,.42,depth*1.04,roof);
  if(style===0||style===5){details.box(x,y+height*.92,z,width*.74,.9,depth*.74,wall.map(v=>Math.min(1,v*1.12)));details.box(x,y+height*1.12,z,width*.80,.24,depth*.80,roof);}
  if(style===7){for(let bay=0;bay<4;bay++)details.box(x-width*.42+bay*width*.28,y+height+.48,z,width*.17,.8,depth*.92,roof.map(v=>Math.min(1,v*1.3)));}
  // Near LOD keeps individual window frames. The middle LOD uses a small
  // number of broad glass bands while preserving roof caps and the building silhouette.
  // Keep the near facade readable without allocating a separate mesh box for
  // every tiny frame/sill. A single glass panel and one slim lintel per window
  // preserve the visual rhythm while leaving GPU headroom for streaming overlap.
  const cols=Math.max(3,Math.floor(width/3.35));
  if(detailLevel===0){
    for(let floor=0;floor<floors;floor++)for(let col=0;col<cols;col++){
      const wx=x-width*.5+(col+.5)*width/cols,wy=y+floor*floorH+floorH*.55,wWin=width/cols*.66,hWin=floorH*.52;
      const tint=rand(seed,floor*31+col*7)>.78?[.25,.39,.46]:[.095,.17,.22];
      details.box(wx,wy,z-depth*.505,wWin,hWin,.045,tint);
      details.box(wx,wy+hWin*.56,z-depth*.53,wWin*1.04,.055,.035,[.48,.50,.48]);
    }
    // Side elevations use two broad window bays per two floors instead of
    // dozens of overlapping micro-panels. This also avoids thin z-fighting edges.
    const sideFloors=Math.max(1,Math.ceil(floors/2));
    for(let side of [-1,1])for(let row=0;row<sideFloors;row++){
      const floor=row*2,wy=y+floor*floorH+floorH*.55;
      details.box(x+side*width*.505,wy,z,.045,floorH*.50,depth*.66,[.11,.19,.23]);
    }
  }else{
    for(let floor=0;floor<floors;floor+=3){
      const wy=y+floor*floorH+floorH*.54;
      details.box(x,wy,z-depth*.512,width*.70,floorH*.42,.05,[.10,.20,.25]);
    }
  }
  if(style===1||style===6){for(let floor=1;floor<floors;floor+=2)details.box(x,y+floor*floorH,z-depth*.525,width*.96,.10,.16,[.38,.41,.42]);}
  // Ground-floor storefront rhythm is retained only close to the camera.
  if(detailLevel===0&&style!==3){
    const shop=rand(seed,91)>.38,frontZ=z-depth*.56;
    if(shop){
      details.box(x,y+floorH*.35,frontZ,width*.68,floorH*.48,.055,[.075,.15,.19]);
      details.box(x,y+floorH*.68,frontZ-.085,width*.82,.16,.22,[.72,.38,.16]);
      details.box(x-width*.31,y+floorH*.52,frontZ-.14,.12,floorH*.78,.10,[.42,.44,.43]);
      details.box(x+width*.31,y+floorH*.52,frontZ-.14,.12,floorH*.78,.10,[.42,.44,.43]);
    }
    if(rand(seed,92)>.52){details.box(x,y+height+.58,z,width*.30,.16,depth*.22,[.30,.34,.36]);details.box(x+width*.28,y+height+.42,z+depth*.20,width*.18,.34,depth*.16,[.24,.29,.31]);}
  }
  if(detailLevel===0&&(style===0||style===4||style===7)){for(let balcony=1;balcony<floors;balcony+=2){details.box(x,y+balcony*floorH+.12,z-depth*.59,width*.78,.10,.35,[.24,.28,.29]);for(let rail=0;rail<3;rail++)details.box(x-width*.30+rail*width*.30,y+balcony*floorH+.34,z-depth*.68,.035,.36,.035,[.48,.51,.51]);}}
  if(detailLevel===0&&rand(seed,55)>.44){details.box(x,y+height*.79,z-depth*.535,width*.64,.42,.08,[.66,.18,.08]);details.box(x,y+height*.79,z-depth*.59,width*.48,.19,.03,[.90,.86,.71]);}
  // Roof parapets, service cores and silhouette accents are style-specific.
  if(style!==3)for(const side of [-1,1])details.box(x+side*width*.47,y+height+.55,z,.32,.55,depth,[.20,.22,.23]);
  for(let i=0;i<(detailLevel===0?(style===6?4:style===7?1:2):1);i++)details.box(x+(rand(seed,70+i)-.5)*width*.5,y+height+.75,z+(rand(seed,80+i)-.5)*depth*.5,1.4,.75,1.2,[.30,.33,.34]);
  if(districtRadius>600){details.box(x,y+.18,z+depth*.53,width*.35,.22,.15,[.36,.37,.35]);}
  return {x,z,radius:Math.max(width,depth)*.68,halfWidth:width*.5,halfDepth:depth*.5,yaw:0,type:'building',height:height+2};
}

// Far LODs keep the exact same deterministic building placements and collision
// footprints as LOD 0. Only the mesh representation changes: one low-poly body,
// a roof/silhouette and a broad facade accent replace windows and small trim.
// This prevents a sector from losing whole buildings when its LOD changes.
function addLowLodHouse(builder,x,y,z,size,seed,variant=0,siteProfile=null){
  const style=((variant%48)+48)%48,{width:w,depth:d}=houseDimensions(size,style);
  addBuildingFoundation(builder,siteProfile);
  const wallPalettes=[[.50,.43,.32],[.66,.57,.42],[.43,.46,.44],[.46,.24,.17],[.39,.43,.42],[.68,.69,.65],[.54,.47,.34],[.76,.65,.48],[.56,.48,.40],[.62,.60,.52],[.38,.43,.39],[.40,.42,.45],[.56,.61,.62],[.70,.62,.48],[.48,.37,.29],[.72,.69,.60],[.34,.27,.21],[.62,.68,.70],[.42,.43,.40],[.72,.79,.78],[.53,.42,.29],[.46,.40,.33]];
  const roofPalettes=[[.18,.20,.22],[.23,.25,.26],[.19,.22,.24],[.34,.12,.09],[.16,.19,.24],[.22,.25,.27],[.30,.22,.15],[.52,.29,.15],[.22,.18,.16],[.28,.31,.33],[.24,.28,.24],[.20,.24,.29],[.12,.19,.22],[.28,.22,.18],[.19,.15,.13],[.36,.31,.24],[.16,.13,.11],[.10,.18,.23],[.20,.22,.24],[.22,.29,.32],[.24,.18,.13],[.25,.27,.24]];
  const wallBase=wallPalettes[style%22],wall=wallBase.map((v,i)=>clamp(v+(rand(seed,i+1)-.5)*.12,0,1)),roof=roofPalettes[style%22];
  if(style>=22){
    const tall=size*([.62,1.35,1.25,1.55,1.0,1.15,1.9,1.45,1.55,1.3,1.15,.95,.9,1.35,2.1,.82,1.25,1.05,1.75,1.55,1.15,1.25,.78,.82,1.55,1.0][style-22]);
    builder.box(x,y+tall*.44,z,w,tall*.88,d,wall);
    builder.box(x,y+tall*.91,z,w*1.07,.16,d*1.07,roof);
    if(style===24||style===25){
      builder.box(x+w*.30,y+tall*1.40,z+d*.18,w*.30,tall*.92,d*.30,wall.map(v=>Math.min(1,v*1.12)));
      builder.cone(x+w*.30,y+tall*1.94,z+d*.18,w*.19,.62,roof,5);
    }else if(style===26){
      builder.cylinder(x,y+tall*.96,z,Math.min(w,d)*.12,tall*.55,roof,7,Math.min(w,d)*.08);
    }else if(style===28){
      builder.cone(x,y+tall*1.24,z,Math.min(w,d)*.28,tall*.62,roof,8);
    }else if(style===29){
      builder.box(x,y+tall*.10,z,w*1.42,.30,d*.72,[.43,.45,.44]);
    }else if(style===30){
      builder.box(x,y+tall*.34,z,w*1.12,tall*.16,d*1.12,[.29,.31,.31]);
    }
    const type=style===29?'bridge':style===30?'tunnel':style===31||style===32||style===47?'warehouse':'building';
    return {x,z,radius:Math.max(w,d)*.70,halfWidth:w*.5,halfDepth:d*.5,yaw:0,type,height:tall*2.55,design:style};
  }
  const h=size*([.82,.82,.76,1.0,1.12,.78,.88,.94,1.18,.72,.92,1.06,.90,1.28,.78,1.12,1.18,1.30,.88,.82,.94,1.16][style%22]);
  const pitched=[0,3,4,6,7,8,10,11,12,13,14,15,16,19,21].includes(style);
  builder.box(x,y+h*.46,z,w,h*.92,d,wall);
  if(pitched){
    const eaveY=y+h*.91,ridgeY=y+h*1.37,front=z-d*.59,back=z+d*.59;
    builder.quad([x-w*.59,eaveY,front],[x,ridgeY,front],[x,ridgeY,back],[x-w*.59,eaveY,back],roof);
    builder.quad([x,ridgeY,front],[x+w*.59,eaveY,front],[x+w*.59,eaveY,back],[x,ridgeY,back],roof.map(v=>Math.min(1,v*1.12)));
  }else builder.box(x,y+h*.97,z,w*1.13,h*.13,d*1.10,roof);
  // A small front-facing glass panel retains visual rhythm without thousands
  // of near-field window/frame vertices in distant sectors.
  builder.box(x,y+h*.48,z-d*.505,w*.36,h*.27,.035,[.12,.20,.23]);
  return {x,z,radius:Math.max(w,d)*.75,halfWidth:w*.5,halfDepth:d*.5,yaw:0,type:style===2?'warehouse':'building',height:h*1.55,design:style};
}

function addMidLodHouseDetails(details,x,y,z,size,seed,variant=0){
  // LOD 1 bridges the distant solid proxy and the fully dressed LOD 0 model.
  // Only a few broad facade elements are added: enough to read as a complete
  // building from the road, without restoring hundreds of tiny window meshes.
  const style=((variant%48)+48)%48,{width:w,depth:d}=houseDimensions(size,style);
  const front=z-d*.545,glass=[.105,.205,.235],trim=[.43,.42,.37],door=[.24,.18,.13];
  if(style<22){
    const h=size*([.82,.82,.76,1.0,1.12,.78,.88,.94,1.18,.72,.92,1.06,.90,1.28,.78,1.12,1.18,1.30,.88,.82,.94,1.16][style]);
    details.box(x-w*.23,y+h*.53,front,w*.27,h*.24,.05,glass);
    details.box(x+w*.23,y+h*.53,front,w*.27,h*.24,.05,glass.map(v=>Math.min(1,v*1.14)));
    details.box(x-w*.29,y+h*.22,front-.025,w*.16,h*.34,.07,door);
    details.box(x,y+h*.79,front+.015,w*.70,.075,.07,trim);
    if([0,3,4,6,7,8,10,11,12,13,14,15,16,19,21].includes(style)){
      details.box(x,y+h*.965,z,w*1.08,.075,d*1.04,trim);
    }
    return;
  }
  const tall=size*([.62,1.35,1.25,1.55,1.0,1.15,1.9,1.45,1.55,1.3,1.15,.95,.9,1.35,2.1,.82,1.25,1.05,1.75,1.55,1.15,1.25,.78,.82,1.55,1.0][style-22]);
  details.box(x,y+tall*.42,z-d*.515,w*.58,Math.max(.48,tall*.11),.055,glass);
  details.box(x-w*.28,y+tall*.15,z-d*.52,w*.15,Math.max(.55,tall*.21),.06,door);
  if(style===22){
    details.box(x,y+tall*1.20,z-d*.20,w*1.42,.16,d*.82,[.78,.77,.66]);
    for(const sx of [-1,1])for(const sz of [-1,1])details.box(x+sx*w*.56,y+tall*.70,z+sz*d*.43,.10,tall*1.18,.10,[.35,.39,.40]);
  }else if(style===23||style===24||style===25){
    details.box(x+w*.32,y+tall*1.22,z+d*.20,w*.22,tall*.62,d*.22,[.62,.58,.49]);
    details.cone(x+w*.32,y+tall*1.63,z+d*.20,w*.18,.48,[.22,.24,.25],6);
  }else if(style===26||style===28){
    details.cylinder(x,y+tall*1.02,z,Math.min(w,d)*.12,tall*.28,[.30,.34,.35],8,Math.min(w,d)*.10);
  }else if(style===29||style===30){
    details.box(x,y+tall*.08,z,w*1.28,.22,d*.62,[.39,.42,.41]);
  }else if(style===46){
    for(let tier=0;tier<3;tier++)details.box(x,y+tall*(.18+tier*.16),z+d*(.28-tier*.16),w*(.88-tier*.10),.12,d*.14,[.48,.49,.46]);
  }
}

function addLowLodUrbanBuilding(builder,x,y,z,seed,variant=0,districtRadius=0,siteProfile=null){
  const style=variant%8,{width,depth}=urbanBuildingDimensions(seed,variant);
  addBuildingFoundation(builder,siteProfile);
  const floorRanges=[[8,15],[4,8],[6,11],[3,6],[5,10],[3,7],[9,16],[2,5]],range=floorRanges[style];
  const floors=range[0]+Math.floor(rand(seed,3)*(range[1]-range[0]+1)),floorH=2.8+rand(seed,4)*.65,height=floors*floorH;
  const palette=[[.34,.39,.43],[.48,.45,.39],[.28,.34,.37],[.55,.52,.46],[.31,.36,.34],[.43,.42,.38],[.25,.33,.38],[.51,.48,.42]][style];
  const wall=palette.map((v,i)=>clamp(v+(rand(seed,5+i)-.5)*.09,0,1));
  const roof=[[.13,.16,.19],[.24,.25,.26],[.30,.25,.20],[.20,.24,.27],[.15,.18,.20],[.29,.25,.21],[.13,.19,.24],[.25,.26,.23]][style];
  if(style===3)builder.cylinder(x,y+height*.5,z,Math.min(width,depth)*.48,height,wall,10,Math.min(width,depth)*.43);
  else if(style===2){builder.box(x,y+height*.31,z,width*1.12,height*.62,depth*1.12,wall);builder.box(x,y+height*.76,z,width*.78,height*.45,depth*.78,wall.map(v=>Math.min(1,v*1.08)));}
  else if(style===6){builder.box(x-width*.24,y+height*.5,z,width*.43,height,depth,wall);builder.box(x+width*.24,y+height*.42,z,width*.43,height*.84,depth*.92,wall.map(v=>Math.min(1,v*1.12)));}
  else builder.box(x,y+height*.5,z,width,height,depth,wall);
  builder.box(x,y+height+.22,z,width*1.04,.42,depth*1.04,roof);
  builder.box(x,y+height*.58,z-depth*.505,width*.66,Math.max(.48,floorH*.26),.045,[.10,.20,.25]);
  if(districtRadius>600)builder.box(x,y+.18,z+depth*.53,width*.35,.22,.15,[.36,.37,.35]);
  return {x,z,radius:Math.max(width,depth)*.68,halfWidth:width*.5,halfDepth:depth*.5,yaw:0,type:'building',height:height+2};
}

function withBuildingSiteData(object,siteProfile){
  return siteProfile?{...object,baseHeight:siteProfile.baseHeight,groundRelief:siteProfile.relief}:object;
}
function addHouseForLod(walls,details,x,y,z,size,seed,variant,detailLevel,siteProfile=null){
  let object;
  if(detailLevel===0)object=addHouse(walls,details,x,y,z,size,seed,variant,siteProfile);
  else{
    object=addLowLodHouse(walls,x,y,z,size,seed,variant,siteProfile);
    if(detailLevel===1)addMidLodHouseDetails(details,x,y,z,size,seed,variant);
  }
  return withBuildingSiteData(object,siteProfile);
}
function addUrbanBuildingForLod(walls,details,x,y,z,seed,variant,districtRadius,detailLevel,siteProfile=null){
  // Urban buildings already have a compact middle-distance facade mode: broad
  // window bands and roof caps, while LOD 0 keeps individual frames and trim.
  const object=detailLevel<=1?addUrbanBuilding(walls,details,x,y,z,seed,variant,districtRadius,detailLevel,siteProfile):addLowLodUrbanBuilding(walls,x,y,z,seed,variant,districtRadius,siteProfile);
  return withBuildingSiteData(object,siteProfile);
}

function addStreetLamp(builder, x, y, z, scale = 1) {
  const pole = [.16, .18, .20];
  builder.cylinder(x, y + scale * 2.1, z, scale * .075, scale * 4.2, pole, 7, scale * .055);
  builder.box(x + scale * .42, y + scale * 4.12, z, scale * .94, scale * .07, scale * .08, pole);
  builder.box(x + scale * .82, y + scale * 4.0, z, scale * .28, scale * .14, scale * .22, [.87, .78, .55]);
  builder.box(x + scale * .82, y + scale * 3.91, z, scale * .25, scale * .025, scale * .19, [.98, .86, .59]);
}

function addBillboard(builder, x, y, z, scale, seed) {
  const frame = [.14, .17, .17], panel = [ .16 + rand(seed, 1) * .25, .24 + rand(seed, 2) * .23, .23 + rand(seed, 3) * .18 ];
  for (const side of [-1, 1]) builder.box(x + side * scale * .77, y + scale * .86, z, scale * .12, scale * 1.8, scale * .13, frame);
  builder.box(x, y + scale * 1.55, z, scale * 1.9, scale * 1.13, scale * .16, frame);
  builder.box(x, y + scale * 1.55, z - scale * .095, scale * 1.72, scale * .94, scale * .025, panel);
  builder.box(x, y + scale * 1.22, z - scale * .12, scale * 1.05, scale * .07, scale * .03, [.85, .77, .52]);
}

function addRoadsideSprite(builder,x,y,z,scale,variant,seed){
  const pole=[.20,.23,.24],paint=variant%3===0?[.86,.70,.28]:variant%3===1?[.78,.19,.10]:[.30,.55,.63];
  if(variant===0){builder.cylinder(x,y+scale*.88,z,.075,scale*1.76,pole,8,.06);builder.box(x,y+scale*1.40,z-.04,scale*.82,scale*.42,.09,paint);builder.box(x,y+scale*1.40,z-.095,scale*.66,scale*.26,.018,[.86,.84,.72]);}
  else if(variant===1){builder.box(x,y+scale*.22,z,scale*1.12,scale*.35,scale*.42,[.36,.25,.16]);builder.box(x,y+scale*.53,z-scale*.12,scale*1.12,.10,.12,[.28,.21,.15]);for(const side of [-1,1])builder.box(x+side*scale*.43,y+scale*.35,z, .075,scale*.7,.08,pole);}
  else if(variant===2){builder.box(x,y+scale*.40,z,scale*.52,scale*.78,scale*.42,[.20,.27,.25]);builder.box(x,y+scale*.82,z,scale*.56,.10,scale*.46,[.13,.18,.17]);builder.box(x,y+scale*.42,z-scale*.225,scale*.35,.10,.018,paint);}
  else if(variant===3){builder.box(x,y+scale*.10,z,scale*1.85,.15,scale*.72,[.30,.34,.34]);for(const side of [-1,1])builder.box(x+side*scale*.80,y+scale*.82,z, .08,scale*1.45,.08,pole);builder.box(x,y+scale*1.50,z,scale*1.72,.10,.10,pole);builder.box(x,y+scale*.85,z,scale*1.55,scale*.86,.035,[.18,.29,.31]);}
  else if(variant===4){builder.cone(x,y+scale*.28,z,scale*.26,scale*.56,paint,8);builder.box(x,y+scale*.56,z,.20,.08,.20,[.92,.88,.72]);}
  else if(variant===5){builder.cylinder(x,y+scale*1.35,z,.09,scale*2.7,[.25,.21,.16],8,.07);for(let arm=-1;arm<=1;arm+=2)builder.cylinder(x+arm*scale*.42,y+scale*2.25,z,.045,scale*.92,[.25,.21,.16],6,.045);}
  else if(variant===6){builder.cylinder(x,y+scale*.36,z,scale*.25,scale*.72,[.68,.13,.09],10,scale*.25);builder.box(x,y+scale*.75,z,scale*.48,.12,scale*.48,[.78,.17,.11]);}
  else if(variant===7){builder.box(x,y+scale*.25,z,scale*.36,scale*.50,scale*.30,[.16,.21,.24]);builder.box(x,y+scale*.52,z,scale*.40,.09,scale*.34,paint);}
  else if(variant===8){builder.box(x,y+scale*.28,z,scale*.18,scale*.56,scale*.18,[.24,.27,.28]);builder.sphere(x,y+scale*.62,z,scale*.16,paint,7,4);}
  else if(variant===9){builder.cylinder(x,y+scale*.58,z,scale*.16,scale*1.16,[.48,.43,.33],9,scale*.16);builder.box(x,y+scale*1.15,z,scale*.48,.18,scale*.50,[.32,.39,.43]);}
  else if(variant===10){builder.box(x,y+scale*.62,z,scale*.74,scale*1.18,scale*.20,[.30,.34,.34]);builder.box(x,y+scale*.78,z-scale*.12,scale*.60,scale*.52,.025,[.12,.23,.26]);builder.cone(x,y+scale*1.30,z,scale*.52,.24,paint,4);}
  else if(variant===11){builder.box(x,y+scale*.12,z,scale*1.5,.12,scale*.92,[.32,.25,.17]);for(const side of [-1,1])builder.box(x+side*scale*.62,y+scale*.86,z, .08,scale*1.48,.08,pole);builder.box(x,y+scale*1.62,z,scale*1.58,.12,scale*.96,[.42,.31,.20]);for(let slat=0;slat<5;slat++)builder.box(x-scale*.58+slat*scale*.29,y+scale*1.65,z, .035,.025,scale*.84,[.25,.20,.14]);}
  else if(variant===12){builder.box(x,y+scale*.80,z,scale*1.8,scale*.22,.24,[.34,.34,.30]);for(const side of [-1,1]){builder.box(x+side*scale*.72,y+scale*.48,z,.18,scale*.96,.20,[.48,.44,.36]);builder.cone(x+side*scale*.72,y+scale*1.05,z,.22,.24,[.42,.39,.33],5);}}
  else if(variant===13){builder.box(x,y+scale*.34,z,scale*.48,scale*.68,scale*.42,[.18,.24,.27]);builder.box(x,y+scale*.75,z,scale*.54,.10,scale*.48,[.20,.46,.52]);for(const side of [-1,1])builder.cylinder(x+side*scale*.36,y+scale*.32,z,.035,.62,[.08,.10,.12],7,.035);}
  else if(variant===14){ // Curved street lamp arm and lamp head.
    builder.cylinder(x,y+scale*1.8,z,.055,scale*3.6,pole,7,.045);builder.cylinder(x+scale*.28,y+scale*3.45,z,.045,scale*.75,pole,7,.035);builder.box(x+scale*.58,y+scale*3.55,z,scale*.62,.10,.14,[.91,.82,.58]);
  }else if(variant===15){ // Traffic signal stack.
    builder.cylinder(x,y+scale*1.35,z,.065,scale*2.7,pole,7,.05);builder.box(x,y+scale*2.48,z,scale*.34,scale*1.05,scale*.28,[.08,.10,.10]);for(let i=0;i<3;i++)builder.sphere(x,y+scale*(2.82-i*.34),z-scale*.15,scale*.105,[[.76,.12,.08],[.82,.61,.12],[.18,.58,.25]][i],8,5);
  }else if(variant===16){ // Reflective warning triangle.
    const a=[x-scale*.42,y+scale*.08,z],b=[x+scale*.42,y+scale*.08,z],c=[x,y+scale*.78,z];builder.quad(a,b,c,[x,y+scale*.08,z],[.84,.18,.09]);builder.quad([x-scale*.28,y+scale*.17,z-.015],[x,y+scale*.63,z-.015],[x+scale*.28,y+scale*.17,z-.015],[x,y+scale*.17,z-.015],[.92,.88,.72]);
  }else if(variant===17){ // Direction sign with two arrow boards.
    builder.cylinder(x,y+scale*.95,z,.045,scale*1.9,pole,7,.04);builder.box(x,y+scale*1.42,z,scale*.95,.28,.10,[.16,.38,.28]);builder.box(x+scale*.12,y+scale*1.02,z,scale*.78,.26,.10,[.18,.34,.50]);
  }else if(variant===18){ // Speed limit sign.
    builder.cylinder(x,y+scale*.90,z,.045,scale*1.8,pole,7,.04);builder.cylinder(x,y+scale*1.67,z,.36,.10,[.88,.87,.80],16,.36);builder.cylinder(x,y+scale*1.68,z-.06,.27,.025,[.84,.12,.10],16,.27);
  }else if(variant===19){ // Traffic cone.
    builder.cone(x,y+scale*.34,z,scale*.22,scale*.68,[.90,.29,.07],8);builder.box(x,y+scale*.07,z,scale*.52,.12,scale*.52,[.18,.20,.20]);builder.box(x,y+scale*.35,z-scale*.13,scale*.26,.07,.025,[.92,.88,.73]);
  }else if(variant===20){ // Oil drum.
    builder.cylinder(x,y+scale*.42,z,scale*.28,scale*.84,[.48,.25,.12],12,scale*.28);for(let ring=0;ring<3;ring++)builder.cylinder(x,y+scale*(.18+ring*.25),z,scale*.29,.035,[.25,.27,.27],12,scale*.29);
  }else if(variant===21){ // Crate stack.
    for(let i=0;i<3;i++){const ox=(i%2-.5)*scale*.40,oy=Math.floor(i/2)*scale*.42;builder.box(x+ox,y+scale*(.25+oy),z,scale*.44,scale*.42,scale*.42,[.43,.30,.17]);builder.box(x+ox,y+scale*(.25+oy),z-scale*.22,scale*.36,scale*.04,.035,[.65,.48,.27]);}
  }else if(variant===22){ // Fire hydrant.
    builder.cylinder(x,y+scale*.36,z,scale*.17,scale*.72,[.72,.13,.10],10,scale*.17);builder.sphere(x,y+scale*.78,z,scale*.19,[.78,.17,.12],8,5);for(const side of [-1,1])builder.cylinder(x+side*scale*.23,y+scale*.48,z,.09,.18,[.76,.16,.12],8,.09);
  }else if(variant===23){ // Park bench with seat/back/slats.
    for(const side of [-1,1])builder.box(x+side*scale*.31,y+scale*.28,z,.07,.55,.07,pole);builder.box(x,y+scale*.48,z,scale*.86,.10,.30,[.42,.29,.16]);builder.box(x,y+scale*.80,z+scale*.13,scale*.86,.58,.08,[.45,.31,.18]);
  }else if(variant===24){ // Litter bin.
    builder.box(x,y+scale*.38,z,scale*.46,scale*.76,scale*.42,[.24,.31,.30]);builder.box(x,y+scale*.80,z,scale*.53,.10,scale*.48,[.13,.16,.16]);builder.box(x,y+scale*.54,z-scale*.22,scale*.24,.10,.025,[.08,.11,.11]);
  }else if(variant===25){ // Newspaper stand.
    builder.box(x,y+scale*.48,z,scale*.48,scale*.94,scale*.36,[.24,.33,.39]);builder.box(x,y+scale*.75,z-scale*.20,scale*.38,.25,.025,[.82,.77,.62]);builder.box(x,y+scale*.12,z,scale*.56,.10,scale*.44,pole);
  }else if(variant===26){ // ATM kiosk.
    builder.box(x,y+scale*.70,z,scale*.88,scale*1.38,scale*.62,[.34,.39,.41]);builder.box(x,y+scale*.84,z-scale*.33,scale*.42,.40,.025,[.08,.17,.22]);builder.box(x,y+scale*.42,z-scale*.34,scale*.50,.18,.025,[.18,.44,.50]);
  }else if(variant===27){ // Freestanding street clock.
    builder.cylinder(x,y+scale*.90,z,.075,scale*1.8,pole,8,.06);builder.box(x,y+scale*1.92,z,scale*.42,scale*.65,scale*.28,[.24,.28,.28]);builder.cylinder(x,y+scale*1.95,z-scale*.16,scale*.18,.04,[.86,.82,.68],12,scale*.18);builder.cylinder(x,y+scale*1.95,z-scale*.19,.025,.045,[.12,.14,.14],8,.025);
  }else if(variant===28){ // Fountain basin and central jet.
    builder.cylinder(x,y+scale*.12,z,scale*.70,.24,[.49,.53,.52],16,scale*.70);builder.cylinder(x,y+scale*.25,z,scale*.54,.12,[.18,.39,.47],16,scale*.54);builder.cylinder(x,y+scale*.80,z,.10,scale*.95,[.58,.62,.61],8,.08);builder.sphere(x,y+scale*1.35,z,.13,[.28,.60,.73],7,5);
  }else if(variant===29){ // Pedestal statue.
    builder.box(x,y+scale*.18,z,scale*.48,.36,scale*.48,[.48,.47,.43]);builder.cylinder(x,y+scale*.75,z,scale*.16,scale*.78,[.43,.45,.43],8,scale*.14);builder.sphere(x,y+scale*1.28,z,scale*.23,[.48,.49,.45],8,5);builder.box(x,y+scale*.90,z,scale*.58,.12,.18,[.46,.47,.43]);
  }
}

function addHouseFootpath(builder,x,z,baseY,size,axis,roadSide,roadGap,mapSeed,seed,heightAt=terrainHeight){
  // Short pedestrian access paths are generated only beside houses and stop
  // before the roadway. Each paving slab follows the actual terrain surface.
  const length=clamp(roadGap-6.9-size*.56,3.2,19.5),width=1.18,segments=Math.max(2,Math.ceil(length/2.05));
  const dir=-roadSide,front=size*.58+.65;
  for(let i=0;i<segments;i++){
    const along=front+(i+.5)*length/segments,px=axis==='horizontal'?x:x+dir*along,pz=axis==='horizontal'?z+dir*along:z;
    const y=heightAt(px,pz);
    if(y<=WATER_LEVEL+.28)return;
    const slabLength=length/segments-.045,tint=(i%3===0)?[.48,.48,.44]:[.54,.53,.48];
    if(axis==='horizontal')builder.box(px,y+.075,pz,width,.105,slabLength,tint);
    else builder.box(px,y+.075,pz,slabLength,.105,width,tint);
    // Narrow, low edge stones give the path a readable border without creating
    // collision clutter or extending it beyond the residential lot.
    if(i%2===0){
      if(axis==='horizontal')for(const side of [-1,1])builder.box(px+side*(width*.5+.055),y+.045,pz,.09,.07,slabLength,[.36,.37,.35]);
      else for(const side of [-1,1])builder.box(px,y+.045,pz+side*(width*.5+.055),slabLength,.07,.09,[.36,.37,.35]);
    }
  }
  const padX=axis==='horizontal'?x:x+dir*(front-.25),padZ=axis==='horizontal'?z+dir*(front-.25):z,padY=heightAt(padX,padZ);
  if(padY>WATER_LEVEL+.28)builder.box(padX,padY+.075,padZ,1.62,.11,1.38,[.57,.55,.49]);
}

const NULL_GEOMETRY_BUILDER=Object.freeze({tri(){},quad(){},box(){},cylinder(){},cone(){},sphere(){},toMesh(){return null;}});
function buildProps(gl,cx,cz,mapSeed=0,heightAt=terrainHeight,emitGeometry=true,collisionAuditOnly=false,detailLevel=0){
  detailLevel=Math.max(0,Math.min(3,detailLevel|0));
  // Buildings keep one deterministic mesh representation at every world
  // distance. Switching from the far proxy to the near facade was still visible
  // as an outline-to-solid/pop-in event, even though the sector itself committed
  // atomically. Only vegetation/rocks use distance LOD; all building bodies,
  // roofs and facade details are generated identically for LOD 0..3.
  const buildingLod=0;
  const makeBuilder=(enabled=true)=>emitGeometry&&enabled?new MeshBuilder():NULL_GEOMETRY_BUILDER;
  const foliage=makeBuilder(),trunks=makeBuilder(),rocks=makeBuilder();
  const walls=makeBuilder(),buildingDetails=makeBuilder(buildingLod<=1),streetFurniture=makeBuilder(detailLevel===0);
  const collisions = [], sx = cx * CHUNK_SIZE, sz = cz * CHUNK_SIZE;
  const centerBiome = biomeData(biomeAt(sx + CHUNK_SIZE * .5, sz + CHUNK_SIZE * .5, mapSeed)), seed = cx * 917 + cz * 1731 + 41 + mapSeed * 19;
  const kind=mapKind(mapSeed),density=[1,.64,.20,.02][detailLevel]; // Distance-scaled vegetation/rocks only; building placements are generated separately at every LOD.
  const baseCount=kind==='city'?86:kind==='village'?200+Math.floor(rand(seed,890)*31):180+Math.floor(rand(seed,890)*61),count=collisionAuditOnly?0:Math.max(1,Math.round(baseCount*density));
  for (let i = 0; i < count; i++) {
    const rx = rand(seed, i * 7 + 1), rz = rand(seed, i * 7 + 2), x = sx + rx * CHUNK_SIZE, z = sz + rz * CHUNK_SIZE;
    const h=heightAt(x,z);
    if(h<=WATER_LEVEL+PROP_WATER_CLEARANCE)continue;
    if(!isRoadClearanceAtLeast(x,z,mapSeed,13.5))continue;
    const scale = (.64 + rand(seed, i * 7 + 3) * 1.45) * (centerBiome.name === 'ИЗУМРУДНЫЙ ЛЕС' ? 1.18 : 1);
    if(!isDryFootprintAt(x,z,scale*1.22,mapSeed,heightAt,h))continue;
    const choice = rand(seed, i * 7 + 4);
    if(kind==='city') {
      if(choice>.28){addTree(trunks,foliage,x,h,z,scale*.95,{...centerBiome,tree:[.10,.23,.16]},seed+i,detailLevel);collisions.push({x,z,radius:scale*.22,type:'tree',height:scale*1.8});}
      else addShrub(foliage,x,h,z,scale*.72,[.10,.24,.15],seed+i,detailLevel);
    } else if(kind==='village') {
      if(choice>.58){addTree(trunks,foliage,x,h,z,scale*1.18,centerBiome,seed+i,detailLevel);collisions.push({x,z,radius:scale*.25,type:'tree',height:scale*2.0});}
      else if(choice>.28){addShrub(foliage,x,h,z,scale*.82,centerBiome.tree,seed+i,detailLevel);}
      else if(addRock(rocks,x,h,z,scale*.62,[.35,.37,.31],seed+i,detailLevel))collisions.push({x,z,radius:scale*.52,type:'rock',height:scale*.8});
    } else if (centerBiome.name === 'КРАСНАЯ ПУСТЫНЯ') {
      if (choice > .68) { addTree(trunks, foliage, x, h, z, scale * 1.5, centerBiome, seed + i, detailLevel); collisions.push({ x, z, radius: scale * .24, type: 'tree', height: scale * 2.1 }); }
      else if (choice > .28) { if(addRock(rocks, x, h, z, scale * .84, [.48, .29, .19], seed + i, detailLevel))collisions.push({ x, z, radius: scale * .68, type: 'rock', height: scale }); }
      else addShrub(foliage, x, h, z, scale, centerBiome.tree, seed + i, detailLevel);
    } else if (centerBiome.name === 'СЕВЕРНЫЙ ХРЕБЕТ') {
      if (choice > .40) { addTree(trunks, foliage, x, h, z, scale * 1.75, centerBiome, seed + i, detailLevel); collisions.push({ x, z, radius: scale * .26, type: 'tree', height: scale * 2.5 }); }
      else { if(addRock(rocks, x, h, z, scale * 1.12, [.43, .46, .48], seed + i, detailLevel))collisions.push({ x, z, radius: scale * .78, type: 'rock', height: scale * 1.2 }); }
    } else if (centerBiome.name === 'ЛАЗУРНОЕ ПОБЕРЕЖЬЕ') {
      if (choice > .64) { addTree(trunks, foliage, x, h, z, scale * 1.25, centerBiome, seed + i, detailLevel); collisions.push({ x, z, radius: scale * .25, type: 'tree', height: scale * 2.2 }); }
      else if (choice > .24) { if(addRock(rocks, x, h, z, scale * .62, [.58, .54, .43], seed + i, detailLevel))collisions.push({ x, z, radius: scale * .46, type: 'rock', height: scale * .8 }); }
      else addShrub(foliage, x, h, z, scale * .85, centerBiome.tree, seed + i);
    } else if (centerBiome.name === 'МЕДНЫЙ КАНЬОН') {
      if (choice > .82) { addTree(trunks, foliage, x, h, z, scale * .9, centerBiome, seed + i, detailLevel); collisions.push({ x, z, radius: scale * .22, type: 'tree', height: scale * 1.6 }); }
      else { if(addRock(rocks, x, h, z, scale * 1.55, [.50, .25, .16], seed + i, detailLevel))collisions.push({ x, z, radius: scale * .95, type: 'rock', height: scale * 1.4 }); }
    } else {
      if (choice > .50) { addTree(trunks, foliage, x, h, z, scale, centerBiome, seed + i, detailLevel); collisions.push({ x, z, radius: scale * .25, type: 'tree', height: scale * 1.9 }); }
      else if (choice > .23) addShrub(foliage, x, h, z, scale * .8, centerBiome.tree, seed + i, detailLevel);
      else { if(addRock(rocks, x, h, z, scale * .7, [.39, .41, .36], seed + i, detailLevel))collisions.push({ x, z, radius: scale * .55, type: 'rock', height: scale }); }
    }
  }

  // Detailed grass layers: meadow blades, dry tufts and low broadleaf clumps, kept away from asphalt.
  if(!collisionAuditOnly&&kind!=='city'&&detailLevel<2){
    const baseGrassCount=kind==='village'?112:centerBiome.name==='ИЗУМРУДНЫЙ ЛЕС'?96:78,grassCount=Math.round(baseGrassCount*(detailLevel===0?1:.55));
    for(let g=0;g<grassCount;g++){
      const gx=sx+rand(seed,5100+g)*CHUNK_SIZE,gz=sz+rand(seed,5300+g)*CHUNK_SIZE;
      const gh=heightAt(gx,gz);if(gh<=WATER_LEVEL+.55||!isRoadClearanceAtLeast(gx,gz,mapSeed,9.8))continue;
      const local=biomeData(biomeAt(gx,gz,mapSeed));if(['КРАСНАЯ ПУСТЫНЯ','СЕВЕРНЫЙ ХРЕБЕТ','МЕДНЫЙ КАНЬОН'].includes(local.name)&&rand(seed,5500+g)>.20)continue;
      const gs=.55+rand(seed,5700+g)*1.35;if(!isDryFootprintAt(gx,gz,gs*1.3,mapSeed,heightAt,gh))continue;addGrassClump(foliage,gx,gh+.018,gz,gs,local.tree,seed+g*13,detailLevel);
    }
  }

  // The rural map gets cultivated field strips, irrigation furrows and farm silos.
  if(kind==='village'&&!collisionAuditOnly&&detailLevel<2){
    for(let field=0;field<5;field++){
      const fx=sx+24+rand(seed,3000+field)*192,fz=sz+24+rand(seed,3100+field)*192;
      if(heightAt(fx,fz)<=WATER_LEVEL+.8||!isRoadClearanceAtLeast(fx,fz,mapSeed,20))continue;
      const width=15+rand(seed,3200+field)*17,depth=20+rand(seed,3300+field)*24,angle=rand(seed,3400+field)>.5;if(!isDryFootprintAt(fx,fz,Math.hypot(width,depth)*.56,mapSeed,heightAt))continue;
      const rows=6+Math.floor(rand(seed,3500+field)*4),plants=9;
      for(let row=0;row<rows;row++){
        const offset=(row/(rows-1)-.5)*(angle?width:depth);
        const rowX=angle?fx+offset:fx,rowZ=angle?fz:fz+offset,rowY=heightAt(rowX,rowZ);
        if(rowY>WATER_LEVEL+.45){
          if(angle)streetFurniture.box(rowX,rowY+.035,rowZ,width/rows*.28,.045,depth,[.25,.31,.14]);
          else streetFurniture.box(rowX,rowY+.035,rowZ,width,.045,depth/rows*.28,[.25,.31,.14]);
        }
        for(let plant=0;plant<plants;plant++){
          const along=(plant/(plants-1)-.5)*(angle?depth:width);
          const px=angle?fx+offset:fx+along,pz=angle?fz+along:fz+offset,py=heightAt(px,pz);if(py<=WATER_LEVEL+.45)continue;
          foliage.sphere(px,py+.24,pz,.15+rand(seed,3600+field*100+row*plants+plant)*.08,[.38,.48,.19],5,3);
        }
      }
    }
  }
  // Keep rural silos in every LOD. Only their mesh detail changes with distance;
  // their deterministic placement and collision footprint never disappear.
  if(kind==='village'&&!collisionAuditOnly){
    const siloX=sx+34+rand(seed,3800)*170,siloZ=sz+34+rand(seed,3900)*170;
    if(heightAt(siloX,siloZ)>WATER_LEVEL+1.1&&isDryFootprintAt(siloX,siloZ,3.1,mapSeed,heightAt)&&isRoadClearanceAtLeast(siloX,siloZ,mapSeed,24)){
      const sy=heightAt(siloX,siloZ);
      // Silos are part of the building batch at every LOD. Keeping them in
      // street-furniture at LOD 0 but in the building batch farther away caused
      // a visible outline/pop when the sector changed detail level. Use one
      // deterministic mesh in the same atomic building upload at all distances.
      walls.cylinder(siloX,sy+4.2,siloZ,2.5,8.4,[.58,.60,.56],8,2.25);
      walls.sphere(siloX,sy+8.4,siloZ,2.5,[.48,.52,.50],7,4);
      collisions.push({x:siloX,z:siloZ,radius:2.6,type:'silo',height:9});
    }
  }

  // Roadside architecture changes by map archetype: high-rise blocks in the city,
  // farmhouses and barns in the countryside, and small landmarks in natural maps.
  const baseBuildingCount=kind==='city'?27+Math.floor(rand(seed,990)*15):kind==='village'?6+Math.floor(rand(seed,990)*6):6+Math.floor(rand(seed,990)*9),buildingCount=Math.max(1,baseBuildingCount);
  for(let i=0;i<buildingCount;i++){
    const horizontal=rand(seed,1000+i)>.48;let x,z,roadSide=rand(seed,10000+i)>.5?1:-1;
    if(horizontal){x=sx+18+rand(seed,1100+i)*204;const row=kind==='city'?cz*4+Math.floor(rand(seed,1190+i)*4):nearestRoadLane((sz+CHUNK_SIZE*.5-roadGridSpacing(mapSeed)*.5)/roadGridSpacing(mapSeed),mapSeed,'horizontal');z=roadCenterZ(x,row,mapSeed)+roadSide*(kind==='city'?26+rand(seed,1300+i)*5:kind==='village'?22+rand(seed,1300+i)*42:18+rand(seed,1300+i)*22);}
    else{z=sz+18+rand(seed,1400+i)*204;const col=kind==='city'?cx*4+Math.floor(rand(seed,1490+i)*4):nearestRoadLane((sx+CHUNK_SIZE*.5-roadGridSpacing(mapSeed)*.5)/roadGridSpacing(mapSeed),mapSeed,'vertical');x=roadCenterX(z,col,mapSeed)+roadSide*(kind==='city'?26+rand(seed,1600+i)*5:kind==='village'?22+rand(seed,1600+i)*42:18+rand(seed,1600+i)*22);}
    // A sparse road lane can be hundreds of metres from this sector. Previously
    // this chunk still emitted buildings at that distant road coordinate, so
    // geometry/collisions were owned by the wrong chunk and later vanished when
    // that unrelated sector left the streaming window. Every building is now
    // emitted only by the sector containing its actual world-space anchor.
    if(Math.floor(x/CHUNK_SIZE)!==cx||Math.floor(z/CHUNK_SIZE)!==cz)continue;
    const size=6+rand(seed,1700+i)*7,variant=Math.floor(rand(seed,1800+i)*48),districtRadius=Math.hypot(x,z);
    let houseSize=size,houseVariant=kind==='village'?(i%48):variant,urbanStyle=-1,dimensions;
    if(kind==='city'&&districtRadius>1120){houseSize=6.5+rand(seed,1820+i)*5.2;houseVariant=Math.floor(rand(seed,1830+i)*48);dimensions=houseDimensions(houseSize,houseVariant);}
    else if(kind==='city'){urbanStyle=Math.floor(rand(seed,1810+i)*8);dimensions=urbanBuildingDimensions(seed+i,urbanStyle);}
    else dimensions=houseDimensions(kind==='village'?size*1.22:size,houseVariant);
    const placement={x,z};
    if(!isRoadClearRect(placement,dimensions.width*.5,dimensions.depth*.5,mapSeed,kind))continue;
    x=placement.x;z=placement.z;
    const roadGap=distanceToRoad(x,z,mapSeed),siteProfile=sampleBuildingSiteProfile(x,z,dimensions.width*.5,dimensions.depth*.5,heightAt);
    if(!buildingSiteIsUsable(siteProfile))continue;
    const h=siteProfile.baseHeight,footprintRadius=kind==='city'&&districtRadius<=1120?20:Math.hypot(dimensions.width*.5,dimensions.depth*.5)+1.0;
    if(!isDryFootprintAt(x,z,footprintRadius,mapSeed,heightAt,h))continue;
    if(kind==='city'){
      if(districtRadius>1120){
        // The outer city ring gradually becomes a true suburb: smaller lots,
        // detached houses, driveways, front yards and tree belts.
        collisions.push(addHouseForLod(walls,buildingDetails,x,h,z,houseSize,seed+i,houseVariant,buildingLod,siteProfile));
        if(rand(seed,1840+i)>.38){
          const side=rand(seed,1850+i)>.5?1:-1,driveX=x+side*(houseSize*1.15+2.0);
          buildingDetails.box(driveX,h+.035,z+houseSize*.42,2.8,.055,houseSize*.72,[.28,.29,.28]);
          if(rand(seed,1860+i)>.48){const tx=x+side*(houseSize*1.8+5),tz=z+houseSize*.5,ty=heightAt(tx,tz);if(isDryFootprintAt(tx,tz,3.1,mapSeed,heightAt,ty)&&isRoadClearanceAtLeast(tx,tz,mapSeed,2)){addTree(trunks,foliage,tx,ty,tz,1.8+rand(seed,1870+i)*1.4,{...centerBiome,tree:[.12,.31,.18]},seed+i*3,detailLevel);}}
        }
      }else collisions.push(addUrbanBuildingForLod(walls,buildingDetails,x,h,z,seed+i,urbanStyle,districtRadius,buildingLod,siteProfile));
    }else collisions.push(addHouseForLod(walls,buildingDetails,x,h,z,houseSize,seed+i,houseVariant,buildingLod,siteProfile));
    if((kind!=='city'||Math.hypot(x,z)>1120)){
      if(roadGap<48)addHouseFootpath(buildingDetails,x,z,h,houseSize,horizontal?'horizontal':'vertical',roadSide,roadGap,mapSeed,seed+i);
    }
    if(detailLevel===0&&i===0&&rand(seed,1900+i)>.35){
      const side=rand(seed,2000+i)>.5?1:-1,billboard={x:x+side*(size*1.3+7),z:z+size*.8};
      if(isRoadClearCircle(billboard,size,mapSeed,4)){const by=heightAt(billboard.x,billboard.z);if(isDryFootprintAt(billboard.x,billboard.z,size*1.1,mapSeed,heightAt,by)){addBillboard(streetFurniture,billboard.x,by,billboard.z,size*.75,seed+i);collisions.push({x:billboard.x,z:billboard.z,radius:size,type:'billboard',height:size*2.1});}}
    }
  }

  // Chunk-owned points of interest use the same collision and mesh batches as
  // ordinary structures, so streaming/eviction remains deterministic.
  const landmarks=placeLandmarks(`${cx},${cz}`,mapSeed,heightAt);
  for(const landmark of landmarks){
    const ly=heightAt(landmark.x,landmark.z),size=landmark.scale||8;
    if(landmark.category==='village-cluster'){
      for(let n=0;n<3;n++){const point={x:landmark.x+(n-1)*size*1.55,z:landmark.z+(n===1?size*.9:-size*.25)},houseSize=size*.72,design=43+n%2,dims=houseDimensions(houseSize,design);if(!isRoadClearRect(point,dims.width*.5,dims.depth*.5,mapSeed,kind,1))continue;const site=sampleBuildingSiteProfile(point.x,point.z,dims.width*.5,dims.depth*.5,heightAt);if(!buildingSiteIsUsable(site))continue;const hy=site.baseHeight;if(isDryFootprintAt(point.x,point.z,Math.hypot(dims.width*.5,dims.depth*.5)+.5,mapSeed,heightAt,hy))collisions.push({...addHouseForLod(walls,buildingDetails,point.x,hy,point.z,houseSize,seed+820+n,design,buildingLod,site),poiCategory:landmark.category,poiName:landmark.label});}
    }else if(landmark.category==='farm-cluster'){
      for(let n=0;n<2;n++){const point={x:landmark.x+(n?size*1.25:-size*.75),z:landmark.z+(n?size*.45:-size*.25)},houseSize=size*.9,design=n?40:41,dims=houseDimensions(houseSize,design);if(!isRoadClearRect(point,dims.width*.5,dims.depth*.5,mapSeed,kind,1))continue;const site=sampleBuildingSiteProfile(point.x,point.z,dims.width*.5,dims.depth*.5,heightAt);if(!buildingSiteIsUsable(site))continue;const hy=site.baseHeight;if(isDryFootprintAt(point.x,point.z,Math.hypot(dims.width*.5,dims.depth*.5)+.5,mapSeed,heightAt,hy))collisions.push({...addHouseForLod(walls,buildingDetails,point.x,hy,point.z,houseSize,seed+840+n,design,buildingLod,site),poiCategory:landmark.category,poiName:landmark.label});}
    }else{
      const design={ 'gas-station':22,'industrial-zone':31,'lighthouse':28,'bridge':29,'tunnel':30,'ruins':24 }[landmark.category]??43,dims=houseDimensions(size,design),point={x:landmark.x,z:landmark.z};
      if(design!==29&&design!==30&&!isRoadClearRect(point,dims.width*.5,dims.depth*.5,mapSeed,kind,1))continue;
      const siteProfile=design===29||design===30?null:sampleBuildingSiteProfile(point.x,point.z,dims.width*.5,dims.depth*.5,heightAt);
      if(design!==29&&design!==30&&!buildingSiteIsUsable(siteProfile))continue;
      const y=siteProfile?.baseHeight??heightAt(point.x,point.z);
      if(design!==29&&design!==30&&!isDryFootprintAt(point.x,point.z,Math.hypot(dims.width*.5,dims.depth*.5)+.5,mapSeed,heightAt,y))continue;
      const built=addHouseForLod(walls,buildingDetails,point.x,y,point.z,size,seed+860,design,buildingLod,siteProfile);
      collisions.push({...built,type:'poi',buildingType:built.type,poiCategory:landmark.category,poiName:landmark.label});
    }
  }

  // Sparse road topologies can leave a sector without any roadside candidate.
  // Keep a small deterministic local landmark in that case rather than allowing
  // a neighbouring sector to populate it with geometry it does not own.
  const hasLocalBuilding=collisions.some(item=>['building','warehouse','bridge','tunnel','poi'].includes(item.type)||item.buildingType);
  if(!hasLocalBuilding){
    let fallback=null,placed=false;
    for(let attempt=0;attempt<196;attempt++){
      const gx=attempt%14,gz=Math.floor(attempt/14),x=sx+16+gx*15.8+rand(seed,7200+attempt)*2.2,z=sz+16+gz*15.8+rand(seed,7300+attempt)*2.2;
      const size=5.2+rand(seed,7400+attempt)*1.3,design=kind==='city'?Math.floor(rand(seed,7500+attempt)*8):Math.floor(rand(seed,7600+attempt)*22),dims=kind==='city'?urbanBuildingDimensions(seed+attempt,design):houseDimensions(size,design);
      const footprint=Math.hypot(dims.width*.5,dims.depth*.5),roadGap=distanceToRoad(x,z,mapSeed);
      const roadClear=isRoadClearRect({x,z},dims.width*.5,dims.depth*.5,mapSeed,kind);
      const fallbackGap=maxRoadHalfWidthForMap(mapSeed)+1.5+footprint;
      // Cheap road/shore checks run before the exact terrain-triangle profile.
      // Empty rural/coastal sectors can try 196 deterministic candidates; doing
      // the expensive footprint intersection for every rejected point was a
      // substantial worker-time spike on those maps.
      if(!roadClear&&roadGap<fallbackGap)continue;
      if(!roadClear&&fallback&&roadGap<=fallback.roadGap)continue;
      if(heightAt(x,z)<=WATER_LEVEL+PROP_WATER_CLEARANCE)continue;
      const siteProfile=sampleBuildingSiteProfile(x,z,dims.width*.5,dims.depth*.5,heightAt);
      if(!buildingSiteIsUsable(siteProfile))continue;
      const y=siteProfile.baseHeight;
      if(!isDryFootprintAt(x,z,footprint+.5,mapSeed,heightAt,y))continue;
      if(roadClear){
        collisions.push(kind==='city'?addUrbanBuildingForLod(walls,buildingDetails,x,y,z,seed+7700+attempt,design,Math.hypot(x,z),buildingLod,siteProfile):addHouseForLod(walls,buildingDetails,x,y,z,size,seed+7700+attempt,design,buildingLod,siteProfile));
        placed=true;break;
      }
      fallback={x,z,y,size,design,footprint,roadGap,attempt,siteProfile};
    }
    // A narrow clearance fallback is useful on island/coastal sectors where
    // every dry buildable point sits close to a road; it still keeps the full
    // building footprint outside the carriageway and inside this owning chunk.
    if(!placed&&fallback&&fallback.roadGap>=maxRoadHalfWidthForMap(mapSeed)+1.5+fallback.footprint){
      collisions.push(kind==='city'?addUrbanBuildingForLod(walls,buildingDetails,fallback.x,fallback.y,fallback.z,seed+7700+fallback.attempt,fallback.design,Math.hypot(fallback.x,fallback.z),buildingLod,fallback.siteProfile):addHouseForLod(walls,buildingDetails,fallback.x,fallback.y,fallback.z,fallback.size,seed+7700+fallback.attempt,fallback.design,buildingLod,fallback.siteProfile));
    }
  }

  // Small roadside props break up repetition: mailboxes, split-rail fencing and direction posts.
  if(kind==='village'&&!collisionAuditOnly&&detailLevel<2){
    for(let i=0;i<3;i++){
      const x=sx+35+rand(seed,4200+i)*170,z=sz+25+rand(seed,4300+i)*190;
      const y=heightAt(x,z);if(y<=WATER_LEVEL+PROP_WATER_CLEARANCE||!isRoadClearanceAtLeast(x,z,mapSeed,15))continue;
      const side=rand(seed,4400+i)>.5?1:-1;
      streetFurniture.box(x,y+.62,z,.10,1.18,.10,[.28,.22,.15]);
      streetFurniture.box(x+side*.12,y+1.00,z,.46,.26,.34,[.48,.25,.13]);
      streetFurniture.box(x+side*.12,y+1.02,z-.18,.31,.14,.025,[.76,.69,.48]);
    }
    for(let fence=0;fence<2;fence++){
      const fx=sx+25+rand(seed,4500+fence)*180,fz=sz+28+rand(seed,4600+fence)*180;
      if(heightAt(fx,fz)<=WATER_LEVEL+PROP_WATER_CLEARANCE||!isRoadClearanceAtLeast(fx,fz,mapSeed,22))continue;
      const length=12+rand(seed,4700+fence)*12,angle=rand(seed,4800+fence)*Math.PI;
      const fencePosts=[];let fenceOnLand=true;
      for(let post=0;post<=4;post++){
        const t=post/4-.5,px=fx+Math.cos(angle)*length*t,pz=fz+Math.sin(angle)*length*t,py=heightAt(px,pz);
        if(py<=WATER_LEVEL+.45){fenceOnLand=false;break;}fencePosts.push({px,pz,py});
      }
      if(fenceOnLand){
        for(const post of fencePosts)streetFurniture.box(post.px,post.py+.62,post.pz,.13,1.24,.13,[.28,.19,.12]);
        for(let rail=0;rail<2;rail++)streetFurniture.box(fx,heightAt(fx,fz)+.39+rail*.40,fz,length,.075,.08,[.42,.30,.18]);
      }
    }
  }
  // A varied roadside sprite set makes each route legible: signs, benches, bins,
  // bus shelters, cones, utility poles, hydrants, mailboxes, bollards and notice boards.
  const roadsideCount=collisionAuditOnly?0:kind==='city'?18:kind==='village'?10:6;
  for(let i=0;i<roadsideCount;i++){
    const horizontal=rand(seed,6100+i)>.5,coordinate=sx+30+rand(seed,6200+i)*180;
    const lane=kind==='city'?Math.round((sz+CHUNK_SIZE*.5-30)/60):Math.round((sz+CHUNK_SIZE*.5-roadGridSpacing(mapSeed)*.5)/roadGridSpacing(mapSeed));
    const row=kind==='city'?Math.max(cz*4,Math.min(cz*4+3,lane)):lane;
    const roadX=horizontal?coordinate:roadCenterX(sz+30+rand(seed,6300+i)*180,Math.round((sx+CHUNK_SIZE*.5-roadGridSpacing(mapSeed)*.5)/roadGridSpacing(mapSeed)),mapSeed);
    const roadZ=horizontal?roadCenterZ(coordinate,row,mapSeed):sz+30+rand(seed,6300+i)*180;
    const side=rand(seed,6400+i)>.5?1:-1,offset=kind==='city'?9.5+rand(seed,6500+i)*3:kind==='village'?8.5+rand(seed,6500+i)*5:9+rand(seed,6500+i)*4;
    const point={x:horizontal?roadX:roadX+side*offset,z:horizontal?roadZ+side*offset:roadZ};
    const variant=Math.floor(rand(seed,6600+i)*30),scale=variant===3?1.5:.75+rand(seed,6700+i)*.65;
    if(!isRoadClearCircle(point,scale*1.25,mapSeed,1.5))continue;
    const x=point.x,z=point.z,y=heightAt(x,z);if(y<=WATER_LEVEL+PROP_WATER_CLEARANCE||!isDryFootprintAt(x,z,scale*1.25,mapSeed,heightAt,y))continue;
    addRoadsideSprite(streetFurniture,x,y,z,scale,variant,seed+i);
    if([0,5,8,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29].includes(variant))collisions.push({x,z,radius:variant===5?.32:.24,type:'street-prop',height:scale*2.5,variant});
  }
  // Lighting pylons are placed near road edges, but outside the drivable surface.
  if (!collisionAuditOnly&&rand(seed, 2400) > .18) {
    for (let i = 0; i < 2; i++) {
      const x=sx+32+i*164+rand(seed,2500+i)*24,row=kind==='city'?cz*4+(i*2%4):nearestRoadLane((sz+CHUNK_SIZE*.5-roadGridSpacing(mapSeed)*.5)/roadGridSpacing(mapSeed),mapSeed,'horizontal'),z=roadCenterZ(x,row,mapSeed)+(i%2?1:-1)*(kind==='city'?15.5:10.8);
      const lampPoint={x,z};if(!isRoadClearCircle(lampPoint,.55,mapSeed,2.5))continue;
      const lampY=heightAt(lampPoint.x,lampPoint.z);if(lampY<=WATER_LEVEL+PROP_WATER_CLEARANCE||!isDryFootprintAt(lampPoint.x,lampPoint.z,3.1,mapSeed,heightAt,lampY))continue;
      addStreetLamp(streetFurniture,lampPoint.x,lampY,lampPoint.z,.78);
      collisions.push({ x:lampPoint.x, z:lampPoint.z, radius: .36, type: 'lamp', height: 4 });
    }
  }
  return {
    mesh: foliage.toMesh(gl), trunks: trunks.toMesh(gl), rocks: rocks.toMesh(gl),
    buildings: walls.toMesh(gl), buildingDetails: buildingDetails.toMesh(gl),
    structures: streetFurniture.toMesh(gl), collisions
  };
}

function buildWater(gl,cx,cz,mapSeed=0,heightAt=terrainHeight,waterLevel=WATER_LEVEL){
  // Shoreline clipping is terrain-accurate. Road exclusion is evaluated once
  // per wet cell at its centre with a half-diagonal safety margin, avoiding
  // thousands of expensive full-network distance queries at every vertex.
  const builder=new MeshBuilder(),sx=cx*CHUNK_SIZE,sz=cz*CHUNK_SIZE;
  const sea=waterLevel,grid=40,step=CHUNK_SIZE/grid,roadSafety=13.5,cellRoadMargin=roadSafety+step*.7072+.45;
  const stride=grid+1,depths=new Float32Array(stride*stride),levels=new Float32Array(stride*stride);let lowland=false;
  for(let z=0;z<=grid;z++)for(let x=0;x<=grid;x++){
    const wx=sx+x*step,wz=sz+z*step,h=heightAt(wx,wz),feature=waterFeatureAt(wx,wz,mapSeed),level=Math.max(h<sea?sea:-Infinity,feature?.level??-Infinity),depth=Number.isFinite(level)?level-.055-h:-1;
    depths[z*stride+x]=depth;levels[z*stride+x]=Number.isFinite(level)?level+.025:sea+.025;if(depth>0)lowland=true;
  }
  if(!lowland)return null;
  const color=[.025,.19,.285];
  const point=(gx,gz)=>({p:[sx+gx*step,levels[gz*stride+gx],sz+gz*step],c:depths[gz*stride+gx]});
  const clipTriangle=tri=>{
    const out=[];
    for(let i=0;i<tri.length;i++){
      const a=tri[i],b=tri[(i+1)%tri.length],insideA=a.c>0,insideB=b.c>0;
      if(insideA&&insideB)out.push(b);
      else if(insideA&&!insideB){const t=a.c/(a.c-b.c);out.push({p:[a.p[0]+(b.p[0]-a.p[0])*t,a.p[1]+(b.p[1]-a.p[1])*t,a.p[2]+(b.p[2]-a.p[2])*t],c:0});}
      else if(!insideA&&insideB){const t=a.c/(a.c-b.c);out.push({p:[a.p[0]+(b.p[0]-a.p[0])*t,a.p[1]+(b.p[1]-a.p[1])*t,a.p[2]+(b.p[2]-a.p[2])*t],c:0});out.push(b);}
    }
    if(out.length<3)return;
    for(let i=1;i<out.length-1;i++)builder.tri(out[0].p,out[i].p,out[i+1].p,color);
  };
  for(let z=0;z<grid;z++)for(let x=0;x<grid;x++){
    const p00=point(x,z),p01=point(x,z+1),p11=point(x+1,z+1),p10=point(x+1,z);
    if(p00.c<=0&&p01.c<=0&&p11.c<=0&&p10.c<=0)continue;
    const mx=sx+(x+.5)*step,mz=sz+(z+.5)*step;
    // Distance is 1-Lipschitz: clearing the cell centre by half its diagonal
    // guarantees every point of the water cell remains beyond roadSafety.
    if(distanceToRoad(mx,mz,mapSeed)<cellRoadMargin)continue;
    clipTriangle([p00,p01,p11]);clipTriangle([p00,p11,p10]);
  }
  return builder.toMesh(gl);
}
// Liang–Barsky clips a line segment against the minimap AABB. Unlike a
// point-only test, it detects a route crossing the visible window even when
// both sparse polyline samples fall outside (notably at sharp approach angles).
function segmentIntersectsAabb(a,b,minX,minZ,maxX,maxZ){
  const dx=b[0]-a[0],dz=b[1]-a[1],p=[-dx,dx,-dz,dz],q=[a[0]-minX,maxX-a[0],a[1]-minZ,maxZ-a[1]];
  let t0=0,t1=1;
  for(let i=0;i<4;i++){
    if(Math.abs(p[i])<1e-12){if(q[i]<0)return false;continue;}
    const ratio=q[i]/p[i];
    if(p[i]<0){if(ratio>t1)return false;t0=Math.max(t0,ratio);}
    else{if(ratio<t0)return false;t1=Math.min(t1,ratio);}
  }
  return t0<=t1;
}

function roadInfoAtSeed(x,z,mapSeed=0,yaw=null){
    const spacing=roadGridSpacing(mapSeed),row=Math.round((z-spacing*.5)/spacing),col=Math.round((x-spacing*.5)/spacing),kind=mapKind(mapSeed),e=CHUNK_SIZE/ROAD_STEPS,laneRadius=kind==='city'?1:2;
    const candidates=[];
    for(let r=row-laneRadius;r<=row+laneRadius;r++)if(roadLaneEnabled(r,mapSeed,'horizontal')){
      const offset=z-roadCenterZ(x,r,mapSeed),slope=(roadCenterZ(x+e,r,mapSeed)-roadCenterZ(x-e,r,mapSeed))/(2*e),inv=1/Math.hypot(1,slope),secondary=roadLaneIsSecondary(r,mapSeed);
      candidates.push({distance:Math.abs(offset)*inv,offset,tangent:[inv,slope*inv],normal:[-slope*inv,inv],axis:'horizontal',row:r,centerX:x,centerZ:roadCenterZ(x,r,mapSeed),...roadTypeData('horizontal',secondary)});
    }
    for(let c=col-laneRadius;c<=col+laneRadius;c++)if(roadLaneEnabled(c,mapSeed,'vertical')){
      const offset=x-roadCenterX(z,c,mapSeed),slope=(roadCenterX(z+e,c,mapSeed)-roadCenterX(z-e,c,mapSeed))/(2*e),inv=1/Math.hypot(1,slope),secondary=roadLaneIsSecondary(c,mapSeed);
      candidates.push({distance:Math.abs(offset)*inv,offset,tangent:[slope*inv,inv],normal:[inv,-slope*inv],axis:'vertical',column:c,centerX:roadCenterX(z,c,mapSeed),centerZ:z,...{...roadTypeData('vertical',secondary),roadOffset:.025,shoulderOffset:-.035}});
    }
    if(kind!=='city'){
      const diagSpacing=diagonalRoadSpacing(mapSeed),baseLane=Math.round((z-diagonalRoadSlope(mapSeed)*x)/diagSpacing);
      for(let d=-2;d<=2;d++){
        const lane=baseLane+d;if(!roadLaneEnabled(lane,mapSeed,'diagonal'))continue;
        const centerZ=diagonalRoadCenterZ(x,lane,mapSeed),offset=z-centerZ,slope=(diagonalRoadCenterZ(x+e,lane,mapSeed)-diagonalRoadCenterZ(x-e,lane,mapSeed))/(2*e),inv=1/Math.hypot(1,slope),secondary=roadLaneIsSecondary(lane,mapSeed);
        candidates.push({distance:Math.abs(offset)*inv,offset,tangent:[inv,slope*inv],normal:[-slope*inv,inv],axis:'diagonal',lane,centerX:x,centerZ,...ROAD_TYPES.diagonal});
      }
    }
    let bestRoad=candidates.reduce((best,item)=>item.distance<best.distance?item:best,candidates[0]);
    const addCurvedCandidate=(axis,centerFn)=>{
      const centerZ=centerFn(x,mapSeed),slope=(centerFn(x+e,mapSeed)-centerFn(x-e,mapSeed))/(2*e),inv=1/Math.hypot(1,slope),offset=(z-centerZ)*inv,config=ROAD_TYPES[axis];
      const info={distance:Math.abs(offset),offset,tangent:[inv,slope*inv],normal:[-slope*inv,inv],axis,centerX:x,centerZ,...config};
      if(axis==='highway')info.heightOffset=highwayBridgeOffset(x,z,mapSeed);
      if(info.distance<bestRoad.distance+Math.max(7,config.halfWidth+1))candidates.push(info);
    };
    if(isHighwayMap(mapSeed))addCurvedCandidate('highway',highwayCenterZ);
    if(isCoastalMap(mapSeed))addCurvedCandidate('coastal',coastalRoadCenterZ);
    if(isMountainMap(mapSeed)){
      const mountain=mountainRoadInfo(x,z,mapSeed);
      if(mountain.distance<bestRoad.distance+ROAD_TYPES.mountain.halfWidth+1)candidates.push(mountain);
    }
    // Loop roads are expensive to project exactly; first compare a cheap ellipse
    // lower bound and run Newton projection only if a loop can beat the local lanes.
    if(kind!=='city'&&nearestLoopRoadLowerBound(x,z,mapSeed)<bestRoad.distance+7){
      const loop=nearestLoopRoadInfo(x,z,mapSeed);if(loop.distance<bestRoad.distance)candidates.push(loop);
    }
    if(yaw===null)return candidates.reduce((best,item)=>item.distance<best.distance?item:best,candidates[0]);
    const forward=[Math.sin(yaw),-Math.cos(yaw)],score=info=>info.distance+(1-Math.abs(forward[0]*info.tangent[0]+forward[1]*info.tangent[1]))*18;
    return candidates.reduce((best,item)=>score(item)<score(best)?item:best,candidates[0]);
  }

function meshDataByteLength(mesh){
  if(!mesh)return 0;
  let bytes=0;
  for(const field of ['position','normal','color','uv','material'])if(mesh[field]?.byteLength)bytes+=mesh[field].byteLength;
  return bytes;
}
function meshGroupBounds(...meshes){
  let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
  for(const mesh of meshes){
    const positions=mesh?.position;if(!positions)continue;
    for(let i=0;i+2<positions.length;i+=3){
      const x=positions[i],y=positions[i+1],z=positions[i+2];
      if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))continue;
      minX=Math.min(minX,x);minY=Math.min(minY,y);minZ=Math.min(minZ,z);
      maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);maxZ=Math.max(maxZ,z);
    }
  }
  if(!Number.isFinite(minX))return null;
  const center=[(minX+maxX)*.5,(minY+maxY)*.5,(minZ+maxZ)*.5];
  return {min:[minX,minY,minZ],max:[maxX,maxY,maxZ],center,radius:Math.hypot((maxX-minX)*.5,(maxY-minY)*.5,(maxZ-minZ)*.5)};
}
function mergeBuildingCollisionBounds(bounds,collisions,heightAt){
  let min=bounds?.min?.slice()||[Infinity,Infinity,Infinity],max=bounds?.max?.slice()||[-Infinity,-Infinity,-Infinity];
  const buildingTypes=new Set(['building','warehouse','bridge','tunnel','poi','silo']);
  for(const item of collisions||[]){
    if(!item||(!buildingTypes.has(item.type)&&!item.buildingType)||!Number.isFinite(item.x)||!Number.isFinite(item.z))continue;
    const radius=Math.max(1,item.radius||item.halfWidth||item.halfDepth||2)+1.5;
    const base=Number.isFinite(item.baseHeight)?item.baseHeight:heightAt(item.x,item.z);
    const height=Math.max(5,item.height||12);
    min[0]=Math.min(min[0],item.x-radius);max[0]=Math.max(max[0],item.x+radius);
    min[1]=Math.min(min[1],base-2);max[1]=Math.max(max[1],base+height+2);
    min[2]=Math.min(min[2],item.z-radius);max[2]=Math.max(max[2],item.z+radius);
  }
  if(!Number.isFinite(min[0]))return bounds||null;
  const center=[(min[0]+max[0])*.5,(min[1]+max[1])*.5,(min[2]+max[2])*.5];
  return {min,max,center,radius:Math.hypot((max[0]-min[0])*.5,(max[1]-min[1])*.5,(max[2]-min[2])*.5)};
}

function chunkLodForDistance(distance,currentLod=null){
  if(!Number.isInteger(currentLod)||currentLod<0||currentLod>3)return distance<=1.5?0:distance<=2.8?1:distance<=3.8?2:3;
  // Separate the upgrade and downgrade thresholds. A sector no longer bounces
  // between two geometry versions when the camera/car hovers around an LOD edge.
  const boundaries=[1.5,2.8,3.8],hysteresis=.16;let lod=currentLod;
  while(lod<3&&distance>boundaries[lod]+hysteresis)lod++;
  while(lod>0&&distance<boundaries[lod-1]-hysteresis)lod--;
  return lod;
}
export const CHUNK_GEOMETRY_BUDGET_BYTES=144*1024*1024;

export class World {
  constructor(gl,{worker=false,workerCount=2}={}) {
    this.gl=gl;this._terrainContactHeightCache=new Map();this.chunks=new Map();this.collisionGrid=new Map();this.collisionChunkKeys=new Map();this.collisionChunkMaxRadius=new Map();this.maxCollisionRadius=0;this.center=[999999,999999];this.biome='plains';
    this.weather='clear';this.weatherTimer=0;this.timeOfDay=.34;this.discovery=0;this.map=MAPS[0];this.mapSeed=this.map.seed;
    this.environmentResult={lightDirection:[0,0,0],sunPower:.16,lightning:0,headlightPower:0,fog:[0,0,0],fogNear:150,fogFar:1000,wetness:0,grip:1,precipitation:'none',wind:.35,cloudShadow:.18,sky:{horizon:[.045,.075,.13],zenith:[.015,.035,.08],sunDirection:[0,1,0],cloudCover:.28,lightning:0,storm:0}};
    // Standalone builds embed a self-contained classic-worker bundle. Prefer it
    // whenever it is available (file:// and hosted single-file deployments alike),
    // while source/dev builds without the bundle keep using the module worker.
    const fileMode=typeof location!=='undefined'&&location.protocol==='file:';
    const inlineWorkerSource=globalThis.__OPENROAD_CHUNK_WORKER_SOURCE__;
    const useInlineWorker=typeof inlineWorkerSource==='string';
    this.progressive=!!worker;this.workerEnabled=!!worker&&typeof Worker!=='undefined'&&(!fileMode||useInlineWorker);
    this.workerPool=[];this.pendingJobs=[];this.inFlightJobs=new Map();this.desiredChunkLods=new Map();this.lodFallbacks=new Map();this.completedUploads=[];this.uploadQueue=[];this.desiredChunks=new Set();this._staleChunks=new Map();this.streamRadius=4;this.streamPosition=[0,0];this.streamYaw=0;this.streamSpeedKmh=0;this.renderView=null;this.worldVersion=0;this.workerErrors=0;this.gpuGeometryBudgetBytes=CHUNK_GEOMETRY_BUDGET_BYTES;this.gpuGeometryBytes=0;this.failedUploads=0;
    if(this.workerEnabled){
      const count=Math.max(1,Math.min(3,workerCount||2));
      try{
        for(let i=0;i<count;i++){
          let instance,blobUrl=null;
          if(useInlineWorker){
            blobUrl=URL.createObjectURL(new Blob([inlineWorkerSource],{type:'text/javascript'}));
            instance=new Worker(blobUrl,{name:`openroad-chunk-${i}`});
          }else{
            const workerUrl=new URL('./src/world/chunk-worker.js',location.href);
            instance=new Worker(workerUrl,{type:'module',name:`openroad-chunk-${i}`});
          }
          const slot={worker:instance,blobUrl,busy:false,job:null};
          instance.onmessage=event=>this._onWorkerMessage(slot,event.data);
          instance.onerror=error=>this._onWorkerError(slot,error);
          this.workerPool.push(slot);
        }
      }catch(error){
        this.workerEnabled=false;
        for(const slot of this.workerPool){slot.worker.terminate();if(slot.blobUrl)URL.revokeObjectURL(slot.blobUrl);}
        this.workerPool=[];console.warn('Chunk workers unavailable; using time-sliced generation.',error);
      }
    }
  }
  _removeCollisionChunk(chunkKey){
    const records=this.collisionChunkKeys.get(chunkKey);if(!records)return;
    for(const {key,record} of records){const bucket=this.collisionGrid.get(key);if(!bucket)continue;const at=bucket.indexOf(record);if(at>=0)bucket.splice(at,1);if(!bucket.length)this.collisionGrid.delete(key);}
    this.collisionChunkKeys.delete(chunkKey);this.collisionChunkMaxRadius.delete(chunkKey);
    this.maxCollisionRadius=0;for(const radius of this.collisionChunkMaxRadius.values())this.maxCollisionRadius=Math.max(this.maxCollisionRadius,radius);
  }
  _addCollisionChunk(chunkKey,chunk){
    this._removeCollisionChunk(chunkKey);const objects=chunk.collisions||[];if(!objects.length)return;
    const records=[];let chunkMaxRadius=0;
    for(const obstacle of objects){
      const ix=Math.floor(obstacle.x/COLLISION_CELL_SIZE),iz=Math.floor(obstacle.z/COLLISION_CELL_SIZE),key=`${ix},${iz}`;
      let bucket=this.collisionGrid.get(key);if(!bucket){bucket=[];this.collisionGrid.set(key,bucket);}
      const record={obstacle,chunkKey};bucket.push(record);records.push({key,record});
      chunkMaxRadius=Math.max(chunkMaxRadius,obstacle.radius||0);
    }
    this.collisionChunkKeys.set(chunkKey,records);this.collisionChunkMaxRadius.set(chunkKey,chunkMaxRadius);this.maxCollisionRadius=Math.max(this.maxCollisionRadius,chunkMaxRadius);
  }
  chunkKey(x,z){return `${x},${z}`;}
  _chunkDistance(key){const comma=key.indexOf(','),cx=Number(key.slice(0,comma)),cz=Number(key.slice(comma+1));return Math.hypot(cx-this.center[0],cz-this.center[1]);}
  setRenderView(camera,aspect=1){
    if(!camera?.position||!camera?.target){this.renderView=null;return;}
    this.renderView={
      position:[...camera.position],target:[...camera.target],
      fov:Number.isFinite(camera.fov)?camera.fov:Math.PI/3.15,
      aspect:Math.max(.01,Number(aspect)||1)
    };
  }
  _isWithinRenderRetention(key,chunk){
    // Use the exact same 3D frustum predicates as Renderer. A former 2D
    // approximation ignored camera pitch, so tall facades could still be in the
    // renderer's view after their owning chunk had already been evicted.
    const comma=key.indexOf(','),cx=Number(key.slice(0,comma)),cz=Number(key.slice(comma+1));
    const far=Math.min(2100,(this.environmentResult.fogFar||1000));
    // In the live game update() supplies the exact camera before uploads and
    // eviction. During startup/tests or legacy callers without a camera, build
    // a chase-view approximation from the car heading. A radial fallback kept
    // entire rings behind the player alive and could exhaust the GPU budget.
    const [x,z]=this.streamPosition;
    const fx=Math.sin(this.streamYaw||0),fz=-Math.cos(this.streamYaw||0);
    const view=this.renderView||{
      position:[x-fx*12,8,z-fz*12],
      target:[x+fx*2,1.12,z+fz*2],
      fov:Math.PI/3.15,aspect:16/9
    };
    const aspect=view.aspect||16/9;
    if(isTerrainChunkInView(view,aspect,far,cx,cz,CHUNK_CULL_RADIUS,0,CHUNK_SIZE))return true;
    if(chunk?.buildings||chunk?.buildingDetails){
      const fallbackCenter=[(cx+.5)*CHUNK_SIZE,64,(cz+.5)*CHUNK_SIZE];
      const fallbackRadius=Math.hypot(CHUNK_SIZE*.5+22,CHUNK_SIZE*.5+22,78)+12;
      if(isSphereInView(chunk.buildingBounds,view,aspect,far,fallbackCenter,fallbackRadius,0))return true;
    }
    return false;
  }
  _queueChunkJob(job){
    if(!job||job.version!==this.worldVersion||!this.desiredChunks.has(job.key))return false;
    const targetLod=this.desiredChunkLods.get(job.key);
    if(Number.isInteger(targetLod)&&(job.lod??0)!==targetLod)return false;
    const at=this.pendingJobs.findIndex(candidate=>candidate.key===job.key&&candidate.version===job.version);
    if(at>=0){
      // The target can move in either direction as the player crosses LOD bands.
      // Keep the latest requested representation; comparing numeric LOD alone
      // used to permanently prevent coarse downgrades after a chunk was upgraded.
      this.pendingJobs[at]={...this.pendingJobs[at],...job};
      this._refreshPendingJobPriorities();return true;
    }
    this.pendingJobs.push(job);this._refreshPendingJobPriorities();return true;
  }
  _acceptCompletedChunk(data){
    if(!data||data.version!==this.worldVersion||!this.desiredChunks.has(data.key))return false;
    const lod=data.lod??0,desiredLod=this.desiredChunkLods.get(data.key),active=this.chunks.get(data.key);
    if(Number.isInteger(desiredLod)&&lod!==desiredLod)return false;
    if(active&&(active._lod??0)===lod)return false;
    const uploadAt=this.uploadQueue.findIndex(item=>item.data.key===data.key);
    if(uploadAt>=0){
      const uploading=this.uploadQueue[uploadAt];
      if((uploading.lod??uploading.data.lod??0)===lod)return false;
      this._deleteChunk(uploading.chunk);this.uploadQueue.splice(uploadAt,1);
    }
    const completedAt=this.completedUploads.findIndex(item=>item.key===data.key);
    if(completedAt>=0){
      if((this.completedUploads[completedAt].lod??0)===lod)return false;
      this.completedUploads.splice(completedAt,1);
    }
    this.completedUploads.push({...data,distance:this._chunkDistance(data.key)});return true;
  }
  _refreshPendingJobPriorities(){
    if(!this.pendingJobs.length)return;
    const [x,z]=this.streamPosition,fx=Math.sin(this.streamYaw),fz=-Math.cos(this.streamYaw);
    // Re-score queued chunks against the latest car position and heading. This
    // keeps the road ahead first even when the car turns without crossing a seam.
    const lookAheadBias=Math.min(1.12,.42+Math.max(0,this.streamSpeedKmh)/420);
    for(const job of this.pendingJobs){
      const dx=(job.cx+.5)*CHUNK_SIZE-x,dz=(job.cz+.5)*CHUNK_SIZE-z;
      const distance=Math.hypot(dx,dz)/CHUNK_SIZE,forward=(dx*fx+dz*fz)/CHUNK_SIZE;
      job.distance=distance;job.priority=job.cx===this.center[0]&&job.cz===this.center[1]?-1:distance-Math.min(.65,Math.max(0,forward)*lookAheadBias*.2);
    }
    this.pendingJobs.sort((a,b)=>a.priority-b.priority);
  }
  _flushStaleChunks(maxDeletes=2){
    // Releasing many sectors in one frame can issue dozens of WebGL buffer/VAO
    // deletes at a road seam. Drain a small batch each frame; invisible stale
    // geometry stays out of the render list and is reclaimed immediately after.
    let deleted=0;
    for(const [key,chunk] of this._staleChunks){
      if(deleted>=Math.max(1,maxDeletes))break;
      if(this._isWithinRenderRetention(key,chunk))continue;
      this._removeCollisionChunk(key);this._deleteChunk(chunk);this.chunks.delete(key);this._staleChunks.delete(key);deleted++;
    }
    return deleted;
  }
  spawnPoint(){let x=CHUNK_SIZE*.5,z=CHUNK_SIZE*.5;for(let i=0;i<8;i++){const nx=roadCenterX(z,0,this.mapSeed),nz=roadCenterZ(nx,0,this.mapSeed);if(Math.hypot(nx-x,nz-z)<.01){x=nx;z=nz;break;}x=nx;z=nz;}return {x,z,y:this.surfaceHeightAt(x,z,0)-.015,yaw:0};}
  _onWorkerMessage(slot,data){
    const finishedJob=slot.job;slot.busy=false;slot.job=null;
    if(finishedJob&&this.inFlightJobs.get(finishedJob.key)===slot)this.inFlightJobs.delete(finishedJob.key);
    if(data?.ok&&data.version===this.worldVersion&&this.desiredChunks.has(data.key)){
      const accepted=this._acceptCompletedChunk(data),existing=this.chunks.get(data.key),targetLod=this.desiredChunkLods.get(data.key);
      if(!accepted&&existing&&(existing._lod??0)===targetLod)existing._upgradePending=false;
      // If the car crossed another LOD band while this worker was busy, its
      // completed result is stale. The current target job remains queued and is
      // dispatched now that this slot has been released.
    }else if(data?.error){
      if(finishedJob){const existing=this.chunks.get(finishedJob.key);if(existing)existing._upgradePending=false;}
      this.workerErrors++;console.error('Chunk generation failed:',data.error);
      const targetLod=finishedJob?this.desiredChunkLods.get(finishedJob.key):undefined;
      if(finishedJob&&(finishedJob.retryCount||0)<1&&finishedJob.version===this.worldVersion&&this.desiredChunks.has(finishedJob.key)&&Number.isInteger(targetLod)){
        const retry={...finishedJob,lod:targetLod,retryCount:(finishedJob.retryCount||0)+1};this._queueChunkJob(retry);
      }
    }
    this._dispatchWorkerJobs();
  }
  _onWorkerError(slot,error){
    this.workerErrors++;slot.busy=false;const failed=slot.job;slot.job=null;
    if(failed&&this.inFlightJobs.get(failed.key)===slot)this.inFlightJobs.delete(failed.key);
    if(failed){const existing=this.chunks.get(failed.key);if(existing)existing._upgradePending=false;}console.error('Chunk worker failed:',error);
    slot.worker.terminate();if(slot.blobUrl)URL.revokeObjectURL(slot.blobUrl);this.workerPool=this.workerPool.filter(candidate=>candidate!==slot);
    if(failed&&failed.version===this.worldVersion&&this.desiredChunks.has(failed.key))this._queueChunkJob(failed);
    if(!this.workerPool.length){
      // Do not synchronously generate an entire ring after a worker failure.
      // Progressive fallback spreads one CPU chunk across animation frames.
      this.workerEnabled=false;this.progressive=true;
    }else this._dispatchWorkerJobs();
  }
  _dispatchWorkerJobs(){
    if(!this.workerEnabled)return;
    // update() refreshes priorities once per frame before dispatch. Worker
    // callbacks and upload processing reuse that sorted queue instead of sorting
    // the same jobs again several times during a single animation frame.
    for(const slot of this.workerPool){
      if(slot.busy)continue;
      let job=null;
      for(let i=0;i<this.pendingJobs.length;){
        const candidate=this.pendingJobs[i],existing=this.chunks.get(candidate.key),targetLod=this.desiredChunkLods.get(candidate.key);
        const completed=this.completedUploads.find(item=>item.key===candidate.key),uploading=this.uploadQueue.find(item=>item.data.key===candidate.key);
        const completedLod=completed?.lod??Infinity,uploadingLod=uploading?.lod??uploading?.data?.lod??Infinity;
        const stagedLod=Math.min(completedLod,uploadingLod);
        if(candidate.version!==this.worldVersion||!this.desiredChunks.has(candidate.key)||!Number.isInteger(targetLod)||(candidate.lod??0)!==targetLod||existing&&(existing._lod??0)===targetLod||stagedLod===targetLod){
          this.pendingJobs.splice(i,1);if(existing&&(existing._lod??0)===targetLod)existing._upgradePending=false;continue;
        }
        if(this.inFlightJobs.has(candidate.key)){i++;continue;}
        job=this.pendingJobs.splice(i,1)[0];break;
      }
      if(!job)continue;
      slot.busy=true;slot.job=job;this.inFlightJobs.set(job.key,slot);
      try{slot.worker.postMessage(job);}catch(error){this._onWorkerError(slot,error);}
    }
  }
  _evictStaleForBudget(requiredBytes){
    if(this.gpuGeometryBytes+requiredBytes<=this.gpuGeometryBudgetBytes)return true;
    // Never reclaim a retained sector while it can still be drawn inside the
    // renderer's far envelope. Doing so caused whole building groups to vanish
    // during high-speed handoffs. Only stale chunks beyond the retention radius
    // are eligible; otherwise the incoming chunk retries at a coarser LOD.
    const candidates=[...this._staleChunks.entries()].filter(([key,chunk])=>!this._isWithinRenderRetention(key,chunk))
      .sort((a,b)=>this._chunkDistance(b[0])-this._chunkDistance(a[0]));
    for(const [key,chunk] of candidates){
      this._removeCollisionChunk(key);this._deleteChunk(chunk);this.chunks.delete(key);this._staleChunks.delete(key);
      if(this.gpuGeometryBytes+requiredBytes<=this.gpuGeometryBudgetBytes)return true;
    }
    return this.gpuGeometryBytes+requiredBytes<=this.gpuGeometryBudgetBytes;
  }
  _retryAtLowerLod(pending,reason){
    const key=pending.data.key,existing=this.chunks.get(key),lod=pending.lod??pending.data.lod??0;
    this._deleteChunk(pending.chunk);this.failedUploads++;
    if(existing)existing._upgradePending=false;
    if(!this.desiredChunks.has(key))return;
    // A failed downgrade must never replace a complete high-detail sector with
    // an incomplete/coarser one. Keep the current geometry and align the target
    // to it. For a failed upgrade (or initial load), step down one LOD at a time.
    if(existing&&(existing._lod??0)<lod){this.desiredChunkLods.set(key,existing._lod??0);return;}
    if(lod<3){
      const comma=key.indexOf(','),cx=Number(key.slice(0,comma)),cz=Number(key.slice(comma+1)),nextLod=lod+1;
      this.desiredChunkLods.set(key,nextLod);
      this.lodFallbacks.set(key,Math.max(this.lodFallbacks.get(key)||0,nextLod));
      console.warn(`Chunk ${key}: retrying with LOD ${nextLod} after ${reason}.`);
      this._queueChunkJob({cx,cz,key,version:this.worldVersion,mapSeed:this.mapSeed,lod:nextLod,distance:this._chunkDistance(key),priority:this._chunkDistance(key)});
      if(this.workerEnabled)this._dispatchWorkerJobs();
    }else if(!existing)console.error(`Chunk ${key} could not fit the GPU geometry budget even at lowest detail.`,reason);
  }
  processUploads(maxMeshes=3,maxBytes=8*1024*1024){
    // Recompute distances every frame: worker results may have completed before
    // the player crossed a chunk boundary, so their arrival-time distance is stale.
    for(const data of this.completedUploads)data.distance=this._chunkDistance(data.key);
    for(const pending of this.uploadQueue)pending.distance=this._chunkDistance(pending.data.key);
    this.completedUploads.sort((a,b)=>a.distance-b.distance);
    this.uploadQueue.sort((a,b)=>a.distance-b.distance);
    // GPU uploads are time-sliced independently of CPU generation. Terrain+road
    // become visible first; foliage, buildings and street details stream in after,
    // reducing one-frame bufferData spikes without deleting geometry or textures.
    let committed=0,uploadedMeshes=0,uploadedBytes=0;
    const parts=['terrain','road','props','trunks','rocks','buildings','buildingDetails','structures','water'];
    while(uploadedMeshes<maxMeshes){
      let pending=this.uploadQueue[0];
      if(!pending){
        let data=this.completedUploads.shift();
        // Last-resort fallback for browsers that disallow Blob workers from file://.
        // Generate only one sector in this call; normal standalone Chromium uses
        // the embedded worker and never enters this main-thread path.
        if(!data&&this.progressive&&!this.workerEnabled&&this.pendingJobs.length){
          const job=this.pendingJobs.shift();
          try{data={...generateChunkData(job.cx,job.cz,job.mapSeed,job.lod??0),key:job.key,version:job.version,ok:true};}
          catch(error){console.error('Progressive chunk generation failed:',error);continue;}
        }
        if(!data)break;
        if(data.version!==this.worldVersion||!this.desiredChunks.has(data.key)||(Number.isInteger(this.desiredChunkLods.get(data.key))&&(data.lod??0)!==this.desiredChunkLods.get(data.key)))continue;
        pending={data,index:0,committed:false,lod:data.lod??0,distance:data.distance??this._chunkDistance(data.key),chunk:{
          collisions:data.collisions,terrainTexture:data.terrainTexture,roadTexture:'asphalt',propTexture:'foliage',
          trunkTexture:'bark',rockTexture:'rock',buildingTexture:'brick',buildingBounds:data.buildingBounds||null,_gpuBytes:0,_lod:data.lod??0
        }};
        this.uploadQueue.push(pending);
      }
      const currentTarget=this.desiredChunkLods.get(pending.data.key);
      if(pending.data.version!==this.worldVersion||!this.desiredChunks.has(pending.data.key)||(Number.isInteger(currentTarget)&&(pending.lod??pending.data.lod??0)!==currentTarget)){
        this.uploadQueue.shift();if(!pending.committed)this._deleteChunk(pending.chunk);continue;
      }
      if(pending.index>=parts.length){this.uploadQueue.shift();continue;}
      const name=parts[pending.index],meshData=pending.data[name],requiredBytes=meshDataByteLength(meshData);
      // Bound per-frame GPU transfer volume as well as buffer count. A single
      // oversized layer is allowed to progress when it is the first upload in
      // this frame, preventing starvation while limiting multi-buffer spikes.
      if(uploadedMeshes>0&&uploadedBytes+requiredBytes>Math.max(1,maxBytes))break;
      if(requiredBytes&&!this._evictStaleForBudget(requiredBytes)){
        this.uploadQueue.shift();this._retryAtLowerLod(pending,'GPU geometry memory budget');continue;
      }
      try{
        pending.chunk[name]=meshData?uploadMeshData(this.gl,meshData):null;
        pending.chunk._gpuBytes=(pending.chunk._gpuBytes||0)+requiredBytes;
        this.gpuGeometryBytes+=requiredBytes;
        pending.index++;
        if(meshData){uploadedMeshes++;uploadedBytes+=requiredBytes;}
      }catch(error){
        // A failed WebGL allocation never publishes partial geometry. Free what
        // has uploaded and regenerate a smaller, deterministic version of the sector.
        console.warn(`Chunk GPU upload failed (${pending.data.key}/${name}); sector was not published.`,error);
        this.uploadQueue.shift();this._retryAtLowerLod(pending,error);
        continue;
      }
      // Commit a sector atomically only after every render layer has reached the
      // GPU. Publishing after terrain+road caused several frames of empty foliage,
      // trunks, rocks and buildings while optional buffers were still uploading.
      if(pending.index===parts.length&&!pending.committed){
        const old=this.chunks.get(pending.data.key);if(old&&old!==pending.chunk){this._removeCollisionChunk(pending.data.key);this._deleteChunk(old);}
        pending.chunk._stale=false;pending.chunk._upgradePending=false;pending.chunk._lod=pending.lod??0;this.chunks.set(pending.data.key,pending.chunk);this._staleChunks.delete(pending.data.key);this._addCollisionChunk(pending.data.key,pending.chunk);pending.committed=true;committed++;
        // Stale-sector reclamation is time-sliced once per world update.
      }
      if(pending.index>=parts.length)this.uploadQueue.shift();
    }
    this.lastFrameUploadedBytes=uploadedBytes;
    return committed;
  }
  _deleteChunk(chunk){if(!chunk)return;const accounted=Math.max(0,chunk._gpuBytes||0);if(accounted){this.gpuGeometryBytes=Math.max(0,this.gpuGeometryBytes-accounted);chunk._gpuBytes=0;}deleteMesh(this.gl,chunk.terrain);deleteMesh(this.gl,chunk.road);deleteMesh(this.gl,chunk.props);deleteMesh(this.gl,chunk.trunks);deleteMesh(this.gl,chunk.rocks);deleteMesh(this.gl,chunk.buildings);deleteMesh(this.gl,chunk.buildingDetails);deleteMesh(this.gl,chunk.structures);deleteMesh(this.gl,chunk.water);}
  _desiredCommittedCount(){let count=0;for(const key of this.desiredChunks)if(this.chunks.has(key))count++;return count;}
  get isReady(){
    const [cx,cz]=this.center;let nearReady=0;
    for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
      const chunk=this.chunks.get(this.chunkKey(cx+dx,cz+dz));
      if(chunk&&!chunk._stale)nearReady++;
    }
    return nearReady===9||(this.desiredChunks.size<9&&this._desiredCommittedCount()>0);
   }
  get loadProgress(){return this.desiredChunks.size?Math.min(1,this._desiredCommittedCount()/this.desiredChunks.size):0;}
  update(x,z,yaw=0,speedKmh=0,renderCamera=null,renderAspect=1){
    if(renderCamera)this.setRenderView(renderCamera,renderAspect);
    const cx=Math.floor(x/CHUNK_SIZE),cz=Math.floor(z/CHUNK_SIZE);
    this.streamPosition[0]=x;this.streamPosition[1]=z;this.streamYaw=yaw;this.streamSpeedKmh=speedKmh;
    const centerChanged=cx!==this.center[0]||cz!==this.center[1];
    if(centerChanged)this.center=[cx,cz];
    const keep=new Set(),jobs=[],targetLods=new Map(),previousTargets=this.desiredChunkLods;
    // LOD is evaluated against the car's real position, not just integer chunk
    // offsets. Re-evaluating within a sector removes the large one-shot LOD pops
    // at chunk seams and spreads upgrades/downgrades across the actual distance.
    for(let dz=-this.streamRadius;dz<=this.streamRadius;dz++)for(let dx=-this.streamRadius;dx<=this.streamRadius;dx++){
      const tx=cx+dx,tz=cz+dz,key=this.chunkKey(tx,tz);keep.add(key);
      const centerX=(tx+.5)*CHUNK_SIZE,centerZ=(tz+.5)*CHUNK_SIZE;
      const distance=Math.hypot(centerX-x,centerZ-z)/CHUNK_SIZE,existing=this.chunks.get(key);
      const referenceLod=previousTargets.has(key)?previousTargets.get(key):(existing?existing._lod:null);
      let lod=chunkLodForDistance(distance,referenceLod);
      // If a GPU budget/allocation failure forced this sector to a coarser
      // representation, keep that fallback until it naturally enters the same
      // LOD band again. Without this pin, each frame immediately requested the
      // failed high-detail version and caused an endless upload/retry loop.
      const fallbackLod=this.lodFallbacks.get(key);
      if(Number.isInteger(fallbackLod)){
        const boundary=[0,1.5,2.8,3.8][fallbackLod]??3.8;
        if(distance>boundary+.16)this.lodFallbacks.delete(key);
        else lod=Math.max(lod,fallbackLod);
      }
      targetLods.set(key,lod);
      if(existing){
        existing._stale=false;this._staleChunks.delete(key);
        existing._upgradePending=(existing._lod??0)!==lod;
      }
      const activeLod=existing?._lod;
      const inFlight=this.inFlightJobs.get(key)?.job;
      const staged=this.completedUploads.some(item=>item.key===key&&item.version===this.worldVersion&&(item.lod??0)===lod)
        ||this.uploadQueue.some(item=>item.data.key===key&&item.data.version===this.worldVersion&&(item.lod??item.data.lod??0)===lod);
      const alreadyGenerating=inFlight?.version===this.worldVersion&&(inFlight.lod??0)===lod;
      if((!existing||activeLod!==lod)&&!staged&&!alreadyGenerating){
        jobs.push({cx:tx,cz:tz,key,version:this.worldVersion,mapSeed:this.mapSeed,distance,priority:distance,lod});
      }
    }
    this.desiredChunks=keep;this.desiredChunkLods=targetLods;
    for(const [key,chunk] of this.chunks)if(!keep.has(key)){chunk._stale=true;chunk._upgradePending=false;this._staleChunks.set(key,chunk);this.lodFallbacks.delete(key);}
    this.completedUploads=this.completedUploads.filter(data=>data.version===this.worldVersion&&keep.has(data.key)&&(data.lod??0)===targetLods.get(data.key));
    this.uploadQueue=this.uploadQueue.filter(pending=>{if(pending.data.version===this.worldVersion&&keep.has(pending.data.key)&&(pending.lod??pending.data.lod??0)===targetLods.get(pending.data.key)){pending.distance=this._chunkDistance(pending.data.key);return true;}if(!pending.committed)this._deleteChunk(pending.chunk);return false;});
    this.pendingJobs=jobs;this._refreshPendingJobPriorities();
    this._flushStaleChunks();
    if(this.workerEnabled)this._dispatchWorkerJobs();
    else if(!this.progressive){
      for(const job of this.pendingJobs){
        const data=generateChunkData(job.cx,job.cz,this.mapSeed,job.lod??0),chunk={collisions:data.collisions,terrainTexture:data.terrainTexture,roadTexture:'asphalt',propTexture:'foliage',trunkTexture:'bark',rockTexture:'rock',buildingTexture:'brick',buildingBounds:data.buildingBounds||null,_gpuBytes:0,_lod:data.lod??0,_stale:false};
        try{
          for(const name of ['terrain','road','props','trunks','rocks','buildings','buildingDetails','structures','water']){
            const source=data[name],bytes=meshDataByteLength(source);
            if(bytes&&!this._evictStaleForBudget(bytes))throw new Error('GPU geometry memory budget');
            chunk[name]=source?uploadMeshData(this.gl,source):null;chunk._gpuBytes+=bytes;this.gpuGeometryBytes+=bytes;
          }
          const old=this.chunks.get(job.key);if(old){this._removeCollisionChunk(job.key);this._deleteChunk(old);}
          this.chunks.set(job.key,chunk);this._staleChunks.delete(job.key);this._addCollisionChunk(job.key,chunk);
        }catch(error){this._deleteChunk(chunk);console.warn(`Synchronous chunk ${job.key} skipped:`,error);}
      }
      this.pendingJobs=[];this._flushStaleChunks();
    }
  }
  setMap(mapId) {
    const next=MAPS.find(m=>m.id===mapId)||MAPS[0]; if(next.id===this.map.id)return false;
    this.worldVersion++;this.pendingJobs=[];this.inFlightJobs.clear();this.desiredChunkLods.clear();this.completedUploads=[];this.collisionGrid.clear();this.collisionChunkKeys.clear();this.collisionChunkMaxRadius.clear();this.maxCollisionRadius=0;for(const pending of this.uploadQueue)if(!pending.committed)this._deleteChunk(pending.chunk);this.uploadQueue=[];this.desiredChunks.clear();
    for(const chunk of this.chunks.values())this._deleteChunk(chunk);
    this.chunks.clear();this._staleChunks.clear();this.inFlightJobs.clear();this.desiredChunkLods.clear();this.map=next;this.mapSeed=next.seed;this._terrainContactHeightCache.clear();this.center=[999999,999999];return true;
  }
  setWeather(weatherId){this.weather=WEATHER_TYPES.some(w=>w.id===weatherId)?weatherId:'clear';this.weatherTimer=0;}
  biomeAt(x, z) { return biomeAt(x, z, this.mapSeed); }
  heightAt(x, z) { return terrainHeight(x, z, this.mapSeed); }
  _terrainGridVertexHeight(x,z){
    const gx=Math.round(x/TERRAIN_GRID_STEP),gz=Math.round(z/TERRAIN_GRID_STEP),key=`${gx},${gz}`;
    const cached=this._terrainContactHeightCache.get(key);
    if(cached!==undefined)return cached;
    if(this._terrainContactHeightCache.size>=4096)this._terrainContactHeightCache.clear();
    const height=this.heightAt(gx*TERRAIN_GRID_STEP,gz*TERRAIN_GRID_STEP);
    this._terrainContactHeightCache.set(key,height);
    return height;
  }
  _terrainMeshHeightAt(x,z){
    return terrainMeshHeightAt(x,z,(sx,sz)=>this._terrainGridVertexHeight(sx,sz));
  }
  roadDistance(x, z) { return distanceToRoad(x, z, this.mapSeed); }
  roadSpacing(){return roadGridSpacing(this.mapSeed);}
  mapRoadFeatures(centerX,centerZ,range=760){
    // Exact deterministic centerlines from the same functions used by road meshes
    // and tire contact queries. No synthetic grid is drawn on the minimap.
    const seed=this.mapSeed,kind=mapKind(seed),spacing=roadGridSpacing(seed),minX=centerX-range,maxX=centerX+range,minZ=centerZ-range,maxZ=centerZ+range,roads=[];
    const addLine=(points,type='secondary')=>{
      if(points.length<2)return;let visible=false;
      const left=minX-20,right=maxX+20,top=minZ-20,bottom=maxZ+20;
      for(let i=1;i<points.length;i++)if(segmentIntersectsAabb(points[i-1],points[i],left,top,right,bottom)){visible=true;break;}
      if(visible)roads.push({points,type});
    };
    const step=Math.max(12,Math.min(22,range/35)),margin=kind==='city'?36:190;
    const row0=Math.floor((minZ-spacing*.5-margin)/spacing),row1=Math.ceil((maxZ-spacing*.5+margin)/spacing);
    for(let row=row0;row<=row1;row++)if(roadLaneEnabled(row,seed,'horizontal')){
      const points=[];for(let x=minX-20;x<=maxX+20;x+=step)points.push([x,roadCenterZ(x,row,seed)]);addLine(points,row===0?'primary':'secondary');
    }
    const col0=Math.floor((minX-spacing*.5-margin)/spacing),col1=Math.ceil((maxX-spacing*.5+margin)/spacing);
    for(let col=col0;col<=col1;col++)if(roadLaneEnabled(col,seed,'vertical')){
      const points=[];for(let z=minZ-20;z<=maxZ+20;z+=step)points.push([roadCenterX(z,col,seed),z]);addLine(points,col===0?'primary':'secondary');
    }
    if(kind!=='city'){
      const diagSpacing=diagonalRoadSpacing(seed),slope=diagonalRoadSlope(seed),projectionMin=minZ-slope*maxX-margin,projectionMax=maxZ-slope*minX+margin;
      const lo=Math.floor(projectionMin/diagSpacing)-1,hi=Math.ceil(projectionMax/diagSpacing)+1;
      for(let lane=lo;lane<=hi;lane++)if(roadLaneEnabled(lane,seed,'diagonal')){
        const points=[];for(let x=minX-20;x<=maxX+20;x+=step)points.push([x,diagonalRoadCenterZ(x,lane,seed)]);addLine(points,'diagonal');
      }
      const ix0=Math.floor(minX/LOOP_SPACING)-1,ix1=Math.floor(maxX/LOOP_SPACING)+1,iz0=Math.floor(minZ/LOOP_SPACING)-1,iz1=Math.floor(maxZ/LOOP_SPACING)+1;
      for(let iz=iz0;iz<=iz1;iz++)for(let ix=ix0;ix<=ix1;ix++){
        const params=loopRoadParams(ix,iz,seed),points=[];
        for(let k=0;k<=LOOP_SEGMENTS;k++)points.push(loopRoadPoint(k/LOOP_SEGMENTS*Math.PI*2,params));
        addLine(points,'loop');
      }
    }
    if(isHighwayMap(seed)){
      const points=[];for(let x=minX-24;x<=maxX+24;x+=step)points.push([x,highwayCenterZ(x,seed)]);
      addLine(points,'highway');
    }
    if(isMountainMap(seed)){
      const points=[];for(let distance=0;distance<=MOUNTAIN_TOTAL;distance+=Math.max(4,step*.45)){const p=mountainRoutePoint(distance,seed);points.push([p.x,p.z]);}
      addLine(points,'mountain');
    }
    if(isCoastalMap(seed)){
      const points=[];for(let x=minX-24;x<=maxX+24;x+=step)points.push([x,coastalRoadCenterZ(x,seed)]);
      addLine(points,'coastal');
    }
    return roads;
  }
  roadInfoAt(x,z,yaw=null){return roadInfoAtSeed(x,z,this.mapSeed,yaw);}
  surfaceAt(x,z,yaw=null){
    const road=this.roadInfoAt(x,z,yaw);
    if(road.distance<=road.asphaltHalfWidth)return 'asphalt';
    if(road.distance<=road.halfWidth)return 'shoulder';
    const biome=this.biomeAt(x,z);
    return biome==='desert'||biome==='coast'?'sand':biome==='alpine'||biome==='canyon'?'gravel':biome==='forest'?'forest':'grass';
  }
  surfaceInfoAt(x,z,yaw=null){
    const type=this.surfaceAt(x,z,yaw),profiles={asphalt:{grip:1.04,rolling:.018,speed:1},shoulder:{grip:.92,rolling:.055,speed:.94},grass:{grip:.74,rolling:.11,speed:.84},forest:{grip:.70,rolling:.13,speed:.80},sand:{grip:.56,rolling:.20,speed:.68},gravel:{grip:.68,rolling:.14,speed:.76}};
    return {type,...(profiles[type]||profiles.grass)};
  }
  roadHeightAt(x,z,roadInfo=null){
    const info=roadInfo||this.roadInfoAt(x,z);
    if(!info||info.distance>info.halfWidth)return this._terrainMeshHeightAt(x,z);
    const surface=info.distance<=info.asphaltHalfWidth?'asphalt':'shoulder';
    // The road mesh is terrain-conforming across its complete width; collision,
    // suspension and spawn heights therefore use the terrain sample at this point.
    return this._terrainMeshHeightAt(x,z)+ROAD_LIFT+(info.heightOffset||0)+(surface==='shoulder' ? info.shoulderOffset : info.roadOffset);
  }
  surfaceHeightAt(x,z,yaw=null){
    const info=this.roadInfoAt(x,z,yaw);
    if(info.distance<=info.halfWidth)return this.roadHeightAt(x,z,info);
    // Off-road contact follows the same globally aligned triangles as addTerrain.
    // This prevents tyre physics from sampling a smoothed analytic height that
    // differs from the actual rendered terrain mesh.
    return this._terrainMeshHeightAt(x,z);
  }
  resolveVehicleCollision(x, z, vx, vz, carRadius = 2.15) {
    let px = x, pz = z, outVx = vx, outVz = vz, hit = false, impact = 0, hitType = '';
    // A world-space 24m spatial hash replaces scanning every collider in nine
    // full sectors. The query radius includes the largest known obstacle, so
    // collision coverage is unchanged while each physical substep touches only
    // the nearby buckets (typically fewer than a dozen objects).
    const reach=Math.max(1,Math.ceil((carRadius+this.maxCollisionRadius)/COLLISION_CELL_SIZE));
    for (let pass = 0; pass < 2; pass++) {
      const cellX=Math.floor(px/COLLISION_CELL_SIZE),cellZ=Math.floor(pz/COLLISION_CELL_SIZE);
      for(let dz=-reach;dz<=reach;dz++)for(let dx=-reach;dx<=reach;dx++){
        const bucket=this.collisionGrid.get(`${cellX+dx},${cellZ+dz}`);if(!bucket)continue;
        for(const record of bucket){
          const obstacle=record.obstacle,ox=px-obstacle.x,oz=pz-obstacle.z;
          let nx,nz,penetration;
          if(Number.isFinite(obstacle.halfWidth)&&Number.isFinite(obstacle.halfDepth)){
            // Buildings carry their exact rectangular footprint as well as a
            // broadphase radius. Resolve the vehicle circle against that actual
            // footprint; the old circumscribed-circle test created large
            // invisible collision zones around corners and across road edges.
            const yaw=Number.isFinite(obstacle.yaw)?obstacle.yaw:0,cos=Math.cos(yaw),sin=Math.sin(yaw);
            const localX=cos*ox+sin*oz,localZ=-sin*ox+cos*oz;
            const halfWidth=Math.max(0,obstacle.halfWidth),halfDepth=Math.max(0,obstacle.halfDepth);
            const closestX=clamp(localX,-halfWidth,halfWidth),closestZ=clamp(localZ,-halfDepth,halfDepth);
            const offsetX=localX-closestX,offsetZ=localZ-closestZ,distance=Math.hypot(offsetX,offsetZ);
            let localNx,localNz;
            if(distance>1e-8){
              if(distance>=carRadius)continue;
              localNx=offsetX/distance;localNz=offsetZ/distance;penetration=carRadius-distance;
            }else{
              // The car centre is inside the rectangle. Move it out through
              // the nearest face, including its own radius in the correction.
              const gapX=halfWidth-Math.abs(localX),gapZ=halfDepth-Math.abs(localZ);
              if(gapX<=gapZ){localNx=localX>=0?1:-1;localNz=0;penetration=carRadius+gapX;}
              else{localNx=0;localNz=localZ>=0?1:-1;penetration=carRadius+gapZ;}
            }
            nx=cos*localNx-sin*localNz;nz=sin*localNx+cos*localNz;
          }else{
            // Trees, rocks and other round props retain their circular shape.
            const minDistance=carRadius+(obstacle.radius||0),distance=Math.hypot(ox,oz);
            if(distance>=minDistance)continue;
            const inv=1/(distance||.0001);
            nx=distance<.0001?1:ox*inv;nz=distance<.0001?0:oz*inv;
            penetration=minDistance-distance;
          }
          px+=nx*(penetration+.025);pz+=nz*(penetration+.025);
          const velocityInto=outVx*nx+outVz*nz;if(velocityInto<0){
            impact=Math.max(impact,-velocityInto);
            const normalImpulse=-(1+STATIC_COLLISION_RESTITUTION)*velocityInto;
            outVx+=nx*normalImpulse;outVz+=nz*normalImpulse;
            const tx=-nz,tz=nx,tangentSpeed=outVx*tx+outVz*tz;
            const tangentialDamping=clamp(.18+(-velocityInto)*.12,.18,.62);
            const frictionDelta=Math.min(Math.abs(tangentSpeed),
              Math.max(normalImpulse*STATIC_COLLISION_FRICTION,Math.abs(tangentSpeed)*tangentialDamping));
            const tangentImpulse=Math.sign(tangentSpeed)*frictionDelta;
            outVx-=tx*tangentImpulse;outVz-=tz*tangentImpulse;
          }
          hit=true;hitType=obstacle.type;
        }
      }
    }
    return { x: px, z: pz, vx: outVx, vz: outVz, hit, impact, type: hitType };
  }
  updateEnvironment(dt) { this._terrainContactHeightCache.clear();this.timeOfDay=(this.timeOfDay+dt*.0007)%1;this.weatherTimer+=dt; }
  environment() {
    const result=this.environmentResult,sky=result.sky,horizon=sky.horizon,zenith=sky.zenith,lightDirection=result.lightDirection,sunDirection=sky.sunDirection;
    const sunAngle=this.timeOfDay*Math.PI*2-Math.PI*.5,sunY=Math.sin(sunAngle),sunX=Math.cos(sunAngle)*.6;
    const day=clamp((sunY+.12)/.72,0,1),night=1-day,weather=this.weather;
    lightDirection[0]=sunX;lightDirection[1]=-Math.max(.14,sunY);lightDirection[2]=.28;
    horizon[0]=lerp(.045,.72,day);horizon[1]=lerp(.075,.55,day);horizon[2]=lerp(.13,.42,day);
    zenith[0]=lerp(.015,.13,day);zenith[1]=lerp(.035,.38,day);zenith[2]=lerp(.08,.68,day);
    if(CLOUDY_WEATHER.has(weather)){mixColorInto(horizon,horizon,SKY_PALETTE.cloudHorizon,weather==='fog'?.72:.42);mixColorInto(zenith,zenith,SKY_PALETTE.cloudZenith,.52);}
    if(weather==='goldenhour'){mixColorInto(horizon,horizon,SKY_PALETTE.goldHorizon,.48);mixColorInto(zenith,zenith,SKY_PALETTE.goldZenith,.28);}
    if(weather==='night'){mixColorInto(horizon,horizon,SKY_PALETTE.nightHorizon,.75);mixColorInto(zenith,zenith,SKY_PALETTE.nightZenith,.9);}
    if(weather==='storm'||weather==='blizzard'){mixColorInto(horizon,horizon,SKY_PALETTE.stormHorizon,.28);mixColorInto(zenith,zenith,SKY_PALETTE.stormZenith,.36);}
    if(weather==='fog'){result.fog[0]=.62;result.fog[1]=.68;result.fog[2]=.70;}
    else if(weather==='dust'){result.fog[0]=.62;result.fog[1]=.46;result.fog[2]=.31;}
    else if(weather==='snow'||weather==='blizzard'){result.fog[0]=.67;result.fog[1]=.73;result.fog[2]=.77;}
    else if(weather==='storm'){result.fog[0]=.23;result.fog[1]=.29;result.fog[2]=.35;}
    else if(weather==='night'){result.fog[0]=.035;result.fog[1]=.06;result.fog[2]=.10;}
    else{result.fog[0]=horizon[0];result.fog[1]=horizon[1];result.fog[2]=horizon[2];}
    result.wetness=WEATHER_WETNESS[weather]??0;
    sky.cloudCover=WEATHER_CLOUD_COVER[weather]??.30;result.cloudShadow=WEATHER_CLOUD_SHADOW[weather]??.18;result.grip=WEATHER_GRIP[weather]??1;
    result.precipitation=RAIN_WEATHER.has(weather)?'rain':SNOW_WEATHER.has(weather)?'snow':weather==='dust'?'dust':'none';
    result.wind=weather==='storm'?1.8:weather==='blizzard'?1.5:weather==='dust'?1.25:.35;
    const lightning=weather==='storm'?Math.pow(Math.max(0,Math.sin(this.weatherTimer*1.37)),72)*.95:0,sunPower=Math.min(1.45,Math.max(.16,day)*(weather==='storm'?.42:RAIN_OR_BLIZZARD_WEATHER.has(weather)?.58:weather==='overcast'?.72:weather==='fog'?.62:weather==='dust'?.68:weather==='night'?.18:1)+lightning);
    if(lightning>.18){mixColorInto(horizon,horizon,SKY_PALETTE.flashHorizon,lightning*.48);mixColorInto(zenith,zenith,SKY_PALETTE.flashZenith,lightning*.55);}
    const sunLength=Math.hypot(sunX,sunY,.28)||1;
    sunDirection[0]=-sunX/sunLength;sunDirection[1]=sunY/sunLength;sunDirection[2]=-.28/sunLength;
    result.sunPower=sunPower;result.lightning=lightning;result.headlightPower=weather==='night'?1.35:weather==='fog'?.52:weather==='storm'?.34:weather==='rain'?.18:0;
    result.fogNear=weather==='fog'?28:weather==='dust'?55:weather==='storm'?75:weather==='rain'?95:150;
    result.fogFar=weather==='fog'?250:weather==='dust'?320:weather==='storm'?440:weather==='rain'?540:1000;
    sky.lightning=lightning;sky.storm=weather==='storm'?1:weather==='overcast'||weather==='blizzard'?.35:weather==='rain'?.22:0;
    return result;
  }
  dispose() {
    for (const chunk of this.chunks.values()) {
      this._deleteChunk(chunk);
    }
    this.chunks.clear();this._staleChunks.clear();this.inFlightJobs.clear();this.desiredChunkLods.clear();this.collisionGrid.clear();this.collisionChunkKeys.clear();this.collisionChunkMaxRadius.clear();this.maxCollisionRadius=0;this.pendingJobs=[];this.completedUploads=[];this.lodFallbacks.clear();for(const pending of this.uploadQueue)if(!pending.committed)this._deleteChunk(pending.chunk);this.uploadQueue=[];this.desiredChunks.clear();
    for(const slot of this.workerPool){slot.worker.terminate();if(slot.blobUrl)URL.revokeObjectURL(slot.blobUrl);}this.workerPool=[];
  }
}

function buildTerrainMesh(gl,cx,cz,mapSeed=0,heightAt=terrainHeight){const builder=new MeshBuilder();addTerrain(builder,cx,cz,mapSeed,heightAt);return builder.toMesh(gl);}

function terrainTextureFor(biome){return ({forest:'forest',desert:'sand',alpine:'rock',coast:'coast',canyon:'rock',plains:'grass'})[biome]||'grass';}

export function generateChunkCollisionData(cx,cz,mapSeed=0){
  // Full collision manifest from the exact chunk prop/landmark placement path.
  const heightAt=createHeightSampler(mapSeed);
  return buildProps(null,cx,cz,mapSeed,heightAt,false).collisions;
}
export function generateChunkBuildingCollisionData(cx,cz,mapSeed=0){
  // Run the same building + landmark placement path but skip foliage/roadside
  // scatter and vertex emission, making a 1,000-sector safety audit practical.
  const heightAt=createHeightSampler(mapSeed);
  return buildProps(null,cx,cz,mapSeed,heightAt,false,true,0).collisions;
}
export function generateChunkData(cx,cz,mapSeed=0,detailLevel=0){
  detailLevel=Math.max(0,Math.min(3,detailLevel|0));
  const centerBiome=biomeAt(cx*CHUNK_SIZE+CHUNK_SIZE*.5,cz*CHUNK_SIZE+CHUNK_SIZE*.5,mapSeed);
  const heightAt=createHeightSampler(mapSeed),props=buildProps(null,cx,cz,mapSeed,heightAt,true,false,detailLevel);
  const road=buildRoads(null,cx,cz,mapSeed,heightAt,detailLevel),buildingBounds=mergeBuildingCollisionBounds(meshGroupBounds(props.buildings,props.buildingDetails),props.collisions,heightAt);return {key:`${cx},${cz}`,terrain:buildTerrainMesh(null,cx,cz,mapSeed,heightAt),road,bridgeCount:road?.bridgeCount||0,props:props.mesh,trunks:props.trunks,rocks:props.rocks,buildings:props.buildings,buildingDetails:props.buildingDetails,buildingBounds,structures:props.structures,collisions:props.collisions,water:buildWater(null,cx,cz,mapSeed,heightAt),terrainTexture:terrainTextureFor(centerBiome),lod:detailLevel};
}
