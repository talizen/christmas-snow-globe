// 小人：一个裹得严严实实的小孩（原创）。和雪人、小屋同一套做法：3D 小模型（Geo 拼的几何）+ 像素材质（Surf 画进同一张图集）+ 世界材质的光照，
// 所以吃同样的环境光、月光阴影、路灯 / 门灯 / 星星 / 树下彩光，在冰面上有倒影，自己也投月光的影子。
// 造型：红毛线帽（帽身一圈白色提花、罗纹帽檐、顶上一个白绒球）、绿白条纹围巾（胸前垂一截带流苏的尾巴，走路时往后飘）、
// 芥末黄牛角扣大衣（木扣 + 扣绳、口袋盖、背后的兜帽）、红毛线手套（白绒袖口、大拇指）、深蓝裤子、毛边棕色雪地靴；
// 脸：棕色刘海、黑亮的眼睛（真的小球，会接住灯光的高光）、冻红的鼻头、红脸蛋、笑着的嘴。
// 动作：走路摆腿摆手、身子一颠一颠、往前倾一点；冰上滑的时候张开胳膊保持平衡；站着的时候呼吸、东张西望、抬头看树顶的星，嘴边哈白气；雪地上留一串脚印。
// 换装（右边面板）：帽子 4 款（毛线帽 / 圣诞帽 / 耳罩 / 不戴）、发型 4 款（短发 / 长发 / 双马尾 / 丸子头）的几何都事先建好、按样子显隐；
//   颜色（肤色、发色、帽子、围巾、大衣、手套、裤子、靴子）换了就把这个小人的那几块材质重画一遍（patch.js 只传改了的那几块）。
// 用法：建世界时先 heroParts(atlas, [样子, …])（每个小人一套材质，要在图集定稿前画进去），再 makeHero(world, { idx, x, z, look })；
//   每帧 h.step(dt, t, drive)：drive = { v: [想走的速度 x, z], face: 站着时朝哪, sync: 跟着谁的步子, pose: { k 权重, armL / armR: [前后, 左右], head: [低头, 转头, 歪头], body: [前倾, 侧歪] } }（couple.js 给）
import * as THREE from "three";
import { hash2, fbm, clamp, rng } from "./hd/lib.js";
import { Surf, sub, pick } from "./hd/tex.js";
import { Geo } from "./hd/scene.js";
import { fabric } from "./hd/kit.js";
import { PT_VS, PT_FS } from "./hd/pt.js";

const TH = 64;      // 小人身上每格 64 个贴图像素（场景是 32：东西小，细节要多一倍才画得下）
// 正在画的那个小人的颜色（画材质前 useLook 填好；材质函数画的时候才读，所以重画时换个样子再调一遍同一个函数就行）
const COL = { skin: [246, 202, 174], hair: [108, 64, 34], hat: [204, 40, 50], wool: [242, 236, 224], scarf: [40, 134, 90], coat: [220, 160, 50], wood: [206, 166, 112], rope: [74, 46, 28], pants: [50, 58, 92], boot: [122, 74, 42], sole: [52, 40, 34], fur: [240, 234, 222], mitt: [200, 38, 46], stripe: [242, 236, 224], band: [242, 236, 224], nose: [240, 156, 146], tie: [200, 40, 50] };
const HAIR = [[84, 48, 24], [108, 64, 32], [134, 84, 44], [160, 106, 58], [184, 130, 76]];
const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const lum = (c) => c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15;
export function useLook(L) {
  COL.skin = L.skin; COL.hair = L.hairCol; COL.hat = L.hatCol; COL.scarf = L.scarf; COL.coat = L.coat; COL.mitt = L.mitt; COL.pants = L.pants; COL.boot = L.boot;
  COL.stripe = lum(L.scarf) > 190 ? [196, 44, 52] : COL.wool; COL.band = lum(L.hatCol) > 190 ? [196, 44, 52] : COL.wool;      // 白围巾 / 白帽子：条纹、提花换成红的
  COL.nose = [Math.min(255, L.skin[0] * 0.98 + 6), L.skin[1] * 0.74, L.skin[2] * 0.8]; COL.tie = lum(L.hatCol) > 150 && L.hatCol[0] > L.hatCol[2] ? [60, 100, 180] : [200, 40, 50];
  [0.78, 1, 1.24, 1.48, 1.7].forEach((k, i) => { HAIR[i] = L.hairCol.map((v) => Math.min(255, v * k + (k > 1 ? 6 * (k - 1) : 0))); });      // 头发五档：比基色暗一点 → 亮一截（光泽）
}

// ---- 车削体：轮廓 prof = [[半径, 高], …]（从上往下）绕竖轴转一圈。正面（+z）在贴图横向的正中间；sx / sz 把截面压成椭圆，cx / cz 挪开中心 ----
function lathe(g, prof, seg, R, o = {}) {
  const sx = o.sx || 1, sz = o.sz || 1, cx = o.cx || 0, cz = o.cz || 0, n = prof.length, L = [0];
  for (let k = 1; k < n; k++) L.push(L[k - 1] + Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]));
  const tot = L[n - 1] || 1, sn = [];
  for (let k = 0; k < n - 1; k++) { const tr = prof[k + 1][0] - prof[k][0], ty = prof[k + 1][1] - prof[k][1], l = Math.hypot(tr, ty) || 1; sn.push([-ty / l, tr / l]); }
  const pn = prof.map((_, k) => { const a = sn[Math.max(0, k - 1)], b = sn[Math.min(n - 2, k)], r = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(r, y) || 1; return [r / l, y / l]; });
  const ang = (i) => Math.PI + i / seg * Math.PI * 2;
  // o.sq：截面不是正圆而是“方一点的圆”（超椭圆 |x|^p + |z|^p = 1，p = o.sq）：正面、两侧平一些，四个斜角鼓一点
  const sq = o.sq || 2, m = (a) => sq === 2 ? 1 : Math.pow(Math.pow(Math.abs(Math.sin(a)), sq) + Math.pow(Math.abs(Math.cos(a)), sq), -1 / sq);
  const P = (k, i) => { const a = ang(i), mm = m(a); return [cx + Math.sin(a) * mm * prof[k][0] * sx, prof[k][1], cz + Math.cos(a) * mm * prof[k][0] * sz]; };
  const N = (k, i) => { const a = ang(i), mm = m(a), u = Math.sin(a) * mm, w = Math.cos(a) * mm;
    let gx = Math.sign(u) * Math.pow(Math.abs(u), sq - 1) / sx, gz = Math.sign(w) * Math.pow(Math.abs(w), sq - 1) / sz; const gl = Math.hypot(gx, gz) || 1; gx /= gl; gz /= gl;
    const v = [gx * pn[k][0], pn[k][1], gz * pn[k][0]], l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  for (let k = 0; k < n - 1; k++) for (let i = 0; i < seg; i++)
    g.quad(P(k, i), P(k, i + 1), P(k + 1, i + 1), P(k + 1, i), sub(R, R.w * i / seg, R.h * L[k] / tot, R.w / seg, R.h * (L[k + 1] - L[k]) / tot), { n: [N(k, i), N(k, i + 1), N(k + 1, i + 1), N(k + 1, i)] });
}
const sph = (cy, r, n = 8, ky = 1, f0 = 0, f1 = Math.PI) => { const P = []; for (let k = 0; k <= n; k++) { const f = f0 + (f1 - f0) * k / n; P.push([Math.max(0, r * Math.sin(f)), cy + r * Math.cos(f) * ky]); } return P; };
const plen = (P) => { let l = 0; for (let k = 1; k < P.length; k++) l += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]); return l; };
const texW = (P, s = 1) => Math.max(4, Math.round(2 * Math.PI * Math.max(...P.map((p) => p[0])) * s * TH));
const texH = (P) => Math.max(2, Math.round(plen(P) * TH));

