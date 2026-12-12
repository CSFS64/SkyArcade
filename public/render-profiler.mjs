export function makeGpuProfiler(gl,record=()=>{}){
 const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2'),pending=[];let active=null,latest=null;
 function poll(){if(!ext||gl.isContextLost())return;if(gl.getParameter(ext.GPU_DISJOINT_EXT)){for(const q of pending.splice(0))gl.deleteQuery(q);latest=null;return;}while(pending.length&&gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)){const q=pending.shift(),ms=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;gl.deleteQuery(q);latest=ms;record('gpuRender',ms);}}
 function begin(){if(!ext||gl.isContextLost()||active||pending.length>=4)return;const q=gl.createQuery();if(!q)return;gl.beginQuery(ext.TIME_ELAPSED_EXT,q);active=q;}
 function end(){if(!active)return;gl.endQuery(ext.TIME_ELAPSED_EXT);pending.push(active);active=null;}
 return {poll,begin,end,report:()=>({supported:!!ext,pending:pending.length,latestMs:latest})};
}
