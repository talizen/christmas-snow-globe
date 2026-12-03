// 树下的礼物：数量可调（面板），点一下拆开 —— 抖两下、盒盖崩起来翻着落到雪地上、一把彩纸和金色闪光、里面冒出一个彩蛋（小熊 / 爱心气球 / 小火车 / 戒指 / 小企鹅），
// 再点一下包回去。每个礼物是两块：盒身（顶上一层皱纹纸）和盒盖（连蝴蝶结），各自一个网格，几何在礼物自己的坐标里（底面中心 = 原点），摆放靠网格的变换。
// 礼物不进灯的阴影图（那张图开场拍一次，礼物会变）；月光的阴影、冰面倒影、灯珠照亮（fx.js 的那层加亮）都照常。
// 用法：建场景时 paintGifts(kit, atlas, TREE)（材质要在图集定稿前画好），世界建好后 makeGifts(world, data, burst)。
import * as THREE from "three";
import { T, rng, hash2, fbm, clamp } from "./hd/lib.js";
import { Surf, sub, pick } from "./hd/tex.js";
import { Geo } from "./hd/scene.js";
import { giftSide, giftTop } from "./paint.js";

export const WRAP = [[[196, 28, 36], [236, 196, 80]], [[34, 104, 64], [210, 36, 40]], [[44, 76, 170], [226, 228, 236]], [[236, 232, 220], [200, 30, 36]], [[218, 170, 56], [30, 96, 60]], [[120, 40, 120], [236, 196, 80]], [[200, 60, 40], [240, 236, 226]], [[40, 140, 150], [240, 220, 120]]];
// 16 个落地的位置（离树多远、绕树的角度、宽、深、高）+ 摞在里圈前 8 个上面的小盒子
const BASE = [[1.0, 0.5, 0.42, 0.36, 0.34], [1.15, 1.25, 0.34, 0.3, 0.26], [1.3, 2.05, 0.46, 0.34, 0.3], [1.05, 2.75, 0.32, 0.32, 0.36], [1.35, 3.45, 0.38, 0.3, 0.24], [0.95, 4.2, 0.44, 0.38, 0.3], [1.3, 4.95, 0.3, 0.3, 0.26], [1.0, 5.7, 0.36, 0.3, 0.32],
  [1.7, 0.1, 0.26, 0.24, 0.2], [1.75, 0.85, 0.22, 0.22, 0.18], [1.8, 1.65, 0.3, 0.24, 0.2], [1.7, 2.5, 0.2, 0.2, 0.16], [1.85, 3.1, 0.26, 0.26, 0.22], [1.7, 3.95, 0.22, 0.2, 0.2], [1.8, 4.6, 0.3, 0.22, 0.18], [1.75, 5.35, 0.2, 0.2, 0.16]];
const STACK = [0, 3, 6, 1, 4, 7, 2, 5];      // 摞的先后（默认 19 个 = 16 个落地的 + 摞在 0、3、6 上的 3 个，和原来一样）
const FRONT = 0.44;      // 默认机位看过来的方向（绕树的角度）：礼物少的时候先摆在前面
export const SURPRISES = ["bear", "balloon", "train", "ring", "penguin"];
const LINES = { bear: "🧸 小熊来陪你过冬", balloon: "❤ 送你一颗心", train: "🚂 呜——小火车出发啦", ring: "💍 嫁给我好吗？", penguin: "🐧 小企鹅来拜年啦" };

