// HD 层的后期：环境光遮蔽 → 体积光（沿视线步进，采太阳阴影图 + 进光口）→ 超采样合成 → 泛光 → 轻移轴 → 调色。
// 输入 = 线性 HDR 场景（按 ss 倍分辨率渲染），输出直接上屏。
import * as THREE from "three";
import { GLSL_LIB, GLSL_SKY } from "./lib.js";
import { snapOrthographicCamera } from "./pixel-camera.js";

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const IGN = `float ign(vec2 fc){ return fract(52.9829189 * fract(dot(fc, vec2(.06711056, .00583715)))); }`;
// 环境光遮蔽：正交相机深度是线性的，直接在视空间里撒半球采样
// uPj（各趟共用）：x = 1 透视相机（世界地图的环绕镜头）/ 0 正交，y = 近平面，z = 远平面，w = 体积光最多步进多远。
// 透视相机的深度不是线性的，先换回“沿视线方向离相机多远”；正交那一支的算式一个字没动（原来几张地图的画面逐像素不变）
const LINZ = `uniform vec4 uPj; float linZ(float d){ return uPj.x > .5 ? uPj.y * uPj.z / (uPj.z - d * (uPj.z - uPj.y)) : d * uZR; }`;
const FS_AO = `uniform sampler2D tD; uniform vec2 uSize; uniform float uZR; uniform vec2 uPx, uOff; varying vec2 vUv;
${IGN}
${LINZ}
vec3 P(vec2 uv){ float z = linZ(texture2D(tD, uv).r); return vec3((uv - .5) * uSize * (uPj.x > .5 ? z : 1.), -z); }
vec2 Q(vec3 s){ return s.xy / (uSize * (uPj.x > .5 ? -s.z : 1.)) + .5; }
void main(){
  vec3 p = P(vUv);
  vec3 dx = P(vUv + vec2(uPx.x, 0.)) - p, dx2 = p - P(vUv - vec2(uPx.x, 0.)); if (abs(dx2.z) < abs(dx.z)) dx = dx2;
  vec3 dy = P(vUv + vec2(0., uPx.y)) - p, dy2 = p - P(vUv - vec2(0., uPx.y)); if (abs(dy2.z) < abs(dy.z)) dy = dy2;
  vec3 n = normalize(cross(dx, dy));
  vec3 t = normalize(cross(n, abs(n.z) < .9 ? vec3(0., 0., 1.) : vec3(1., 0., 0.))), b = cross(n, t);
  float rot = ign(gl_FragCoord.xy + uOff) * 6.2832, occ = 0.; const float R = .8;
  for (int i = 0; i < 14; i++){
    float fi = float(i) + .5, s = sqrt(fi / 14.) * .92, a = fi * 2.39996 + rot, rr = R * (.25 + .75 * fract(fi * .618 + rot * .31));
    vec3 k = (t * cos(a) + b * sin(a)) * s + n * sqrt(1. - s * s);
    vec3 S = p + k * rr; float sz = P(Q(S)).z;
    occ += step(S.z + .025, sz) * smoothstep(R * 2.2, R * .5, abs(sz - p.z));
  }
  gl_FragColor = vec4(vec3(1. - occ / 14.), 1.);
}`;
const FS_AOBLUR = `uniform sampler2D t, tD; uniform vec2 dir; uniform float uZR; varying vec2 vUv;
${LINZ}
void main(){ float d0 = texture2D(tD, vUv).r, s = 0., w = 0.;
  for (int i = -3; i <= 3; i++){ vec2 u = vUv + dir * float(i); float d = texture2D(tD, u).r, dd = uPj.x > .5 ? abs(linZ(d) - linZ(d0)) : abs(d - d0) * uZR, k = exp(-float(i * i) * .2) * max(0., 1. - dd * 2.2); s += texture2D(t, u).r * k; w += k; }
  gl_FragColor = vec4(vec3(s / max(w, 1e-4)), 1.); }`;
