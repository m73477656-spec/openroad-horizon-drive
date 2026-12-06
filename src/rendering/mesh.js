export class MeshBuilder {
  constructor(){this.positions=[];this.normals=[];this.colors=[];this.uvs=[];this.materials=null;this.vertexCount=0;}
  vertex(p,n,c,material=-1,uv=null){
    this.positions.push(p[0],p[1],p[2]);
    this.normals.push(n[0],n[1],n[2]);
    this.colors.push(c[0],c[1],c[2]);
    // Terrain passes four normalized biome weights (grass, forest, sand, rock);
    // the fifth coast weight is the remaining 1 - sum(weights). Keeping the
    // complete weight vector avoids interpolating categorical texture IDs.
    if(Array.isArray(material)){
      if(!this.materials)this.materials=new Array(this.vertexCount*4).fill(0);
      this.materials.push(material[0]||0,material[1]||0,material[2]||0,material[3]||0);
    }else if(this.materials)this.materials.push(0,0,0,0);
    this.vertexCount++;
    // Terrain passes explicit world XZ UVs so steep faces never switch their
    // projection axis from triangle to triangle. Other meshes keep dominant-axis UVs.
    if(uv)this.uvs.push(uv[0],uv[1]);
    else{
      const ax=Math.abs(n[0]),ay=Math.abs(n[1]),az=Math.abs(n[2]);
      if(ay>=ax&&ay>=az)this.uvs.push(p[0],p[2]);
      else if(az>=ax)this.uvs.push(p[0],p[1]);
      else this.uvs.push(p[2],p[1]);
    }
  }
  tri(a,b,c,color,materials=-1,uvs=null){
    const ab=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],ac=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];
    let n=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]];const l=Math.hypot(...n)||1;n=n.map(v=>v/l);
    const mat=Array.isArray(materials)?materials:[materials,materials,materials];
    this.vertex(a,n,color,mat[0],uvs?.[0]);this.vertex(b,n,color,mat[1],uvs?.[1]);this.vertex(c,n,color,mat[2],uvs?.[2]);
  }
  quad(a,b,c,d,color,materials=-1,uvs=null){
    if(Array.isArray(materials)||uvs){
      const mat=Array.isArray(materials)?materials:[materials,materials,materials,materials],tex=uvs||[null,null,null,null];
      this.tri(a,b,c,color,[mat[0],mat[1],mat[2]],[tex[0],tex[1],tex[2]]);
      this.tri(a,c,d,color,[mat[0],mat[2],mat[3]],[tex[0],tex[2],tex[3]]);
    }else{this.tri(a,b,c,color,materials);this.tri(a,c,d,color,materials);}
  }
  box(x,y,z,sx,sy,sz,color){
    const x0=x-sx/2,x1=x+sx/2,y0=y-sy/2,y1=y+sy/2,z0=z-sz/2,z1=z+sz/2;
    this.quad([x0,y0,z0],[x0,y1,z0],[x1,y1,z0],[x1,y0,z0],color);
    this.quad([x1,y0,z1],[x1,y1,z1],[x0,y1,z1],[x0,y0,z1],color);
    this.quad([x0,y0,z1],[x0,y1,z1],[x0,y1,z0],[x0,y0,z0],color);
    this.quad([x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[x1,y0,z1],color);
    this.quad([x0,y1,z0],[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],color);
    this.quad([x0,y0,z1],[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],color);
  }
  cylinder(x,y,z,r,h,color,segments=9,topRadius=r*.86){
    const y0=y-h/2,y1=y+h/2;
    for(let i=0;i<segments;i++){
      const a=i/segments*Math.PI*2,b=(i+1)/segments*Math.PI*2;
      const p0=[x+Math.cos(a)*r,y0,z+Math.sin(a)*r],p1=[x+Math.cos(b)*r,y0,z+Math.sin(b)*r];
      const q0=[x+Math.cos(a)*topRadius,y1,z+Math.sin(a)*topRadius],q1=[x+Math.cos(b)*topRadius,y1,z+Math.sin(b)*topRadius];
      this.quad(p0,q0,q1,p1,color);this.tri([x,y1,z],q1,q0,color);
    }
  }
  cone(x,y,z,r,h,color,segments=8){
    const y0=y-h/2,y1=y+h/2;
    for(let i=0;i<segments;i++){
      const a=i/segments*Math.PI*2,b=(i+1)/segments*Math.PI*2;
      this.tri([x+Math.cos(a)*r,y0,z+Math.sin(a)*r],[x,y1,z],[x+Math.cos(b)*r,y0,z+Math.sin(b)*r],color);
    }
  }
  sphere(x,y,z,r,color,segments=7,rings=5){
    for(let j=0;j<rings;j++){
      const p1=-Math.PI/2+j/rings*Math.PI,p2=-Math.PI/2+(j+1)/rings*Math.PI;
      for(let i=0;i<segments;i++){
        const a=i/segments*Math.PI*2,b=(i+1)/segments*Math.PI*2;
        const point=(p,t)=>[x+r*Math.cos(p)*Math.cos(t),y+r*Math.sin(p),z+r*Math.cos(p)*Math.sin(t)];
        this.quad(point(p1,a),point(p2,a),point(p2,b),point(p1,b),color);
      }
    }
  }
  toMesh(gl,usage,options={}){
    if(!this.positions.length)return null;
    // Vertex colours are normalized RGB values. Store them in 8-bit channels
    // rather than four-byte floats: this cuts colour-buffer GPU/worker traffic
    // by 75% with no practical visual loss and leaves positions/normals/UVs full precision.
    const compactColors=options.compactColors!==false;
    const color=compactColors?Uint8Array.from(this.colors,value=>Math.round(Math.max(0,Math.min(1,value))*255)):new Float32Array(this.colors);
    const data={count:this.positions.length/3,position:new Float32Array(this.positions),normal:new Float32Array(this.normals),color,colorNormalized:compactColors,uv:new Float32Array(this.uvs),material:this.materials?new Float32Array(this.materials):null};
    return gl?uploadMeshData(gl,data,usage??gl.STATIC_DRAW):data;
  }
}

