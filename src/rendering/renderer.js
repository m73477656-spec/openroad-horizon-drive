import { clamp, mat4Identity, mat4Multiply, mat4Perspective, mat4LookAt, mat4Translate, mat4RotateX, mat4RotateY, mat4RotateZ, mat4Scale } from '../core/math.js';
import { TextureBank } from './textures.js';
import { isTerrainChunkInView, isSphereInView } from '../core/view-culling.js';

const VERTEX=`#version 300 es
in vec3 aPosition; in vec3 aNormal; in vec3 aColor; in vec2 aUV; in vec4 aMaterial;
uniform mat4 uModel; uniform mat4 uViewProjection; uniform mat4 uLightViewProjection;
out vec3 vNormal; out vec3 vColor; out vec3 vWorld; out vec4 vShadowCoord; out float vHeight; out vec2 vUV; out vec4 vMaterial;
void main(){ vec4 world=uModel*vec4(aPosition,1.0); vWorld=world.xyz; vNormal=normalize(mat3(uModel)*aNormal); vColor=aColor; vHeight=world.y; vUV=aUV; vMaterial=aMaterial; vShadowCoord=uLightViewProjection*world; gl_Position=uViewProjection*world; }`;
const FRAGMENT=`#version 300 es
precision highp float;
precision highp sampler2D;
precision highp sampler2DShadow;
in vec3 vNormal; in vec3 vColor; in vec3 vWorld; in vec4 vShadowCoord; in float vHeight; in vec2 vUV; in vec4 vMaterial;
uniform vec3 uLightDirection; uniform vec3 uCamera; uniform vec3 uFogColor;
uniform float uFogNear; uniform float uFogFar; uniform float uSunPower; uniform float uTime; uniform float uWetness;
uniform sampler2DShadow uShadowMap; uniform float uShadowStrength; uniform vec3 uCarPosition; uniform vec3 uCarForward; uniform float uHeadlightPower;
uniform sampler2D uAlbedoMap; uniform sampler2D uCloudTexture; uniform sampler2D uTerrainGrassMap; uniform sampler2D uTerrainForestMap; uniform sampler2D uTerrainSandMap; uniform sampler2D uTerrainRockMap; uniform sampler2D uTerrainCoastMap; uniform float uTextureScale; uniform float uTextureBlend; uniform float uTerrainMode; uniform float uCloudShadow; uniform float uAlpha;
out vec4 outColor;
float shadowPCF(vec3 N,vec3 L){
 vec3 q=vShadowCoord.xyz/vShadowCoord.w; q=q*.5+.5;
 if(q.z>1.0||q.x<0.0||q.x>1.0||q.y<0.0||q.y>1.0)return 1.0;
 float bias=max(.00045,.0018*(1.0-max(dot(N,L),0.0))); vec2 texel=1.0/vec2(textureSize(uShadowMap,0)); float sum=0.0;
 // Four bilinear comparison taps approximate a soft 3x3 PCF kernel with
 // half the texture traffic and stable filtering on integrated GPUs.
 vec2 halfTexel=texel*.5;
 sum+=texture(uShadowMap,vec3(q.xy+vec2(-halfTexel.x,-halfTexel.y),q.z-bias));
 sum+=texture(uShadowMap,vec3(q.xy+vec2( halfTexel.x,-halfTexel.y),q.z-bias));
 sum+=texture(uShadowMap,vec3(q.xy+vec2(-halfTexel.x, halfTexel.y),q.z-bias));
 sum+=texture(uShadowMap,vec3(q.xy+vec2( halfTexel.x, halfTexel.y),q.z-bias));
 return mix(1.0,sum*.25,uShadowStrength);
}
void main(){
 vec3 N=normalize(vNormal); vec3 L=normalize(-uLightDirection); vec3 V=normalize(uCamera-vWorld); vec3 H=normalize(L+V);
 float ndl=max(dot(N,L),0.0),roughness=mix(.82,.27,uWetness);
 float specPower=mix(10.0,112.0,1.0-roughness); float spec=pow(max(dot(N,H),0.0),specPower)*mix(.055,.72,uWetness);
 float wrap=max(0.0,(dot(N,L)+.32)/1.32); float shadow=shadowPCF(N,L);
 vec3 base=vColor;
 if(uTerrainMode>.5){
  vec4 weights=clamp(vMaterial,0.0,1.0);float coastWeight=clamp(1.0-dot(weights,vec4(1.0)),0.0,1.0);
  vec3 photo=vec3(0.0);float photoBlend=0.0,totalWeight=0.0;
  if(weights.x>.0001){photo+=texture(uTerrainGrassMap,vUV*.055).rgb*weights.x;photoBlend+=.58*weights.x;totalWeight+=weights.x;}
  if(weights.y>.0001){photo+=texture(uTerrainForestMap,vUV*.075).rgb*weights.y;photoBlend+=.78*weights.y;totalWeight+=weights.y;}
  if(weights.z>.0001){photo+=texture(uTerrainSandMap,vUV*.085).rgb*weights.z;photoBlend+=.82*weights.z;totalWeight+=weights.z;}
  if(weights.w>.0001){photo+=texture(uTerrainRockMap,vUV*.105).rgb*weights.w;photoBlend+=.84*weights.w;totalWeight+=weights.w;}
  if(coastWeight>.0001){photo+=texture(uTerrainCoastMap,vUV*.065).rgb*coastWeight;photoBlend+=.82*coastWeight;totalWeight+=coastWeight;}
  float invWeight=1.0/max(totalWeight,.0001);photo*=invWeight;photoBlend*=invWeight;
  float photoLum=max(dot(photo,vec3(.2126,.7152,.0722)),.045),baseLum=max(dot(base,vec3(.2126,.7152,.0722)),.035);
  base=mix(base,photo*(baseLum/photoLum),photoBlend);
  float photoMicrocontrast=clamp((photo.g-photo.r)*.035,-.012,.012);base*=.994+photoMicrocontrast;
 }else if(uTextureBlend>.001){
  vec3 photo=texture(uAlbedoMap,vUV*uTextureScale).rgb;
  float photoLum=max(dot(photo,vec3(.2126,.7152,.0722)),.045);
  float baseLum=max(dot(base,vec3(.2126,.7152,.0722)),.035);
  vec3 materialPhoto=photo*(baseLum/photoLum);base=mix(base,materialPhoto,uTextureBlend);
  float photoMicrocontrast=clamp((photo.g-photo.r)*.035,-.012,.012);base*=.994+photoMicrocontrast;
 }
 float heightShade=clamp((vHeight+12.0)*.008,0.0,.11); base*=1.0-heightShade;
 float fresnel=pow(1.0-max(dot(N,V),0.0),5.0);
 vec3 ambient=base*(.22+.18*uSunPower);
 vec2 cloudShadowUv=fract(vWorld.xz*.00016+vec2(uTime*.000002,-uTime*.0000015));
 float cloudField=texture(uCloudTexture,cloudShadowUv).r;
 float cloudShade=mix(1.0,mix(.72,1.0,smoothstep(.43,.68,cloudField)),uCloudShadow*clamp(N.y,0.0,1.0));
 vec3 direct=base*(ndl*.92*uSunPower+wrap*.11)*shadow*cloudShade;
 vec3 lit=ambient+direct+vec3(spec*shadow)+vec3(.035,.055,.075)*fresnel*.35;
 // Forward-facing headlamp cone becomes visible in night, storm and dense fog presets.
 vec3 fromCar=vWorld-uCarPosition;float headDist=length(fromCar);float headCone=dot(normalize(fromCar+vec3(.0001)),normalize(uCarForward));
 float headBeam=smoothstep(.80,.94,headCone)*exp(-headDist*.018)*uHeadlightPower;
 lit+=base*vec3(1.0,.86,.66)*headBeam*(.72+max(N.y,0.0)*.32);
 // Subtle wet-road sheen and stronger grazing-angle response.
 float wetSheen=pow(1.0-max(dot(N,H),0.0),3.0)*uWetness*.13;lit+=vec3(.24,.31,.36)*wetSheen;
 float dist=length(uCamera-vWorld);float fog=smoothstep(uFogNear,uFogFar,dist);lit=mix(lit,uFogColor,fog);
 // Filmic-ish tonemap and restrained contrast preserve detail in highlights.
 lit=lit/(vec3(1.0)+lit*.24);lit=pow(max(lit,vec3(0.0)),vec3(.94));
 outColor=vec4(lit,clamp(uAlpha,0.0,1.0));
}`;

