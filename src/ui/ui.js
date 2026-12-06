import { CARS } from '../vehicles/cars.js';
import { carDesignFor } from '../vehicles/car.js';
import { biomeData, waterFeatureAt } from '../world/noise.js';
import { MAPS, WEATHER_TYPES } from '../world/world.js';

const $=id=>document.getElementById(id);
const stat=(label,value,max)=>`<div class="stat-item"><label>${label}</label><strong>${value}</strong><div class="stat-bar"><span style="width:${Math.min(100,Number.parseFloat(value)/max*100)}%"></span></div></div>`;
function carDesign(car){return carDesignFor(car);}

function carSvg(car){
 const design=carDesign(car),paint=car.color,accent=car.accentColor||'#d7ff45',color=paint;
 const profiles={
  hyper:{body:'M42 126 L65 105 Q87 92 142 88 L205 57 Q231 35 294 37 L354 43 Q394 48 426 84 L480 98 Q497 104 500 121 L491 139 L42 139Z',glass:'M166 85 L214 59 Q236 43 292 45 L353 49 Q382 54 402 82Z'},
  coupe:{body:'M42 126 L65 105 Q84 92 143 88 L198 49 Q222 33 290 34 L361 41 Q397 46 430 84 L478 97 Q496 103 501 120 L493 139 L42 139Z',glass:'M158 85 L207 53 Q227 39 289 41 L356 46 Q386 51 408 82Z'},
  'grand-tourer':{body:'M34 126 L58 104 Q82 92 136 89 L198 50 Q230 32 296 34 L365 41 Q411 47 444 86 L490 100 Q505 106 508 123 L499 140 L34 140Z',glass:'M155 85 L206 54 Q231 39 294 41 L359 47 Q393 54 422 83Z'},
  track:{body:'M42 127 L63 105 Q80 93 142 88 L201 52 Q226 31 292 33 L356 38 Q395 43 428 83 L480 97 L500 119 L495 140 L42 140Z',glass:'M162 85 L208 55 Q229 38 291 39 L353 44 Q382 49 407 82Z'},
  rally:{body:'M38 125 L61 103 Q78 91 140 88 L193 49 Q218 25 288 27 L363 35 Q405 42 439 84 L482 98 Q500 105 504 121 L496 141 L38 141Z',glass:'M154 85 L203 50 Q226 32 287 33 L359 41 Q394 48 420 82Z'},
  electric:{body:'M39 126 L61 105 Q79 94 138 91 L196 53 Q223 35 294 36 L369 44 Q404 50 436 86 L486 99 Q502 106 506 122 L497 139 L39 139Z',glass:'M156 86 L205 56 Q228 42 291 43 L364 49 Q395 55 420 83Z'},
  muscle:{body:'M30 126 L52 104 Q75 92 133 89 L193 56 Q226 38 297 40 L357 44 Q390 48 420 84 L478 95 Q499 102 507 120 L500 142 L30 142Z',glass:'M154 85 L204 59 Q230 45 295 47 L356 50 Q385 54 408 82Z'},
  drift:{body:'M31 126 L59 103 Q79 91 139 88 L198 50 Q225 32 291 34 L359 41 Q400 46 431 82 L487 97 Q507 105 511 121 L501 141 L31 141Z',glass:'M157 85 L207 53 Q228 39 290 40 L355 46 Q387 51 409 81Z'},
  roadster:{body:'M36 128 L62 105 Q92 93 150 91 L211 68 Q245 53 303 59 L362 70 Q407 77 442 91 L493 105 L501 126 L490 141 L36 141Z',glass:'M196 68 Q238 48 302 59 L355 69 L390 88 L187 89Z'},
  prototype:{body:'M20 126 L58 100 L146 88 L213 57 L293 35 L365 45 L433 80 L505 99 L516 122 L503 141 L20 141Z',glass:'M153 86 L211 52 L293 39 L365 48 L401 82Z'},
  retro:{body:'M34 126 L54 98 Q83 88 143 89 L190 61 Q228 39 299 40 L358 47 Q394 54 424 86 L484 100 L501 122 L493 141 L34 141Z',glass:'M151 86 L192 63 Q232 43 297 45 L355 51 Q385 57 407 83Z'},
  offroad:{body:'M30 126 L61 103 L138 96 L169 57 L357 57 L408 74 L449 88 L493 101 L504 124 L493 141 L30 141Z',glass:'M157 91 L174 61 L348 61 L392 84 L405 91Z'},
  touring:{body:'M32 126 L58 104 Q84 94 144 91 L198 55 Q226 36 297 38 L365 44 Q403 51 432 85 L486 98 L504 122 L494 141 L32 141Z',glass:'M155 88 L206 58 Q232 43 295 44 L360 49 Q391 55 414 84Z'},
  wedge:{body:'M22 128 L42 111 L139 99 L228 77 L313 49 L388 56 L447 82 L502 103 L516 126 L500 141 L22 141Z',glass:'M210 77 L315 53 L383 59 L426 83 L205 90Z'},
  'super-sedan':{body:'M28 127 L57 103 Q79 92 145 88 L196 51 Q221 36 289 36 L359 44 Q395 50 429 84 L487 97 Q507 105 509 121 L499 141 L28 141Z',glass:'M154 85 L206 55 Q229 42 288 42 L356 48 Q387 54 412 82Z'}
 };
 const profile=profiles[design]||profiles.coupe;
 let aero='';
 if(['hyper','track','drift'].includes(design))aero='<path d="M375 79 L421 74 L432 68 M388 74 L388 58 M422 75 L422 57" stroke="#111820" stroke-width="5" stroke-linecap="round" fill="none"/><path d="M54 123 L24 119 L28 132 L67 136" fill="#111820"/>';
 else if(design==='rally')aero='<path d="M375 54 L424 49 L434 55 M385 53 L385 40 M421 51 L421 39" stroke="#111820" stroke-width="4" fill="none"/><path d="M245 28 L301 25 L305 31 L244 34Z" fill="#1b252d"/>';
 else if(design==='muscle')aero='<path d="M70 91 L132 87 L134 80 L75 84Z" fill="#252d35"/><path d="M375 87 L423 85 L425 90 L375 92Z" fill="#252d35"/>';
 else if(design==='roadster')aero='<path d="M204 55 Q240 28 305 40 L355 48 L352 58 L210 65Z" fill="#141c22"/><path d="M374 91 L427 87 L429 94 L375 98Z" fill="#141c22"/>';
 else if(design==='prototype')aero='<path d="M365 83 L440 76 L447 68 M382 78 L382 49 M434 77 L434 48" stroke="#0b1016" stroke-width="7" fill="none"/><path d="M120 98 L172 87 L174 92 L120 105Z" fill="#0b1016"/>';
 else if(design==='offroad')aero='<path d="M375 50 L430 45 L433 56 L375 61Z" fill="#101820"/><path d="M50 111 L22 99 L29 139 L68 140Z" fill="#101820"/>';
 else if(design==='wedge')aero='<path d="M198 58 L350 48 L389 81 L205 85Z" fill="#141c22"/><path d="M70 111 L25 115 L31 133 L80 136Z" fill="#141c22"/>';
 else if(design==='super-sedan'||design==='touring')aero='<path d="M365 84 L425 79 L430 87 L368 92Z" fill="#111820"/><path d="M75 129 L127 126 L130 133 L72 137Z" fill="#111820"/>'; 
 return `<svg viewBox="0 0 540 190" role="img" aria-label="${design} sports car"><defs><linearGradient id="paint" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset=".28" stop-color="${color}"/><stop offset="1" stop-color="#10161c"/></linearGradient><linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#b7e5ed" stop-opacity=".88"/><stop offset="1" stop-color="#142a39"/></linearGradient></defs><ellipse cx="270" cy="154" rx="214" ry="13" fill="#000" opacity=".42"/><path d="${profile.body}" fill="url(#paint)" stroke="#fff" stroke-opacity=".42" stroke-width="2"/><path d="${profile.glass}" fill="url(#glass)" stroke="#fff" stroke-opacity=".28" stroke-width="2"/><path d="M269 42 L264 86 M356 47 L385 86" stroke="#fff" stroke-opacity=".25" stroke-width="3"/><path d="M69 118 L113 116 M432 104 L481 112" stroke="#d8f2f4" stroke-opacity=".9" stroke-width="5" stroke-linecap="round"/><path d="M42 135 L499 135" stroke="#090f14" stroke-width="6"/>${aero}<circle cx="145" cy="135" r="34" fill="#10161b" stroke="#75838b" stroke-width="5"/><circle cx="145" cy="135" r="18" fill="#aeb8bf"/><circle cx="145" cy="135" r="8" fill="#4a5962"/><circle cx="397" cy="135" r="34" fill="#10161b" stroke="#75838b" stroke-width="5"/><circle cx="397" cy="135" r="18" fill="#aeb8bf"/><circle cx="397" cy="135" r="8" fill="#4a5962"/><path d="M145 117 V153 M127 135 H163 M397 117 V153 M379 135 H415" stroke="#64727b" stroke-width="3"/><path d="M100 99 L172 91 M420 91 L467 99" stroke="#fff" stroke-opacity=".25" stroke-width="2"/></svg>`;
}


