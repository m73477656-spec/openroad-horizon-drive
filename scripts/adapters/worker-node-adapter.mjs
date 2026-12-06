import { parentPort } from 'node:worker_threads';
const selfProxy={postMessage:(message,transfer)=>parentPort.postMessage(message,transfer||[])};
Object.defineProperty(selfProxy,'onmessage',{set(handler){parentPort.on('message',data=>handler({data}));}});
globalThis.self=selfProxy;
await import('../../src/world/chunk-worker.js');