const DEPTH_VERTEX=`#version 300 es
in vec3 aPosition; uniform mat4 uModel; uniform mat4 uLightViewProjection;
void main(){gl_Position=uLightViewProjection*uModel*vec4(aPosition,1.0);}`;
const DEPTH_FRAGMENT=`#version 300 es
precision highp float; void main(){}`;
const SKY_VERTEX=`#version 300 es
in vec2 aPosition; out vec2 vUv; void main(){vUv=aPosition*.5+.5;gl_Position=vec4(aPosition,1.0,1.0);}`;
const SKY_FRAGMENT=`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform vec3 uHorizon;uniform vec3 uZenith;uniform vec3 uCameraForward;uniform vec3 uCameraRight;uniform vec3 uCameraUp;uniform vec3 uCameraPosition;uniform vec3 uSunDirection;
uniform sampler2D uCloudTexture;
float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
uniform float uTanHalfFov;uniform float uAspect;uniform float uTime;uniform float uCloudCover;uniform float uLightning;uniform float uStorm;
out vec4 outColor;
void main(){
 vec2 ndc=vUv*2.0-1.0;
 vec3 ray=normalize(uCameraForward+uCameraRight*(ndc.x*uAspect*uTanHalfFov)+uCameraUp*(ndc.y*uTanHalfFov));
 float elevation=clamp(ray.y,-1.0,1.0),above=max(elevation,0.0);
 vec3 sunDir=normalize(uSunDirection);
 float sunCos=clamp(dot(ray,sunDir),-1.0,1.0);
 vec3 sunTint=mix(vec3(1.0,.56,.31),vec3(1.0,.94,.82),smoothstep(.08,.72,sunDir.y));
 // Physically-inspired atmospheric gradient and horizon scattering.
 float skyBlend=pow(clamp(above,0.0,1.0),.68);
 vec3 sky=mix(uHorizon,uZenith,skyBlend);
 float horizonHaze=exp(-abs(elevation)*13.0);
 vec3 hazeTint=mix(uHorizon,vec3(.78,.82,.86),.30);
 hazeTint=mix(hazeTint,sunTint,.15*pow(max(dot(normalize(vec3(ray.x,.08,ray.z)),sunDir),0.0),3.0));
 sky=mix(sky,hazeTint,horizonHaze*.22);
 float mie=pow(max(sunCos,0.0),42.0)*.12+pow(max(sunCos,0.0),180.0)*.07;
 float sunDisk=smoothstep(.9991,.99982,sunCos);
 sky+=sunTint*(mie+sunDisk*.92)*smoothstep(-.08,.06,sunDir.y);

 // Clouds live on an independent spherical sky dome. A tileable precomputed
 // weather texture avoids unstable horizon-plane projection and expensive
 // per-pixel FBM. Longitude wraps seamlessly; latitude is clamped at the poles.
 float longitude=atan(ray.x,-ray.z)*.159154943+.5;
 float latitude=asin(clamp(elevation,-1.0,1.0))*.318309886+.5;
 vec2 cloudUv=vec2(fract(longitude+uTime*.000010),clamp(latitude,.002,.998));
 vec4 cloudTex=texture(uCloudTexture,cloudUv);
 float density=cloudTex.r;
 float edgeDetail=cloudTex.g;
 float threshold=mix(.755,.475,clamp(uCloudCover,0.0,1.0));
 // Soft outer billows, eroded high-frequency edges and a denser inner body
 // produce layered cumulus silhouettes without procedural per-pixel FBM.
 float cloudBody=smoothstep(threshold-.095,threshold+.095,density+(edgeDetail-.5)*.095);
 float cloudCore=smoothstep(threshold+.015,threshold+.255,density);
 float edgeErosion=mix(.76,1.0,smoothstep(.10,.78,edgeDetail));
 float cloudMask=cloudBody*edgeErosion;
 float cloudBand=smoothstep(.006,.075,elevation)*(1.0-smoothstep(.62,.79,elevation));
 cloudMask*=cloudBand;
 float sunFacing=clamp(dot(normalize(vec3(ray.x,max(elevation,.12),ray.z)),sunDir)*.5+.5,0.0,1.0);
 float cloudTop=smoothstep(.08,.66,elevation);
 vec3 underside=mix(vec3(.48,.54,.61),vec3(.16,.19,.25),uStorm*.78);
 vec3 upper=mix(vec3(.94,.96,.98),sunTint*.99,sunFacing*.43);
 float volumeLight=clamp(.10+cloudTop*.38+sunFacing*.34+cloudCore*.25+(edgeDetail-.5)*.07,0.0,1.0);
 vec3 cloudColor=mix(underside,upper,volumeLight);
 float silverEdge=(1.0-smoothstep(.008,.105,abs(density-threshold)))*sunFacing;
 cloudColor+=sunTint*silverEdge*(.025+.16*cloudCore);
 cloudColor=mix(cloudColor,vec3(.22,.27,.33),uStorm*.32);
 cloudColor*=.985+edgeDetail*.045;
 sky=mix(sky,cloudColor,clamp(cloudMask*.985,0.0,.985));

 // The cirrus signal is packed into the same atlas sample as cumulus density.
 // This keeps a distinct high-altitude veil while avoiding another texture fetch.
 float cirrus=pow(smoothstep(.58,.90,cloudTex.b),2.25)*.19;
 cirrus*=smoothstep(.20,.43,elevation)*(1.0-uCloudCover*.58);
 sky+=vec3(.84,.88,.94)*cirrus;

 float stars=0.0;
 if(sunDir.y<-.02&&elevation>.035){
  float starUvY=asin(clamp(elevation,-1.0,1.0));
  stars=step(.9988,hash21(floor(vec2(longitude,starUvY)*vec2(1800.0,900.0))))*smoothstep(.02,.23,-sunDir.y);
 }
 sky+=vec3(.63,.74,.96)*stars*.62;
 sky+=vec3(.64,.75,.90)*uLightning*.42;
 sky=sky/(vec3(1.0)+sky*.10);sky=pow(max(sky,vec3(0.0)),vec3(.98));
 outColor=vec4(sky,1.0);
}`;

