// 圣诞雪夜（xmas/）：漂在夜空里的一块圆形雪岛，像一个雪景球。正中一棵挂满彩灯、彩球的圣诞树（树顶一颗金星），
// 树下一圈礼物，后面两栋亮着暖灯的小屋，路灯、雪人、长椅、雪橇、结冰的小池塘（映出树上的灯），一直在下雪。
// 做法照 v6（AGENTS.md「新建一个场景」）：材质 = paint.js 逐像素画进图集，几何 = Geo，世界材质 / 环境光图 / 灯的阴影 / 光晕都是 engine/ 现成的；
// 特效（天、雪、灯珠、星、烟）在 fx.js。坐标：x = 东，z = 南（镜头默认在东南往西北看），y = 高，单位“格”。
import * as THREE from "three";
import { T, rng, hash2, clamp, makeUniforms, makeNoiseTexture, setSunDir, SUN, NPL, NSP, setOpenings } from "./hd/lib.js";
import { Atlas } from "./hd/tex.js";
import { makeGlowMesh } from "./hd/kit.js";
import { Geo, bakeLM, worldMaterial } from "./hd/scene.js";
import { KEYS, MOON } from "./hd/tod.js";
import { makeToHDR } from "./hd/hdr.js";
import { paintGround } from "./paint.js";
import { makeXmasKit } from "./props.js";
import { buildTree, envR } from "./tree.js";
import { buildHouse } from "./house.js";
import { buildSky, buildSnow, buildBulbs, bulbGlowMaterial, buildStar, buildSmoke, bulbK, riseK } from "./fx.js";
import { paintGifts } from "./gifts.js";

// ---- 布局：树在正中（主角，高 6 格多），别的都往岛边上放、矮一截 ----
export const ISL = { r: 6.9, y1: -0.7 };
export const BED = { r0: 2.2, r1: 2.5, h: 0.22, fill: 0.14 };
export const TREE = { x: 0, z: -0.4, bedY: BED.fill + 0.04, tiers: [
  { y0: 0.62, y1: 1.86, rb: 2.0, rt: 0.48, seg: 44 },
  { y0: 1.28, y1: 2.44, rb: 1.78, rt: 0.43, seg: 40 },
  { y0: 1.92, y1: 3.0, rb: 1.55, rt: 0.38, seg: 36 },
  { y0: 2.52, y1: 3.54, rb: 1.32, rt: 0.32, seg: 32 },
  { y0: 3.08, y1: 4.04, rb: 1.1, rt: 0.27, seg: 28 },
  { y0: 3.6, y1: 4.5, rb: 0.88, rt: 0.21, seg: 24 },
  { y0: 4.08, y1: 4.94, rb: 0.67, rt: 0.15, seg: 20 },
  { y0: 4.52, y1: 5.36, rb: 0.47, rt: 0.09, seg: 16 },
  { y0: 4.94, y1: 5.9, rb: 0.28, rt: 0, seg: 12 },
], star: 6.12 };
const HA = { cx: -3.9, cz: -3.4, L: 1.9, D: 1.4, h: 1.22, rh: 0.8, rot: 0 };
const HB = { cx: 3.9, cz: -3.5, L: 1.5, D: 1.7, h: 1.12, rh: 0.95, rot: -Math.PI / 2 };
// 路灯：左前、右后两盏，再加一盏在两个人开场站的地方左前方、小路边上（用户：默认视角前面没有灯，两个人脸上昏暗；侧面有路灯照着拍照好看）。
//   试过人的右后方、小路西边：脸都在侧光 / 背光里；左前方这盏的光从左前上方打到脸上。灯槽一共 12 盏，为它把树的补光从 5 盏匀成 4 盏
export const LAMPS = [[-3.1, 1.95], [3.05, -1.85], [0.7, 3.85]];
export const POND = { x: 3.25, z: 3.15, rx: 1.15, rz: 0.75 };
export const SNOWMAN = [-3.9, 3.35];
const PATHS = [[[-3.85, -2.55], [-1.9, -1.55]], [[3.9, -2.6], [1.9, -1.5]], [[0, 2.0], [0.2, 4.1]], [[0.2, 4.1], [0.1, 7]]];

