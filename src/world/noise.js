import { fract, smoothstep, lerp, hash2, clamp } from '../core/math.js';


// Stable map profiles are keyed by seed so workers and the main thread generate identical terrain.
export function mapKind(seed=0){
  if(Math.abs(seed-211)<.001)return 'city';
  if(Math.abs(seed-223)<.001)return 'village';
  if(Math.abs(seed-239)<.001)return 'all-biomes';
  return 'open-world';
}

function valueNoise(x,z,seed=0){
  const ix=Math.floor(x),iz=Math.floor(z),fx=x-ix,fz=z-iz;
  const u=fx*fx*(3-2*fx),v=fz*fz*(3-2*fz);
  const a=hash2(ix,iz,seed)*2-1,b=hash2(ix+1,iz,seed)*2-1,c=hash2(ix,iz+1,seed)*2-1,d=hash2(ix+1,iz+1,seed)*2-1;
  return lerp(lerp(a,b,u),lerp(c,d,u),v);
}
export function fbm(x,z,seed=0){
  let value=0,amp=.56,norm=0,frequency=1;
  for(let i=0;i<5;i++){value+=valueNoise(x*frequency,z*frequency,seed+i*17.3)*amp;norm+=amp;amp*=.49;frequency*=2.03;}
  return value/norm;
}
export function ridgeNoise(x,z,seed=0){const n=fbm(x,z,seed);return 1-Math.abs(n);}
// Keep hot procedural samples across map traversals. Clearing an entire cache at
// its high-water mark causes a burst of cold recomputation in the next sectors.
function cacheSetBounded(cache,key,value,limit){
  cache.set(key,value);
  if(cache.size>limit){
    const removeCount=Math.max(1,Math.ceil(limit*.125)),keys=cache.keys();
    for(let i=0;i<removeCount;i++){const next=keys.next();if(next.done)break;cache.delete(next.value);}
  }
  return value;
}
function seedCacheFor(root,seed){let cache=root.get(seed);if(!cache){cache=new Map();root.set(seed,cache);}return cache;}
function packedCoordinateKey(qx,qz){
  // Quantized coordinate pairs use an injective numeric key inside the supported
  // packed range; retain a string fallback for longer expeditions.
  if(Math.abs(qx)<=1_000_000&&Math.abs(qz)<=1_000_000)return qx*2_000_001+qz;
  return `${qx}:${qz}`;
}
// Terrain base shaping and biome classification use the same three broad climate
// fields at every sample. Cache that shared sample so the first query computes it
// once and the second consumes the exact same deterministic values.
const terrainClimateCache=new Map();
function terrainClimateAtWorld(x,z,seed){
  const key=`${seed}:${x}:${z}`,cached=terrainClimateCache.get(key);
  if(cached)return cached;
  const sample={
    t:fbm(x*.00105,z*.00105,31),
    m:fbm((x+510)*.0011,(z-680)*.0011,53),
    r:ridgeNoise(x*.0014,z*.0014,77)
  };
  return cacheSetBounded(terrainClimateCache,key,sample,131072);
}
function coastalOceanShoreZ(localX,seed=63){return 70+seed*83.91+220*Math.sin(localX*.00043+seed*.13)+74*Math.sin(localX*.00103-seed*.21)+22*Math.sin(localX*.0021+seed*.31);}
// Broad, deterministic graded landforms create a handful of drivable scenic climbs.
// Each profile is aligned with an actual generated road tangent in its map preset.
const STEEP_ROAD_PROFILES={
  17:[800,830.2045,.8617669,.5073045],
  79:[-405.3680,411.3938,.9046278,.4262025],
  63:[200,-567.9874,.9979444,-.0640859],
  223:[300,304.0347,.9761571,.2170650],
  239:[267.4829,500,.0666160,.9977787]
};
function roadGradeRamp(x,z,seed){
  const p=STEEP_ROAD_PROFILES[seed];if(!p)return 0;
  const dx=x-p[0],dz=z-p[1],along=dx*p[2]+dz*p[3],across=-dx*p[3]+dz*p[2];
  if(Math.abs(along)>900||Math.abs(across)>720)return 0;
  const alongFade=1-smoothstep(360,900,Math.abs(along)),acrossFade=1-smoothstep(300,720,Math.abs(across));
  return .035*along*alongFade*acrossFade;
}
function terrainBaseHeight(x,z,worldSeed=0,roadSmooth=false){
  const kind=mapKind(worldSeed);
  // Purpose-built city topography: mostly buildable land with subtle parks, drainage and gentle elevation.
  if(kind==='city'){
    const broad=fbm(x*.0015,z*.0015,221)*1.45;
    const blocks=fbm(x*.009,z*.009,223)*.42;
    const parks=fbm((x+240)*.003,(z-170)*.003,227)*.22;
    const micro=fbm(x*.052,z*.052,229)*.075;
    return -.42+broad+blocks+parks+micro;
  }
  // Rural map: rolling hills, shallow valleys and occasional rocky rises.
  if(kind==='village'){
    const hills=fbm(x*.00115,z*.00115,231)*(roadSmooth?4.8:6.8);
    const folds=fbm(x*(roadSmooth?.0022:.0038),z*(roadSmooth?.0022:.0038),233)*(roadSmooth?1.0:2.0);
    const fields=roadSmooth?0:fbm(x*.012,z*.012,235)*.72;
    const ridge=Math.pow(ridgeNoise(x*(roadSmooth?.00095:.00145),z*(roadSmooth?.00095:.00145),237),2)*(roadSmooth?.55:1.1);
    const stream=-Math.max(0,fbm((x-320)*.0017,(z+190)*.0017,239)-.26)*2.0;
    return 1.1+hills+folds+fields+ridge+stream;
  }
  const offsetX=worldSeed*137.17,offsetZ=worldSeed*83.91; x+=offsetX; z+=offsetZ;
  const broad=fbm(x*.0018,z*.0018,2)*(roadSmooth?5.4:7.2);
  const mid=fbm(x*.0065,z*.0065,7)*(roadSmooth?.42:2.45);
  const fine=roadSmooth?0:fbm(x*.027,z*.027,13)*.52;
  const micro=roadSmooth?0:fbm(x*.092,z*.092,91)*.12;
  const ridge=ridgeNoise(x*.0015,z*.0015,25),climate=terrainClimateAtWorld(x,z,worldSeed);
  const {t,m,r:regionRidge}=climate;
  const desertWeight=smoothstep(.20,.33,t);
  const alpineWeight=1-smoothstep(-.34,-.20,t);
  const neutral=(1-desertWeight)*(1-alpineWeight);
  const canyonShape=smoothstep(.64,.75,regionRidge)*(1-smoothstep(.02,.17,m));
  const forestShape=smoothstep(.12,.24,m);
  const coastShape=1-smoothstep(-.42,-.29,m);
  const canyonWeight=neutral*canyonShape;
  const forestWeight=neutral*(1-canyonShape)*forestShape;
  const coastWeight=neutral*(1-canyonShape)*(1-forestShape)*coastShape;
  const canyonCut=Math.max(0,fbm((x-300)*(roadSmooth?.0007:.0012),(z+400)*(roadSmooth?.0007:.0012),48)-.18)*(roadSmooth?6.0:9.5);
  const alpineRelief=Math.pow(ridgeNoise(x*(roadSmooth?.0011:.0022),z*(roadSmooth?.0011:.0022),101),2.2)*(roadSmooth?3.6:6.6)+(roadSmooth?0:fbm(x*.009,z*.009,109)*1.4);
  const desertRelief=Math.sin(x*.012+fbm(x*.004,z*.004,117)*3.2)*Math.sin(z*.007)*.58+fbm(x*.003,z*.003,119)*1.4;
  const canyonRelief=canyonCut+ridgeNoise(x*.003,z*.003,123)*1.5;
  const forestRelief=fbm(x*.012,z*.012,137)*.48;
  const coastRelief=-Math.max(0,fbm(x*.0015,z*.0015,131)-.02)*1.8;
  const detailRidges=roadSmooth?0:Math.pow(ridgeNoise(x*.0045,z*.0045,143),3)*.75;
  const gullies=roadSmooth?0:Math.max(0,Math.abs(fbm(x*.0028,z*.0028,149))-.42)*-1.5;
  const relief=alpineWeight*alpineRelief+desertWeight*desertRelief+canyonWeight*canyonRelief+forestWeight*forestRelief+coastWeight*coastRelief;
  const coastSeaDepth=Math.abs(worldSeed-63)<.001?52*smoothstep(20,110,coastalOceanShoreZ(x,worldSeed)-z):0;
  return -1.3+broad+mid+fine+micro-ridge*1.65+relief+detailRidges+gullies-coastSeaDepth;
}

