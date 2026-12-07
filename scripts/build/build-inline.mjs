import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const srcRoot=path.join(root,'src');
let template=await readFile(path.join(root,'index.html'),'utf8');
const canonicalCss=await readFile(path.join(root,'styles','main.css'),'utf8');
if(!/<style>[\s\S]*?<\/style>/.test(template))throw new Error('Inline stylesheet block not found in index template');
template=template.replace(/<style>[\s\S]*?<\/style>/,`<style>${canonicalCss}</style>`);
const scriptMatch=template.match(/<script>([\s\S]*?)<\/script>/);
if(!scriptMatch)throw new Error('Inline script block not found in index template');
const prefix=template.slice(0,scriptMatch.index);
const suffix=template.slice(scriptMatch.index+scriptMatch[0].length);

async function walk(dir){
  const entries=await readdir(dir,{withFileTypes:true});
  const files=[];
  for(const entry of entries){
    const full=path.join(dir,entry.name);
    if(entry.isDirectory())files.push(...await walk(full));
    else if(entry.isFile()&&entry.name.endsWith('.js')&&entry.name!=='chunk-worker.js')files.push(full);
  }
  return files;
}

async function moduleGraph(entryId){
  const ordered=[],visited=new Set();
  async function visit(id){
    if(visited.has(id))return;visited.add(id);
    const source=await readFile(path.join(root,id),'utf8');
    const imports=[...source.matchAll(/^import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?\s*$/gm)];
    for(const match of imports){const dep=path.posix.normalize(path.posix.join(path.posix.dirname(id),match[2]));await visit(dep);}
    ordered.push({id,source});
  }
  await visit(entryId);return ordered;
}
function makeFactories(modules){
  return modules.map(({id,source:original})=>{
    let source=original;
    const exports=[...source.matchAll(/^export\s+(?:const|class|function)\s+([A-Za-z_$][\w$]*)/gm)].map(m=>m[1]);
    source=source.replace(/^import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?\s*$/gm,(_,names,specifier)=>{
      const resolved=path.posix.normalize(path.posix.join(path.posix.dirname(id),specifier));
      return `const { ${names.trim().replace(/\s+as\s+/g, ': ')} } = __require(${JSON.stringify(resolved)});`;
    });
    if(/^import\s/m.test(source))throw new Error(`Unsupported import syntax in ${id}`);
    source=source.replace(/^export\s+(?=(?:const|class|function)\s)/gm,'').replace(/\s+$/,'');
    for(const name of exports)source+=`\nmodule.exports.${name} = ${name};`;
    return `__factories[${JSON.stringify(id)}] = function(module, exports, __require) {\n${source}\n\n};`;
  }).join('\n');
}
const workerModules=await moduleGraph('src/world/world.js');
const workerFactories=makeFactories(workerModules);
const inlineWorkerSource=`'use strict';\nconst __factories=Object.create(null);\n${workerFactories}\nconst __cache=Object.create(null);\nfunction __require(id){if(__cache[id])return __cache[id].exports;const factory=__factories[id];if(!factory)throw new Error('OPENROAD worker module missing: '+id);const module={exports:{}};__cache[id]=module;factory(module,module.exports,__require);return module.exports;}\nconst {generateChunkData}=__require('src/world/world.js');\nself.onmessage=(event)=>{const job=event.data;try{const chunk=generateChunkData(job.cx,job.cz,job.mapSeed,job.lod??0);const transfer=[];for(const name of ['terrain','road','props','trunks','rocks','buildings','buildingDetails','structures','water']){const mesh=chunk[name];if(!mesh)continue;for(const field of ['position','normal','color','uv','material'])if(mesh[field]?.buffer)transfer.push(mesh[field].buffer);}self.postMessage({ok:true,key:job.key,version:job.version,...chunk},transfer);}catch(error){self.postMessage({ok:false,key:job.key,version:job.version,error:String(error?.stack||error)});}};`;
const cloudTexturePath=path.join(root,'assets','textures','cloud-field.webp');
const cloudTextureData=`data:image/webp;base64,${(await readFile(cloudTexturePath)).toString('base64')}`;
const files=(await walk(srcRoot)).sort();
const factories=makeFactories(await Promise.all(files.map(async file=>({id:path.relative(root,file).split(path.sep).join('/'),source:await readFile(file,'utf8')}))));

const runtime=`(() => {\n'use strict';\nglobalThis.__OPENROAD_CHUNK_WORKER_SOURCE__=${JSON.stringify(inlineWorkerSource)};\nglobalThis.__OPENROAD_CLOUD_TEXTURE_URL__=${JSON.stringify(cloudTextureData)};\nconst __factories=Object.create(null);\n${factories}\nconst __cache=Object.create(null);\nfunction __require(id){\n  if(__cache[id])return __cache[id].exports;\n  const factory=__factories[id];\n  if(!factory)throw new Error('OPENROAD module not found: '+id);\n  const module={exports:{}};__cache[id]=module;factory(module,module.exports,__require);return module.exports;\n}\ntry{\n  __require('src/app/main.js');\n}catch(error){\n  console.error('OPENROAD startup failed:',error);\n  const loading=document.getElementById('loading-screen');if(loading)loading.classList.add('hidden');\n  const panel=document.createElement('section');panel.className='boot-error';panel.setAttribute('role','alert');\n  const inner=document.createElement('div');inner.className='boot-error-panel';\n  const kicker=document.createElement('div');kicker.className='boot-error-kicker';kicker.textContent='OPENROAD / STARTUP CHECK';\n  const title=document.createElement('h2');title.textContent='НЕ УДАЛОСЬ ЗАПУСТИТЬ 3D-ИГРУ';\n  const message=document.createElement('p');message.textContent='Проверь поддержку WebGL 2 и включи аппаратное ускорение в Chrome или Edge. Для загрузки фотографических материалов необходимо подключение к интернету.';\n  const detail=document.createElement('div');detail.className='boot-error-detail';detail.textContent=String(error&&error.message||error||'Unknown startup error');\n  const button=document.createElement('button');button.type='button';button.textContent='ПЕРЕЗАПУСТИТЬ';button.addEventListener('click',()=>location.reload());\n  inner.append(kicker,title,message,detail,button);panel.append(inner);document.body.append(panel);\n}\n})();`;
const safeRuntime=runtime.replace(/<\/script>/gi,'<\\/script>');
const output=prefix+'<script>\n'+safeRuntime+'\n</script>'+suffix;
await writeFile(path.join(root,'index.html'),output);
console.log(`Built standalone index.html (${Buffer.byteLength(output)} bytes, ${files.length} inline modules).`);