const segD = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz), 0, 1); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
export const pathD = (x, z) => { let d = 9; for (const [a, b] of PATHS) d = Math.min(d, segD(x, z, a, b)); return d; };
export const pondE = (x, z) => ((x - POND.x) / POND.rx) ** 2 + ((z - POND.z) / POND.rz) ** 2;

// 一串脚印：从小屋 A 的门口出来，绕过树走到雪人那里
function footprints() {
  const pl = [[-3.8, -2.5], [-3.25, -1.2], [-3.35, 0.4], [-3.6, 1.9], [-3.6, 2.75]], out = [];
  for (let s = 0; s < pl.length - 1; s++) { const [ax, az] = pl[s], [bx, bz] = pl[s + 1], L = Math.hypot(bx - ax, bz - az), a = Math.atan2(bx - ax, bz - az), n = Math.floor(L / 0.17);
    for (let i = 0; i < n; i++) { const f = i / n, side = (out.length & 1) ? 1 : -1, px = ax + (bx - ax) * f, pz = az + (bz - az) * f; out.push([px + Math.cos(a) * 0.06 * side, pz - Math.sin(a) * 0.06 * side, -a]); } }
  return out;
}

// ================= 搭场景 =================
function* buildLevel(G, TG, GG, atlas) {
  const k = makeXmasKit(atlas, G, TG, GG), out = k.out;
  // 每件东西（石台、礼物、小屋、路灯、松树……）画进自己的一份几何：入场动画按件弹出来。kind 决定出场的先后
  const parts = [], part = (kind, fn) => { const g = new Geo(atlas); k.setG(g); fn(g); k.setG(G); parts.push({ kind, g }); };
  k.island(ISL.r, ISL.y1, paintGround(ISL.r, { pathD, pondE, tone: 3.0, prints: footprints(), tracks: [[1.45, 4.5, 2.2, 6.6], [1.2, 4.62, 1.92, 6.7]] }));
  yield;
  // ---- 主角：圣诞树（tree.js）+ 石台 + 树下的礼物 ----
  part("bed", () => k.treeBed(TREE.x, TREE.z, BED.r0, BED.r1, BED.h, BED.fill));
  const tr = buildTree(k, TG, TREE);
  yield;
  // 树下的礼物：一个个单独的网格，数量可调、能拆开（gifts.js）；这里只画材质、拼几何
  const gifts = paintGifts(k, atlas, TREE);
  yield;
  // ---- 配角：两栋小屋（在树后面两侧）----
  part("house", (g) => buildHouse(k, g, { ...HA, seed: 3100, style: "timber", doorCol: [128, 30, 30], shutter: [40, 78, 58], curtain: [196, 56, 46],
    posts: [0.22, 0.78], braces: [[4, 30, 12, 4], [57, 30, 49, 4]],
    door: { f: "s", u: 0.95 }, wins: [{ f: "s", u: 0.36, y: 0.72, w: 0.36, h: 0.4, light: true }, { f: "s", u: 1.54, y: 0.72, w: 0.36, h: 0.4 }, { f: "e", u: 0.7, y: 0.75, w: 0.34, h: 0.38 }, { f: "w", u: 0.7, y: 0.75, w: 0.34, h: 0.38 }, { f: "n", u: 0.95, y: 0.75, w: 0.36, h: 0.38 }],
    attic: { f: "e", u: 0.7, y: 1.55, w: 0.2, h: 0.22 }, chim: { s: 1, u: 0.28 },
    garland: (g) => [[[g.x0 - g.og + 0.05, g.ye - 0.035, g.z1 + g.ov + 0.04], [g.x1 + g.og - 0.05, g.ye - 0.035, g.z1 + g.ov + 0.04]]] }));
  part("house", (g) => buildHouse(k, g, { ...HB, seed: 3200, style: "falu", doorCol: [46, 62, 84], curtain: [214, 200, 170], frame: [236, 232, 222], trim: [236, 232, 222],
    door: { f: "e", u: 0.85 }, wins: [{ f: "e", u: 0.3, y: 0.68, w: 0.3, h: 0.38, light: true }, { f: "e", u: 1.4, y: 0.68, w: 0.3, h: 0.38 }, { f: "s", u: 0.75, y: 0.7, w: 0.4, h: 0.4 }, { f: "n", u: 0.75, y: 0.7, w: 0.4, h: 0.4 }],
    attic: { f: "e", u: 0.85, y: 1.5, w: 0.24, h: 0.26 }, chim: { s: -1, u: 0.3 },
    garland: (g) => { const xe = g.x1 + g.og + 0.03, yt = g.yr + g.TT - 0.04; return [[[xe, g.ye + g.TT - 0.04, g.z1 + g.ov], [xe, yt, g.cz], [xe, g.ye + g.TT - 0.04, g.z0 - g.ov]]]; } }));
  yield;
  // ---- 配角：路灯、雪人、长椅、雪橇、栅栏、柴堆、岛边的小松树（前面不放高的，免得挡树；第三盏路灯例外：给两个人的脸打光，见 LAMPS）----
  for (const [x, z] of LAMPS) part("lamp", () => k.lamp(x, z));
  part("prop", () => k.snowman(SNOWMAN[0], SNOWMAN[1], 0.5));
  part("prop", () => k.bench(-5.45, 0.4, Math.PI / 2));
  part("prop", () => k.sled(1.25, 4.4, -0.35));
  part("prop", () => k.fence([[-1.9, -6.15], [-1.0, -6.45], [0, -6.55], [1.0, -6.45], [1.9, -6.15]]));
  part("prop", () => k.woodpile(5.55, -1.75));
  [[-6.0, -1.3, 1.2], [6.1, 0.9, 1.25], [-0.6, -5.6, 1.05], [5.3, 3.9, 0.95], [-5.6, 2.4, 1.1], [-2.5, -5.9, 0.9], [2.4, -5.9, 0.95], [-4.8, 4.6, 0.8], [6.2, -2.9, 0.9], [-6.2, -3.0, 0.95]]
    .forEach(([x, z, s], i) => part("pine", () => k.pine(x, z, s, 4100 + i * 5)));
  yield;

  // ---- 树上的真灯：灯珠两百多颗占不了灯槽，在树的四周挂四盏（亮度跟着附近灯珠的平均走），照亮针叶、礼物和树下的雪 ----
  const bulbs = tr.bulbs.sort((a, b) => a.p[1] - b.p[1]), treeL = [];
  // 四盏差不多匀着绕一圈（转到背面也有）；最后一盏（左前方高处，挨着霓虹灯牌）灯牌要借去用，留在最后
  [[0.4, 1.0], [2.1, 1.9], [3.7, 1.5], [5.3, 3.7]].forEach(([a, y]) => {
    const r = envR(TREE.tiers, y) + 0.5, p = [TREE.x + Math.sin(a) * r, y, TREE.z + Math.cos(a) * r];
    const near = bulbs.map((b, j) => [Math.hypot(b.p[0] - p[0], b.p[1] - p[1], b.p[2] - p[2]), j]).sort((a2, b2) => a2[0] - b2[0]).slice(0, 18).map((q) => q[1]);
    const c = [0, 0, 0]; for (const j of near) for (let q = 0; q < 3; q++) c[q] += bulbs[j].c[q] / near.length;
    treeL.push({ p, r: 4.6, c: c.map((v, q) => v * 0.7 + [1, 0.66, 0.36][q] * 0.3), i: 2.9, mode: 0, near }); });      // 照到 4.6 格外：树前站着的两个人、树下的礼物都吃得到树的暖光（用户嫌离灯远的地方黑）
  // 树下一圈彩色的光（夜里的动态灯槽，不带阴影）：每一盏取离它最近的那颗灯珠的颜色和亮法，把树下的雪、礼物染成彩色
  const spots = [];
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + 0.2, p = [TREE.x + Math.sin(a) * 2.3, 0.55, TREE.z + Math.cos(a) * 2.3];
    const b = bulbs.filter((q) => q.p[1] < 1.4).sort((q1, q2) => Math.hypot(q1.p[0] - p[0], q1.p[2] - p[2]) - Math.hypot(q2.p[0] - p[0], q2.p[2] - p[2]))[0] || bulbs[0];
    spots.push({ p, r: 2.0, c: b.c, k: 1.1, seed: b.seed, ph: b.ph }); }
  for (const s of out.spots) spots.push({ ...s, seed: 0.25, ph: s.ph, house: true });
  // 树周围一圈柔柔的光晕（空气里的一点雾被树照亮）
  const glows = out.glows.concat([[TREE.x, 1.4, TREE.z, 7.5, 4.2, [1, 0.6, 0.3], 0.05], [TREE.x, 3.2, TREE.z, 5.4, 5.2, [1, 0.62, 0.34], 0.045], [TREE.x, TREE.star, TREE.z, 2.2, 2.2, [1, 0.82, 0.5], 0.05]]);
  return { lights: [...out.lights, ...treeL], treeL, spots: spots.slice(0, NSP), bulbs, fairy: tr.fairy, wire: tr.wire, eaveBulbs: out.eaveBulbs, glows, nglows: out.nglows, solids: out.solids, smoke: out.smoke, hm: out.hm, envR: k.envR, nOrn: tr.nOrn, parts, gifts, kit: k };
}