// ---- 材质 ----
// 毛线：一列列 V 形针脚（两像素一列，左右明暗交错、列中间鼓起来）；band = [起行, 止行]：一圈白底红花的提花（小菱形 + 点）
function knit(w, h, col, seed, o = {}) {
  const S = new Surf(w, h, col, 0.95);
  const MOT = ["......", "...x..", "..x.x.", "..x.x.", "...x..", "......"];
  S.each(0, 0, w, h, (x, y, i) => {
    const g = hash2(x, y, seed), cx = x & 1, k = (cx ? (y & 1 ? 1.07 : 0.9) : (y & 1 ? 0.9 : 1.07)) * (0.95 + g * 0.1);
    let c = col;
    if (o.band && y >= o.band[0] && y < o.band[1]) { const yy = y - o.band[0], bh = o.band[1] - o.band[0], m = MOT[Math.min(5, Math.round(yy * 5 / Math.max(1, bh - 1)))][x % 6];
      c = yy === 0 || yy === bh - 1 ? col : m === "x" ? col : (x % 6 === 0 && (yy === 2 || yy === 3)) ? (o.dot || col) : (o.bandCol || COL.band); }
    if (o.stripe && (o.stripe.v ? x : y) % o.stripe.per < o.stripe.w) c = o.stripe.col;
    S.c.set(mulc(c, k), i * 3); S.hh[i] = cx ? 0.3 : 0.9;
  });
  if (o.rib) S.each(0, 0, w, h, (x, y, i) => { const r = x % 2 === 0; S.c.set(mulc([S.c[i * 3], S.c[i * 3 + 1], S.c[i * 3 + 2]], r ? 1.08 : 0.8), i * 3); S.hh[i] = r ? 1.2 : -0.4; });
  return S;
}
// 绒毛（帽顶的绒球、袖口、靴口）：一簇簇凸起，暗部偏冷
function fluff(w, h, col, seed) {
  const S = new Surf(w, h, col, 0.98);
  S.each(0, 0, w, h, (x, y, i) => { const g = hash2(x, y, seed), n = fbm(x / 2.2, y / 2.2, 2, seed + 1), k = 0.8 + n * 0.32 + (g - 0.5) * 0.1; S.c.set([col[0] * k, col[1] * k, col[2] * Math.min(1.06, k + 0.04)], i * 3); S.hh[i] = n * 2.4 + g * 0.4; });
  return S;
}
// 头：棕色头发（一缕缕的明暗 + 光泽）包住后脑和两侧；正面一张脸（刘海的锯齿下沿、刘海下的一道影子、红脸蛋、笑着的嘴）
function headTex(W, H, P) {
  const S = new Surf(W, H, COL.skin, 0.62), fx = W / 2;
  // 贴图的行 → 轮廓上的纬度（头不是正圆，按轮廓的弧长换算），下面五官的位置都按纬度给
  const L = [0]; for (let k = 1; k < P.length; k++) L.push(L[k - 1] + Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]));
  const latOf = (v) => { const sArc = v / H * L[L.length - 1]; let k = 0; while (k < L.length - 2 && L[k + 1] < sArc) k++; return 180 * (k + (sArc - L[k]) / (L[k + 1] - L[k] || 1)) / (P.length - 1); };
  const rowOf = (f) => { for (let y = 0; y < H; y++) if (latOf(y + 0.5) >= f) return y; return H - 1; };
  const fringe = (x) => 84 + (hash2(x >> 1, 3, 77) * 5) + ((x & 1) ? 1.5 : 0);
  S.each(0, 0, W, H, (x, y, i) => {
    const du = (x + 0.5 - fx) / W * 360, f = latOf(y + 0.5), g = hash2(x, y, 71);
    const face = Math.abs(du) < 60 - Math.max(0, f - 150) * 0.8 && f > fringe(x), skin = face || f > 128;
    if (skin) { const k = 0.97 + g * 0.05; S.c.set(mulc(COL.skin, k), i * 3); S.ro[i] = 0.6; S.hh[i] = 0; return; }
    const strand = hash2(x >> 1, 9, 73), sh = fbm(x / 3, f / 14, 2, 75);
    S.c.set(pick(HAIR, 1.4 + (strand - 0.5) * 1.6 + (sh - 0.5) * 1.2 + (g - 0.5) * 0.4 + (Math.abs(f - 100) < 4 ? 0.9 : 0)), i * 3); S.ro[i] = 0.5; S.hh[i] = 0.8 + strand;
  });
  // 刘海下沿一道影子
  for (let x = 0; x < W; x++) { const du = (x + 0.5 - fx) / W * 360; if (Math.abs(du) >= 60) continue; const y = rowOf(fringe(x)); if (y < H) S.px(x, y, null, { k: 0.86 }); }
  // 脸蛋、嘴（贴图横向正中 = 正前方）
  const vf = (f) => rowOf(f) + 0.5;
  for (const s of [-1, 1]) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = ((x + 0.5 - (fx + s * 6.2)) / 2.1) ** 2 + ((y + 0.5 - vf(108)) / 1.2) ** 2; if (d < 1) S.px(x, y, [236, 128, 126], { a: 0.5 * (1 - d * 0.6) }); }
  const my = rowOf(119);
  for (const [x, y, c] of [[fx - 1, my, [160, 62, 70]], [fx, my, [160, 62, 70]], [fx - 2, my - 1, [178, 88, 90]], [fx + 1, my - 1, [178, 88, 90]]]) S.px(x, y, c, { h: -0.6 });      // 一道往上弯的笑
  return S;
}
// 大衣：粗呢（织纹 + 一点褶）、门襟、两个口袋盖、下摆一道明线
function coatTex(W, H) {
  const S = fabric(W, H, COL.coat, 401, { weave: 0.05, fold: 0.5, fx: 3, fy: 9 }), m = W / 2;
  for (let y = 4; y < H - 1; y++) { S.px(m, y, mulc(COL.coat, 0.6), { h: -1 }); S.px(m + 1, y, mulc(COL.coat, 1.1), { h: 0.6 }); }
  for (const s of [-1, 1]) { const cx = Math.round(m + s * 9), py = Math.round(H * 0.68); for (let x = cx - 3; x <= cx + 3; x++) { S.px(x, py - 1, mulc(COL.coat, 1.12), { h: 0.8 }); S.px(x, py, mulc(COL.coat, 0.62), { h: -0.8 }); } }
  for (let x = 0; x < W; x++) { S.px(x, H - 2, null, { k: 0.82 }); S.px(x, H - 1, null, { k: 0.7 }); if (x % 2) S.px(x, H - 4, mulc(COL.coat, 1.18)); }
  return S.cavity(0.1);
}
function leather(w, h, col, seed) {
  const S = new Surf(w, h, col, 0.5);
  S.each(0, 0, w, h, (x, y, i) => { const g = hash2(x, y, seed), n = fbm(x / 3, y / 3, 2, seed + 1), k = 0.88 + n * 0.22 + (g - 0.5) * 0.06; S.c.set(mulc(col, k), i * 3); S.hh[i] = n; S.ro[i] = 0.45 + n * 0.2; });
  for (let x = 0; x < w; x += 2) S.px(x, 2, mulc(col, 1.25), { h: 0.6 });      // 一圈明线
  return S;
}