export function uploadMeshData(gl,data,usage=gl.STATIC_DRAW){
  if(!data)return null;
  // WebGL reports most allocation/upload failures through getError(), not exceptions.
  // Drain pre-existing errors so this upload is responsible for the error we observe.
  const canCheck=typeof gl.getError==='function'&&gl.NO_ERROR!==undefined;
  if(canCheck){let guard=0;while(gl.getError()!==gl.NO_ERROR&&guard++<16){}}
  const mesh={count:data.count,position:null,normal:null,color:null,colorNormalized:data.colorNormalized===true,uv:null,material:null};
  const entries=[['position',data.position],['normal',data.normal],['color',data.color],['uv',data.uv]];
  if(data.material?.length)entries.push(['material',data.material]);
  try{
    for(const [name,array] of entries){
      const buffer=gl.createBuffer();
      if(!buffer)throw new Error(`WebGL could not allocate ${name} buffer`);
      mesh[name]=buffer;
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,array,usage);
      if(canCheck){const error=gl.getError();if(error!==gl.NO_ERROR)throw new Error(`WebGL buffer upload failed (${name}, error 0x${Number(error).toString(16)})`);}
    }
    return mesh;
  }catch(error){
    deleteMesh(gl,mesh);
    throw error;
  }finally{
    gl.bindBuffer?.(gl.ARRAY_BUFFER,null);
  }
}

export function deleteMesh(gl,m){if(!m)return;if(m._rendererVao){gl.deleteVertexArray?.(m._rendererVao);m._rendererVao=null;m._rendererVaoProgram=null;}for(const key of ['position','normal','color','uv','material'])if(m[key]){gl.deleteBuffer(m[key]);m[key]=null;}}
