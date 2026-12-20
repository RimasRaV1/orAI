uniform sampler2D uSummer;
uniform sampler2D uWinter;
uniform sampler2D uDepth;
uniform sampler2D uClouds;
uniform vec3 uReady;

vec3 stars(vec2 p){
  vec3 result=vec3(0.);
  for(int i=0;i<3;i++){
    float fi=float(i),grid=54.+fi*51.;
    vec2 q=p*grid,cell=floor(q);
    float h=hash(cell+fi*42.);
    vec2 offset=vec2(hash(cell+6.7),hash(cell-9.2));
    vec2 d=(fract(q)-.12-.76*offset)/grid;
    float lum=pow(h,45.);
    float radius=max(.52/uResolution.y,(.00029+.00047*lum)*(1.-.11*fi));
    float star=exp(-dot(d,d)/(radius*radius));
    float shimmer=.87+.13*cos(76.*h+uTime*offset.x*1.6);
    result+=star*shimmer*(.12+.82*lum)*step(.936+.013*fi,h)*mix(ICE,vec3(1.,.85,.68),offset.y);
  }
  return result;
}
// Integrate along two folded curtains. The magnetic rays converge above
// the frame, and shorter green emissions sit below a diffuse red fringe.
vec3 aurora(vec2 p){
  float amount=uKp*night*(1.-fog);
  if(amount<.015)return vec3(0.);
  vec3 glow=vec3(0.);
  float t=uTime*.034;
  for(int i=0;i<2;i++){
    float k=float(i);
    float x=(p.x-.058*p.y)/(.99-.264*p.y)+k*2.56;
    float arc=.226+.085*sin(x*4.15+.38+t)+.185*k+.04*sin(6.7*x-t);
    float fold=fractal(vec2(3.4*x-t,.33*t));
    float base=arc+.118*(fold-.5);
    float ray=noise(vec2(44.*x+3.*fold-2.*t,t*1.4));
    float fine=noise(vec2(x*249.-8.*t,t*3.));
    float veil=.192+.336*ray+.091*fine+.834*fold;
    for(int j=0;j<8;j++){
      float z=float(j)/8.;
      float edge=base+.11*z+.027*sin(x*11.+4.*z+2.*t)+.047*sin(x*3.4+5.*z-t);
      float y=p.y-edge;
      float light=exp(-max(0.,y)*10.3)*smoothstep(-.012,.026,y);
      vec3 tint=mix(vec3(.15,.942,.611),vec3(.674,.245,.716),smoothstep(.023,.206,y));
      glow+=tint*light*(.068+.095*fold)*veil/(1.+1.4*k);
    }
    glow+=vec3(.032,.112,.088)*gauss((p.y-base)*6.)*veil;
  }
  return glow*amount*(1.+uAudio.y*.17);
}
vec3 sky(vec2 p,bool visibleSky){
  float y=max(p.y,0.);
  float clear=1.-smoothstep(.56,.976,uCloud);
  float sunDist=length(p-sun);
  float nearLight=exp(-sunDist*3.5);
  float veil=exp(-y*4.6);
  vec3 zenith=mix(vec3(.08,.286,.526),vec3(.142,.392,.613),warmth);
  zenith=mix(zenith,vec3(.116,.208,.408),sunset);
  vec3 blue=mix(zenith,vec3(.809,.894,.949),exp(-y*3.18));
  vec3 twilight=mix(vec3(.96,.481,.357),vec3(1.,.822,.502),nearLight);
  blue=mix(blue,twilight,sunset*exp(-max(y-.126,0.)*3.27));
  vec3 dark=mix(vec3(.018,.041,.11),vec3(.17,.324,.481),veil);
  vec3 col=mix(dark,blue,day);
  col=mix(col,haze,veil*.55);
  // Wind-sheared ice crystals at the tropopause.
  vec2 uv=vec2(p.x,1.)/max(.118,y);
  vec2 hi=vec2(uv.x+.24*uv.y,uv.y*.79)-vec2(uWindScroll*.036,0.);
  float shear=fractal(hi*.98);
  float cirrus=fractal(hi*vec2(1.92,7.3)+vec2(shear,3.5*shear));
  float threads=fractal(hi*vec2(3.7,26.)+shear*10.);
  float high=smoothstep(.531,.82,cirrus*.54+threads*.24+shear*.36);
  col=mix(col,halo,day*high*(.032+uCloud*.87)*clear);
  if(night>.01 && clear>.015){
    vec2 m=(p-vec2(uMoon.y*uAspect,uMoon.z*scale))/.0093;
    float r=length(m);
    col+=moonlight*(.215*exp(-r*.24)+.149*exp(-r*.046))*(.16+.84*sq(sin(uMoon.x*3.14159)));
    if(r<1.16) {
      vec3 normal=vec3(m,sqrt(max(0.,1.-r*r)));
      float a=6.28318*uMoon.x;
      float phase=smoothstep(-.08,.08,dot(normal,vec3(sin(a),.08,-cos(a))));
      col+=moonlight*(1.-smoothstep(.914,1.09,r))*(.068+phase*(.98+.43*fractal(m*4.7)));
    }
    col+=stars(p)*night*clear*smoothstep(.1,.38,y)*smoothstep(.94,1.1,r);
    col+=aurora(p);
  }
  float sunlight=day*smoothstep(-.015,.032,uSun.y)*(1.-fog)*clear;
  vec3 solar=halo*sunlight;
  col+=solar*(.285*nearLight+.37*exp(-sunDist*12.5));
  vec2 st=vec2(.5+p.x/uAspect,y/.69);
  vec4 volume=textureLod(uClouds,st,0.);
  float op=max(volume.a,smoothstep(.87,1.,uCloud)*smoothstep(.035,.156,y)*.95);
  float lit=volume.r/max(.001,op);
  float height=volume.g/max(.001,op);
  vec3 ambient=mix(vec3(.4,.51,.657),vec3(.249,.323,.402),overcast);
  vec3 top=mix(vec3(1.055,1.04,1.018),vec3(.806,.839,.886),overcast);
  ambient=mix(ambient,vec3(.29,.226,.348),sunset);
  top=mix(top,vec3(1.16,.684,.379),sunset);
  float details=fractal(p*vec2(23.,39.)-vec2(uWindScroll*.251,0.));
  float scattering=sat(.045+.942*lit+.388*height+.168*(details-.5));
  vec3 deck=mix(ambient,top,scattering);
  deck+=solar*(.105+nearLight)*nearLight*(1.-op*.84);
  vec3 nightCloud=mix(vec3(.044,.063,.116),vec3(.316,.389,.481),scattering);
  nightCloud+=vec3(.186,.105,.065)*exp(-y*6.);
  deck=mix(nightCloud,deck,day)*(1.-storm*.4);
  deck+=flash(p)*vec3(.58,.685,.976)*(.29+.92*lit)*gauss((y-.44)*3.);
  deck=mix(deck,haze,.88*exp(-y*6.8));
  col=mix(col,deck,op);
  col+=solar*(1.-.998*op)*(exp(-53.*sunDist)*1.05+2.2*(1.-smoothstep(.0067,.008,sunDist)));
  col=mix(col,haze,(.65+.33*veil)*fog);
  float shroud=smoothstep(.21,.87,fog+uRain*.62+uSnow*.68+overcast*.08);
  col=mix(col,haze,shroud*exp(-max(0.,y-.155)*5.));
  col+=vec3(.164,.082,.036)*night*overcast*exp(-y*5.5)*gauss(p.x*2.7);
  if(flare>.002) {
    vec2 uvBolt=vec2(.5+p.x/uAspect, .68-p.y/scale);
    col+=vec3(.23,.302,.472)*flash(p);
  }
  return col;
}
vec3 hamlet(vec2 p){
  if(night<.02 || p.y>.045)return vec3(0.);
  vec3 col=vec3(0.);
  for(int i=0;i<2;i++) {
    float k=float(i);
    float u=p.x*(154.+81.*k)+k*17.;
    float seed=hash(vec2(floor(u),k+2.));
    float cluster=smoothstep(.384,.63,noise(vec2(floor(u)*.077,1.6+k)))*smoothstep(.32,.65,hash(vec2(floor(u)*7.56,k)));
    float y=.0018+k*.003+sq(seed)*.007;
    float d=length(vec2((fract(u)-.09-.82*seed)/(154.+81.*k),p.y-y));
    float light=(1.04*gauss(d*1637.)+.144*gauss(d*427.)+.086*gauss(d*106.))*cluster;
    col+=mix(vec3(1.,.46,.136),vec3(1.,.844,.615),seed)*light*(.43+1.28*seed);
  }
  return col* (gauss((p.x-.125)*10.)+.38*gauss((p.x-.29)*19.))*night*(1.-fog*.92)*(1.-storm*.29);
}
vec3 terrain(vec3 pigment, float depth, vec2 p){
  float y=max(0.,p.y);
  float l=dot(pigment,vec3(.225,.678,.097));
  float trees=smoothstep(.014,.174,pigment.g-pigment.b)*smoothstep(-.014,.064,pigment.g-pigment.r);
  float grove=fractal(vec2(p.x*9.,p.y*6.)+depth*1.87);
  float deciduous=gauss((longitude(p.x)-.177)*23.)+.61*gauss((longitude(p.x)-.298)*47.);
  float leaves=smoothstep(.073,.243,pigment.r-pigment.b)*(.34+.94*grove)*(.18+.82*deciduous);
  pigment=mix(pigment,vec3(l),.071+.293*overcast+.49*uSeason.x*trees);
  pigment+=uSeason.w*trees*vec3(.475,-.053,-.075)*leaves;
  pigment*=1.+vec3(-.027,.062,.096)*trees*(uSeason.y+uSeason.z);
  // Sun and shade have different colours. On an overcast day the blue
  // skylight fills in hollows, with a smaller warm component on ridges.
  float band=fractal(vec2(p.x*2.7-.21*uWindScroll-depth,y*4.+.15*depth));
  float direct=(1.-overcast)*(1.-fog)*mix(1.,smoothstep(.248,.63,band),sat(uCloud*2.));
  float lit=smoothstep(.073,.875,l);
  // At low solar elevations the last direct light only grazes the peaks.
  // Snow within the terrain's own shadow is illuminated by the blue sky.
  float ridgeLight=smoothstep(.09,.303, y+.062*(band-.5)+.121*(lit-.5));
  float lowSun=sunset*(1.-overcast)*(1.-fog);
  vec3 sunColor=mix(halo,vec3(1.,.784,.637),lowSun*.59);
  vec3 shadow=mix(vec3(.813,.906,1.),vec3(.655,.756,.935),sunset);
  vec3 diffuse=mix(shadow,vec3(1.04,1.033,1.004)*sunColor,sat(.29+lit+sunset*.24));
  diffuse=mix(diffuse,vec3(.479,.59,.803),lowSun*(1.-ridgeLight)*.93);
  vec3 base=pigment*mix(vec3(.622,.706,.794),diffuse,direct);
  base+=vec3(.024,.028,.039)*(1.-.7*lit);
  base*=1.-.15*uSurface.x*(1.-lit);
  base+=uSurface.y*lit*ICE*.055;
  float moonPower=sq(sin(uMoon.x*3.14159))*smoothstep(.005,.245,uMoon.z)*(1.-overcast);
  vec3 moon=vec3(.136,.212,.339)+vec3(.096,.115,.113)*moonPower+vec3(.001,.084,.039)*uKp;
  base=mix((pigment*.95+.029)*moon+vec3(.007,.012,.021),base,day);
  base*=1.-.31*storm;
  base+=flash(p)*vec3(.51,.623,.921)*(.075+.53*l);
  // The near forest cuts through the veil. Narrow wind-driven streaks of
  // orographic cloud can spill across the upper slopes and out of the pass.
  float mist=fractal(vec2(p.x*4.56-uWindScroll*.235,y*18.74+uTime*.008)+depth*.16);
  float ragged=fractal(vec2(p.x*9.62-uWindScroll*.48,y*37.4+mist*1.26));
  float valley=gauss(y*(8.2-3.8*fog));
  float air=depth*(.063+.264*overcast+.82*uRain+1.08*uSnow+fog*3.85);
  air+=depth*(.123+2.05*fog+.18*uRain)*valley*(.2+1.44*mist);
  air+=fog*(.12+valley*1.15)*(.016+mist);
  float stratus=sat(fog+.76*uRain+.72*uSnow+.43*overcast);
  float ceiling=.247+.096*noise(vec2(p.x*2.-uWindScroll*.21,0.3))-.085*stratus;
  float banks=smoothstep(.341,.742,mist*.71+ragged*.37)*gauss((y-ceiling)*7.8);
  air+=stratus*(.073+1.96*banks)*smoothstep(.12,.68,depth);
  air+=smoothstep(.19,.4,y)*.77*stratus*depth;
  vec3 scatter=haze*mix(.966,.82,smoothstep(.128,.38,y)*stratus);
  scatter+=halo*day*(1.-fog)*(1.-overcast)*exp(-length(p-sun)*5.7)*.24;
  scatter+=vec3(.253,.118,.047)*night*valley*gauss((p.x-.14)*3.6);
  scatter+=vec3(.3,.378,.55)*flash(p);
  base=mix(base,scatter,1.-exp(-air));
  // Low ceilings cross the skyline. Match the radiance of the same
  // parcel of cloud on both sides, avoiding pale cutout summits in rain.
  float low=smoothstep(.28,.98,stratus)*smoothstep(.204,.596,depth);
  low*=smoothstep(.076,.363,y+(ragged-.43)*.14+(mist-.5)*.139);
  float hiding=max(smoothstep(.27,.88,fog)*smoothstep(.33,.73,depth),low);
  if(hiding>.001)base=mix(base,sky(p,false),hiding);
  base+=hamlet(p)*smoothstep(.23,.39,depth);
  return base;
}