// ---- 拼模型（全在角色自己的坐标里：脚底 y = 0，脸朝 +z；每个会动的部件单独一份几何，最后平移到它的转轴上）----
const HC = [0, 0.69, 0.004], HR = 0.152;      // 头的中心、半径
// 头的形状：不是正圆球（用户嫌脸太圆）——上面的脑壳圆、宽一点，往下两腮收、下巴收窄往下伸一点（瓜子脸的小孩），截面是方一点的圆（正脸平一些）
const HSX = 1.03, HSZ = 0.9, HSQ = 2.45;
const headProf = () => { const P = []; for (let k = 0; k <= 14; k++) { const f = Math.PI * k / 14, tap = 1 - 0.3 * Math.pow(Math.max(0, (f - 1.55) / (Math.PI - 1.55)), 1.3);
  P.push([Math.max(0, HR * Math.sin(f) * tap), HC[1] + HR * Math.cos(f) * (f < Math.PI / 2 ? 0.96 : 1.1)]); } return P; };
// 头表面在 (x, y) 处的 z（正面那一侧）：贴眼睛、鼻子用
const headZ = (x, y) => { const P = headProf(); let r = 0; for (let k = 0; k < P.length - 1; k++) { const [ra, ya] = P[k], [rb, yb] = P[k + 1]; if (y <= ya && y >= yb) { r = ra + (rb - ra) * (y - ya) / (yb - ya); break; } }
  const q = Math.min(1, Math.abs(x) / (r * HSX || 1)); return HC[2] + r * HSZ * Math.pow(1 - Math.pow(q, HSQ), 1 / HSQ); };
