// Geometry, world materials and baked lighting for standalone HD-2D scenes.
import * as THREE from "three";
import { T, REG as DEFAULT_REGION, NPL, PLS, openAt, clamp, lerp, GLSL_LIB, GLSL_LIGHT } from "./lib.js";
import { sub } from "./tex.js";

// ---- 几何拼装：四边形 + 贴图块（图集里的像素矩形），p0..p3 = 贴图块的 左上、右上、右下、左下 ----
const WHITE = [1, 1, 1];
export class Geo {
  constructor(atlas) { this.p = []; this.n = []; this.uv = []; this.t = []; this.f = []; this.idx = []; this.AW = atlas.w; this.AH = atlas.h; this.xf = null; }
  // 临时套一个变换（绕 (cx, cy, cz) 先后转 rz、rx、ry）：歪着放的东西用
  at(cx, cy, cz, ry, rx, rz, fn) {
    const m = new THREE.Matrix4().makeTranslation(cx, cy, cz).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0, "YXZ"))).multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, -cz));
    const prev = this.xf; this.xf = prev ? prev.clone().multiply(m) : m; fn(); this.xf = prev; return this;
  }
  vert(p, n, u, v, tint = WHITE, flag = 0) {
    if (this.xf) { const e = this.xf.elements, x = p[0], y = p[1], z = p[2], a = n[0], b = n[1], c = n[2];
      this.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]); this.n.push(e[0] * a + e[4] * b + e[8] * c, e[1] * a + e[5] * b + e[9] * c, e[2] * a + e[6] * b + e[10] * c); }
    else { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); }
    this.uv.push(u / this.AW, v / this.AH); this.t.push(tint[0], tint[1], tint[2]); this.f.push(flag); return this.p.length / 3 - 1;
  }
  quad(p0, p1, p2, p3, R, o) {
    const tint = (o && o.tint) || WHITE, flag = (o && o.flag) || 0, e = 0.02;
    let n = o && o.n;
    if (!n) { const ax = p3[0] - p0[0], ay = p3[1] - p0[1], az = p3[2] - p0[2], bx = p1[0] - p0[0], by = p1[1] - p0[1], bz = p1[2] - p0[2]; let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1; n = [nx / l, ny / l, nz / l]; }
    const ns = Array.isArray(n[0]) ? n : [n, n, n, n], u0 = R.x + e, u1 = R.x + R.w - e, v0 = R.y + e, v1 = R.y + R.h - e;
    const a = this.vert(p0, ns[0], u0, v0, tint, flag), b = this.vert(p1, ns[1], u1, v0, tint, flag), c = this.vert(p2, ns[2], u1, v1, tint, flag), d = this.vert(p3, ns[3], u0, v1, tint, flag);
    this.idx.push(a, d, c, a, c, b);
    return this;
  }
  // 长方体。tx：{ top, s, e, w, n, all }（缺的面用 all；all 也没有就不建这个面）。o.bevel：顶边倒角；o.flagTop：顶面按“剖切面”受光
  box(x0, x1, y0, y1, z0, z1, tx, o = {}) {
    const b = o.bevel || 0, bp = b ? Math.max(1, Math.round(b * T)) : 0, q = { tint: o.tint, flag: o.flagAll ? 1 : 0 }, qt = { tint: o.tint, flag: (o.flagTop || o.flagAll) ? 1 : 0 };
    const F = (k) => (o.skip && o.skip.indexOf(k) >= 0) ? null : (tx[k] || tx.all);
    const side = (R, TL, TR, BR, BL, cTL, cTR) => {
      if (!R) return;
      if (b) { this.quad(cTL, cTR, TR, TL, sub(R, 0, 0, R.w, bp), qt); this.quad(TL, TR, BR, BL, sub(R, 0, bp, R.w, R.h - bp), q); }
      else this.quad(TL, TR, BR, BL, R, q);
    };
    const yt = y1 - b;
    if (F("top")) this.quad([x0 + b, y1, z0 + b], [x1 - b, y1, z0 + b], [x1 - b, y1, z1 - b], [x0 + b, y1, z1 - b], F("top"), qt);
    side(F("s"), [x0, yt, z1], [x1, yt, z1], [x1, y0, z1], [x0, y0, z1], [x0 + b, y1, z1 - b], [x1 - b, y1, z1 - b]);
    side(F("e"), [x1, yt, z1], [x1, yt, z0], [x1, y0, z0], [x1, y0, z1], [x1 - b, y1, z1 - b], [x1 - b, y1, z0 + b]);
    side(F("w"), [x0, yt, z0], [x0, yt, z1], [x0, y0, z1], [x0, y0, z0], [x0 + b, y1, z0 + b], [x0 + b, y1, z1 - b]);
    side(F("n"), [x1, yt, z0], [x0, yt, z0], [x0, y0, z0], [x1, y0, z0], [x1 - b, y1, z0 + b], [x0 + b, y1, z0 + b]);
    if (y0 > 0.005 && F("bottom")) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], F("bottom"), q);
    return this;
  }
  // 圆柱 / 圆台（侧面平滑法线，贴图块横向绕一圈）；Rtop 给了就封顶
  cyl(cx, cz, y0, y1, r0, r1, seg, Rs, Rtop, o = {}) {
    const q = { tint: o.tint }, sl = (r0 - r1) / (y1 - y0 || 1);
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const n0 = [c0, sl, s0], n1 = [c1, sl, s1], R = sub(Rs, Rs.w * i / seg, 0, Rs.w / seg, Rs.h);
      this.quad([cx + c1 * r1, y1, cz + s1 * r1], [cx + c0 * r1, y1, cz + s0 * r1], [cx + c0 * r0, y0, cz + s0 * r0], [cx + c1 * r0, y0, cz + s1 * r0], R, { tint: o.tint, n: [n1, n0, n0, n1] });
      if (Rtop) { const u = Rtop.x + Rtop.w / 2, v = Rtop.y + Rtop.h / 2, ru = Rtop.w / 2 - 0.02, rv = Rtop.h / 2 - 0.02, N = [0, 1, 0], t = o.tint || WHITE;
        const a = this.vert([cx, y1, cz], N, u, v, t), bb = this.vert([cx + c0 * r1, y1, cz + s0 * r1], N, u + c0 * ru, v + s0 * rv, t), cc = this.vert([cx + c1 * r1, y1, cz + s1 * r1], N, u + c1 * ru, v + s1 * rv, t);
        this.idx.push(a, cc, bb); }
    }
    return this;
  }
  // 三角形：uv 是贴图块里的像素坐标 [u, v]
  tri(p0, p1, p2, R, uv, o) {
    const tint = (o && o.tint) || WHITE, flag = (o && o.flag) || 0, ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2], bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1, n = [nx / l, ny / l, nz / l];
    const a = this.vert(p0, n, R.x + uv[0][0], R.y + uv[0][1], tint, flag), b = this.vert(p1, n, R.x + uv[1][0], R.y + uv[1][1], tint, flag), c = this.vert(p2, n, R.x + uv[2][0], R.y + uv[2][1], tint, flag);
    this.idx.push(a, b, c); return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("tint", new THREE.Float32BufferAttribute(this.t, 3)); g.setAttribute("flag", new THREE.Float32BufferAttribute(this.f, 1)); g.setIndex(this.idx);
    return g;
  }
}

