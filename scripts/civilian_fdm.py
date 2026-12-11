"""Civilian C172P simulator worker; fixed model from the JSBSim distribution."""
import sys, json, math, time
import jsbsim

sessions = {}
FT = 0.3048
KNOT = 0.514444
DT = 1/120

def read_state(s):
    f = s['fdm']
    return dict(x=s['x'], y=f['position/h-sl-ft']*FT, z=s['z'],
                pitch=f['attitude/theta-rad'], bank=f['attitude/phi-rad'], heading=f['attitude/psi-rad'],
                speed=f['velocities/vc-kts']*KNOT, power=s['power'])

def create(x, y, z, heading=0):
    f = jsbsim.FGFDMExec(None)
    f.set_debug_level(0)
    f.set_dt(DT)
    if not f.load_model('c172p'):
        raise RuntimeError('Bundled civilian C172P model unavailable')
    f.disable_output()
    f['ic/lat-geod-deg']=0
    f['ic/long-gc-deg']=0
    f['ic/h-sl-ft']=max(350,y)/FT
    f['ic/vc-kts']=160 / 3.6 / KNOT
    f['ic/psi-true-deg']=heading*180/math.pi%360
    if not f.run_ic():
        raise RuntimeError('C172P initial conditions failed')
    f['propulsion/set-running']=-1
    f['fcs/mixture-cmd-norm']=1
    f['fcs/throttle-cmd-norm']=0.65
    f['simulation/do_simple_trim']=1
    return {'fdm':f,'x':x,'z':z,'power':max(0,min(1,f['fcs/throttle-cmd-norm'])),'last':time.monotonic()}

def dispatch(req):
    op=req['op']; ident=req.get('id')
    if op=='check':
        s=create(0,420,0); f=s['fdm']
        for _ in range(120):
            if not f.run(): raise RuntimeError('C172P simulation stopped')
        state=read_state(s)
        if not all(math.isfinite(v) for v in state.values()) or state['speed']<10: raise RuntimeError('Invalid C172P state')
        return {'model':'c172p','version':jsbsim.__version__,'state':state}
    if op=='drop':
        sessions.pop(ident,None); return {}
    now=time.monotonic()
    for key,s in list(sessions.items()):
        if now-s['last']>180: del sessions[key]
    if op=='begin':
        s=create(req['x'],req['y'],req['z'],req.get('heading',0));sessions[ident]=s;return read_state(s)
    if op!='step' or ident not in sessions: raise RuntimeError('Start flight first')
    s=sessions[ident]; f=s['fdm']; s['last']=now
    c=req['controls']; count=int(req['ticks'])
    if not 1<=count<=24: raise ValueError('Bad tick count')
    s['power']=c['throttle'];f['fcs/throttle-cmd-norm']=s['power']
    f['fcs/aileron-cmd-norm']=c['aileron'];f['fcs/elevator-cmd-norm']=c['elevator'];f['fcs/rudder-cmd-norm']=c['rudder']
    for _ in range(count):
        if not f.run(): raise RuntimeError('C172P simulation stopped')
        s['x']+=f['velocities/v-east-fps']*FT*DT
        s['z']-=f['velocities/v-north-fps']*FT*DT
    result=read_state(s)
    if not all(math.isfinite(v) for v in result.values()): raise RuntimeError('Nonfinite C172P state')
    return result

if __name__=='__main__':
    for line in sys.stdin:
        rid=None
        try:
            req=json.loads(line);rid=req['request'];out={'request':rid,'ok':True,'result':dispatch(req)}
        except Exception as exc:
            out={'request':rid,'ok':False,'error':str(exc)}
        print('SKY_FDM '+json.dumps(out,allow_nan=False),flush=True)