const PIV = { body: [0, 0.2, 0], head: [0, 0.55, 0], armL: [-0.118, 0.49, 0], armR: [0.118, 0.49, 0], legL: [-0.055, 0.2, 0], legR: [0.055, 0.2, 0], tail: [-0.036, 0.535, 0.128] };
// 头发（长发、马尾、发髻）：一缕缕竖着的发丝，明暗按 HAIR 五档
function hairTex(w, h, seed) {
  const S = new Surf(w, h, COL.hair, 0.5);
  S.each(0, 0, w, h, (x, y, i) => { const strand = hash2(x >> 1, 9, seed), sh = fbm(x / 3, y / 10, 2, seed + 2), g = hash2(x, y, seed + 4);
    S.c.set(pick(HAIR, 1.5 + (strand - 0.5) * 1.0 + (sh - 0.5) * 1.0 + (g - 0.5) * 0.3 + (Math.abs(y - h * 0.18) < 1.5 ? 0.8 : 0) - (y > h * 0.85 ? 0.5 : 0)), i * 3); S.hh[i] = 0.8 + strand; });
  return S;
}
// 扫掠管：沿中线 path（[x, y, z] 一串）、每处半径 rad，截面圆（scl(k) = [x 方向, z 方向] 的压扁），贴图横向绕一圈、纵向沿中线
function sweep(g, path, rad, seg, R, scl = () => [1, 1]) {
  const n = path.length, ring = [];
  for (let k = 0; k < n; k++) {
    const a = path[Math.max(0, k - 1)], b = path[Math.min(n - 1, k + 1)]; let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const tl = Math.hypot(...t) || 1; t = t.map((v) => v / tl);
    let bn = [0, 0, 1]; const d = bn[0] * t[0] + bn[1] * t[1] + bn[2] * t[2]; bn = bn.map((v, i) => v - d * t[i]); const bl = Math.hypot(...bn) || 1; bn = bn.map((v) => v / bl);
    const nn = [t[1] * bn[2] - t[2] * bn[1], t[2] * bn[0] - t[0] * bn[2], t[0] * bn[1] - t[1] * bn[0]], [sx, sz] = scl(k), P = [], N = [];
    for (let i = 0; i <= seg; i++) { const f = Math.PI + i / seg * Math.PI * 2, cx = Math.sin(f), cz = Math.cos(f), o = nn.map((v, q) => (v * cx * sx + bn[q] * cz * sz) * rad[k]);
      P.push([path[k][0] + o[0], path[k][1] + o[1], path[k][2] + o[2]]); const ol = Math.hypot(...o) || 1; N.push(o.map((v) => v / ol)); }
    ring.push({ P, N });
  }
  for (let k = 0; k < n - 1; k++) for (let i = 0; i < seg; i++) { const A = ring[k + 1], B = ring[k];
    g.quad(A.P[i], A.P[i + 1], B.P[i + 1], B.P[i], sub(R, R.w * i / seg, R.h * k / (n - 1), R.w / seg, Math.max(1, R.h / (n - 1))), { n: [A.N[i], A.N[i + 1], B.N[i + 1], B.N[i]] }); }
}
const VARS = ["hat_beanie", "hat_santa", "hat_earmuff", "hair_long", "hair_twin", "hair_bun"];      // 跟着头转的可换部件
export function heroParts(atlas, looks = [null]) { return looks.map((L, n) => buildHeroParts(atlas, L, n)); }
function buildHeroParts(atlas, look, n) {
  if (look) useLook(look);
  // 每块材质记下它在图集里的那一块 + 怎么画：换颜色时 useLook(新样子) 再调一遍，patch.js 重画那一块
  const paints = [], A = (S, b = 0.6) => atlas.add(S, b), cache = new Map(), tex = (k, fn, b = 0.6) => { let r = cache.get(k); if (!r) { cache.set(k, r = A(fn(), b)); paints.push({ r, fn, b }); } return r; };
  const flat = (k, col, ro, me = 0, e) => tex(k, () => { const S = new Surf(8, 8, typeof col === "function" ? col() : col, ro, me).grain(0, 0, 8, 8, 0.04, 9); if (e) S.emit(0, 0, 8, 8, e); return S; });
  const G = {}; for (const k in PIV) G[k] = new Geo(atlas); for (const k of VARS) G[k] = new Geo(atlas);
  // ---- 身子：大衣（A 字下摆、底下封口）、背后的兜帽、牛角扣、围巾那一圈 ----
  const coatP = [[0.03, 0.566], [0.075, 0.556], [0.112, 0.532], [0.128, 0.496], [0.134, 0.44], [0.142, 0.36], [0.153, 0.27], [0.166, 0.176], [0.17, 0.158], [0.16, 0.149], [0.04, 0.147]];
  const coatR = (y) => { for (let k = 0; k < coatP.length - 1; k++) { const [ra, ya] = coatP[k], [rb, yb] = coatP[k + 1]; if (y <= ya && y >= yb) return ra + (rb - ra) * (y - ya) / (yb - ya); } return 0.13; };
  const SZC = 0.84;
  lathe(G.body, coatP, 22, tex("coat", () => coatTex(texW(coatP, 0.92), texH(coatP)), 0.7), { sz: SZC });
  { const hp = sph(0.5, 0.07, 6); lathe(G.body, hp, 12, tex("hood", () => { const S = fabric(texW(hp, 1.2), texH(hp), COL.coat, 403, { weave: 0.05, fold: 1, fx: 2, fy: 4 }); return S.cavity(0.1); }, 0.7), { sx: 1.4, sz: 0.8, cz: -0.093 }); }
  const WOOD = tex("toggle", () => { const S = new Surf(8, 4, COL.wood, 0.55); S.each(0, 0, 8, 4, (x, y, i) => { const g = hash2(x, y, 405); S.c.set(mulc(COL.wood, (y === 0 ? 1.15 : y === 3 ? 0.78 : 1) * (0.93 + g * 0.12)), i * 3); }); return S; }, 0.5), ROPE = flat("rope", COL.rope, 0.9);
  for (const y of [0.45, 0.36, 0.27]) { const z = coatR(y) * SZC;
    G.body.box(-0.034, 0.024, y - 0.004, y + 0.004, z - 0.004, z + 0.006, { all: ROPE }, {});
    // 牛角扣横着放：车削体本来是竖的，绕 z 转 90° 就横过来了（cx / cz 是转轴的位置）
    G.body.at(-0.006, y, z + 0.013, 0, 0, Math.PI / 2, () => lathe(G.body, [[0.008, y + 0.03], [0.011, y + 0.024], [0.011, y - 0.024], [0.008, y - 0.03]], 8, WOOD, { cx: -0.006, cz: z + 0.013 })); }
  const ringP = []; for (let k = 0; k <= 12; k++) { const f = k / 12 * Math.PI * 2; ringP.push([0.1 + 0.037 * Math.sin(f), 0.548 + 0.037 * Math.cos(f)]); }
  lathe(G.body, ringP, 20, tex("scarfRing", () => knit(texW([[0.1]]), Math.round(2 * Math.PI * 0.037 * TH), COL.scarf, 407, { stripe: { v: true, per: 8, w: 2, col: COL.stripe } }), 0.8), { sz: 0.96 });
  // ---- 围巾尾巴：胸前垂下来一截（横条纹、针脚），下头一排流苏 ----
  { const T0 = tex("scarfTail", () => knit(6, 14, COL.scarf, 409, { stripe: { per: 6, w: 2, col: COL.stripe } }), 0.8), FR = tex("fringe", () => new Surf(8, 8, COL.stripe, 0.95).grain(0, 0, 8, 8, 0.04, 9));
    const x0 = -0.072, x1 = 0, z0 = 0.124, z1 = 0.146;
    G.tail.box(x0, x1, 0.335, 0.54, z0, z1, { s: T0, n: T0, all: sub(T0, 0, 0, 2, 14) }, { bevel: 0.006 });
    for (let k = 0; k < 5; k++) { const x = x0 + 0.008 + k * 0.014; G.tail.box(x - 0.004, x + 0.004, 0.302, 0.336, z0 + 0.006, z1 - 0.006, { all: FR }, {}); } }
  // ---- 头：脸 + 头发（一张贴图）、眼睛、鼻头 ----
  const HO = { cz: HC[2], sx: HSX, sz: HSZ, sq: HSQ };
  const hp = headProf();
  lathe(G.head, hp, 24, tex("head", () => headTex(Math.round(texW(hp) * HSX), texH(hp), hp), 0.5), HO);
  { const EYE = tex("eye", () => { const S = new Surf(8, 4, [26, 20, 30], 0.12, 0.1); S.px(3, 1, [250, 250, 255], { e: [70, 70, 80], ro: 0.05 }); return S; }, 0.2);
    for (const s of [-1, 1]) { const x = s * 0.054, y = HC[1] - 0.027, z = headZ(x, y) - 0.004; lathe(G.head, sph(y, 0.019, 5), 8, EYE, { cx: x, cz: z, sx: 0.8, sz: 0.5 }); }
    const ny = HC[1] - 0.05, nz = headZ(0, ny); lathe(G.head, sph(ny, 0.016, 4), 8, flat("nose", () => COL.nose, 0.5), { cz: nz, sz: 0.8 }); }
  const c = HC[1];
  // ---- 帽子 1：毛线帽（帽身提花、罗纹帽檐、绒球）----
  { const f1 = Math.acos(0.07 / 0.165), dome = []; for (let k = 0; k <= 8; k++) { const f = f1 * k / 8; dome.push([0.165 * Math.sin(f), c + 0.07 + (0.165 * Math.cos(f) - 0.07) * 1.15]); }
    const W = texW(dome), H = texH(dome), g = G.hat_beanie;
    lathe(g, dome, 24, tex("hatDome", () => knit(W, H, COL.hat, 411, { band: [H - 8, H - 1], dot: COL.hat }), 0.8), HO);
    const cuff = [[0.149, c + 0.072], [0.166, c + 0.069], [0.174, c + 0.05], [0.17, c + 0.029], [0.15, c + 0.021]];
    lathe(g, cuff, 24, tex("hatCuff", () => knit(texW(cuff), texH(cuff) + 1, COL.hat, 413, { rib: true }), 0.9), HO);
    const pom = sph(c + 0.205, 0.05, 6); lathe(g, pom, 10, tex("pom", () => fluff(texW(pom), texH(pom), COL.band, 415), 1.1), { cz: HC[2] }); }
  // ---- 帽子 2：圣诞帽（白绒帽檐，红绒布帽身往后弯着耷拉下来，尖上一个白绒球）----
  { const g = G.hat_santa, N = 8, Lseg = 0.3 / N, BODY = tex("santa", () => fabric(64, 22, COL.hat, 431, { weave: 0.06, fold: 0.9, fx: 3, fy: 2 }).cavity(0.1), 0.8);
    const brim = [[0.15, c + 0.09], [0.178, c + 0.086], [0.188, c + 0.06], [0.182, c + 0.032], [0.152, c + 0.022]];
    lathe(g, brim, 24, tex("santaBrim", () => fluff(texW(brim), texH(brim) + 1, COL.fur, 433), 1.1), HO);
    // 帽身：沿一条往小人自己右手边（+x）弯下去的中线扫出一根渐细的管子（一整根，没有接缝），帽尖和绒球垂在脸旁：正面看得见
    const NS = 14, path = [], rad = []; let p = [0, c + 0.075, HC[2] - 0.012], ang = 0;
    for (let k = 0; k <= NS; k++) { const u = k / NS; path.push(p.slice()); rad.push(0.166 * Math.pow(1 - u, 1.1) + 0.014); ang = 1.95 * Math.pow(u, 1.6); p = [p[0] + Lseg * N / NS * Math.sin(ang), p[1] + Lseg * N / NS * Math.cos(ang) * (u < 0.3 ? 1.15 : 1), p[2] - 0.006]; }
    sweep(g, path, rad, 18, BODY, (k) => k < 3 ? [HSX, HSZ] : [1, 1]);
    const e = path[NS]; lathe(g, sph(e[1] - 0.012, 0.04, 6), 10, tex("santaPom", () => fluff(16, 8, COL.fur, 435), 1.1), { cx: e[0], cz: e[2] }); }
  // ---- 帽子 3：耳罩（毛茸茸的两团 + 头顶一道箍）----
  { const g = G.hat_earmuff, MUFF = tex("muff", () => fluff(24, 12, COL.hat, 437), 1.1), BAND = tex("muffBand", () => { const S = new Surf(8, 4, mulc(COL.hat, 0.75), 0.4, 0.3); S.rect(0, 0, 8, 1, mulc(COL.hat, 1.1)); return S; }, 0.5);
    for (const s of [-1, 1]) lathe(g, sph(c - 0.012, 0.054, 6), 10, MUFF, { cx: s * 0.158, cz: HC[2] - 0.006, sx: 0.62, sz: 1 });
    const R0 = HR * 1.02 + 0.016;
    for (let q = 0; q <= 12; q++) { const th = -1.42 + 2.84 * q / 12, x = Math.sin(th) * R0 * HSX, y = c + Math.cos(th) * R0 * 0.97, z = HC[2] - 0.006;
      g.at(x, y, z, 0, 0, -th, () => g.box(x - 0.014, x + 0.014, y - 0.007, y + 0.007, z - 0.016, z + 0.016, { all: BAND }, {})); } }
  // ---- 头发：长发（披到肩上的一片，贴着后脑勺往下，两边垂到脸旁）、双马尾、丸子头 ----
  const HT = tex("hairLong", () => hairTex(48, 22, 441), 0.8), HT2 = tex("hairTail", () => hairTex(24, 12, 443), 0.8);
  const headR = (y) => { let r = 0; for (let k = 0; k < hp.length - 1; k++) { const [ra, ya] = hp[k], [rb, yb] = hp[k + 1]; if (y <= ya && y >= yb) { r = ra + (rb - ra) * (y - ya) / (yb - ya); break; } } return r; };
  // 长发：从头顶往下贴着头型，过了耳朵以后微微往外蓬，披到肩上；发梢一缕长一缕短
  { const g = G.hair_long, NU = 18, NV = 9, y0 = c + 0.12, t0 = -2.0, t1 = 2.0, hr = rng(447), ends = []; for (let i = 0; i <= NU; i++) ends.push(0.462 + (hr() - 0.5) * 0.03 + Math.abs((i / NU) - 0.5) * 0.05);
    const P = (i, j) => { const th = t0 + (t1 - t0) * i / NU, y1 = ends[i], y = y0 + (y1 - y0) * j / NV, back = Math.max(0, Math.cos(th));
      const rh = headR(Math.max(y, HC[1] - HR * 0.6)), dn = Math.max(0, (c - 0.02 - y) / (c - 0.48)), r = y >= c - 0.02 ? rh + 0.011 : Math.max(rh + 0.011, (0.132 + (c - 0.02 - y) * (0.1 + 0.08 * back)) * (1 - 0.1 * dn * dn));      // 发梢往里收一点
      return [Math.sin(th) * r * HSX, y, HC[2] - Math.cos(th) * r * HSZ]; };
    const Nn = (i) => { const th = t0 + (t1 - t0) * i / NU; return [Math.sin(th), 0.1, -Math.cos(th)]; }, In = (i) => Nn(i).map((v) => -v);
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const R = sub(HT, HT.w * i / NU, HT.h * j / NV, HT.w / NU, HT.h / NV);
      g.quad(P(i + 1, j), P(i, j), P(i, j + 1), P(i + 1, j + 1), R, { n: [Nn(i + 1), Nn(i), Nn(i), Nn(i + 1)] });
      g.quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), R, { n: [In(i), In(i + 1), In(i + 1), In(i)], tint: [0.6, 0.6, 0.6] }); } }
  { const g = G.hair_twin, TIE = flat("tie", () => COL.tie, 0.5);
    for (const s of [-1, 1]) g.at(s * 0.15, c + 0.0, HC[2] - 0.05, 0, 0, s * 0.32, () => {
      lathe(g, [[0.012, c + 0.012], [0.034, c - 0.02], [0.046, c - 0.07], [0.04, c - 0.13], [0.018, c - 0.175], [0.004, c - 0.19]], 10, HT2, { cx: s * 0.15, cz: HC[2] - 0.05 });
      lathe(g, [[0.026, c + 0.012], [0.03, c + 0.0], [0.03, c - 0.012], [0.024, c - 0.02]], 8, TIE, { cx: s * 0.15, cz: HC[2] - 0.05 }); }); }
  { const g = G.hair_bun, TIE = flat("tie", () => COL.tie, 0.5);
    g.at(0, c + 0.09, HC[2] - 0.12, 0, -0.7, 0, () => { lathe(g, sph(c + 0.09, 0.062, 6), 12, HT2, { cz: HC[2] - 0.12, sz: 0.9 });
      lathe(g, [[0.044, c + 0.046], [0.05, c + 0.036], [0.05, c + 0.024], [0.042, c + 0.016]], 10, TIE, { cz: HC[2] - 0.12 }); }); }
  // ---- 胳膊：袖子（往下收）、白绒袖口、手套 + 大拇指 ----
  const SLV = tex("sleeve", () => fabric(20, 12, COL.coat, 417, { weave: 0.05, fold: 0.8, fx: 2, fy: 3 }), 0.7), FUR = tex("fur", () => fluff(20, 4, COL.fur, 419), 1), MIT = tex("mitt", () => knit(16, 8, COL.mitt, 421), 0.8);
  for (const s of [-1, 1]) { const g = s < 0 ? G.armL : G.armR, [px, py] = PIV[s < 0 ? "armL" : "armR"];
    lathe(g, [[0.03, py + 0.02], [0.045, py - 0.005], [0.047, py - 0.06], [0.043, py - 0.15], [0.04, py - 0.172]], 10, SLV, { cx: px });
    lathe(g, [[0.04, py - 0.166], [0.05, py - 0.172], [0.051, py - 0.193], [0.043, py - 0.2]], 10, FUR, { cx: px });
    lathe(g, sph(py - 0.236, 0.042, 6), 10, MIT, { cx: px, sx: 0.88, sz: 0.8, cz: 0.003 });
    lathe(g, sph(py - 0.224, 0.016, 4), 6, MIT, { cx: px - s * 0.026, cz: 0.022 }); }
  // ---- 腿：裤腿、雪地靴（皮面 + 深色鞋底 + 毛边靴口）----
  const PANT = tex("pants", () => fabric(16, 8, COL.pants, 423, { weave: 0.06, fold: 0.6 }), 0.6), BOOT = tex("boot", () => leather(16, 10, COL.boot, 425), 0.6), SOLE = flat("sole", COL.sole, 0.8);
  for (const s of [-1, 1]) { const g = s < 0 ? G.legL : G.legR, [px, py] = PIV[s < 0 ? "legL" : "legR"];
    lathe(g, [[0.03, py + 0.01], [0.041, py - 0.01], [0.041, py - 0.1], [0.039, py - 0.115]], 10, PANT, { cx: px });
    g.box(px - 0.046, px + 0.046, 0.013, 0.096, -0.05, 0.074, { all: BOOT, top: BOOT }, { bevel: 0.024 });
    g.box(px - 0.049, px + 0.049, 0, 0.014, -0.054, 0.078, { all: SOLE }, { bevel: 0.004 });
    lathe(g, [[0.046, 0.12], [0.054, 0.115], [0.056, 0.093], [0.048, 0.088]], 10, FUR, { cx: px }); }
  // 几何平移到各自的转轴上（可换部件都跟着头）
  const out = {}; for (const k in G) { const geo = G[k].build(), p = PIV[k] || PIV.head; geo.translate(-p[0], -p[1], -p[2]); geo.computeBoundingSphere(); out[k] = geo; }
  void n;
  return { parts: out, paints };
}