// ---- 世界材质：像素贴图（图集）+ 高清光照 ----
const WORLD_VS = /* glsl */`
attribute vec3 tint; attribute float flag; uniform vec2 uUvK;
varying vec3 vWP; varying vec3 vN; varying vec3 vTint; varying vec2 vUv; varying float vFlag;
void main(){ vec4 wp = modelMatrix * vec4(position, 1.); vWP = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv * uUvK; vTint = tint; vFlag = flag; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const WORLD_FS = /* glsl */`
#include <common>
#include <packing>
${GLSL_LIB}
${GLSL_LIGHT}
uniform sampler2D tA, tN, tO, tE; uniform float uEmis;
uniform sampler2D tRefl; uniform mat4 uReflM; uniform float uReflK;
uniform vec4 uCut, uCut2;
uniform vec3 uFogC; uniform vec4 uFogP;      // 远景雾（正交镜头用）：uFogP = 中心 x, z, 从多远开始, 多远全淡进 uFogC；w ≤ 0 = 不起雾
varying vec3 vWP; varying vec3 vN; varying vec3 vTint; varying vec2 vUv; varying float vFlag;
#ifdef ATLAS_SHARP
uniform vec2 uAtlasPixels;
vec2 atlasSample(vec2 uv) {
  vec2 texel = uv * uAtlasPixels;
  vec2 footprint = clamp(fwidth(texel) * .85, vec2(.0001), vec2(1.));
  vec2 edge = floor(texel + .5);
  return (edge + clamp((texel - edge) / footprint, -.5, .5)) / uAtlasPixels;
}
#endif
void main(){
  vec3 Ng = normalize(vN);
#ifdef GROUND
  vec2 uv = (vWP.xz - uReg.xy) / uReg.zw;
  vec3 Tn = vec3(1., 0., 0.), Bn = vec3(0., 0., 1.);
#else
  vec2 uv = vUv;
  vec3 dp1 = dFdx(vWP), dp2 = dFdy(vWP); vec2 du1 = dFdx(vUv), du2 = dFdy(vUv);
  vec3 dp2p = cross(dp2, Ng), dp1p = cross(Ng, dp1);
  vec3 Tn = dp2p * du1.x + dp1p * du2.x, Bn = dp2p * du1.y + dp1p * du2.y;
  float tl = dot(Tn, Tn), bl = dot(Bn, Bn);
  if (tl < 1e-18 || bl < 1e-18) { Tn = vec3(0.); Bn = vec3(0.); } else { Tn *= inversesqrt(tl); Bn *= inversesqrt(bl); }
#endif
#ifdef ATLAS_SHARP
  uv = atlasSample(uv);
#endif
  // 地牢式剖切（uCut.w > 0 才走，平时整段跳过）：这一点顺着视线往里，落到地面、或者落到人物半身高的地方，在战场那一圈里 → 它挡着战场，抖动渐隐地不画
  if (uCut.w > .001 && vWP.y > uCut2.x + .1) {
    float vy = max(uViewDir.y, .05), t0 = (vWP.y - uCut2.x) / vy, t1 = max(0., vWP.y - uCut2.x - .9) / vy;
    float d = min(length(vWP.xz - uViewDir.xz * t0 - uCut.xy), length(vWP.xz - uViewDir.xz * t1 - uCut.xy)) / uCut.z;
    float grain = hdIGN(floor(gl_FragCoord.xy + uPxOff));
    if (d < 1. && grain < uCut.w * smoothstep(1., .8, d)) discard;
  }
  vec4 a = texture2D(tA, uv); vec3 nt = texture2D(tN, uv).xyz * 2. - 1.; vec4 orm = texture2D(tO, uv);
  vec3 N = normalize(Tn * nt.x + Bn * nt.y + Ng * nt.z);
  vec3 col = hdLight(vWP, N, Ng, a.rgb * vTint, orm.g, orm.b, step(.5, vFlag) * step(vFlag, 1.5), orm.r, hdDither());
#ifndef GROUND
  col += texture2D(tE, uv).rgb * uEmis;
  if (vFlag > 1.5) {
#else
  {
#endif
  // 镜面倒影：光滑的地砖 / 钢板 / 油渍映出上面的东西（倒影按每个贴图像素的法线错开一点，碎成一格一格的）
  float gl = (1. - orm.g) * (1. - orm.g);
  if (gl > .03 && uReflK > 0.) {
    vec4 rc = uReflM * vec4(vWP, 1.); vec2 ruv = rc.xy / rc.w * .5 + .5 + nt.xy * .005, bo = vec2(.003 + orm.g * .012, 0.);
    vec3 rf = texture2D(tRefl, ruv).rgb * .4 + (texture2D(tRefl, ruv + bo.xy).rgb + texture2D(tRefl, ruv - bo.xy).rgb + texture2D(tRefl, ruv + bo.yx).rgb + texture2D(tRefl, ruv - bo.yx).rgb) * .15;
    col += rf * gl * mix(.34, .8, orm.b) * uReflK * orm.r;
  }
  }
  if (uFx.z > .5) { vec4 lmD = hdLM3(vWP + vec3(Ng.x, 0., Ng.z) * .2); float sD = hdShadow(vWP, Ng, hdDither());
    col = uFx.z < 1.5 ? vec3(hdOpen(vWP)) * 2. : uFx.z < 2.5 ? lmD.rgb : uFx.z < 3.5 ? vec3(sD) * 2. : uFx.z < 4.5 ? vec3(lmD.a) * 2. : uFx.z < 5.5 ? N * .5 + .5 : uFx.z < 6.5 ? hdBrdf(N, uViewDir, uSunDir, a.rgb * vTint, orm.g, orm.b) * uSunCol * sD * hdOpen(vWP) : uFx.z < 7.5 ? vec3(hdCloud(vWP.xz)) * 2. : uFx.z < 8.5 ? vec3(hdDbgA * hdDbgA) * .5 : hdDbgC * 2.; }
  // 远景雾：post 的雾是给透视镜头的（正交下整片发白）。这里按离画面中心（uFogP.xy）的水平距离淡进雾色，南北方向的距离算长 1.25 倍
  if (uFogP.w > 0.) { float fd = length((vWP.xz - uFogP.xy) * vec2(1., 1.25)), ff = smoothstep(uFogP.z, uFogP.w, fd); col = mix(col, uFogC, ff); }
  gl_FragColor = vec4(col, 1.);
}`;
// uvK：贴图坐标的缩放（室内标准块的图集用多少裁多少，裁掉的那截让纵向坐标放大回来；不给 = 不缩放）
export function worldMaterial(U, tex, ground, uvK) {
  const defines = ground ? { GROUND: 1 } : {};
  if (tex.pixelGrid) defines.ATLAS_SHARP = 1;
  return new THREE.ShaderMaterial({ uniforms: { ...U, uAtlasPixels: { value: tex.pixelGrid }, tA: { value: tex.A }, tN: { value: tex.N }, tO: { value: tex.O }, tE: { value: tex.E || tex.A }, uEmis: U.uEmis || { value: 2.5 }, tRefl: U.tRefl, uReflM: U.uReflM, uReflK: U.uReflK, uUvK: { value: new THREE.Vector2(uvK ? uvK[0] : 1, uvK ? uvK[1] : 1) } }, defines, vertexShader: WORLD_VS, fragmentShader: WORLD_FS });
}

// ---- 环境光图（CPU 烘）：室外 = 天光 × 遮挡；室内 = 从门窗漫进来的天光 + 阳光落地后的反弹，在格子图里扩散；alpha = 室内遮罩 ----
// o（默认露天）：mask 室内遮罩、inside 室内空气范围、isWall、openings 进光口、fy 楼面高度、base 室内底色、
// reg 覆盖范围（世界格 { x0, z0, w, h }，默认使用底层引擎的 REG）、maskAt / insideAt = 用函数代替长方形清单（室内标准块按格子图洪水填充算出来的）
export const LMENV = { day: [1, 1, 1], sun: [1, 1, 1], lamp: 0 };      // hd.js todStep 每次采样后写；lamp = 灯亮几成（0 白天，1 夜里）
export function* bakeLM(solidAt, extraSources, o = {}) {
  const REG = o.reg || DEFAULT_REGION;
  const inRects = (rects, x, z) => {
    for (const [x0, x1, z0, z1] of rects) if (x >= x0 && x < x1 && z >= z0 && z < z1) return true;
    return false;
  };
  const mask = o.mask || [], inside = o.inside || [], OPS = o.openings || [];
  const wallAt = o.isWall || (() => false), fy = o.fy || 0;
  const inMask = o.maskAt || ((x, z) => inRects(mask, x, z));
  const inAir = o.insideAt || ((x, z) => inRects(inside, x, z));
  const G = 8, W = REG.w * G, H = REG.h * G, n = W * H;
  const solid = new Float32Array(n), ins = new Float32Array(n);
  for (let j = 0; j < H; j++) { if ((j & 63) === 63) yield; for (let i = 0; i < W; i++) { const x = REG.x0 + (i + 0.5) / G, z = REG.z0 + (j + 0.5) / G; solid[j * W + i] = solidAt(x, z); ins[j * W + i] = inMask(x, z) ? 1 : 0; } }
  const blur = (src, rad, w = W, h = H) => { const tmp = new Float32Array(src.length), out = new Float32Array(src.length), k = 2 * rad + 1;
    for (let j = 0; j < h; j++) { let s = 0; for (let i = -rad; i <= rad; i++) s += src[j * w + clamp(i, 0, w - 1)]; for (let i = 0; i < w; i++) { tmp[j * w + i] = s / k; s += src[j * w + clamp(i + rad + 1, 0, w - 1)] - src[j * w + clamp(i - rad, 0, w - 1)]; } }
    for (let i = 0; i < w; i++) { let s = 0; for (let j = -rad; j <= rad; j++) s += tmp[clamp(j, 0, h - 1) * w + i]; for (let j = 0; j < h; j++) { out[j * w + i] = s / k; s += tmp[clamp(j + rad + 1, 0, h - 1) * w + i] - tmp[clamp(j - rad, 0, h - 1) * w + i]; } }
    return out; };
  yield;
  const occ = blur(blur(solid, 2), 2), occT = blur(solid, 1), insB = blur(ins, 1);
  yield;
  // 室内扩散（每格 4 个采样点）
  const g = 4, w = REG.w * g, h = REG.h * g, free = new Uint8Array(w * h), fixed = new Uint8Array(w * h), E = new Float32Array(w * h * 3), patch = new Float32Array(w * h);
  const at = (x, z) => { const i = Math.floor((x - REG.x0) * g), j = Math.floor((z - REG.z0) * g); return (i < 0 || j < 0 || i >= w || j >= h) ? -1 : j * w + i; };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = REG.x0 + (i + 0.5) / g, z = REG.z0 + (j + 0.5) / g; free[j * w + i] = inAir(x, z) && !wallAt(x, z) && solidAt(x, z) < 0.5 ? 1 : 0; }
  const src = (x, z, col, kk) => { const c = at(x, z); if (c < 0 || !free[c]) return; fixed[c] = 1; E[c * 3] = Math.max(E[c * 3], col[0] * kk); E[c * 3 + 1] = Math.max(E[c * 3 + 1], col[1] * kk); E[c * 3 + 2] = Math.max(E[c * 3 + 2], col[2] * kk); };
  // 时间更替：门窗漫进来的天光按现在的天色（LMENV.day），阳光落地后的反弹按现在的主光（LMENV.sun）；白天锚点两样都是 [1,1,1]，和以前一样
  const DAY = [0.7 * LMENV.day[0], 0.69 * LMENV.day[1], 0.66 * LMENV.day[2]], SKY = [0.6 * LMENV.day[0], 0.74 * LMENV.day[1], 1.0 * LMENV.day[2]], BOUNCE = [0.62 * LMENV.sun[0], 0.5 * LMENV.sun[1], 0.33 * LMENV.sun[2]];
  for (const op of OPS) {
    const low = op.b0 - fy < 0.5, str = low ? 1 : 0.5 * Math.min(1, (op.b1 - op.b0) / 1.2);
    for (let a = op.a0; a <= op.a1; a += 0.125) { if (op.axis === 0) { src(op.c - 0.15, a, DAY, str); src(op.c - 0.6, a, DAY, str); src(op.c - 1.1, a, DAY, str * (low ? 1 : 0.8)); } else if (op.axis === 1) { src(a, op.c - 0.15, DAY, str); src(a, op.c - 0.5, DAY, str); } }
  }
  for (const s of extraSources) src(s[0], s[1], s[2] || SKY, s[3] || 1);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const c = j * w + i; if (!free[c]) continue; const x = REG.x0 + (i + 0.5) / g, z = REG.z0 + (j + 0.5) / g, s = openAt(x, fy + 0.02, z, OPS); patch[c] = s; if (s > 0.05) { fixed[c] = 1; for (let k = 0; k < 3; k++) E[c * 3 + k] = Math.max(E[c * 3 + k], BOUNCE[k] * s * 0.62); } }
  const AB = 0.9965, RHO = 0.6;
  for (let it = 0; it < 220; it++) {
    if ((it & 3) === 3) yield;
    const fwd = (it & 1) === 0;
    for (let jj = 0; jj < h; jj++) { const j = fwd ? jj : h - 1 - jj; for (let ii = 0; ii < w; ii++) { const i = fwd ? ii : w - 1 - ii, c = j * w + i; if (!free[c] || fixed[c]) continue;
      for (let k = 0; k < 3; k++) { const e = E[c * 3 + k]; let s = 0;
        s += (i > 0 && free[c - 1]) ? E[(c - 1) * 3 + k] : e * RHO; s += (i < w - 1 && free[c + 1]) ? E[(c + 1) * 3 + k] : e * RHO;
        s += (j > 0 && free[c - w]) ? E[(c - w) * 3 + k] : e * RHO; s += (j < h - 1 && free[c + w]) ? E[(c + w) * 3 + k] : e * RHO;
        E[c * 3 + k] = s * 0.25 * AB; } } }
  }
  // 墙体 / 家具占的格子没有值：从邻居抹过来，免得墙面采到黑
  for (let pass = 0; pass < 3; pass++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const c = j * w + i; if (free[c]) continue; let s0 = 0, s1 = 0, s2 = 0, m = 0;
    for (const d of [-1, 1, -w, w]) { const q = c + d; if (q < 0 || q >= w * h || !(free[q] || fixed[q] === 2)) continue; s0 += E[q * 3]; s1 += E[q * 3 + 1]; s2 += E[q * 3 + 2]; m++; }
    if (m) { E[c * 3] = s0 / m; E[c * 3 + 1] = s1 / m; E[c * 3 + 2] = s2 / m; fixed[c] = 3; } }
  for (let c = 0; c < w * h; c++) if (fixed[c] === 3) fixed[c] = 2;
  const Es = (k, x, z) => { const fx = clamp((x - REG.x0) * g - 0.5, 0, w - 1.001), fz = clamp((z - REG.z0) * g - 0.5, 0, h - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, c = j * w + i; return lerp(lerp(E[c * 3 + k], E[(c + 1) * 3 + k], u), lerp(E[(c + w) * 3 + k], E[(c + w + 1) * 3 + k], u), v); };
  const pb = blur(patch, 1, w, h), Ps = (x, z) => { const i = clamp(Math.floor((x - REG.x0) * g), 0, w - 1), j = clamp(Math.floor((z - REG.z0) * g), 0, h - 1); return pb[j * w + i]; };   // 光斑里面不叠加它自己的反弹光（不然窗格的影子被填平）
  const SKYAMB = [0.29, 0.39, 0.6], BASE = o.base || [0.54, 0.52, 0.49], baseAt = o.baseAt || null, out = new Uint16Array(n * 4), hf = THREE.DataUtils.toHalfFloat;      // o.baseAt(x, z) = 按位置给室内底色（地下的图：房间外暗一档、地图外面渐渐黑下去）；不给 = 整张一个底色
  yield;
  for (let j = 0; j < H; j++) { if ((j & 31) === 31) yield; for (let i = 0; i < W; i++) {
    const c = j * W + i, x = REG.x0 + (i + 0.5) / G, z = REG.z0 + (j + 0.5) / G, m = insB[c], o = occ[c], ot = occT[c], BS = baseAt ? baseAt(x, z) : BASE;
    for (let k = 0; k < 3; k++) { const outd = SKYAMB[k] * (1 - 0.45 * o) * (1 - 0.22 * ot), ind = (BS[k] + Es(k, x, z) * (1 - 0.85 * Math.min(1, Ps(x, z) * 1.6))) * (1 - 0.2 * o) * (1 - 0.2 * ot); out[c * 4 + k] = hf(lerp(outd, ind, m)); }
    out[c * 4 + 3] = hf(m);
  } }
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

// ---- 室内灯的静态阴影：每盏灯朝六个方向各拍一张“离灯多远”，拼进一张图集。家具、楼梯、墙都不动，所以只拍一次。
// 只画背面（和太阳那张一样）：受光的正面不在图里，不会自己遮自己；离灯 0.3 格以内的东西（灯具自己）不算。
// lv = 哪一层（它的灯 lights、挡光的网格 casters()）。返回 { rt, sh }：sh[灯号] = 用图集里第几块 + 1（0 = 没有阴影）
// rtIn：拍进这张现成的图集（镇上各栋楼的室内共用一张，进哪栋楼就在换图的黑屏里重拍哪栋 —— 一层一张要多占几百兆显存）
// 试玩版补丁：灯光阴影图集每格分辨率按浏览器上限取（QQ / OPPO 系统浏览器贴图上限 4096，原来 6144 宽建不出来、灯全灭）
function plsFace(r) { if (plsFace.v) return plsFace.v; let m = 8192; try { const gl = r.getContext(); m = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_VIEWPORT_DIMS)[0]); } catch (e) { m = 4096; } plsFace.v = Math.max(64, Math.min(PLS.face, Math.floor(m / (3 * PLS.cols)), Math.floor(m / (2 * PLS.rows)))); if (plsFace.v < PLS.face) console.warn("HD 画面层：贴图上限 " + m + "，灯光阴影每格 " + PLS.face + " → " + plsFace.v); return plsFace.v; }
export function bakePointShadows(renderer, world, lv, rtIn) {
  const S = plsFace(renderer), rt = rtIn || new THREE.WebGLRenderTarget(S * 3 * PLS.cols, S * 2 * PLS.rows, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, generateMipmaps: false });
  const mat = new THREE.ShaderMaterial({ uniforms: { uLP: { value: new THREE.Vector3() } }, side: THREE.BackSide,
    vertexShader: "varying vec3 vWP; void main(){ vec4 wp = modelMatrix * vec4(position, 1.); vWP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }",
    fragmentShader: ["#include <common>", "#include <packing>", "uniform vec3 uLP; varying vec3 vWP; void main(){ gl_FragColor = packDepthToRGBA(clamp(length(vWP - uLP) / " + PLS.range.toFixed(1) + ", 0., 1.)); }"].join(String.fromCharCode(10)) });
  const sc = new THREE.Scene(); for (const g of lv.casters()) { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; sc.add(m); }
  const cam = new THREE.PerspectiveCamera(Math.atan(PLS.tan) * 360 / Math.PI, 1, 0.3, PLS.range + 1);
  const F = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], UP = [[0, 1, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, 1, 0]];
  const pc = renderer.getClearColor(new THREE.Color()), pa = renderer.getClearAlpha(), pauto = renderer.autoClear;
  renderer.setClearColor(0xffffff, 1); renderer.autoClear = false; rt.scissorTest = true;
  let slot = 0; const sh = new Array(NPL).fill(0);
  lv.lights.forEach((l, li) => {
    if (li >= NPL || (l.mode !== undefined && !l.shadow) || l.noShadow || slot >= PLS.cols * PLS.rows) return;
    const i = slot++;
    mat.uniforms.uLP.value.set(l.p[0], l.p[1], l.p[2]); cam.position.set(l.p[0], l.p[1], l.p[2]);
    for (let k = 0; k < 6; k++) {
      cam.up.set(UP[k][0], UP[k][1], UP[k][2]); cam.lookAt(l.p[0] + F[k][0], l.p[1] + F[k][1], l.p[2] + F[k][2]); cam.updateMatrixWorld();
      const x = ((k % 3) + (i % PLS.cols) * 3) * S, y = (Math.floor(k / 3) + Math.floor(i / PLS.cols) * 2) * S;
      rt.viewport.set(x, y, S, S); rt.scissor.set(x, y, S, S);
      renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc, cam);
    }
    sh[li] = i + 1;
  });
  renderer.setRenderTarget(null); renderer.setClearColor(pc, pa); renderer.autoClear = pauto;
  mat.dispose();
  return { rt, sh };
}
// 只重拍一盏灯的那一块（会动的灯、换了一盏灯；洞穴的手提灯每走一步拍一次）：和上面是同一套画法、同一张图集。
// cs = pointCasterScene(挡光的几何体) 建一次反复用；p = 灯在哪（世界坐标）；slot = 图集里第几块；rt = 那张图集
export function pointCasterScene(geos) {
  const mat = new THREE.ShaderMaterial({ uniforms: { uLP: { value: new THREE.Vector3() } }, side: THREE.BackSide,
    vertexShader: "varying vec3 vWP; void main(){ vec4 wp = modelMatrix * vec4(position, 1.); vWP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }",
    fragmentShader: ["#include <common>", "#include <packing>", "uniform vec3 uLP; varying vec3 vWP; void main(){ gl_FragColor = packDepthToRGBA(clamp(length(vWP - uLP) / " + PLS.range.toFixed(1) + ", 0., 1.)); }"].join(String.fromCharCode(10)) });
  const sc = new THREE.Scene(); for (const g of geos) { if (!g.boundingSphere) g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.frustumCulled = true; sc.add(m); }      // 按块剔除：挡光体切了块的话（洞穴），每个面只画灯周围那几块
  return { sc, mat, cam: new THREE.PerspectiveCamera(Math.atan(PLS.tan) * 360 / Math.PI, 1, 0.3, PLS.range + 1) };
}
const PL_F = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], PL_UP = [[0, 1, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, 1, 0]], plC = new THREE.Color();
export function bakePointSlot(renderer, cs, p, slot, rt) {
  const S = plsFace(renderer), { sc, mat, cam } = cs, pa = renderer.getClearAlpha(), pauto = renderer.autoClear, prt = renderer.getRenderTarget(), su = renderer.shadowMap.autoUpdate; renderer.getClearColor(plC);
  renderer.setClearColor(0xffffff, 1); renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; rt.scissorTest = true;
  mat.uniforms.uLP.value.set(p[0], p[1], p[2]); cam.position.set(p[0], p[1], p[2]);
  for (let k = 0; k < 6; k++) {
    cam.up.set(PL_UP[k][0], PL_UP[k][1], PL_UP[k][2]); cam.lookAt(p[0] + PL_F[k][0], p[1] + PL_F[k][1], p[2] + PL_F[k][2]); cam.updateMatrixWorld();
    const x = ((k % 3) + (slot % PLS.cols) * 3) * S, y = (Math.floor(k / 3) + Math.floor(slot / PLS.cols) * 2) * S;
    rt.viewport.set(x, y, S, S); rt.scissor.set(x, y, S, S);
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc, cam);
  }
  renderer.setRenderTarget(prt); renderer.setClearColor(plC, pa); renderer.autoClear = pauto; renderer.shadowMap.autoUpdate = su;
}
