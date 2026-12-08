import { Renderer } from '../rendering/renderer.js';
import { World, WEATHER_TYPES } from '../world/world.js';
import { Effects } from '../world/effects.js';
import { Car } from '../vehicles/car.js';
import { TrafficManager } from '../traffic/traffic-manager.js';
import { visualFor, copyVehicleState } from '../vehicles/vehicle-cache.js';
import { CARS } from '../vehicles/cars.js';
import { Input } from '../input/input.js';
import { AudioEngine } from '../core/audio.js';
import { damp } from '../core/math.js';
import { applyMouseLookDelta } from '../input/mouse-look.js';
import { UI } from '../ui/ui.js';
import { getChunkUploadBudget } from '../world/upload-budget.js';
import { VehicleCollisionSystem } from '../vehicles/vehicle-collision-system.js';

if('serviceWorker' in navigator && location.protocol!=='file:')navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).catch(error=>console.warn('Asset cache unavailable:',error));

const canvas=document.getElementById('game');
canvas.tabIndex=0;
const renderer=new Renderer(canvas);
const gl=renderer.gl;
const world=new World(gl,{worker:true,workerCount:3});
const effects=new Effects(gl);
const input=new Input();
const ui=new UI();
ui.onMouseSensitivityChange=value=>ui.setMouseSensitivity(input.setMouseSensitivityScale(value));
ui.setMouseSensitivity(input.getMouseSensitivityScale());
const startButton=document.getElementById('start-button');if(startButton)startButton.disabled=true;
const audio=new AudioEngine();

let webglContextLost=false;
canvas.addEventListener('webglcontextlost',event=>{
 event.preventDefault();webglContextLost=true;paused=true;
 const overlay=document.createElement('div');overlay.className='boot-error';overlay.setAttribute('role','alert');
 const panel=document.createElement('div');panel.className='boot-error-panel';
 const title=document.createElement('h2');title.textContent='ГРАФИЧЕСКИЙ КОНТЕКСТ ПОТЕРЯН';
 const message=document.createElement('p');message.textContent='Видеокарта или браузер сбросили графические ресурсы. Игра остановлена, чтобы не показывать повреждённые текстуры. Перезапустите игру после восстановления графики.';
 const button=document.createElement('button');button.type='button';button.textContent='ПЕРЕЗАПУСТИТЬ ИГРУ';button.addEventListener('click',()=>location.reload());
 panel.append(title,message,button);overlay.append(panel);document.body.append(overlay);
});
canvas.addEventListener('webglcontextrestored',()=>location.reload());
let selectedSpec=CARS[0];
const spawn=world.spawnPoint();
let car=new Car(selectedSpec,visualFor(gl,selectedSpec),spawn.x,spawn.z);
car.y=spawn.y;
const traffic=new TrafficManager(gl,{maxAgents:14});
const vehicleCollisions=new VehicleCollisionSystem();
world.update(car.x,car.z,car.yaw,car.speedKmh);