// ---- 脚印（贴地的小片，乘法混合：把已经打好光的雪压暗一点，灯照着的地方脚印也是暖的），环形缓冲，40 秒慢慢淡掉 ----
const FP_VS = /* glsl */`
attribute vec4 iP;
uniform float uTime;
varying vec2 vQ; varying float vA;
void main(){ float c = cos(iP.z), s = sin(iP.z); vec2 q = position.xy; vQ = q; vec2 r = vec2(q.x * c + q.y * s, -q.x * s + q.y * c) * vec2(.05, .078);
  vA = iP.w < 0. ? 0. : 1. - smoothstep(25., 40., uTime - iP.w); gl_Position = projectionMatrix * viewMatrix * vec4(iP.x + r.x, .006, iP.y + r.y, 1.); }`;
const FP_FS = /* glsl */`varying vec2 vQ; varying float vA;
void main(){ float d = dot(vQ, vQ); if (d > 1. || vA <= 0.) discard; vec3 k = mix(vec3(1.), vec3(.52, .58, .74), vA * smoothstep(1., .45, d)); gl_FragColor = vec4(k, 1.); }`;
// ---- 哈出来的白气：嘴边冒出一小团，往前上方飘、散开、淡掉 ----
const BR_VS = /* glsl */`
${PT_VS}
attribute vec4 aB; attribute vec3 aD;
uniform float uTime, uPx;
varying float vA;
void main(){ float u = clamp((uTime - aB.w) / 1.4, 0., 1.); vA = aB.w < 0. ? 0. : smoothstep(0., .1, u) * (1. - u) * .5;
  vec3 p = position + aD * u * .35 + vec3(0., u * .12, 0.);
  gl_PointSize = ptGauss(uPx * (1. + u * 2.4)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`;
