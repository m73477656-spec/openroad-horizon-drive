import assert from 'node:assert/strict';
import { Input } from '../../../src/input/input.js';
import { applyMouseLookDelta } from '../../../src/input/mouse-look.js';
import { readFile } from 'node:fs/promises';

const previousWindow=globalThis.window,previousDocument=globalThis.document,previousStorage=globalThis.localStorage;
const listeners=new Map(),storage=new Map([['openroad.mouseSensitivity.v2','0.004']]);
globalThis.window={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
globalThis.document={querySelectorAll:()=>[]};
globalThis.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
try{
 const input=new Input();
 assert.equal(input.mouseSteerSensitivity,.004,'saved steering sensitivity must be restored');
 let prevented=false;
 input.onKeyDown({code:'Tab',repeat:false,preventDefault(){prevented=true;}});
 assert.equal(input.actions.freeLook,true,'Tab must activate the freeLook action');
 assert.equal(prevented,true,'Tab default focus traversal must be prevented');
 let repeatPrevented=false;input.onKeyDown({code:'Tab',repeat:true,preventDefault(){repeatPrevented=true;}});
 assert.equal(repeatPrevented,true,'repeated Tab keydown must also be prevented so focus cannot jump while free-look is active');
 let keyupPrevented=false;input.onKeyUp({code:'Tab',preventDefault(){keyupPrevented=true;}});
 assert.equal(keyupPrevented,true,'Tab keyup must not trigger browser focus traversal');
 assert.equal(input.consume('freeLook'),true,'freeLook action must be consumed once');
 assert.equal(input.actions.freeLook,false,'consume must clear the freeLook action');

 input.addMouseDelta(100);
 assert.equal(input.mouseSteerTarget,.4,'mouse delta must change the persistent steering target');
 for(let i=0;i<60;i++)input.decayMouseSteer(1/60);
 assert.ok(Math.abs(input.mouseSteer-.4)<.002,'steering angle must smoothly reach the mouse target');
 for(let i=0;i<120;i++)input.decayMouseSteer(1/60);
 assert.ok(Math.abs(input.mouseSteer-.4)<.002,'mouse steering must not auto-centre when the mouse stops moving');
 assert.ok(Math.abs(input.read().steer-.4)<.002,'mouse angle must remain active as steering input');
 assert.equal(input.read({includeMouse:false}).steer,0,'free-look must not leak mouse angle into steering');

 input.onKeyDown({code:'KeyD',repeat:false,preventDefault(){}});
 assert.equal(input.read().steer,1,'keyboard and mouse inputs must sum and clamp to +1');
 input.onKeyUp({code:'KeyD'});
 input.onKeyDown({code:'KeyA',repeat:false,preventDefault(){}});
 assert.ok(Math.abs(input.read().steer+.6)<.002,'keyboard and mouse inputs must combine algebraically');
 input.onKeyUp({code:'KeyA'});

 input.setMouseSteer(-.7);
 for(let i=0;i<30;i++)input.decayMouseSteer(1/60);
 assert.ok(Math.abs(input.read().steer+.7)<.003,'absolute steering updates must smoothly replace the target');
 input.resetMouseSteer();
 assert.equal(input.read().steer,0,'reset must clear current and target mouse steer');
 input.mouseSteer=.003;input.mouseSteerTarget=.003;
 assert.equal(input.read().steer,0,'small steering input must be suppressed by the deadzone');

 assert.equal(input.setMouseSteerSensitivity(.02),.012,'mouse sensitivity must clamp at its upper limit');
 assert.equal(storage.get('openroad.mouseSensitivity.v2'),'0.012','updated sensitivity must persist in localStorage');
 assert.equal(input.setMouseSteerSensitivity(.0001),.001,'mouse sensitivity must clamp at its lower limit');
 assert.equal(storage.get('openroad.mouseSensitivity.v2'),'0.001','lower sensitivity must persist in localStorage');
 assert.equal(input.setMouseSensitivityScale(2),2,'the UI scale must accept a 200% setting');
 assert.equal(input.mouseSteerSensitivity,.009,'the UI scale must also update steering sensitivity');
 assert.equal(storage.get('openroad.mouseSensitivity.v2'),'0.009','the shared sensitivity setting must persist');
 assert.equal(input.getMouseSensitivityScale(),2,'the saved sensitivity scale must be restored for the UI');
 input.onKeyDown({code:'MouseRight',button:2,repeat:false,preventDefault(){}});
 assert.deepEqual(input.actions,{garage:false,pause:false,camera:false,reset:false,weather:false,freeLook:false},'RMB input must not trigger any game action');
 const mainSource=await readFile(new URL('../../../src/app/main.js',import.meta.url),'utf8');
 const mouseLookSource=await readFile(new URL('../../../src/input/mouse-look.js',import.meta.url),'utf8');
 const cssSource=await readFile(new URL('../../../styles/main.css',import.meta.url),'utf8');
 const lockRequest=mainSource.slice(mainSource.indexOf('function requestGamePointerLock()'),mainSource.indexOf('function requestCameraMouse()'));
 assert.ok(lockRequest.includes('activatePointerFallback()'),'mouse fallback must be enabled immediately instead of waiting for pointerlockerror');
 assert.ok(mainSource.includes('Number.isFinite(event.movementX)')===false,'mouse fallback must not depend on movementX being present');
 assert.ok(mainSource.includes('lastAbsoluteMouse?event.clientX-lastAbsoluteMouse.x:0')&&mainSource.includes('input.addMouseDelta(dx)'),'absolute movement fallback must be integrated into persistent mouse steering');
 assert.ok(mainSource.includes('applyMouseLookDelta(')&&mainSource.includes('input.getMouseSensitivityScale()'),'Tab free-look must use the shared, configurable mouse-look mapping');
 assert.ok(mouseLookSource.includes('orbitYaw: (state.orbitYaw || 0) + dx * YAW_RATE')&&mouseLookSource.includes('freeLookYaw: clamp((state.freeLookYaw || 0) + dx * YAW_RATE'),'Tab free-look must rotate the view right for a rightward drag in chase, cockpit and hood modes' );
 const chaseUp=applyMouseLookDelta({cameraMode:0,orbitYaw:0,orbitPitch:.22,freeLookYaw:0,freeLookPitch:0},0,-20,1);
 const cockpitUp=applyMouseLookDelta({cameraMode:1,orbitYaw:0,orbitPitch:.22,freeLookYaw:0,freeLookPitch:0},0,-20,1);
 assert.ok(chaseUp.orbitPitch<.22&&cockpitUp.freeLookPitch>0,'moving the mouse upward must move the camera view upward in chase and free-look modes');
 assert.ok(mainSource.includes('input.read({includeMouse:!freeLookActive})'),'free look must isolate the mouse from steering');
 assert.ok(!mainSource.includes('freeLookIdle>=3'),'free-look must not silently time out and return mouse deltas to steering after 3 seconds of inactivity');
 assert.ok(cssSource.includes('.pointer-locked,body.pointer-locked,body.pointer-locked *{cursor:none!important}'),'cursor must be hidden only while Pointer Lock is actually active');
 input.dispose();
}finally{
 if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;
 if(previousDocument===undefined)delete globalThis.document;else globalThis.document=previousDocument;
 if(previousStorage===undefined)delete globalThis.localStorage;else globalThis.localStorage=previousStorage;
}
console.log('Cursor/mouse-steering smoke test passed: persistent wheel angle, smooth input, keyboard mixing, free-look isolation, shared sensitivity, screen-space camera orbit direction and fallback deltas');