let started=false,paused=false,garageWasPause=false,cameraMode=0,loadingFrames=0;
// Chase view follows the car automatically. Tab temporarily captures the mouse for free look.
let orbitYaw=0,orbitPitch=.22,orbitDistance=12.5,pointerLocked=false,orbitFallback=false,freeLookActive=false,freeLookYaw=0,freeLookPitch=0,cameraFovOffset=0,cameraFeedbackPhase=0;
const camera={position:[0,5,13],target:[0,1,0],forward:[0,0,-1],fov:Math.PI/3.15};
let pointerReleaseIntent=false,lastAbsoluteMouse=null;
function syncPointerCursor(){
 // Hide the cursor only while the browser actually owns the pointer.
 // In the fallback steering mode the visible cursor is the steering wheel.
 canvas.classList.toggle('pointer-locked',pointerLocked);document.body.classList.toggle('pointer-locked',pointerLocked);
}
function releaseCameraMouse(){
 pointerReleaseIntent=true;freeLookActive=false;orbitFallback=false;lastAbsoluteMouse=null;freeLookYaw=0;freeLookPitch=0;input.resetMouseSteer();
 if(document.pointerLockElement===canvas)document.exitPointerLock?.();
 pointerLocked=false;syncPointerCursor();
}
function exitFreeLook(){
 freeLookActive=false;lastAbsoluteMouse=null;freeLookYaw=0;freeLookPitch=0;input.resetMouseSteer();
 if(started&&!paused&&!ui.garageOpen&&!pointerLocked&&!orbitFallback)requestGamePointerLock();
}
function activatePointerFallback(){
 orbitFallback=true;lastAbsoluteMouse=null;syncPointerCursor();
}
function requestGamePointerLock(){
 if(!started||paused||ui.garageOpen)return;
 pointerReleaseIntent=false;lastAbsoluteMouse=null;
 // Enable mouse steering immediately. Some Firefox/WebKit builds reject or
 // silently ignore Pointer Lock; waiting for pointerlockerror left the mouse
 // listener gated off, making steering appear completely dead.
 activatePointerFallback();
 if(!canvas.requestPointerLock)return;
 try{
  const result=canvas.requestPointerLock({unadjustedMovement:false});
  if(result&&typeof result.catch==='function')result.catch(()=>activatePointerFallback());
 }catch{activatePointerFallback();}
 syncPointerCursor();
}
function requestCameraMouse(){
 freeLookActive=true;lastAbsoluteMouse=null;input.resetMouseSteer();
 // Tab is a user gesture: try to capture the pointer for unlimited free-look.
 // If it is denied, the ordinary visible-cursor delta fallback still works.
 if(!pointerLocked&&canvas.requestPointerLock){
  try{
   const result=canvas.requestPointerLock({unadjustedMovement:false});
   if(result&&typeof result.catch==='function')result.catch(()=>activatePointerFallback());
  }catch{activatePointerFallback();}
 }
}
document.addEventListener('pointerlockchange',()=>{
 pointerLocked=document.pointerLockElement===canvas;
 if(pointerLocked){orbitFallback=false;lastAbsoluteMouse=null;}
 else if(started&&!paused&&!ui.garageOpen&&!pointerReleaseIntent){activatePointerFallback();}
 else{orbitFallback=false;}
 pointerReleaseIntent=false;syncPointerCursor();
 if(!pointerLocked&&!orbitFallback&&freeLookActive)exitFreeLook();
});
document.addEventListener('pointerlockerror',()=>{if(started&&!paused&&!ui.garageOpen)activatePointerFallback();});
document.addEventListener('mousemove',event=>{
 if(!started||paused||ui.garageOpen)return;
 if(!pointerLocked&&!orbitFallback)activatePointerFallback();
 let dx=0,dy=0;
 if(pointerLocked){dx=event.movementX||0;dy=event.movementY||0;}
 else{
  dx=lastAbsoluteMouse?event.clientX-lastAbsoluteMouse.x:0;
  dy=lastAbsoluteMouse?event.clientY-lastAbsoluteMouse.y:0;
  lastAbsoluteMouse={x:event.clientX,y:event.clientY};
 }
 if(freeLookActive){
  const look=applyMouseLookDelta({cameraMode,orbitYaw,orbitPitch,freeLookYaw,freeLookPitch},dx,dy,input.getMouseSensitivityScale());
  orbitYaw=look.orbitYaw;orbitPitch=look.orbitPitch;freeLookYaw=look.freeLookYaw;freeLookPitch=look.freeLookPitch;
  return;
 }
 // Mouse movement changes a persistent steering-wheel angle. The angle is
 // smoothed, not auto-centred; moving the mouse back straightens the car.
 input.addMouseDelta(dx);
});
window.addEventListener('focus',()=>{if(started&&!paused&&!ui.garageOpen&&!pointerLocked)requestGamePointerLock();});
canvas.addEventListener('wheel',event=>{
 if(!started||paused||ui.garageOpen)return;
 if(cameraMode===0)orbitDistance=Math.max(5.2,Math.min(38,orbitDistance*Math.exp(event.deltaY*.00105)));
 else cameraFovOffset=Math.max(-.28,Math.min(.42,cameraFovOffset+event.deltaY*.00045));
 event.preventDefault();
},{passive:false});
window.addEventListener('blur',releaseCameraMouse);
let lastTime=performance.now(),frame=0;
let biomeSnapshot={};

