import assert from 'node:assert/strict';
import { VehicleCollisionSystem, vehicleFootprintContact } from '../../../src/vehicles/vehicle-collision-system.js';

function car(x,z,yaw=0,mass=1500,design='coupe'){
  return {x,z,y:0,yaw,vx:0,vz:0,forwardSpeed:0,sideSpeed:0,speedKmh:0,collisionYawRate:0,
    spec:{mass,design,bodyVariant:0},collisionImpulse:0,collisionTimer:0};
}
const system=new VehicleCollisionSystem();
const a=car(0,0),b=car(0,-4.2);
assert.ok(vehicleFootprintContact(a,{x:a.x,z:a.z,y:0,yaw:a.yaw},b,{x:b.x,z:b.z,y:0,yaw:b.yaw}),'overlapping aligned footprints should contact');
assert.equal(vehicleFootprintContact(a,{x:0,z:0,y:0,yaw:0},car(4,0),{x:4,z:0,y:0,yaw:0}),null,'separated vehicles should not contact');
assert.equal(vehicleFootprintContact(a,{x:0,z:0,y:0,yaw:0},car(0,-4.2),{x:0,z:-4.2,y:5,yaw:0}),null,'vehicles on vertically separated road levels should not contact');

const headA=car(0,0,0,1200),headB=car(0,-4.2,Math.PI,1800);
headA.vz=-20;headB.vz=12;
const momentumBefore=headA.spec.mass*headA.vz+headB.spec.mass*headB.vz;
const stats=system.resolve([headA,headB],1/60);
assert.equal(stats.contacts,1,'head-on impact should be detected');
assert.ok(headA.collisionImpulse>0&&headB.collisionImpulse>0,'both cars should receive impact feedback');
assert.ok(headA.vz> -20&&headB.vz<12,'normal collision impulse should reduce closing speed');
assert.ok(headA.vz-headB.vz>0&&headA.vz-headB.vz<1.6,
  'head-on impacts must dissipate most closing speed instead of producing a visible rebound');
const momentumAfter=headA.spec.mass*headA.vz+headB.spec.mass*headB.vz;
assert.ok(Math.abs(momentumAfter-momentumBefore)<1e-5,'normal impulse should conserve linear momentum');

// A glancing impact must transfer tangential impulse and spin up both chassis,
// rather than letting the vehicles skate past one another like ice.
const glancingA=car(0,0,0),glancingB=car(1.7,-2.8,0);
glancingA.vx=12;glancingA.vz=-8;
const glancingContact=vehicleFootprintContact(glancingA,{x:0,z:0,y:0,yaw:0},glancingB,{x:1.7,z:-2.8,y:0,yaw:0});
assert.ok(glancingContact,'offset vehicle footprints must produce a corner contact');
const tangent=[-glancingContact.normal[1],glancingContact.normal[0]];
const tangentBefore=(glancingB.vx-glancingA.vx)*tangent[0]+(glancingB.vz-glancingA.vz)*tangent[1];
const glancingSystem=new VehicleCollisionSystem();
const glancingStats=glancingSystem.resolve([glancingA,glancingB],1/60);
assert.equal(glancingStats.contacts,1,'glancing impact must be resolved');
assert.ok(Math.abs(glancingA.collisionYawRate)>0.05&&Math.abs(glancingB.collisionYawRate)>0.05,
  'off-centre contact must apply angular impulse to both vehicles');
const ra=glancingContact.shapeA.halfWidth,rb=glancingContact.shapeB.halfWidth;
const px=(0+glancingContact.normal[0]*ra+1.7-glancingContact.normal[0]*rb)*.5;
const pz=(0+glancingContact.normal[1]*ra-2.8-glancingContact.normal[1]*rb)*.5;
const rA=[px-glancingA.x,pz-glancingA.z],rB=[px-glancingB.x,pz-glancingB.z];
const pointA=[glancingA.vx+glancingA.collisionYawRate*rA[1],glancingA.vz-glancingA.collisionYawRate*rA[0]];
const pointB=[glancingB.vx+glancingB.collisionYawRate*rB[1],glancingB.vz-glancingB.collisionYawRate*rB[0]];
const tangentAfter=(pointB[0]-pointA[0])*tangent[0]+(pointB[1]-pointA[1])*tangent[1];
assert.ok(Math.abs(tangentAfter)<Math.abs(tangentBefore)*0.25,
  'contact friction must remove most tangential slip at the bumper contact point');

const sideA=car(0,0,0),sideB=car(1.4,0,0);
const sideStats=system.resolve([sideA,sideB],1/60);
assert.equal(sideStats.contacts,1,'side-by-side overlap should be separated');
assert.ok(Math.abs(sideA.x-sideB.x)>1.4,'penetration correction should separate the vehicles');

const highA=car(0,0,0),highB=car(0,-10,0);
highA.vz=-100;highB.vz=100;
const sweep=new VehicleCollisionSystem({maxSweepDistance:.5,maxSweepSteps:16});
sweep.resolve([highA,highB],1/30);
highA.z=-10;highB.z=0;
const swept=sweep.resolve([highA,highB],1/30);
assert.ok(swept.contacts>0,'swept checks should catch vehicles crossing between frame endpoints');

const wallCar=car(0,0);
const wallSystem=new VehicleCollisionSystem();
wallSystem.resolve([wallCar],1/60,{resolveVehicleCollision:()=>({x:-2,z:0,vx:0,vz:0,hit:true,impact:4})});
assert.equal(wallCar.x,-2,'static world contacts should be reconciled after dynamic vehicle contacts');

const traffic=Array.from({length:24},(_,i)=>car(i*8,100,0));
const player=car(0,0);
const budget=new VehicleCollisionSystem().resolve([player,...traffic],1/60);
assert.equal(budget.pairsTested,300,'25 active vehicles should require exactly 300 broadphase pair checks');
console.log('Vehicle collision tests passed:',{headOnContacts:stats.contacts,sideContacts:sideStats.contacts,sweptContacts:swept.contacts,maxPairs:budget.pairsTested});
