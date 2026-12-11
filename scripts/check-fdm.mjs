import {CivilianFDM} from '../fdm.mjs';
const f=new CivilianFDM();try{console.log('JSBSim startup:',await f.call({op:'check'}));}catch(e){console.error(e);process.exitCode=1;}finally{f.stop();}
