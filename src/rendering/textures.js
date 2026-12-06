// CC0 photographic material set. Large source images are fetched in parallel and
// mipmapped on the GPU; flat placeholders keep the first frame instant.
export const TEXTURE_SOURCES={
  asphalt:{
    label:'Asphalt 01 · Poly Haven',
    url:'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_01/asphalt_01_diff_1k.jpg',
    fallback:'https://cdn.polyhaven.com/asset_img/primary/asphalt_01.png?height=1024&quality=95&v=da942cee',
    scale:.16,blend:.94
  },
  forest:{
    label:'Forest Ground 01 · Poly Haven',
    url:'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/forrest_ground_01/forrest_ground_01_diff_1k.jpg',
    fallback:'https://cdn.polyhaven.com/asset_img/primary/forrest_ground_01.png?height=1024&quality=95&v=90f311a5',
    scale:.075,blend:.78
  },
  grass:{
    label:'Leafy Grass · Poly Haven',
    url:'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/leafy_grass/leafy_grass_diff_1k.jpg',
    fallback:'https://cdn.polyhaven.com/asset_img/primary/leafy_grass.png?height=1024&quality=95',
    scale:.055,blend:.58
  },
  foliage:{
    label:'Leafy Grass · Poly Haven',
    url:'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/leafy_grass/leafy_grass_diff_1k.jpg',
    fallback:'https://cdn.polyhaven.com/asset_img/primary/leafy_grass.png?height=1024&quality=95',
    scale:.72,blend:.48
  },
  bark:{
    label:'Bark Brown 01 · Poly Haven',
    url:'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/bark_brown_01/bark_brown_01_diff_1k.jpg',
    fallback:'https://cdn.polyhaven.com/asset_img/primary/bark_brown_01.png?height=1024&quality=95',
    scale:.24,blend:.88
  },
  sand:{
    label:'Dense Sand · Poly Haven',
    url:'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/dense_sand/dense_sand_diff_1k.jpg',
    fallback:'https://cdn.polyhaven.com/asset_img/primary/dense_sand.png?height=1024&quality=95',
    scale:.085,blend:.82
  },
  rock:{
    label:'Dark Rock · Poly Haven',
    url:'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/dark_rock/dark_rock_diff_1k.jpg',
    fallback:'https://cdn.polyhaven.com/asset_img/primary/dark_rock.png?height=1024&quality=95',
    scale:.105,blend:.84
  },
  coast:{
    label:'Coast Sand Rocks 02 · Poly Haven',
    url:'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/coast_sand_rocks_02/coast_sand_rocks_02_diff_1k.jpg',
    fallback:'https://cdn.polyhaven.com/asset_img/primary/coast_sand_rocks_02.png?height=1024&quality=95',
    scale:.065,blend:.82
  },
  brick:{
    label:'Brick Wall 001 · Poly Haven',
    url:'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brick_wall_001/brick_wall_001_diff_1k.jpg',
    fallback:'https://cdn.polyhaven.com/asset_img/primary/brick_wall_001.png?height=1024&quality=95',
    scale:.22,blend:.68
  }
};

