import assert from 'node:assert/strict';
import { World } from '../../../src/world/world.js';

const OriginalWorker=globalThis.Worker;
const OriginalLocation=globalThis.location;
const hadInlineSource=Object.hasOwn(globalThis,'__OPENROAD_CHUNK_WORKER_SOURCE__');
const OriginalInlineSource=globalThis.__OPENROAD_CHUNK_WORKER_SOURCE__;
const originalCreateObjectURL=URL.createObjectURL;
const originalRevokeObjectURL=URL.revokeObjectURL;

class FakeWorker {
  static instances=[];
  constructor(url,options={}){this.url=url;this.options=options;this.terminated=false;FakeWorker.instances.push(this);}
  postMessage(){}
  terminate(){this.terminated=true;}
}

let blobIndex=0;
URL.createObjectURL=blob=>{assert.ok(blob instanceof Blob,'inline worker must be created from a Blob');return `blob:openroad-test-${++blobIndex}`;};
URL.revokeObjectURL=()=>{};
globalThis.Worker=FakeWorker;

function setRuntime({protocol,href,inlineSource}){
  Object.defineProperty(globalThis,'location',{configurable:true,value:{protocol,href}});
  if(typeof inlineSource==='string')globalThis.__OPENROAD_CHUNK_WORKER_SOURCE__=inlineSource;
  else delete globalThis.__OPENROAD_CHUNK_WORKER_SOURCE__;
}
function createWorld(){
  FakeWorker.instances=[];
  return new World({}, {worker:true,workerCount:2});
}
function cleanup(world){
  for(const slot of world.workerPool){slot.worker.terminate();if(slot.blobUrl)URL.revokeObjectURL(slot.blobUrl);}
  world.workerPool=[];
}

try{
  // Production standalone HTML on HTTPS: both chunk workers must use the embedded
  // classic Blob bundle instead of requesting the absent /src/world/chunk-worker.js.
  setRuntime({protocol:'https:',href:'https://openroad.example/',inlineSource:'self.onmessage=()=>{};'});
  const hosted=createWorld();
  assert.equal(hosted.workerEnabled,true,'hosted standalone build must enable workers');
  assert.equal(hosted.workerPool.length,2,'hosted standalone build must start its worker pool');
  assert.equal(FakeWorker.instances.length,2);
  for(const instance of FakeWorker.instances){
    assert.equal(typeof instance.url,'string','embedded worker should receive a Blob URL');
    assert.ok(instance.url.startsWith('blob:openroad-test-'),'hosted standalone worker should use the embedded Blob bundle');
    assert.notEqual(instance.options.type,'module','embedded classic worker must not be constructed as a module worker');
  }
  cleanup(hosted);

  // Local standalone HTML follows the same embedded-worker path.
  setRuntime({protocol:'file:',href:'file:///tmp/index.html',inlineSource:'self.onmessage=()=>{};'});
  const local=createWorld();
  assert.equal(local.workerEnabled,true,'local standalone build must enable embedded workers');
  assert.equal(local.workerPool.length,2);
  for(const instance of FakeWorker.instances)assert.ok(instance.url.startsWith('blob:openroad-test-'));
  cleanup(local);

  // Development/source mode has no embedded bundle and keeps the module worker.
  setRuntime({protocol:'http:',href:'http://localhost:8000/index.html'});
  const development=createWorld();
  assert.equal(development.workerEnabled,true,'development server must retain module workers');
  assert.equal(development.workerPool.length,2);
  for(const instance of FakeWorker.instances){
    assert.ok(instance.url instanceof URL,'development worker should receive a URL object');
    assert.equal(instance.url.href,'http://localhost:8000/src/world/chunk-worker.js');
    assert.equal(instance.options.type,'module','development worker should remain an ES module');
  }
  cleanup(development);

  // file:// cannot create module workers; without an embedded bundle it safely
  // retains the existing progressive fallback instead of throwing.
  setRuntime({protocol:'file:',href:'file:///tmp/dev-index.html'});
  const noBundle=createWorld();
  assert.equal(noBundle.workerEnabled,false,'file URL without embedded worker must disable unsupported module workers');
  assert.equal(noBundle.workerPool.length,0);
  assert.equal(FakeWorker.instances.length,0);

  console.log('Browser worker mode regression test passed: hosted standalone, local standalone, development module worker, and file fallback.');
}finally{
  globalThis.Worker=OriginalWorker;
  if(OriginalLocation===undefined)delete globalThis.location;
  else Object.defineProperty(globalThis,'location',{configurable:true,value:OriginalLocation});
  if(hadInlineSource)globalThis.__OPENROAD_CHUNK_WORKER_SOURCE__=OriginalInlineSource;
  else delete globalThis.__OPENROAD_CHUNK_WORKER_SOURCE__;
  URL.createObjectURL=originalCreateObjectURL;
  URL.revokeObjectURL=originalRevokeObjectURL;
}
