import { vehicleCollisionDimensions } from './car.js';

const EPSILON = 1e-7;
const POSITION_SLOP = 0.025;
const POSITION_CORRECTION = 0.82;
const RESTITUTION = 0.01;
const FRICTION = 1.50;
const MAX_SWEEP_STEPS = 12;

function forward(yaw) { return [Math.sin(yaw), -Math.cos(yaw)]; }
function right(yaw) { return [Math.cos(yaw), Math.sin(yaw)]; }
function dot(a,b) { return a[0]*b[0]+a[1]*b[1]; }
function cross2(a,b) { return a[1]*b[0]-a[0]*b[1]; }
function lerp(a,b,t) { return a+(b-a)*t; }
function angleDelta(a,b) { return Math.atan2(Math.sin(b-a),Math.cos(b-a)); }
function angleAt(a,b,t) { return a+angleDelta(a,b)*t; }
function clamp(v,min,max) { return Math.max(min,Math.min(max,v)); }

function stateOf(car) {
  return {x:car.x,z:car.z,y:car.y||0,yaw:car.yaw||0};
}
function stateAt(a,b,t) {
  return {x:lerp(a.x,b.x,t),z:lerp(a.z,b.z,t),y:lerp(a.y,b.y,t),yaw:angleAt(a.yaw,b.yaw,t)};
}
function footprint(car) {
  const d=vehicleCollisionDimensions(car.spec||{});
  return {
    halfWidth:(car.collisionWidth||d.width)*.5,
    halfLength:(car.collisionLength||d.length)*.5,
    height:car.collisionHeight||d.height,
  };
}
function projectionRadius(shape,yaw,axis) {
  const f=forward(yaw),r=right(yaw);
  return shape.halfLength*Math.abs(dot(f,axis))+shape.halfWidth*Math.abs(dot(r,axis));
}

// Separating-axis test for two oriented vehicle rectangles on the road plane.
// Returns the shallowest penetration axis, oriented from A toward B.
export function vehicleFootprintContact(a,sa,b,sb) {
  const da=footprint(a),db=footprint(b);
  if(Math.abs(sa.y-sb.y)>(da.height+db.height)*.5) return null;
  const delta=[sb.x-sa.x,sb.z-sa.z];
  const axes=[forward(sa.yaw),right(sa.yaw),forward(sb.yaw),right(sb.yaw)];
  let minOverlap=Infinity,bestAxis=null;
  for(const axis of axes){
    const overlap=projectionRadius(da,sa.yaw,axis)+projectionRadius(db,sb.yaw,axis)-Math.abs(dot(delta,axis));
    if(overlap<=EPSILON)return null;
    if(overlap<minOverlap){minOverlap=overlap;bestAxis=dot(delta,axis)>=0?axis:[-axis[0],-axis[1]];}
  }
  return {normal:bestAxis,penetration:minOverlap,shapeA:da,shapeB:db};
}

function supportRadius(shape,yaw,axis) {
  return projectionRadius(shape,yaw,axis);
}
function setVelocityFrame(car) {
  const f=forward(car.yaw||0),r=right(car.yaw||0);
  car.forwardSpeed=car.vx*f[0]+car.vz*f[1];
  car.sideSpeed=car.vx*r[0]+car.vz*r[1];
  car.speedKmh=Math.hypot(car.vx,car.vz)*3.6;
}

function pointVelocity(car,r) {
  const omega=(car.yawRate||0)+(car.collisionYawRate||0);
  return [(car.vx||0)+omega*r[1],(car.vz||0)-omega*r[0]];
}

function applyImpulse(car,r,impulse,invMass,invInertia) {
  car.vx=(car.vx||0)+impulse[0]*invMass;
  car.vz=(car.vz||0)+impulse[1]*invMass;
  car.collisionYawRate=(car.collisionYawRate||0)+cross2(r,impulse)*invInertia;
}