function chooseCar(index){
 const spec=CARS[(index+CARS.length)%CARS.length],old=car;
 selectedSpec=spec;
 const next=copyVehicleState(new Car(spec,visualFor(gl,spec),old.x,old.z),old);
 car=next;ui.setCar(car);ui.toast(`${spec.name} · ГОТОВ К СТАРТУ`);
}
ui.setCar(car);
ui.onMapChange=(mapId)=>{if(world.setMap(mapId)){traffic.invalidate();vehicleCollisions.reset();if(startButton)startButton.disabled=true;const point=world.spawnPoint();car.x=point.x;car.z=point.z;car.y=point.y;car.yaw=point.yaw;car.vx=car.vz=car.forwardSpeed=car.sideSpeed=0;car.yawRate=car.collisionYawRate=0;car.resetDynamics?.();car.verticalVelocity=car.pitchVelocity=car.rollVelocity=0;car.pitch=car.roll=0;car.wheelCompression=[0,0,0,0];car._suspensionCompression=[0,0,0,0];car._suspensionInitialized=false;world.update(car.x,car.z,car.yaw,car.speedKmh);ui.toast(`КАРТА: ${world.map.name}`);}};
ui.onWeatherChange=(weatherId)=>{world.setWeather(weatherId);ui.toast(`ПОГОДА: ${WEATHER_TYPES.find(w=>w.id===weatherId)?.name||'ЯСНО'}`);};
ui.onConfirm=chooseCar;
ui.onClose=()=>{if(!started)return;paused=false;ui.hidePause();garageWasPause=false;requestGamePointerLock();};
ui.bindActions({
 onStart:()=>{started=true;paused=false;ui.hideWelcome();requestGamePointerLock();audio.start();audio.update(car,true);ui.toast('МЫШЬ: РУЛЕНИЕ · TAB: FREE LOOK');},
 onPause:()=>{togglePause();},
 onResume:()=>{paused=false;ui.hidePause();requestGamePointerLock();},
 onGarage:()=>{garageWasPause=paused;paused=true;releaseCameraMouse();ui.openGarage();syncPointerCursor();},
 onMenu:()=>{started=false;paused=false;traffic.invalidate();vehicleCollisions.reset();releaseCameraMouse();garageWasPause=false;ui.closeGarage();ui.hidePause();const point=world.spawnPoint();car.x=point.x;car.z=point.z;car.y=point.y;car.yaw=point.yaw;car.vx=car.vz=car.forwardSpeed=car.sideSpeed=0;car.yawRate=car.collisionYawRate=0;car.resetDynamics?.();car.speedKmh=0;car.wheelSpin=0;car.steer=0;car.pitch=car.roll=0;car.verticalVelocity=car.pitchVelocity=car.rollVelocity=0;car.wheelCompression=[0,0,0,0];car._suspensionCompression=[0,0,0,0];car._suspensionInitialized=false;car.nitro=100;orbitYaw=0;orbitPitch=.22;orbitDistance=12.5;ui.showWelcome();audio.update(car,false);ui.toast('ВОЗВРАЩЕНИЕ В ГЛАВНОЕ МЕНЮ');}
});

