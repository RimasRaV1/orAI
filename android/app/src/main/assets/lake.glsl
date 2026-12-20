uniform sampler2D uCoast;
uniform vec4 uRipples[12];

vec2 projected(vec2 p){
  return vec2(.5+p.x/uAspect,(p.y/scale+.02)/uFrame);
}
vec3 field(vec2 ray,float mip){
  vec2 uv=projected(ray);
  // Mirror the narrow off-camera strip instead of dragging the edge texel.
  return textureLod(uCoast,1.-abs(1.-abs(uv)),mip).rgb;
}
// Four directions in each gravity wave band. Use phase speeds proportional
// to sqrt(wavelength) and integrate out waves smaller than a pixel.
vec2 slope(vec2 q,float time,float footprint,float phase){
  const vec4 kx=vec4(-.66,.86,.32,-.24);
  const vec4 kz=vec4(.75,.51,.947,.97);
  const vec4 k=vec4(.64,.839,1.136,1.65);
  vec4 band=cos(k*(q.x*kx+q.y*kz)-sqrt(k)*time+phase*vec4(.1,1.2,2.3,3.4));
  band*=1.-smoothstep(vec4(.8),vec4(3.2),footprint*k);
  return vec2(dot(band,kx),dot(band,kz));
}
// Shallow arms freeze first. All grain and fractures are fixed in the
// lake plane. Only the snow blowing over the ice moves with the wind.
vec3 frozenLake(vec3 water, vec2 p, float bank, float front){
  float extent=uLake.x, melt=uLake.y;
  float inv=.885/(.076-p.y);
  vec2 q=vec2(p.x,1.)*inv;
  float footprint=inv*inv*scale/uResolution.y;
  vec2 axis=mat2(.824,.566,-.566,.824)*q;
  float under=fractal(axis*.86);
  float mottling=fractal(axis*2.86+under*.37);
  float fleck=textureLod(uVolume,vec3(axis*2.56,.69),0.).r;
  float speck=hash(gl_FragCoord.xy);
  float u=longitude(p.x);
  float delta=(u-.542)*1.97+.125*(under-.51);
  float bankDepth=max(0.,(bank-p.y)/(.32*scale));
  float basin=sat(1.12*pow(bankDepth,.81)*(1.-.91*sq(delta)));
  basin-=.146*gauss((u-.193)*6.)*gauss((front-.324)*3.9);
  // The melting front loosens into separate floating sheets and leads.
  float holes=fractal(q*1.86+vec2(under,1.2*mottling));
  float defects=.35*(under-.5)+.24*(mottling-.5)+.059*(fleck-.5)+.011*(speck-.5);
  float at=sat(.034+.88*basin+defects*smoothstep(.0,.132,front));
  float weaken=smoothstep(.026,.66,melt)*(1.-smoothstep(.89,1.,extent));
  at=mix(at,.52+1.27*(holes-.5)+.39*(mottling-.5)+.064*(fleck-.5)+.24*(basin-.5),weaken*.93);
  float distanceToIce=extent-clamp(at,.014,.967);
  float sheet=smoothstep(-.012,.014,distanceToIce);
  if(sheet<.001)return water;

  vec2 wrinkle=textureLod(uVolume,vec3(axis*.67,.421),0.).rg-.5;
  wrinkle.y=.52*wrinkle.y;
  vec2 reflected=vec2(p.x,-p.y+2.*bank)+wrinkle*(.00087+.0011*front);
  vec3 mirror=field(reflected,.19+.88*front+mottling*1.1);
  float light=day*(1.-storm*.39);
  vec3 tint=mix(vec3(.062,.13,.21),vec3(.179,.339,.435),light);
  vec3 frostLight=mix(vec3(.192,.282,.39),vec3(.796,.88,.951),light);
  tint=mix(tint,halo*vec3(.73,.798,.86),sunset*.42);
  frostLight=mix(frostLight,halo,sunset*.41);
  tint=mix(tint,haze,overcast*.32+fog*.45);
  frostLight=mix(frostLight,haze,overcast*.36+fog*.36);
  float depth=smoothstep(.0,.43,distanceToIce);
  vec2 v=vec2(.96*q.x+.323*q.y,q.y*4.71-.38*q.x);
  float streak=fractal(v*1.31+under*.79);
  float ridges=fractal(v*5.4+streak*.42);
  float milky=smoothstep(.38,.82,.34*under+.25*mottling+.24*streak+.17*ridges+.11*depth);
  float body=.14+.45*front+.15*depth+.1*milky-.114*melt;
  vec3 glass=mix(mirror*vec3(.831,.944,.99),tint,sat(body));
  glass=mix(glass,frostLight,sq(milky)*(.37-.23*melt));
  glass+=frostLight*(.039*(speck-.51)+.034*(fleck-.46));
  // Pressure fissures branch along long shear lines beneath the glass.
  // Fade below the pixel footprint to keep the horizon quiet.
  vec2 bend=q+.043*wrinkle+.025*(mottling-.48)+.005*(fleck-.5);
  float cut=bend.y-.39*bend.x-2.947;
  float spur=bend.y+1.32*bend.x-4.22;
  float fork=bend.y+.198*bend.x-2.515;
  float vein=min(abs(cut),max(-cut,abs(spur)));
  vein=min(vein,max(cut,abs(fork)));
  float width=.002+.0016*under+.49*footprint;
  float seam=gauss(vein/width)*(.23+.62*mottling)+.12*gauss(vein/(5.*width));
  float small=abs(fract(dot(bend,vec2(-1.041,.344))+.079*under)-.5);
  seam+=.44*gauss(small/(.44*width))*smoothstep(.32,.78,mottling);
  seam*=smoothstep(.15,.85,extent)*(1.-smoothstep(.006,.031,footprint));
  glass+=frostLight*(.74*seam+.19*gauss(distanceToIce*56.));
  float crystal=smoothstep(.77,1.07,fleck+.23*(speck-.5))*front;
  glass+=crystal*frostLight*.235;
  // Snow collects in shallow ridges. Sastrugi expose strips of blue ice.
  float powder=.21*under+.37*streak+.21*mottling+.21*ridges+.105*(fleck-.5);
  float deposited=sqrt(uLake.z)*(.76+.24*depth)*(1.-.43*melt);
  float pack=smoothstep(.674-.306*deposited,.742-.306*deposited,powder)*smoothstep(.0,.079,uLake.z);
  vec3 snow=frostLight*(.95+.238*(streak-.43)+.101*(ridges-.48)+.052*(speck-.45));
  snow+=halo*(.032+.13*(ridges-.46))*day*(1.-overcast);
  float lee=(1.-smoothstep(.003,.09,bankDepth))*(.45+.55*sq(delta));
  snow=mix(snow,vec3(.31,.434,.627)*(.21+.79*day),lee*(1.-fog));
  snow=mix(snow,mirror,.036+.125*melt+.059*(1.-front));
  vec3 plate=mix(glass,snow,pack);
  if(uWind>.1 && uLake.z>.02){
    vec2 drift=v*vec2(.55,4.1)+vec2(-uWindScroll*1.35,streak*.83);
    float wisp=smoothstep(.486,.84,fractal(drift));
    plate=mix(plate,frostLight,wisp*sat(uWind*1.6)*deposited*.66);
  }
  plate+=flash(p)*vec3(.37,.468,.726);
  plate=mix(plate,haze,(.16+.66*fog)*exp(-front*4.1));
  return mix(water,plate,sheet);
}

