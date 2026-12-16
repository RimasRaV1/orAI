// Projection and light shared by the upper hemisphere and the lake camera.
uniform vec2 uResolution;
uniform float uFrame;
uniform vec4 uSeason;
uniform vec4 uWeather; // fog, thunder, heat, snow on the ground
uniform vec4 uSurface; // wetness, glaze, hail, frost
uniform vec4 uLand; // moisture, vegetation stress, growth, hoarfrost
uniform vec3 uLake; // ice extent, thaw, snow accumulated on the ice
uniform vec4 uAudio;
uniform vec4 uFlash;
uniform float uLight;
uniform float uWind;
uniform float uKp;
uniform vec3 uMoon;
const float WATERLINE=.32;
const vec3 ICE=vec3(.74,.87,1.);
float fog,storm,warmth,day,night,sunset,overcast,frost,flare,scale,rough;
vec2 sun;
vec3 haze,halo,moonlight;
float sat(float x){return clamp(x,0.,1.);}
float sq(float x){return x*x;}
float gauss(float x){return exp(-x*x);}
float hash(vec2 p){
  vec3 s=fract(p.xyx*vec3(.1031,.1030,.0973));
  s+=dot(s,s.yzx+33.33);
  return fract((s.x+s.y)*s.z);
}
float noise(vec2 p){
  return textureLod(uVolume,vec3(p*.16667,.361),0.).r;
}
float fractal(vec2 p) {
  const mat2 turn=mat2(1.69,-1.16,1.16,1.69);
  float n=.56*noise(p);
  p=turn*p+9.36;n+=.26*noise(p);
  p=turn*p+8.97;n+=.12*noise(p);
  return n+.06*noise(turn*p);
}
float flash(vec2 p) {
  return flare*(.076+.924*exp(-abs(p.x/uAspect+.5-uFlash.y)*6.));
}
void atmosphere(){
  scale=min(1.,2.*uResolution.y/uResolution.x);
  fog=uWeather.x;
  storm=max(uWeather.y,uRain*.8);
  warmth=uWeather.z;
  day=uLight;
  night=1.-day;
  sunset=(1.-smoothstep(.013,.294,uSun.y))*smoothstep(-.145,.005,uSun.y)*(1.-.92*uCloud);
  overcast=smoothstep(.32,.99,uCloud);
  frost=uSurface.w;
  flare=uFlash.x;
  rough=sat(.024+uWind*1.19+uRain*.29+uAudio.x*.043);
  sun=vec2((uSun.x-.5)*uAspect,uSun.y*scale);
  halo=mix(vec3(1.,.969,.887),vec3(1.,.585,.273),sunset*.92+.075*warmth);
  moonlight=ICE*night*(1.-fog)*(1.-overcast)*smoothstep(-.01,.06,uMoon.z);
  vec3 dayHaze=mix(vec3(.803,.877,.935),vec3(1.,.676,.447),sunset);
  dayHaze=mix(dayHaze,vec3(.668,.721,.767),overcast);
  vec3 nightHaze=mix(vec3(.118,.197,.306),vec3(.196,.239,.323),overcast);
  haze=mix(nightHaze,dayHaze,day)*(1.-storm*.31);
  haze+=vec3(.161,.154,.133)*fog*day;
  haze+=vec3(.012,.092,.069)*uKp*night;
}
float longitude(float x) {
  return .5 + x / max(1.18,1.059*uAspect);
}
float mountainScale() {
  return .489*mix(.79,1.,smoothstep(.45,1.55,uAspect))*mix(1.,scale,.71);
}
// The near promontory intersects the plane a little below the distant shore.
float shore(float x) {
  float u=longitude(x);
  float rocks=(1.-smoothstep(.0,.323,u))*.0068+.005*(1.-smoothstep(.317,.322,u));
  return -mountainScale()*(rocks+.004*(1.-smoothstep(.28,.57,u))+.003*smoothstep(.68,.94,u));
}
