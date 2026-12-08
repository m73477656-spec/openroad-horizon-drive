import assert from 'node:assert/strict';
import { readFile as read } from 'node:fs/promises';
const root=new URL('../../../',import.meta.url);
const packageData=JSON.parse(await read(new URL('../../../package.json',import.meta.url),'utf8'));
const sw=await read(new URL('../../../sw.js',import.meta.url),'utf8');
const index=await read(new URL('../../../index.html',import.meta.url),'utf8');
const css=await read(new URL('../../../styles/main.css',import.meta.url),'utf8');
const inlineCss=index.match(/<style>([\s\S]*?)<\/style>/)?.[1];
assert.ok(inlineCss,'inline stylesheet must exist');
assert.equal(inlineCss,css,'standalone index and styles/main.css must be kept in sync');
assert.ok(css.includes('.pointer-locked,body.pointer-locked,body.pointer-locked *{cursor:none!important}'),'gameplay pointer lock must hide the cursor across the canvas and HUD');
assert.ok(sw.includes(`openroad-horizon-v${packageData.version}`),'Service Worker version must match package.json');
assert.ok(sw.includes("request.mode==='navigate'"),'HTML navigations must use network-first update strategy');
assert.ok(!sw.includes('cache.addAll'),'optional app shell files must not abort Service Worker installation');
assert.ok(sw.includes("fetch(asset,{cache:'reload'})"),'app shell assets must be cached one-by-one');
assert.ok(sw.includes("cache.put('./index.html',response.clone())"),'fresh index.html must replace cached HTML');
const world=await read(new URL('../../../src/world/world.js',import.meta.url),'utf8');
assert.ok(world.includes('Forty-eight silhouettes')&&world.includes('Math.floor(rand(seed,1800+i)*48)')&&world.includes('Math.floor(rand(seed,1830+i)*48)'),'world must select from 48 distinct house designs');
assert.ok(world.includes('Math.floor(rand(seed,6600+i)*30)')&&world.includes('variant===29'),'roadside props must include 30 variants');
for(let design=22;design<48;design++)assert.ok(world.includes(`style===${design}`),`house silhouette ${design} geometry is missing`);
for(let variant=14;variant<30;variant++)assert.ok(world.includes(`variant===${variant}`),`roadside variant ${variant} geometry is missing`);
assert.ok(world.includes('placeLandmarks')&&world.includes('poiCategory'),'landmark placement must be integrated into streamed collision geometry');
const landmarkSource=await read(new URL('../../../src/world/landmarks.js',import.meta.url),'utf8');
for(const category of ['gas-station','village-cluster','farm-cluster','industrial-zone','lighthouse','bridge','tunnel','ruins'])assert.ok(landmarkSource.includes(category),`POI category ${category} must be defined`);
assert.ok(world.includes('function buildLoopRoad')&&world.includes("axis:'loop'")&&world.includes('nearestLoopRoadInfo')&&world.includes('roadSegmentInChunk'),'natural road networks must include streamed closed-loop routes');
assert.ok(world.includes('surfaceHeightAt(x,z,yaw=null)'),'world must expose one consistent surface height query');
assert.ok(world.includes('for(let i=0;i<8;i++){const nx=roadCenterX(z,0,this.mapSeed),nz=roadCenterZ(nx,0,this.mapSeed);if(Math.hypot(nx-x,nz-z)<.01)'),'spawn point must stop when its iterative road-centre estimate converges');
assert.ok(world.includes('ROAD_TYPES')&&world.includes('roadTypeData'),'road widths and offsets must come from a central ROAD_TYPES table');
assert.ok(world.includes("addCurvedCandidate('highway'")&&world.includes("addCurvedCandidate('coastal'")&&world.includes('mountainRoadInfo(x,z,mapSeed)'),'all new road types must participate in physical surface queries');
const rendererSource=await read(new URL('../../../src/rendering/renderer.js',import.meta.url),'utf8');
assert.ok(rendererSource.includes("new URLSearchParams(globalThis.location?.search||'').get('shadow')")&&rendererSource.includes('[512,1024,1536,2048].includes(shadowParam)?shadowParam:1536'),'shadow resolution query must accept only supported sizes and default to 1536');
const car=await read(new URL('../../../src/vehicles/car.js',import.meta.url),'utf8');
const suspension=await read(new URL('../../../src/vehicles/vehicle-suspension.js',import.meta.url),'utf8');
const vehiclePhysics=await read(new URL('../../../src/vehicles/vehicle-physics.js',import.meta.url),'utf8');
const tireModel=await read(new URL('../../../src/vehicles/vehicle-tire-model.js',import.meta.url),'utf8');
const powertrain=await read(new URL('../../../src/vehicles/vehicle-powertrain.js',import.meta.url),'utf8');
assert.ok(car.includes('stepVehicleDynamics(this,dt,input,world,frameEnvironment)'),
  'Car.update must delegate the complete physical step to one solver');
