import assert from 'node:assert/strict';
import { generateChunkData } from '../../../src/world/world.js';
import { MeshBuilder } from '../../../src/rendering/mesh.js';
import { readFile } from 'node:fs/promises';

const builder=new MeshBuilder();
builder.tri([0,0,0],[1,0,0],[0,0,1],[1,1,1],[[1,0,0,0],[0,0,1,0],[0,0,0,0]],[[0,0],[1,0],[0,1]]);
const explicit=builder.toMesh(null);
assert.deepEqual([...explicit.material],[1,0,0,0,0,0,1,0,0,0,0,0],'mesh builder must preserve four normalized biome weights per vertex');
assert.deepEqual([...explicit.uv],[0,0,1,0,0,1],'mesh builder must preserve explicit world-projected UV coordinates');

const chunks=[generateChunkData(0,2,17),generateChunkData(1,1,31)];
let variedMaterials=0,blendedTriangles=0,vertexCount=0;
for(const chunk of chunks){
 const mesh=chunk.terrain;assert.ok(mesh?.material instanceof Float32Array,'terrain must provide a four-component biome-weight attribute buffer');
 assert.equal(mesh.material.length,mesh.count*4,'four biome weights must be provided per terrain vertex');
 assert.equal(mesh.uv.length,mesh.count*2,'terrain must provide one UV pair per vertex');
 const materials=new Set();
 for(let i=0;i<mesh.count;i++){
  const weights=[mesh.material[i*4],mesh.material[i*4+1],mesh.material[i*4+2],mesh.material[i*4+3]],coast=Math.max(0,1-weights.reduce((a,b)=>a+b,0));
  assert.ok(weights.every(v=>v>=0&&v<=1)&&Math.abs(weights.reduce((a,b)=>a+b,0)+coast-1)<1e-5,'terrain biome weights must be normalized and preserve the coast remainder');
  materials.add(weights.map(v=>v.toFixed(3)).join(','));
  assert.ok(Math.abs(mesh.uv[i*2]-mesh.position[i*3])<1e-4,'terrain U coordinate must stay aligned to world X');
  assert.ok(Math.abs(mesh.uv[i*2+1]-mesh.position[i*3+2])<1e-4,'terrain V coordinate must stay aligned to world Z');
 }
 for(let i=0;i<mesh.count;i+=3){const a=mesh.material.slice(i*4,i*4+4),b=mesh.material.slice((i+1)*4,(i+1)*4+4),c=mesh.material.slice((i+2)*4,(i+2)*4+4);if(a.some((v,j)=>Math.abs(v-b[j])>.001)||a.some((v,j)=>Math.abs(v-c[j])>.001))blendedTriangles++;}
 if(materials.size>1)variedMaterials++;
 vertexCount+=mesh.count;
}
assert.equal(variedMaterials,2,'test maps must contain more than one biome material in each generated sector');
assert.ok(blendedTriangles>0,'terrain triangles crossing biome boundaries must carry different weights for direct texture blending');
const renderer=await readFile(new URL('../../../src/rendering/renderer.js',import.meta.url),'utf8');
assert.ok(renderer.includes('uTerrainGrassMap')&&renderer.includes('uTerrainForestMap')&&renderer.includes('uTerrainSandMap')&&renderer.includes('uTerrainRockMap')&&renderer.includes('uTerrainCoastMap'),'all biome material samplers must be present');
assert.ok(renderer.includes('vec4 weights=clamp(vMaterial')&&renderer.includes('photo+=texture(uTerrainSandMap')&&renderer.includes('coastWeight=clamp(1.0-dot(weights,vec4(1.0))'),'terrain shader must blend the actual biome pair by normalized weights, never interpolate categorical IDs');
assert.ok(renderer.includes('this.drawMesh(chunk.terrain,IDENTITY_MODEL,{terrain:true})'),'terrain renderer must not select one texture for an entire chunk');
console.log('Terrain texture continuity smoke test passed:',{chunks:chunks.length,vertices:vertexCount,continuousWorldXZ:true,normalizedBiomeWeights:true,blendedTriangles,directBiomePairBlending:true,textureSeamsFromChunkCentreRemoved:true});
