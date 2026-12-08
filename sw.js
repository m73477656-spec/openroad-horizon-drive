const CACHE_VERSION='openroad-horizon-v0.18.0';
const APP_CACHE=`${CACHE_VERSION}-app`;
const TEXTURE_CACHE=`${CACHE_VERSION}-textures`;
const APP_SHELL=[
  './','./index.html','./styles/main.css','./package.json','./sw.js',
  './assets/textures/cloud-field.webp',
  './src/app/main.js',
  './src/core/audio.js','./src/core/math.js','./src/core/view-culling.js',
  './src/input/input.js','./src/input/mouse-look.js',
  './src/rendering/mesh.js','./src/rendering/renderer.js','./src/rendering/textures.js',
  './src/ui/ui.js',
  './src/vehicles/car.js','./src/vehicles/cars.js','./src/vehicles/slope-physics.js','./src/vehicles/vehicle-physics.js','./src/vehicles/vehicle-tire-model.js','./src/vehicles/vehicle-powertrain.js','./src/vehicles/vehicle-cache.js','./src/vehicles/vehicle-collision-system.js',
  './src/world/chunk-worker.js','./src/world/effects.js','./src/world/landmarks.js',
  './src/world/noise.js','./src/world/road-types.js','./src/world/world.js'
];
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(APP_CACHE);
    // A missing optional asset must not abort the whole installation.
    await Promise.all(APP_SHELL.map(async asset=>{
      try{const response=await fetch(asset,{cache:'reload'});if(response.ok)await cache.put(asset,response);}
      catch(error){console.warn('App-shell asset skipped:',asset,error);}
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(key=>key.startsWith('openroad-horizon-')&&!key.startsWith(CACHE_VERSION)).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const request=event.request;if(request.method!=='GET')return;
  const url=new URL(request.url),sameOrigin=url.origin===self.location.origin;
  const remoteTexture=['dl.polyhaven.org','cdn.polyhaven.com'].includes(url.hostname);
  if(!sameOrigin&&!remoteTexture)return;
  // Network-first document navigation prevents an old cached HTML build from pinning a release.
  if(sameOrigin&&(request.mode==='navigate'||url.pathname.endsWith('/index.html'))){
    event.respondWith((async()=>{
      const cache=await caches.open(APP_CACHE);
      try{const response=await fetch(request,{cache:'no-store'});if(response.ok)await cache.put('./index.html',response.clone());return response;}
      catch(error){return await cache.match('./index.html')||await cache.match('./')||Response.error();}
    })());
    return;
  }
  event.respondWith((async()=>{
    const cache=await caches.open(remoteTexture?TEXTURE_CACHE:APP_CACHE);
    const cached=await cache.match(request);if(cached)return cached;
    const response=await fetch(request);
    if(response.ok&&(response.type==='basic'||response.type==='cors'||response.type==='default')){
      try{await cache.put(request,response.clone());}catch(error){console.warn('Cache write skipped',error);}
    }
    return response;
  })().catch(async()=>{
    const cache=await caches.open(remoteTexture?TEXTURE_CACHE:APP_CACHE);
    return await cache.match(request)||Response.error();
  }));
});