function cloudNoiseGrid(width,height,seed){
 const data=new Float32Array(width*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const n=Math.sin((x+seed*17.13)*127.1+(y-seed*3.11)*311.7)*43758.5453123;
  data[y*width+x]=n-Math.floor(n);
 }
 return {width,height,data};
}
function sampleCloudGrid(grid,u,v){
 const x=((u%1)+1)%1*grid.width,y=Math.min(.999999,Math.max(0,v))*grid.height;
 const x0=Math.floor(x),y0=Math.floor(y),x1=(x0+1)%grid.width,y1=Math.min(grid.height-1,y0+1),fx=x-x0,fy=y-y0;
 const sx=fx*fx*(3-2*fx),sy=fy*fy*(3-2*fy),d=grid.data;
 const a=d[y0*grid.width+x0],b=d[y0*grid.width+x1],c=d[y1*grid.width+x0],e=d[y1*grid.width+x1];
 return (a+(b-a)*sx)+((c+(e-c)*sx)-(a+(b-a)*sx))*sy;
}
function uploadCloudImage(gl,texture,image){
 gl.bindTexture(gl.TEXTURE_2D,texture);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.generateMipmap(gl.TEXTURE_2D);
}
function createCloudTexture(gl,width=160,height=80,isDisposed=()=>false){
 const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,2,2,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([118,144,166,255,148,164,178,255,104,127,151,255,134,150,166,255]));
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.generateMipmap(gl.TEXTURE_2D);
 const embedded=globalThis.__OPENROAD_CLOUD_TEXTURE_URL__;
 if(embedded&&typeof Image!=='undefined'){
   const image=new Image();image.decoding='async';
   image.onload=()=>{if(!isDisposed())uploadCloudImage(gl,texture,image);};
   image.onerror=()=>console.warn('Cloud atlas could not be decoded; using compact procedural fallback.');
   image.src=embedded;
   return texture;
 }
 // Dev-server/source fallback is deliberately small; release index.html uses the
 // precomputed high-resolution cloud atlas and does no expensive startup FBM.
 const grids=[cloudNoiseGrid(10,5,3),cloudNoiseGrid(20,10,7),cloudNoiseGrid(40,20,13),cloudNoiseGrid(80,40,29)];
 const pixels=new Uint8Array(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const u=x/width,v=y/height,warp=(sampleCloudGrid(grids[0],u,v)-.5)*.035,wu=u+warp;
  const a=sampleCloudGrid(grids[1],wu,v),b=sampleCloudGrid(grids[2],wu,v),c=sampleCloudGrid(grids[3],wu,v),index=(y*width+x)*4;
  pixels[index]=Math.round(clamp(a*.58+b*.30+c*.12,0,1)*255);pixels[index+1]=Math.round(clamp(b*.58+c*.42,0,1)*255);pixels[index+2]=Math.round(c*.7+b*.3> .60?255:0);pixels[index+3]=255;
 }
 gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);gl.generateMipmap(gl.TEXTURE_2D);
 return texture;
}

