#include <FGFDMExec.h>
#include <emscripten/emscripten.h>
#include <memory>
#include <cmath>
#include <algorithm>

// Keep initialization, units and horizontal integration in lockstep with civilian_fdm.py.
namespace {
constexpr double ft=.3048, knot=.514444, dt=1./120.;
std::unique_ptr<JSBSim::FGFDMExec> f;
double x,z,power;
double state[11];
double get(const char* key){ return f->GetPropertyValue(key); }
void set(const char* key,double value){ f->SetPropertyValue(key,value); }
double* readPose(){
  state[0]=x; state[1]=get("position/h-sl-ft")*ft; state[2]=z;
  state[3]=get("attitude/theta-rad"); state[4]=get("attitude/phi-rad"); state[5]=get("attitude/psi-rad");
  state[6]=get("velocities/v-east-fps")*ft; state[7]=-get("velocities/v-down-fps")*ft;
  state[8]=-get("velocities/v-north-fps")*ft; state[9]=get("velocities/vc-kts")*knot; state[10]=power;
  for(double v:state) if(!std::isfinite(v)) return nullptr;
  return state;
}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE double* beginFlight(double east,double height,double south,double heading){
  x=east;z=south;
  f=std::make_unique<JSBSim::FGFDMExec>();
  f->SetDebugLevel(0); f->Setdt(dt);
  f->SetAircraftPath(SGPath("/aircraft")); f->SetEnginePath(SGPath("/engine"));
  if(!f->LoadModel("rascal110")) return nullptr;
  f->DisableOutput();
  set("ic/lat-geod-deg",0); set("ic/long-gc-deg",0);
  set("ic/h-sl-ft",std::max(350.,height)/ft); set("ic/vc-kts",50./3.6/knot);
  set("ic/psi-true-deg",std::fmod(heading*180/M_PI+360.,360.));
  if(!f->RunIC()) return nullptr;
  set("propulsion/set-running",-1); set("fcs/throttle-cmd-norm",.65);
  power=get("fcs/throttle-cmd-norm");
  return readPose();
}
EMSCRIPTEN_KEEPALIVE void wind(double north,double east){
  set("atmosphere/wind-north-fps",north/ft); set("atmosphere/wind-east-fps",east/ft);
  set("atmosphere/wind-down-fps",0);
}
EMSCRIPTEN_KEEPALIVE double* advanceFlight(double a,double e,double r,double t,int ticks){
  if(!f||ticks<1||ticks>24) return nullptr;
  power=t;
  set("fcs/throttle-cmd-norm",t); set("fcs/aileron-cmd-norm",a);
  set("fcs/elevator-cmd-norm",e); set("fcs/rudder-cmd-norm",r);
  for(int i=0;i<ticks;++i){
    if(!f->Run()) return nullptr;
    x+=get("velocities/v-east-fps")*ft*dt;
    z-=get("velocities/v-north-fps")*ft*dt;
  }
  return readPose();
}
}