function togglePause(){
 if(!started)return;
 if(ui.garageOpen){ui.closeGarage();return;}
 paused=!paused;if(paused){ui.showPause();releaseCameraMouse();}else{ui.hidePause();requestGamePointerLock();}syncPointerCursor();
}
function swapCamera(){exitFreeLook();cameraMode=(cameraMode+1)%3;orbitYaw=0;freeLookYaw=0;freeLookPitch=0;cameraFovOffset=0;const labels=['КАМЕРА ПРЕСЛЕДОВАНИЯ · AUTO FOLLOW','КАМЕРА КОКПИТА · 1P','КАМЕРА КАПОТА'];ui.toast(labels[cameraMode]);}
function setWeather(){const order=WEATHER_TYPES.map(w=>w.id);world.setWeather(order[(order.indexOf(world.weather)+1)%order.length]);if(ui.refs.weatherSelect)ui.refs.weatherSelect.value=world.weather;ui.toast(`ПОГОДА: ${WEATHER_TYPES.find(w=>w.id===world.weather)?.name||'ЯСНО'}`);}
function updateCamera(dt){
 const f=[Math.sin(car.yaw),-Math.cos(car.yaw)],r=[Math.cos(car.yaw),Math.sin(car.yaw)],speed=car.speedKmh/3.6;
 let desired,target,lambda=6;
 cameraFeedbackPhase += Math.max(0,dt) * (8 + Math.min(speed,75) * 0.22);
 if(cameraMode===1){
  // Driver eye point, offset to the left to align with the individually modelled cockpit.
  const cockpit=car.visual.cockpit||{eye:[-.30,1.12,.12],look:[0,-.17,-32],fov:Math.PI/2.55};
  desired=[car.x+f[0]*cockpit.eye[2]+r[0]*cockpit.eye[0],car.y+cockpit.eye[1],car.z+f[1]*cockpit.eye[2]+r[1]*cockpit.eye[0]];
  const lookF=[f[0]*Math.cos(freeLookYaw)+r[0]*Math.sin(freeLookYaw),f[1]*Math.cos(freeLookYaw)+r[1]*Math.sin(freeLookYaw)],lookDistance=Math.abs(cockpit.look[2]),lookCos=Math.cos(freeLookPitch);
  target=[desired[0]+lookF[0]*lookDistance*lookCos,desired[1]+cockpit.look[1]+Math.sin(freeLookPitch)*lookDistance,desired[2]+lookF[1]*lookDistance*lookCos];lambda=18;
 }else if(cameraMode===2){
  desired=[car.x+f[0]*1.40,car.y+1.34,car.z+f[1]*1.40];
  const lookF=[f[0]*Math.cos(freeLookYaw)+r[0]*Math.sin(freeLookYaw),f[1]*Math.cos(freeLookYaw)+r[1]*Math.sin(freeLookYaw)],lookCos=Math.cos(freeLookPitch);
  target=[desired[0]+lookF[0]*24*lookCos,desired[1]+Math.sin(freeLookPitch)*24-.79,desired[2]+lookF[1]*24*lookCos];lambda=12;
 }else{
  // Keep the user's free-look orbit when Tab is toggled off. Auto-damping
  // this angle spun the view back in the opposite direction immediately after
  // the toggle, which felt like horizontal mouse inversion. Camera mode switch
  // still resets the orbit explicitly in swapCamera().
  const orbitAngle=car.yaw+orbitYaw,of=[Math.sin(orbitAngle),-Math.cos(orbitAngle)],distance=orbitDistance+Math.min(speed*.012,2.8),horizontal=distance*Math.cos(orbitPitch);
  const height=1.35+Math.sin(orbitPitch)*distance+Math.min(speed*.012,.8);
  desired=[car.x-of[0]*horizontal,car.y+height,car.z-of[1]*horizontal];
  target=[car.x+of[0]*2.0,car.y+1.12,car.z+of[1]*2.0];lambda=6.8;
 }
 if(cameraMode===0){
  // Longitudinal acceleration gives the chase camera a small inertial lag.
  const accelerationLag=clamp(car.longitudinalG||0,-2.5,2.5)*.045;
  desired[0]-=f[0]*accelerationLag;desired[2]-=f[1]*accelerationLag;
  // Road vibration is deliberately subtle and only appears at sustained speed.
  const speedBlend=clamp((speed-30)/35,0,1),vibration=speedBlend*.016;
  desired[0]+=Math.sin(cameraFeedbackPhase)*vibration;
  desired[1]+=Math.cos(cameraFeedbackPhase*1.63)*vibration*.6;
 }
 const impactShake=Math.min(.13,car.collisionImpulse*.0022),shakeClock=performance.now()*.045;
 if(cameraMode!==1){desired[0]+=Math.sin(shakeClock)*impactShake;desired[1]+=Math.cos(shakeClock*1.31)*impactShake*.65;}
 if(cameraMode===1){
  camera.position[0]=desired[0];camera.position[1]=desired[1];camera.position[2]=desired[2];
  for(let i=0;i<3;i++)camera.target[i]=damp(camera.target[i],target[i],22,dt);
 }else{
  for(let i=0;i<3;i++){camera.position[i]=damp(camera.position[i],desired[i],lambda,dt);camera.target[i]=damp(camera.target[i],target[i],7,dt);}
 }
 camera.forward=[camera.target[0]-camera.position[0],camera.target[1]-camera.position[1],camera.target[2]-camera.position[2]];
 camera.fov=(cameraMode===1?(car.visual.cockpit?.fov||Math.PI/2.55):Math.PI/3.15)+cameraFovOffset+Math.min(speed/360,.10)+(car.boosting?.05:0)+impactShake*.22;
}


