import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { applyMouseLookDelta } from '../../../src/input/mouse-look.js';

const base={cameraMode:0,orbitYaw:0,orbitPitch:.22,freeLookYaw:0,freeLookPitch:0};
const chase=applyMouseLookDelta(base,100,0,1);
assert.ok(chase.orbitYaw>0,'rightward mouse movement must rotate the chase view direction to the right');
const chaseCameraX=-Math.sin(chase.orbitYaw)*12.5;
const chaseLookRightX=Math.sin(chase.orbitYaw)*2;
assert.ok(chaseCameraX<0,'orbiting the chase view to the right must place the camera on the car left side');
assert.ok(chaseLookRightX>0,'the chase camera target must move to the car right side');
// Turning Tab off must not auto-damp the stored orbit back in the opposite
// direction. The selected orbit remains the same until the player moves it.
const mainSource=await readFile(new URL('../../../src/app/main.js',import.meta.url),'utf8');
assert.ok(!mainSource.includes('orbitYaw=damp(orbitYaw,0'), 'exiting Tab free-look must not counter-rotate the chase camera');
const cockpit=applyMouseLookDelta({...base,cameraMode:1},100,0,1);
assert.ok(cockpit.freeLookYaw>0,'rightward mouse movement must look right in cockpit view');
const hood=applyMouseLookDelta({...base,cameraMode:2},100,0,1);
assert.ok(hood.freeLookYaw>0,'rightward mouse movement must look right in hood view');
const double=applyMouseLookDelta(base,100,40,2);
const normal=applyMouseLookDelta(base,100,40,1);
assert.ok(Math.abs(double.orbitYaw)>Math.abs(normal.orbitYaw),'200% sensitivity must increase horizontal camera response');
assert.ok(Math.abs(double.orbitYaw/normal.orbitYaw-2)<1e-9,'200% sensitivity must double horizontal camera response');
assert.ok(double.orbitPitch>normal.orbitPitch,'higher sensitivity must increase vertical camera response');
const cockpitDown=applyMouseLookDelta({...base,cameraMode:1},0,100,1);
assert.ok(cockpitDown.freeLookPitch<0,'moving the mouse down must look down in cockpit view');
const chaseDown=applyMouseLookDelta(base,0,100,1);
assert.ok(chaseDown.orbitPitch>base.orbitPitch,'moving the mouse down must look down in chase view');
const chaseUp=applyMouseLookDelta(base,0,-100,1);
assert.ok(chaseUp.orbitPitch<base.orbitPitch,'moving the mouse up must look up in chase view');
const capped=applyMouseLookDelta({...base,cameraMode:1,freeLookYaw:Math.PI/2},1000,0,1);
assert.equal(capped.freeLookYaw,Math.PI/2,'cockpit free look must retain its yaw limit');
console.log('Mouse-look smoke test passed:',{cameras:3,horizontalDirectionConsistent:true,sensitivityScaling:true,verticalDirectionConsistent:true,tabExitKeepsOrbit:true,limitsPreserved:true});
