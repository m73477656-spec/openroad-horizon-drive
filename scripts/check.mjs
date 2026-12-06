import { readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
const root=new URL('../src/',import.meta.url);
async function walk(dir){const out=[];for(const e of await readdir(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())out.push(...await walk(p));else if(p.endsWith('.js'))out.push(p);}return out;}
const files=await walk(new URL('../src/',import.meta.url).pathname);
let failed=false;
const swCheck=spawnSync(process.execPath,['--check',new URL('../sw.js',import.meta.url).pathname],{encoding:'utf8'});if(swCheck.status!==0){failed=true;console.error(`FAIL service worker\n${swCheck.stderr}`);}else console.log('OK   sw.js');
for(const file of files){const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});if(result.status!==0){failed=true;console.error(`FAIL ${file}\n${result.stderr}`);}else console.log(`OK   ${path.relative(process.cwd(),file)}`);}
const {CARS}=await import('../src/vehicles/cars.js');const count=CARS.length;
const mainSource=await readFile(new URL('../src/app/main.js',import.meta.url),'utf8');const trafficSource=await readFile(new URL('../src/traffic/traffic-manager.js',import.meta.url),'utf8');const swSource=await readFile(new URL('../sw.js',import.meta.url),'utf8');const packageData=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));const workerSource=await readFile(new URL('../src/world/chunk-worker.js',import.meta.url),'utf8');const textureSource=await readFile(new URL('../src/rendering/textures.js',import.meta.url),'utf8');
if(!mainSource.includes('worker:true')||!mainSource.includes('world.processUploads(meshUploadBudget,byteUploadBudget)')||!mainSource.includes('byteUploadBudget=Math.min(10,4+Math.max(0,car.speedKmh)/120)*1024*1024')||!mainSource.includes('textureBank.processUploads(1)')||!mainSource.includes('serviceWorker.register')){failed=true;console.error('FAIL: startup must use worker chunk loading with bounded GPU upload bytes');}
if((mainSource.match(/world\\.environment\\(\\)/g)||[]).length!==1||!mainSource.includes('car.update(dt,controls,world,environment)')||!mainSource.includes('traffic.update(dt,car,world,environment)')||!mainSource.includes('renderer.begin(camera,environment,dt,car)')||!trafficSource.includes('agent.car.update(dt, controls, world, frameEnvironment)')){failed=true;console.error('FAIL: player, traffic and renderer must share one environment sample per frame');}
if(!swSource.includes(`openroad-horizon-v${packageData.version}`)||!swSource.includes("request.mode==='navigate'")||swSource.includes('cache.addAll')||!swSource.includes("fetch(asset,{cache:'reload'})")){failed=true;console.error('FAIL: versioned network-first service worker cache policy missing');}
if(!workerSource.includes('postMessage')||!textureSource.includes('dl.polyhaven.org')||!textureSource.includes('bark_brown_01')){failed=true;console.error('FAIL: chunk worker / external CC0 photo textures missing');}
console.log(`\nRelease version: ${packageData.version}`);console.log(`Car catalog: ${count} entries`);if(count!==70){failed=true;console.error('FAIL: expected exactly 70 cars');}
if(failed)process.exit(1);console.log('Static checks passed.');