// 体积光：屋里的光柱（只有穿过进光口的光才亮）、树下的光束
const FS_VOL = `#include <common>
#include <packing>
${GLSL_LIB}
${IGN}
uniform sampler2D tD; uniform vec3 uO, uX, uY, uF; uniform float uZR; uniform vec4 uVol; uniform vec2 uOff; uniform vec4 uPj; varying vec2 vUv;
void main(){
  vec2 ndc = vUv * 2. - 1.; vec3 o, rd; float tS, t0, t1, ph = 1.;
  if (uPj.x > .5) {
    // 透视相机：每个像素一条从相机出发的射线，只在“地面往上 uVol.z 格”这层空气里步进；迎着太阳看过去更亮（前向散射）
    o = uO; rd = normalize(uF + uX * ndc.x + uY * ndc.y);
    float d = texture2D(tD, vUv).r; tS = uPj.y * uPj.z / (uPj.z - d * (uPj.z - uPj.y)) / dot(rd, uF);
    float yT = uVol.w + uVol.z, yB = uVol.w;
    if (abs(rd.y) < 1e-4) { t0 = (o.y < yT && o.y > yB) ? 0. : 1e9; t1 = tS; }
    else { float tT = (yT - o.y) / rd.y, tB = (yB - o.y) / rd.y; t0 = max(0., min(tT, tB)); t1 = min(tS, max(tT, tB)); }
    t1 = min(t1, t0 + uPj.w);
    ph = .5 + 1.7 * pow(max(dot(rd, uSunDir), 0.), 5.);
  } else {
    o = uO + uX * ndc.x + uY * ndc.y; rd = uF;
    tS = texture2D(tD, vUv).r * uZR; t0 = max(0., (uVol.w + uVol.z - o.y) / uF.y); t1 = min(tS, (uVol.w - o.y) / uF.y);     // uVol.w = 当前楼面的高度：只在这一层的空气里步进
  }
  if (t1 <= t0) { gl_FragColor = vec4(0., 0., 0., 1.); return; }
  const int NS = 22; float dt = (t1 - t0) / float(NS), jit = ign(gl_FragCoord.xy + uOff), acc = 0.;
  for (int i = 0; i < NS; i++){
    vec3 p = o + rd * (t0 + (float(i) + jit) * dt);
    float m = hdLM3(p).a * step(p.y, uVol.w + 2.6);
    float nz = texture2D(uNoise, p.xz * .09 + vec2(p.y * .11, -p.y * .07) + uTime * vec2(.013, -.007)).b;
    float dens = mix(uVol.x, uVol.y, m) * (.25 + 1.5 * nz * nz);                 // 灰尘一团一团的：光柱里有浓有淡，而不是匀匀的一层雾
    float vis = hdShadowHard(p);
    if (m > .01) vis *= mix(1., hdOpen(p), m);
    acc += vis * dens;
  }
  vec3 mid = o + rd * ((t0 + t1) * .5);
  gl_FragColor = vec4(uSunCol * acc * dt * hdCloud(mid.xz) * ph, 1.);
}`;
const FS_BLUR = `uniform sampler2D t; uniform vec2 dir; varying vec2 vUv;
void main(){ vec3 c = texture2D(t, vUv).rgb * .227027;
  c += (texture2D(t, vUv + dir * 1.3846).rgb + texture2D(t, vUv - dir * 1.3846).rgb) * .316216;
  c += (texture2D(t, vUv + dir * 3.2308).rgb + texture2D(t, vUv - dir * 3.2308).rgb) * .070270;
  gl_FragColor = vec4(c, 1.); }`;
const FS_DOWN = `uniform sampler2D t; uniform vec2 px; uniform float thr; varying vec2 vUv;
void main(){ vec3 c = (texture2D(t, vUv + px * vec2(-.5, -.5)).rgb + texture2D(t, vUv + px * vec2(.5, -.5)).rgb + texture2D(t, vUv + px * vec2(-.5, .5)).rgb + texture2D(t, vUv + px * vec2(.5, .5)).rgb) * .25;
  if (thr > 0.) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(thr, thr * 2.2, l); c = min(c, vec3(12.)); }
  gl_FragColor = vec4(c, 1.); }`;
// 超采样合成：2×2 取平均 + 环境光遮蔽（亮处少压一点）+ 体积光
// 世界地图（uFog.x > 0）另外加一层“贴地的晨雾”：越远、越低的地方越浓（指数高度雾，沿视线解析积分），颜色取那个方向的天色 —— 远山一层层淡进天里。
// 别的地图 uFog.x = 0，这一段整个跳过。
// uWatK：这一帧画了水面（世界地图）时 = 1 —— 水面那些像素（主场景里透明度写的是 0）不压环境光遮蔽；别的地图 = 0，这一项恒等于不存在。
const FS_RESOLVE = `uniform sampler2D tS, tA, tV, tD; uniform vec2 px; uniform float aoK, uZR, uWatK; uniform vec3 uO, uX, uY, uF, uSunDir, uSky0, uSky1; uniform vec4 uSky2, uFog, uFogB; varying vec2 vUv;
${LINZ}
${GLSL_SKY}
void main(){ vec4 s0 = texture2D(tS, vUv + px * vec2(-.5, -.5)), s1 = texture2D(tS, vUv + px * vec2(.5, -.5)), s2 = texture2D(tS, vUv + px * vec2(-.5, .5)), s3 = texture2D(tS, vUv + px * vec2(.5, .5));
  vec3 c = (s0.rgb + s1.rgb + s2.rgb + s3.rgb) * .25;
  float ao = texture2D(tA, vUv).r; ao = mix(1., ao * ao, aoK);
  float l = max(c.r, max(c.g, c.b)); ao = mix(ao, 1., smoothstep(1., 3., l) * .65);
  if (uWatK > 0.) ao = mix(ao, 1., clamp(1. - (s0.a + s1.a + s2.a + s3.a) * .25, 0., 1.) * uWatK);
  if (uFog.x > 0.) {
    float d = texture2D(tD, vUv).r; c *= d < .99999 ? ao : 1.;
    if (d < .99999) {
      vec2 ndc = vUv * 2. - 1.; vec3 rd = normalize(uF + uX * ndc.x + uY * ndc.y); float t = linZ(d) / dot(rd, uF);
      float tt = max(t - uFogB.x, 0.), yS = uO.y + rd.y * (t - tt);                        // 离相机 uFogB.x 格以内不起雾：主角周围保持通透
      float k = uFog.y * rd.y * tt, e0 = exp(-uFog.y * (yS - uFog.z));
      float dens = e0 * tt * (abs(k) > 1e-3 ? (1. - exp(-k)) / k : 1.);
      float f = (1. - exp(-uFog.x * dens)) * uFog.w;
      c = mix(c, hdSkyFog(rd), f);
    }
    gl_FragColor = vec4(c + texture2D(tV, vUv).rgb, 1.); return;
  }
  gl_FragColor = vec4(c * ao + texture2D(tV, vUv).rgb, 1.); }`;
