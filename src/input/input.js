import { clamp } from '../core/math.js';

const KEY_MAP={KeyW:'w',ArrowUp:'w',KeyA:'a',ArrowLeft:'a',KeyS:'s',ArrowDown:'s',KeyD:'d',ArrowRight:'d',Space:'space',ShiftLeft:'shift',ShiftRight:'shift'};
const MOUSE_SENSITIVITY_KEY='openroad.mouseSensitivity.v2';
const DEFAULT_MOUSE_SENSITIVITY=.0045;

function storedMouseSensitivity(){
 try{
  const value=Number.parseFloat(globalThis.localStorage?.getItem(MOUSE_SENSITIVITY_KEY)??'');
  return Number.isFinite(value)?clamp(value,.001,.012):DEFAULT_MOUSE_SENSITIVITY;
 }catch{return DEFAULT_MOUSE_SENSITIVITY;}
}

export class Input{
 constructor(){
  this.keys=new Set();this.mobile=new Set();this.mouseSteer=0;this.mouseSteerTarget=0;this.mouseSteerSensitivity=storedMouseSensitivity();
  this.actions={garage:false,pause:false,camera:false,reset:false,weather:false,freeLook:false};
  this.onKeyDown=this.onKeyDown.bind(this);this.onKeyUp=this.onKeyUp.bind(this);
  this.onBlur=()=>{this.keys.clear();this.resetMouseSteer();};
  window.addEventListener('keydown',this.onKeyDown);window.addEventListener('keyup',this.onKeyUp);window.addEventListener('blur',this.onBlur);this.bindMobile();
 }
 onKeyDown(e){
  // Tab is a gameplay camera toggle, never browser focus traversal. Prevent its
  // default on every keydown (including repeats) before the repeat guard.
  if(e.code==='Tab'){e.preventDefault();if(!e.repeat)this.actions.freeLook=true;return;}
  const key=KEY_MAP[e.code];if(key){this.keys.add(key);e.preventDefault();}
  if(e.repeat)return;
  if(e.code==='KeyG')this.actions.garage=true;
  if(e.code==='Escape')this.actions.pause=true;
  if(e.code==='KeyC')this.actions.camera=true;
  if(e.code==='KeyR')this.actions.reset=true;
  if(e.code==='KeyV')this.actions.weather=true;
 }
 onKeyUp(e){if(e.code==='Tab'){e.preventDefault();return;}const key=KEY_MAP[e.code];if(key)this.keys.delete(key);}
 bindMobile(){
  document.querySelectorAll('[data-key]').forEach(button=>{
   const key=button.dataset.key;
   const down=e=>{e.preventDefault();this.mobile.add(key);button.classList.add('active');};
   const up=e=>{e.preventDefault();this.mobile.delete(key);button.classList.remove('active');};
   button.addEventListener('pointerdown',down);button.addEventListener('pointerup',up);button.addEventListener('pointercancel',up);button.addEventListener('pointerleave',up);
  });
 }
 held(key){return this.keys.has(key)||this.mobile.has(key);}
 addMouseDelta(deltaX){
  if(Number.isFinite(deltaX))this.mouseSteerTarget=clamp(this.mouseSteerTarget+deltaX*this.mouseSteerSensitivity,-1,1);
 }
 setMouseSteer(value){
  if(Number.isFinite(value))this.mouseSteerTarget=clamp(value,-1,1);
 }
 resetMouseSteer(){this.mouseSteer=0;this.mouseSteerTarget=0;}
 setMouseSteerSensitivity(value){
  const next=clamp(Number(value)||DEFAULT_MOUSE_SENSITIVITY,.001,.012);this.mouseSteerSensitivity=next;
  try{globalThis.localStorage?.setItem(MOUSE_SENSITIVITY_KEY,String(next));}catch{}
  return next;
 }
 getMouseSensitivityScale(){return clamp(this.mouseSteerSensitivity/DEFAULT_MOUSE_SENSITIVITY,.25,2.5);}
 setMouseSensitivityScale(value){
  const scale=clamp(Number(value)||1,.25,2.5);
  this.setMouseSteerSensitivity(DEFAULT_MOUSE_SENSITIVITY*scale);
  return scale;
 }
 decayMouseSteer(dt){
  // Smooth toward the requested wheel angle, but never spring back to centre by itself.
  const blend=1-Math.exp(-18*Math.max(0,dt));
  this.mouseSteer+=(this.mouseSteerTarget-this.mouseSteer)*blend;
  if(Math.abs(this.mouseSteerTarget-this.mouseSteer)<.001)this.mouseSteer=this.mouseSteerTarget;
 }
 read({includeMouse=true}={}){
  let steer=clamp((this.held('d')?1:0)-(this.held('a')?1:0)+(includeMouse?this.mouseSteer:0),-1,1);
  if(Math.abs(steer)<.035)steer=0;
  return {throttle:this.held('w')?1:0,brake:this.held('s')?1:0,steer,handbrake:this.held('space'),boost:this.held('shift')};
 }
 consume(name){const v=this.actions[name];this.actions[name]=false;return v;}
 dispose(){window.removeEventListener('keydown',this.onKeyDown);window.removeEventListener('keyup',this.onKeyUp);window.removeEventListener('blur',this.onBlur);}
}