function applyContact(a,b,sa,sb,contact,dtRemaining) {
  const n=contact.normal;
  const invA=1/Math.max(1,a.spec?.mass||1500),invB=1/Math.max(1,b.spec?.mass||1500),invSum=invA+invB;
  const correction=Math.max(contact.penetration-POSITION_SLOP,0)*POSITION_CORRECTION/invSum;
  a.x-=n[0]*correction*invA;a.z-=n[1]*correction*invA;
  b.x+=n[0]*correction*invB;b.z+=n[1]*correction*invB;

  // Resolve the impulse at the estimated bumper contact point. Including the
  // rotational terms prevents a glancing hit from turning into endless sideways
  // skating, while also allowing the impact to rotate both chassis naturally.
  const ra= supportRadius(contact.shapeA,sa.yaw,n);
  const rb= supportRadius(contact.shapeB,sb.yaw,n);
  const px=(sa.x+n[0]*ra+sb.x-n[0]*rb)*.5;
  const pz=(sa.z+n[1]*ra+sb.z-n[1]*rb)*.5;
  const rA=[px-sa.x,pz-sa.z],rB=[px-sb.x,pz-sb.z];
  const inertiaA=Math.max(1,(a.spec?.mass||1500)*(contact.shapeA.halfLength**2+contact.shapeA.halfWidth**2)/3);
  const inertiaB=Math.max(1,(b.spec?.mass||1500)*(contact.shapeB.halfLength**2+contact.shapeB.halfWidth**2)/3);
  const invIA=1/inertiaA,invIB=1/inertiaB;

  const velocityBeforeA=pointVelocity(a,rA),velocityBeforeB=pointVelocity(b,rB);
  const relativeBefore=[velocityBeforeB[0]-velocityBeforeA[0],velocityBeforeB[1]-velocityBeforeA[1]];
  const normalSpeed=dot(relativeBefore,n);
  let normalImpulse=0;
  if(normalSpeed<0){
    const normalArmA=cross2(rA,n),normalArmB=cross2(rB,n);
    const normalMass=invSum+normalArmA*normalArmA*invIA+normalArmB*normalArmB*invIB;
    normalImpulse=-(1+RESTITUTION)*normalSpeed/normalMass;
    const normalVector=[n[0]*normalImpulse,n[1]*normalImpulse];
    applyImpulse(a,rA,[-normalVector[0],-normalVector[1]],invA,invIA);
    applyImpulse(b,rB,normalVector,invB,invIB);

    const tangent=[-n[1],n[0]];
    const velocityA=pointVelocity(a,rA),velocityB=pointVelocity(b,rB);
    const relativeAfter=[velocityB[0]-velocityA[0],velocityB[1]-velocityA[1]];
    const tangentSpeed=dot(relativeAfter,tangent);
    const tangentArmA=cross2(rA,tangent),tangentArmB=cross2(rB,tangent);
    const tangentMass=invSum+tangentArmA*tangentArmA*invIA+tangentArmB*tangentArmB*invIB;
    const tangentialDamping=clamp(.18+(-normalSpeed)*.10,.18,.62);
    const tangentImpulseLimit=Math.max(normalImpulse*FRICTION,tangentMass*Math.abs(tangentSpeed)*tangentialDamping);
    const tangentImpulse=clamp(-tangentSpeed/tangentMass,-tangentImpulseLimit,tangentImpulseLimit);
    const tangentVector=[tangent[0]*tangentImpulse,tangent[1]*tangentImpulse];
    applyImpulse(a,rA,[-tangentVector[0],-tangentVector[1]],invA,invIA);
    applyImpulse(b,rB,tangentVector,invB,invIB);
  }

  const impact=Math.max(0,-normalSpeed);
  if(impact>.15){
    for(const car of [a,b]){
      car.collisionImpulse=Math.max(car.collisionImpulse||0,impact);
      car.collisionTimer=.24;
    }
  }

  // Re-integrate only the remainder of this frame from the first swept contact.
  if(dtRemaining>0){
    a.x+=a.vx*dtRemaining;a.z+=a.vz*dtRemaining;
    b.x+=b.vx*dtRemaining;b.z+=b.vz*dtRemaining;
    a.yaw=(a.yaw||0)+(a.collisionYawRate||0)*dtRemaining;
    b.yaw=(b.yaw||0)+(b.collisionYawRate||0)*dtRemaining;
  }
  setVelocityFrame(a);setVelocityFrame(b);
}
export class VehicleCollisionSystem {
  constructor({maxSweepDistance=.65,maxSweepSteps=MAX_SWEEP_STEPS}={}) {
    this.maxSweepDistance=maxSweepDistance;
    this.maxSweepSteps=maxSweepSteps;
    this.previous=new WeakMap();
    this.lastStats={pairsTested:0,contacts:0,sweepSteps:0};
  }