const SEA_PLANE=-4.9;
const riverCenterCache=new Map();
function riverCenterZAtGrid(gridX,seed){
  const key=`${seed}:${gridX}`,cached=riverCenterCache.get(key);if(cached!==undefined)return cached;
  const worldX=gridX*60,localX=worldX+seed*137.17,base=150*Math.sin(localX*.00043+seed*.13)+74*Math.sin(localX*.00103-seed*.21)+22*Math.sin(localX*.0021+seed*.31);
  let bestZ=base,bestValue=Infinity;
  // The channel follows the local cross-section minimum of the same low-frequency
  // m field used by the open-world biome profile, rather than a decorative curve.
  for(let delta=-96;delta<=96;delta+=6){const localZ=base+delta,value=fbm((localX+510)*.0011,(localZ-680)*.0011,53);if(value<bestValue){bestValue=value;bestZ=localZ;}}
  const result=bestZ-seed*83.91;return cacheSetBounded(riverCenterCache,key,result,8192);
}
function riverCenterZ(x,seed){const q=x/60,i=Math.floor(q),t=q-i;return lerp(riverCenterZAtGrid(i,seed),riverCenterZAtGrid(i+1,seed),t);}
export function riverInfoAt(x,z,seed=0){
  const e=12,center=riverCenterZ(x,seed),slope=(riverCenterZ(x+e,seed)-riverCenterZ(x-e,seed))/(2*e),inv=1/Math.hypot(1,slope),distance=Math.abs(z-center)*inv,halfWidth=3.4+hash2(seed+17,seed*.13,701)*2.4;
  return {distance,centerX:x,centerZ:center,tangent:[inv,slope*inv],halfWidth,carve:1.5*(1-smoothstep(halfWidth,halfWidth+8,distance))};
}
function mapRoadStyle(seed){if(mapKind(seed)==='village')return 4;if(mapKind(seed)==='all-biomes')return 2;return Math.abs(Math.floor(seed*.173+2))%5;}
function terrainLaneEnabled(index,seed,axis){const style=mapRoadStyle(seed),kind=mapKind(seed),modulo=(a,b)=>((a%b)+b)%b;if(index===0)return true;if(kind==='village'||style===4)return axis==='vertical'?modulo(index,5)===1:modulo(index,7)===0||modulo(index,7)===2;if(style===3)return axis==='vertical'?modulo(index,6)===0:modulo(index,5)===0;if(style===2)return axis==='vertical'?modulo(index,4)===0:[0,1,3].includes(modulo(index,5));if(style===1)return axis==='vertical'?modulo(index,4)===1:modulo(index,3)===0;return axis==='vertical'?modulo(index,5)===0:modulo(index,4)!==2;}
function terrainRoadWave(value,lane,seed,axis){const style=mapRoadStyle(seed),phase=seed*.37+lane*.71+(axis==='vertical'?2.13:0),sign=axis==='vertical'?-1:1;if(style===0)return 72*Math.sin(value*.00115+phase)+34*Math.sin(value*.00335-lane*.39+phase*.7)+13*Math.sin(value*.0077+lane);if(style===1)return 102*Math.sin(value*.00082+phase)+31*Math.sin(value*.0037+lane*.52-phase*.4)+12*Math.sin(value*.0091)+sign*value*.018;if(style===2)return 58*Math.sin(value*.00175+phase)+42*Math.sin(value*.00285-lane*.31)+17*Math.sin(value*.0081+phase)+22*Math.sin(value*.00043+lane);if(style===3)return 92*Math.sin(value*.00093+phase)+28*Math.sin(value*.00415+lane*.42)+15*Math.sin(value*.0082-phase)+sign*18*Math.sin(value*.00031+phase);return 54*Math.sin(value*.00205+phase)+45*Math.sin(value*.00495-lane*.28)+18*Math.sin(value*.0102+phase*.5)+24*Math.sin(value*.00047-lane);}
const roadProximityCache=new Map();
const roadMaskCache=new Map();
const coastRoadMaskCache=new Map();
function coastRoadMaskZAtGrid(gridX,seed){
  const key=`${seed}:${gridX}`,cached=coastRoadMaskCache.get(key);if(cached!==undefined)return cached;
  const x=gridX*60,target=70,min=target-480,max=target+480,step=12;let previousZ=min,previous=terrainHeightInternal(x,min,seed,true,true)-SEA_PLANE,best=null,bestScore=Infinity;
  for(let z=min+step;z<=max;z+=step){const current=terrainHeightInternal(x,z,seed,true,true)-SEA_PLANE;if((previous>0)!==(current>0)){let lo=previousZ,hi=z,loLand=previous>0;for(let i=0;i<8;i++){const mid=(lo+hi)*.5,isLand=terrainHeightInternal(x,mid,seed,true,true)>SEA_PLANE;if(isLand===loLand)lo=mid;else hi=mid;}const shore=(lo+hi)*.5,landSign=loLand?-1:1;let roadZ=shore+landSign*25;while(terrainHeightInternal(x,roadZ,seed,true,true)<=SEA_PLANE+1.15&&Math.abs(roadZ-shore)<100)roadZ+=landSign*5;if(terrainHeightInternal(x,roadZ,seed,true,true)<=SEA_PLANE+1.15)continue;const score=Math.abs(shore-target)+Math.abs(roadZ-shore-landSign*25)*2;if(score<bestScore){bestScore=score;best=roadZ;}}previousZ=z;previous=current;}
  if(best===null){for(let dz=-480;dz<=480;dz+=6){const z=target+dz;if(terrainHeightInternal(x,z,seed,true,true)>SEA_PLANE+1.15&&(best===null||Math.abs(z-target)<Math.abs(best-target)))best=z;}}
  best??=target+60;return cacheSetBounded(coastRoadMaskCache,key,best,4096);
}
export function coastalRoadCenterZ(x,seed=63){const q=x/60,i=Math.floor(q),t=q-i;return lerp(coastRoadMaskZAtGrid(i,seed),coastRoadMaskZAtGrid(i+1,seed),t);}
function terrainRoadWaveMask(value,lane,seed,axis){
  const style=mapRoadStyle(seed),phase=seed*.37+lane*.71+(axis==='vertical'?2.13:0);
  const sign=axis==='vertical'?-1:1;
  if(style===0)return 72*Math.sin(value*.00115+phase)+34*Math.sin(value*.00335-lane*.39+phase*.7)+13*Math.sin(value*.0077+lane);
  if(style===1)return 102*Math.sin(value*.00082+phase)+31*Math.sin(value*.0037+lane*.52-phase*.4)+12*Math.sin(value*.0091)+sign*value*.018;
  if(style===2)return 58*Math.sin(value*.00175+phase)+42*Math.sin(value*.00285-lane*.31)+17*Math.sin(value*.0081+phase)+22*Math.sin(value*.00043+lane);
  if(style===3)return 92*Math.sin(value*.00093+phase)+28*Math.sin(value*.00415+lane*.42)+15*Math.sin(value*.0082-phase)+sign*18*Math.sin(value*.00031+phase);
  return 54*Math.sin(value*.00205+phase)+45*Math.sin(value*.00495-lane*.28)+18*Math.sin(value*.0102+phase*.5)+24*Math.sin(value*.00047-lane);
}
function roughRoadMaskDistance(x,z,seed){
  const qx=Math.round(x/16),qz=Math.round(z/16),key=`${seed}:${qx}:${qz}`,cached=roadMaskCache.get(key);if(cached!==undefined)return cached;x=qx*16;z=qz*16;
  const kind=mapKind(seed);if(kind==='city'){const d=Math.min(Math.abs(z-30),Math.abs(x-30));return cacheSetBounded(roadMaskCache,key,d,131072);}
  const style=mapRoadStyle(seed),spacing=kind==='village'?390:kind==='all-biomes'?460:[420,500,370,470,400][style];let best=Infinity;
  const row0=Math.round((z-spacing*.5)/spacing),col0=Math.round((x-spacing*.5)/spacing);
  for(let i=-2;i<=2;i++){const row=row0+i,col=col0+i;if(terrainLaneEnabled(row,seed,'horizontal'))best=Math.min(best,Math.abs(z-(row*spacing+spacing*.5+terrainRoadWaveMask(x,row,seed,'horizontal'))));if(terrainLaneEnabled(col,seed,'vertical'))best=Math.min(best,Math.abs(x-(col*spacing+spacing*.5+terrainRoadWaveMask(z,col,seed,'vertical'))));}
  const slope=[-.46,.72,-.31,.61,.44][style],diagSpacing=spacing*1.18,base=Math.round((z-slope*x)/diagSpacing),mod=[4,5,4,6,4][style],target=[1,2,0,3,1][style];
  for(let i=-1;i<=1;i++){const lane=base+i;if(((lane%mod)+mod)%mod!==target)continue;const phase=seed*.29+lane*.63,center=lane*diagSpacing+slope*x+54*Math.sin(x*.00112+phase)+21*Math.sin(x*.00355-lane*.47+phase*.6);best=Math.min(best,Math.abs(z-center));}
  // The two-harmonic approximation and 16m raster can err by several metres;
  // callers use conservative clearances larger than that uncertainty.
  if(seed===0||seed===149){const phase=seed*.021,center=spacing*1.5+40*Math.sin(x*.00062+phase)+12*Math.sin(x*.0014-phase*.4),slope=(40*.00062*Math.cos(x*.00062+phase)+12*.0014*Math.cos(x*.0014-phase*.4));best=Math.min(best,Math.abs(z-center)/Math.hypot(1,slope));}
  if(seed===17||seed===113||seed===79){const baseX=120+(seed%5)*9,baseZ=-70+(seed%3)*16,leg=82.63,radius=18,cycle=leg+Math.PI*radius;for(let k=0;k<4;k++){const dir=k%2===0?1:-1,startX=baseX-dir*leg*.5,endX=baseX+dir*leg*.5,lineZ=baseZ+k*radius*2,along=clamp((x-startX)*dir,0,leg),cx=startX+dir*along,cz=lineZ;best=Math.min(best,Math.hypot(x-cx,z-cz));if(k<3){const phi=clamp(Math.atan2(dir*(x-endX)/radius,(lineZ+radius-z)/radius),0,Math.PI),arcX=endX+dir*radius*Math.sin(phi),arcZ=lineZ+radius-radius*Math.cos(phi);best=Math.min(best,Math.hypot(x-arcX,z-arcZ));}}}
  if(seed===63){const center=coastalRoadCenterZ(x,seed),e=6,slope=(coastalRoadCenterZ(x+e,seed)-coastalRoadCenterZ(x-e,seed))/(2*e);best=Math.min(best,Math.max(0,Math.abs(z-center)/Math.hypot(1,slope)-45));}
  if(kind!=='city'){
    const ix0=Math.floor(x/1200),iz0=Math.floor(z/1200);
    for(let iz=iz0-1;iz<=iz0+1;iz++)for(let ix=ix0-1;ix<=ix0+1;ix++){
      const h0=hash2(ix*17.13+seed*.071,iz*29.71-seed*.037,seed+811),h1=hash2(ix*31.7-seed*.053,iz*13.91+seed*.11,seed+977),h2=hash2(ix*7.23+seed*.13,iz*23.17-seed*.09,seed+1217),style=mapRoadStyle(seed),rxBase=[322,370,292,348,305][style],rzBase=[258,238,330,292,348][style],cx=(ix+.5)*1200+(h0-.5)*100,cz=(iz+.5)*1200+(h1-.5)*100,rx=rxBase+42*h2,rz=rzBase+38*h0,phase=h1*Math.PI*2,warpX=16+18*h2,warpZ=14+16*h0,padX=rx*.107+warpX+8,padZ=rz*.118+warpZ+8;
      if(Math.abs(x-cx)>rx+padX||Math.abs(z-cz)>rz+padZ)continue;
      const point=t=>{const radialX=1+.075*Math.sin(3*t+phase)+.032*Math.cos(5*t-phase*.8),radialZ=1+.082*Math.cos(2*t-phase)+.036*Math.sin(4*t+phase*.7);return [cx+rx*radialX*Math.cos(t)+warpX*Math.sin(2*t+phase),cz+rz*radialZ*Math.sin(t)+warpZ*Math.sin(3*t-phase)];};
      let angle=Math.atan2((z-cz)/rz,(x-cx)/rx);
      for(let it=0;it<4;it++){const h=.002,p=point(angle),a=point(angle-h),b=point(angle+h),dx=(b[0]-a[0])/(2*h),dz=(b[1]-a[1])/(2*h),ddx=(b[0]-2*p[0]+a[0])/(h*h),ddz=(b[1]-2*p[1]+a[1])/(h*h),rx0=p[0]-x,rz0=p[1]-z,den=dx*dx+dz*dz+rx0*ddx+rz0*ddz;if(Math.abs(den)<1e-6)break;angle-=clamp((rx0*dx+rz0*dz)/den,-.28,.28);}
      const nearest=point(angle);best=Math.min(best,Math.hypot(x-nearest[0],z-nearest[1]));
    }
  }
  best=Math.max(0,best-18);
  return cacheSetBounded(roadMaskCache,key,best,131072);
}
function roughRoadProximity(x,z,seed){
  const qx=Math.round(x*4),qz=Math.round(z*4),cache=seedCacheFor(roadProximityCache,seed),key=packedCoordinateKey(qx,qz),cached=cache.get(key);if(cached!==undefined)return cached;x=qx*.25;z=qz*.25;
  const kind=mapKind(seed);if(kind==='city'){const value=Math.min(Math.abs(z-30),Math.abs(x-30));return cacheSetBounded(cache,key,value,131072);}
  const spacing=kind==='village'?390:kind==='all-biomes'?460:[420,500,370,470,400][mapRoadStyle(seed)];let best=Infinity;
  const row0=Math.round((z-spacing*.5)/spacing),col0=Math.round((x-spacing*.5)/spacing);
  for(let i=-5;i<=5;i++){const row=row0+i,col=col0+i;if(terrainLaneEnabled(row,seed,'horizontal'))best=Math.min(best,Math.abs(z-(row*spacing+spacing*.5+terrainRoadWave(x,row,seed,'horizontal'))));if(terrainLaneEnabled(col,seed,'vertical'))best=Math.min(best,Math.abs(x-(col*spacing+spacing*.5+terrainRoadWave(z,col,seed,'vertical'))));}
  if(kind!=='city'){
    const slope=[-.46,.72,-.31,.61,.44][mapRoadStyle(seed)],diagSpacing=spacing*1.18,base=Math.round((z-slope*x)/diagSpacing);
    for(let i=-3;i<=3;i++){const lane=base+i;if(((lane%[4,5,4,6,4][mapRoadStyle(seed)])+[4,5,4,6,4][mapRoadStyle(seed)])%[4,5,4,6,4][mapRoadStyle(seed)]!==[1,2,0,3,1][mapRoadStyle(seed)])continue;const center=lane*diagSpacing+slope*x+54*Math.sin(x*.00112+seed*.29+lane*.63)+21*Math.sin(x*.00355-lane*.47+seed*.29+lane*.63*.6)+9*Math.sin(x*.0081+lane);best=Math.min(best,Math.abs(z-center));}
  }
  return cacheSetBounded(cache,key,best,131072);
}
const lakeCache=new Map();
function lakeParams(ix,iz,seed){
  const key=`${seed}:${ix}:${iz}`,cached=lakeCache.get(key);if(cached!==undefined)return cached;
  const h=hash2(ix*17.31+seed*.13,iz*29.17-seed*.09,seed+1907);
  if(h<.82){cacheSetBounded(lakeCache,key,null,4096);return null;}
  const jx=hash2(ix*23.7,iz*11.9,seed+1913),jz=hash2(ix*7.1,iz*31.3,seed+1931),cx=(ix+.5)*1200+(jx-.5)*110,cz=(iz+.5)*1200+(jz-.5)*110,radius=30+hash2(ix,iz,seed+1949)*50,depth=3+hash2(ix*2,iz*2,seed+1973)*2;
  if(roughRoadProximity(cx,cz,seed)<190){cacheSetBounded(lakeCache,key,null,4096);return null;}
  const base=terrainHeightInternal(cx,cz,seed,true,true),level=base-depth+1,biome=biomeAt(cx,cz,seed);
  if(level<=SEA_PLANE+.25||biome==='coast'||biome==='canyon'){cacheSetBounded(lakeCache,key,null,4096);return null;}
  const result={cx,cz,radius,depth,base,level};return cacheSetBounded(lakeCache,key,result,4096);
}
export function lakeInfoAt(x,z,seed=0){
  const ix=Math.floor(x/1200),iz=Math.floor(z/1200);let best=null;
  for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){const p=lakeParams(ix+dx,iz+dz,seed);if(!p)continue;const distance=Math.hypot(x-p.cx,z-p.cz);if(distance>p.radius+18)continue;const t=distance/p.radius,carve=p.depth*(1-smoothstep(.62,1.08,t));if(!best||carve>best.carve)best={...p,distance,carve};}
  return best;
}
const riverLevelCache=new Map();
function riverSurfaceLevel(x,seed){
  const q=Math.round(x*4),key=`${seed}:${q}`,cached=riverLevelCache.get(key);if(cached!==undefined)return cached;
  const sampleX=q*.25,centerZ=riverCenterZ(sampleX,seed),level=terrainHeightInternal(sampleX,centerZ,seed,true,true)-.3;
  return cacheSetBounded(riverLevelCache,key,level,16384);
}
export function waterFeatureAt(x,z,seed=0){
  if(mapKind(seed)==='city'||mapKind(seed)==='village')return null;
  const river=riverInfoAt(x,z,seed);
  if(river.distance<river.halfWidth+.5&&roughRoadMaskDistance(x,z,seed)>52)return {type:'river',level:riverSurfaceLevel(x,seed),distance:river.distance,width:river.halfWidth*2};
  const lake=lakeInfoAt(x,z,seed);
  if(lake)return {type:'lake',level:lake.level,distance:lake.distance,radius:lake.radius};
  return null;
}
const plateauCache=new Map();
function alpinePlateauParams(ix,iz,seed){
  const key=`${seed}:${ix}:${iz}`,cached=plateauCache.get(key);if(cached!==undefined)return cached;
  const h=hash2(ix*13.7,iz*21.1,seed+2201);if(h<.76){cacheSetBounded(plateauCache,key,null,16384);return null;}
  const jx=hash2(ix,iz,seed+2207),jz=hash2(ix*2,iz*2,seed+2213),cx=(ix+.5)*900+(jx-.5)*180,cz=(iz+.5)*900+(jz-.5)*180,radius=65+hash2(ix,iz,seed+2221)*55;
  if(roughRoadProximity(cx,cz,seed)<45||biomeAt(cx,cz,seed)!=='alpine'){cacheSetBounded(plateauCache,key,null,16384);return null;}
  const result={cx,cz,radius,target:terrainBaseHeight(cx,cz,seed)+30+hash2(ix,iz,seed+2227)*20};return cacheSetBounded(plateauCache,key,result,16384);
}
function alpinePlateauAt(x,z,seed,base){
  const ix=Math.floor(x/900),iz=Math.floor(z/900);let best=0;
  for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
    const p=alpinePlateauParams(ix+dx,iz+dz,seed);if(!p)continue;
    const distance=Math.hypot(x-p.cx,z-p.cz);if(distance>=p.radius)continue;
    const fade=1-smoothstep(p.radius-24,p.radius,distance);best=Math.max(best,(p.target-base)*fade);
  }
  return Math.max(0,best);
}
const BIOME_BIAS={plains:0,forest:8,desert:2,alpine:40,canyon:-6,coast:-2};
const EXPEDITION_DISTRICTS=[[120,120,'plains'],[500,100,'desert'],[-250,120,'forest'],[120,500,'alpine'],[120,-250,'coast'],[-260,-260,'canyon'],[520,500,'canyon'],[-520,500,'coast']];
function biomeElevationWeights(x,z,seed,biome,roadSmooth=false){
  if(mapKind(seed)==='all-biomes'){
    const distances=EXPEDITION_DISTRICTS.map(([cx,cz,name])=>({name,distance:Math.hypot(x-cx,z-cz)}));
    if(!roadSmooth){distances.sort((a,b)=>a.distance-b.distance);const first=distances[0],second=distances[1],firstWeight=smoothstep(-40,40,(second.distance-first.distance)*.5);return {[first.name]:firstWeight,[second.name]:1-firstWeight};}
    const minimum=Math.min(...distances.map(item=>item.distance)),weights={plains:0,forest:0,desert:0,alpine:0,canyon:0,coast:0};let total=0;
    for(const item of distances){const weight=Math.exp(-(item.distance-minimum)/350);weights[item.name]+=weight;total+=weight;}
    for(const name of Object.keys(weights))weights[name]/=total;
    return weights;
  }
  if(mapKind(seed)==='city'||mapKind(seed)==='village')return {[biome]:1};
  const radius=Math.hypot(x,z);
  if(!roadSmooth&&radius<300)return {plains:1};
  const ox=x+seed*137.17,oz=z+seed*83.91,frequency=roadSmooth?.000025:.00105,t=fbm(ox*frequency,oz*frequency,31),m=fbm((ox+510)*frequency*1.05,(oz-680)*frequency*1.05,53),r=ridgeNoise(ox*frequency*1.35,oz*frequency*1.35,77);
  const desert=smoothstep(.22,.30,t),alpine=1-smoothstep(-.31,-.23,t),neutral=Math.max(0,1-desert-alpine);
  const canyonShape=smoothstep(.66,.72,r)*(1-smoothstep(.08,.16,m)),forestShape=smoothstep(.15,.23,m),coastShape=1-smoothstep(-.38,-.30,m);
  const canyon=neutral*canyonShape,forest=neutral*(1-canyonShape)*forestShape,coast=neutral*(1-canyonShape)*(1-forestShape)*coastShape;
  const plains=Math.max(0,neutral-canyon-forest-coast),sum=desert+alpine+canyon+forest+coast+plains||1;
  const weights={plains:plains/sum,forest:forest/sum,desert:desert/sum,alpine:alpine/sum,canyon:canyon/sum,coast:coast/sum};
  if(!roadSmooth)return weights;
  const originBlend=smoothstep(220,620,radius);
  weights.plains=weights.plains*originBlend+(1-originBlend);
  for(const name of ['forest','desert','alpine','canyon','coast'])weights[name]*=originBlend;
  return weights;
}
function biomeProfileHeight(name,source,x,z,seed,plateau,roadSmooth){
  const bias=BIOME_BIAS[name]||0;
  if(name==='plains')return clamp(1+(source+2.1)*.35,-2,4)+bias;
  if(name==='forest')return clamp(3+(source+2)*1.3,-6,14)+bias;
  if(name==='desert')return clamp(4+(source+2)*1.5,-5,16)+bias;
  if(name==='alpine'){
    const ridge=roadSmooth?clamp(.65+.35*fbm(x*.00008,z*.00008,seed+1201),.3,1):ridgeNoise(x*.0022,z*.0022,101);
    return clamp(-32+58*Math.pow(ridge,1.8)+Math.min(15,plateau*.45),-32,35)+bias;
  }
  if(name==='canyon')return clamp(10+(source-11.9)*.65,-14,19)+bias;
  if(name==='coast'&&source<SEA_PLANE)return source;
  return clamp(1+(source-4.2)*1.1,-2,14)+bias;
}
function blendBiomeProfile(weights,source,x,z,seed,plateau,roadSmooth){
  let height=0,total=0;
  for(const [name,weight] of Object.entries(weights)){if(weight<=0)continue;height+=biomeProfileHeight(name,source,x,z,seed,plateau,roadSmooth)*weight;total+=weight;}
  return total>0?height/total:source;
}
function terrainFeatureHeight(x,z,seed,base,roadGap,biome,roadSmooth,skipWaterFeatures=false){
  const river=skipWaterFeatures||biome==='coast'?null:riverInfoAt(x,z,seed);
  const lake=skipWaterFeatures||biome==='coast'||biome==='canyon'?null:lakeInfoAt(x,z,seed);
  let height=base-(river?.carve&&roadGap>52?river.carve:0)-(lake?.carve||0);
  if(!roadSmooth&&biome==='coast'){
    const heightAboveSea=base-SEA_PLANE;
    if(heightAboveSea>1&&heightAboveSea<17&&roadGap>68){const cliffBand=1-smoothstep(5,17,heightAboveSea),cliffHeight=8+hash2(Math.floor(x/180),Math.floor(z/180),seed+2309)*7;height+=cliffHeight*cliffBand*smoothstep(1,5,heightAboveSea);}
  }
  if(!roadSmooth&&biome==='canyon'){
    const cliffField=ridgeNoise(x*.0045,z*.0045,seed+2317);
    if(cliffField>.67&&roadGap>60){const cliffHeight=15+hash2(Math.floor(x/140),Math.floor(z/140),seed+2323)*25;height+=cliffHeight*smoothstep(.67,.79,cliffField);}
  }
  const plateau=!roadSmooth&&biome==='alpine'?alpinePlateauAt(x,z,seed,base):0;
  height+=plateau;
  return {height,plateau};
}
function terrainHeightInternal(x,z,worldSeed=0,skipRoadMask=false,skipWaterFeatures=false){
  const kind=mapKind(worldSeed),rawBase=terrainBaseHeight(x,z,worldSeed);
  if(kind==='city')return rawBase;
  const biome=biomeAt(x,z,worldSeed),coarseRoadGap=skipRoadMask?Infinity:roughRoadMaskDistance(x,z,worldSeed),roadGap=coarseRoadGap<120?Math.min(coarseRoadGap,roughRoadProximity(x,z,worldSeed)):coarseRoadGap;
  const rawFeature=terrainFeatureHeight(x,z,worldSeed,rawBase,roadGap,biome,false,skipWaterFeatures),rawFeatureBase=skipWaterFeatures?rawFeature:terrainFeatureHeight(x,z,worldSeed,rawBase,roadGap,biome,false,true),rawWaterCarve=rawFeatureBase.height-rawFeature.height;
  const weights=biomeElevationWeights(x,z,worldSeed,biome,false),profileHeight=kind==='village'||(Math.abs(worldSeed-63)<.001&&rawBase<SEA_PLANE)?rawFeatureBase.height:blendBiomeProfile(weights,rawFeatureBase.height,x,z,worldSeed,rawFeatureBase.plateau,false);
  const limitHeight=value=>{
    if(kind==='village')return value;
    if(biome==='plains')return clamp(value,-2,9.9);
    if(biome==='forest')return clamp(value,2,22);
    if(biome==='desert')return clamp(value,-3,18);
    if(biome==='alpine')return clamp(value,8,75);
    if(biome==='canyon')return clamp(value,-8,25);
    return rawBase>SEA_PLANE?clamp(value,-4,12):value;
  };
  const rawHeight=limitHeight(profileHeight-rawWaterCarve),corridor=smoothstep(15,30,roadGap),gradeRamp=roadGradeRamp(x,z,worldSeed);
  if(corridor>=.999)return rawHeight+gradeRamp;
  const smoothBase=terrainBaseHeight(x,z,worldSeed,true),smoothFeature=terrainFeatureHeight(x,z,worldSeed,smoothBase,roadGap,biome,true,skipWaterFeatures),smoothFeatureBase=skipWaterFeatures?smoothFeature:terrainFeatureHeight(x,z,worldSeed,smoothBase,roadGap,biome,true,true),smoothWaterCarve=smoothFeatureBase.height-smoothFeature.height,smoothWeights=biomeElevationWeights(x,z,worldSeed,biome,true),smoothProfile=kind==='village'?smoothFeatureBase.height:blendBiomeProfile(smoothWeights,smoothFeatureBase.height,x,z,worldSeed,smoothFeatureBase.plateau,true);
  const smoothHeight=clamp(lerp(7,smoothProfile,.10),8,80)-smoothWaterCarve;
  return lerp(smoothHeight,rawHeight,corridor)+gradeRamp;
}
export function terrainHeight(x,z,worldSeed=0){return terrainHeightInternal(x,z,worldSeed,false);}

