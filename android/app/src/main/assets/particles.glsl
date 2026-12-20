// Each streak or flake falls in a continuous, wind-sheared world grid.
float particles(vec2 p,float layer,bool snow) {
  float speed=(snow?.052:1.04)*(.68+.69*layer);
  float zoom=mix(49.,16.,layer);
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
