import {CivilianFDM} from '../fdm.mjs';
const f=new CivilianFDM();try{const result=await f.call({op:'check'});if(result.model!=='rascal110')throw Error('Unexpected FDM model');console.log('JSBSim startup:',result);}catch(e){console.error(e);process.exitCode=1;}finally{f.stop();}