void main(){
  atmosphere();
  float overscan=1.-.042*uParallax.z;
  vec2 uv=(vUv-.5)*overscan+.5;
  vec2 p=vec2((uv.x-.5)*uAspect,(uv.y*uFrame-.02)*scale);
  vec2 pSky=p-vec2(uParallax.x*.018,uParallax.y*.010);
  float dx=0.;
  dx+=uWind*.0015*sin(29.*p.x+uTime*2.)*smoothstep(.0,.04,p.y)*(1.-smoothstep(.09,.17,p.y));
  if(warmth>.015)dx+=(noise(p*vec2(31.,114.)+uTime*.41)-.5)*.00117*warmth*gauss(p.y*9.);
  vec2 baseSt=vec2(longitude(p.x+dx),.9041-p.y/mountainScale());
  float lod=max(0.,log2(2172.*uAspect/(max(1.18,1.059*uAspect)*uResolution.x))-.21);
  vec2 st=baseSt;
  if(uParallax.z>.001){
    // Sample coarse depth map (b=0 near shore/pines, b=1 far alpine summits)
    // and shift foreground layers more than distant ridges for true 3D depth.
    float zCoarse=textureLod(uDepth,clamp(baseSt,0.,1.),lod+1.).b;
    float nearness=1.-zCoarse;
    vec2 shift=vec2(uParallax.x*.034,-uParallax.y*.020)*(.22+.78*nearness);
    vec2 st1=clamp(baseSt+shift,0.,1.);
    // Refine once at the shifted sample to keep foreground silhouettes crisp.
    float zRefined=textureLod(uDepth,st1,lod+.5).b;
    float nearRefined=mix(nearness,1.-zRefined,.55);
    st=clamp(baseSt+vec2(uParallax.x*.034,-uParallax.y*.020)*(.22+.78*nearRefined),0.,1.);
  }
  vec3 maps=textureLod(uDepth,st,lod).rgb;
  float z=maps.b;
  vec3 col=vec3(0.);
  if(maps.r+maps.g>.001 && uReady.x>.0) {
    vec3 bare=textureLod(uSummer,st,lod).rgb;
    vec3 ice=textureLod(uWinter,st,lod).rgb;
    // Branch tips and ledges catch the first snow. Full cover exposes
    // the actual snow-laden crowns, including their new silhouettes.
    float high=smoothstep(.116,.362,p.y)*smoothstep(.43,.74,z);
    float pack=max(uWeather.w,max(uSurface.z*.08,frost*.04))+.052*high*uSeason.x;
    float deposit=ice.g-.4*bare.g;
    float mask=deposit*.56+.19*high+.17*noise(p*vec2(22.,19.));
    float amount=smoothstep(.68-.9*sqrt(pack),.946-.9*sqrt(pack),mask)*smoothstep(.0,.135,pack);
    amount=max(amount,smoothstep(.42,.67,pack));
    if(uReady.y<.5)amount=1.;
    if(uReady.z<.5)amount=0.;
    float a=mix(maps.r,maps.g,amount);
    // Dormant foliage loses its summer yellows well before the snow
    // completely buries the understory.
    float cold=sat(.49*uSeason.x+.53*sqrt(pack)+.50*uSeason.y*(1.-smoothstep(.016,.34,uLand.z)))*smoothstep(.63,.96,maps.r);
    bare=mix(bare,vec3(.853,.959,1.04)*dot(bare,vec3(.24,.64,.12)),cold);
    // Use the leaf pigments and the local elevation. Pale scree and snow
    // are poor candidates for a vegetation mask even on the nearer bank.
    float light=dot(bare,vec3(.26,.64,.1));
    float chroma=bare.g-bare.b;
    float living=smoothstep(.009,.098,chroma)*smoothstep(-.068,.025,bare.g-bare.r);
    float shoreLight=1.-smoothstep(.001,.056,p.y-shore(p.x));
    float sunlit=smoothstep(.085,.42,light);
    float needles=smoothstep(.013,.096,bare.g-bare.r)*(1.-sunlit);
    float cover=fractal(vec2(p.x*17.,p.y*28.)+z*.468);
    float herbs=sat(.12+.6*sunlit+.25*cover+.33*shoreLight-.34*needles);
    float dry=sat(uLand.y*(.5+.83*herbs+.56*(cover-.48)));
    vec3 straw=vec3(1.285,1.026,.644)*light+vec3(.045,.024,.003);
    bare=mix(bare,straw,dry*living*(.17+.46*herbs)*(.51+.49*sunlit)*(.72+.28*max(shoreLight,smoothstep(.31,.49,light))));
    float bloom=uLand.z*(1.-uLand.y)*living*(.56+.44*sunlit);
    bare+=vec3(-.079,.072,-.008)*bloom*(.7+.35*uSeason.y);
    float damp=smoothstep(.56,.92,uLand.x);
    float stone=(1.-living)*smoothstep(.49,.89,maps.r)*(1.-smoothstep(.48,.82,light));
    bare*=1.-damp*(.143+.178*shoreLight)*stone*(1.-high);
    bare+=vec3(.068,.039,.021)*uLand.y*shoreLight*(.28+.72*sunlit);
    // Rime catches on bright, exposed needles and stone edges first.
    float rim=smoothstep(.046,.44,deposit+.15*(cover-.4));
    float white=uLand.w*rim*(.15+.28*herbs)*(.45+.55*sunlit);
    bare=mix(bare,vec3(.79,.869,.924),white);
    vec3 pigment=mix(bare,ice,amount);
    vec3 key=mix(vec3(.663,.806,.968),vec3(.608,.785,.986),amount)+vec3(.251,.139,.016)*st.y;
    pigment=clamp((pigment-key*(1.-a))/max(.06,a),0.,1.);
    float coverage=a*uReady.x;
    if(coverage<.999)col=sky(pSky,true);
    col=mix(col,terrain(pigment,z,p),coverage);
  } else col=sky(pSky,true);
  // Compress highlights once so the camera and the reflection agree.
  vec3 bright=max(col-.825,vec3(0.));
  col=min(col,vec3(.825))+.175*(1.-exp(-bright/.175));
  fragColor=vec4(col,1.);
}
