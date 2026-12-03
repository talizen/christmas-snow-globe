// 圣诞雪夜的特效：天幕（渐变 + 星星 + 月亮）、飘雪、彩灯（灯珠 + 照亮树上针叶的那一层）、树顶的星、烟囱的烟。
// 都是自己的 ShaderMaterial，画进主场景，走同一套后期（环境光遮蔽、泛光、调色）；颜色按“上屏后是什么色”用 toHDR 反推。
import * as THREE from "three";
import { rng, GLSL_LIB } from "./hd/lib.js";
import { PT_VS, PT_FS } from "./hd/pt.js";

// ================= 天幕 =================
// 一块铺满画面的板子（最先画、不写深度）：上深下浅的夜空、星星（按画面像素取整，一颗是一个像素点）、一轮带光晕的月亮。
// 正交镜头里天没有透视，转镜头时星星和月亮按“镜头转了多少度”左右平移（120° = 一个画面宽），月亮转到身后就出画。
const SKY_VS = /* glsl */`varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, .99999, 1.); }`;
const SKY_FS = /* glsl */`
uniform vec3 uTop, uMid, uHor, uStar, uMoon, uHalo; uniform vec2 uRes, uMoonP; uniform float uYawPx, uTime, uPs, uDark, uStarK, uMoonK;      // uDark：渐变压成纯黑；uStarK / uMoonK：星星、月亮的亮度
// 拍照只画取景框那一块（main.js capture）：uSub = 这一块在整个画面里的位置（左下角 + 宽高，0..1），uFragOff = 它左下角在整个画面里是第几个像素 —— 渐变、星星、月亮都按整个画面算，和屏幕上对得上
uniform vec4 uSub; uniform vec2 uFragOff;
varying vec2 vUv;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  float y = uSub.y + vUv.y * uSub.w; vec2 fc = gl_FragCoord.xy + uFragOff;
  vec3 c = mix(uHor, uMid, smoothstep(0., .5, y)); c = mix(c, uTop, smoothstep(.5, 1., y)); c *= 1. - uDark;
  // 星星：按美术像素（uPs 个渲染像素一格）取整；亮度不一、慢慢眨
  vec2 g = floor((fc - vec2(uYawPx, 0.)) / uPs);
  float hs = h21(g);
  if (hs > .9955) { float tw = .55 + .45 * sin(uTime * (1.2 + h21(g + 7.) * 2.6) + hs * 60.); c += uStar * tw * (.25 + h21(g + 3.) * .75) * mix(smoothstep(.2, .55, y), 1., uDark) * uStarK; }
  // 月亮：同样按美术像素取整的圆盘，左上缺一块阴影（盈凸月），外面一圈柔光
  vec2 d = (fc - uMoonP * uRes) / uPs; vec2 dq = floor(d) + .5; float R = 9.;
  float r = length(dq), sh = length(dq - vec2(-3.2, 2.2));
  if (r < R) { float lit = smoothstep(R * .86, R * .9, sh) * .82 + .18; float crater = step(.82, h21(floor(dq / 2.))) * .12; c = mix(c, uMoon * (lit - crater * lit), uMoonK); }
  else c += (uHalo * exp(-(length(d) - R) * .09) + uHalo * .5 * exp(-(length(d) - R) * .025)) * uMoonK;
  gl_FragColor = vec4(c, 1.);
}`;
export function buildSky(toHDR, o = {}) {
  const uni = { uTop: { value: toHDR(o.top || 0x070b1e) }, uMid: { value: toHDR(o.mid || 0x101a3a) }, uHor: { value: toHDR(o.hor || 0x243460) }, uStar: { value: toHDR(0xe8eeff).multiplyScalar(1.4) },
    uMoon: { value: toHDR(0xfff4d8).multiplyScalar(1.5) }, uHalo: { value: toHDR(0x34446e).multiplyScalar(0.55) },
    uRes: { value: new THREE.Vector2(1, 1) }, uMoonP: { value: new THREE.Vector2(0.15, 0.84) }, uYawPx: { value: 0 }, uTime: { value: 0 }, uPs: { value: 2 }, uDark: { value: 0 }, uStarK: { value: 1 }, uMoonK: { value: 1 }, uSub: { value: new THREE.Vector4(0, 0, 1, 1) }, uFragOff: { value: new THREE.Vector2(0, 0) } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: uni, vertexShader: SKY_VS, fragmentShader: SKY_FS, depthTest: false, depthWrite: false }));
  mesh.frustumCulled = false; mesh.renderOrder = -100; mesh.castShadow = false;
  // yaw = 镜头转角；moonDir = 月亮方向（世界）；fwd / right = 镜头水平方向的前 / 右
  const update = (t, w, h, ps, cam, moonDir) => {
    uni.uTime.value = t; uni.uRes.value.set(w, h); uni.uPs.value = ps;
    const e = cam.matrixWorld.elements, rx = e[0], rz = e[2], fx = -e[8], fz = -e[10], fl = Math.hypot(fx, fz) || 1, rl = Math.hypot(rx, rz) || 1;
    const rel = Math.atan2((moonDir.x * rx + moonDir.z * rz) / rl, (moonDir.x * fx + moonDir.z * fz) / fl), span = Math.PI * 2 / 3;
    uni.uMoonP.value.set(0.5 + rel / span, 0.84);
    const yaw = Math.atan2(-fx, -fz);      // 镜头转了多少：星星跟着月亮一起平移
    uni.uYawPx.value = -(yaw / span) * w;
  };
  return { mesh, uni, update };
}

