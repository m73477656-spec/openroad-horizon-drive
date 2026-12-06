import { MeshBuilder, deleteMesh } from '../rendering/mesh.js';
import { hash2 } from '../core/math.js';

const EFFECTS_BUFFER_MIN_FLOATS=32768;

export class Effects {
 constructor(gl){this.gl=gl;this.mesh=null;this.clock=0;this.builder=new MeshBuilder();this.typedArrays=null;}
 update(car,world,camera,dt){
  this.clock+=dt;const weather=world.weather,wind=weather==='storm'?1.8:weather==='blizzard'?1.5:weather==='dust'?1.25:.35,b=this.builder;b.positions.length=0;b.normals.length=0;b.colors.length=0;b.uvs.length=0;
  if(weather==='rain'||weather==='storm'){
   const count=weather==='storm'?280:185;
   for(let i=0;i<count;i++){
    const rx=hash2(i,Math.floor(this.clock*5),13)*48-24,rz=hash2(i,Math.floor(this.clock*5),27)*48-24;
    const x=car.x+rx,z=car.z+rz,y=5+hash2(i,Math.floor(this.clock*8),2)*17,driftX=(car.vx+wind*5)*.055,driftZ=(car.vz+wind*3)*.055;
    const col=weather==='storm'?[.40,.54,.65]:[.53,.69,.78];b.tri([x,y,z],[x+.045,y-.9,z],[x+driftX,y-.9,z+driftZ],col);
   }
  } else if(weather==='snow'||weather==='blizzard'){
   const count=weather==='blizzard'?250:145;
   for(let i=0;i<count;i++){
    const phase=Math.floor(this.clock*2),rx=hash2(i,phase,31)*44-22,rz=hash2(i,phase,32)*44-22;
    const x=car.x+rx+Math.sin(this.clock*1.3+i)*.42*wind,z=car.z+rz,y=2+hash2(i,Math.floor(this.clock*1.3),33)*14;
    const s=.035+hash2(i,4,9)*.055,col=[.82,.88,.91];b.quad([x-s,y,z],[x,y+s,z],[x+s,y,z],[x,y-s,z],col);
   }
  } else if(weather==='dust'){
   for(let i=0;i<90;i++){
    const phase=Math.floor(this.clock*1.4),rx=hash2(i,phase,51)*50-25,rz=hash2(i,phase,52)*50-25;
    const x=car.x+rx+Math.sin(this.clock+i)*wind,z=car.z+rz+Math.cos(this.clock*.7+i)*wind,y=.4+hash2(i,phase,53)*3;
    const radius=.08+hash2(i,2,17)*.18;b.sphere(x,y,z,radius,[.55,.39,.25],5,3);
   }
  }
  if(car.surface!=='asphalt'&&car.surface!=='shoulder'&&car.speedKmh>26){
   const back=[-Math.sin(car.yaw),Math.cos(car.yaw)],right=[Math.cos(car.yaw),Math.sin(car.yaw)];
   for(let i=0;i<18;i++){
    const t=i/18,side=(i%2?1:-1)*(.6+hash2(i,this.clock,19)*.55),x=car.x+back[0]*(1.8+t*2.8)+right[0]*side,z=car.z+back[1]*(1.8+t*2.8)+right[1]*side,y=car.y+.16+t*.55;
    const radius=.08+t*.17,col=weather==='dust'?[.54,.37,.22]:[.43,.34,.24];b.sphere(x,y,z,radius,col,5,3);
   }
  }
  if(car.boosting){
   for(const side of [-1,1]){const x=car.x+Math.cos(car.yaw)*side*.52,z=car.z+Math.sin(car.yaw)*side*.52+Math.cos(car.yaw)*2.3,y=car.y+.42;const col=[.2,.66,1];
    b.tri([x-.10,y,z],[x+.10,y,z],[x,y-.04,z+2.3],col);b.tri([x-.06,y-.02,z+.1],[x+.06,y-.02,z+.1],[x,y-.02,z+1.35],[.6,.85,1]);}
  }
  if(!this.mesh){
   this.mesh=b.toMesh(this.gl,this.gl.DYNAMIC_DRAW,{compactColors:false});
   const capacity=Math.max(EFFECTS_BUFFER_MIN_FLOATS,2**Math.ceil(Math.log2(Math.max(1,b.positions.length))));
   this.typedArrays={positions:new Float32Array(capacity),normals:new Float32Array(capacity),colors:new Float32Array(capacity)};
  }else{
   const gl=this.gl,required=b.positions.length;
   if(!this.typedArrays||this.typedArrays.positions.length<required){
    const capacity=Math.max(256,2**Math.ceil(Math.log2(Math.max(1,required))));
    this.typedArrays={positions:new Float32Array(capacity),normals:new Float32Array(capacity),colors:new Float32Array(capacity)};
   }
   const arrays=this.typedArrays;arrays.positions.set(b.positions);arrays.normals.set(b.normals);arrays.colors.set(b.colors);
   // Reuse the same typed-array backing stores on every frame. Draw count limits
   // the visible prefix, so spare capacity does not alter geometry or quality.
   gl.bindBuffer(gl.ARRAY_BUFFER,this.mesh.position);gl.bufferData(gl.ARRAY_BUFFER,arrays.positions,gl.DYNAMIC_DRAW);
   gl.bindBuffer(gl.ARRAY_BUFFER,this.mesh.normal);gl.bufferData(gl.ARRAY_BUFFER,arrays.normals,gl.DYNAMIC_DRAW);
   gl.bindBuffer(gl.ARRAY_BUFFER,this.mesh.color);gl.bufferData(gl.ARRAY_BUFFER,arrays.colors,gl.DYNAMIC_DRAW);this.mesh.count=b.positions.length/3;
  }
 }
 draw(renderer){if(this.mesh)renderer.drawMesh(this.mesh,undefined,{depthWrite:false,alpha:.38});}
 dispose(){if(this.mesh)deleteMesh(this.gl,this.mesh);}
}