function compile(gl,type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s;}
function program(gl,vs,fs){const p=gl.createProgram();gl.attachShader(p,compile(gl,gl.VERTEX_SHADER,vs));gl.attachShader(p,compile(gl,gl.FRAGMENT_SHADER,fs));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));return p;}
function set3(gl,loc,v){gl.uniform3f(loc,v[0],v[1],v[2]);}
const CHUNK_RADIUS=170,CHUNK_SIZE=240,CAMERA_NEAR=.25,CAMERA_FAR=3000;
// Building batches can extend far above their owning terrain sector. Their
// culling volume is therefore a 3D sphere, not the terrain pass' flat XZ disk.
const BUILDING_CULL_CENTER_Y=64;
const BUILDING_CULL_RADIUS=Math.hypot(CHUNK_SIZE*.5+22,CHUNK_SIZE*.5+22,78)+12;
// Static chunk meshes are already world-space material batches; share one immutable identity transform.
const IDENTITY_MODEL=mat4Identity();
function mat4Ortho(left,right,bottom,top,near,far){const lr=1/(left-right),bt=1/(bottom-top),nf=1/(near-far),m=new Float32Array(16);m[0]=-2*lr;m[5]=-2*bt;m[10]=2*nf;m[12]=(left+right)*lr;m[13]=(top+bottom)*bt;m[14]=(far+near)*nf;m[15]=1;return m;}
export class Renderer {
 constructor(canvas){
  this.canvas=canvas;this.gl=canvas.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'high-performance'});
  if(!this.gl)throw new Error('WebGL 2 не поддерживается этим браузером.');
  const gl=this.gl;this.program=program(gl,VERTEX,FRAGMENT);this.depthProgram=program(gl,DEPTH_VERTEX,DEPTH_FRAGMENT);this.skyProgram=program(gl,SKY_VERTEX,SKY_FRAGMENT);
  this.a={p:gl.getAttribLocation(this.program,'aPosition'),n:gl.getAttribLocation(this.program,'aNormal'),c:gl.getAttribLocation(this.program,'aColor'),uv:gl.getAttribLocation(this.program,'aUV'),material:gl.getAttribLocation(this.program,'aMaterial')};
  this.u={model:gl.getUniformLocation(this.program,'uModel'),vp:gl.getUniformLocation(this.program,'uViewProjection'),lightVP:gl.getUniformLocation(this.program,'uLightViewProjection'),shadowMap:gl.getUniformLocation(this.program,'uShadowMap'),shadowStrength:gl.getUniformLocation(this.program,'uShadowStrength'),carPosition:gl.getUniformLocation(this.program,'uCarPosition'),carForward:gl.getUniformLocation(this.program,'uCarForward'),headlightPower:gl.getUniformLocation(this.program,'uHeadlightPower'),light:gl.getUniformLocation(this.program,'uLightDirection'),camera:gl.getUniformLocation(this.program,'uCamera'),fog:gl.getUniformLocation(this.program,'uFogColor'),near:gl.getUniformLocation(this.program,'uFogNear'),far:gl.getUniformLocation(this.program,'uFogFar'),sun:gl.getUniformLocation(this.program,'uSunPower'),time:gl.getUniformLocation(this.program,'uTime'),wet:gl.getUniformLocation(this.program,'uWetness'),albedo:gl.getUniformLocation(this.program,'uAlbedoMap'),textureScale:gl.getUniformLocation(this.program,'uTextureScale'),textureBlend:gl.getUniformLocation(this.program,'uTextureBlend'),terrainMode:gl.getUniformLocation(this.program,'uTerrainMode'),terrainMaps:['uTerrainGrassMap','uTerrainForestMap','uTerrainSandMap','uTerrainRockMap','uTerrainCoastMap'].map(name=>gl.getUniformLocation(this.program,name)),cloudShadow:gl.getUniformLocation(this.program,'uCloudShadow'),cloudTexture:gl.getUniformLocation(this.program,'uCloudTexture'),alpha:gl.getUniformLocation(this.program,'uAlpha')};
  this.skyA=gl.getAttribLocation(this.skyProgram,'aPosition');this.skyU={horizon:gl.getUniformLocation(this.skyProgram,'uHorizon'),zenith:gl.getUniformLocation(this.skyProgram,'uZenith'),forward:gl.getUniformLocation(this.skyProgram,'uCameraForward'),right:gl.getUniformLocation(this.skyProgram,'uCameraRight'),up:gl.getUniformLocation(this.skyProgram,'uCameraUp'),cameraPosition:gl.getUniformLocation(this.skyProgram,'uCameraPosition'),sunDirection:gl.getUniformLocation(this.skyProgram,'uSunDirection'),tanHalfFov:gl.getUniformLocation(this.skyProgram,'uTanHalfFov'),aspect:gl.getUniformLocation(this.skyProgram,'uAspect'),time:gl.getUniformLocation(this.skyProgram,'uTime'),cloudCover:gl.getUniformLocation(this.skyProgram,'uCloudCover'),lightning:gl.getUniformLocation(this.skyProgram,'uLightning'),storm:gl.getUniformLocation(this.skyProgram,'uStorm'),cloudTexture:gl.getUniformLocation(this.skyProgram,'uCloudTexture')};
  this.disposed=false;this.skyBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.skyBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);this.cloudTexture=createCloudTexture(gl,160,80,()=>this.disposed);this.visibleChunkEntries=[];this.buildingChunkEntries=[];this.shadowChunkEntries=[];this.activeShadowStrength=0;
  this.projection=mat4Identity();this.view=mat4Identity();this.vp=mat4Identity();this.lightVP=mat4Identity();this.time=0;this.width=0;this.height=0;this.maxAnisotropy=1;const shadowParam=Number.parseInt(new URLSearchParams(globalThis.location?.search||'').get('shadow')||'',10);this.shadowSize=[512,1024,1536,2048].includes(shadowParam)?shadowParam:1536;this.shadowFrame=0;this.shadowReady=false;
  this.depthA=gl.getAttribLocation(this.depthProgram,'aPosition');this.depthU={model:gl.getUniformLocation(this.depthProgram,'uModel'),lightVP:gl.getUniformLocation(this.depthProgram,'uLightViewProjection')};
  this.shadowTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.shadowTexture);gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,this.shadowSize,this.shadowSize,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
  this.shadowFramebuffer=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,this.shadowFramebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,this.shadowTexture,0);gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);this.shadowSupported=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  this.textureBank=new TextureBank(gl);this.textureBank.load();
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.CULL_FACE);gl.clearColor(.28,.5,.67,1);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
 }
 resize(){const dpr=Math.min(devicePixelRatio||1,1.8),w=Math.max(1,Math.floor(this.canvas.clientWidth*dpr)),h=Math.max(1,Math.floor(this.canvas.clientHeight*dpr));if(w!==this.canvas.width||h!==this.canvas.height){this.canvas.width=w;this.canvas.height=h;this.gl.viewport(0,0,w,h);}this.width=w;this.height=h;this.projection=mat4Perspective(Math.PI/3.15,w/h,CAMERA_NEAR,CAMERA_FAR);}
 drawSky(camera,sky){
  if(!sky)return;const gl=this.gl;
  const forward=[camera.target[0]-camera.position[0],camera.target[1]-camera.position[1],camera.target[2]-camera.position[2]],fl=Math.hypot(...forward)||1;for(let i=0;i<3;i++)forward[i]/=fl;
  let right=[-forward[2],0,forward[0]],rl=Math.hypot(...right)||1;for(let i=0;i<3;i++)right[i]/=rl;
  const up=[right[1]*forward[2]-right[2]*forward[1],right[2]*forward[0]-right[0]*forward[2],right[0]*forward[1]-right[1]*forward[0]];
  // Draw at the far plane AFTER opaque geometry. LEQUAL fills only pixels
  // whose depth is still clear, so mountains/buildings reject sky fragments early.
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(false);gl.disable(gl.BLEND);gl.useProgram(this.skyProgram);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.cloudTexture);gl.uniform1i(this.skyU.cloudTexture,2);
  gl.bindBuffer(gl.ARRAY_BUFFER,this.skyBuffer);gl.enableVertexAttribArray(this.skyA);gl.vertexAttribPointer(this.skyA,2,gl.FLOAT,false,0,0);
  set3(gl,this.skyU.horizon,sky.horizon);set3(gl,this.skyU.zenith,sky.zenith);set3(gl,this.skyU.forward,forward);set3(gl,this.skyU.right,right);set3(gl,this.skyU.up,up);set3(gl,this.skyU.cameraPosition,camera.position);set3(gl,this.skyU.sunDirection,sky.sunDirection||[0,1,0]);
  gl.uniform1f(this.skyU.tanHalfFov,Math.tan((camera.fov||Math.PI/3.15)*.5));gl.uniform1f(this.skyU.aspect,this.width/Math.max(1,this.height));
  gl.uniform1f(this.skyU.time,this.time);gl.uniform1f(this.skyU.cloudCover,sky.cloudCover??.34);gl.uniform1f(this.skyU.lightning,sky.lightning??0);gl.uniform1f(this.skyU.storm,sky.storm??0);
  gl.drawArrays(gl.TRIANGLES,0,3);gl.depthMask(true);gl.enable(gl.BLEND);gl.activeTexture(gl.TEXTURE0);gl.useProgram(this.program);
 }

 drawMesh(mesh,model=IDENTITY_MODEL,opts={}){
  if(!mesh)return;const gl=this.gl;
  const bindAttributes=()=>{
   gl.bindBuffer(gl.ARRAY_BUFFER,mesh.position);gl.enableVertexAttribArray(this.a.p);gl.vertexAttribPointer(this.a.p,3,gl.FLOAT,false,0,0);
   gl.bindBuffer(gl.ARRAY_BUFFER,mesh.normal);gl.enableVertexAttribArray(this.a.n);gl.vertexAttribPointer(this.a.n,3,gl.FLOAT,false,0,0);
   gl.bindBuffer(gl.ARRAY_BUFFER,mesh.color);gl.enableVertexAttribArray(this.a.c);gl.vertexAttribPointer(this.a.c,3,mesh.colorNormalized?gl.UNSIGNED_BYTE:gl.FLOAT,mesh.colorNormalized===true,0,0);
   if(mesh.uv){gl.bindBuffer(gl.ARRAY_BUFFER,mesh.uv);gl.enableVertexAttribArray(this.a.uv);gl.vertexAttribPointer(this.a.uv,2,gl.FLOAT,false,0,0);}
   if(mesh.material){gl.bindBuffer(gl.ARRAY_BUFFER,mesh.material);gl.enableVertexAttribArray(this.a.material);gl.vertexAttribPointer(this.a.material,4,gl.FLOAT,false,0,0);}
   else gl.disableVertexAttribArray(this.a.material);
  };
  const canUseVao=typeof gl.createVertexArray==='function'&&typeof gl.bindVertexArray==='function';
  if(canUseVao&&mesh._rendererVaoProgram!==this.program){
   if(mesh._rendererVao)gl.deleteVertexArray?.(mesh._rendererVao);
   mesh._rendererVao=null;mesh._rendererVaoProgram=null;
  }
  if(canUseVao&&!mesh._rendererVao){
   const vao=gl.createVertexArray();
   if(vao){gl.bindVertexArray(vao);bindAttributes();gl.bindVertexArray(null);mesh._rendererVao=vao;mesh._rendererVaoProgram=this.program;}
  }
  if(mesh._rendererVao){gl.bindVertexArray(mesh._rendererVao);if(!mesh.material)gl.vertexAttrib4f?.(this.a.material,0,0,0,0);}
  else bindAttributes();
  gl.uniformMatrix4fv(this.u.model,false,model);
  const terrain=opts.terrain===true,material=opts.texture?this.textureBank.get(opts.texture):null;
  gl.uniform1f(this.u.terrainMode,terrain?1:0);gl.uniform1f(this.u.textureBlend,!terrain&&material?material.source.blend:0);gl.uniform1f(this.u.textureScale,material?material.source.scale:1);
  if(material){gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,material.texture);gl.uniform1i(this.u.albedo,1);}
  const alpha=opts.alpha??1;gl.uniform1f(this.u.alpha,alpha);const transparent=alpha<.999,skipShadow=opts.receiveShadow===false;
  if(skipShadow)gl.uniform1f(this.u.shadowStrength,0);
  // Every draw establishes its own depth/blend state. Previously blending was
  // left enabled globally and depth writes depended on whichever pass ran
  // immediately before this mesh. Opaque meshes (especially the player car)
  // now always write depth with blending disabled; only transparent effects
  // use alpha blending and a read-only depth buffer.
  const depthWrite=opts.depthWrite!==false&&!transparent;
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(depthWrite);
  if(transparent||opts.blend===true)gl.enable(gl.BLEND);else gl.disable(gl.BLEND);
  gl.drawArrays(gl.TRIANGLES,0,mesh.count);
  gl.depthMask(true);
  if(skipShadow)gl.uniform1f(this.u.shadowStrength,this.activeShadowStrength);
  if(mesh._rendererVao)gl.bindVertexArray(null);
 }

 begin(camera,environment,dt,car=null){const gl=this.gl;this.time+=dt;this.resize();if(camera.fov)this.projection=mat4Perspective(camera.fov,this.width/this.height,CAMERA_NEAR,CAMERA_FAR);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);this.view=mat4LookAt(camera.position,camera.target,[0,1,0]);this.vp=mat4Multiply(this.projection,this.view);this.currentSky=environment.sky;this.currentCamera=camera;this.currentFogFar=environment.fogFar||850;
  const sunVec=[-environment.lightDirection[0],-environment.lightDirection[1],-environment.lightDirection[2]],lightEye=[camera.position[0]+sunVec[0]*145,camera.position[1]+Math.max(.35,sunVec[1])*145,camera.position[2]+sunVec[2]*145];
  const lightView=mat4LookAt(lightEye,camera.position,[0,1,0]),lightProjection=mat4Ortho(-145,145,-145,145,.1,360),nextLightVP=mat4Multiply(lightProjection,lightView);
  // The depth map is refreshed every three frames. Keep its transform frozen
  // between refreshes; otherwise receiver coordinates drift while the stored
  // depth texture still contains the previous projection.
  if(!this.shadowReady||this.shadowFrame%3===2)this.lightVP=nextLightVP;
  gl.useProgram(this.program);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.cloudTexture);gl.uniform1i(this.u.cloudTexture,2);gl.activeTexture(gl.TEXTURE0);gl.uniformMatrix4fv(this.u.vp,false,this.vp);gl.uniformMatrix4fv(this.u.lightVP,false,this.lightVP);gl.uniform1i(this.u.shadowMap,0);gl.uniform1i(this.u.albedo,1);const terrainTextureIds=['grass','forest','sand','rock','coast'];for(let i=0;i<terrainTextureIds.length;i++){gl.activeTexture(gl.TEXTURE0+3+i);gl.bindTexture(gl.TEXTURE_2D,this.textureBank.get(terrainTextureIds[i]).texture);gl.uniform1i(this.u.terrainMaps[i],3+i);}gl.activeTexture(gl.TEXTURE0);this.frameShadowStrength=environment.sunPower>.30?.78:.20;gl.uniform1f(this.u.shadowStrength,this.shadowSupported?this.frameShadowStrength:0);set3(gl,this.u.carPosition,car?[car.x,car.y+.5,car.z]:camera.position);set3(gl,this.u.carForward,car?[Math.sin(car.yaw),0,-Math.cos(car.yaw)]:[0,0,-1]);gl.uniform1f(this.u.headlightPower,environment.headlightPower||0);set3(gl,this.u.light,environment.lightDirection);set3(gl,this.u.camera,camera.position);set3(gl,this.u.fog,environment.fog);gl.uniform1f(this.u.near,environment.fogNear);gl.uniform1f(this.u.far,environment.fogFar);gl.uniform1f(this.u.sun,environment.sunPower);gl.uniform1f(this.u.time,this.time);gl.uniform1f(this.u.wet,environment.wetness);gl.uniform1f(this.u.cloudShadow,environment.cloudShadow??.18);gl.useProgram(this.program);}
 collectShadowChunks(world,sunElevation=.75){
  const camera=this.currentCamera;if(!camera)return [...world.chunks.entries()];
  // The directional shadow projection is 290m wide. Its world-space footprint
  // expands near the horizon; reject chunks that cannot intersect that light box.
  const extent=Math.min(360,145/Math.max(.55,sunElevation)+34)+CHUNK_SIZE*.5,visible=[];
  for(const [key,chunk] of world.chunks){const comma=key.indexOf(','),cx=Number(key.slice(0,comma)),cz=Number(key.slice(comma+1)),mx=(cx+.5)*CHUNK_SIZE,mz=(cz+.5)*CHUNK_SIZE;if(Math.abs(mx-camera.position[0])<=extent&&Math.abs(mz-camera.position[2])<=extent)visible.push([key,chunk]);}
  return visible;
 }
 collectBuildingChunks(world,extra=0){
  const camera=this.currentCamera;
  if(!camera)return [...world.chunks.entries()].filter(([,chunk])=>chunk.buildings||chunk.buildingDetails);
  const far=Math.min(2100,(this.currentFogFar||1000)+extra),aspect=this.width/Math.max(1,this.height),visible=[];
  for(const [key,chunk] of world.chunks){
   if(!chunk.buildings&&!chunk.buildingDetails)continue;
   const comma=key.indexOf(','),cx=Number(key.slice(0,comma)),cz=Number(key.slice(comma+1));
   const fallbackCenter=[(cx+.5)*CHUNK_SIZE,BUILDING_CULL_CENTER_Y,(cz+.5)*CHUNK_SIZE];
   if(isSphereInView(chunk.buildingBounds,camera,aspect,far,fallbackCenter,BUILDING_CULL_RADIUS,extra))visible.push([key,chunk]);
  }
  return visible;
 }
 collectVisibleChunks(world,extra=0){
  const camera=this.currentCamera;if(!camera)return [...world.chunks.entries()];
  const far=Math.min(2100,(this.currentFogFar||1000)+extra),aspect=this.width/Math.max(1,this.height),visible=[];
  for(const [key,chunk] of world.chunks){
   const comma=key.indexOf(','),cx=Number(key.slice(0,comma)),cz=Number(key.slice(comma+1));
   if(isTerrainChunkInView(camera,aspect,far,cx,cz,CHUNK_RADIUS,extra,CHUNK_SIZE))visible.push([key,chunk]);
  }
  return visible;
 }
 renderShadowPass(world){
  if(!this.shadowSupported)return;const gl=this.gl;gl.bindFramebuffer(gl.FRAMEBUFFER,this.shadowFramebuffer);gl.viewport(0,0,this.shadowSize,this.shadowSize);gl.clearDepth(1);gl.clear(gl.DEPTH_BUFFER_BIT);gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(2,4);gl.useProgram(this.depthProgram);gl.uniformMatrix4fv(this.depthU.lightVP,false,this.lightVP);
  const draw=mesh=>{if(!mesh)return;gl.bindBuffer(gl.ARRAY_BUFFER,mesh.position);gl.enableVertexAttribArray(this.depthA);gl.vertexAttribPointer(this.depthA,3,gl.FLOAT,false,0,0);gl.uniformMatrix4fv(this.depthU.model,false,IDENTITY_MODEL);gl.drawArrays(gl.TRIANGLES,0,mesh.count);};
  for(const [,chunk] of this.shadowChunkEntries){draw(chunk.terrain);draw(chunk.road);draw(chunk.props);draw(chunk.trunks);draw(chunk.rocks);draw(chunk.buildings);draw(chunk.buildingDetails);draw(chunk.structures);}
  // The shadow map contains static world geometry only. The moving player vehicle does not
  // sample this temporal shadow map, avoiding stale self-shadow on the chassis.
  gl.disable(gl.POLYGON_OFFSET_FILL);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,this.width,this.height);this.shadowReady=true;
 }
 renderWorld(world,car=null){
  this.visibleChunkEntries=this.collectVisibleChunks(world,0);this.buildingChunkEntries=this.collectBuildingChunks(world,0);this.shadowChunkEntries=this.collectShadowChunks(world,Math.max(.14,this.currentSky?.sunDirection?.[1]??.75));
  this.shadowFrame++;if(!this.shadowReady||this.shadowFrame%3===0)this.renderShadowPass(world);
  const gl=this.gl;this.activeShadowStrength=this.shadowReady&&this.shadowSupported?(this.frameShadowStrength??.78):0;gl.useProgram(this.program);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.shadowTexture);gl.uniform1f(this.u.shadowStrength,this.activeShadowStrength);
  // Terrain, roads and foliage retain their inexpensive flat sector culling.
  for(const [,chunk] of this.visibleChunkEntries){this.drawMesh(chunk.terrain,IDENTITY_MODEL,{terrain:true});gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(-2,-4);this.drawMesh(chunk.road,IDENTITY_MODEL,{texture:chunk.roadTexture||'asphalt'});gl.disable(gl.POLYGON_OFFSET_FILL);this.drawMesh(chunk.props,IDENTITY_MODEL,{texture:chunk.propTexture||'foliage'});this.drawMesh(chunk.trunks,IDENTITY_MODEL,{texture:chunk.trunkTexture||'bark'});this.drawMesh(chunk.rocks,IDENTITY_MODEL,{texture:chunk.rockTexture||'rock'});}
  // Buildings use their own 3D-aware frustum test so a tall facade cannot be
  // dropped merely because its ground-level chunk centre is outside the view.
  for(const [,chunk] of this.buildingChunkEntries){this.drawMesh(chunk.buildings,IDENTITY_MODEL,{texture:chunk.buildingTexture||'brick'});this.drawMesh(chunk.buildingDetails);}
  for(const [,chunk] of this.visibleChunkEntries){this.drawMesh(chunk.structures);if(chunk.water)this.drawMesh(chunk.water);}
 }
 end(){}
 dispose(){this.disposed=true;const gl=this.gl;gl.deleteProgram(this.program);gl.deleteProgram(this.depthProgram);gl.deleteProgram(this.skyProgram);gl.deleteBuffer(this.skyBuffer);gl.deleteTexture(this.cloudTexture);gl.deleteTexture(this.shadowTexture);gl.deleteFramebuffer(this.shadowFramebuffer);this.textureBank?.dispose();}
}
export function modelMatrix(position,yaw=0,scale=[1,1,1]){return mat4Multiply(mat4Translate(position[0],position[1],position[2]),mat4Multiply(mat4RotateY(yaw),mat4Scale(scale[0],scale[1],scale[2])));}
