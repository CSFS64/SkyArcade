import init from './jsbsim.mjs';
import {fictionalWeather} from '../../weather.mjs';

// One command spans exactly two 120 Hz JSBSim ticks on both peers.
export const rate=60, protocol='rascal-133-r1', maxBatch=120, history=rate*12;
export function pack({aileron,elevator,rudder,throttle}){
 return [aileron,elevator,rudder,throttle].map(x=>Math.round(x*10000));
}
export function valid(row){
 return Array.isArray(row)&&row.length===4&&row[3]>=0&&row.every(x=>Number.isInteger(x)&&Math.abs(x)<=10000);
}
export function pose(v){
 const a=v.pitch/2,b=-v.heading/2,c=-v.bank/2;
 const s1=Math.sin(a),s2=Math.sin(b),s3=Math.sin(c),c1=Math.cos(a),c2=Math.cos(b),c3=Math.cos(c);
 return {...v,qx:s1*c2*c3+c1*s2*s3,qy:c1*s2*c3-s1*c2*s3,qz:c1*c2*s3-s1*s2*c3,qw:c1*c2*c3+s1*s2*s3};
}
export async function createEngine(){
 const m=await init({print:()=>{},printErr:msg=>{if(!msg.includes('only thruster'))console.warn(msg)}});
 function read(ptr){
  if(!ptr)throw Error('JSBSim simulation stopped');
  const i=ptr/8;
  const [x,y,z,pitch,bank,heading,vx,vy,vz,speed,power]=m.HEAPF64.subarray(i,i+11);
  return pose({x,y,z,pitch,bank,heading,vx,vy,vz,speed,power});
 }
 let frame=0,seed,time,weather;
 function updateWind(){
  weather=fictionalWeather(seed,(time+Math.floor(frame/6))/10);
  m._wind(weather.northMs,weather.eastMs);
 }
 return {
  get frame(){return frame},get weather(){return weather},
  begin(start){
   frame=0;seed=start.seed;time=start.time;
   const state=read(m._beginFlight(start.x,start.y,start.z,start.heading??0));
   updateWind();return state;
  },
  advance(row){
   if(frame%6===0)updateWind();
   const state=read(m._advanceFlight(row[0]/10000,row[1]/10000,row[2]/10000,row[3]/10000,2));
   frame++;return state;
  }
 };
}