// ================= 材质 + 几何（建场景时调） =================
function fluff(w, h, col, seed, k0 = 0.8) {
  const S = new Surf(w, h, col, 0.95);
  S.each(0, 0, w, h, (x, y, i) => { const g = hash2(x, y, seed), n = fbm(x / 2.2, y / 2.2, 2, seed + 1), k = k0 + n * 0.32 + (g - 0.5) * 0.12; S.c.set([col[0] * k, col[1] * k, col[2] * k], i * 3); S.hh[i] = n * 2.2 + g * 0.5; });
  return S;
}
export function paintGifts(k, atlas, TREE) {
  const { tex, flat } = k, rnd = rng(1225), yb = TREE.bedY + 0.02;
  // 盒子里的皱纹纸（白里带一点粉）、盒盖里面（白卡纸）
  const TISSUE = tex("tissue", () => { const S = new Surf(16, 16, [244, 236, 232], 0.9); S.each(0, 0, 16, 16, (x, y, i) => { const n = fbm(x / 2.5, y / 2.5, 3, 7101), g = hash2(x, y, 7103), c = n > 0.62 ? [246, 196, 204] : [244, 238, 234]; S.c.set(c.map((v) => v * (0.86 + n * 0.2 + g * 0.06)), i * 3); S.hh[i] = n * 3; }); return S.cavity(0.12); }, 0.8);
  const CARD = flat("giftIn", [236, 230, 218], 0.85);
  const slots = [];
  const mkGift = (x, z, y, w, d, h, ang, ci, pat, seed, stackOn = -1) => {
    const [col, rib] = WRAP[ci % WRAP.length], wp = Math.max(4, Math.round(w * T)), dp = Math.max(4, Math.round(d * T)), hp = Math.max(5, Math.round(h * T)), key = [col, rib, pat, w, d, h].join("_");
    const sw = tex("gs" + key, () => giftSide(wp, hp, col, rib, pat, seed)), sd = tex("gd" + key, () => giftSide(dp, hp, col, rib, pat, seed + 1)), tp = tex("gt" + key, () => giftTop(wp, dp, col, rib, pat, seed + 2));
    const RIB = flat("rib" + rib.join(), rib, 0.3, 0.2), lp = Math.max(2, Math.round(hp * 0.24)), hb = h * (1 - lp / hp);
    const body = new Geo(atlas), lid = new Geo(atlas);
    body.box(-w / 2, w / 2, 0, hb, -d / 2, d / 2, { top: TISSUE, s: sub(sw, 0, lp, wp, hp - lp), n: sub(sw, 0, lp, wp, hp - lp), e: sub(sd, 0, lp, dp, hp - lp), w: sub(sd, 0, lp, dp, hp - lp) }, {});
    // 盒盖：比盒身大一圈，从盒身顶往下套 1.2 厘米；底面（翻起来能看见）是白卡纸
    const o = 0.008, lh = h - hb + 0.014, y0 = 0.006;
    lid.box(-w / 2 - o, w / 2 + o, y0, y0 + lh, -d / 2 - o, d / 2 + o, { top: tp, s: sub(sw, 0, 0, wp, lp), n: sub(sw, 0, 0, wp, lp), e: sub(sd, 0, 0, dp, lp), w: sub(sd, 0, 0, dp, lp), bottom: CARD }, { bevel: 0.006 });
    const yt = y0 + lh, s = Math.min(1, w / 0.3);
    for (const sg of [-1, 1]) lid.at(0, yt, 0, 0, 0, sg * 0.75, () => lid.box(Math.min(sg * 0.012, sg * 0.075 * s), Math.max(sg * 0.012, sg * 0.075 * s), yt, yt + 0.026, -0.024, 0.024, { all: RIB }, {}));
    lid.box(-0.02, 0.02, yt, yt + 0.03, -0.026, 0.026, { all: RIB }, {});
    slots.push({ x, z, y, w, d, h, hb, ang, stackOn, body, lid, lidY: hb - 0.018, a: Math.atan2(x - TREE.x, z - TREE.z) });
  };
  BASE.forEach(([r, a, w, d, hh], i) => mkGift(TREE.x + Math.sin(a) * r, TREE.z + Math.cos(a) * r, yb, w, d, hh, rnd() * 1.4, i, i % 4, 2400 + i * 3));
  for (const bi of STACK) { const b = slots[bi]; mkGift(b.x + 0.03, b.z - 0.02, yb + b.h, b.w * 0.6, b.d * 0.6, b.h * 0.6, b.ang + 0.6, bi + 3, (bi + 1) % 4, 2500 + bi, bi); }
  // 出场的先后：落地的按离“正前方”多近排，摞的最后
  const ad = (a) => Math.abs(Math.atan2(Math.sin(a - FRONT), Math.cos(a - FRONT)));
  const order = [...Array(16).keys()].sort((p, q) => ad(slots[p].a) - ad(slots[q].a)).concat([...Array(8).keys()].map((i) => 16 + i));
  return { slots, order, models: paintSurprises(k, atlas) };
}