// ================= 飘雪 =================
// 一个跟着岛走的方框里撒几千片雪：慢慢落、左右飘，落到“高度图”以下（地面、屋顶、树冠、雪人）就不画；岛外的落进虚空。
// 每片雪的颜色 = 月光下的雪色 + 附近的灯（hdPointsDiffuse：路灯、窗、树上的彩灯都会把旁边飘过的雪照亮）。实心小圆点（pt.js 的 ptDisc）。
const SNOW_VS = /* glsl */`
#include <common>
#include <packing>
${GLSL_LIB}
${PT_VS}
attribute vec4 aS;
uniform vec3 uB0, uB1, uCA; uniform sampler2D tHM; uniform vec4 uHMR; uniform float uPx, uAmt, uSnowT;
varying vec3 vCol; varying float vA;
void main(){
  vec3 sz = uB1 - uB0; float sp = .42 + aS.w * .38, t = uSnowT;
  vec3 p = vec3(aS.x * sz.x, mod(aS.y * sz.y - t * sp, sz.y), aS.z * sz.z);
  p.x += sin(t * (.45 + aS.w * .6) + aS.z * 40.) * .26 + t * .12;                // 左右飘 + 一点风
  p.z += cos(t * (.38 + aS.x * .5) + aS.x * 30.) * .18 + t * .05;
  p.x = mod(p.x, sz.x); p.z = mod(p.z, sz.z); p += uB0;
  float hg = texture2D(tHM, (p.xz - uHMR.xy) / uHMR.zw).r;
  vA = smoothstep(0., .12, p.y - hg) * smoothstep(uB1.y, uB1.y - 1.5, p.y);
  if (fract(aS.w * 7.13) > uAmt || vA <= 0.) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 1.; vCol = vec3(0.); return; }
  vCol = uCA + hdPointsDiffuse(p, normalize(uViewDir + vec3(0., .5, 0.)), 0.) * .55;
  float sz2 = fract(aS.x * 13.7 + aS.z * 5.3);
  gl_PointSize = ptDisc(uPx * (.55 + sz2 * sz2 * 1.1));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
const SNOW_FS = /* glsl */`${PT_FS}
varying vec3 vCol; varying float vA;
void main(){ float a = ptMask() * vA; if (a < .25) discard; gl_FragColor = vec4(vCol, a); }`;
export function buildSnow(U, toHDR, hm, o = {}) {
  const n = o.n || 3600, rand = rng(o.seed || 1225), S = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i++) S[i] = rand();
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute("aS", new THREE.BufferAttribute(S, 4));
  const b = o.box || { x0: -8, x1: 8, y0: -4, y1: 10, z0: -8, z1: 8 };
  const uni = { ...U, uB0: { value: new THREE.Vector3(b.x0, b.y0, b.z0) }, uB1: { value: new THREE.Vector3(b.x1, b.y1, b.z1) }, uCA: { value: toHDR(o.col || 0x9eabcc) },
    tHM: { value: hm.tex }, uHMR: { value: new THREE.Vector4(hm.x0, hm.z0, hm.w, hm.h) }, uPx: { value: 3 }, uAmt: { value: o.amt === undefined ? 1 : o.amt }, uSnowT: { value: 0 } };
  const mesh = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: SNOW_VS, fragmentShader: SNOW_FS, transparent: true, depthWrite: true }));      // 写深度：景深按每片雪自己的远近虚化（不写的话，天上的雪全当成最远的天，虚成一个个大光斑）
  mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.castShadow = false;
  return { mesh, uni, n };
}

// ================= 彩灯 =================
// 每颗灯珠的亮法：四种花样按权重 uPat 混（JS 那边隔一阵换一种，交叉淡入）：
//   x 常亮（慢慢呼吸）、y 追光（一道亮带沿着灯串往上跑）、z 闪烁（随机一颗颗眨）、w 交替（单双号轮流亮）
// seed < .5 / ≥ .5 = 单 / 双号；ph = 在灯串上的位置（0..1）
export const BULB_K = /* glsl */`
uniform vec4 uPat; uniform float uOn, uRise;
float bHash(float n){ return fract(sin(n) * 43758.5453); }
float bulbK(float seed, float ph, float t){
  float steady = .8 + .2 * sin(t * 1.3 + seed * 37.);
  float c = .5 + .5 * sin(t * 2.4 - ph * 52.), chase = .18 + .82 * c * c * c;
  float tw = .3 + .7 * step(.5, bHash(floor(t * 2.2 + seed * 13.) + seed * 91.7)) + .5 * step(.94, bHash(floor(t * 9. + seed * 7.) + seed * 31.));
  float alt = .15 + .85 * step(.5, fract(t * .55 + step(.5, seed) * .5));
  return dot(uPat, vec4(steady, chase, tw, alt)) * uOn;
}
// 入场时一层层往上亮（uRise = 亮到多高；平时 99）：亮到这一层的时候先一闪一闪几下才稳住（每颗各闪各的）
float riseK(float y, float seed, float t){
  float u = (uRise - y) / .55; if (u <= 0.) return 0.; if (u >= 1.) return 1.;
  return step(bHash(floor(t * 16. + seed * 7.3) + seed * 57.1), u * u * 1.15);
}`;
// JS 里同一套（树上那几盏真灯的亮度按附近灯珠的平均走；哈希用的 sin 和显卡上不是逐位一样，平均下来看不出）
const fract = (v) => v - Math.floor(v), bHash = (n) => fract(Math.sin(n) * 43758.5453);
export function riseK(y, seed, t, rise) { const u = (rise - y) / 0.55; if (u <= 0) return 0; if (u >= 1) return 1; return bHash(Math.floor(t * 16 + seed * 7.3) + seed * 57.1) < u * u * 1.15 ? 1 : 0; }
export function bulbK(seed, ph, t, pat, on) {
  const steady = 0.8 + 0.2 * Math.sin(t * 1.3 + seed * 37), c = 0.5 + 0.5 * Math.sin(t * 2.4 - ph * 52), chase = 0.18 + 0.82 * c * c * c;
  const tw = 0.3 + 0.7 * (bHash(Math.floor(t * 2.2 + seed * 13) + seed * 91.7) >= 0.5 ? 1 : 0) + 0.5 * (bHash(Math.floor(t * 9 + seed * 7) + seed * 31) >= 0.94 ? 1 : 0);
  const alt = 0.15 + 0.85 * (fract(t * 0.55 + (seed >= 0.5 ? 0.5 : 0)) >= 0.5 ? 1 : 0);
  return (pat.x * steady + pat.y * chase + pat.z * tw + pat.w * alt) * on;
}
const BULB_VS = /* glsl */`
${PT_VS}
${BULB_K}
attribute vec4 aB; attribute vec3 aC;
uniform float uTime, uPx, uK; uniform vec3 uViewDir;
varying vec3 vCol;
void main(){
  vec3 wp = (modelMatrix * vec4(position, 1.)).xyz;                        // 跟着树的变换走（入场动画里树是长出来的）
  float k = aB.w > .5 ? (.35 + .65 * pow(.5 + .5 * sin(uTime * (1.3 + aB.x * 2.4) + aB.y * 40.), 3.)) * uOn * .55 : bulbK(aB.x, aB.y, uTime);      // aB.w = 1：满树的小暖光，各闪各的
  k *= riseK(wp.y, aB.x, uTime);
  vCol = aC * (.05 + k * uK);                                               // 熄着的时候是一颗颗暗暗的彩色玻璃
  vec3 p = wp + uViewDir * .07;                                             // 往镜头挪一点：别插进针叶里
  gl_PointSize = ptDisc(uPx * aB.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
const BULB_FS = /* glsl */`${PT_FS}
varying vec3 vCol; void main(){ float a = ptMask(); if (a < .05) discard; gl_FragColor = vec4(vCol, min(1., a * 1.6)); }`;
// list：[{ p: [x, y, z], c: [r, g, b], seed, ph, s: 大小倍数 }]
export function buildBulbs(U, list, o = {}) {
  const n = list.length, P = new Float32Array(n * 3), B = new Float32Array(n * 4), C = new Float32Array(n * 3);
  list.forEach((b, i) => { P.set(b.p, i * 3); B.set([b.seed, b.ph, b.s || 1, b.fairy ? 1 : 0], i * 4); C.set(b.c, i * 3); });
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(P, 3)); g.setAttribute("aB", new THREE.BufferAttribute(B, 4)); g.setAttribute("aC", new THREE.BufferAttribute(C, 3));
  const uni = o.uni || { uTime: U.uTime, uViewDir: U.uViewDir, uPat: { value: new THREE.Vector4(1, 0, 0, 0) }, uOn: { value: 1 }, uRise: { value: 99 }, uPx: { value: 3 }, uK: { value: 6 } };
  const mesh = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: BULB_VS, fragmentShader: BULB_FS, transparent: true, depthWrite: false }));
  mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.castShadow = false;
  return { mesh, uni };
}
// 灯珠照亮树上的针叶 / 彩球 / 礼物：同一份几何再画一遍，只加上每颗灯珠在它周围半格里打的那一点光（加亮混合）。
// 一百多颗灯珠占不了真灯的槽（真灯只有 12 个），所以单独算：针叶的法线、颜色、粗糙度、金属度都从同一张图集里取。
const GLOW_VS = /* glsl */`
attribute vec3 tint; uniform vec2 uUvK;
varying vec3 vWP; varying vec3 vN; varying vec3 vTint; varying vec2 vUv;
void main(){ vec4 wp = modelMatrix * vec4(position, 1.); vWP = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv; vTint = tint; gl_Position = projectionMatrix * viewMatrix * wp; }`;
// 每个像素只看附近的灯珠：按高度分 NBAND 段 × 绕树干分 NSEC 块，每格事先记好离它 0.62 格以内的灯珠（tCell：每格从第几个、几个；tIdx：灯珠号）。
// 原来只按高度分段，一段里要挨个看几十到一百多颗（整棵树这一层占了 1 毫秒左右）；再按角度分以后每格一二十颗，画出来一模一样
const NBAND = 20, BANDH = "0.35", NSEC = 16, IDXW = 1024;
const glowFS = (nb) => /* glsl */`
#define NB ${nb}
#define NBAND ${NBAND}
#define NSEC ${NSEC}
uniform sampler2D tA, tN, tO, tBulb, tCell, tIdx; uniform vec2 uTreeC; uniform float uTime, uGain; uniform vec3 uViewDir;      // tBulb：第 i 列 = 第 i 颗灯珠，第 0 行位置 + 种子，第 1 行颜色 + 相位
uniform vec3 uFill; uniform vec4 uFillY;      // 树里面透出来的暖光（几百颗小灯合起来的那一层）：颜色 × 强度；uFillY = 从多高开始、到多高（不照树下的礼物）
varying vec3 vWP; varying vec3 vN; varying vec3 vTint; varying vec2 vUv;
${BULB_K}
#ifdef ATLAS_SHARP
uniform vec2 uAtlasPixels;
vec2 atlasSample(vec2 uv) { vec2 texel = uv * uAtlasPixels, footprint = clamp(fwidth(texel) * .85, vec2(.0001), vec2(1.)), edge = floor(texel + .5); return (edge + clamp((texel - edge) / footprint, -.5, .5)) / uAtlasPixels; }
#endif
void main(){
  if (uOn < .002) discard;
  vec3 Ng = normalize(vN);
  vec3 dp1 = dFdx(vWP), dp2 = dFdy(vWP); vec2 du1 = dFdx(vUv), du2 = dFdy(vUv);
  vec3 dp2p = cross(dp2, Ng), dp1p = cross(Ng, dp1);
  vec3 Tn = dp2p * du1.x + dp1p * du2.x, Bn = dp2p * du1.y + dp1p * du2.y;
  float tl = dot(Tn, Tn), bl = dot(Bn, Bn);
  if (tl < 1e-18 || bl < 1e-18) { Tn = vec3(0.); Bn = vec3(0.); } else { Tn *= inversesqrt(tl); Bn *= inversesqrt(bl); }
  vec2 uv = vUv;
#ifdef ATLAS_SHARP
  uv = atlasSample(uv);
#endif
  vec3 base = texture2D(tA, uv).rgb * vTint, nt = texture2D(tN, uv).xyz * 2. - 1.; vec4 orm = texture2D(tO, uv);
  vec3 N = normalize(Tn * nt.x + Bn * nt.y + Ng * nt.z), V = uViewDir;
  float rough = orm.g, metal = orm.b, gloss = (1. - rough) * (1. - rough);
  vec3 dif = vec3(0.), spc = vec3(0.);
  // 这个像素在哪一格（高度每 ${BANDH} 格一段 × 绕树干 NSEC 块），只看这一格记下的灯珠
  int band = int(clamp(floor(vWP.y / ${BANDH}), 0., float(NBAND - 1))), sec = int(clamp(floor((atan(vWP.x - uTreeC.x, vWP.z - uTreeC.y) + 3.14159265) / 6.2831853 * float(NSEC)), 0., float(NSEC - 1)));
  vec2 cell = texelFetch(tCell, ivec2(band * NSEC + sec, 0), 0).xy; int c0 = int(cell.x), cn = int(cell.y);
  for (int q = 0; q < cn; q++){
    int j = c0 + q, i = int(texelFetch(tIdx, ivec2(j % ${IDXW}, j / ${IDXW}), 0).r);
    vec4 bp = texelFetch(tBulb, ivec2(i, 0), 0);
    vec3 d = bp.xyz - vWP; float r2 = dot(d, d); if (r2 > .36) continue;
    vec4 bc = texelFetch(tBulb, ivec2(i, 1), 0);
    float k = bulbK(bp.w, bc.w, uTime) * riseK(bp.y, bp.w, uTime); if (k < .01) continue;
    vec3 L = d * inversesqrt(r2 + 1e-5); float x2 = r2 / .36, att = (1. - x2) * (1. - x2) / (1. + r2 * 55.);
    vec3 c = bc.rgb * k * att;
    dif += c * (max(dot(N, L), 0.) * .75 + max(dot(Ng, L) + .35, 0.) * .25);      // 针叶是一簇簇的：光有一点透过去
    vec3 H = normalize(L + V); spc += c * pow(max(dot(N, H), 0.), 6. + 140. * gloss) * gloss * 2.5;
  }
  // 从树里面透出来的暖光：针叶一簇簇的，朝外、朝上的那一面多吃一点，凹进去的缝少吃（法线贴图歪得厉害的地方）
  float fy = smoothstep(uFillY.x, uFillY.y, vWP.y), crev = clamp(nt.z * 1.25 - .2, 0., 1.);
  dif += uFill * uOn * riseK(vWP.y, .5, uTime) * fy * (.55 + .45 * crev) * (.75 + .25 * max(N.y, 0.)) * (.93 + .07 * sin(uTime * 1.7 + vWP.y * 3.));
  vec3 col = base * dif * (1. - metal * .6) + spc * mix(vec3(.6), base * 1.4, metal);
  gl_FragColor = vec4(col * uGain, 1.);
}`;
// center = 树干在哪 [x, z]（分块绕着它分）。
// 灯珠的位置 / 颜色放在一张浮点小图里，不用 uniform 数组：两百多颗 × 2 个 vec4 超过手机的上限（MAX_FRAGMENT_UNIFORM_VECTORS 常见 256，电脑 1024），手机上整个着色器编不过
export function bulbGlowMaterial(tex, list, uni, center = [0, 0]) {
  const nb = Math.max(1, list.length), data = new Float32Array(nb * 2 * 4);
  // 每格记下哪些灯珠可能照到它：高度在这一段上下 0.62 以内，水平方向离这一块扇形（从树干往外的整个楔子）不到 0.62
  //（楔子是凸的：灯珠离扇形边的夹角 δ < 90° 时最近距离是 r·sin δ，再远就是到树干的距离 r）
  const BH = +BANDH, R = 0.62, cells = new Float32Array(NBAND * NSEC * 4), idx = [];
  const pol = list.map((b) => { const dx = b.p[0] - center[0], dz = b.p[2] - center[1]; return [Math.hypot(dx, dz), Math.atan2(dx, dz)]; });
  for (let b = 0; b < NBAND; b++) for (let s = 0; s < NSEC; s++) {
    const lo = b * BH - R, hi = (b + 1) * BH + R, a0 = -Math.PI + s / NSEC * Math.PI * 2, a1 = a0 + Math.PI * 2 / NSEC, am = (a0 + a1) / 2, c = (b * NSEC + s) * 4; cells[c] = idx.length;
    // 最下面一段 / 最上面一段把更低 / 更高的像素也收进来（着色器里按段号夹住）
    list.forEach((q, i) => { const y = q.p[1]; if (!((b === 0 || y >= lo) && (b === NBAND - 1 || y <= hi))) return;
      const [r, th] = pol[i], off = Math.abs(Math.atan2(Math.sin(th - am), Math.cos(th - am))), d = Math.max(0, off - (a1 - a0) / 2);
      if (d === 0 || (d < Math.PI / 2 ? r * Math.sin(d) : r) < R) idx.push(i); });
    cells[c + 1] = idx.length - cells[c];
  }
  const tCell = new THREE.DataTexture(cells, NBAND * NSEC, 1, THREE.RGBAFormat, THREE.FloatType), ih = Math.max(1, Math.ceil(idx.length / IDXW)), id = new Float32Array(IDXW * ih * 4);
  idx.forEach((v, j) => { id[j * 4] = v; });
  const tIdx = new THREE.DataTexture(id, IDXW, ih, THREE.RGBAFormat, THREE.FloatType);
  for (const t of [tCell, tIdx]) { t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; }
  for (let i = 0; i < nb; i++) {
    const b = list[i], o = i * 4, o2 = (nb + i) * 4;
    if (b) data.set([b.p[0], b.p[1], b.p[2], b.seed], o), data.set([b.c[0], b.c[1], b.c[2], b.ph], o2);
    else data[o + 1] = -99;
  }
  const tBulb = new THREE.DataTexture(data, nb, 2, THREE.RGBAFormat, THREE.FloatType);
  tBulb.magFilter = tBulb.minFilter = THREE.NearestFilter; tBulb.generateMipmaps = false; tBulb.needsUpdate = true;
  const defines = tex.pixelGrid ? { ATLAS_SHARP: 1 } : {};
  return new THREE.ShaderMaterial({ defines, uniforms: { ...uni, tA: { value: tex.A }, tN: { value: tex.N }, tO: { value: tex.O }, tBulb: { value: tBulb }, tCell: { value: tCell }, tIdx: { value: tIdx }, uTreeC: { value: new THREE.Vector2(center[0], center[1]) }, uAtlasPixels: { value: tex.pixelGrid }, uGain: { value: 2.4 }, uFill: { value: new THREE.Vector3(0, 0, 0) }, uFillY: { value: new THREE.Vector4(0.5, 0.9, 0, 0) }, uUvK: { value: new THREE.Vector2(1, 1) } },
    vertexShader: GLOW_VS, fragmentShader: glowFS(nb), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
}

// ================= 树顶的星 =================
// 一块永远正对镜头的板子：五角星按美术像素取整（金色描边、里面由金到白、左上两个面亮一点），外面四道慢慢转的星芒（只加亮，不挡东西）。
// 预乘透明：星身 a = 1 盖住后面，星芒 a = 0 只往上加。
const STAR_VS = /* glsl */`
uniform vec3 uPos, uCamR, uCamU, uViewDir; uniform float uS;
varying vec2 vUv;
void main(){ vUv = uv; vec3 p = uPos + (uCamR * position.x + uCamU * position.y) * uS + uViewDir * .4; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`;
const STAR_FS = /* glsl */`
uniform vec3 uGold, uDeep, uCore, uRay; uniform float uTime, uPxN, uK, uBody;
varying vec2 vUv;
float sdStar5(vec2 p, float r, float rf){
  const vec2 k1 = vec2(.809016994375, -.587785252292), k2 = vec2(-k1.x, k1.y);
  p.x = abs(p.x); p -= 2. * max(dot(k1, p), 0.) * k1; p -= 2. * max(dot(k2, p), 0.) * k2; p.x = abs(p.x); p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0., 1.); float h = clamp(dot(p, ba) / dot(ba, ba), 0., r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
void main(){
  vec2 q = vUv * 2. - 1.;                                                   // −1..1，星身占中间 uBody 那么大
  vec2 qs = (floor(q / uBody * uPxN * .5) + .5) / (uPxN * .5);             // 按美术像素取整
  float d = sdStar5(qs, .95, .45);
#ifdef BODY
  if (d >= 0.) discard;
  {
    float e = -d * uPxN * .5;                                               // 离边多少个美术像素
    vec3 c = e < 1. ? uDeep : mix(uGold, uCore, smoothstep(1.5, 5., e));
    vec2 n = normalize(qs + 1e-4); float facet = step(0., n.x * -.6 + n.y * .8);   // 朝左上的那几个面亮一点
    c *= mix(.85, 1.15, facet) * uK;
    gl_FragColor = vec4(c, 1.);
  }
#else
  if (d < 0.) discard;
  // 星芒：四道细光（缓缓转）+ 一圈柔光
  float a = uTime * .15, cs = cos(a), sn = sin(a); vec2 r = mat2(cs, sn, -sn, cs) * q;
  float l = length(q), ray = (exp(-abs(r.x) * 70.) + exp(-abs(r.y) * 70.)) * pow(max(0., 1. - l), 2.5) + (exp(-abs(r.x + r.y) * 110.) + exp(-abs(r.x - r.y) * 110.)) * pow(max(0., 1. - l * 1.6), 2.) * .5;
  float halo = exp(-l * 7.) * .45;
  vec3 c = uRay * (ray * .9 + halo) * uK;
  gl_FragColor = vec4(c, 1.);
#endif
}`;
export function buildStar(U, toHDR, pos, o = {}) {
  const uni = { uPos: { value: new THREE.Vector3(...pos) }, uCamR: U.uCamR, uCamU: U.uCamU, uViewDir: U.uViewDir, uS: { value: o.size || 0.9 }, uTime: U.uTime,
    uGold: { value: toHDR(0xffd24a).multiplyScalar(1.15) }, uDeep: { value: toHDR(0xb07418) }, uCore: { value: toHDR(0xfffae8).multiplyScalar(1.6) }, uRay: { value: toHDR(0xfff2cc).multiplyScalar(0.4) },
    uPxN: { value: o.px || 15 }, uK: { value: 1 }, uBody: { value: o.body || 0.36 } };
  const geo = new THREE.PlaneGeometry(2, 2), grp = new THREE.Group();
  // 星身：写深度（景深按它自己的远近算，不会被当成远处的天虚掉），星外面的像素丢掉
  const body = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: STAR_VS, fragmentShader: STAR_FS, defines: { BODY: 1 } }));
  // 星芒：只往上加
  const rays = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: STAR_VS, fragmentShader: STAR_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  for (const m of [body, rays]) { m.frustumCulled = false; m.castShadow = false; grp.add(m); }
  body.renderOrder = 3; rays.renderOrder = 8;
  return { mesh: grp, uni };
}

