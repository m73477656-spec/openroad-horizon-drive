import assert from 'node:assert/strict';
import { TextureBank, TEXTURE_SOURCES } from '../../../src/rendering/textures.js';
const previousImage=globalThis.Image;
let textureId=0,textureUploads=0;const fallbackDimensions=[],deletedTextures=[];
const gl={TEXTURE_2D:3553,RGBA:6408,UNSIGNED_BYTE:5121,TEXTURE_MIN_FILTER:10241,TEXTURE_MAG_FILTER:10240,LINEAR:9729,LINEAR_MIPMAP_LINEAR:9987,TEXTURE_WRAP_S:10242,TEXTURE_WRAP_T:10243,REPEAT:10497,UNPACK_FLIP_Y_WEBGL:37440,createTexture:()=>({id:++textureId}),bindTexture(){},texImage2D(...args){textureUploads++;if(args.length===9)fallbackDimensions.push([args[3],args[4]]);},texParameteri(){},pixelStorei(){},generateMipmap(){},getExtension:()=>null,deleteTexture(texture){deletedTextures.push(texture);}};
class FakeImage{constructor(){this.naturalWidth=512;this.naturalHeight=512;}set src(value){this._src=value;queueMicrotask(()=>this.onload?.());}get src(){return this._src;}}
globalThis.Image=FakeImage;
try{
 const bank=new TextureBank(gl);
 assert.ok(bank.uniqueItems.every(item=>item.state==='procedural'),'every material must have a patterned local fallback before network requests begin');
 assert.equal(fallbackDimensions.length,bank.uniqueItems.length,'each unique material must allocate a procedural fallback texture');
 assert.ok(fallbackDimensions.every(([width,height])=>width===128&&height===128),'fallbacks must be detailed 128x128 texture tiles, not flat 2x2 squares');
 const before=Date.now();bank.load();const syncMs=Date.now()-before;
 assert.ok(syncMs<30,`image requests should be started without waiting for download/decode (${syncMs}ms)`);
 await new Promise(resolve=>setTimeout(resolve,0));
 const uniqueSources=new Set(Object.values(TEXTURE_SOURCES).map(source=>source.url));
 const fallbackRefs=bank.uniqueItems.map(item=>item.texture);
 assert.equal(bank.uniqueItems.length,uniqueSources.size,'identical photographic sources should share one GPU texture');
 assert.equal(bank.uploadQueue.length,uniqueSources.size,'all successful image decodes should queue for GPU upload');
 assert.equal(bank.ready,0,'image decode callbacks must not upload multiple images in one event-loop burst');
 for(let i=0;i<uniqueSources.size;i++){const uploaded=bank.processUploads(1);assert.equal(uploaded,1,'the main thread should upload at most one photo texture per frame');}
 assert.equal(bank.ready,uniqueSources.size,'all photo textures should become ready after progressive uploads');
 assert.ok(bank.uniqueItems.every((item,index)=>item.texture!==fallbackRefs[index]),'successful photos must atomically replace fallback textures');
 assert.ok(deletedTextures.length>=fallbackRefs.length,'replaced fallback textures must be released');
 assert.equal(bank.uploadQueue.length,0);
 bank.dispose();
 console.log('Texture smoke test passed:',{uniqueSources:uniqueSources.size,proceduralFallbacks:uniqueSources.size,fallbackResolution:'128x128',requestsStartedSynchronouslyMs:syncMs,progressiveUploadsPerFrame:1,textureUploads});
}finally{if(previousImage===undefined)delete globalThis.Image;else globalThis.Image=previousImage;}
