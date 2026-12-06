import assert from 'node:assert/strict';
import { getChunkUploadBudget } from '../../../src/world/upload-budget.js';

const mib=1024*1024;
assert.deepEqual(getChunkUploadBudget(0,false,16),{maxMeshes:3,maxBytes:4*mib},
  'idle/menu rendering should retain the normal upload budget');
assert.deepEqual(getChunkUploadBudget(90,true,16),{maxMeshes:3,maxBytes:4*mib},
  'ordinary driving should retain the normal upload budget');
assert.deepEqual(getChunkUploadBudget(130,true,16),{maxMeshes:2,maxBytes:3*mib},
  'fast driving should cap GPU upload work to protect frame pacing');
assert.deepEqual(getChunkUploadBudget(0,false,32),{maxMeshes:2,maxBytes:3*mib},
  'a recently slow frame should temporarily reduce upload work even at low speed');
assert.deepEqual(getChunkUploadBudget(130,false,16),{maxMeshes:3,maxBytes:4*mib},
  'high menu/demo speed must not be mistaken for active driving');
console.log('Streaming runtime budget checks passed: steady, fast-driving, and slow-frame budgets.');