function hashPixel(x,y,seed){
 let n=(Math.imul(x|0,374761393)+Math.imul(y|0,668265263)+Math.imul(seed|0,1442695041))|0;
 n=Math.imul(n^(n>>>13),1274126177);n^=n>>>16;
 return (n>>>0)/4294967295;
}
function valueNoise(u,v,cellsX,cellsY,seed){
 const x=u*cellsX,y=v*cellsY,x0=Math.floor(x),y0=Math.floor(y),fx=x-x0,fy=y-y0;
 const sx=fx*fx*(3-2*fx),sy=fy*fy*(3-2*fy);
 const wrapX=n=>(n%cellsX+cellsX)%cellsX,wrapY=n=>(n%cellsY+cellsY)%cellsY;
 const a=hashPixel(wrapX(x0),wrapY(y0),seed),b=hashPixel(wrapX(x0+1),wrapY(y0),seed);
 const c=hashPixel(wrapX(x0),wrapY(y0+1),seed),d=hashPixel(wrapX(x0+1),wrapY(y0+1),seed);
 const top=a+(b-a)*sx,bottom=c+(d-c)*sx;
 return top+(bottom-top)*sy;
}
function makeFallbackPixels(kind,color,size=128){
 const pixels=new Uint8Array(size*size*4),seed=Object.keys(TEXTURE_SOURCES).indexOf(kind)+17;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=x/size,v=y/size,n1=valueNoise(u,v,4,4,seed),n2=valueNoise(u,v,16,16,seed+7),n3=valueNoise(u,v,48,48,seed+13),grain=hashPixel(x,y,seed+31)-.5;
  let shade=.72+n1*.28+n2*.22+(n3-.5)*.16+grain*.10,accent=0;
  if(kind==='asphalt'){
   shade=.80+n1*.22+n2*.25+(n3-.5)*.28+grain*.12;
   accent=(n3>.89?.13:0);
  }else if(kind==='grass'||kind==='foliage'){
   const blades=.5+.5*Math.sin(u*Math.PI*2*38+Math.sin(v*Math.PI*2*7+n1*5)*1.8);
   shade=.70+n1*.32+n2*.18+blades*.12+(n3-.5)*.12;
  }else if(kind==='forest'){
   shade=.68+n1*.34+n2*.24+(n3-.5)*.15;
   accent=n1<.32?-.08:0;
  }else if(kind==='bark'){
   const grooves=.5+.5*Math.sin(u*Math.PI*2*17+Math.sin(v*Math.PI*2*3+n1*4)*1.3);
   shade=.60+n1*.24+n2*.20+grooves*.18+(n3-.5)*.12;
  }else if(kind==='sand'){
   const ripples=.5+.5*Math.sin(v*Math.PI*2*29+Math.sin(u*Math.PI*2*5+n1*4)*1.5);
   shade=.78+n1*.18+n2*.12+ripples*.11+(n3-.5)*.10;
  }else if(kind==='rock'){
   shade=.62+n1*.30+n2*.23+(n3-.5)*.18;
   accent=n1>.79?.07:0;
  }else if(kind==='coast'){
   shade=.78+n1*.18+n2*.16+(n3-.5)*.10;
   accent=hashPixel(x*3,y*3,seed+59)>.986?.18:0;
  }else if(kind==='brick'){
   const row=Math.floor(v*8),rowOffset=(row%2)*.5,brickX=((u*4+rowOffset)%1+1)%1;
   const mortar=(Math.min(Math.abs((v*8)%1-.06),Math.abs(brickX-.025),Math.abs(brickX-.975))<.018);
   const brickVariation=hashPixel(Math.floor(u*4+rowOffset),row,seed+71)*.13;
   shade=mortar?.48:(.70+n1*.12+n2*.08+brickVariation+(n3-.5)*.06);
  }
  const factor=Math.max(.22,Math.min(1.28,shade+accent));
  const index=(y*size+x)*4;
  pixels[index]=Math.max(0,Math.min(255,Math.round(color[0]*factor)));
  pixels[index+1]=Math.max(0,Math.min(255,Math.round(color[1]*factor)));
  pixels[index+2]=Math.max(0,Math.min(255,Math.round(color[2]*factor)));
  pixels[index+3]=255;
 }
 return pixels;
}
function makeFallback(gl,texture,color,kind){
 const size=128,pixels=makeFallbackPixels(kind,color,size);
 gl.bindTexture(gl.TEXTURE_2D,texture);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);
 gl.generateMipmap(gl.TEXTURE_2D);
}
function clearOldGlErrors(gl){
 if(typeof gl.getError!=='function'||gl.NO_ERROR===undefined)return;
 for(let guard=0;guard<32;guard++)if(gl.getError()===gl.NO_ERROR)break;
}
function assertNoGlError(gl,stage){
 if(typeof gl.getError!=='function'||gl.NO_ERROR===undefined)return;
 const error=gl.getError();
 if(error!==gl.NO_ERROR)throw new Error(`WebGL ${stage} failed (error 0x${Number(error).toString(16)})`);
}
function boundedImageSource(gl,image){
 const width=image.naturalWidth||image.videoWidth||image.width||0;
 const height=image.naturalHeight||image.videoHeight||image.height||0;
 if(!width||!height)throw new Error('Downloaded texture has no image dimensions');
 const maxTextureSize=gl.getParameter?.(gl.MAX_TEXTURE_SIZE)||4096;
 const limit=Math.max(128,Math.min(512,maxTextureSize));
 if(width<=limit&&height<=limit)return image;
 const scale=Math.min(limit/width,limit/height),w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
 let canvas=null;
 if(typeof OffscreenCanvas!=='undefined')canvas=new OffscreenCanvas(w,h);
 else if(typeof document!=='undefined'){canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;}
 if(!canvas)throw new Error('Canvas is unavailable for safe texture downscaling');
 const context=canvas.getContext('2d',{alpha:false});
 if(!context)throw new Error('Could not create 2D context to downscale texture');
 context.drawImage(image,0,0,w,h);
 return canvas;
}

