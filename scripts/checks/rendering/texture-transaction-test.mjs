import assert from 'node:assert/strict';
import { TextureBank } from '../../../src/rendering/textures.js';

const previousImage=globalThis.Image;
let textureId=0,glError=0,failNextPhoto=true;
const deleted=[],bound=[];
const gl={
 TEXTURE_2D:3553,RGBA:6408,UNSIGNED_BYTE:5121,TEXTURE_MIN_FILTER:10241,TEXTURE_MAG_FILTER:10240,
 LINEAR:9729,LINEAR_MIPMAP_LINEAR:9987,TEXTURE_WRAP_S:10242,TEXTURE_WRAP_T:10243,REPEAT:10497,
 UNPACK_FLIP_Y_WEBGL:37440,ACTIVE_TEXTURE:34016,TEXTURE_BINDING_2D:32873,MAX_TEXTURE_SIZE:3379,
 NO_ERROR:0,getError(){const value=glError;glError=0;return value;},
 createTexture(){return {id:++textureId};},bindTexture(_target,texture){bound.push(texture);},
 texImage2D(...args){if(args.length===6&&failNextPhoto){failNextPhoto=false;glError=0x0505;}},
 texParameteri(){},pixelStorei(){},generateMipmap(){},getExtension(){return null;},
 getParameter(parameter){if(parameter===this.MAX_TEXTURE_SIZE)return 4096;if(parameter===this.ACTIVE_TEXTURE)return 33984;if(parameter===this.TEXTURE_BINDING_2D)return null;if(parameter===this.UNPACK_FLIP_Y_WEBGL)return false;return null;},
 activeTexture(){},deleteTexture(texture){deleted.push(texture);},
};
class FakeImage{constructor(){this.naturalWidth=512;this.naturalHeight=512;}set src(value){this._src=value;queueMicrotask(()=>this.onload?.());}get src(){return this._src;}}
globalThis.Image=FakeImage;
try{
 const bank=new TextureBank(gl),first=bank.uniqueItems[0],material=[...bank.items.values()].find(item=>item.shared===first),fallback=first.texture;
 const previousWarn=console.warn;console.warn=()=>{};
 bank.load();await new Promise(resolve=>setTimeout(resolve,0));
 assert.ok(bank.uploadQueue.length>0,'photo request must reach the GPU upload queue');
 bank.processUploads(1);
 assert.equal(first.texture,fallback,'a failed photograph upload must leave the original procedural texture bound to the material');
 assert.equal(first.state,'procedural','failed photo upload must not publish the photo state');
 assert.equal(first.loaded,false,'failed photo upload must not claim successful loading');
 assert.equal(bank.failed,1,'failed photo upload must be counted');
 assert.ok(deleted.some(texture=>texture!==fallback),'the rejected temporary texture must be deleted');
 assert.ok(!deleted.includes(fallback),'the active procedural fallback must not be deleted on failure');
 bank.uploadQueue.unshift({item:material,image:new FakeImage(),url:'retry-after-transient-failure'});
 bank.processUploads(1);
 assert.notEqual(first.texture,fallback,'a later successful photo upload must replace the fallback transactionally');
 assert.equal(first.state,'photo','photo state is only published after the upload transaction succeeds');
 assert.ok(deleted.includes(fallback),'the previous fallback must be deleted only after a successful swap');
 bank.dispose();console.warn=previousWarn;
 console.log('Texture transaction test passed: failed upload preserves fallback; successful upload swaps and releases fallback');
}finally{if(previousImage===undefined)delete globalThis.Image;else globalThis.Image=previousImage;}