const BR_FS = /* glsl */`${PT_FS}
uniform vec3 uC; varying float vA; void main(){ float a = ptMask() * vA; if (a < .01) discard; gl_FragColor = vec4(uC, a); }`;

// 剪影（路灯、门灯照出来的人影：引擎的 hdActorShadow 把人当成一块正对着灯的立牌，查 uActTex 第 idx 格（4 × 2 格，每格 16×16 = 1 格宽高）：把模型从正面投到 xy 平面上，4 倍细分算覆盖率
const ACT = new Uint8Array(72 * 36 * 4); let actTex = null;
function silhouette(root, idx) {
  const N = 64, A = new Uint8Array(N * N), v = new THREE.Vector3(), inv = new THREE.Matrix4();
  const rp = root.position.clone(), rr = root.rotation.y, rv = root.visible; root.position.set(0, 0, 0); root.rotation.y = 0; root.visible = true; root.updateMatrixWorld(true); void inv;
  root.traverse((m) => { if (!m.isMesh || !m.visible || !isShown(m)) return; const P = m.geometry.attributes.position, I = m.geometry.index.array, X = new Float32Array(P.count), Y = new Float32Array(P.count);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); X[i] = (v.x + 0.5) * N; Y[i] = v.y * N; }
    for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2], x0 = Math.max(0, Math.floor(Math.min(X[a], X[b], X[c]))), x1 = Math.min(N - 1, Math.ceil(Math.max(X[a], X[b], X[c]))), y0 = Math.max(0, Math.floor(Math.min(Y[a], Y[b], Y[c]))), y1 = Math.min(N - 1, Math.ceil(Math.max(Y[a], Y[b], Y[c])));
      const e = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax), ar = e(X[a], Y[a], X[b], Y[b], X[c], Y[c]); if (Math.abs(ar) < 1e-9) continue;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5, py = y + 0.5, w0 = e(X[b], Y[b], X[c], Y[c], px, py) / ar, w1 = e(X[c], Y[c], X[a], Y[a], px, py) / ar, w2 = e(X[a], Y[a], X[b], Y[b], px, py) / ar; if (w0 >= 0 && w1 >= 0 && w2 >= 0) A[y * N + x] = 1; } } });
  root.position.copy(rp); root.rotation.y = rr; root.visible = rv; root.updateMatrixWorld(true);
  const cx = (idx % 4) * 18, cy = Math.floor(idx / 4) * 18;
  for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { let s = 0; for (let q = 0; q < 16; q++) s += A[(j * 4 + (q >> 2)) * N + i * 4 + (q & 3)]; const o = ((cy + 1 + j) * 72 + cx + 1 + i) * 4; ACT[o] = ACT[o + 1] = ACT[o + 2] = Math.round(s / 16 * 255); ACT[o + 3] = 255; }
  if (!actTex) { actTex = new THREE.DataTexture(ACT, 72, 36, THREE.RGBAFormat); actTex.magFilter = actTex.minFilter = THREE.LinearFilter; }
  actTex.needsUpdate = true; return actTex;
}
const isShown = (m) => { for (let p = m; p; p = p.parent) if (!p.visible) return false; return true; };

// 角速度、角度的小工具
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerp = (a, b, k) => a + (b - a) * k;

