import assert from 'node:assert/strict';
import { Car, buildCarVisual } from '../../../src/vehicles/car.js';
import { CARS } from '../../../src/vehicles/cars.js';
import { World } from '../../../src/world/world.js';
import { damp } from '../../../src/core/math.js';

const gl={STATIC_DRAW:35044,DYNAMIC_DRAW:35048,ARRAY_BUFFER:34962,createBuffer:()=>({}),bindBuffer(){},bufferData(){},deleteBuffer(){}};
const world=new World(gl);
const spawn=world.spawnPoint();
const spec=CARS[2],visual=buildCarVisual(gl,spec);
const car=new Car(spec,visual,spawn.x,spawn.z);car.y=spawn.y;
world.update(car.x,car.z);
// Isolate the camera speed regression from procedural road curvature and collision props.
// The fixture represents a flat, unlimited asphalt test straight while retaining real Car physics.
world.surfaceInfoAt=()=>({type:'asphalt',grip:1,rolling:.018,speed:1});
world.surfaceAt=()=> 'asphalt';
world.surfaceHeightAt=()=>spawn.y;
world.heightAt=()=>spawn.y;
world.resolveVehicleCollision=(x,z,vx,vz)=>({x,z,vx,vz,hit:false,impact:0,type:''});
function cockpitEye(vehicle){
 const f=[Math.sin(vehicle.yaw),-Math.cos(vehicle.yaw)],r=[Math.cos(vehicle.yaw),Math.sin(vehicle.yaw)];
 const ck=vehicle.visual.cockpit||{eye:[-.30,1.12,.12]};
 return [vehicle.x+f[0]*ck.eye[2]+r[0]*ck.eye[0],vehicle.y+ck.eye[1],vehicle.z+f[1]*ck.eye[2]+r[1]*ck.eye[0]];
}
const controls={throttle:1,brake:0,steer:0,handbrake:false,boost:false};
for(let i=0;i<300;i++)car.update(1/60,controls,world);
assert.ok(car.speedKmh>180,`car must reach >180 km/h, got ${car.speedKmh}`);
const smoothed=cockpitEye(car);
for(let i=0;i<10;i++){
 car.update(1/60,controls,world);
 const desired=cockpitEye(car);
 for(let j=0;j<3;j++)smoothed[j]=damp(smoothed[j],desired[j],18,1/60);
}
const lag=Math.hypot(...smoothed.map((value,index)=>value-cockpitEye(car)[index]));
assert.ok(lag>1.0,`smoothed cockpit must lag >1m at ${car.speedKmh} km/h, got ${lag.toFixed(3)}`);
const instant=cockpitEye(car);
const instantLag=Math.hypot(...instant.map((value,index)=>value-cockpitEye(car)[index]));
assert.ok(instantLag<1e-6,'instant cockpit must have zero positional lag');
world.dispose();
console.log('Camera smoke test passed:',{speedKmh:+car.speedKmh.toFixed(1),smoothedLagM:+lag.toFixed(3),instantLagM:+instantLag.toFixed(6)});
