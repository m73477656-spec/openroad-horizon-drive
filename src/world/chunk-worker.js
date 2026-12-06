import { generateChunkData } from './world.js';

// The main thread owns the distance/heading priority queue. Workers only build
// the selected chunk so generation stays isolated from rendering and input.
self.onmessage=(event)=>{
  const job=event.data;
  try{
    const chunk=generateChunkData(job.cx,job.cz,job.mapSeed,job.lod??0);
    const transfer=[];
    for(const name of ['terrain','road','props','trunks','rocks','buildings','buildingDetails','structures','water']){
      const mesh=chunk[name];
      if(!mesh)continue;
      for(const field of ['position','normal','color','uv','material'])if(mesh[field]?.buffer)transfer.push(mesh[field].buffer);
    }
    self.postMessage({ok:true,key:job.key,version:job.version,...chunk},transfer);
  }catch(error){self.postMessage({ok:false,key:job.key,version:job.version,error:String(error?.stack||error)});}
};