vec3 lake(vec2 p, float bank) {
  float depth=-p.y, front=sat(depth/(.32*scale));
  // Above this limit even the last opening has closed.
  if(uLake.x>=.982)return frozenLake(vec3(0.),p,bank,front);
  float beyond=max(bank-p.y,0.);
  vec2 world=vec2(p.x,1.)/(.013+depth);
  float fp=scale/(uResolution.y*sq(.013+depth));
  float t=uTime;
  vec2 drift=vec2(.44*uWindScroll,t*.125);
  vec2 swell=textureLod(uVolume,vec3(world*.116+drift*.2,t*.019),0.).rg-.5;
  float gust=textureLod(uVolume,vec3(world*.047-drift*.064,.032),0.).r;
  vec2 q=world+swell*.052;
  vec2 waves=slope(q*12.2,t*3.38,fp*12.2,2.33)*.44;
  waves+=slope(q*39.6,t*6.1,fp*39.6,4.91)*.4;
  waves+=slope(q*109.,t*10.1,fp*109.,8.7)*.29;
  vec2 cap=textureLod(uVolume,vec3(q*vec2(.73,1.48)-drift*1.24,.52+t*.28),0.).rg-.5;
  vec2 gradient=swell*1.14+waves+cap*(1.-smoothstep(.009,.095,fp))*(1.22+.81*uRain);
  float impact=0.;
  if(uRain>.008) {
    for(int i=0;i<12;i++) {
      vec4 r=uRipples[i];
      vec2 d=vec2(p.x-(r.x-.5)*uAspect,(depth/scale-r.y)/max(.1,r.y));
      float radius=length(d);
      float wave=radius-r.z*(.007+.076*r.y);
      if(abs(wave)<.007)impact+=sin(wave*1250.)*gauss(wave*363.)*(1.-r.z)*r.w;
    }
    gradient.y+=impact*1.36;
  }
  float amp=(.00125+.041*rough*rough+.012*rough)*(.47+.98*gust)*smoothstep(0.,.022,beyond);
  vec3 normal=normalize(vec3(amp*gradient.x,1.,amp*gradient.y));
  vec3 incident=normalize(vec3(p,1.));
  vec3 ray=reflect(incident,normal);
  vec2 hit=ray.xy/max(ray.z,.12);
  hit.y=max(bank,hit.y+2.*bank);
  float blur=clamp((.44+rough*3.4)*(.56+.71*gust)+.27*front,.0,4.);
  vec3 reflection=field(hit,blur);
  float f=.021+.979*pow(1.-sat(dot(-incident,normal)),5.);
  vec3 deep=mix(vec3(.026,.071,.11),vec3(.031,.198,.22),day);
  deep=mix(deep,haze,.315*fog+.06*overcast);
  float turbidity=sat(.13+.28*rough+.09*uSurface.x);
  vec3 water=mix(deep,reflection*vec3(.926,.968,1.),.73+.23*f);
  water=mix(water,deep,(1.-f)*turbidity);
  water=mix(water,reflection, fog*(1.-smoothstep(0.,.127,depth)));
  water+=abs(impact)*.16*ICE;
  // Off-axis glitter samples the illuminated sky above the actual ridgeline.
  vec2 source=mix(vec2(uAspect*uMoon.y,uMoon.z*scale),sun,day);
  float alignment=gauss((hit.x-source.x)/(.011+amp*1.18))*gauss((hit.y-source.y)/(.009+amp*2.2));
  float radiance=smoothstep(.81,.993,field(source,1.).g);
  water+=halo*alignment*radiance*(.27+day*1.65)*(1.-overcast)*(1.-fog);
  // Wind-driven roughness and subsurface light below the crests.
  water+=ICE*(.04+.09*day)*rough*(cap.x+.74*cap.y)*smoothstep(.02,.38,front);
  water+=ICE*sq(sat(gradient.y-.67))*(.06+.116*day)*rough;
  water+=vec3(.32,.396,.58)*flash(p)*(.24+.21*gradient.y);
  if(uLake.x>.001)return frozenLake(water,p,bank,front);
  return water;
}
float particles(vec2 p,float layer,bool snow);
void main(){
  atmosphere();
  float waterDepth=sat((WATERLINE-vUv.y)/WATERLINE);
  vec2 waterShift=vec2(uParallax.x*.026*waterDepth, uParallax.y*.012*waterDepth);
  vec2 p=vec2((vUv.x-.5)*uAspect+waterShift.x,(vUv.y-WATERLINE)*scale+waterShift.y);
  float bank=shore(p.x);
  vec3 color=p.y>=bank?field(p,0.):lake(p,bank);
  vec2 corner=(vUv-.5)*vec2(1.51,1.25);
  color*=1.-.161*dot(corner,corner);
  color*=1.+(.085*day+.026*night)*(color-.55);
  float grain=(hash(gl_FragCoord.xy)-.5)*(.009+.005*night);
  if(max(uSnow,uRain)>.001){
    bool snow=uSnow>uRain;
    float a=particles(p,.11,snow)+particles(p,.49,snow)+particles(p,.91,snow);
    color=mix(color,ICE*(.55+.53*day),sat(a*(snow?1.:.47)));
  }
  fragColor=vec4(clamp(color+grain,0.,1.),1.);
}
// Each streak or flake falls in a continuous, wind-sheared world grid.
float particles(vec2 p,float layer,bool snow) {
  float speed=(snow?.052:1.04)*(.68+.69*layer);
  float zoom=mix(49.,16.,layer);
  p+=uParallax.xy*vec2(.042,-.024)*layer;
  p.x+=uWind*p.y*(snow?.87:.26);
  if(snow)p.x+=.014*sin(uTime*1.35+layer*72.+p.y*7.)+.007*cos(12.*p.y+uTime*.56);
  p.y+=uTime*speed;
  vec2 cells=p*vec2(zoom,snow?zoom:zoom*.41);
  vec2 id=floor(cells)+layer*198.;
  float seed=hash(id);
  float amount=snow?uSnow:uRain;
  if(seed>amount*.56)return 0.;
  vec2 d=(fract(cells)-.23-.54*vec2(hash(id-67.),hash(id+8.)))/vec2(zoom,snow?zoom:zoom*.41);
  float width=(snow?.00054:.00022)+layer*layer*(snow?.00212:.00039);
  float radius=length(d/vec2(max(.61/uResolution.y,width),snow?width*1.12:.006+layer*.017));
  return exp(-radius*radius)*(.24+.54*layer);
}