export class UI {
 constructor(){this.selectedIndex=0;this.onConfirm=null;this.onClose=null;this.onMouseSensitivityChange=null;this.garageOpen=false;this.lastMapAt=0;this.mapFeatureCacheKey='';this.mapFeatureCache=[];this.mapTerrainCanvas=null;this.mapTerrainContext=null;this.mapTerrainCenter=null;this.mapTerrainMapId='';this.mapLandmarkCacheKey='';this.mapLandmarkCache=[];this.lastBiome=undefined;this.biomeEntryElevation=null;this.biomeFlashTimer=null;this.refs={hud:$('hud'),welcome:$('welcome-screen'),garage:$('garage-screen'),pause:$('pause-screen'),mouseSensitivity:$('mouse-sensitivity'),mouseSensitivityValue:$('mouse-sensitivity-value'),bottom:$('bottom-hud'),carList:$('car-list'),detailName:$('detail-name'),detailClass:$('detail-class'),detailIndex:$('detail-index'),detailDesc:$('detail-desc'),detailDrive:$('detail-drivetrain'),carArt:$('car-art'),statGrid:$('stat-grid'),vehicleName:$('vehicle-name'),vehicleClass:$('vehicle-class'),vehicleColor:$('vehicle-color'),speed:$('speed-value'),gear:$('gear-value'),rpm:$('rpm-fill'),power:$('power-value'),drive:$('drive-value'),nitro:$('nitro-value'),elevation:$('elevation-value'),biome:$('biome-name'),biomeFlash:$('biome-flash'),surface:$('surface-name'),weather:$('weather-label'),worldStatus:$('world-status'),coords:$('world-coords'),toast:$('toast'),driftToast:$('drift-toast'),driftScore:$('drift-score'),map:$('minimap'),mapSelect:$('map-select'),weatherSelect:$('weather-select'),carCount:$('car-count')};this.bindButtons();this.populateWorldOptions();this.renderCarList();this.selectCar(0);}
 bindButtons(){
  $('open-garage-start').addEventListener('click',()=>this.openGarage());$('close-garage').addEventListener('click',()=>this.closeGarage());$('select-car').addEventListener('click',()=>{this.onConfirm?.(this.selectedIndex);this.closeGarage();});
  this.refs.mapSelect?.addEventListener('change',e=>this.onMapChange?.(e.target.value));this.refs.weatherSelect?.addEventListener('change',e=>this.onWeatherChange?.(e.target.value));
  this.refs.mouseSensitivity?.addEventListener('input',e=>this.onMouseSensitivityChange?.(Number(e.currentTarget.value)));
 }
 bindActions({onStart,onPause,onResume,onGarage,onMenu}){$('start-button').addEventListener('click',onStart);$('pause-button').addEventListener('click',onPause);$('resume-button').addEventListener('click',onResume);$('garage-pause-button').addEventListener('click',onGarage);$('return-menu-button')?.addEventListener('click',onMenu);}
 populateWorldOptions(){if(this.refs.mapSelect)this.refs.mapSelect.innerHTML=MAPS.map((m,i)=>`<option value="${m.id}">${String(i+1).padStart(2,'0')} · ${m.name} — ${m.tag}</option>`).join('');if(this.refs.weatherSelect)this.refs.weatherSelect.innerHTML=WEATHER_TYPES.map(w=>`<option value="${w.id}">${w.name}</option>`).join('');if(this.refs.carCount)this.refs.carCount.textContent=String(CARS.length);}
 renderCarList(){this.refs.carList.innerHTML=CARS.map((car,i)=>`<button class="car-card" data-index="${i}"><span class="car-card-class">${car.class} · ${car.type}</span><span class="car-card-name">${car.name}</span><span class="car-card-speed">${car.topSpeed} KM/H <span>·</span> ${car.power} HP <span>·</span> ${car.drive}</span></button>`).join('');this.refs.carList.querySelectorAll('.car-card').forEach(button=>button.addEventListener('click',()=>this.selectCar(Number(button.dataset.index))));}
 selectCar(index){this.selectedIndex=(index+CARS.length)%CARS.length;const car=CARS[this.selectedIndex];this.refs.carList.querySelectorAll('.car-card').forEach((el,i)=>el.classList.toggle('selected',i===this.selectedIndex));this.refs.detailName.textContent=car.name;this.refs.detailClass.textContent=`${car.class} · ${car.type} · ${carDesign(car).toUpperCase()}`;this.refs.detailIndex.textContent=`${String(this.selectedIndex+1).padStart(2,'0')} / ${CARS.length}`;this.refs.detailDesc.textContent=car.desc;this.refs.detailDrive.textContent=car.drive==='AWD'?'ПОЛНЫЙ ПРИВОД':car.drive==='RWD'?'ЗАДНИЙ ПРИВОД':'ПЕРЕДНИЙ ПРИВОД';this.refs.carArt.style.setProperty('--car-color',car.color);this.refs.carArt.querySelector('svg')?.remove();this.refs.carArt.insertAdjacentHTML('afterbegin',carSvg(car));this.refs.statGrid.innerHTML=stat('МОЩНОСТЬ',car.power+' HP',1050)+stat('МАКС. СКОРОСТЬ',car.topSpeed+'',420)+stat('РАЗГОН 0–100',car.accel.toFixed(1)+' S',6)+stat('УПРАВЛЕНИЕ',car.handling.toFixed(1),10);return car;}
 openGarage(){this.garageOpen=true;this.refs.garage.classList.remove('hidden');this.refs.pause.classList.add('hidden');}
 closeGarage(){this.garageOpen=false;this.refs.garage.classList.add('hidden');this.onClose?.();}
 showWelcome(){this.refs.welcome.classList.remove('hidden');this.refs.hud.classList.add('dimmed');}
 hideWelcome(){this.refs.welcome.classList.add('hidden');this.refs.hud.classList.remove('dimmed');}
 setMouseSensitivity(value){if(!this.refs.mouseSensitivity)return;const scale=Math.max(.25,Math.min(2.5,Number(value)||1));this.refs.mouseSensitivity.value=String(scale);if(this.refs.mouseSensitivityValue)this.refs.mouseSensitivityValue.textContent=`${Math.round(scale*100)}%`;}
 showPause(){this.refs.pause.classList.remove('hidden');}
 hidePause(){this.refs.pause.classList.add('hidden');}
 setCar(car){this.refs.vehicleName.textContent=car.spec.name;this.refs.vehicleClass.textContent=`${car.spec.class} · ${car.spec.type}`;this.refs.vehicleColor.textContent=car.spec.colorName;this.refs.power.textContent=`${car.spec.power} HP`;this.refs.drive.textContent=car.spec.drive;}
 update({car,biome,world,chunkCount,dt}){
  const elevation=world.heightAt(car.x,car.z),info=world.biomeAt(car.x,car.z);
  this.refs.speed.textContent=String(car.speedKmh).padStart(3,'0');this.refs.gear.textContent=car.gear<0?'R':String(car.gear);this.refs.rpm.style.width=`${Math.round(car.rpm*100)}%`;this.refs.nitro.textContent=`N₂O ${Math.round(car.nitro)}%`;this.refs.elevation.textContent=`ALT ${Math.round(elevation).toString().padStart(4,'0')} м`;
  if(this.lastBiome!==info){
   const biomeName=biomeData(info).name;this.refs.biome.textContent=biomeName;
   if(this.lastBiome!==undefined){
    const delta=Math.round(elevation-(this.biomeEntryElevation??elevation)),signed=delta>0?`+${delta}`:String(delta);
    this.refs.biomeFlash.textContent=`ВХОД: ${biomeName} · ΔALT ${signed} м`;this.refs.biomeFlash.classList.add('show');
    clearTimeout(this.biomeFlashTimer);this.biomeFlashTimer=setTimeout(()=>this.refs.biomeFlash.classList.remove('show'),2300);
   }
   this.lastBiome=info;this.biomeEntryElevation=elevation;
  }
  const surfaceNames={asphalt:'АСФАЛЬТ',shoulder:'ОБОЧИНА',grass:'ТРАВА',forest:'ЛЕСНОЙ ГРУНТ',sand:'ПЕСОК',gravel:'ГРАВИЙ'};
  this.refs.surface.textContent=`${surfaceNames[world.surfaceAt(car.x,car.z,car.yaw)]||'ГРУНТ'} · ${['rain','storm','snow','blizzard'].includes(world.weather)?'СКОЛЬЗКО':'СЦЕПЛЕНИЕ'}`;
  this.refs.weather.textContent=(WEATHER_TYPES.find(w=>w.id===world.weather)?.name||'ЯСНО');const launchMode=typeof location!=='undefined'&&location.protocol==='file:'?'INDEX.HTML · ':'';this.refs.worldStatus.textContent=`${launchMode}${world.map?.name||'МИР'} · ${chunkCount} СЕКТОРОВ`;this.refs.coords.textContent=`X ${Math.round(car.x).toString().padStart(5,'0')} · Z ${Math.round(car.z).toString().padStart(5,'0')}`;
  if(car.driftTimer>.15&&car.driftPoints>0){this.refs.driftToast.classList.add('show');this.refs.driftScore.textContent='+'+Math.floor(car.driftPoints).toLocaleString('ru-RU');}else this.refs.driftToast.classList.remove('show');
  const mapNow=performance.now();if(mapNow-this.lastMapAt>220){this.lastMapAt=mapNow;this.drawMap(car,world);}
 }
 drawMap(car,world){
  const canvas=this.refs.map,ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height,cx=w/2,cy=h/2,range=480,scale=Math.min(w,h)/(range*2),mapId=world.map?.id||String(world.mapSeed);
  ctx.clearRect(0,0,w,h);ctx.fillStyle='#182a30';ctx.fillRect(0,0,w,h);
  // Cache the sampled real terrain raster in a larger world-anchored canvas.
  // It is rebuilt only after a meaningful drive (72m), instead of repeating
  // 2,592 terrain/biome calls several times per second while the car is moving.
  if(!this.mapTerrainCanvas){this.mapTerrainCanvas=document.createElement('canvas');this.mapTerrainContext=this.mapTerrainCanvas.getContext('2d');}
  const rasterW=Math.max(1,Math.round(w*1.5)),rasterH=Math.max(1,Math.round(h*1.5));
  const center=this.mapTerrainCenter,needsRaster=!center||this.mapTerrainMapId!==mapId||this.mapTerrainCanvas.width!==rasterW||this.mapTerrainCanvas.height!==rasterH||Math.hypot(car.x-center.x,car.z-center.z)>72;
  if(needsRaster){
    this.mapTerrainCanvas.width=rasterW;this.mapTerrainCanvas.height=rasterH;this.mapTerrainContext=this.mapTerrainCanvas.getContext('2d');
    const raster=this.mapTerrainContext,palette={plains:[77,99,66],forest:[34,76,53],desert:[148,104,61],alpine:[105,119,124],coast:[166,157,113],canyon:[133,76,54]};
    const cells=60,cellW=rasterW/cells,cellH=rasterH/cells,terrainRange=range*3;
    for(let gy=0;gy<cells;gy++)for(let gx=0;gx<cells;gx++){
      const wx=car.x+((gx+.5)/cells-.5)*terrainRange,wz=car.z+((gy+.5)/cells-.5)*terrainRange;
      const biome=world.biomeAt(wx,wz),elevation=world.heightAt(wx,wz),water=waterFeatureAt(wx,wz,world.mapSeed);
      if(elevation<-4.95||water)raster.fillStyle='#246d83';
      else{
       const base=palette[biome]||palette.plains,t=Math.max(0,Math.min(1,(elevation+10)/90)),shade=.60+t*.70;
       const peak=Math.max(0,Math.min(1,(elevation-38)/34)),r=Math.round(base[0]*shade+(235-base[0]*shade)*peak*.82),g=Math.round(base[1]*shade+(231-base[1]*shade)*peak*.82),b=Math.round(base[2]*shade+(213-base[2]*shade)*peak*.82);
       raster.fillStyle=`rgb(${r},${g},${b})`;
      }
      raster.fillRect(gx*cellW,gy*cellH,Math.ceil(cellW)+.35,Math.ceil(cellH)+.35);
    }
    this.mapTerrainCenter={x:car.x,z:car.z};this.mapTerrainMapId=mapId;
  }
  const rasterOffsetX=(this.mapTerrainCenter.x-car.x)*scale,rasterOffsetY=(this.mapTerrainCenter.z-car.z)*scale;
  ctx.drawImage(this.mapTerrainCanvas,cx-w*.75+rasterOffsetX,cy-h*.75+rasterOffsetY,w*1.5,h*1.5);
  // Cache real streamed landmarks alongside the 240m sector cell. Their exact
  // positions are still transformed every frame as the map follows the car.
  const cacheX=Math.floor(car.x/240),cacheZ=Math.floor(car.z/240),landmarkCacheKey=`${mapId}:${cacheX}:${cacheZ}:${world.chunks.size}`,roadCacheKey=`${mapId}:${cacheX}:${cacheZ}`;
  if(landmarkCacheKey!==this.mapLandmarkCacheKey){this.mapLandmarkCacheKey=landmarkCacheKey;this.mapLandmarkCache=[];for(const chunk of world.chunks.values())for(const object of chunk.collisions||[])if(object.type==='building'||object.type==='warehouse'||object.type==='silo'||object.type==='fuel'||object.type==='billboard')this.mapLandmarkCache.push(object);}
  ctx.save();
  for(const object of this.mapLandmarkCache){
    const px=cx+(object.x-car.x)*scale,py=cy+(object.z-car.z)*scale;
    if(px<-5||px>w+5||py<-5||py>h+5)continue;
    if(object.type==='building'||object.type==='warehouse'||object.type==='silo'){
      const r=Math.max(1.2,Math.min(3.5,(object.radius||5)*scale*.42));
      ctx.fillStyle=object.type==='warehouse'?'rgba(49,54,54,.92)':'rgba(224,218,194,.92)';
      ctx.strokeStyle='rgba(12,21,25,.78)';ctx.lineWidth=.75;ctx.fillRect(px-r,py-r,r*2,r*2);ctx.strokeRect(px-r,py-r,r*2,r*2);
    }else{ctx.fillStyle='#e2a64c';ctx.beginPath();ctx.arc(px,py,1.8,0,Math.PI*2);ctx.fill();}
  }
  ctx.restore();
  // Same centerline samplers used by road mesh construction, sampled in world
  // metres. Minimap routes therefore match real asphalt, not a synthetic grid.
  if(roadCacheKey!==this.mapFeatureCacheKey){this.mapFeatureCacheKey=roadCacheKey;this.mapFeatureCache=world.mapRoadFeatures?.(car.x,car.z,range+260)||[];}
  const features=this.mapFeatureCache;
  const drawRoad=(road,color,width)=>{
    if(!road.points||road.points.length<2)return;
    ctx.beginPath();for(let i=0;i<road.points.length;i++){const p=road.points[i],px=cx+(p[0]-car.x)*scale,py=cy+(p[1]-car.z)*scale;if(i===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);}
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke();
  };
  const roadPalette={
   primary:['rgba(190,190,165,.9)','#d6d2bd',4.5,2.55],secondary:['rgba(160,170,164,.82)','#aeb4ad',3.0,1.55],
   diagonal:['rgba(104,150,172,.9)','#78a9bf',3.4,1.8],loop:['rgba(159,133,190,.9)','#b59bd0',3.5,1.9],
   highway:['rgba(196,160,78,.95)','#f0c45a',5.0,2.8],mountain:['rgba(184,111,74,.95)','#db936c',3.8,2.0],coastal:['rgba(74,158,174,.95)','#74c4d2',4.0,2.1]
  };
  for(const road of features){const style=roadPalette[road.type]||roadPalette.secondary;drawRoad(road,style[0],style[2]);}
  for(const road of features){const style=roadPalette[road.type]||roadPalette.secondary;drawRoad(road,style[1],style[3]);}
  ctx.save();ctx.translate(cx,cy);ctx.rotate(car.yaw);ctx.fillStyle='#d7ff45';ctx.shadowColor='#d7ff45';ctx.shadowBlur=12;ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(7,8);ctx.lineTo(0,5);ctx.lineTo(-7,8);ctx.closePath();ctx.fill();ctx.lineWidth=1;ctx.strokeStyle='#10180d';ctx.stroke();ctx.restore();
 }
 toast(text){this.refs.toast.textContent=text;this.refs.toast.classList.add('show');clearTimeout(this.toastTimer);this.toastTimer=setTimeout(()=>this.refs.toast.classList.remove('show'),2100);}
}
