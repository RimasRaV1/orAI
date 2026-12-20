// Integrate a cloud layer in world space. The field is rotated relative to
// the camera so its lattice does not show up in strongly backlit clouds.
const mat3 windFrame=mat3(.80,.0,.60, .12,.98,-.16, -.588,.20,.784);
float density(vec3 q, float height, float coverage) {
  vec2 macro = textureLod(uVolume,q,0.).rg;
  float shape = macro.r + .14 * (macro.g-.5);
  float cap = smoothstep(.38,1.,height)*.45 + (1.-smoothstep(.0,.24,height))*.29;
  float d = shape - (.921 - .778*coverage) - cap;
  if (d < -.179) return 0.;
  vec2 detail = textureLod(uVolume,q.yzx*3.63+vec3(.12,.43,uTime*.0017),0.).rg;
  d += dot(detail-.5,vec2(.43,.19));
  vec2 erosion=textureLod(uVolume,q.zxy*10.31-vec3(uTime*.003,0.,0.),0.).rg;
  d+=dot(erosion-.5,vec2(.166,.10));
  return smoothstep(-.084,.224,d);
}
void main(){
  float h = vUv.y * .69;
  vec3 direction = vec3((vUv.x-.5)*uAspect - uParallax.x*.028, h - uParallax.y*.014, 1.);
  vec3 sun = windFrame*normalize(vec3((uSun.x-.5)*uAspect,max(.21,uSun.y),1.));
  float cover = clamp(max(uCloud, .66*uRain + .35*uSnow),0.,1.);
  if(h < .078 || cover < .009) {fragColor=vec4(0.);return;}
  float thickness=.156+.475*cover;
  float stepSize=thickness/(14.*max(.10,h));
  vec3 drift=vec3(-uWindScroll*.018,0.,uTime*.0012);
  float jitter = .11+.78*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float transmitted=1., illumination=0., base=0.;
  for(int i=0;i<14;i++){
    float y=(float(i)+jitter)/14.;
    vec3 p=direction*((1.+y*thickness)/max(.085,h));
    vec3 q=windFrame*(p*vec3(.246,.366,.246)+drift)+vec3(.09,.18,.53);
    float rho=density(q,y,cover);
    if(rho<.004)continue;
    float optical=rho*stepSize*(5.38+4.52*cover);
    float shadow1=textureLod(uVolume,q+sun*.024,0.).r;
    float shadow2=textureLod(uVolume,q+sun*.063,0.).r;
    float extinction=max(0.,(shadow1*.62+shadow2*.38) - .797 + .633*cover);
    float light=exp(-extinction*7.3*(1.05-y))*(.72+.28*y);
    float delta=transmitted*(1.-exp(-optical));
    illumination+=delta*light;
    base+=delta*y;
    transmitted-=delta;
    if(transmitted<.008)break;
  }
  float mask=smoothstep(.09,.211,h)*smoothstep(.008,.17,cover);
  fragColor=vec4(illumination*mask,base*mask,0.,(1.-transmitted)*mask);
}
