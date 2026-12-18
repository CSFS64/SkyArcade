"""Civilian stock Rascal 110 recreational flight simulator worker."""
import sys, json, math, time
from pathlib import Path
import jsbsim

MODEL_ROOT = Path(__file__).resolve().parents[1] / "flight_models" / "rascal110"
MODEL_ID = "rascal110"

sessions = {}
FT = 0.3048
KNOT = 0.514444
DT = 1/120

def read_state(s):
    f = s['fdm']
    return dict(x=s['x'], y=f['position/h-sl-ft']*FT, z=s['z'],
                pitch=f['attitude/theta-rad'], bank=f['attitude/phi-rad'], heading=f['attitude/psi-rad'],
                vx=f['velocities/v-east-fps']*FT, vy=-f['velocities/v-down-fps']*FT,
                vz=-f['velocities/v-north-fps']*FT, speed=f['velocities/vc-kts']*KNOT, power=s['power'])

def set_weather(f, weather):
    # Fictional game-wide weather supplied by the server, never the browser.
    if not weather:
        return
    north, east = float(weather['northMs']), float(weather['eastMs'])
    if not all(math.isfinite(v) and abs(v) <= 8 for v in (north,east)):
        raise ValueError('Invalid fictional weather')
    f['atmosphere/wind-north-fps'] = north / FT
    f['atmosphere/wind-east-fps'] = east / FT
    f['atmosphere/wind-down-fps'] = 0.0

def create(x, y, z, heading=0):
    f = jsbsim.FGFDMExec(None)
    f.set_debug_level(0)
    f.set_dt(DT)
    f.set_aircraft_path(str(MODEL_ROOT / 'aircraft'))
    f.set_engine_path(str(MODEL_ROOT / 'engine'))
    if not f.load_model(MODEL_ID):
        raise RuntimeError('Stock Rascal 110 model unavailable')
    f.disable_output()
    f['ic/lat-geod-deg']=0
    f['ic/long-gc-deg']=0
    f['ic/h-sl-ft']=max(350,y)/FT
    # Recreational air-start default, not a calibrated cruise specification.
    f['ic/vc-kts']=50 / 3.6 / KNOT
    f['ic/psi-true-deg']=heading*180/math.pi%360
    if not f.run_ic():
        raise RuntimeError('Rascal 110 initial conditions failed')
    f['propulsion/set-running']=-1
    f['fcs/throttle-cmd-norm']=0.65
    # The stock recreational Rascal can start untrimmed. Do not require the
    # former C172P automatic trim procedure; it can raise Trim Failed here.
    # The real JSBSim startup smoke test still checks the resulting state.
    return {'fdm':f,'x':x,'z':z,'power':max(0,min(1,f['fcs/throttle-cmd-norm'])),'last':time.monotonic()}

def dispatch(req):
    op=req['op']; ident=req.get('id')
    if op=='check':
        s=create(0,420,0); f=s['fdm']
        for _ in range(120):
            if not f.run(): raise RuntimeError('Rascal 110 simulation stopped')
        state=read_state(s)
        if not all(math.isfinite(v) for v in state.values()) or state['speed']<10: raise RuntimeError('Invalid Rascal 110 state')
        return {'model':MODEL_ID,'version':jsbsim.__version__,'state':state}
    if op=='drop':
        sessions.pop(ident,None); return {}
    now=time.monotonic()
    for key,s in list(sessions.items()):
        if now-s['last']>180: del sessions[key]
    if op=='begin':
        s=create(req['x'],req['y'],req['z'],req.get('heading',0));set_weather(s['fdm'],req.get('weather'));sessions[ident]=s;return read_state(s)
    if op!='step' or ident not in sessions: raise RuntimeError('Start flight first')
    s=sessions[ident]; f=s['fdm']; s['last']=now
    set_weather(f,req.get('weather'))
    c=req['controls']; count=int(req['ticks'])
    if not 1<=count<=24: raise ValueError('Bad tick count')
    s['power']=c['throttle'];f['fcs/throttle-cmd-norm']=s['power']
    f['fcs/aileron-cmd-norm']=c['aileron'];f['fcs/elevator-cmd-norm']=c['elevator'];f['fcs/rudder-cmd-norm']=c['rudder']
    for _ in range(count):
        if not f.run(): raise RuntimeError('Rascal 110 simulation stopped')
        s['x']+=f['velocities/v-east-fps']*FT*DT
        s['z']-=f['velocities/v-north-fps']*FT*DT
    result=read_state(s)
    if not all(math.isfinite(v) for v in result.values()): raise RuntimeError('Nonfinite Rascal 110 state')
    return result

if __name__=='__main__':
    for line in sys.stdin:
        rid=None
        try:
            req=json.loads(line);rid=req['request'];out={'request':rid,'ok':True,'result':dispatch(req)}
        except Exception as exc:
            out={'request':rid,'ok':False,'error':str(exc)}
        print('SKY_FDM '+json.dumps(out,allow_nan=False),flush=True)