export class TextureBank{
  constructor(gl){
    this.gl=gl;this.items=new Map();this.uniqueItems=[];this.pending=0;this.ready=0;this.failed=0;this._loadStarted=false;this.uploadQueue=[];
    const colors={asphalt:[61,63,64],forest:[91,91,59],grass:[97,112,62],bark:[92,55,34],sand:[156,119,72],rock:[91,87,80],coast:[135,123,91],brick:[139,83,59]};
    const byUrl=new Map();
    for(const [id,source] of Object.entries(TEXTURE_SOURCES)){
      let shared=byUrl.get(source.url);
      if(!shared){const texture=gl.createTexture();makeFallback(gl,texture,colors[id]||[110,110,110],id);shared={texture,loaded:false,state:'procedural',url:source.url};byUrl.set(source.url,shared);this.uniqueItems.push(shared);}
      this.items.set(id,{id,source,get texture(){return shared.texture;},get loaded(){return shared.loaded;},get state(){return shared.state;},shared});
    }
  }
  load(){
    if(this._loadStarted||typeof Image==='undefined')return;
    this._loadStarted=true;
    for(const shared of this.uniqueItems){
      const item=[...this.items.values()].find(candidate=>candidate.shared===shared);
      if(item)this._loadOne(item);
    }
  }
  _loadOne(item){
    const shared=item.shared;this.pending++;const image=new Image();image.crossOrigin='anonymous';image.decoding='async';image.fetchPriority='low';
    const finish=(url)=>{this.uploadQueue.push({item,image,url});this.pending--;};
    image.onload=()=>finish(item.source.url);
    image.onerror=()=>{
      if(item.source.fallback&&image.src!==item.source.fallback){image.onload=()=>finish(item.source.fallback);image.onerror=()=>{shared.state='procedural';this.failed++;this.pending--;};image.src=item.source.fallback;}
      else{shared.state='procedural';this.failed++;this.pending--;}
    };
    image.src=item.source.url;
  }
  processUploads(maxTextures=1){
    if(this.gl.isContextLost?.())return 0;
    let uploaded=0;
    while(this.uploadQueue.length&&uploaded<maxTextures){
      const {item,image,url}=this.uploadQueue.shift(),shared=item.shared,gl=this.gl;
      let candidate=null,previousActive=null,previousBinding=null,restoreBinding=null,canRestore=false,previousFlipY,restoreFlipY=false;
      try{
        // Keep the currently visible procedural texture intact until the photo,
        // mip chain and sampler state have all been accepted by WebGL.
        if(typeof gl.getParameter==='function'&&gl.ACTIVE_TEXTURE!==undefined&&gl.TEXTURE_BINDING_2D!==undefined){
          previousActive=gl.getParameter(gl.ACTIVE_TEXTURE);
          previousBinding=gl.getParameter(gl.TEXTURE_BINDING_2D);restoreBinding=previousBinding;
          canRestore=true;
        }
        if(typeof gl.getParameter==='function'&&gl.UNPACK_FLIP_Y_WEBGL!==undefined){previousFlipY=gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);restoreFlipY=previousFlipY!==undefined&&previousFlipY!==null;}
        clearOldGlErrors(gl);
        candidate=gl.createTexture();
        if(!candidate)throw new Error('WebGL could not allocate a replacement texture');
        gl.bindTexture(gl.TEXTURE_2D,candidate);
        if(gl.pixelStorei)gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
        const uploadSource=boundedImageSource(gl,image);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,uploadSource);
        assertNoGlError(gl,'photo texture upload');
        gl.generateMipmap(gl.TEXTURE_2D);
        assertNoGlError(gl,'photo mipmap generation');
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);
        const ext=gl.getExtension?.('EXT_texture_filter_anisotropic');
        if(ext){const max=gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)||1;gl.texParameterf(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,max));}
        assertNoGlError(gl,'photo texture sampler setup');
        const previousTexture=shared.texture;
        if(restoreBinding===previousTexture)restoreBinding=null;
        shared.texture=candidate;candidate=null;
        shared.loaded=true;shared.state='photo';shared.loadedFrom=url;this.ready++;
        if(previousTexture)gl.deleteTexture(previousTexture);
      }catch(error){
        shared.state='procedural';this.failed++;
        console.warn(`Texture upload failed for ${item.id}; untouched procedural fallback remains active.`,error);
      }finally{
        if(candidate)gl.deleteTexture(candidate);
        if(canRestore){
          gl.bindTexture(gl.TEXTURE_2D,restoreBinding||null);
          if(previousActive!==null)gl.activeTexture(previousActive);
        }
        if(restoreFlipY)gl.pixelStorei?.(gl.UNPACK_FLIP_Y_WEBGL,previousFlipY);
      }
      uploaded++;
    }
    return uploaded;
  }
  get(id){return this.items.get(id)||this.items.get('grass');}
  dispose(){this.uploadQueue.length=0;for(const item of this.uniqueItems)this.gl.deleteTexture(item.texture);this.items.clear();this.uniqueItems.length=0;}
}