// ---- 五个彩蛋的小模型（都在自己的坐标里：底面中心 = 原点，脸朝 +z）----
function paintSurprises(k, atlas) {
  const { tex, flat, sphere } = k, M = {};
  const geo = () => new Geo(atlas);
  // 1. 小熊：坐着，棕色绒毛，浅色肚皮和嘴套，黑眼睛黑鼻头，脖子上一个红领结
  { const g = geo(), FUR = tex("bearFur", () => fluff(24, 12, [150, 98, 58], 7201), 1), LT = tex("bearLt", () => fluff(12, 8, [222, 186, 140], 7203, 0.9), 0.8), EYE = flat("bearEye", [16, 12, 14], 0.15, 0.1), RED = tex("bearBow", () => { const S = new Surf(8, 4, [196, 24, 40], 0.5); S.rect(0, 0, 8, 1, [236, 90, 100]); return S; }, 0.5);
    sphere(g, 0, 0.075, 0, 0.066, 0.072, 0.058, FUR, 12, 8);
    sphere(g, 0, 0.068, 0.032, 0.042, 0.046, 0.03, LT, 10, 6);
    sphere(g, 0, 0.168, 0.004, 0.057, 0.052, 0.052, FUR, 12, 8);
    for (const s of [-1, 1]) { sphere(g, s * 0.042, 0.212, -0.004, 0.021, 0.021, 0.014, FUR, 8, 5); sphere(g, s * 0.042, 0.212, 0.006, 0.012, 0.012, 0.008, LT, 6, 4);
      sphere(g, s * 0.064, 0.088, 0.014, 0.022, 0.036, 0.022, FUR, 8, 5);
      sphere(g, s * 0.034, 0.026, 0.044, 0.025, 0.022, 0.036, FUR, 8, 5); sphere(g, s * 0.034, 0.026, 0.078, 0.016, 0.016, 0.006, LT, 6, 4);
      sphere(g, s * 0.02, 0.178, 0.049, 0.0075, 0.009, 0.006, EYE, 6, 4); }
    sphere(g, 0, 0.152, 0.048, 0.024, 0.018, 0.018, LT, 8, 5); sphere(g, 0, 0.16, 0.066, 0.009, 0.007, 0.006, EYE, 6, 4);
    for (const s of [-1, 1]) g.at(0, 0.118, 0.054, 0, 0, s * 0.4, () => g.box(Math.min(0, s * 0.03), Math.max(0, s * 0.03), 0.108, 0.128, 0.046, 0.06, { all: RED }, {}));
    g.box(-0.008, 0.008, 0.11, 0.126, 0.048, 0.064, { all: RED }, {});
    M.bear = [g]; }
  // 2. 爱心气球：鼓起来的心形（心形轮廓往里“吹胀”成一个枕头），亮面红，底下一个小结和一根细绳
  { const g = geo(), RED = tex("heartRed", () => { const S = new Surf(32, 16, [214, 22, 44], 0.14, 0.05); S.each(0, 0, 32, 16, (x, y, i) => { S.c[i * 3] *= 1.08 - y * 0.02; }); return S; }, 0.2), STR = flat("string", [236, 232, 224], 0.9);
    const hx = (t) => 16 * Math.pow(Math.sin(t), 3) / 16 * 0.055, hy = (t) => (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16 * 0.055;
    const cy = 0.46, NU = 28, NV = 8, P = (i, j) => { const t = i / NU * Math.PI * 2, f = j / NV * Math.PI, s = Math.sin(f); return [hx(t) * s, cy + hy(t) * s + 0.006 * (1 - s), Math.cos(f) * 0.034 * (0.6 + 0.4 * s)]; };
    const N = (i, j) => { const a = P(i, j), b = P(i + 0.01, j), c = P(i, Math.min(NV, j + 0.01)), d = P(i, Math.max(0, j - 0.01)), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - d[0], c[1] - d[1], c[2] - d[2]]; let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n) || 1; n = n.map((q) => q / l); const o = [a[0], a[1] - cy, a[2]]; if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0) n = n.map((q) => -q); return n; };
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const p = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)]; g.quad(p[0], p[1], p[2], p[3], sub(RED, RED.w * i / NU, RED.h * j / NV, RED.w / NU, RED.h / NV), { n: [N(i, j), N(i + 1, j), N(i + 1, j + 1), N(i, j + 1)] }); }
    const yb = cy + hy(Math.PI) - 0.004; g.cyl(0, 0, yb - 0.014, yb + 0.004, 0.005, 0.009, 6, RED, null);
    void STR;
    M.balloon = [g]; M.balloonTop = yb; }
  // 3. 小火车头：红锅炉（横着的圆柱）、黑烟囱、红驾驶室黑顶、金色的边、三对黑轮子（金轮毂）、前面一个排障器
  { const g = geo(), RED = flat("trainRed", [200, 30, 36], 0.35, 0.2), BLK = flat("trainBlk", [30, 30, 36], 0.4, 0.4), GLD = flat("trainGld", [224, 180, 70], 0.25, 0.9), WIN = flat("trainWin", [250, 214, 140], 0.3, 0, 0.02);
    g.box(-0.04, 0.04, 0.02, 0.034, -0.085, 0.07, { all: BLK }, {});
    g.at(0, 0.072, 0, 0, Math.PI / 2, 0, () => { g.cyl(0, 0.072, -0.07, 0.04, 0.036, 0.036, 12, RED, RED); g.cyl(0, 0.072, -0.074, -0.07, 0.038, 0.038, 12, GLD, BLK); g.cyl(0, 0.072, 0.0, 0.006, 0.038, 0.038, 12, GLD, null); });
    g.cyl(0, 0.048, 0.106, 0.15, 0.012, 0.018, 8, BLK, BLK); g.cyl(0, 0.048, 0.148, 0.156, 0.02, 0.02, 8, GLD, BLK);
    g.box(-0.042, 0.042, 0.034, 0.122, -0.085, -0.035, { all: RED, s: RED }, {}); g.box(-0.048, 0.048, 0.122, 0.134, -0.092, -0.03, { all: BLK }, { bevel: 0.004 });
    for (const s of [-1, 1]) g.box(s * 0.042 - 0.001, s * 0.042 + 0.001, 0.084, 0.108, -0.074, -0.048, { all: WIN }, {});
    for (const zz of [-0.06, -0.01, 0.04]) for (const s of [-1, 1]) g.at(s * 0.044, 0.026, zz, 0, 0, Math.PI / 2, () => { g.cyl(s * 0.044, zz, 0.026 - 0.006, 0.026 + 0.006, 0.024, 0.024, 10, BLK, GLD); });
    g.at(0, 0.03, 0.08, 0, -0.5, 0, () => g.box(-0.036, 0.036, 0.016, 0.04, 0.072, 0.082, { all: GLD }, {}));
    M.train = [g]; }
  // 4. 戒指：红丝绒小盒（盒盖单独一块，往后翻开），里面白缎垫上立着一枚金戒指，顶上一颗钻（白、光滑、带一点自发光：闪光另外打）
  { const g = geo(), lidG = geo(), VEL = tex("ringVel", () => { const S = new Surf(12, 8, [150, 14, 34], 0.8); S.each(0, 0, 12, 8, (x, y, i) => { const g2 = hash2(x, y, 7301); S.c.set([150 * (0.9 + g2 * 0.2), 14, 34 * (0.9 + g2 * 0.2)], i * 3); }); S.rect(0, 0, 12, 1, [214, 170, 80], { me: 1, ro: 0.3 }); return S; }, 0.6);
    const SAT = flat("satin", [246, 240, 236], 0.3), GLD = flat("ringGld", [236, 196, 90], 0.16, 1), DIA = tex("dia", () => { const S = new Surf(8, 8, [236, 244, 255], 0.04, 0.6); S.emit(0, 0, 8, 8, [60, 70, 90]); S.px(2, 2, [255, 255, 255], { e: [200, 210, 240] }); return S; }, 0.2);
    g.box(-0.04, 0.04, 0, 0.042, -0.035, 0.035, { all: VEL, top: SAT }, { bevel: 0.006 });
    const ry = 0.07, R0 = 0.02, r0 = 0.0045, NU = 16, NV = 6, TP = (i, j) => { const u = i / NU * Math.PI * 2, v = j / NV * Math.PI * 2, rr = R0 + r0 * Math.cos(v); return [Math.sin(u) * rr, ry + Math.cos(u) * rr, Math.sin(v) * r0]; };
    const TN = (i, j) => { const u = i / NU * Math.PI * 2, v = j / NV * Math.PI * 2; return [Math.sin(u) * Math.cos(v), Math.cos(u) * Math.cos(v), Math.sin(v)]; };
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) g.quad(TP(i, j), TP(i + 1, j), TP(i + 1, j + 1), TP(i, j + 1), GLD, { n: [TN(i, j), TN(i + 1, j), TN(i + 1, j + 1), TN(i, j + 1)] });
    g.cyl(0, 0, ry + R0 + 0.002, ry + R0 + 0.012, 0.006, 0.011, 8, DIA, null); g.cyl(0, 0, ry + R0 + 0.012, ry + R0 + 0.018, 0.011, 0.007, 8, DIA, DIA);
    // 盒盖：铰链在盒子后沿（z = -0.035, y = 0.042），几何以铰链为原点
    lidG.box(-0.041, 0.041, 0, 0.026, 0, 0.071, { all: VEL, bottom: SAT }, { bevel: 0.008 });
    M.ring = [g, lidG]; M.ringDia = [0, ry + R0 + 0.014, 0]; }
  // 5. 小企鹅：黑身子白肚皮（贴图的正前方那一截是白的）、白脸两只黑眼睛、橙色的嘴和脚、两只小翅膀、一条红围巾
  { const g = geo(), BODY = tex("pengBody", () => { const S = new Surf(32, 16, [34, 38, 52], 0.5); S.each(0, 0, 32, 16, (x, y, i) => { const u = (x + 0.5) / 32, du = Math.min(u, 1 - u), v = (y + 0.5) / 16; if (du < 0.17 * Math.sin(Math.min(1, v * 1.2) * Math.PI) + 0.02 && v > 0.12) S.c.set([238, 238, 234], i * 3); S.c[i * 3] *= 0.94 + hash2(x, y, 7401) * 0.1; }); return S; }, 0.5);
    const HEAD = tex("pengHead", () => { const S = new Surf(24, 12, [34, 38, 52], 0.45); S.each(0, 0, 24, 12, (x, y, i) => { const u = (x + 0.5) / 24, du = Math.min(u, 1 - u), v = (y + 0.5) / 12; if (du < 0.13 && v > 0.35 && v < 0.85) S.c.set([238, 238, 234], i * 3); }); return S; }, 0.5);
    const ORG = flat("pengOrg", [238, 150, 40], 0.5), EYE = flat("pengEye", [14, 14, 18], 0.12, 0.1), SCF = flat("pengScarf", [200, 30, 40], 0.85), FL = flat("pengFl", [30, 34, 46], 0.5);
    sphere(g, 0, 0.07, 0, 0.058, 0.07, 0.052, BODY, 16, 8); sphere(g, 0, 0.158, 0.004, 0.044, 0.04, 0.042, HEAD, 12, 7);
    for (const s of [-1, 1]) { sphere(g, s * 0.016, 0.164, 0.038, 0.007, 0.008, 0.005, EYE, 6, 4); g.at(s * 0.058, 0.09, 0, 0, 0, s * 0.35, () => sphere(g, s * 0.058, 0.07, 0, 0.012, 0.042, 0.026, FL, 6, 5));
      g.box(s * 0.022 - 0.016, s * 0.022 + 0.016, 0, 0.01, 0.0, 0.05, { all: ORG }, { bevel: 0.004 }); }
    g.at(0, 0.148, 0.04, 0, Math.PI / 2, 0, () => g.cyl(0, 0.148, 0.03, 0.058, 0.009, 0.001, 6, ORG, null));
    g.cyl(0, 0, 0.112, 0.128, 0.05, 0.046, 14, SCF, null); g.box(0.012, 0.03, 0.06, 0.12, 0.04, 0.052, { all: SCF }, {});
    M.penguin = [g]; }
  return M;
}

