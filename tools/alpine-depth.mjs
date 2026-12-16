// Bake the two skyline coverages and the shared relative optical depth.
// The RGB inputs remain unchanged. Run from orai-soundscape with Node + FFmpeg.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('../src/visuals/terrain/', import.meta.url));
const width = 2172, height = 724;
const ff = (args, input) => execFileSync('ffmpeg', ['-v', 'error', ...args], {
  input, maxBuffer: 10 * 1024 * 1024,
});
function source(name) {
  const raw = ff(['-i', dir + name + '.png', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
  if (raw.length !== 3 * width * height) throw Error('Netikėti panoramos matmenys');
  return raw;
}
const dry = source('alpine'), ice = source('snowpack');
const out = Buffer.alloc(dry.length);
const sat = n => Math.max(0, Math.min(n, 1));
const ease = n => sat(n) ** 2 * (3 - 2 * sat(n));
const index = (x, y) => 3 * (x + width * y);

// Estimate local sky chromaticity just above the ridge. Only a continuous
// skyline may occlude the high sky. This keeps the blue-shadowed snow solid.
function skyline(rgb, winter) {
  for (let x = 0; x < width; x++) {
    let ridge = 0, solid = 0;
    let sky = rgb.subarray(index(x, 3), index(x, 3) + 3).slice();
    for (let y = 0; y < height; y++) {
      const i = index(x, y);
      const r = rgb[i], g = rgb[i+1], b = rgb[i+2];
      const difference = Math.hypot(r-sky[0], g-sky[1], b-sky[2], (b-r)-(sky[2]-sky[0]));
      const alpha = sat((difference-8)/(x<258 ? (winter ? 94 : 184) : 86));
      if (alpha < .08 && !solid) {
        sky = [r*.19+sky[0]*.81, g*.19+sky[1]*.81, b*.19+sky[2]*.81];
      }
      if (difference > 39) { solid++; if (!ridge) ridge = y; }
      else solid = 0;
      const interior = x < 258 ? solid > 42 || y > 229 : solid > 2 || y > 389;
      out[i+winter] = Math.round(255 * (interior ? 1 : alpha));
      if (interior) {
        for (let j=y+1; j<height; j++) out[index(x,j)+winter] = 255;
        break;
      }
    }
    for (let y=0; y<ridge-2; y++) out[index(x,y)+winter]=0;
    if (ridge < 60 || ridge > 390) throw Error('Horizonto matavimas ' + x + ' ' + ridge);
  }
}
skyline(dry, 0);
skyline(ice, 1);

// Control lines follow the overlapping headlands. Refine their edges with
// the relative blue extinction of foliage in neighbouring depth bands.
function line(x,points) {
  for (let k=2; k<points.length; k+=2) {
    if (x<=points[k]) return points[k-1]+(points[k+1]-points[k-1])*
      sat((x-points[k-2])/(points[k]-points[k-2]));
  }
  return points.at(-1);
}
const near = [0,0,206,80,306,262,395,340,414,303,480,416,538,428,624,474,664,508,700,660,758,720];
const mid = [0,125,271,227,436,301,535,367,640,401,809,466,893,514,982,555,1076,603,1188,663,1274,702];
const right = [1450,708,1510,642,1616,617,1732,591,1937,520,2052,503,2172,455];
for (let x=0; x<width; x++) {
  const a=line(x,near), b=line(x,mid), c=line(x,right);
  for (let y=0; y<height; y++) {
    const i=index(x,y);
    // Project the receding forest belt on both sides. Keep a continuous
    // depth prior across shadows within a grove, refining only the last
    // few metres at a treeline using local atmospheric blue.
    const cool = ease((dry[i+2]-dry[i]+6)/83);
    const fore = ease((y-a+64-28*cool)/110);
    const pines = ease((y-b+68-18*cool)/111);
    const cape = ease((y-c+67-17*cool)/105);
    const valley = Math.exp(-(((x-987)/400)**2));
    let z = .65 + .32*valley + .013*cool - .18*ease((y-400)/250);
    z += (.18+.21*sat((x-480)/700)+.017*cool-z)*pines;
    z += (.23-.12*sat((x-1510)/650)+.012*cool-z)*cape;
    z += (.024+.046*x/700-z)*fore;
    out[i+2]=Math.round(255*sat(z));
  }
}
// Bilateral smoothing keeps branches in front of the veil without letting
// the sampling grid show through. Only filter depth, never the two skylines.
const depth = Buffer.from(out);
for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
  const i=index(x,y);
  let sum=0, weight=0;
  for (let t=Math.max(0,y-4); t<=Math.min(height-1,y+4); t++) {
    for(let s=Math.max(0,x-4); s<=Math.min(width-1,x+4); s++) {
      const j=index(s,t);
      const delta= (dry[j]-dry[i])*.3+(dry[j+1]-dry[i+1])*.52+(dry[j+2]-dry[i+2])*.18;
      const w=(5-Math.abs(s-x))*(5-Math.abs(t-y))/(1+delta*delta*.00053);
      sum+=depth[j+2]*w;
      weight+=w;
    }
  }
  out[i+2]=Math.round(sum/weight);
}
ff(['-y','-f','rawvideo','-pix_fmt','rgb24','-s',width+'x'+height,'-i','-','-frames:v','1','-compression_level','9',dir+'depth.png'],out);
console.log('Du siluetai ir optinis gylis',width,height);