// 带水的地图：画水面之前，先把“还没有水的画面”拷一张 —— rgb = 颜色，a = 这个像素上的地面比水面高多少格（负的 = 在水下；天空 = −1000）。
// 水面着色器（wterrain.js）透过它看水底（折射、按水深吸收）、沿反射方向在里面找岸上的东西（倒影）。画水面时不能直接采正在画的这张主场景（显卡会整批拒画），所以要拷。
const FS_WCOPY = `uniform sampler2D tS, tD; uniform vec3 uO, uX, uY, uF; uniform float uZR, uWY; varying vec2 vUv;
${LINZ}
void main(){
  float d = texture2D(tD, vUv).r; vec2 n = vUv * 2. - 1.;
  float y = uPj.x > .5 ? uO.y + (uF.y + uX.y * n.x + uY.y * n.y) * linZ(d) : uO.y + uX.y * n.x + uY.y * n.y + uF.y * d * uZR;
  gl_FragColor = vec4(texture2D(tS, vUv).rgb, d < .99999 ? y - uWY : -1000.);
}`;
// 景深（《八方旅人》那种微缩模型感）：焦点在镜头正中那一层（主角脚下），比它远的和比它近的逐渐失焦。
// 按真实深度算，不是简单的上下两条：近处高出来的东西（墙顶、树冠）比同一行的地面虚得更多，亮点虚化后是一个个光斑。
// 半分辨率做“收集式”虚化：每个点看周围 48 个采样点，哪个点自己的弥散圆够得着这里就收进来。
const FS_DOF = `uniform sampler2D tH, tD; uniform vec2 px; uniform float uZR, uFocus, uMaxPx, uBelowK; uniform vec4 uDof, uBelow; varying vec2 vUv;
uniform float uDofN; uniform vec4 uZB; uniform vec3 uCO, uCR, uCU, uCF; uniform vec3 uCH;      // 移轴：按世界里的南北位置虚化（uZB = 清楚的 z 范围 [z0, z1]、往北 / 往南多远虚到最大；w ≤ 0 = 不用）。uCO / uCR / uCU / uCF = 正交镜头的位置和三根轴，uCH = 半宽、半高、近裁面
${LINZ}
// 0..1：焦点前后各留一段清楚的范围，出了范围逐渐虚到最大。
// 另外：比当前楼面低的东西（从二楼往下看到的车库顶、院子、草地）按“低了几格”再虚一档 —— 越往下越虚，一层那张图上没有比地面更低的东西，不受影响。
float coc(float d, vec2 uv){ float dz = uPj.x > .5 ? linZ(d) - uFocus : (d - uFocus) * uZR, c = dz > 0. ? smoothstep(uDof.x, uDof.y, dz) : smoothstep(uDof.z, uDof.w, -dz);      // 透视相机：uFocus 直接是“焦点离相机几格”
  float low = uBelow.w - (uBelow.x + uBelow.y * (uv.y * 2. - 1.) + uBelow.z * d);
  if (uZB.w > 0.) { vec2 nd = uv * 2. - 1.; vec3 wp = uCO + uCR * nd.x * uCH.x + uCU * nd.y * uCH.y + uCF * (uCH.z + d * uZR);      // 正交镜头：深度 → 世界坐标
    c = max(smoothstep(0., uZB.z, uZB.x - wp.z), smoothstep(0., uZB.w, wp.z - uZB.y)); }
  return max(c, uBelowK * smoothstep(.7, 3.2, low)); }
float pop(vec3 s){ return 1. + min(max(s.r, max(s.g, s.b)), 4.) * .35; }                                                                  // 亮点更“鼓”，虚化后成光斑
void main(){
  float d0 = texture2D(tD, vUv).r, r0 = coc(d0, vUv);
  vec3 c0 = texture2D(tH, vUv).rgb; float w0 = pop(c0);
  vec3 acc = c0 * w0; float wsum = w0, cacc = r0 * w0;
  for (int i = 0; i < 48; i++){ if (float(i) >= uDofN) break;      // 采样次数 uDofN（Post.dofTaps，默认 48；景深在半分辨率上做，降到 24 看不出来）
    float fi = float(i) + .5, rr = sqrt(fi / uDofN), th = fi * 2.39996;
    vec2 u = vUv + vec2(cos(th), sin(th)) * rr * uMaxPx * px;
    float ds = texture2D(tD, u).r, rs = coc(ds, u);
    if (ds > d0) rs = min(rs, r0 * 1.5);                    // 后面的虚影不往前面清楚的东西上渗
    float w = smoothstep(rr - .1, rr + .02, rs);            // 这个采样点自己的弥散圆够不够得着这里
    vec3 s = texture2D(tH, u).rgb; w *= pop(s);
    acc += s * w; wsum += w; cacc += rs * w;
  }
  gl_FragColor = vec4(acc / wsum, cacc / wsum);
}`;
const FS_FINAL = `uniform sampler2D tH, tDof, tB1, tB2, tB3, tB4; uniform float fade, exposure, bloom, dof, time, uCool; uniform vec4 uGrade, uTod; uniform float uTodE; uniform vec3 uVeil; varying vec2 vUv;
${IGN}
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main(){
  vec3 c = texture2D(tH, vUv).rgb;
  vec4 df = texture2D(tDof, vUv); c = mix(c, df.rgb, smoothstep(.04, .42, df.a) * dof);   // 景深：清楚的地方用原图，失焦的地方换成虚化后的
  // 泛光：只留灯和高光周围紧贴着的一圈（大范围那两级压得很低，不然整个画面罩一层雾）
  c += (texture2D(tB1, vUv).rgb * .46 + texture2D(tB2, vUv).rgb * .3 + texture2D(tB3, vUv).rgb * .15 + texture2D(tB4, vUv).rgb * .07) * bloom;
  c = aces(c * exposure * uTodE);                                        // uTodE / uTod：时间更替的曝光和色调（白天锚点 = 1，不动）
  c *= uGrade.rgb * uTod.rgb;                                                       // 这张地图自己的色调（主角家 = 1，不动；镇子偏暖一点：清晨）
  float l = dot(c, vec3(.2126, .7152, .0722));
  float mn = min(c.r, min(c.g, c.b)), sat = max(c.r, max(c.g, c.b)) - mn;
  float kS = 1.1 + .2 * (1. - sat), kMax = l / max(l - mn, 1e-4);          // kMax = 再加就把最暗的通道压成负数了
  c = mix(vec3(l), c, min(kS, 1. + (kMax - 1.) * .5));                   // 饱和度：发灰的多加、本来就鲜的少加，而且只用掉一半余量
  c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, uGrade.a * uTod.a);        // 这张地图自己的饱和度（主角家 = 1）
  c += vec3(1., .8, .5) * uVeil.z * smoothstep(.38, 1.2, dot(vUv - .5, uVeil.xy) + .5);      // 迎着太阳的那一侧泛一点暖光（主角家强度 = 0）
  c += vec3(-.01, .0, .016) * (1. - l) * (1. - l) * uCool;               // 暗部偏冷（uCool = 1；要纯黑的背景时给 0，不然黑色上屏是 #00001a）
  c *= mix(vec3(1.), vec3(1.035, 1.005, .95), smoothstep(.35, 1., l));   // 亮部偏暖
  c = max(c - .006, 0.) * 1.006;                                         // 黑位压实（去掉那层灰）
  c = mix(c, c * c * (3. - 2. * c), .42);                                // S 曲线：对比度
  vec2 d = vUv - .5; c *= 1. - dot(d, d) * .34;                          // 暗角
  c = pow(max(c, 0.), vec3(1. / 2.2));
  c += (ign(gl_FragCoord.xy + time * 60.) - .5) / 255.;
  gl_FragColor = vec4(c * fade, 1.);
}`;