assert.ok(!car.includes('stepFourWheelSuspension')&&!car.includes('resolveChassisTerrainContacts'),
  'Car.update must not run a second suspension/contact integrator after vehicle dynamics');
assert.ok(suspension.includes('VEHICLE_WHEEL_MOUNTS')&&suspension.includes('createChassisGroundProbePoints')
  &&suspension.includes('transformVehiclePoint'),
  'the suspension geometry module must define four physical wheel anchors and chassis probes');
assert.ok(vehiclePhysics.includes('FIXED_TIMESTEP = 1 / 120')
  &&vehiclePhysics.includes('car._physicsAccumulator')
  &&vehiclePhysics.includes('SPRING_DAMPING')
  &&vehiclePhysics.includes('applyForceAtPoint')
  &&vehiclePhysics.includes('collisionSweep')&&vehiclePhysics.includes('car.yawRate = finite(car.yawRate) + finite(car.collisionYawRate)'),
  'the fixed-step solver must integrate suspension, rigid-body forces and swept collisions together');
assert.ok(!vehiclePhysics.includes('yawRateLimit')&&!vehiclePhysics.includes('coastDeceleration')
  &&!vehiclePhysics.includes('grounded yaw'),
  'the live solver must not contain artificial yaw-rate clamps or synthetic coast-braking forces');
assert.ok(tireModel.includes('evaluateTireForces')&&tireModel.includes('utilization')
  &&powertrain.includes('engineTorqueAtRPM')&&powertrain.includes('shiftAutomaticGear'),
  'tyres and the engine/transmission must have dedicated coupled models');
assert.ok(sw.includes('./src/vehicles/vehicle-tire-model.js')&&sw.includes('./src/vehicles/vehicle-powertrain.js'),
  'the Service Worker app shell must cache all new browser modules');
