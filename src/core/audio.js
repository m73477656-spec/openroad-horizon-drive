export class AudioEngine {
 constructor(){this.context=null;this.master=null;this.oscA=null;this.oscB=null;this.filter=null;this.enabled=false;}
 start(){if(this.enabled)return;const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return;try{
  this.context=new Ctx();this.master=this.context.createGain();this.master.gain.value=.055;this.filter=this.context.createBiquadFilter();this.filter.type='lowpass';this.filter.frequency.value=800;
  this.oscA=this.context.createOscillator();this.oscA.type='sawtooth';this.oscB=this.context.createOscillator();this.oscB.type='triangle';const gainA=this.context.createGain(),gainB=this.context.createGain();gainA.gain.value=.58;gainB.gain.value=.28;
  this.oscA.connect(gainA).connect(this.filter);this.oscB.connect(gainB).connect(this.filter);this.filter.connect(this.master).connect(this.context.destination);this.oscA.start();this.oscB.start();this.enabled=true;
 }catch(e){console.warn('Audio unavailable',e);}}
 update(car,active){if(!this.enabled)return;if(this.context.state==='suspended')this.context.resume();const now=this.context.currentTime,speed=car?car.speedKmh:0,rpm=car?car.rpm:.12,throttle=active?1:0;const base=36+rpm*94+speed*.045;this.oscA.frequency.setTargetAtTime(base,now,.06);this.oscB.frequency.setTargetAtTime(base*2.01,now,.06);this.filter.frequency.setTargetAtTime(360+rpm*920,now,.08);this.master.gain.setTargetAtTime(active?.045+throttle*.012:.008,now,.12);}
 dispose(){if(this.context)this.context.close();}
}