// ================= 烟囱的烟 =================
// 几团慢慢往上飘、散开、变淡的软烟（高斯光斑，普通混合）：夜里是被月光照着的一点灰蓝
const SMOKE_VS = /* glsl */`
${PT_VS}
attribute vec4 aA; attribute vec4 aB;
uniform float uTime, uPx; uniform vec3 uC;
varying vec3 vCol; varying float vA;
void main(){
  float u = fract(uTime * aB.x + aB.y);
  vec3 p = aA.xyz + vec3(sin(u * 4. + aB.y * 20.) * .1 * u + u * u * .7, u * aB.z, u * .18);
  vCol = uC; vA = smoothstep(0., .12, u) * (1. - u) * .55;
  gl_PointSize = ptGauss(uPx * (1. + u * aA.w)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
const SMOKE_FS = /* glsl */`${PT_FS}
varying vec3 vCol; varying float vA; void main(){ float a = ptMask() * vA; if (a < .01) discard; gl_FragColor = vec4(vCol, a); }`;
export function buildSmoke(toHDR, sources) {
  const rand = rng(7303), A = [], B = [];
  for (const s of sources) for (let i = 0; i < s.n; i++) { A.push(s.p[0] + (rand() - 0.5) * s.w, s.p[1], s.p[2] + (rand() - 0.5) * s.w, 2.2); B.push(0.12 + rand() * 0.08, rand(), s.rise * (0.7 + rand() * 0.6), 0); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(A.length / 4 * 3), 3)); g.setAttribute("aA", new THREE.BufferAttribute(new Float32Array(A), 4)); g.setAttribute("aB", new THREE.BufferAttribute(new Float32Array(B), 4));
  const uni = { uTime: { value: 0 }, uPx: { value: 4 }, uC: { value: toHDR(0x56607c) } };
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: uni, vertexShader: SMOKE_VS, fragmentShader: SMOKE_FS, transparent: true, depthWrite: false }));
  m.frustumCulled = false; m.renderOrder = 5; m.castShadow = false;
  return { mesh: m, uni };
}