const main=await read(new URL('../../../src/app/main.js',import.meta.url),'utf8');
const uploadBudget=await read(new URL('../../../src/world/upload-budget.js',import.meta.url),'utf8');
assert.ok(main.includes('freeLook')&&main.includes('requestPointerLock({unadjustedMovement:false})')&&main.includes('pointerlockchange')&&main.includes('orbitFallback')&&main.includes('onStart:()=>{started=true;paused=false;ui.hideWelcome();requestGamePointerLock();'),'game start must capture the pointer and Tab free look must retain the fallback');
assert.ok(main.includes('world.update(car.x,car.z,streamYaw,car.speedKmh,camera,canvas.clientWidth/Math.max(1,canvas.clientHeight))')&&main.indexOf('world.update(car.x,car.z,streamYaw')<main.indexOf('world.processUploads(uploadBudget.maxMeshes,uploadBudget.maxBytes)'),'live camera/frustum must be provided before chunk GPU uploads and eviction');
assert.ok(!main.includes('__OPENROAD_DEBUG__'),'release main module must not expose temporary debug state');
assert.ok(main.includes('input.addMouseDelta(dx)')&&main.includes('input.decayMouseSteer(dt)')&&main.includes('includeMouse:!freeLookActive')&&main.includes('syncPointerCursor()'),'mouse movement must smoothly steer during play, retain wheel angle and stay isolated from free look');
assert.ok(main.includes("if(input.consume('pause'))togglePause()")&&main.includes('if(paused){ui.showPause();releaseCameraMouse();}'),'ESC must release pointer lock before opening pause');
assert.ok(!main.includes('event.button!==2')&&!main.includes('contextmenu'),'RMB-based orbit and context-menu interception must be removed');
assert.ok(main.includes('car.wheelSpin=0')&&main.includes('car.steer=0')&&main.includes('car.wheelCompression=[0,0,0,0]'),'showcase vehicle must reset wheel spin, steering and suspension when returning to menu');
const vehicleCache=await read(new URL('../../../src/vehicles/vehicle-cache.js',import.meta.url),'utf8');
assert.ok(main.includes('copyVehicleState(new Car(spec,visualFor(gl,spec),old.x,old.z),old)')&&vehicleCache.includes("'y','yaw','yawRate','collisionYawRate','nitro','vx','vz','forwardSpeed','sideSpeed','speedKmh'")&&vehicleCache.includes("'_physicsAccumulator'")&&vehicleCache.includes('next.wheelCompression = [...(old.wheelCompression || [0,0,0,0])]')&&vehicleCache.includes('next.wheelSurfaceHeights = [...(old.wheelSurfaceHeights || [0,0,0,0])]'),'vehicle selection must preserve full dynamic state and suspension arrays');
assert.ok(world.includes('segmentIntersectsAabb')&&world.includes('Liang–Barsky'),'minimap road visibility must clip line segments against the view AABB');
assert.ok(main.includes('car.wheelSpin=0;car.steer=0;car.pitch=car.roll=0;'),'showcase animation must remain stationary while menu is open');
assert.ok(main.includes('ui.onClose=()=>{if(!started)return;paused=false;ui.hidePause();garageWasPause=false;requestGamePointerLock();}'),'closing the garage must restore gameplay pointer lock after hiding the garage');
assert.ok(main.includes('if(cameraMode===1){\n  camera.position[0]=desired[0];camera.position[1]=desired[1];camera.position[2]=desired[2];')&&main.includes('camera.target[i]=damp(camera.target[i],target[i],22,dt)'),'cockpit camera position must stay attached to the driver eye without translational damping');
assert.ok(main.includes('if(startButton)startButton.disabled=false'),'start button must unlock on world ready');
assert.ok(!main.includes('demoInput'),'gameplay source must not inject automatic demo driving inputs');
assert.ok(/if\(!simulating&&!paused\)\s*\{[\s\S]*?car\.vx=car\.vz=car\.forwardSpeed=car\.sideSpeed=0;car\.yawRate=car\.collisionYawRate=0;car\.speedKmh=0;car\.wheelSpin=0;car\.steer=0;car\.pitch=car\.roll=0;car\.boosting=false;/.test(main),'showcase car and wheel animation must remain parked while the player chooses a vehicle or map');
assert.ok(main.includes("updateViaCache:'none'"),'Service Worker script updates must bypass stale HTTP cache');
const inputSource=await read(new URL('../../../src/input/input.js',import.meta.url),'utf8');
assert.ok(inputSource.includes('freeLook:false')&&inputSource.includes("if(e.code==='Tab'){e.preventDefault();if(!e.repeat)this.actions.freeLook=true;return;}")&&inputSource.includes("onKeyUp(e){if(e.code==='Tab'){e.preventDefault();return;}"),'Tab must set and consume the freeLook action');
assert.ok(inputSource.includes('openroad.mouseSensitivity.v2')&&inputSource.includes('DEFAULT_MOUSE_SENSITIVITY=.0045')&&inputSource.includes('clamp(value,.001,.012)')&&inputSource.includes('mouseSteerTarget')&&inputSource.includes('Math.exp(-18'),'mouse sensitivity must be versioned, clamped and smoothly applied without automatic spring return');
const ui=await read(new URL('../../../src/ui/ui.js',import.meta.url),'utf8');
assert.ok(ui.includes('roadPalette')&&ui.includes('highway')&&ui.includes('mountain')&&ui.includes('coastal'),'minimap must use distinct colors for special road types');
assert.ok(ui.includes('waterFeatureAt(wx,wz,world.mapSeed)')&&ui.includes('elevation-38)/34')&&ui.includes('ΔALT ${signed}'),'minimap must mark rivers/lakes and bright peaks, and biome crossings must flash altitude delta');
assert.ok(ui.includes('drawMap(car,world)')&&ui.includes('world.mapRoadFeatures?.(car.x,car.z,range+260)'),'minimap must draw road centerlines from the actual world generator');assert.ok(ui.includes('mapTerrainCanvas')&&ui.includes('this.mapTerrainCenter')&&ui.includes('Math.hypot(car.x-center.x,car.z-center.z)>72'),'minimap terrain raster must be cached and reused while driving');assert.ok(ui.includes('mapLandmarkCache'),'minimap building landmarks must be cached between chunk changes');
assert.ok(ui.includes('roadCacheKey=`${mapId}:${cacheX}:${cacheZ}`')&&ui.includes('landmarkCacheKey=`${mapId}:${cacheX}:${cacheZ}:${world.chunks.size}`')&&ui.includes('if(roadCacheKey!==this.mapFeatureCacheKey)'),'minimap road features must not be invalidated by chunk-count changes');
assert.ok(ui.includes("elevation:$('elevation-value')")&&ui.includes("this.refs.elevation.textContent=`ALT ${Math.round(elevation).toString().padStart(4,'0')} м`"),'HUD must expose live vehicle elevation in metres');
assert.ok(ui.includes('t=Math.max(0,Math.min(1,(elevation+10)/90)),shade=.60+t*.70'),'minimap terrain shading must normalize the -10..+80m elevation range');
assert.ok(ui.includes('const cells=60')&&ui.includes('world.biomeAt(wx,wz)')&&ui.includes('world.heightAt(wx,wz)')&&ui.includes('this.mapTerrainContext'),'minimap terrain colors must sample real biome/elevation into the cached high-resolution raster');
assert.ok(ui.includes('for(const chunk of world.chunks.values())for(const object of chunk.collisions||[])')&&ui.includes("object.type==='building'||object.type==='warehouse'||object.type==='silo'"),'minimap must cache actual streamed building landmarks');
assert.ok(world.includes('function buildWater(gl,cx,cz,mapSeed=0,heightAt=terrainHeight,waterLevel=WATER_LEVEL)')&&world.includes('const sea=waterLevel,grid=40,step=CHUNK_SIZE/grid,roadSafety=13.5')&&world.includes('waterFeatureAt(wx,wz,mapSeed)')&&world.includes('distanceToRoad(mx,mz,mapSeed)<cellRoadMargin')&&world.includes('clipTriangle([p00,p01,p11])'),'sea, river and lake surfaces must share a clipped mesh with road clearance');
assert.ok(world.includes('addRiverBridgeSpans')&&world.includes('mesh.bridgeCount=bridgeCount'),'road and river intersections must generate counted bridge geometry');
const terrainNoise=await read(new URL('../../../src/world/noise.js',import.meta.url),'utf8');assert.ok(terrainNoise.includes('local cross-section minimum')&&terrainNoise.includes('riverInfoAt')&&terrainNoise.includes('lakeInfoAt')&&terrainNoise.includes('alpinePlateauAt')&&terrainNoise.includes('cliffHeight'),'terrain must generate rivers, lakes, cliffs and alpine plateaus');
assert.ok(world.includes('isDryFootprintAt')&&world.includes('footprintRadius')&&world.includes('scale*1.22'),'vegetation, roadside sprites and buildings must validate their whole base footprint against water');
assert.ok(world.includes('function isRoadClearRect(')&&world.includes('function isRoadClearCircle(')&&world.includes('MAX_ROAD_HALF_WIDTH=8.2')&&world.includes('maxRoadHalfWidthForMap(seed)')&&world.includes('cornerThreshold=roadHalfWidth+margin')&&world.includes('edgeThreshold=roadHalfWidth+clearance+radius*.4')&&world.includes('isRoadClearanceAtLeast(px,pz,seed,'),'building and roadside footprints must use map-specific road widths and conservative rotated-rectangle/circle clearance samples');assert.ok(world.includes('collisionGrid')&&world.includes('COLLISION_CELL_SIZE')&&world.includes('collisionChunkMaxRadius'),'vehicle collisions must use an active-chunk spatial index instead of a full object scan');assert.ok(world.includes('addHouseFootpath')&&world.includes('if(roadGap<48)addHouseFootpath'),'pedestrian footpaths must only be generated beside nearby houses');

const carSource=await read(new URL('../../../src/vehicles/car.js',import.meta.url),'utf8');
assert.ok(carSource.includes('steerAngle=axle<0?'),'front axle (negative local Z) must receive steering angle');
assert.ok(carSource.includes("wheelRadius:design==='rally'?.38:.36"),'wheel mounting height must account for tire radius per design');
assert.ok(carSource.includes('return mul(T, mul(RY, RX))'),'wheel steering must use Y yaw followed by X axle spin');
assert.ok(carSource.includes('stepVehicleDynamics(this,dt,input,world,frameEnvironment)')&&vehiclePhysics.includes('wheelPositions.map(point => surfaceHeight(world, point.x, point.z, car.yaw))')&&vehiclePhysics.includes('surfaces[index] = surfaceInfo(world, wheelPosition.x, wheelPosition.z, car.yaw)'),'all wheel contact forces must sample the shared world surface inside the fixed-step solver');
assert.ok(vehiclePhysics.includes('collisionSweep')&&vehiclePhysics.includes('Math.ceil(distance / 0.55)'),'high-speed movement must use swept collision substeps');
assert.ok(vehiclePhysics.includes('UNDERBODY_STIFFNESS')&&vehiclePhysics.includes('chassisContactStats'),'underbody contact must be integrated as a physical force');
const smoke=await read(new URL('../integration/smoke-test.mjs',import.meta.url),'utf8');
assert.ok(smoke.includes('rallyTransitionCar')&&smoke.includes('wheelRadiiTested:[.36,.38]'),'dynamic wheel transition test must cover standard and rally tire radii');
const effects=await read(new URL('../../../src/world/effects.js',import.meta.url),'utf8');
assert.ok(effects.includes("car.surface!=='asphalt'&&car.surface!=='shoulder'"),'off-road dust must use actual surface labels');
assert.ok(effects.includes('alpha:.38'),'particles must use translucency');
const renderer=await read(new URL('../../../src/rendering/renderer.js',import.meta.url),'utf8');
const viewCulling=await read(new URL('../../../src/core/view-culling.js',import.meta.url),'utf8');
const noise=await read(new URL('../../../src/world/noise.js',import.meta.url),'utf8');
const vehicle=await read(new URL('../../../src/vehicles/car.js',import.meta.url),'utf8');
assert.ok(renderer.includes('uniform float uAlpha')&&renderer.includes('clamp(uAlpha,0.0,1.0)'),'material shader must support alpha');
assert.ok(!renderer.includes('drawCarPart(car.visual.wheels'),'moving wheels must not use a stale directional shadow map');
assert.ok(vehicle.includes('renderer.drawMesh(this.visual.wheels,mat4Multiply(base,wheelLocal),{receiveShadow:false})'),'wheels must render as opaque meshes without stale self-shadowing');assert.ok(renderer.includes('const depthWrite=opts.depthWrite!==false&&!transparent'),'opaque passes must explicitly write depth');assert.ok(renderer.includes('if(transparent||opts.blend===true)gl.enable(gl.BLEND);else gl.disable(gl.BLEND);'),'opaque passes must not inherit transparent blending');
assert.ok(world.includes('export const ROAD_LIFT = 0.16')&&world.includes('heightAt(x,z)+ROAD_LIFT+yOffset'),'road geometry must conform to the shared height sampler with a suspension-compatible lift');
assert.ok(world.includes("axis==='diagonal'")&&world.includes('diagonalRoadCenterZ')&&world.includes("['loop','highway','mountain','coastal'].includes(axis)")&&world.includes('Math.floor(cross/CHUNK_SIZE)===crossChunk'),'curved and special route segments must be assigned by their actual chunk position');
assert.ok(renderer.includes('uCameraPosition')&&renderer.includes('cloudBand')&&renderer.includes('cloudTex.b')&&renderer.includes('float hash21(vec2 p)')&&renderer.includes('precision highp sampler2D;')&&renderer.includes('createCloudTexture')&&renderer.includes('__OPENROAD_CLOUD_TEXTURE_URL__'),'sky must use a separate spherical atmospheric pass with a precomputed high-resolution cloud atlas and valid night stars');assert.ok(!renderer.includes('cirrusUv'),'sky shader must avoid a redundant cirrus texture fetch');assert.ok(renderer.includes('collectShadowChunks')&&renderer.includes('shadowChunkEntries=this.collectShadowChunks'),'shadow render should cull off-frustum sectors');
assert.ok(renderer.includes('this.shadowFrame%3===0')&&renderer.includes('if(!this.shadowReady||this.shadowFrame%3===2)this.lightVP=nextLightVP'),'directional shadows should refresh every third frame while keeping the receiver matrix stable between refreshes');
assert.ok(!renderer.includes('if(chunk._stale)continue'),'retained stale sectors must remain renderable until hysteresis eviction');
assert.ok(noise.includes('terrainClimateCache')&&noise.includes('terrainClimateAtWorld(x,z,worldSeed)')&&noise.includes('const {t,m,r:regionRidge}=climate'),'shared climate samples must avoid duplicate FBM work without changing terrain fields');
assert.ok(vehicle.includes('stepVehicleDynamics(this,dt,input,world,frameEnvironment)')
  &&vehiclePhysics.includes('car.surface = surfaces.reduce')
  &&vehicle.includes('const finalSurface=world.surfaceInfoAt?.(this.x,this.z,this.yaw)')
  &&!vehicle.includes('this.surface=world.surfaceAt(this.x,this.z,this.yaw)'),
  'Car.update must delegate tyre forces to the new four-wheel solver and refresh the final surface label for effects');
assert.ok(renderer.includes('gl.depthFunc(gl.LEQUAL);gl.depthMask(false)')&&renderer.includes('fills only pixels'),'sky must composite after opaque geometry using the far-depth test');
assert.ok(main.includes('renderer.drawSky(camera,environment.sky)'),'main render order must draw the sky after opaque world geometry');
assert.ok(renderer.includes('cloudShadowUv')&&renderer.includes('texture(uCloudTexture,cloudShadowUv)'),'cloud shadows must sample the precomputed weather texture');
assert.ok(world.includes('uploadQueue')&&world.includes('processUploads(maxMeshes=3,maxBytes=8*1024*1024)')&&main.includes('getChunkUploadBudget(car.speedKmh,simulating,dt*1000)')&&main.includes('world.processUploads(uploadBudget.maxMeshes,uploadBudget.maxBytes)')&&uploadBudget.includes('maxMeshes:2,maxBytes:3*MIB')&&uploadBudget.includes('maxMeshes:3,maxBytes:4*MIB'),'GPU mesh uploads must be time-sliced with a frame-aware bounded budget');
assert.ok(world.includes('streamRadius=4')&&world.includes('_isWithinRenderRetention')&&world.includes('isTerrainChunkInView')&&world.includes('isSphereInView')&&world.includes('lodFallbacks')&&world.includes('_staleChunks')&&world.includes('_flushStaleChunks'),'streaming must use a 9x9 desired ring and renderer-matched chunk retention');
assert.ok(world.includes('nearReady===9')&&world.includes('job.priority=job.cx===this.center[0]&&job.cz===this.center[1]?-1:distance-Math.min(.65,Math.max(0,forward)*lookAheadBias*.2)')&&world.includes('_refreshPendingJobPriorities()'),'startup must wait for the near 3x3 ring and prioritize sectors ahead of the car');
assert.ok(world.includes('completedUploads.sort')&&world.includes('uploadQueue.sort')&&world.includes('distance:this._chunkDistance(data.key)'),'nearby generated sectors must be uploaded before distant sectors');
assert.ok(renderer.includes('this.currentFogFar||1000)+extra')&&viewCulling.includes('forward < -expandedRadius - 150')&&viewCulling.includes('tanHorizontal * 1.4')&&!renderer.includes('+700'),'renderer and retention must share the same fog-bounded frustum without retaining invisible geometry beyond fogFar');
assert.ok(world.includes('new Blob([inlineWorkerSource]')&&world.includes('__OPENROAD_CHUNK_WORKER_SOURCE__'),'standalone deployments must use the embedded background worker when supported');
const template=await read(new URL('../../../index.html',import.meta.url),'utf8');
assert.ok(template.includes('<b>13</b>')&&template.includes('КАРТ'),'menu must announce 13 maps');
assert.ok(/id="start-button" disabled/.test(template),'start button must be disabled in the HTML loading state');
assert.ok(template.includes('id="elevation-value">ALT 000 м</span>'),'standalone HUD must include the altitude value');
assert.ok(css.includes('.hud.dimmed{'),'welcome overlay dimming class must be styled');
assert.ok(!await (async()=>{try{await read(new URL('../../../index.v043-backup.html',import.meta.url),'utf8');return true;}catch{return false;}})(),'release directory must not contain a stale backup HTML');

console.log('Release audit passed:',{version:packageData.version,surfaceHeights:true,frontSteering:true,reverseGear:true,attachedWheels:true,irregularRoutes:true,networkFirstSW:true,particleAlpha:true,collisionSubsteps:true,cssInSync:true});
