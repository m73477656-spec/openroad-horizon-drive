import { mapKind, biomeAt } from './noise.js';
import { hash2 } from '../core/math.js';

const LABELS={
  'gas-station':'Сервисная станция',
  'village-cluster':'Посёлок',
  'farm-cluster':'Фермерский двор',
  'industrial-zone':'Промзона',
  lighthouse:'Маяк',
  bridge:'Мост',
  tunnel:'Тоннель',
  ruins:'Руины'
};

/** Deterministic chunk-owned POI placement; returns one or zero entries. */
export function placeLandmarks(chunkKey,mapSeed,heightAt){
  const [cx,cz]=String(chunkKey).split(',').map(Number);
  if(!Number.isFinite(cx)||!Number.isFinite(cz)||typeof heightAt!=='function')return [];
  const kind=mapKind(mapSeed),roll=hash2(cx*13.7+mapSeed*.17,cz*9.3-mapSeed*.11,mapSeed+197);
  if(roll<.18)return [];
  const x0=cx*240,z0=cz*240;
  const categories=kind==='city'
    ?['industrial-zone','gas-station']
    :kind==='village'
      ?['farm-cluster','village-cluster','gas-station','bridge']
      :mapSeed===63
        ?['lighthouse','bridge','gas-station']
        :[17,79,113,239].includes(mapSeed)
          ?['tunnel','bridge','ruins','gas-station']
          :[31,131].includes(mapSeed)
            ?['ruins','village-cluster','bridge','gas-station']
            :['gas-station','village-cluster','bridge','tunnel','ruins'];
  const pick=Math.min(categories.length-1,Math.floor(hash2(cx*31.1+mapSeed,cz*41.7-mapSeed,mapSeed+313)*categories.length));
  const category=categories[pick];
  for(let attempt=0;attempt<10;attempt++){
    const x=x0+28+hash2(cx*71.3+attempt*19.1,cz*37.9+mapSeed,mapSeed+401)*184;
    const z=z0+28+hash2(cx*17.7-mapSeed,cz*83.1+attempt*13.7,mapSeed+503)*184;
    const elevation=heightAt(x,z);
    if(elevation>-3.2){
      const biome=biomeAt(x,z,mapSeed);
      // Keep specialist landmarks on compatible terrain while retaining all
      // eight POI categories across the thirteen map presets.
      const finalCategory=category==='lighthouse'&&biome!=='coast'?'bridge':category;
      return [{x,z,category:finalCategory,label:LABELS[finalCategory],scale:category==='lighthouse'?8.5:category==='bridge'?8:category==='tunnel'?9:7.5,biome}];
    }
  }
  return [];
}