function frameLoop(now){
 if(webglContextLost){requestAnimationFrame(frameLoop);return;}
 const dt=Math.min(.04,(now-lastTime)/1000||.016);lastTime=now;frame++;
 if(input.consume('garage')){if(ui.garageOpen){ui.closeGarage();}else{garageWasPause=false;paused=true;releaseCameraMouse();ui.openGarage();syncPointerCursor();}}
 if(input.consume('freeLook')){if(freeLookActive)exitFreeLook();else if(started&&!paused&&!ui.garageOpen)requestCameraMouse();}
 if(input.consume('pause'))togglePause();
 if(input.consume('camera'))swapCamera();
 if(input.consume('reset')){const point=world.spawnPoint();car.x=point.x;car.z=point.z;car.y=point.y;car.yaw=point.yaw;car.vx=car.vz=car.forwardSpeed=car.sideSpeed=0;car.yawRate=car.collisionYawRate=0;car.resetDynamics?.();car.verticalVelocity=car.pitchVelocity=car.rollVelocity=0;car.pitch=car.roll=0;car._suspensionCompression=[0,0,0,0];car._suspensionInitialized=false;vehicleCollisions.reset();car.nitro=100;ui.toast('ПОЗИЦИЯ СБРОШЕНА');}
 if(input.consume('weather'))setWeather();
 input.decayMouseSteer(dt);const controls=input.read({includeMouse:!freeLookActive});
 // Free-look is a stable toggle: do not silently leave it after an idle timeout.
 // The previous timeout returned mouse deltas to steering without user input,
 // which felt like an axis inversion when the driver moved the mouse again.
 const simulating=started&&!paused&&!ui.garageOpen;
 const uploadBudget=getChunkUploadBudget(car.speedKmh,simulating,dt*1000);
 if(!simulating&&!paused){
  // Keep the selected showcase car parked while the player chooses a map or vehicle.
  // The world, sky and weather continue animating behind the menu.
  car.vx=car.vz=car.forwardSpeed=car.sideSpeed=0;car.yawRate=car.collisionYawRate=0;car.speedKmh=0;car.wheelSpin=0;car.steer=0;car.pitch=car.roll=0;car.boosting=false;car.resetDynamics?.();car.verticalVelocity=car.pitchVelocity=car.rollVelocity=0;car._suspensionCompression=[0,0,0,0];car._suspensionInitialized=false;
 }
 // Update time and weather first, then calculate one environment sample shared
 // by vehicle physics, AI traffic and every rendering pass in this frame.
 world.updateEnvironment(simulating?dt:paused?dt*.15:dt*.35);
 const environment=world.environment();
 if(simulating){car.update(dt,controls,world,environment);traffic.update(dt,car,world,environment);vehicleCollisions.resolve([car,...traffic.agents.map(agent=>agent.car)],dt,world);}
 updateCamera(dt);
 // Stream priority and stale-sector retention follow the actual camera view,
 // including Tab free-look, rather than the car body heading alone.
 const streamYaw=Math.atan2(camera.target[0]-camera.position[0],-(camera.target[2]-camera.position[2]));
 world.update(car.x,car.z,streamYaw,car.speedKmh,camera,canvas.clientWidth/Math.max(1,canvas.clientHeight));
 // Process only after the newest camera/frustum has been supplied to the stream manager.
 // This prevents uploading chunks that have already left the view and keeps eviction
 // decisions on exactly the same frame basis as the renderer.
 world.processUploads(uploadBudget.maxMeshes,uploadBudget.maxBytes);renderer.textureBank.processUploads(1);
 renderer.begin(camera,environment,dt,car);
 renderer.renderWorld(world,car);
 renderer.drawSky(camera,environment.sky);
 car.draw(renderer,now*.001,cameraMode===1);
 if(started&&!ui.garageOpen)traffic.draw(renderer,now*.001);
 effects.update(car,world,camera,dt);effects.draw(renderer);
 renderer.end();
 ui.update({car,biome:biomeSnapshot,world,chunkCount:world.chunks.size,dt});
 const loading=document.getElementById('loading-screen');if(loading){const caption=loading.querySelector('.loading-caption');if(caption)caption.textContent=`МИР ${Math.round(world.loadProgress*100)}% · ФОТОТЕКСТУРЫ ${renderer.textureBank.ready}/${renderer.textureBank.uniqueItems.length} · 3D-СЦЕНА АКТИВНА`;if(world.isReady){if(startButton)startButton.disabled=false;if(loadingFrames++>2)loading.classList.add('hidden');}else loadingFrames=0;}
 audio.update(car,started&&!paused&&!ui.garageOpen);
 requestAnimationFrame(frameLoop);
}
requestAnimationFrame(frameLoop);

window.addEventListener('beforeunload',()=>{input.dispose();traffic.dispose();vehicleCollisions.reset();effects.dispose();world.dispose();renderer.dispose();audio.dispose();});
window.addEventListener('error',e=>{console.error(e.error||e.message);const label=document.getElementById('world-status');if(label)label.textContent='ОШИБКА РЕНДЕРА';});