  resolve(cars,dt=0,world=null) {
    const active=(cars||[]).filter(car=>car&&Number.isFinite(car.x)&&Number.isFinite(car.z)&&car.spec);
    const current=new Map(active.map(car=>[car,stateOf(car)]));
    let pairsTested=0,contacts=0,sweepSteps=0;
    dt=Math.max(0,Math.min(.04,dt||0));

    // At most 25 cars are active today (300 pairs), so deterministic pair
    // iteration is cheaper and simpler than maintaining another spatial index.
    for(let i=0;i<active.length;i++)for(let j=i+1;j<active.length;j++){
      const a=active[i],b=active[j],endA=current.get(a),endB=current.get(b);
      const startA=this.previous.get(a)||endA,startB=this.previous.get(b)||endB;
      const travel=Math.max(Math.hypot(endA.x-startA.x,endA.z-startA.z),Math.hypot(endB.x-startB.x,endB.z-startB.z));
      const steps=clamp(Math.ceil(travel/this.maxSweepDistance),1,this.maxSweepSteps);
      sweepSteps+=steps;pairsTested++;
      let hit=null,hitA=null,hitB=null,hitT=1;
      for(let step=0;step<=steps;step++){
        const t=step/steps,sa=stateAt(startA,endA,t),sb=stateAt(startB,endB,t);
        const contact=vehicleFootprintContact(a,sa,b,sb);
        if(contact){hit=contact;hitA=sa;hitB=sb;hitT=t;break;}
      }
      if(!hit)continue;
      a.x=hitA.x;a.z=hitA.z;a.y=hitA.y;a.yaw=hitA.yaw;
      b.x=hitB.x;b.z=hitB.z;b.y=hitB.y;b.yaw=hitB.yaw;
      applyContact(a,b,hitA,hitB,hit,dt*(1-hitT));
      current.set(a,stateOf(a));current.set(b,stateOf(b));
      contacts++;
    }
    // Dynamic impulses can push a vehicle into a static prop. Re-run the existing
    // world solver after pair contacts so both collision systems remain compatible.
    for(const car of active){
      if(world?.resolveVehicleCollision){
        const staticHit=world.resolveVehicleCollision(car.x,car.z,car.vx||0,car.vz||0,1.72);
        if(staticHit?.hit){
          car.x=staticHit.x;car.z=staticHit.z;car.vx=staticHit.vx;car.vz=staticHit.vz;
          car.collisionImpulse=Math.max(car.collisionImpulse||0,staticHit.impact||0);
          car.collisionTimer=.22;setVelocityFrame(car);
        }
      }
      this.previous.set(car,stateOf(car));
    }
    this.lastStats={pairsTested,contacts,sweepSteps};
    return this.lastStats;
  }

  forget(car) { if(car)this.previous.delete?.(car); }
  reset() { this.previous=new WeakMap();this.lastStats={pairsTested:0,contacts:0,sweepSteps:0}; }
}