// 飘雪的高度图：每 1/8 格一个值 = 这一点雪落到多高就算落地了（地面、屋顶、树冠、雪人）；岛外 = 很低（落进虚空）
function heightMap(lv) {
  const N = 128, x0 = -8, z0 = -8, S = 16, d = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = x0 + (i + 0.5) * S / N, z = z0 + (j + 0.5) * S / N; let y = Math.hypot(x, z) < ISL.r ? 0 : -30;
    for (const h of lv.hm) {
      if (h[0] === "disc") { if (Math.hypot(x - h[1], z - h[2]) < h[3]) y = Math.max(y, h[4]); }
      else if (h[0] === "tree") { const r = Math.hypot(x - h[1], z - h[2]); if (r < 2.4) for (let yy = 6.4; yy > 0; yy -= 0.04) if ((h[4] || lv.envR)(h[3], yy) >= r) { y = Math.max(y, yy); break; } }
      else if (h[0] === "roof") { const o = h[1], c = Math.cos(o.rot), s = Math.sin(o.rot), dx = (x - o.cx) * c - (z - o.cz) * s, dz = (x - o.cx) * s + (z - o.cz) * c, lx = o.cx + dx, lz = o.cz + dz;
        if (lx > o.xa && lx < o.xb && lz > o.za && lz < o.zb) y = Math.max(y, o.yr - Math.abs(lz - o.cz) * o.kS); }
    }
    d[j * N + i] = y;
  }
  const tex = new THREE.DataTexture(d, N, N, THREE.RedFormat, THREE.FloatType); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.needsUpdate = true;
  return { tex, x0, z0, w: S, h: S, data: d, N };
}