export function makeHero(world, o = {}) {
  const U = world.U, idx = o.idx || 0, HP = world.heroGeo[idx], GEO = HP.parts, mat = world.matWorld, SC = 0.95;
  const mk = (k) => { const m = new THREE.Mesh(GEO[k], mat); m.castShadow = true; m.frustumCulled = false; return m; };
  const grp = (k, parent, pp) => { const g = new THREE.Group(), p = PIV[k]; g.position.set(p[0] - (pp ? pp[0] : 0), p[1] - (pp ? pp[1] : 0), p[2] - (pp ? pp[2] : 0)); g.add(mk(k)); parent.add(g); return g; };
  const root = new THREE.Group(), body = grp("body", root), B = PIV.body;
  const head = grp("head", body, B), armL = grp("armL", body, B), armR = grp("armR", body, B), tail = grp("tail", body, B), legL = grp("legL", root), legR = grp("legR", root);
  const vars = {}; for (const k of VARS) { const m = mk(k); head.add(m); vars[k] = m; }      // 可换部件（几何已经挪到头的转轴上）
  armL.rotation.z = -0.3; armR.rotation.z = 0.3;
  root.scale.setScalar(SC);
  world.scene.add(root);
  // 脚印
  const NFP = 160, fpI = new Float32Array(NFP * 4).fill(-1), fpg = new THREE.InstancedBufferGeometry(), pg = new THREE.PlaneGeometry(2, 2);
  fpg.setAttribute("position", pg.attributes.position); fpg.setIndex(pg.index); fpg.setAttribute("iP", new THREE.InstancedBufferAttribute(fpI, 4)); fpg.instanceCount = NFP;
  const fpm = new THREE.Mesh(fpg, new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime }, vertexShader: FP_VS, fragmentShader: FP_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,      // 平面的 xy 映到地面的 xz，绕向反了：两面都画
    blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  fpm.frustumCulled = false; fpm.renderOrder = 1; world.scene.add(fpm);
  let fpN = 0;
  const print = (x, z, a, t) => { fpI.set([x, z, a, t], (fpN % NFP) * 4); fpN++; fpg.attributes.iP.needsUpdate = true; };
  // 白气
  const NB = 8, bP = new Float32Array(NB * 3), bB = new Float32Array(NB * 4).fill(-1), bD = new Float32Array(NB * 3), bg = new THREE.BufferGeometry();
  bg.setAttribute("position", new THREE.BufferAttribute(bP, 3)); bg.setAttribute("aB", new THREE.BufferAttribute(bB, 4)); bg.setAttribute("aD", new THREE.BufferAttribute(bD, 3));
  const brU = { uTime: U.uTime, uPx: { value: 3 }, uC: { value: world.toHDR(0xb8c4dc) } };
  const brm = new THREE.Points(bg, new THREE.ShaderMaterial({ uniforms: brU, vertexShader: BR_VS, fragmentShader: BR_FS, transparent: true, depthWrite: false })); brm.frustumCulled = false; brm.renderOrder = 6; world.scene.add(brm);
  let brN = 0, brNext = 1.5 + idx * 1.1;
  for (const mm of [fpm, brm]) world.level.noRefl.push(mm);

  const h = { idx, x: o.x || 0, z: o.z || 0, vx: 0, vz: 0, yaw: o.yaw ?? 0.44, want: o.yaw ?? 0.44, ph: idx * 1.3, wk: 0, gl: 0, moving: false, mesh: root, held: new Set(), side: 1, look: { y: 0, x: 0, ty: 0, tx: 0, next: 3 + idx * 1.7 }, pose: null, R: 0.15, heads: head, arms: [armL, armR], body };
  // ---- 换装：帽子 / 发型显隐，颜色重画材质 ----
  h.setLook = (L, patcher) => {
    for (const k of VARS) vars[k].visible = false;
    if (L.hat !== "none" && vars["hat_" + L.hat]) vars["hat_" + L.hat].visible = true;
    if (L.hair !== "short" && vars["hair_" + L.hair]) vars["hair_" + L.hair].visible = true;
    if (patcher) { useLook(L); for (const p of HP.paints) patcher.repaint(p.r, p.fn(), p.b); }
    U.uActTex.value = silhouette(root, idx);
  };
  if (o.look) h.setLook(o.look, null);
  const KD = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
  let getYaw = () => 0, onMove = () => {};
  // on(目标, 事件, 回调)：站点里由案例运行器接管（换页时统一解绑），本地直接 addEventListener
  h.bindKeys = (yawFn, moveFn, on = (t, ty, fn) => t.addEventListener(ty, fn)) => { getYaw = yawFn; onMove = moveFn;
    on(window, "keydown", (e) => { if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA/.test(e.target.tagName)) return; if (KD[e.code]) { h.held.add(e.code); e.preventDefault(); onMove(); } else if (e.code.startsWith("Shift")) h.held.add("Shift"); });
    on(window, "keyup", (e) => { h.held.delete(e.code); if (e.code.startsWith("Shift")) h.held.delete("Shift"); });
    on(window, "blur", () => h.held.clear()); };
  h.stick = [0, 0];      // 手机上的摇杆（-1..1，y = 往画面里）
  // 键盘 / 摇杆 → 想走的速度（世界坐标）
  h.input = () => { let ix = h.stick[0], iy = h.stick[1]; for (const kk of h.held) if (KD[kk]) { ix += KD[kk][0]; iy += KD[kk][1]; }
    const len = Math.hypot(ix, iy); if (len < 0.15) return null; const k = Math.min(1, len) / len; ix *= k; iy *= k;
    const yaw = getYaw(), sp = h.held.has("Shift") || len > 1.6 ? 2.3 : 1.15; return [(Math.cos(yaw) * ix - Math.sin(yaw) * iy) * sp, (-Math.sin(yaw) * ix - Math.cos(yaw) * iy) * sp]; };
  h.setScale = (k) => { brU.uPx.value = 2.2 * k; };
  const tmp = new THREE.Vector3();
  // drive（couple.js 给）：v 想走的速度、face 站着时朝哪、sync 跟着谁的步子（牵手时两人步子对上）、pose 叠加的姿势
  h.step = (dt, t, drive = {}) => {
    const want = drive.v || null, ice = world.onIce(h.x, h.z);
    let wx = 0, wz = 0; if (want) { wx = want[0]; wz = want[1]; }
    // 雪地上：想走多快就多快；冰上：慢慢加速、松手还往前滑
    const acc = ice ? 1.6 : 14; h.vx += (wx - h.vx) * Math.min(1, dt * acc); h.vz += (wz - h.vz) * Math.min(1, dt * acc);
    const mx = h.vx * dt, mz = h.vz * dt, Bk = (x, z) => world.blocked(x, z) || (drive.avoid && drive.avoid(x, z));
    if (!Bk(h.x + mx, h.z + mz)) { h.x += mx; h.z += mz; } else if (!Bk(h.x + mx, h.z)) { h.x += mx; h.vz *= 0.3; } else if (!Bk(h.x, h.z + mz)) { h.z += mz; h.vx *= 0.3; } else { h.vx = h.vz = 0; }
    const spd = Math.hypot(h.vx, h.vz); h.moving = !!want && Math.hypot(wx, wz) > 0.05 && spd > 0.12;
    // 朝向：走的时候转向走的方向；站着的时候转向 drive.face（没给就保持）
    if (h.moving) h.want = Math.atan2(wx, wz); else if (drive.face !== undefined) h.want = drive.face;
    h.yaw += wrapA(h.want - h.yaw) * Math.min(1, dt * 9);
    // 步态：走 / 跑摆腿摆手，身子一颠一颠、往前倾；冰上滑：腿不动、胳膊张开
    const walking = h.moving && !ice ? 1 : 0, gliding = ice && spd > 0.25 ? 1 : 0;
    h.wk += (walking - h.wk) * Math.min(1, dt * 8); h.gl += (gliding - h.gl) * Math.min(1, dt * 5);
    if (walking) h.ph = drive.sync ? drive.sync.ph + Math.PI : h.ph + dt * (5 + spd * 4.4);
    const sw = Math.sin(h.ph) * h.wk, run = clamp((spd - 1.2) / 1, 0, 1);
    legL.rotation.x = sw * (0.55 + run * 0.25); legR.rotation.x = -sw * (0.55 + run * 0.25);
    let aLx = -sw * (0.5 + run * 0.3), aRx = sw * (0.5 + run * 0.3), aLz = -0.3 - 0.9 * h.gl + Math.sin(t * 5) * 0.05 * h.gl, aRz = 0.3 + 0.9 * h.gl - Math.sin(t * 5 + 1) * 0.05 * h.gl;
    body.position.y = PIV.body[1] + Math.abs(Math.cos(h.ph)) * 0.02 * h.wk;
    let bx = (0.06 + run * 0.08) * h.wk - 0.03 * h.gl, bz = Math.sin(h.ph) * 0.035 * h.wk;
    // 站着：呼吸、东张西望（隔几秒换个地方看，有时候抬头看树顶的星）
    const idle = 1 - Math.max(h.wk, h.gl);
    body.scale.set(1, 1 + Math.sin(t * 2.1 + idx) * 0.008 * idle, 1);
    const L = h.look; L.next -= dt;
    if (L.next <= 0) { L.next = 2.5 + Math.random() * 4; const q = Math.random();
      if (q < 0.4) { const ta = Math.atan2(-h.x, -0.4 - h.z) - h.yaw; L.ty = clamp(wrapA(ta), -0.7, 0.7); L.tx = -0.35; }       // 看树顶的星
      else if (q < 0.7) { L.ty = (Math.random() - 0.5) * 1.1; L.tx = (Math.random() - 0.5) * 0.15; } else { L.ty = 0; L.tx = 0; } }
    const ly = L.ty * idle, lx = L.tx * idle - 0.04 * h.wk;
    L.y += (ly - L.y) * Math.min(1, dt * 3); L.x += (lx - L.x) * Math.min(1, dt * 3);
    let hx = L.x, hy = L.y, hz = Math.sin(h.ph) * 0.04 * h.wk;
    // 叠加的姿势（牵手那只胳膊伸过去、拥抱两只胳膊往前环、看对方时转头……）：按权重 k 混进去
    const P = drive.pose; h.pk = lerp(h.pk || 0, P ? P.k : 0, Math.min(1, dt * 6)); if (P) h.lastPose = P;
    const Q = h.lastPose, k = h.pk;
    if (Q && k > 0.001) {
      if (Q.armL) { aLx = lerp(aLx, Q.armL[0], k); aLz = lerp(aLz, Q.armL[1], k); }
      if (Q.armR) { aRx = lerp(aRx, Q.armR[0], k); aRz = lerp(aRz, Q.armR[1], k); }
      if (Q.head) { hx = lerp(hx, Q.head[0], k); hy = lerp(hy, Q.head[1], k); hz = lerp(hz, Q.head[2], k); }
      if (Q.body) { bx = lerp(bx, Q.body[0], k); bz = lerp(bz, Q.body[1], k); }
      if (Q.hop) body.position.y += Q.hop * k;
    }
    armL.rotation.x = aLx; armR.rotation.x = aRx; armL.rotation.z = aLz; armR.rotation.z = aRz;
    body.rotation.x = bx; body.rotation.z = bz;
    head.rotation.set(hx, hy, hz);
    tail.rotation.x = 0.12 + (0.4 + run * 0.3) * Math.max(h.wk, h.gl) + Math.sin(t * 9 + idx) * 0.07 * h.wk; tail.rotation.z = Math.sin(h.ph * 0.5 + 0.6) * 0.18 * h.wk;
    root.position.set(h.x, world.groundY(h.x, h.z), h.z); root.rotation.y = h.yaw + (drive.spin || 0);
    U.uActor.value[idx].set(h.x, root.position.y, h.z, root.visible ? 0.17 : 0);
    // 脚印：每走 0.2 格一个，左右交替（冰上、石子路上不留）
    if (h.moving && !ice && Math.hypot(h.x - (h.px ?? 1e9), h.z - (h.pz ?? 1e9)) > 0.2) { const a = Math.atan2(h.vx, h.vz); h.side = -h.side; h.px = h.x; h.pz = h.z;
      if (world.pathD(h.x, h.z) > 0.3) print(h.x + Math.cos(a) * 0.05 * h.side, h.z - Math.sin(a) * 0.05 * h.side, -a, t); }
    // 白气：站着的时候两三秒哈一口，走着的时候也偶尔；从嘴边往脸朝的方向飘
    brm.visible = root.visible;      // 入场动画里小人还没出来的时候 / 第二个人不在的时候，白气也别冒
    brNext -= dt; if (brNext <= 0 && root.visible) { brNext = (h.moving ? 3.5 : 2.2) + Math.random() * 1.2;
      root.updateMatrixWorld(true); head.localToWorld(tmp.set(0, HC[1] - 0.068 - PIV.head[1], HC[2] + HR + 0.01)); const fy = root.rotation.y + hy, d2 = [Math.sin(fy), 0, Math.cos(fy)];
      for (let kq = 0; kq < 2; kq++) { const i = brN++ % NB; bP.set([tmp.x, tmp.y, tmp.z], i * 3); bD.set([d2[0] + (Math.random() - 0.5) * 0.3, 0, d2[2] + (Math.random() - 0.5) * 0.3], i * 3); bB.set([0, 0, 0, t + kq * 0.12], i * 4); }
      bg.attributes.position.needsUpdate = bg.attributes.aB.needsUpdate = bg.attributes.aD.needsUpdate = true; }
  };
  // 显隐（第二个人不在的时候）：人、脚印、白气、人影一起
  h.setVisible = (v) => { root.visible = v; fpm.visible = v; if (!v) U.uActor.value[idx].w = 0; };
  // 手的位置（世界坐标）：牵手时两只手之间的距离用它算
  h.hand = (s) => { root.updateMatrixWorld(true); const a = s < 0 ? armL : armR; return a.localToWorld(new THREE.Vector3(0, -0.236 + 0.044, 0.003)); };
  return h;
}