// Shift the display-ready image, after HDR tone mapping, so bright subpixel
// edges keep their brightness when their coverage crosses a pixel boundary.
const FS_PRESENT = `uniform sampler2D t; uniform vec2 uPresentOffset; varying vec2 vUv;
void main(){ gl_FragColor = texture2D(t, vUv - uPresentOffset); }`;

// 曝光（11-25 群友：“整体太暗”、“山洞太黑”）：全局 0.8 → 0.88（+10%）；各场景 env.expo 再乘（山洞 1.4），见 setEnv
const EXPO = 0.88;
export class Post {
  // aoDiv / volDiv / reflDiv：环境光遮蔽、体积光、地面倒影按画面的几分之一画（默认 1 / 2 / 2；v7 和圣诞雪夜用 2 / 4 / 4 换帧率：遮蔽和体积光本来就是糊的，线性放大看不出来）
  constructor(renderer, w, h, ss, U, { pixelStable = false, aoDiv = 1, volDiv = 2, reflDiv = 2 } = {}) {
    this.r = renderer; this.w = w; this.h = h; this.U = U; this.blank = U.tRefl.value;      // blank = 一张 1×1 的白图（画倒影图那一趟顶替倒影贴图用）
    this.cam = new THREE.Camera(); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.sc = new THREE.Scene(); this.sc.add(this.quad);
    const sm = (fs, u) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false });
    const V2 = () => new THREE.Vector2(), V3 = () => new THREE.Vector3();
    const uPj = { value: new THREE.Vector4(0, 1, 2, 60) };        // 各趟共用：是不是透视相机、近 / 远平面（见 LINZ）
    this.pj = uPj.value; this.pmode = false; this.focus = 16;     // focus：透视相机的焦点离相机几格（hd.js 每帧给）
    // band：这一帧“必须清楚的一段”（新战斗 web/nb/view.js 每帧给，画完这一帧就作废）：{ near, far = 沿视线离相机几格, minY = 里面最低的脚底, w = 权重 0..1 }。
    // 有它时焦点挪到这一段正中、清楚的范围两头各加宽半段，“比楼面低就再虚一档”的那个楼面也降到最低的脚底 —— 场上的怪和人永远不虚，背景照旧按档位虚。没有它 = 原来的画法，一个像素都不变
    this.band = null;
    this.mAo = sm(FS_AO, { tD: { value: null }, uSize: { value: V2() }, uZR: { value: 1 }, uPx: { value: V2() }, uOff: { value: V2() }, uPj });
    this.mAoBlur = sm(FS_AOBLUR, { t: { value: null }, tD: { value: null }, dir: { value: V2() }, uZR: { value: 1 }, uPj });
    this.mVol = sm(FS_VOL, { ...U, tD: { value: null }, uO: { value: V3() }, uX: { value: V3() }, uY: { value: V3() }, uF: { value: V3() }, uZR: { value: 1 }, uVol: { value: new THREE.Vector4(0.001, 0.026, 3.4, 0) }, uOff: { value: V2() }, uPj });
    this.mBlur = sm(FS_BLUR, { t: { value: null }, dir: { value: V2() } });
    this.mDown = sm(FS_DOWN, { t: { value: null }, px: { value: V2() }, thr: { value: 0 } });
    { const v = this.mVol.uniforms; this.mResolve = sm(FS_RESOLVE, { tS: { value: null }, tA: { value: null }, tV: { value: null }, tD: { value: null }, px: { value: V2() }, aoK: { value: 0.78 }, uZR: { value: 1 }, uWatK: { value: 0 }, uPj, uO: v.uO, uX: v.uX, uY: v.uY, uF: v.uF, uSunDir: U.uSunDir, uSky0: U.uSky0, uSky1: U.uSky1, uSky2: U.uSky2, uFog: U.uFog, uFogB: U.uFogB }); }
    this.presentOffset = V2();
    this.rasterCamera = pixelStable ? new THREE.OrthographicCamera() : null;
    this.mPresent = pixelStable ? sm(FS_PRESENT, { t: { value: null }, uPresentOffset: { value: this.presentOffset } }) : null;
    this.mFinal = sm(FS_FINAL, { tH: { value: null }, tDof: { value: null }, tB1: { value: null }, tB2: { value: null }, tB3: { value: null }, tB4: { value: null }, fade: { value: 1 }, exposure: { value: EXPO }, bloom: { value: 0.36 }, dof: { value: 1 }, time: { value: 0 }, uCool: { value: 1 }, uGrade: { value: new THREE.Vector4(1, 1, 1, 1) }, uTod: { value: new THREE.Vector4(1, 1, 1, 1) }, uTodE: { value: 1 }, uVeil: { value: new THREE.Vector3(1, 0, 0) } });
    { const v = this.mVol.uniforms; this.mWCopy = sm(FS_WCOPY, { tS: { value: null }, tD: { value: null }, uO: v.uO, uX: v.uX, uY: v.uY, uF: v.uF, uZR: { value: 1 }, uWY: { value: 0 }, uPj }); }
    this.mDof = sm(FS_DOF, { tH: { value: null }, tD: { value: null }, px: { value: V2() }, uZR: { value: 1 }, uFocus: { value: 0.42 }, uMaxPx: { value: 4.4 }, uDof: { value: new THREE.Vector4(2.5, 6.6, 3.1, 6.8) }, uBelow: { value: new THREE.Vector4() }, uBelowK: { value: 0.6 }, uPj, uDofN: { value: 48 }, uZB: { value: new THREE.Vector4(0, 0, 0, 0) }, uCO: { value: new THREE.Vector3() }, uCR: { value: new THREE.Vector3() }, uCU: { value: new THREE.Vector3() }, uCF: { value: new THREE.Vector3() }, uCH: { value: new THREE.Vector3() } });
    this.zBand = null;      // 移轴：{ z0, z1, back, front }（世界格）——给了就按南北位置（z）虚化，不按离镜头的深度（正交镜头斜着看一长条场景时，深度把清楚的范围撑得太大）
    this.dofTaps = 48;      // 景深的采样次数（性能档：24 在半分辨率上看不出差别）
    this.dofLevel = 1;
    const mk = (W, H, o = {}) => new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o });
    this.mk = mk;
    const dv = (n, d) => Math.max(1, Math.floor(n / d));      // 和原来的 w >> 1 一样往下取整
    this.ao1 = mk(dv(w, aoDiv), dv(h, aoDiv), { type: THREE.UnsignedByteType }); this.ao2 = mk(dv(w, aoDiv), dv(h, aoDiv), { type: THREE.UnsignedByteType });
    this.v1 = mk(dv(w, volDiv), dv(h, volDiv)); this.v2 = mk(dv(w, volDiv), dv(h, volDiv));
    this.hdr = mk(w, h);
    this.display = pixelStable ? mk(w, h, { type: THREE.UnsignedByteType }) : null;
    this.refl = mk(dv(w, reflDiv), dv(h, reflDiv), { depthBuffer: true });
    this.d1 = mk(w >> 1, h >> 1);
    this.b = []; for (let i = 1; i <= 4; i++) this.b.push([mk(w >> i, h >> i), mk(w >> i, h >> i)]);
    this.setScale(ss);
  }
  setScale(ss) {
    if (this.scene) { this.scene.depthTexture.dispose(); this.scene.dispose(); }
    if (this.wcopy) { this.wcopy.dispose(); this.wcopy = null; }
    this.ss = ss; const W = Math.round(this.w * ss), H = Math.round(this.h * ss), dt = new THREE.DepthTexture(W, H); dt.minFilter = dt.magFilter = THREE.NearestFilter;
    this.scene = this.mk(W, H, { depthBuffer: true, depthTexture: dt });
  }
  // Leave the logical camera untouched so inputs and DOM markers match the presented image.
  renderCamera(camera) {
    const raster = this.rasterCamera;
    if (!raster || !camera.isOrthographicCamera) { this.presentOffset.set(0, 0); return camera; }
    camera.updateWorldMatrix(true, false);
    camera.matrixWorld.decompose(raster.position, raster.quaternion, raster.scale);
    raster.layers.mask = camera.layers.mask;
    raster.near = camera.near; raster.far = camera.far;
    raster.projectionMatrix.copy(camera.projectionMatrix);
    raster.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    const m = camera.projectionMatrix.elements;
    raster.left = (-1 - m[12]) / m[0]; raster.right = (1 - m[12]) / m[0];
    raster.bottom = (-1 - m[13]) / m[5]; raster.top = (1 - m[13]) / m[5];
    snapOrthographicCamera(raster, this.scene.width, this.scene.height, this.presentOffset);
    return raster;
  }
  dispose() {
    this.scene.depthTexture.dispose();
    for (const target of [this.scene, this.wcopy, this.ao1, this.ao2, this.v1, this.v2, this.hdr, this.display, this.refl, this.d1, ...this.b.flat()]) target?.dispose();
    for (const value of Object.values(this)) if (value?.isShaderMaterial) value.dispose();
    this.quad.geometry.dispose();
  }
  // 预编译用：每个后期材质挂一块板
  // 景深档位：0 关、1 标准、2 强（清楚的范围更窄、虚得更开）。范围的单位是“沿视线方向的格数”：x 远处从哪开始虚、y 到哪虚到最大，z / w 是近处的
  // 标准档：镜头中间上下各三四格都是清楚的（人物、柜台、店员都在这个范围里），只有画面最上面的远景和最下面压到镜头前的东西才虚
  setDof(level) { this.dofLevel = level; const u = this.mDof.uniforms, k = this.viewK || 1;
    // 世界地图的环绕镜头（透视）：焦点在主角身上，前后留一大段清楚的（主角周围十来格），只有很远的山和压到镜头跟前的东西才虚 —— 微缩模型的感觉留着，但转镜头看远处不能是糊的
    const px = this.w / 1024;      // 下面的虚化半径是 1024 宽时定的（像素）：跟着 3D 画面的分辨率缩（默认长边 360）
    if (this.pmode) { if (level >= 2) { u.uDof.value.set(5 * k, 20 * k, 4 * k, 9 * k); u.uMaxPx.value = 6.5 * px; } else { u.uDof.value.set(9 * k, 34 * k, 5.5 * k, 11 * k); u.uMaxPx.value = 4.0 * px; } return; }
    if (level >= 2) { u.uDof.value.set(1.3 * k, 4.6 * k, 2.2 * k, 5.2 * k); u.uMaxPx.value = 7.5 * px; } else { u.uDof.value.set(2.5 * k, 6.6 * k, 3.1 * k, 6.8 * k); u.uMaxPx.value = 4.4 * px; } }
  // 视野放大了 k 倍（全景）：清楚的范围跟着放大，画面上虚的还是上下那两条
  setView(k) { this.viewK = k; this.setDof(this.dofLevel); }
  compileScene() { const s = new THREE.Scene(); for (const m of [this.mAo, this.mAoBlur, this.mVol, this.mBlur, this.mDown, this.mResolve, this.mDof, this.mWCopy]) { const q = new THREE.Mesh(this.quad.geometry, m); q.frustumCulled = false; s.add(q); } return s; }
  finalScene() { const s = new THREE.Scene(), q = new THREE.Mesh(this.quad.geometry, this.mFinal); q.frustumCulled = false; s.add(q); return s; }
  pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.sc, this.cam); }
  blur(a, b, spread, mat = this.mBlur) { const u = mat.uniforms; u.t.value = a.texture; u.dir.value.set(spread / a.width, 0); this.pass(mat, b); u.t.value = b.texture; u.dir.value.set(0, spread / a.height); this.pass(mat, a); }
  down(src, dst, thr) { const u = this.mDown.uniforms; u.t.value = src.texture; u.px.value.set(1 / src.width, 1 / src.height); u.thr.value = thr; this.pass(this.mDown, dst); }
  // 这张地图自己的空气：vol = 室外体积光的浓度（不给 = 主角家那个几乎没有的值）
  // grade = [红, 绿, 蓝, 饱和度]（调色，在色调映射之后乘）；veil = 迎着太阳那一侧的暖光强度，sunScr = 太阳在画面上的方向（[右, 上]）
  // volH = 体积光那层空气有多高（格；不给 = 3.4），volMax = 透视相机时沿视线最多步进多远，fog = [浓度, 随高度衰减, 雾面高度, 最浓能盖住多少]（不给 = 没有远景雾）
  setEnv(e, sunScr) { const v = this.mVol.uniforms.uVol.value; v.x = e && e.vol !== undefined ? e.vol : 0.001; v.y = e && e.volIn !== undefined ? e.volIn : 0.026; v.z = e && e.volH !== undefined ? e.volH : 3.4; this.pj.w = (e && e.volMax) || 60;      // volIn = 屋里光柱的浓度（不给 = 原来那个固定值；洞穴的天井光柱要浓一点）
    { const f = e && e.fog; if (f) this.U.uFog.value.set(f[0], f[1], f[2], f[3]); else this.U.uFog.value.set(0, 0.3, 0, 1); this.U.uFogB.value.x = (e && e.fogStart) || 0; }
    const g = (e && e.grade) || [1, 1, 1, 1], u = this.mFinal.uniforms; u.uGrade.value.set(g[0], g[1], g[2], g[3]); u.exposure.value = EXPO * ((e && e.expo) || 1); u.uVeil.value.set(sunScr ? sunScr[0] : 1, sunScr ? sunScr[1] : 0, (e && e.veil) || 0); }
  // noRefl：画倒影图时不画的东西（地面本身、草、树、粒子）。planeY = 当前楼面的高度（景深焦点、体积光都以它为准；一层 = 0）；reflY = 倒影面的高度（一般就是楼面；镇子是水池的水面）
  // waterY：这张地图有“真的水面”（世界地图的河、海）时给水面的高度 —— 主场景画完以后多走一段：拷一张没有水的画面 → 再把水面（放在第 1 层的网格）画上去。不给就完全不走这一段。
  render(scene, camera, fade, time, noRefl, planeY = 0, reflY = planeY, waterY = null) {
    camera = this.renderCamera(camera);
    const stabilized = camera === this.rasterCamera;
    const r = this.r, S = this.scene, D = S.depthTexture, zr = camera.far - camera.near;
    // 透视相机（世界地图的环绕镜头）：各趟按透视重建位置；th = tan(半视角)
    const P = !!camera.isPerspectiveCamera, th = P ? Math.tan(camera.fov * Math.PI / 360) : 0;
    this.pj.x = P ? 1 : 0; this.pj.y = camera.near; this.pj.z = camera.far;
    if (P !== this.pmode) { this.pmode = P; this.setDof(this.dofLevel); }
    // 地面倒影：把相机对着地面翻到地下去，从下往上画一张（阴影图沿用上一帧的）
    if (noRefl && !P) {
      const rc = this.rcam || (this.rcam = new THREE.OrthographicCamera()), e0 = camera.matrixWorld.elements, k = (camera.position.y - reflY) / e0[9];
      rc.left = camera.left; rc.right = camera.right; rc.top = camera.top; rc.bottom = camera.bottom; rc.near = camera.near; rc.far = camera.far; rc.updateProjectionMatrix();
      rc.position.set(camera.position.x, 2 * reflY - camera.position.y, camera.position.z); rc.up.set(0, -1, 0);
      rc.lookAt(camera.position.x - e0[8] * k, reflY, camera.position.z - e0[10] * k); rc.updateMatrixWorld();
      if (stabilized) snapOrthographicCamera(rc, this.refl.width, this.refl.height);
      const was = this.was || (this.was = []); for (let i = 0; i < noRefl.length; i++) { was[i] = noRefl[i].visible; noRefl[i].visible = false; }      // 记下原来显示没显示：画完照原样放回（有些东西只属于别的楼层，本来就藏着）
      // 这一趟里所有材质的倒影贴图先换成空白的：世界材质也会采倒影（二楼地板），而这一趟正在画的就是倒影图 —— “边画边采同一张图”显卡会把整批网格拒画，倒影图里就只剩人物了
      this.U.tRefl.value = this.blank;
      r.shadowMap.autoUpdate = false; r.setRenderTarget(this.refl); r.render(scene, rc); r.shadowMap.autoUpdate = true;
      for (let i = 0; i < noRefl.length; i++) noRefl[i].visible = was[i];
      this.U.uReflM.value.multiplyMatrices(rc.projectionMatrix, rc.matrixWorldInverse); this.U.tRefl.value = this.refl.texture; this.U.uReflK.value = 1;
    }
    // 镜头在世界里的位置换算成像素（各趟分辨率不同，各算各的）：抖动图案按它平移，钉在世界上
    if (P) {      // 透视相机没法把抖动图案钉在世界上（远近的像素大小不一样）：图案跟着屏幕走
      this.U.uPxOff.value.set(0, 0); this.mAo.uniforms.uOff.value.set(0, 0); this.mVol.uniforms.uOff.value.set(0, 0);
    } else {
      const e1 = camera.matrixWorld.elements, cw = camera.right - camera.left, chh = camera.top - camera.bottom, p0 = camera.position;
      const ax = (p0.x * e1[0] + p0.y * e1[1] + p0.z * e1[2]) / cw, ay = (p0.x * e1[4] + p0.y * e1[5] + p0.z * e1[6]) / chh;
      this.U.uPxOff.value.set(ax * S.width, ay * S.height);
      this.mAo.uniforms.uOff.value.set(ax * this.ao1.width, ay * this.ao1.height); this.mVol.uniforms.uOff.value.set(ax * this.v1.width, ay * this.v1.height);
    }
    r.setRenderTarget(S); r.render(scene, camera);
    // 水面：这时候主场景里还没有水（水面网格在第 1 层，上面那一趟相机只看第 0 层）
    if (waterY !== null && waterY !== undefined) {
      const v = this.mVol.uniforms, e = camera.matrixWorld.elements, w = this.mWCopy.uniforms;
      v.uX.value.set(e[0], e[1], e[2]).multiplyScalar(P ? th * camera.aspect : camera.right); v.uY.value.set(e[4], e[5], e[6]).multiplyScalar(P ? th : camera.top); v.uF.value.set(-e[8], -e[9], -e[10]);
      if (P) v.uO.value.copy(camera.position); else v.uO.value.copy(camera.position).addScaledVector(v.uF.value, camera.near);
      if (!this.wcopy) this.wcopy = this.mk(S.width, S.height);        // 和主场景一样大（线性采样：折射是把水底的画面连续地挪一点，取最近的像素会挪出一排排重复的横线）
      w.tS.value = S.texture; w.tD.value = D; w.uZR.value = zr; w.uWY.value = waterY; this.pass(this.mWCopy, this.wcopy);
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      this.U.tWScene.value = this.wcopy.texture; this.U.uWVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const lm = camera.layers.mask, ac = r.autoClear, acc = r.autoClearColor, acd = r.autoClearDepth, acs = r.autoClearStencil, su = r.shadowMap.autoUpdate;
      // 只画第 1 层、不清屏、阴影图不重画。场景带背景色时 three 会无视 autoClear 强行清一次屏，所以颜色 / 深度 / 模板三个开关也都关掉（清了等于白画）
      camera.layers.set(1); r.autoClear = r.autoClearColor = r.autoClearDepth = r.autoClearStencil = false; r.shadowMap.autoUpdate = false;
      r.setRenderTarget(S); r.render(scene, camera);
      camera.layers.mask = lm; r.autoClear = ac; r.autoClearColor = acc; r.autoClearDepth = acd; r.autoClearStencil = acs; r.shadowMap.autoUpdate = su;
    }
    // 环境光遮蔽
    let u = this.mAo.uniforms; u.tD.value = D; if (P) u.uSize.value.set(2 * th * camera.aspect, 2 * th); else u.uSize.value.set(camera.right - camera.left, camera.top - camera.bottom); u.uZR.value = zr; u.uPx.value.set(1 / S.width, 1 / S.height); this.pass(this.mAo, this.ao1);
    u = this.mAoBlur.uniforms; u.tD.value = D; u.uZR.value = zr; this.blur(this.ao1, this.ao2, 1, this.mAoBlur);
    // 体积光
    u = this.mVol.uniforms; const e = camera.matrixWorld.elements;
    u.uX.value.set(e[0], e[1], e[2]).multiplyScalar(P ? th * camera.aspect : camera.right); u.uY.value.set(e[4], e[5], e[6]).multiplyScalar(P ? th : camera.top); u.uF.value.set(-e[8], -e[9], -e[10]);
    if (P) u.uO.value.copy(camera.position); else u.uO.value.copy(camera.position).addScaledVector(u.uF.value, camera.near);
    u.uZR.value = zr; u.tD.value = D; u.uVol.value.w = planeY;
    this.pass(this.mVol, this.v1); this.blur(this.v1, this.v2, 1.25);
    // 合成到最终分辨率
    u = this.mResolve.uniforms; u.uWatK.value = waterY !== null && waterY !== undefined ? 1 : 0; u.tS.value = S.texture; u.tA.value = this.ao1.texture; u.tV.value = this.v1.texture; u.tD.value = D; u.uZR.value = zr; u.px.value.set(this.ss > 1.01 ? 1 / S.width : 0, this.ss > 1.01 ? 1 / S.height : 0); this.pass(this.mResolve, this.hdr);
    // 景深：焦点 = 镜头对准的那一点（主角脚下）离相机的距离；新战斗给了 band（见构造函数）就对准 band 那一段
    const B = this.band, bw = B ? Math.max(0, Math.min(1, B.w)) : 0, bh = bw * Math.max(0, B ? (B.far - B.near) / 2 : 0); this.band = null;
    if (this.dofLevel > 0) { u = this.mDof.uniforms; u.tH.value = this.hdr.texture; u.tD.value = D; u.px.value.set(1 / this.d1.width, 1 / this.d1.height); u.uZR.value = zr;
      if (P) { u.uFocus.value = this.focus + (bw ? ((B.near + B.far) / 2 - this.focus) * bw : 0); u.uBelow.value.set(0, 0, 0, 0); u.uBelowK.value = 0; }
      else { const f0 = (camera.position.y - planeY) / Math.max(0.2, e[10 - 1]);      // 视线长度 = 高差 ÷ sin(俯角)（e[9] = 镜头后向的 y 分量；45° 时就是 ×√2）
        u.uFocus.value = (f0 + (bw ? ((B.near + B.far) / 2 - f0) * bw : 0) - camera.near) / zr;
        u.uBelow.value.set(camera.position.y - e[9] * camera.near, e[5] * camera.top, -e[9] * zr, bw && B.minY < planeY ? planeY + (B.minY - planeY) * bw : planeY); u.uBelowK.value = this.dofLevel >= 2 ? 0.8 : 0.6; }
      u.uDofN.value = Math.max(1, Math.min(48, this.dofTaps | 0));
      { const zb = this.zBand; if (zb && !P) { const m = camera.matrixWorld.elements; u.uZB.value.set(zb.z0, zb.z1, zb.back, zb.front); u.uCO.value.setFromMatrixPosition(camera.matrixWorld); u.uCR.value.set(m[0], m[1], m[2]); u.uCU.value.set(m[4], m[5], m[6]); u.uCF.value.set(-m[8], -m[9], -m[10]); u.uCH.value.set(camera.right, camera.top, camera.near); } else u.uZB.value.w = 0; }
      if (bh > 0) u.uDof.value.addScalar(bh);       // 只在这一趟里加宽，画完减回去（档位 / 巨炮那几处直接改 uDof 的照旧有效）
      this.pass(this.mDof, this.d1);
      if (bh > 0) u.uDof.value.addScalar(-bh); }
    // 泛光金字塔
    let src = this.hdr; for (let i = 0; i < 4; i++) { this.down(src, this.b[i][0], i === 0 ? 1.3 : 0); this.blur(this.b[i][0], this.b[i][1], 1.25); src = this.b[i][0]; }
    u = this.mFinal.uniforms; u.tH.value = this.hdr.texture; u.tDof.value = this.d1.texture; u.tB1.value = this.b[0][0].texture; u.tB2.value = this.b[1][0].texture; u.tB3.value = this.b[2][0].texture; u.tB4.value = this.b[3][0].texture;
    u.fade.value = fade; u.time.value = time % 100; u.dof.value = this.dofLevel > 0 ? 1 : 0;
    this.pass(this.mFinal, stabilized ? this.display : null);
    if (stabilized) {
      this.mPresent.uniforms.t.value = this.display.texture;
      this.pass(this.mPresent, null);
    }
  }
}