// ================= 世界：图集 → 材质 → 网格 → 灯 → 环境光图 → 月光阴影 → 特效 → 这一层 =================
export function* buildXmasWorldGen(o = {}) {
  const scene = new THREE.Scene(), U = makeUniforms(); U.uNoise.value = makeNoiseTexture();
  const atlas = new Atlas(2048, 2048), G = new Geo(atlas), TG = new Geo(atlas), GG = new Geo(atlas);
  yield;
  const lv = yield* buildLevel(G, TG, GG, atlas);
  const heroGeo = o.heroParts ? o.heroParts(atlas) : null;      // 小人的材质也要在图集定稿前画进去
  const tex = atlas.textures(o), matWorld = worldMaterial(U, tex, false);
  const mk = (geo) => { const m = new THREE.Mesh(geo.build(), matWorld); m.geometry.userData.segs = geo.segs || null; m.castShadow = true; m.frustumCulled = false; scene.add(m); return m; };      // segs：入场动画的分段（props.js k.seg）
  const treeMesh = mk(TG), groundMesh = mk(GG);
  // 每件东西一个网格。几何一直是世界坐标（灯的阴影图按几何本身拍，不看网格的变换）：入场动画按段改顶点（intro.js），播完原样拷回去；矩阵一直是单位矩阵
  if (G.idx.length) lv.parts.push({ kind: "prop", g: G });
  const parts = lv.parts.map((p) => { const m = mk(p.g); m.matrixAutoUpdate = false; const P = p.g.p; let x0 = 1e9, x1 = -1e9, y0 = 1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]); }
    const a = [(x0 + x1) / 2, Math.max(0, y0), (z0 + z1) / 2]; return { kind: p.kind, mesh: m, anchor: a, dist: Math.hypot(a[0] - TREE.x, a[2] - TREE.z) }; });
  const glowM = makeGlowMesh(U, lv.glows, false), nglowM = makeGlowMesh(U, lv.nglows, true); scene.add(glowM, nglowM);
  yield;

  // ---- 夜：时间更替表里最黑的那一档 + 月光（从镜头左后方、偏西来：默认机位里月亮在画面左上）----
  const N0 = KEYS[0], look = { grade: N0.grade.slice(), expo: N0.expo };
  const env = { vol: 0.0005, volIn: 0.02, volH: 7, expo: o.expo || 1.5, grade: [1, 1, 1, 1] };
  const E = 0.88 * env.expo * look.expo, toHDR = makeToHDR(E, look.grade.slice(0, 3));
  scene.background = new THREE.Color(); { const b = toHDR(0x0b1230); scene.background.setRGB(b.x, b.y, b.z); }
  // 两个时段（面板「场景 → 时间」；用户：全黑的夜里，没开灯的时候、离灯远的地方——两个人、礼物——都黑漆漆的，加一个傍晚）：
  //   夜晚 = 最黑那一档 + 月光（暗部比原来提亮一点）；傍晚 = 太阳刚落：低低的暖光从镜头左后方（西南偏西）斜着照过来，天光是夜里的两倍多，雪反上来的光偏暖，灯照样开着
  const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), K1 = KEYS[2], K2 = KEYS[3], DK = 0.45;      // 傍晚：仰角 -1° 和 4° 两档之间
  const TIMES = {
    night: { az: o.moonAz || 205, el: o.moonEl || 34, sun: MOON.col.map((c) => c * (o.moon || 1.0)), skyCol: N0.skyCol.map((c) => c * 1.45), gnd: [0.095, 0.11, 0.155], skyAmb: N0.skyAmb.map((c) => c * 1.45),
      sky0: N0.sky0, sky1: N0.sky1, sky2: [MOON.col[0] * 2, MOON.col[1] * 2, MOON.col[2] * 2, 0.5], fx: N0.fx, grade: N0.grade, expo: N0.expo, lamp: 1, top: 0x070b1e, mid: 0x101a3a, hor: 0x243460, bg: 0x0b1230, star: 1, moon: 1 },
    dusk: { az: 196, el: 12, sun: lerp3(K1.sun, K2.sun, DK).map((c) => c * 0.8), skyCol: lerp3(K1.skyCol, K2.skyCol, DK), gnd: [0.2, 0.16, 0.15], skyAmb: lerp3(K1.skyAmb, K2.skyAmb, DK).map((c) => c * 1.05),
      sky0: lerp3(K1.sky0, K2.sky0, DK), sky1: lerp3(K1.sky1, K2.sky1, DK), sky2: [1.6, 0.7, 0.3, 1.0], fx: 2.3, grade: [1.03, 0.99, 0.96, 1.01], expo: 1.04, lamp: 0.9, top: 0x1a2350, mid: 0x5a4a7c, hor: 0xe0906a, bg: 0x1a2350, star: 0.3, moon: 0 },
  };
  let sunRef = null, skyRef = null, applyBg = () => {};
  const tm = { time: "night", lampK: 1 };
  function setTime(mode) {
    const T = TIMES[mode] || TIMES.night; tm.time = TIMES[mode] ? mode : "night";
    setSunDir(T.az, T.el); U.uSunDir.value.copy(SUN);
    U.uSunCol.value.setRGB(...T.sun); U.uSkyCol.value.setRGB(...T.skyCol); U.uGndCol.value.setRGB(...T.gnd);      // 地上是雪：从下往上反的光比平时亮
    U.uSkyAmb.value.setRGB(...T.skyAmb); U.uSky0.value.setRGB(...T.sky0); U.uSky1.value.setRGB(...T.sky1); U.uSky2.value.set(...T.sky2); U.uFx.value.w = T.fx; U.uFx.value.x = 0;
    const lmK = T.skyAmb.map((c, i) => c / [0.29, 0.39, 0.6][i]); U.uLmD.value.set(lmK[0] - 1, lmK[1] - 1, lmK[2] - 1);
    look.grade = T.grade.slice(); look.expo = T.expo; tm.lampK = T.lamp;
    if (sunRef) { const ctr = new THREE.Vector3(0, 2, -0.4); sunRef.target.position.copy(ctr); sunRef.position.copy(ctr).addScaledVector(SUN, 40); }
    if (skyRef) { skyRef.uni.uTop.value.copy(toHDR(T.top)); skyRef.uni.uMid.value.copy(toHDR(T.mid)); skyRef.uni.uHor.value.copy(toHDR(T.hor)); applyBg(); }
  }
  setTime(o.time || "night");
  U.uEmis.value = 4; U.uLampK.value = 1;
  U.uHdQ.value.set(8, 12, 3);      // 阴影采样档位（同 office：抖动以后看不出差别，省显卡）

  // ---- 环境光图：全露天，房子、树、雪人脚下的地按占地压暗一点 ----
  const REGL = { x0: -10, z0: -10, w: 20, h: 20 };
  const solidAt = (x, z) => { let v = 0; for (const s of lv.solids) if (x >= s[0] && x < s[1] && z >= s[2] && z < s[3]) v = Math.max(v, s[4]); return v; };
  const lm = yield* bakeLM(solidAt, [], { reg: REGL, maskAt: () => false, insideAt: () => false, isWall: () => false, openings: [], mask: [], inside: [] });

  // ---- 月光的阴影 ----
  const sun = new THREE.DirectionalLight(0xffffff, 1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const SH = 9.6, NEAR = 1, FAR = 80, TAN = 0.058;
  Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: NEAR, far: FAR }); sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun, sun.target); sunRef = sun;
  U.uShadowM.value = sun.shadow.matrix;
  U.uShadowP.value.set(1 / 2048, (FAR - NEAR) * TAN / (2 * SH), 0.006 / (FAR - NEAR), 0.002);
  U.uShadowQ.value.set(4.5 * TAN / (2 * SH), 2.2 / 2048, 4.5 * TAN / (2 * SH), 0.35);
  { const ctr = new THREE.Vector3(0, 2, -0.4); sun.target.position.copy(ctr); sun.position.copy(ctr).addScaledVector(SUN, 40); }
  yield;

  // ---- 特效：天、雪、灯珠（树上的 + 屋檐的）、灯珠照树的那一层、星、烟 ----
  const hm = heightMap(lv);
  const sky = buildSky(toHDR); skyRef = sky; const snow = buildSnow(U, toHDR, hm, { n: o.flakes || 2600, col: 0x8a97b8 });
  const bulbs = buildBulbs(U, lv.bulbs), eave = buildBulbs(U, lv.eaveBulbs, { uni: bulbs.uni }), fairy = buildBulbs(U, lv.fairy, { uni: bulbs.uni });
  // 大彩灯之间的电线（深绿，不发光）
  const wire = (() => { const P = new Float32Array(lv.wire.length * 3); lv.wire.forEach((p, i) => P.set(p, i * 3)); const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(P, 3)); const c = toHDR(0x1c3424);
    const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: new THREE.Color(c.x, c.y, c.z) })); m.frustumCulled = false; return m; })();
  const treeGlow = new THREE.Mesh(treeMesh.geometry, bulbGlowMaterial(tex, lv.bulbs, bulbs.uni, [TREE.x, TREE.z])); treeGlow.frustumCulled = false; treeGlow.renderOrder = 2; treeGlow.castShadow = false;
  const giftGlow = new THREE.Object3D();      // 原来整块礼物的“灯珠照亮”那层；礼物改成一个个网格以后各自带一层（gifts.js），这里留个空的给入场动画
  treeGlow.material.uniforms.uFill.value.set(1.0, 0.72, 0.4).multiplyScalar(o.fill ?? 0.065);      // 树里面透出来的一点暖光（用户嫌针叶黑绿、不透亮）；这一层最后还乘 uGain，0.1 以上整棵树就糊成一片亮绿
  const star = buildStar(U, toHDR, [TREE.x, TREE.star, TREE.z], { size: 1.4, body: 0.34, px: 19 }), smoke = buildSmoke(toHDR, lv.smoke);
  scene.add(sky.mesh, snow.mesh, bulbs.mesh, eave.mesh, fairy.mesh, wire, treeGlow, star.mesh, smoke.mesh);
  yield;

  // ---- 这一层（scene.js 的 level 结构，Post / bakePointShadows 认它）----
  const STAR_L = { p: [TREE.x, TREE.star, TREE.z], r: 8, c: [1, 0.78, 0.42], i: 2.6, mode: 0, shadow: true };
  const lights = [STAR_L, ...lv.lights].slice(0, NPL);
  const level = { id: "xmas", ox: 0, oz: 0, fy: 0, split: -1000, lights, lm, openings: [], only: [], reg: [REGL.x0, REGL.z0, REGL.w, REGL.h], casters: () => [...parts.map((p) => p.mesh.geometry), treeMesh.geometry, groundMesh.geometry], env,
    solids: lv.solids, noRefl: [groundMesh, sky.mesh, snow.mesh, smoke.mesh, nglowM] };
  const setLevel = (L) => {
    U.uReg.value.set(...L.reg); U.uLM.value = U.uLMg.value = L.lm; U.uLvl.value.set(L.split, 1000, 0, 0); setOpenings(U, L.openings);
    for (let i = 0; i < NPL; i++) { const l = L.lights[i]; if (!l) { U.uPLp.value[i].set(0, 0, 0, 0); U.uPLc.value[i].set(0, 0, 0, 0); U.uPLsh.value[i] = 0; continue; }
      U.uPLp.value[i].set(l.p[0], l.p[1], l.p[2], l.r); U.uPLc.value[i].set(l.c[0] * l.i, l.c[1] * l.i, l.c[2] * l.i, l.mode === undefined ? 1 : l.mode); U.uPLsh.value[i] = L.pls ? L.pls.sh[i] : 0; }
    if (L.pls) U.uPLS.value = L.pls.rt.texture;
  };

  // ---- 彩灯的花样：常亮 → 追光 → 闪烁 → 交替 → 常亮 + 追光，每 12 秒换一种，1.5 秒交叉淡过去；G 键开关 ----
  const PATS = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1], [0.45, 0.55, 0, 0]];
  // lightK = 配角的灯（窗、门灯、路灯、屋檐灯串）亮几成；rise = 树上的灯亮到多高（从下往上一层层亮）；starK = 树顶的星亮几成。平时都是全亮，入场动画（intro.js）改它们
  const st = { pat: 0, patT: 0, on: 1, want: 1, auto: true, last: 0, snow: 1, lightK: 1, rise: 99, starK: 1 };
  const pat = bulbs.uni.uPat.value, SPp = U.uSPp.value, SPd = U.uSPd.value, SPc = U.uSPc.value;
  const lampBoost = 1.3;      // 配角的灯（路灯、门灯、窗）：比树暗
  const update = (t) => {
    const dt = Math.min(0.1, Math.max(0, t - st.last)); st.last = t;
    U.uTime.value = t; smoke.uni.uTime.value = t; snow.uni.uSnowT.value = t;
    if (st.auto) { st.patT += dt; if (st.patT > 12) { st.patT = 0; st.pat = (st.pat + 1) % PATS.length; } }
    const P = PATS[st.pat], f = Math.min(1, dt * 1.2);
    pat.set(pat.x + (P[0] - pat.x) * f, pat.y + (P[1] - pat.y) * f, pat.z + (P[2] - pat.z) * f, pat.w + (P[3] - pat.w) * f);
    st.on += clamp(st.want - st.on, -dt * 1.5, dt * 1.5); bulbs.uni.uOn.value = st.on;
    if (!st.snowHold) snow.uni.uAmt.value += (st.snow - snow.uni.uAmt.value) * Math.min(1, dt * 0.8);      // 入场动画里由它自己管
    // 真灯
    lights.forEach((l, i) => {
      let kk = l.i * (l.flicker ? l.flicker(t) : 1) * lampBoost * st.lightK * tm.lampK;
      if (l.near) { let a = 0; for (const j of l.near) a += bulbK(lv.bulbs[j].seed, lv.bulbs[j].ph, t, pat, st.on) * riseK(lv.bulbs[j].p[1], lv.bulbs[j].seed, t, st.rise); kk = l.i * a / l.near.length; }
      if (l === STAR_L) kk = l.i * (0.92 + 0.08 * Math.sin(t * 1.7)) * lampBoost * st.starK;
      U.uPLp.value[i].set(l.p[0], l.p[1], l.p[2], l.r); U.uPLc.value[i].set(l.c[0] * kk, l.c[1] * kk, l.c[2] * kk, 0);
    });
    star.uni.uK.value = (0.92 + 0.08 * Math.sin(t * 1.7)) * (st.starFlash || 1); bulbs.uni.uRise.value = st.rise;
    U.uEmis.value = 4 * st.lightK * tm.lampK; U.uLampK.value = st.lightK * tm.lampK; glowM.visible = st.lightK > 0.5; eave.mesh.visible = st.lightK > 0.02;
    // 树下一圈彩光、屋檐灯串照墙
    for (let i = 0; i < NSP; i++) { const s = lv.spots[i]; if (!s) { SPp[i].set(0, 0, 0, 0); continue; }
      const kk = s.k * bulbK(s.seed, s.ph, t, pat, st.on) * (s.house ? st.lightK : riseK(s.p[1], s.seed, t, st.rise)); SPp[i].set(s.p[0], s.p[1], s.p[2], s.r); SPd[i].set(0, -1, 0, -2); SPc[i].set(s.c[0] * kk, s.c[1] * kk, s.c[2] * kk, 0); }
  };
  setLevel(level);
  const textures = [tex.A, tex.N, tex.O, tex.E, lm, U.uNoise.value, hm.tex];
  // 走路用：这一点能不能站（岛面以内、不撞房子 / 树台 / 路灯 / 雪人……）
  const blocked = (x, z, r = 0.14) => {
    if (Math.hypot(x, z) > ISL.r - 0.25) return true;
    if (Math.hypot(x - TREE.x, z - TREE.z) < BED.r1 + r) return true;
    for (const s of lv.solids) if (s[4] >= 0.3 && x > s[0] - r && x < s[1] + r && z > s[2] - r && z < s[3] + r && !(Math.abs(s[0] + s[1] - 2 * TREE.x) < 0.1 && Math.abs(s[2] + s[3] - 2 * TREE.z) < 0.1)) return true;
    return false;
  };
  const groundY = (x, z) => 0;
  const onIce = (x, z) => pondE(x, z) < 0.8;
  // 背景：0 夜空（渐变 + 星星 + 月亮）、1 全黑、2 黑底 + 星星（没有渐变和月亮）
  const BG = [{ dark: 0, star: 1, moon: 1, bg: 0x0b1230 }, { dark: 1, star: 0, moon: 0, bg: 0x000000 }, { dark: 1, star: 0.75, moon: 0, bg: 0x000000 }];
  // 背景 × 时段：“天空”那一档的颜色、星星、月亮跟着时段走（傍晚：紫蓝的天、地平线一抹橙，没有月亮，星星稀）
  applyBg = () => { const B = BG[st.bg ?? 0], T = TIMES[tm.time]; sky.uni.uDark.value = B.dark; sky.uni.uStarK.value = B.star * (B.dark ? 1 : T.star); sky.uni.uMoonK.value = B.moon * T.moon; const c = toHDR(B.dark ? B.bg : T.bg); scene.background.setRGB(c.x, c.y, c.z); };
  const setBg = (m) => { st.bg = m; applyBg(); };
  setBg(o.bg || 0); setTime(tm.time);
  const world = { scene, U, update, sun, matWorld, TREE, giftData: lv.gifts, kit: lv.kit, atlas, tex, lvl: lv, parts, giftGlow, glowM, nglowM, STAR_L, treeMesh, groundMesh, textures, level, levels: { xmas: level }, levelList: [level], setLevel, sky, snow, bulbs, eave, fairy, wire, treeGlow, star, smoke, hm, toHDR, NIGHT: look, env, st, PATS, blocked, groundY, onIce, pathD, heroGeo, setBg, BGN: BG.length, setTime, get time() { return tm.time; },
    setPointScale: (kk) => { snow.uni.uPx.value = 0.95 * kk; bulbs.uni.uPx.value = Math.max(2, 1.35 * kk); smoke.uni.uPx.value = 3.2 * kk; },
    stats: { tris: (lv.parts.reduce((n, p) => n + p.g.idx.length, 0) + TG.idx.length + GG.idx.length) / 3, parts: parts.length, atlasUsed: +(atlas.used / (atlas.w * atlas.h)).toFixed(3), lights: lights.length, bulbs: lv.bulbs.length, fairy: lv.fairy.length, ornaments: lv.nOrn, eave: lv.eaveBulbs.length, flakes: snow.n } };
  return world;
}