function biomeAtUncached(x,z,worldSeed=0){
  const kind=mapKind(worldSeed);
  if(kind==='city'){
    const park=fbm(x*.0026,z*.0026,241);
    return park>.43?'forest':'plains';
  }
  if(kind==='village'){
    const woodland=fbm((x+410)*.0017,(z-260)*.0017,243);
    const high=fbm(x*.0012,z*.0012,245);
    if(high>.46)return 'alpine';
    return woodland>.05?'forest':'plains';
  }
  if(kind==='all-biomes'){
    // Six deterministic biome districts radiate from the starting area; all are reachable within the first few sectors.
    const districts=[
      [120,120,'plains'],[500,100,'desert'],[-250,120,'forest'],[120,500,'alpine'],[120,-250,'coast'],[-260,-260,'canyon'],[520,500,'canyon'],[-520,500,'coast']
    ];
    let best='plains',bestD=Infinity;
    for(const [cx,cz,name] of districts){const d=(x-cx)*(x-cx)+(z-cz)*(z-cz);if(d<bestD){bestD=d;best=name;}}
    return best;
  }
  x+=worldSeed*137.17; z+=worldSeed*83.91;
  if(Math.abs(worldSeed-63)<.001&&z<coastalOceanShoreZ(x,worldSeed)-40)return 'coast';
  const climate=terrainClimateAtWorld(x,z,worldSeed),{t,m,r}=climate;
  if(x*x+z*z<300*300)return 'plains';
  if(t>.26)return 'desert';
  if(t<-.27)return 'alpine';
  if(r>.69&&m<.12)return 'canyon';
  if(m>.19)return 'forest';
  if(m<-.34)return 'coast';
  return 'plains';
}
const biomeCache=new Map();
export function biomeAt(x,z,worldSeed=0){
  const qx=Math.round(x*10),qz=Math.round(z*10),cache=seedCacheFor(biomeCache,worldSeed),key=packedCoordinateKey(qx,qz),cached=cache.get(key);
  if(cached!==undefined)return cached;
  const biome=biomeAtUncached(qx*.1,qz*.1,worldSeed);return cacheSetBounded(cache,key,biome,196608);
}
export function terrainNormal(x,z,worldSeed=0){
  const e=.9,dx=terrainHeight(x+e,z,worldSeed)-terrainHeight(x-e,z,worldSeed),dz=terrainHeight(x,z+e,worldSeed)-terrainHeight(x,z-e,worldSeed);
  const l=Math.hypot(dx,2*e,dz);return [-dx/l,2*e/l,-dz/l];
}
export function biomeData(name){
  const data={
    plains:{name:'ЗОЛОТЫЕ РАВНИНЫ',surface:'ТРАВА / АСФАЛЬТ',ground:[.32,.39,.22],high:[.55,.52,.29],accent:[.77,.67,.35],tree:[.16,.34,.17]},
    forest:{name:'ИЗУМРУДНЫЙ ЛЕС',surface:'ЛЕСНОЙ ГРУНТ / АСФАЛЬТ',ground:[.12,.26,.17],high:[.22,.39,.22],accent:[.39,.48,.26],tree:[.075,.23,.12]},
    desert:{name:'КРАСНАЯ ПУСТЫНЯ',surface:'ПЕСОК / АСФАЛЬТ',ground:[.58,.34,.17],high:[.72,.49,.27],accent:[.85,.64,.35],tree:[.33,.31,.12]},
    alpine:{name:'СЕВЕРНЫЙ ХРЕБЕТ',surface:'КАМЕНЬ / АСФАЛЬТ',ground:[.34,.39,.42],high:[.62,.66,.65],accent:[.78,.83,.85],tree:[.12,.27,.20]},
    coast:{name:'ЛАЗУРНОЕ ПОБЕРЕЖЬЕ',surface:'ПЕСОК / АСФАЛЬТ',ground:[.62,.57,.39],high:[.77,.70,.48],accent:[.34,.58,.60],tree:[.16,.36,.27]},
    canyon:{name:'МЕДНЫЙ КАНЬОН',surface:'ГРАВИЙ / АСФАЛЬТ',ground:[.43,.22,.14],high:[.63,.36,.22],accent:[.78,.49,.29],tree:[.26,.19,.11]}
  };
  return data[name]||data.plains;
}