// ================= 运行时 =================
const outBack = (u, s = 1.7) => { const v = u - 1; return 1 + (s + 1) * v * v * v + s * v * v; };
const ease = (u) => u * u * (3 - 2 * u);
const CONF = [[1, 0.18, 0.2], [1, 0.8, 0.25], [0.25, 0.85, 0.4], [0.3, 0.5, 1], [1, 1, 1], [1, 0.45, 0.75]];

export function makeGifts(world, data, fx) {
  const mat = world.matWorld, glowMat = world.treeGlow.material, TREE = world.TREE, root = new THREE.Group();
  world.scene.add(root);
  const geos = new Map(), G = (g) => { let b = geos.get(g); if (!b) geos.set(g, b = g.build()); return b; };
  const mesh = (g, glow = true) => { const m = new THREE.Mesh(G(g), mat); m.castShadow = true; m.frustumCulled = false; if (glow) { const gl = new THREE.Mesh(m.geometry, glowMat); gl.frustumCulled = false; gl.renderOrder = 2; gl.castShadow = false; m.add(gl); } return m; };
  const M = data.models;
  const gifts = data.slots.map((s, i) => {
    const grp = new THREE.Group(), body = mesh(s.body), lid = mesh(s.lid);
    grp.position.set(s.x, s.y, s.z); grp.rotation.y = s.ang; grp.add(body); root.add(grp); root.add(lid);
    const g = { i, s, grp, body, lid, state: "closed", t: 0, shown: false, home: [s.x, s.y, s.z], moved: null, egg: null, eggM: null, lidP: new THREE.Vector3(), lidV: new THREE.Vector3(), lidR: new THREE.Euler(), lidW: [0, 0, 0], lidRest: false };
    placeLid(g); return g;
  });
  function placeLid(g) { g.grp.updateMatrixWorld(true); const p = new THREE.Vector3(0, g.s.lidY, 0).applyMatrix4(g.grp.matrixWorld); g.lid.position.copy(p); g.lid.rotation.set(0, g.grp.rotation.y, 0); g.lidP.copy(p); g.lidR.set(0, g.grp.rotation.y, 0); }
  const vis = (g, v) => { g.grp.visible = v; g.lid.visible = v; if (g.eggM) for (const m of g.eggM) m.visible = v && !!g.egg; };
  // 摞在上面的那个：底下那个被拆的时候，先蹦到外面一点的雪地上
  const above = (g) => gifts.find((q) => q.s.stackOn === g.i && q.shown);
  let n = 0, cfgRef = null, card = null, introOn = false;
  const api = {
    root, gifts,
    setCount(k) { n = Math.max(0, Math.min(gifts.length, k)); const on = new Set(data.order.slice(0, n));
      for (const g of gifts) { const v = on.has(g.i) && (g.s.stackOn < 0 || on.has(g.s.stackOn)); if (!v && g.shown) reset(g); g.shown = v; vis(g, v); } },
    setCfg(c) { cfgRef = c; },
    // 射线 → 点中哪个礼物（-1：没点中）
    pick(ray) { let best = -1, bd = 1e9; const inv = new THREE.Matrix4(), r = new THREE.Ray(), bx = new THREE.Box3();
      for (const g of gifts) { if (!g.shown) continue; inv.copy(g.grp.matrixWorld).invert(); r.copy(ray).applyMatrix4(inv); const s = g.s, top = g.state === "closed" ? s.h + 0.03 : s.hb;
        bx.min.set(-s.w / 2 - 0.01, 0, -s.d / 2 - 0.01); bx.max.set(s.w / 2 + 0.01, top, s.d / 2 + 0.01); const hit = r.intersectBox(bx, new THREE.Vector3()); if (hit) { const d = hit.applyMatrix4(g.grp.matrixWorld).distanceTo(ray.origin); if (d < bd) { bd = d; best = g.i; } } }
      return best; },
    click(i) { const g = gifts[i]; if (!g) return; if (g.state === "closed") open(g); else if (g.state === "open") wrap(g); },
    openAll() { let d = 0; for (const i of data.order) { const g = gifts[i]; if (g.shown && g.state === "closed") { g.delay = d; open(g); g.cardShown = d > 0; d += 0.12; } } },      // 一起拆：只有最前面那个弹卡片
    wrapAll() { for (const g of gifts) if (g.state === "open" || g.state === "opening") wrap(g); },
    setCard(c) { card = c; },
    // 入场动画：u = 0..1，礼物按出场先后一个个从 0.5 格高落下来、落地压一下（开播时全部包好、摞着的回原位）
    introPose(u) {
      if (u <= 0 && !introOn) { introOn = true; for (const g of gifts) if (g.state !== "closed" || g.moved) reset(g); }
      const list = data.order.map((i) => gifts[i]).filter((g) => g.shown), n = list.length;
      list.forEach((g, k) => { const u0 = n > 1 ? k / n * 0.7 : 0, v = Math.max(0, Math.min(1, (u - u0) / 0.3)), drop = (1 - v * v) * 0.5, sq = v >= 1 ? 1 : 1 - 0.12 * Math.sin(Math.PI * Math.min(1, v * 1.4));
        vis(g, v > 0); g.grp.position.set(g.home[0], g.home[1] + drop, g.home[2]); g.grp.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq)); placeLid(g); });
      if (u >= 1) { introOn = false; for (const g of list) { g.grp.scale.setScalar(1); g.grp.position.set(...g.home); placeLid(g); vis(g, true); } }
    },
    update, eggAnchors: () => gifts.filter((g) => g.egg && g.state !== "closed").map((g) => g),
  };
  function reset(g) { g.state = "closed"; g.t = 0; g.egg = null; g.eggA = undefined; if (g.string) g.string.line.visible = false; g.launched = false; g.moved = null; g.home = [g.s.x, g.s.y, g.s.z]; g.trainA = null; if (card) card.hide(g); if (g.eggM) for (const m of g.eggM) m.visible = false; g.grp.position.set(...g.home); g.grp.rotation.set(0, g.s.ang, 0); g.grp.scale.setScalar(1); placeLid(g); }
  function open(g) {
    const up = above(g); if (up && !up.moved) hop(up, g);
    const want = cfgRef && cfgRef.gifts.egg !== "random" ? cfgRef.gifts.egg : SURPRISES[(g.i * 7 + Math.floor(Math.random() * 5)) % 5];
    g.egg = want; g.state = "opening"; g.t = -(g.delay || 0); g.delay = 0; g.lidRest = false; g.cardShown = false; g.launched = false; g.trainA = null;
    if (want === "balloon" && !g.string) g.string = makeString();
    if (!g.eggM || g.eggKind !== want) { if (g.eggM) for (const m of g.eggM) root.remove(m); g.eggM = M[want].map((q) => { const m = mesh(q, false); m.visible = false; root.add(m); return m; }); g.eggKind = want; }
  }
  function wrap(g) { if (g.state === "closed") return; g.state = "closing"; g.t = 0; g.from = g.lid.position.clone(); g.fromR = g.lid.rotation.clone(); if (card) card.hide(g); }
  // 摞着的小盒子蹦到外面：沿离开树的方向挪 0.38 格，落到石台的雪上
  function hop(up, base) { const a = Math.atan2(up.s.x - TREE.x, up.s.z - TREE.z), r = Math.hypot(up.s.x - TREE.x, up.s.z - TREE.z) + 0.4; up.moved = { t: 0, from: up.grp.position.clone(), to: new THREE.Vector3(TREE.x + Math.sin(a + 0.15) * r, TREE.bedY + 0.02, TREE.z + Math.cos(a + 0.15) * r) }; void base; }
  const tmp = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const strCol = world.toHDR(0xd8d2c4);
  function makeString() { const geo = new THREE.BufferGeometry(), P = new Float32Array(6); geo.setAttribute("position", new THREE.BufferAttribute(P, 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(strCol.x * 0.5, strCol.y * 0.5, strCol.z * 0.5) })); line.frustumCulled = false; line.visible = false; root.add(line);
    return { line, set(ax, ay, az, bx, by, bz) { P.set([ax, ay, az, bx, by, bz]); geo.attributes.position.needsUpdate = true; } }; }
  function update(dt, t) {
    for (const g of gifts) {
      if (!g.shown) continue;
      if (g.moved && g.moved.t < 1) { const m = g.moved; m.t = Math.min(1, m.t + dt / 0.55); const u = ease(m.t); g.grp.position.lerpVectors(m.from, m.to, u); g.grp.position.y += Math.sin(Math.PI * m.t) * 0.3; g.home = [m.to.x, m.to.y, m.to.z]; if (g.state === "closed") placeLid(g); }
      if (g.state === "closed") continue;
      g.t += dt; const s = g.s, T0 = 0.38;
      // 抖两下（盒子绕底面晃、压扁一点）
      if (g.state === "opening" && g.t < T0) { const u = Math.max(0, g.t) / T0, w = Math.sin(u * Math.PI * 4) * (1 - u) * 0.09; g.grp.rotation.set(w * 0.6, s.ang, w); g.grp.scale.set(1 + Math.sin(u * Math.PI * 2) * 0.04, 1 - Math.sin(u * Math.PI * 2) * 0.06, 1); placeLid(g); continue; }
      if (g.state === "opening" && !g.launched) { g.launched = true; g.grp.rotation.set(0, s.ang, 0); g.grp.scale.setScalar(1);
        // 盒盖：往上崩，往离开树的那一边飞，翻着
        const a = s.a + (Math.random() - 0.5) * 0.9; g.lidV.set(Math.sin(a) * (0.9 + Math.random() * 0.4), 2.3 + Math.random() * 0.5, Math.cos(a) * (0.9 + Math.random() * 0.4)); g.lidW = [(Math.random() - 0.5) * 9, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 9];
        const top = [g.grp.position.x, g.grp.position.y + s.h, g.grp.position.z];
        fx.conf.emit(top, 70, { cols: CONF, spd: 1.5, up: 1.5, life: 3.2, size: 1.1, ground: groundAt(top[0], top[2]) + 0.01 });
        fx.spark.emit(top, 40, { cols: [[3, 2.2, 0.9], [3, 2.6, 1.6]], spd: 1.2, up: 1.1, life: 1.4, size: 1.4, kind: 1, ground: -9 });
      }
      // 盒盖：抛物线 + 翻转，落地弹一下就躺平
      if (!g.lidRest && g.state === "opening") { const L = g.lid, gy = groundAt(L.position.x, L.position.z) + 0.006;
        g.lidV.y -= 7.5 * dt; L.position.addScaledVector(g.lidV, dt); L.rotation.x += g.lidW[0] * dt; L.rotation.y += g.lidW[1] * dt; L.rotation.z += g.lidW[2] * dt;
        if (L.position.y < gy) { L.position.y = gy; if (g.lidV.y < -0.6) { g.lidV.y *= -0.28; g.lidV.x *= 0.5; g.lidV.z *= 0.5; g.lidW = g.lidW.map((w) => w * 0.3); } else { g.lidRest = true; g.restR = L.rotation.clone(); } } }
      if (g.lidRest && g.state === "opening") { const L = g.lid, k = Math.min(1, dt * 8); L.rotation.x += (Math.round(L.rotation.x / Math.PI) * Math.PI - L.rotation.x) * k; L.rotation.z += (0 - L.rotation.z) * k; if (Math.abs(Math.round(L.rotation.x / Math.PI)) % 2) L.position.y += ((groundAt(L.position.x, L.position.z) + (s.h - s.hb) + 0.02) - L.position.y) * k; }
      // 彩蛋冒出来
      const ue = Math.max(0, Math.min(1, (g.t - T0 - 0.1) / 0.6)), grow = g.state === "closing" ? Math.max(0, 1 - g.t / 0.35) : (ue <= 0 ? 0 : outBack(ue, 2));
      if (g.eggM) { const show = grow > 0.002; for (const m of g.eggM) m.visible = show; if (show) eggPose(g, t, grow, ue, dt); }
      if (g.state === "opening" && ue >= 1) { g.state = "open"; }
      if (card && !g.cardShown && g.t > 1.55 && g.state !== "closing") { g.cardShown = true; card.show(g, (cfgRef && cfgRef.gifts.note) || LINES[g.egg]); }
      // 包回去：彩蛋缩回盒子，盒盖沿弧线飞回来盖上
      if (g.state === "closing") { const u = Math.min(1, Math.max(0, (g.t - 0.2) / 0.5)), e2 = ease(u); g.grp.updateMatrixWorld(true); const dst = tmp.set(0, s.lidY, 0).applyMatrix4(g.grp.matrixWorld);
        g.lid.position.lerpVectors(g.from, dst, e2); g.lid.position.y += Math.sin(Math.PI * u) * 0.5; g.lid.rotation.set(g.fromR.x * (1 - e2), g.fromR.y + (s.ang - g.fromR.y) * e2, g.fromR.z * (1 - e2));
        if (u >= 1) { g.state = "closed"; g.launched = false; g.egg = null; g.eggA = undefined; g.trainA = null; if (g.string) g.string.line.visible = false; if (g.eggM) for (const m of g.eggM) m.visible = false; placeLid(g); fx.spark.emit([dst.x, dst.y + 0.05, dst.z], 12, { cols: [[2.5, 2, 1]], spd: 0.6, up: 0.6, life: 0.8, kind: 1, ground: -9 }); } }
    }
    void up;
  }
  const groundAt = (x, z) => Math.hypot(x - TREE.x, z - TREE.z) < 2.2 ? TREE.bedY + 0.02 : 0;
  // 彩蛋各自的样子。礼物都在最下面一层树枝底下：彩蛋先从盒子里冒出来，再一跳跳到树外面那圈石台的墙头上（那里看得见），
  // 小熊 / 企鹅坐 / 站在墙头、戒指浮在墙头上方慢慢转、小火车沿着墙头绕树跑圈、气球飘到树外面（细绳拴回盒子）。
  // k = 冒出来到几成（0..1，带回弹）；tl = 从冒出来开始过了几秒
  const WALL_R = 2.35, WALL_Y = 0.27, ES = 1.5, tmpV = new THREE.Vector3();      // ES：彩蛋比按玩具实际大小放大一点（默认镜头里才看得清）
  function eggPose(g, t, k, ue, dt) {
    const s = g.s, P = g.grp.position, top = P.y + s.hb, m0 = g.eggM[0], tl = Math.max(0, g.t - 0.48), face = Math.atan2(-world.camDir.x, -world.camDir.z);
    if (g.eggA === undefined || g.state === "opening" && tl < 0.05) g.eggA = s.a + (g.i % 3 - 1) * 0.06;
    const a = g.egg === "train" ? (g.trainA ?? (g.trainA = g.eggA)) : g.eggA, rOut = g.egg === "balloon" ? 2.55 : g.egg === "ring" ? 2.42 : WALL_R;
    const out = [TREE.x + Math.sin(a) * rOut, g.egg === "balloon" ? 1.05 : g.egg === "ring" ? WALL_Y + 0.2 : WALL_Y, TREE.z + Math.cos(a) * rOut];
    // 0..0.45 秒冒出盒子（升到盒顶上方一点）；0.45..1.05 秒弧线跳到墙头；之后待着
    const u1 = Math.min(1, tl / 0.45), u2 = ease(Math.min(1, Math.max(0, (tl - 0.45) / 0.6))), hopY = Math.sin(Math.PI * u2) * (g.egg === "balloon" ? 0.1 : 0.45);
    const from = [P.x, top + 0.12 * u1 - 0.06 * (1 - u1), P.z];
    const px = from[0] + (out[0] - from[0]) * u2, py = from[1] + (out[1] - from[1]) * u2 + hopY, pz = from[2] + (out[2] - from[2]) * u2, rest = u2 >= 1;
    const kk = k * ES; m0.scale.setScalar(Math.max(1e-3, kk));
    if (g.egg === "bear" || g.egg === "penguin") {
      m0.position.set(px, py + (rest && g.egg === "penguin" ? Math.abs(Math.sin(t * 3.2 + g.i)) * 0.012 : 0), pz);
      m0.rotation.set(0, face + Math.sin(t * 1.3 + g.i) * 0.15, (g.egg === "penguin" ? Math.sin(t * 6.4 + g.i) * 0.12 : Math.sin(t * 1.7 + g.i) * 0.05) * (rest ? 1 : 0.3));
    } else if (g.egg === "balloon") {
      m0.position.set(px + Math.sin(t * 0.9 + g.i) * 0.03 * u2, py + Math.sin(t * 1.3 + g.i) * 0.03 * u2 - 0.46 * kk, pz);      // 模型的心在 0.46 高：往下挪，让心落在 out 那一点
      m0.rotation.set(Math.sin(t * 1.1 + g.i) * 0.07, face + Math.sin(t * 0.7) * 0.25, Math.sin(t * 1.4 + g.i * 2) * 0.09);
      // 绳子：心底下那一点 → 盒子顶
      const sb = tmpV.set(0, M.balloonTop - 0.012, 0).multiplyScalar(kk).applyEuler(m0.rotation).add(m0.position); g.string.set(sb.x, sb.y, sb.z, P.x, top, P.z);
    } else if (g.egg === "ring") {
      m0.position.set(px, py + (rest ? Math.sin(t * 2 + g.i) * 0.012 : 0), pz); m0.rotation.set(0, face + Math.sin(t * 0.8 + g.i) * 0.5, 0);
      const lid = g.eggM[1]; lid.scale.setScalar(Math.max(1e-3, kk)); lid.rotation.copy(m0.rotation);
      lid.position.copy(tmpV.set(0, 0.042, -0.035).multiplyScalar(kk).applyEuler(m0.rotation).add(m0.position));
      lid.rotateX(-Math.min(1.9, Math.max(0, tl - 0.9) / 0.5 * 1.9));
      if (tl > 1.2 && Math.random() < dt * 9) { const d = tmpV.set(...M.ringDia).multiplyScalar(kk).applyEuler(m0.rotation).add(m0.position); fx.spark.emit([d.x, d.y, d.z], 1, { cols: [[4, 4, 5]], spd: 0.05, up: 0.02, life: 0.5, size: 2.2, kind: 1, ground: -9 }); }
    } else if (g.egg === "train") {      // 到了墙头就沿着墙头跑圈，烟囱冒白烟
      if (rest && g.state === "open") g.trainA += 0.42 * dt;
      m0.position.set(px, py, pz); m0.rotation.set(0, a + Math.PI / 2, 0);
      if (rest && Math.random() < dt * 6) { const c = tmpV.set(0, 0.16 * ES, 0.048 * ES).applyEuler(m0.rotation).add(m0.position); fx.conf.emit([c.x, c.y, c.z], 1, { cols: [[0.55, 0.58, 0.66]], spd: 0.05, up: 0.35, life: 1.2, size: 1.6, kind: 1, ground: -9 }); }
    }
    if (g.string) g.string.line.visible = g.egg === "balloon" && k > 0.01;
    g.cardAt = [m0.position.x, (g.egg === "balloon" ? m0.position.y + 0.55 : m0.position.y + 0.3), m0.position.z];
  }
  return api;
}
