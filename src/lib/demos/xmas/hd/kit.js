// 家具素材库：和具体哪张地图无关的“画材质”函数、逐件家具的建模（木箱、床、抽屉柜、凳子、桌子、水槽、灶台、书架、门、栏杆……）。
// 一层（props.js）和二楼（home2f.js）都从这里取；给别的地图做 HD 时先看这里有没有现成的。
// 约定：世界坐标 x = 列、z = 行（往南为正）、y = 高，单位“格”；贴图密度每格 T = 32 像素、最近邻；颜色写 sRGB 0-255。
import * as THREE from "three";
import { T, WALL_H, hash2, fbm, clamp, lerp, smooth, rng } from "./lib.js";
import { Surf, sub, pick, PAL, paintConcrete, paintPanel, paintCapMapGen } from "./tex.js";

// 用字符画盖一个小图标：rows 里的字符在 pal 里查颜色，"." 透明
export const stamp = (S, x, y, rows, pal, o) => rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const c = pal[row[i]]; if (c) S.px(x + i, y + j, c, o); } });
// 木板。o.v 竖着拼；o.pw 板宽；o.tone 整体深浅；o.warm 偏黄（原版的橙黄木色）
export function wood(w, h, seed, o = {}) {
  const S = new Surf(w, h), pw = o.pw || 6, v = !!o.v, tone = o.tone || 0, wm = o.warm || 0;
  S.each(0, 0, w, h, (x, y, i) => {
    const a = v ? x : y, b = v ? y : x, pl = Math.floor(a / pw), u = a - pl * pw;
    const col = pick(PAL.wood, 2.4 + tone + (hash2(pl, 7, seed) - 0.5) * 1.5 + (fbm(b / 8, pl * 3.1 + a / 2.2, 2, seed + 1) - 0.5) * 2.4 + (hash2(x, y, seed + 2) - 0.5) * 0.7);
    let k = 1, hh = 0; if (u === 0 && a > 0) { k = 0.6; hh = -1; } else if (u === 1) k = 1.07;
    S.c[i * 3] = col[0] * k * (1 + wm * 0.1); S.c[i * 3 + 1] = col[1] * k * (1 + wm * 0.04); S.c[i * 3 + 2] = col[2] * k * (1 - wm * 0.2); S.hh[i] = hh; S.ro[i] = 0.8;
  });
  return S;
}
// 漆面金属：色块起伏、边角掉漆露钢、锈点
export function metal(w, h, col, seed, o = {}) {
  const S = new Surf(w, h, col, o.ro === undefined ? 0.42 : o.ro, 0), chips = o.chips === undefined ? 1 : o.chips, rust = o.rust || 0;
  S.each(0, 0, w, h, (x, y, i) => {
    const g = hash2(x, y, seed), n = fbm(x / 7, y / 7, 3, seed + 1), k = 0.93 + 0.14 * n + (g - 0.5) * 0.05;
    S.c[i * 3] *= k; S.c[i * 3 + 1] *= k; S.c[i * 3 + 2] *= k;
    const e = Math.min(x, y, w - 1 - x, h - 1 - y), ch = fbm(x / 2.3, y / 2.3, 2, seed + 4);
    if (chips && e < 3 && ch > 0.7 - (2 - e) * 0.05 - chips * 0.04) { const v = 122 + g * 30; S.c[i * 3] = v; S.c[i * 3 + 1] = v; S.c[i * 3 + 2] = v + 4; S.me[i] = 0; S.ro[i] = 0.5; S.hh[i] = -0.3; }
    else if (rust && fbm(x / 4.5, y / 4.5, 3, seed + 6) > 0.78 - rust * 0.22) { const rc = pick(PAL.rust, 0.5 + g * 3); S.c[i * 3] = rc[0]; S.c[i * 3 + 1] = rc[1]; S.c[i * 3 + 2] = rc[2]; S.ro[i] = 0.9; }
  });
  return S;
}
// 裸钢（拉丝）
export function steel(w, h, seed, tone = 2.6, v = false) {
  const S = new Surf(w, h, [0, 0, 0], 0.4, 1);
  S.each(0, 0, w, h, (x, y, i) => { const col = pick(PAL.steel, tone + (hash2(v ? x : x >> 2, v ? y >> 2 : y, seed) - 0.5) * 1.3 + (fbm(x / 9, y / 9, 2, seed + 1) - 0.5) * 1.4); S.c[i * 3] = col[0]; S.c[i * 3 + 1] = col[1]; S.c[i * 3 + 2] = col[2]; S.ro[i] = 0.36 + hash2(x >> 2, y, seed + 2) * 0.16; });
  return S;
}
// 现浇水泥面（台子、台阶、车库屋面底色）
export function concTop(w, h, seed, tone = 3, cracks = true) {
  const S = new Surf(w, h);
  S.each(0, 0, w, h, (x, y, i) => { const g = hash2(x, y, seed), col = pick(PAL.conc, tone + (fbm(x / 26, y / 26, 4, seed + 1) - 0.5) * 3.2 + (g - 0.5) * 0.8); let k = 1, hh = g * 0.3; if (g > 0.986) { k = 0.8; hh = -0.5; } else if (g < 0.012) k = 1.06;
    S.c[i * 3] = col[0] * k; S.c[i * 3 + 1] = col[1] * k * 0.99; S.c[i * 3 + 2] = col[2] * k * 0.965; S.hh[i] = hh; S.ro[i] = 0.82; });
  const rnd = rng(seed + 5);
  for (let n = 0; cracks && n < Math.max(1, (w * h) / 5000); n++) { let x = Math.floor(rnd() * w), y = Math.floor(rnd() * h); const L = 14 + Math.floor(rnd() * 40), dx = rnd() < 0.5 ? 1 : -1;       // 发丝裂缝
    for (let s = 0; s < L; s++) { S.px(x, y, [70, 66, 60], { h: -1.2 }); const q = rnd(); if (q < 0.55) y++; else x += dx; if (q > 0.9) x += dx; } }
  return S;
}


// 木箱（原版 01：上半是箱顶的横板条，下半是打叉的正面）。先调 makeCrate 备好贴图，得到 crate(x0, x1, z0, z1, 高, 花色 0/1[, 选项])。
// 选项 o：open = 开着（没有箱盖，看得见里面是空的）；y0 = 放在多高的地方（默认地上）。
export function makeCrate(A, G, jit) {
  const plankF = [0, 1].map((v) => A(wood(28, 16, 510 + v, { pw: 5, tone: v * 0.4 + 0.9, warm: 1.3 }).cavity(0.1)));
  const plankT = [0, 1].map((v) => A(wood(28, 18, 520 + v, { pw: 6, tone: v * 0.4 + 1.1, warm: 1.3 }).cavity(0.1)));
  const side = A(wood(18, 16, 530, { pw: 5, tone: 0.6, warm: 1.3 }).bevel(0, 0, 18, 16, 1.1, 0.76));
  const batS = wood(32, 4, 531, { pw: 4, tone: -0.1, warm: 1.1 }); batS.bevel(0, 0, 32, 4, 1.2, 0.68); const bat = A(batS);                 // 横木条
  const batVS = wood(4, 32, 532, { v: true, pw: 4, tone: -0.1, warm: 1.1 }); batVS.bevel(0, 0, 4, 32, 1.2, 0.68); const batV = A(batVS);   // 竖木条
  let inner = null;
  const crate = (x0, x1, z0, z1, hgt, v, q) => {
    if (q) return crateX(x0, x1, z0, z1, hgt, v, q);
    const o = { tint: jit(0.1) }, t = 0.036, w = 0.078, e = 0.008;
    G.box(x0, x1, 0, hgt, z0, z1, { top: plankT[v], s: plankF[v], all: side }, o);
    G.box(x0 - e, x1 + e, hgt - w, hgt + 0.004, z1, z1 + t, { all: bat }, o); G.box(x0 - e, x1 + e, 0, w, z1, z1 + t, { all: bat }, o);                     // 正面上下横档
    G.box(x0 - e, x0 + w, w, hgt - w, z1, z1 + t, { all: batV }, o); G.box(x1 - w, x1 + e, w, hgt - w, z1, z1 + t, { all: batV }, o);                         // 正面左右立档
    const bx0 = x0 + w, bx1 = x1 - w, by0 = w, by1 = hgt - w, cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2, L = Math.hypot(bx1 - bx0, by1 - by0) + 0.02, ang = Math.atan2(by1 - by0, bx1 - bx0);
    for (const s of [1, -1]) G.at(cx, cy, z1, 0, 0, s * ang, () => G.box(cx - L / 2, cx + L / 2, cy - 0.03, cy + 0.03, z1, z1 + t * (s > 0 ? 0.6 : 0.8), { all: bat }, o));   // 两根斜撑打叉
    const th = 0.03;                                                                                                                                         // 箱顶：一圈边框 + 两根压条
    G.box(x0 - e, x1 + e, hgt, hgt + th, z0, z0 + w, { all: bat }, o); G.box(x0 - e, x1 + e, hgt, hgt + th, z1 - w + t, z1 + t, { all: bat }, o);
    G.box(x0 - e, x0 + w, hgt, hgt + th, z0 + w, z1 - w + t, { all: batV }, o); G.box(x1 - w, x1 + e, hgt, hgt + th, z0 + w, z1 - w + t, { all: batV }, o);
    for (const f of [1 / 3, 2 / 3]) { const xm = x0 + (x1 - x0) * f; G.box(xm - 0.03, xm + 0.03, hgt, hgt + th * 0.8, z0 + w, z1 - w + t, { all: batV }, o); }
  };
  // 带选项的木箱：q.G = 画进哪一批网格（会开合的箱子要单独一批），q.tint = 色调，q.open = 开着（箱盖掀起来靠在后沿上，里面是空的、黑的）
  const crateX = (x0, x1, z0, z1, hgt, v, q) => {
    const g = q.G || G, o = { tint: q.tint || [1, 1, 1] }, t = 0.036, w = 0.078, e = 0.008, th = 0.03;
    if (!inner) { const S = wood(16, 16, 533, { pw: 5, tone: -1.6 }); S.each(0, 0, 16, 16, (x, y, i) => { const k = 0.2 + 0.25 * (1 - y / 16); S.c[i * 3] *= k; S.c[i * 3 + 1] *= k; S.c[i * 3 + 2] *= k; S.ro[i] = 0.95; }); inner = A(S); }
    g.box(x0, x1, 0, hgt, z0, z1, q.open ? { s: plankF[v], all: side } : { top: plankT[v], s: plankF[v], all: side }, q.open ? { ...o, skip: ["top"] } : o);
    g.box(x0 - e, x1 + e, hgt - w, hgt + 0.004, z1, z1 + t, { all: bat }, o); g.box(x0 - e, x1 + e, 0, w, z1, z1 + t, { all: bat }, o);
    g.box(x0 - e, x0 + w, w, hgt - w, z1, z1 + t, { all: batV }, o); g.box(x1 - w, x1 + e, w, hgt - w, z1, z1 + t, { all: batV }, o);
    const bx0 = x0 + w, bx1 = x1 - w, by0 = w, by1 = hgt - w, cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2, L = Math.hypot(bx1 - bx0, by1 - by0) + 0.02, ang = Math.atan2(by1 - by0, bx1 - bx0);
    for (const s of [1, -1]) g.at(cx, cy, z1, 0, 0, s * ang, () => g.box(cx - L / 2, cx + L / 2, cy - 0.03, cy + 0.03, z1, z1 + t * (s > 0 ? 0.6 : 0.8), { all: bat }, o));
    // 箱口一圈边框（开着关着都有）
    g.box(x0 - e, x1 + e, hgt, hgt + th, z0, z0 + w, { all: bat }, o); g.box(x0 - e, x1 + e, hgt, hgt + th, z1 - w + t, z1 + t, { all: bat }, o);
    g.box(x0 - e, x0 + w, hgt, hgt + th, z0 + w, z1 - w + t, { all: batV }, o); g.box(x1 - w, x1 + e, hgt, hgt + th, z0 + w, z1 - w + t, { all: batV }, o);
    if (!q.open) { for (const f of [1 / 3, 2 / 3]) { const xm = x0 + (x1 - x0) * f; g.box(xm - 0.03, xm + 0.03, hgt, hgt + th * 0.8, z0 + w, z1 - w + t, { all: batV }, o); } return; }
    // 里面：四壁和箱底都是背光的深色木板
    const a = x0 + w * 0.6, b = x1 - w * 0.6, c = z0 + w * 0.6, d = z1 - w * 0.6, yb = 0.06, dk = { tint: [0.8, 0.8, 0.8] };
    g.quad([a, yb, c], [b, yb, c], [b, yb, d], [a, yb, d], inner, dk);
    g.quad([a, hgt, c], [b, hgt, c], [b, yb, c], [a, yb, c], inner, dk); g.quad([b, hgt, d], [a, hgt, d], [a, yb, d], [b, yb, d], inner, dk);
    g.quad([a, hgt, d], [a, hgt, c], [a, yb, c], [a, yb, d], inner, dk); g.quad([b, hgt, c], [b, hgt, d], [b, yb, d], [b, yb, c], inner, dk);
    // 箱盖：沿后沿掀起来，略往后仰着靠住
    const lz = z1 - z0 + t;
    g.at(0, hgt + th, z0, 0, -1.92, 0, () => { g.box(x0 - e, x1 + e, hgt + th, hgt + th + 0.03, z0, z0 + lz, { top: plankT[v], all: bat, bottom: plankT[v] }, o);
      for (const f of [1 / 3, 2 / 3]) { const xm = x0 + (x1 - x0) * f; g.box(xm - 0.03, xm + 0.03, hgt + th + 0.03, hgt + th + 0.054, z0 + 0.02, z0 + lz - 0.02, { all: batV }, o); } });
  };
  return crate;
}

// ======================= 以下：居家素材（二楼开始用，别的地图直接拿）=======================
// 织物：床单、被子、窗帘。o.weave 织纹深浅；o.fold 褶皱（写进高度 → 法线上有明暗），fx / fy = 褶的宽窄；o.stripe = [颜色, 周期, 宽]，o.v 竖条
export function fabric(w, h, col, seed, o = {}) {
  const S = new Surf(w, h, col, o.ro === undefined ? 0.94 : o.ro, 0), wv = o.weave === undefined ? 0.05 : o.weave, fold = o.fold || 0;
  S.each(0, 0, w, h, (x, y, i) => {
    const g = hash2(x, y, seed), n = fbm(x / 9, y / 9, 3, seed + 1), k = 1 + (((x + y) & 1) ? wv : -wv) + (n - 0.5) * 0.14 + (g - 0.5) * 0.05;
    let r = col[0], gg = col[1], b = col[2];
    if (o.stripe) { const [sc, per, sw] = o.stripe, u = (o.v ? x : y) % per; if (u < sw) { r = sc[0]; gg = sc[1]; b = sc[2]; } }
    S.c[i * 3] = r * k; S.c[i * 3 + 1] = gg * k; S.c[i * 3 + 2] = b * k;
    if (fold) S.hh[i] = (fbm(x / (o.fx || 7), y / (o.fy || 16), 3, seed + 5) - 0.5) * fold * 4;
  });
  return S;
}
// 上了漆的木器（原版家具那种橙黄色）：顺纹的深浅 + 边角磨掉漆露出木头。o.v 竖纹
export function lacquer(w, h, seed, col = [206, 152, 62], o = {}) {
  const S = new Surf(w, h, col, o.ro === undefined ? 0.5 : o.ro, 0), v = !!o.v;
  S.each(0, 0, w, h, (x, y, i) => {
    const a = v ? x : y, b = v ? y : x, g = hash2(x, y, seed), gr = fbm(b / 10, a / 1.7, 2, seed + 1), n = fbm(x / 11, y / 11, 3, seed + 2), k = 0.9 + 0.12 * gr + 0.1 * n + (g - 0.5) * 0.04;
    S.c[i * 3] *= k; S.c[i * 3 + 1] *= k; S.c[i * 3 + 2] *= k * 0.96;
    const e = Math.min(x, y, w - 1 - x, h - 1 - y), ch = fbm(x / 2.6, y / 2.6, 2, seed + 4);
    if (e < 2 && ch > 0.72 && w > 5 && h > 5) { S.c[i * 3] = 150 + g * 20; S.c[i * 3 + 1] = 112 + g * 16; S.c[i * 3 + 2] = 66 + g * 10; S.ro[i] = 0.8; }
  });
  return S;
}
// 镀锌波纹铁皮：顺坡的流痕、越往下沿越多的锈、上下两排钉头
export function tin(w, h, col, seed, rust = 0.6) {
  const S = new Surf(w, h, col, 0.5, 0.45);
  S.each(0, 0, w, h, (x, y, i) => {
    const g = hash2(x, y, seed), n = fbm(x / 9, y / 14, 3, seed + 1), st = fbm(x / 2.2, y / 26, 2, seed + 2), k = 0.86 + 0.2 * n + (st - 0.5) * 0.16 + (g - 0.5) * 0.06;
    let r = col[0] * k, gg = col[1] * k, b = col[2] * k, m = 0.45, ro = 0.42 + 0.2 * n;
    const th = 0.74 - rust * 0.12, ru = fbm(x / 6, y / 7, 3, seed + 3) + (y / h - 0.55) * 0.5 * rust;
    if (ru > th) { const rc = pick(PAL.rust, (ru - 0.6) * 9 + g * 1.5), a = Math.min(1, (ru - th) * 6 + 0.35); r += (rc[0] - r) * a; gg += (rc[1] - gg) * a; b += (rc[2] - b) * a; m = 0.1; ro = 0.9; }
    S.c[i * 3] = r; S.c[i * 3 + 1] = gg; S.c[i * 3 + 2] = b; S.me[i] = m; S.ro[i] = ro;
  });
  for (let x = 3; x < w; x += 6) for (const y of [2, h - 4]) { S.px(x, y, [70, 66, 62], { me: 1, ro: 0.4, h: 1 }); S.px(x, y + 1, null, { k: 0.75 }); }
  S.rect(0, 0, 1, h, null, { k: 0.6, h: -1 }); S.rect(0, h - 1, w, 1, null, { k: 0.7 });
  return S;
}
// 长条木地板（原版 30 号图块是“砖纹”：每格 4 行、隔行错开。这里照它的行距做成一条条窄木板，板长两格、每行错开的位置不一样，看着是木头不是砖）
// 画进 S 的一块区域。o.ramp 换色阶，o.len 板长（贴图像素）
// o.v：板子竖着铺（沿贴图的 y）—— 俯视角很低时，横着的细缝在画面上被压到不足 1 像素，断成锯齿；竖着铺缝是竖线，不被压扁
// o.ph：板宽（像素，默认 T / 4）；o.soft：缝浅一点（远看不再是一道道黑线）
export function paintParquet(S, x0, y0, w, h, seed, o = {}) {
  const PL = o.len || T * 2, PH = o.ph || T / 4, RAMP = o.ramp || [[124, 72, 36], [146, 88, 44], [166, 104, 54], [184, 120, 64], [202, 138, 78]], V = !!o.v, SD = o.soft ? [0.8, 0.776, 0.752] : [0.6, 0.58, 0.56], SB = o.soft ? [0.84, 0.815, 0.79] : [0.66, 0.64, 0.62];
  S.each(x0, y0, w, h, (qx, qy, i) => {
    const px = V ? qy : qx, py = V ? qx : qy;
    const row = Math.floor(py / PH), ox = Math.floor(hash2(row, 7, seed + 9) * 4) * (PL / 4) + ((row & 1) ? PL / 2 : 0), col = Math.floor((px + ox) / PL), u = (px + ox) - col * PL, v = py - row * PH;
    const pv = hash2(col, row, seed), g = hash2(px, py, seed + 1), gr = fbm(px / 11 + pv * 40, py / 1.3 + pv * 9, 3, seed + 2), gr2 = fbm(px / 3.5 + pv * 17, py / 0.9, 2, seed + 4);
    const tone = 1.5 + pv * 2.0 + (gr - 0.5) * 1.6 + (gr2 - 0.5) * 0.7 + (g - 0.5) * 0.3 + (hash2(col, row, seed + 3) > 0.93 ? -1.1 : 0);       // 每块板自己的深浅 + 顺纹的木纹；偶尔一块后换的深色板
    const c = pick(RAMP, tone); let r = c[0], gg = c[1], b = c[2], hgt = 0, ro = 0.36 + 0.14 * gr;
    if (v === 0) { r *= SD[0]; gg *= SD[1]; b *= SD[2]; hgt = -1.0; ro = 0.85; }                      // 板与板之间的长缝
    else if (u === 0) { r *= SB[0]; gg *= SB[1]; b *= SB[2]; hgt = -0.8; ro = 0.85; }                 // 板头的短缝
    else if (v === 1) { r *= 1.08; gg *= 1.08; b *= 1.06; }                                       // 板边一线高光
    else if (v === PH - 1) { r *= 0.93; gg *= 0.93; b *= 0.93; }
    if ((u === 2 || u === PL - 2) && (v === 2 || v === 5)) { r *= 0.62; gg *= 0.62; b *= 0.62; hgt = -0.5; }      // 板头两颗钉眼
    S.c[i * 3] = r; S.c[i * 3 + 1] = gg; S.c[i * 3 + 2] = b; S.hh[i] = hgt; S.ro[i] = ro; S.me[i] = 0;
  });
}
// 地毯：一圈三道边、里面菱格、两头流苏，织纹起伏。画在地板贴图上（不占高度，只是地面上的一块）
export function paintRug(S, x0, y0, w, h, seed, o = {}) {
  const base = o.col || [150, 62, 50], c2 = o.col2 || [214, 186, 128], c3 = o.col3 || [58, 74, 96], fr = o.fringe === false ? 0 : 3;
  S.each(x0, y0, w, h, (px, py, i) => {
    const u = px - x0, v = py - y0, eu = Math.min(u, w - 1 - u), ev = Math.min(v, h - 1 - v), g = hash2(px, py, seed), n = fbm(px / 9, py / 9, 3, seed + 1);
    let col;
    if (eu < fr) { if ((v & 1) === 0 || g < 0.15) return; col = c2; }
    else { const e = Math.min(eu - fr, ev);
      if (e < 2) col = c3; else if (e < 4) col = c2; else if (e < 5) col = c3;
      else { const a = (u + v) % 12, b = (u - v + 600) % 12; col = (a < 2 || b < 2) ? c2 : ((Math.floor(u / 6) + Math.floor(v / 6)) & 1 ? base : [base[0] * 0.86, base[1] * 0.86, base[2] * 0.9]); } }
    const k = (0.84 + 0.22 * n) * (((px + py) & 1) ? 1.04 : 0.96) * (1 - (o.fade || 0) * smooth(0.45, 0.8, fbm(px / 14, py / 14, 2, seed + 2)));
    S.c[i * 3] = col[0] * k; S.c[i * 3 + 1] = col[1] * k; S.c[i * 3 + 2] = col[2] * k; S.hh[i] = eu < fr ? 0.2 : 0.8 + (((px + py) & 1) ? 0.15 : 0); S.ro[i] = 0.96; S.me[i] = 0;
  });
}

// 墙：给一张“哪里是墙”的图，按 0.5 格的网格搭出墙顶（剖切面，一张整图）和各个朝向的墙面（室内 = 铆钉钢板，室外 = 素混凝土）。
// 和一层同一套做法（一层的墙是在 scene.js 里直接写的，没走这里）。B = { x0, z0, nx, nz }：网格范围（格数 × 2）。
// o：capSeed / seed 随机种子，leaves 墙顶落不落叶，outer(dir) → 室外墙面的 { moss, mud }。
export function* buildWalls(G, atlas, B, isWall, isIn, o = {}) {
  const H = WALL_H, BV = 0.04, half = 0.5, x0 = B.x0, z0 = B.z0;
  const CF = o.capFlag === undefined ? 1 : o.capFlag;      // 墙顶（剖切面）和墙面上沿那一条：1 = 按露天受光（默认）；地下的图（不见天）给 0 = 按环境光图受光
  const capR = atlas.add(yield* paintCapMapGen(x0, z0, B.nx * half, B.nz * half, isWall, o.capSeed || 331, o.leaves !== false, o.capStyle), 0.5);
  const capSub = (xa, za, xb, zb) => sub(capR, (xa - x0) * T, (za - z0) * T, (xb - xa) * T, (zb - za) * T);
  for (let j = 0; j < B.nz; j++) for (let i = 0; i < B.nx; i++) {
    const x = x0 + i * half, z = z0 + j * half; if (!isWall(x + 0.25, z + 0.25)) continue;
    const eW = !isWall(x - 0.25, z + 0.25), eE = !isWall(x + 0.75, z + 0.25), eN = !isWall(x + 0.25, z - 0.25), eS = !isWall(x + 0.25, z + 0.75);
    const xa = x + (eW ? BV : 0), xb = x + half - (eE ? BV : 0), za = z + (eN ? BV : 0), zb = z + half - (eS ? BV : 0);
    G.quad([xa, H, za], [xb, H, za], [xb, H, zb], [xa, H, zb], capSub(xa, za, xb, zb), { flag: CF });
  }
  yield;
  const runs = (dir) => {       // 某个朝向上露在外面的墙面，连成段；室内 / 室外分开
    const out = [], horiz = dir === "s" || dir === "n", N1 = horiz ? B.nz : B.nx, N2 = horiz ? B.nx : B.nz;
    for (let a = 0; a < N1; a++) { let st = -1, kind = 0;
      for (let b = 0; b <= N2; b++) {
        const x = horiz ? x0 + b * half : x0 + a * half, z = horiz ? z0 + a * half : z0 + b * half, cx = x + 0.25, cz = z + 0.25;
        const nx = cx + (dir === "e" ? half : dir === "w" ? -half : 0), nz = cz + (dir === "s" ? half : dir === "n" ? -half : 0);
        const ex = b < N2 && isWall(cx, cz) && !isWall(nx, nz), kd = ex ? (isIn(nx, nz) ? 1 : 2) : 0;
        if (kd !== kind) { if (kind) { const line = horiz ? z0 + a * half + 0.25 : x0 + a * half + 0.25, p0 = (horiz ? x0 + st * half : z0 + st * half) - 0.25, p1 = (horiz ? x0 + b * half : z0 + b * half) + 0.25;
            const w0 = horiz ? isWall(p0, line) : isWall(line, p0), w1 = horiz ? isWall(p1, line) : isWall(line, p1);       // 段的两头：外面是墙（凹角）就顶到头，不是墙（凸角）倒角收进去
            // o.maxRun：长墙按整格切成几段各画一张（板缝、混凝土的模板缝本来就落在整格线上，切开看不出来；画一大张要卡几十毫秒）。中间的切口不倒角
            const mr = o.maxRun ? o.maxRun * 2 : 1e9;
            for (let s0 = st; s0 < b; ) { let s1 = Math.min(b, s0 + mr); if (s1 < b) { const at0 = (horiz ? x0 : z0) + s1 * half; s1 = Math.max(s0 + 2, Math.round(at0) * 2 - Math.round((horiz ? x0 : z0) * 2)); s1 = Math.min(b, s1); }
              out.push({ a, b0: s0, b1: s1, kind, i0: s0 === st ? (w0 ? 0 : BV) : 0, i1: s1 === b ? (w1 ? 0 : BV) : 0 }); s0 = s1; } }
          st = b; kind = kd; }
      } }
    return out;
  };
  let seed = o.seed || 4400;
  const hpx = Math.round(H * T), bp = Math.max(1, Math.round(BV * T));
  const face = (R, TL, TR, BR, BL, cTL, cTR) => { G.quad(cTL, cTR, TR, TL, sub(R, 0, 0, R.w, bp), { flag: CF }); G.quad(TL, TR, BR, BL, sub(R, 0, bp, R.w, R.h - bp)); };
  // o.paint(kind, dir, xa, za, xb, zb, len, offset, hpx, seed)：某一段墙面换一种画法（返回 Surf；不管就返回空，照默认的钢板 / 混凝土画）
  const paintFace = (kind, len, off, dir, xa, za, xb, zb) => { const sd = seed++, S = o.paint && o.paint(kind, dir, xa, za, xb, zb, len, off, hpx, sd); return atlas.add(S || (kind === 1 ? paintPanel(len, hpx, sd, { offset: off }) : paintConcrete(len, hpx, sd, { offset: off, ...(o.outer ? o.outer(dir) : {}) }))); };
  for (const r of runs("s")) { const z = z0 + (r.a + 1) * half, xa = x0 + r.b0 * half, xb = x0 + r.b1 * half, R = paintFace(r.kind, xb - xa, xa, "s", xa, z, xb, z); face(R, [xa, H - BV, z], [xb, H - BV, z], [xb, 0, z], [xa, 0, z], [xa + r.i0, H, z - BV], [xb - r.i1, H, z - BV]); yield; }
  for (const r of runs("e")) { const x = x0 + (r.a + 1) * half, za = z0 + r.b0 * half, zb = z0 + r.b1 * half, R = paintFace(r.kind, zb - za, 64 - zb, "e", x, za, x, zb); face(R, [x, H - BV, zb], [x, H - BV, za], [x, 0, za], [x, 0, zb], [x - BV, H, zb - r.i1], [x - BV, H, za + r.i0]); yield; }
  for (const r of runs("w")) { const x = x0 + r.a * half, za = z0 + r.b0 * half, zb = z0 + r.b1 * half, R = paintFace(r.kind, zb - za, za, "w", x, za, x, zb); face(R, [x, H - BV, za], [x, H - BV, zb], [x, 0, zb], [x, 0, za], [x + BV, H, za + r.i0], [x + BV, H, zb - r.i1]); yield; }
  const plain = atlas.add(new Surf(8, 8, [120, 114, 104]));
  for (const r of runs("n")) { const z = z0 + r.a * half, xa = x0 + r.b0 * half, xb = x0 + r.b1 * half; face(sub(plain, 0, 0, 8, 8), [xb, H - BV, z], [xa, H - BV, z], [xa, 0, z], [xb, 0, z], [xb - r.i1, H, z + BV], [xa + r.i0, H, z + BV]); }
}

// 灯具周围的柔光：一批朝向镜头的叠加柔光片 [x, y, z, 宽, 高, 颜色, 强度]（世界坐标），被墙和家具正常遮挡
export function makeGlowMesh(U, glows, night) {      // night = 只在夜里亮的那一批（窗户里透出来的灯光）：亮度乘 uLampK
  const n = glows.length, pg = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", pg.attributes.position); g.setAttribute("uv", pg.attributes.uv); g.setIndex(pg.index);
  const P = new Float32Array(n * 3), S = new Float32Array(n * 2), C = new Float32Array(n * 4);
  glows.forEach((q, i) => { P.set([q[0], q[1], q[2]], i * 3); S.set([q[3], q[4]], i * 2); C.set([q[5][0] * q[6], q[5][1] * q[6], q[5][2] * q[6], i * 1.7], i * 4); });
  g.setAttribute("iPos", new THREE.InstancedBufferAttribute(P, 3)); g.setAttribute("iSize", new THREE.InstancedBufferAttribute(S, 2)); g.setAttribute("iCol", new THREE.InstancedBufferAttribute(C, 4)); g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "attribute vec3 iPos; attribute vec2 iSize; attribute vec4 iCol; uniform vec3 uCamR, uCamU; uniform float uTime; varying vec2 vUv; varying vec3 vCol; void main(){ vUv = uv; vCol = iCol.rgb * (.94 + .06 * sin(uTime * 6.3 + iCol.a) * sin(uTime * 2.1 + iCol.a * 3.)); vec3 p = iPos + uCamR * position.x * iSize.x + uCamU * position.y * iSize.y; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }",
    fragmentShader: night ? "uniform float uLampK; varying vec2 vUv; varying vec3 vCol; void main(){ vec2 q = abs(vUv * 2. - 1.); float a = pow(max(1. - max(q.x * q.x, q.y), 0.), 1.6) * uLampK; gl_FragColor = vec4(vCol * a, a); }" : "varying vec2 vUv; varying vec3 vCol; void main(){ float d = length(vUv * 2. - 1.), a = pow(max(1. - d, 0.), 2.4); gl_FragColor = vec4(vCol * a, a); }" }));
  m.frustumCulled = false; m.renderOrder = 4;
  return m;
}

// 家具工具箱。用法：const k = makeKit(G, atlas, 随机数种子, [ox, oy, oz])，然后 k.bed(列, 行)、k.drawers(列, 行)……
// 坐标都是“这一层自己的地图格”（x = 列，z = 行，y = 离这层楼面多高）；G 上已经套好这层楼在世界里的平移，
// 灯 / 光晕 / 占地（环境光图用）要的是世界坐标，由 k 自己加上 off，收在 k.lights / k.glows / k.solids 里。
// 摆放约定（和一层一样）：占一格的矮家具放在这一格的南半边 —— 顶面在画面上落在这一格的上半，正面落在下半；
// “高度 + 进深 ≤ 1”，才不会盖到北边那一格（那一格可能要站人）。
export function makeKit(G, atlas, seed, off = [0, 0, 0]) {
  const rnd = rng(seed), A = (S, bump) => atlas.add(S, bump), cache = new Map();
  const tex = (name, fn, bump) => { let r = cache.get(name); if (!r) cache.set(name, r = A(fn(), bump)); return r; };
  const jit = (a = 0.06) => { const v = 1 + (rnd() - 0.5) * 2 * a; return [v, v, v]; };
  const flat = (name, col, ro = 0.8, me = 0, n = 0.04) => tex(name, () => new Surf(8, 8, col, ro, me).grain(0, 0, 8, 8, n, 7));
  const lights = [], glows = [], solids = [], nglows = [];
  const light = (p, r, c, i, flicker, extra) => lights.push({ p: [p[0] + off[0], p[1] + off[1], p[2] + off[2]], r, c, i, flicker, ...(extra || {}) });
  const glow = (x, y, z, w, h, c, s) => glows.push([x + off[0], y + off[1], z + off[2], w, h, c, s]), nglow = (x, y, z, w, h, c, s) => nglows.push([x + off[0], y + off[1], z + off[2], w, h, c, s]);
  const solid = (x0, x1, z0, z1, v) => solids.push([x0 + off[0], x1 + off[0], z0 + off[2], z1 + off[2], v]);
  const DARK = flat("dark", [34, 32, 34], 0.7), PLAIN = flat("plain", [150, 146, 138], 0.9, 0, 0.05), STEELD = tex("steelD", () => steel(16, 16, 11, 1.2)), STEELL = tex("steelL", () => steel(16, 16, 12, 3.2));
  const k = { G, A, tex, flat, rnd, jit, lights, glows, nglows, solids, off, light, glow, nglow, solid, DARK, PLAIN, STEELD, STEELL };
  k.crate = makeCrate(A, G, jit);

  // ---- 床（原版 24 / 25：上格床头板 + 枕头，下格被子 + 床尾两道横栏）。占 c..c+1、r..r+2，床头朝北 ----
  // o.blanket 被面颜色、o.stripe 被面上两道色条的颜色、o.messy 被子没叠好（掀开一角）
  k.bed = (c, r, o = {}) => {
    const q = { tint: jit(0.05) }, x0 = c + 0.05, x1 = c + 0.95, z0 = r + 0.05, z1 = r + 1.95;
    const post = tex("bedPost", () => lacquer(5, 26, 901, [196, 140, 56], { v: true }).bevel(0, 0, 5, 26, 1.18, 0.7));
    const rail = tex("bedRail", () => lacquer(30, 4, 902, [200, 146, 60]).bevel(0, 0, 30, 4, 1.18, 0.7));
    const railV = tex("bedRailV", () => lacquer(4, 60, 903, [188, 134, 54], { v: true }).bevel(0, 0, 4, 60, 1.14, 0.74));
    const head = tex("bedHead", () => { const S = lacquer(26, 13, 904, [206, 152, 64]); for (let i = 1; i < 5; i++) S.rect(i * 5 + 1, 1, 1, 11, [140, 96, 40], { h: -1 }); return S.bevel(0, 0, 26, 13, 1.12, 0.76).cavity(0.1); });
    const sheet = tex("bedSheet", () => fabric(26, 56, [232, 226, 210], 905, { weave: 0.02, fold: 0.5, fx: 9, fy: 14 }).bevel(0, 0, 26, 56, 1.03, 0.9));
    const sheetS = tex("bedSheetS", () => fabric(56, 6, [214, 208, 192], 906, { weave: 0.02 }).bevel(0, 0, 56, 6, 1.04, 0.84));
    const pil = tex("bedPillow", () => { const S = fabric(18, 13, [244, 238, 222], 907, { weave: 0.015, fold: 0.9, fx: 6, fy: 5 }); S.each(0, 0, 18, 13, (x, y, i) => { const d = Math.hypot((x - 8.5) / 9, (y - 6) / 6.5), kk = 1.04 - d * d * 0.16; S.c[i * 3] *= kk; S.c[i * 3 + 1] *= kk; S.c[i * 3 + 2] *= kk; S.hh[i] += (1 - d * d) * 2.2; }); return S; }, 0.8);
    const pilS = tex("bedPillowS", () => fabric(18, 4, [222, 214, 196], 908, { weave: 0.015 }));
    const bcol = o.blanket || [222, 196, 150], scol = o.stripe || [176, 86, 60], key = bcol.join() + scol.join();
    const bl = tex("bedBlanket" + key, () => { const S = fabric(28, 40, bcol, 909 + bcol[0], { weave: 0.05, fold: 1.1, fx: 8, fy: 11 });
      S.each(0, 0, 28, 40, (x, y, i) => { if (hash2(x >> 1, y >> 1, 911) > 0.86) { S.c[i * 3] *= 0.84; S.c[i * 3 + 1] *= 0.8; S.c[i * 3 + 2] *= 0.72; } });      // 原版被面上的碎点：粗纺毛毯的杂色线头
      for (const y of [30, 34]) S.rect(0, y, 28, 2, scol, { a: 0.8 });
      S.rect(0, 0, 28, 5, [Math.min(255, bcol[0] * 1.08), Math.min(255, bcol[1] * 1.08), Math.min(255, bcol[2] * 1.1)]); S.rect(0, 5, 28, 1, null, { k: 0.72, h: -1 });      // 翻出来的被头
      return S.cavity(0.08); }, 0.8);
    const blS = tex("bedBlanketS" + key, () => { const S = fabric(40, 8, bcol.map((v) => v * 0.9), 912, { weave: 0.05, fold: 0.6, fx: 5, fy: 9 }); for (const x of [30, 34]) S.rect(x, 0, 2, 8, scol, { a: 0.8 }); S.rect(0, 7, 40, 1, null, { k: 0.8 }); return S; });
    // 四根床柱（床头两根高，床尾两根矮），柱顶一个小方帽
    for (const [px, pz, ph] of [[x0, z0, 0.8], [x1 - 0.07, z0, 0.8], [x0, z1 - 0.07, 0.52], [x1 - 0.07, z1 - 0.07, 0.52]]) {
      G.box(px, px + 0.07, 0, ph, pz, pz + 0.07, { all: post, top: sub(post, 0, 0, 5, 5) }, { ...q, bevel: 0.012 });
      G.box(px - 0.008, px + 0.078, ph, ph + 0.03, pz - 0.008, pz + 0.078, { all: sub(post, 0, 0, 5, 3), bottom: sub(post, 0, 0, 5, 3) }, { ...q, bevel: 0.01 }); }
    // 床头板 + 上横档；床尾两道横档
    G.box(x0 + 0.07, x1 - 0.07, 0.3, 0.72, z0 + 0.015, z0 + 0.055, { all: head }, q);
    G.box(x0 + 0.07, x1 - 0.07, 0.72, 0.78, z0 + 0.005, z0 + 0.065, { all: rail, bottom: rail }, q);
    for (const [ya, yb] of [[0.2, 0.27], [0.4, 0.47]]) G.box(x0 + 0.07, x1 - 0.07, ya, yb, z1 - 0.055, z1 - 0.015, { all: rail, bottom: rail }, q);
    // 两根床帮
    for (const sx of [x0 + 0.01, x1 - 0.06]) G.box(sx, sx + 0.05, 0.17, 0.3, z0 + 0.07, z1 - 0.07, { all: railV, s: rail, n: rail, bottom: railV }, q);
    // 床垫（白床单）、枕头
    G.box(x0 + 0.06, x1 - 0.06, 0.22, 0.38, z0 + 0.065, z1 - 0.06, { top: sheet, all: sheetS, bottom: sheetS }, { bevel: 0.03 });
    G.box(c + 0.2, c + 0.8, 0.38, 0.475, z0 + 0.12, z0 + 0.52, { top: pil, all: pilS }, { bevel: 0.04 });
    // 被子：盖到胸口，两边垂下去一截
    const by0 = z0 + 0.6 + (o.messy ? 0.14 : 0), by1 = z1 - 0.075;
    G.box(x0 + 0.03, x1 - 0.03, 0.38, 0.435, by0, by1, { top: bl, all: blS }, { bevel: 0.025 });
    for (const sx of [x0 + 0.005, x1 - 0.035]) G.box(sx, sx + 0.03, 0.2, 0.42, by0 + 0.03, by1 - 0.02, { all: blS, bottom: blS }, {});
    if (o.messy) G.at(c + 0.7, 0.44, by0 + 0.1, 0.35, 0, 0.1, () => G.box(c + 0.46, c + 0.9, 0.435, 0.475, by0 - 0.08, by0 + 0.26, { top: sub(bl, 0, 0, 14, 10), all: blS, bottom: blS }, { bevel: 0.02 }));
    solid(c, c + 1, r, r + 2, 0.5);
  };

  // ---- 抽屉柜（原版 2D：上 4 成是黄色柜顶，下 6 成是带抽屉的柜面）。返回柜顶的位置，方便往上摆东西 ----
  k.drawers = (c, r) => {
    const q = { tint: jit(0.05) }, x0 = c + 0.03, x1 = c + 0.97, z0 = r + 0.6, z1 = r + 0.985, h = 0.58;
    const side = tex("drwSide", () => lacquer(13, 17, 921, [190, 136, 54]).bevel(0, 0, 13, 17, 1.1, 0.76));
    const front = tex("drwFront", () => { const S = lacquer(30, 17, 922, [168, 116, 46]); S.frame(0, 0, 30, 17, [112, 74, 30], { h: -0.6 }); S.rect(1, 8, 28, 1, [92, 60, 26], { h: -1.2 }); return S; });
    const top = tex("drwTop", () => { const S = lacquer(31, 13, 923, [226, 176, 76], { ro: 0.38 }); S.each(0, 0, 31, 13, (x, y, i) => { const w = fbm(x / 7, y / 7, 3, 924); if (w > 0.64) { const a = (w - 0.64) * 1.1; S.c[i * 3] *= 1 - a * 0.5; S.c[i * 3 + 1] *= 1 - a * 0.55; S.c[i * 3 + 2] *= 1 - a * 0.6; S.ro[i] = 0.6; } }); return S.bevel(0, 0, 31, 13, 1.12, 0.8); });
    const dw = tex("drwDrawer", () => lacquer(26, 6, 925, [236, 192, 100], { ro: 0.42 }).bevel(0, 0, 26, 6, 1.16, 0.74));
    const edge = tex("drwEdge", () => lacquer(31, 2, 926, [206, 156, 66]));
    G.box(x0 + 0.03, x1 - 0.03, 0, 0.05, z0 + 0.02, z1 - 0.03, { all: DARK }, {});
    G.box(x0, x1, 0.05, h - 0.035, z0, z1 - 0.012, { s: front, all: side }, { ...q, skip: ["top"] });
    G.box(x0 - 0.015, x1 + 0.015, h - 0.035, h, z0 - 0.01, z1 + 0.012, { top, all: edge, bottom: edge }, { ...q, bevel: 0.01 });
    for (const [ya, yb] of [[0.085, 0.275], [0.305, 0.5]]) {
      G.box(x0 + 0.06, x1 - 0.06, ya, yb, z1 - 0.012, z1 + 0.012, { s: dw, all: edge, bottom: edge }, { ...q, bevel: 0.01 });
      const ym = (ya + yb) / 2; G.box(c + 0.4, c + 0.6, ym - 0.016, ym + 0.016, z1 + 0.012, z1 + 0.04, { all: STEELD, bottom: STEELD }, { bevel: 0.006 }); }
    solid(c, c + 1, r + 0.5, r + 1, 0.6);
    return { top: h, x0, x1, z0, z1 };
  };

  // ---- 圆凳（原版 31：圆凳面 + 一圈凳腿）----
  k.stool = (c, r, o = {}) => {
    const cx = c + 0.5 + (o.dx || 0), cz = r + 0.58 + (o.dz || 0), q = { tint: jit(0.06) };      // 凳子这一格能站人（原版人物直接画在凳子上）：凳子整个放在人物立牌后面
    const seat = tex("stoolSeat", () => { const S = lacquer(18, 18, 931, [232, 180, 78], { ro: 0.4 }); S.each(0, 0, 18, 18, (x, y, i) => { const d = Math.hypot(x - 8.5, y - 8.5), kk = d > 7.4 ? 0.8 : 1 + 0.05 * Math.sin(d * 1.7); S.c[i * 3] *= kk; S.c[i * 3 + 1] *= kk; S.c[i * 3 + 2] *= kk; S.hh[i] = d > 7.4 ? -0.5 : 0; }); return S; });
    const rim = tex("stoolRim", () => lacquer(36, 3, 932, [196, 140, 56]));
    const leg = tex("stoolLeg", () => wood(4, 14, 933, { v: true, pw: 4, tone: -0.4, warm: 1 }).bevel(0, 0, 4, 14, 1.14, 0.72));
    for (const [dx, dz] of [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]]) G.box(cx + dx - 0.022, cx + dx + 0.022, 0, 0.38, cz + dz - 0.022, cz + dz + 0.022, { all: leg }, q);
    for (const [xa, xb, za, zb] of [[-0.16, 0.16, 0.14, 0.18], [-0.16, 0.16, -0.18, -0.14], [0.14, 0.18, -0.16, 0.16], [-0.18, -0.14, -0.16, 0.16]]) G.box(cx + xa, cx + xb, 0.13, 0.165, cz + za, cz + zb, { all: leg, bottom: leg }, q);
    G.cyl(cx, cz, 0.38, 0.43, 0.25, 0.26, 14, rim, seat, q);
    solid(cx - 0.25, cx + 0.25, cz - 0.25, cz + 0.25, 0.35);
  };

  // ---- 桌子（原版 65：黄木桌面，桌面底下是黑的）。返回桌面的位置 ----
  k.table = (c, r) => {
    const q = { tint: jit(0.04) }, x0 = c + 0.03, x1 = c + 0.97, z0 = r + 0.5, z1 = r + 0.985, yt = 0.5;
    const top = tex("tblTop", () => { const S = wood(30, 16, 941, { pw: 5, tone: 1.2, warm: 1.5 });
      S.each(0, 0, 30, 16, (x, y, i) => { S.c[i * 3] *= 1.08; S.c[i * 3 + 1] *= 1.04; S.ro[i] = 0.42; const st = fbm(x / 5, y / 5, 3, 942); if (st > 0.7) { const a = (st - 0.7) * 1.4; for (let kk = 0; kk < 3; kk++) S.c[i * 3 + kk] *= 1 - a; } });
      for (const [rx, ry] of [[8, 6], [21, 10]]) for (let a = 0; a < 16; a++) S.px(rx + Math.round(Math.cos(a / 16 * 6.283) * 2.6), ry + Math.round(Math.sin(a / 16 * 6.283) * 2.6), null, { k: 0.86 });      // 杯底留下的圈印
      return S.bevel(0, 0, 30, 16, 1.1, 0.8).cavity(0.1); });
    const edge = tex("tblEdge", () => wood(30, 3, 943, { pw: 3, tone: 0.5, warm: 1.3 }));
    const leg = tex("tblLeg", () => wood(4, 28, 944, { v: true, pw: 4, tone: 0.1, warm: 1.1 }).bevel(0, 0, 4, 28, 1.14, 0.72));
    const apron = tex("tblApron", () => wood(28, 4, 945, { pw: 4, tone: -0.5, warm: 1 }));
    G.box(x0, x1, yt - 0.05, yt, z0, z1, { top, all: edge, bottom: DARK }, { ...q, bevel: 0.012 });
    for (const [lx, lz] of [[x0 + 0.03, z0 + 0.03], [x1 - 0.09, z0 + 0.03], [x0 + 0.03, z1 - 0.09], [x1 - 0.09, z1 - 0.09]]) G.box(lx, lx + 0.06, 0, yt - 0.05, lz, lz + 0.06, { all: leg }, q);
    G.box(x0 + 0.09, x1 - 0.09, yt - 0.13, yt - 0.05, z1 - 0.08, z1 - 0.05, { all: apron, bottom: apron }, q); G.box(x0 + 0.09, x1 - 0.09, yt - 0.13, yt - 0.05, z0 + 0.05, z0 + 0.08, { all: apron, bottom: apron }, q);
    solid(c, c + 1, r + 0.45, r + 1, 0.5);
    return { top: yt, x0, x1, z0, z1 };
  };

  // ---- 厨房（原版 28 水槽 + 29 灶台：白台面，下面白柜门，每扇一个黑钮）。kinds 例：["sink", "stove"]，从第 c 列往东一格一个 ----
  k.kitchen = (c, r, kinds) => {
    const n = kinds.length, x0 = c + 0.02, x1 = c + n - 0.02, z0 = r + 0.5, z1 = r + 0.985, h = 0.5;
    const body = tex("kitBody", () => metal(14, 13, [226, 224, 216], 951, { ro: 0.4, chips: 1 }));
    const door = tex("kitDoor", () => metal(13, 11, [238, 236, 228], 952, { ro: 0.36, chips: 1, rust: 0.12 }).bevel(0, 0, 13, 11, 1.06, 0.82));
    const plinth = tex("kitPlinth", () => new Surf(16, 2, [196, 184, 160], 0.8).grain(0, 0, 16, 2, 0.05, 953));
    const ctop = tex("kitTopWhite", () => metal(16, 16, [240, 238, 232], 954, { ro: 0.3, chips: 0 }));
    const stl = tex("kitSteel", () => steel(16, 16, 955, 3.6)), stlD = tex("kitSteelD", () => steel(16, 16, 956, 1.6));
    const iron = tex("kitIron", () => new Surf(8, 8, [34, 34, 38], 0.6, 0.6).grain(0, 0, 8, 8, 0.12, 957)), knob = flat("kitKnob", [40, 40, 44], 0.4, 0.2);
    const plate = tex("kitPlate", () => { const S = new Surf(8, 8, [236, 234, 226], 0.25); S.disc(4, 4, 2.2, [214, 216, 220]); return S; });
    G.box(x0 + 0.03, x1 - 0.03, 0, 0.05, z0 + 0.03, z1 - 0.03, { all: plinth }, {});
    G.box(x0, x1, 0.05, h - 0.04, z0, z1 - 0.012, { all: body }, { skip: ["top"] });
    for (let i = 0; i < n; i++) {
      const u = c + i;
      for (const [da, db, kx] of [[0.05, 0.485, 0.42], [0.515, 0.95, 0.58]]) {
        G.box(u + da, u + db, 0.085, h - 0.075, z1 - 0.012, z1 + 0.01, { s: door, all: body, bottom: body }, { bevel: 0.008 });
        G.box(u + kx - 0.02, u + kx + 0.02, 0.27, 0.31, z1 + 0.01, z1 + 0.035, { all: knob, bottom: knob }, { bevel: 0.008 }); }
      if (kinds[i] === "sink") {
        // 不锈钢台面围着一个凹下去的水槽：四条边 + 槽底 + 槽壁
        const bx0 = u + 0.12, bx1 = u + 0.7, bz0 = z0 + 0.09, bz1 = z1 - 0.07, yb = h - 0.14, S3 = { top: stl, all: stl, bottom: stl };
        G.box(u, u + 1, h - 0.04, h, z0 - 0.005, bz0, S3, {}); G.box(u, u + 1, h - 0.04, h, bz1, z1 + 0.015, S3, {}); G.box(u, bx0, h - 0.04, h, bz0, bz1, S3, {}); G.box(bx1, u + 1, h - 0.04, h, bz0, bz1, S3, {});
        G.quad([bx0, yb, bz0], [bx1, yb, bz0], [bx1, yb, bz1], [bx0, yb, bz1], stlD);
        G.quad([bx0, h, bz0], [bx1, h, bz0], [bx1, yb, bz0], [bx0, yb, bz0], stlD); G.quad([bx1, h, bz1], [bx0, h, bz1], [bx0, yb, bz1], [bx1, yb, bz1], stlD);
        G.quad([bx0, h, bz1], [bx0, h, bz0], [bx0, yb, bz0], [bx0, yb, bz1], stlD); G.quad([bx1, h, bz0], [bx1, h, bz1], [bx1, yb, bz1], [bx1, yb, bz0], stlD);
        G.cyl((bx0 + bx1) / 2, (bz0 + bz1) / 2 + 0.03, yb, yb + 0.004, 0.03, 0.03, 8, iron, iron);
        // 龙头：立管 + 往前伸的出水管 + 红蓝两个旋钮
        const fx = (bx0 + bx1) / 2, fz = z0 + 0.045;
        G.cyl(fx, fz, h, h + 0.2, 0.018, 0.018, 7, stl, stl); G.box(fx - 0.015, fx + 0.015, h + 0.17, h + 0.2, fz, fz + 0.17, { all: stl, bottom: stl }, {}); G.box(fx - 0.014, fx + 0.014, h + 0.12, h + 0.17, fz + 0.14, fz + 0.17, { all: stl, bottom: stl }, {});
        for (const [dx, col] of [[-0.09, [196, 60, 50]], [0.09, [60, 110, 190]]]) G.cyl(fx + dx, fz, h, h + 0.05, 0.022, 0.022, 7, stl, flat("kitTap" + col[0], col, 0.4));
        // 沥水架上竖着的三个盘子
        G.box(u + 0.76, u + 0.96, h, h + 0.02, z0 + 0.1, z1 - 0.06, { all: stlD, top: stlD }, {});
        for (let p = 0; p < 3; p++) G.box(u + 0.79, u + 0.93, h + 0.02, h + 0.13, z0 + 0.14 + p * 0.09, z0 + 0.155 + p * 0.09, { all: plate }, { bevel: 0.01 });
      } else {
        // 灶台：白搪瓷台面、黑色炉盘、两个带十字炉架的炉头；正面一排旋钮
        G.box(u, u + 1, h - 0.04, h, z0 - 0.005, z1 + 0.015, { top: ctop, all: ctop, bottom: ctop }, { bevel: 0.008 });
        G.box(u + 0.07, u + 0.93, h, h + 0.012, z0 + 0.06, z1 - 0.08, { top: iron, all: iron }, {});
        for (const bx of [u + 0.29, u + 0.71]) { const bz = (z0 + z1) / 2 - 0.01;
          G.cyl(bx, bz, h + 0.012, h + 0.03, 0.115, 0.105, 12, iron, iron); G.cyl(bx, bz, h + 0.03, h + 0.036, 0.05, 0.05, 8, stlD, stlD);
          G.box(bx - 0.13, bx + 0.13, h + 0.03, h + 0.046, bz - 0.012, bz + 0.012, { all: iron, top: iron }, {}); G.box(bx - 0.012, bx + 0.012, h + 0.03, h + 0.046, bz - 0.13, bz + 0.13, { all: iron, top: iron }, {}); }
        for (const kx of [u + 0.2, u + 0.4, u + 0.6, u + 0.8]) G.at(kx, h - 0.058, z1 + 0.015, 0, Math.PI / 2, 0, () => G.cyl(kx, z1 + 0.015, h - 0.058, h - 0.03, 0.026, 0.022, 8, knob, knob));
      }
    }
    solid(c, c + n, r + 0.45, r + 1, 0.5);
    return { top: h, z0, z1 };
  };

  // ---- 书架（原版 39：一个敞口的矮书架，里面立着几本书）。返回架顶的位置 ----
  k.bookshelf = (c, r) => {
    const q = { tint: jit(0.05) }, x0 = c + 0.06, x1 = c + 0.94, z0 = r + 0.63, z1 = r + 0.985, h = 0.62, t = 0.04;
    const w = tex("shelfWood", () => wood(28, 6, 961, { pw: 6, tone: 0.3, warm: 1.2 }).bevel(0, 0, 28, 6, 1.14, 0.74));
    const wv = tex("shelfWoodV", () => wood(6, 20, 962, { v: true, pw: 6, tone: 0.1, warm: 1.2 }).bevel(0, 0, 6, 20, 1.12, 0.76));
    const back = flat("shelfBack", [38, 28, 20], 0.95), page = tex("bookPage", () => new Surf(4, 4, [226, 218, 196], 0.9).grain(0, 0, 4, 4, 0.05, 964));
    G.box(x0, x0 + t, 0, h, z0, z1, { all: wv, top: sub(wv, 0, 0, 6, 6) }, q); G.box(x1 - t, x1, 0, h, z0, z1, { all: wv, top: sub(wv, 0, 0, 6, 6) }, q);
    G.box(x0 - 0.01, x1 + 0.01, h - t, h, z0 - 0.005, z1 + 0.01, { all: w, bottom: w }, { ...q, bevel: 0.01 });
    for (const y of [0.03, 0.3]) G.box(x0 + t, x1 - t, y, y + 0.035, z0 + 0.02, z1 - 0.005, { all: w, bottom: w }, q);
    G.quad([x0 + t, h - t, z0 + 0.03], [x1 - t, h - t, z0 + 0.03], [x1 - t, 0, z0 + 0.03], [x0 + t, 0, z0 + 0.03], back);
    // 两层书：一本本宽窄高矮不一，靠边的一两本歪着
    const COL = [[176, 62, 50], [62, 104, 150], [214, 178, 84], [86, 132, 92], [222, 214, 190], [126, 78, 132], [196, 120, 60], [70, 78, 96]];
    for (const yb of [0.065, 0.335]) { let x = x0 + t + 0.015, n = 0; const xe = x1 - t - 0.015;
      while (x < xe - 0.05 && n++ < 14) { const bw = 0.04 + rnd() * 0.045, bh = 0.2 * (0.7 + rnd() * 0.3), col = COL[Math.floor(rnd() * COL.length)], lean = x + bw > xe - 0.16 && rnd() < 0.7, xa = x;
        const R = tex("book" + col[0] + "_" + col[1], () => { const S = new Surf(4, 12, col, 0.7).grain(0, 0, 4, 12, 0.06, 963 + col[0]); S.rect(0, 2, 4, 1, [232, 220, 180]); S.rect(0, 9, 4, 1, [232, 220, 180]); return S.bevel(0, 0, 4, 12, 1.12, 0.78); });
        const put = () => G.box(xa, xa + bw, yb, yb + bh, z1 - 0.2, z1 - 0.03, { all: R, top: page }, { tint: jit(0.1) });
        if (lean) G.at(xa, yb, z1 - 0.1, 0, 0, -0.26, put); else put();
        x += bw + (lean ? 0.06 : 0.004); } }
    solid(c, c + 1, r + 0.55, r + 1, 0.6);
    return { top: h, x0, x1, z0, z1 };
  };

  // ---- 门（原版 43 / 44：黄门，上面一块小窗，左边一个把手）----
  // 门洞占第 c 列，zf = 门扇关着时贴着的那个面（墙的南面）。门框、门槛进这批网格；门扇是单独一批（会开合）：
  // 返回 { geo, hinge }，geo 以合页为原点（门扇往 −x 伸），hinge = 合页在世界里的位置。开门 = 绕 y 轴转 −90°（往北开）。
  // o（不给 = 原版那扇黄门）：col 门漆颜色、jamb 门框颜色、name 贴图的名字（不同颜色各画一份）
  k.door = (c, zf, Geo, o = {}) => {
    const dc = o.col || [236, 178, 40], jc = o.jamb || [150, 104, 44], nm = o.col ? "_" + dc.join("_") : "", sc = (a, k2) => a.map((v) => Math.min(255, v * k2));
    const jamb = tex("doorJamb" + (o.jamb ? "_" + jc.join("_") : ""), () => lacquer(4, 48, 971, jc, { v: true }).bevel(0, 0, 4, 48, 1.14, 0.74));
    const sill = tex("doorSill", () => wood(30, 6, 972, { pw: 6, tone: -0.6, warm: 0.8 }).bevel(0, 0, 30, 6, 1.1, 0.78));
    for (const dx of [c - 0.03, c + 0.97]) G.box(dx, dx + 0.06, 0, WALL_H, zf - 0.53, zf + 0.03, { all: jamb, top: sub(jamb, 0, 0, 4, 4) }, { flagTop: true });
    G.box(c + 0.03, c + 0.97, 0, 0.015, zf - 0.5, zf + 0.02, { top: sill, all: sill }, {});
    const g = new Geo(atlas), Wd = 0.94, Hd = 1.44, t = 0.05;
    const face = tex("doorFace" + nm, () => { const S = lacquer(30, 46, 973, dc, { v: true, ro: 0.42 });
      S.rect(8, 3, 14, 9, [58, 70, 84], { ro: 0.08, h: -1 });
      S.each(8, 3, 14, 9, (x, y, i) => { const d = (x - 8) - (y - 3), kk = d > 3 && d < 7 ? 2.6 : d > 9 && d < 11 ? 2.0 : 1.15 - (y - 3) / 22; S.c[i * 3] *= kk; S.c[i * 3 + 1] *= kk; S.c[i * 3 + 2] *= kk; });     // 小窗：斜着两道反光
      S.frame(7, 2, 16, 11, o.col ? sc(dc, 0.636) : [150, 100, 28], { h: 0.8 }); S.frame(2, 16, 26, 26, o.col ? sc(dc, 0.83) : [196, 142, 30], { h: -0.5 }); S.frame(3, 17, 24, 24, o.col ? sc(dc, 1.08) : [250, 204, 84], {});      // 窗框、门心板的线脚
      S.rect(0, 43, 30, 3, o.col ? sc(dc, 0.5) : [120, 74, 30], { ro: 0.7 }); S.rect(0, 42, 30, 1, o.col ? sc(dc, 0.4) : [96, 58, 24], { h: -0.8 });                                                     // 踢脚板
      return S.bevel(0, 0, 30, 46, 1.1, 0.8).cavity(0.1); });
    const edge = tex("doorEdge" + nm, () => lacquer(2, 46, 974, o.col ? sc(dc, 0.9) : [214, 158, 36], { v: true })), topE = tex("doorTopE" + nm, () => lacquer(30, 2, 975, o.col ? sc(dc, 1.04) : [246, 208, 110]));
    g.box(-Wd, 0, 0.012, Hd, -t, 0, { s: face, n: face, all: edge, top: topE, bottom: edge }, {});
    const hx = -Wd + 0.1;       // 把手在离合页远的那一侧；两面各一个：底板 + 一根横着的执手
    g.box(hx - 0.02, hx + 0.035, 0.66, 0.8, 0, 0.012, { all: STEELL, bottom: STEELL }, {}); g.box(hx - 0.01, hx + 0.1, 0.72, 0.745, 0.012, 0.036, { all: STEELD, bottom: STEELD }, { bevel: 0.006 });
    g.box(hx - 0.02, hx + 0.035, 0.66, 0.8, -t - 0.012, -t, { all: STEELL, bottom: STEELL }, {}); g.box(hx - 0.01, hx + 0.1, 0.72, 0.745, -t - 0.036, -t - 0.012, { all: STEELD, bottom: STEELD }, { bevel: 0.006 });
    for (const y of [0.25, 1.15]) g.box(-0.03, 0.005, y, y + 0.09, -t - 0.004, 0.004, { all: STEELD, bottom: STEELD }, {});      // 合页
    return { geo: g, hinge: [c + 0.985 + off[0], off[1], zf - 0.005 + off[2]], closed: [c + 0.03, c + 0.97, zf - 0.055, zf - 0.005, Hd] };
  };

  // ---- 挂在朝南墙面上的薄东西：R = 正面贴图，(x, y) = 左下角，z = 墙面 ----
  k.hang = (R, x, y, z, w, h, d = 0.014, edge) => G.box(x, x + w, y, y + h, z, z + d, { s: R, all: edge || PLAIN, bottom: edge || PLAIN }, {});
  // 画像（原版 6A：白框里一个人像）
  k.portrait = (x, y, z) => { const R = tex("portrait", () => { const S = new Surf(17, 20, [232, 228, 216], 0.6); S.rect(3, 3, 11, 14, [198, 186, 160], { ro: 0.9 });
      stamp(S, 4, 4, [".hhhhhhh.", "hhhhhhhhh", "hhfffffhh", "hhfffffhh", "hhfffffhh", "hhhfffhhh", "hh.fff.hh", "hcccccccc", "ccccccccc", "ccccccccc", "ccccccccc", "ccccccccc"], { h: [70, 58, 52], f: [226, 190, 160], c: [120, 132, 150] });
      S.px(6, 7, [60, 50, 46]); S.px(10, 7, [60, 50, 46]); S.rect(7, 9, 3, 1, [190, 120, 110]);
      S.frame(0, 0, 17, 20, [246, 244, 236], { h: 1 }); S.frame(1, 1, 15, 18, [176, 170, 156], {}); S.frame(2, 2, 13, 16, [246, 244, 236], {});
      return S.cavity(0.1); }); k.hang(R, x, y, z, 0.53, 0.62, 0.02); };
  // 镜子（原版 2C：浅蓝框，镜面上斜着几道亮光）
  k.mirror = (x, y, z) => { const R = tex("mirror", () => { const S = new Surf(18, 20, [150, 196, 226], 0.06);
      S.each(0, 0, 18, 20, (px, py, i) => { const d = px - py, kk = (d > -2 && d < 2) || (d > 5 && d < 7) || (d < -8 && d > -11) ? 1.28 : 0.86 + py / 60; S.c[i * 3] *= kk; S.c[i * 3 + 1] *= kk; S.c[i * 3 + 2] *= Math.min(kk, 1.1); });
      S.frame(0, 0, 18, 20, [70, 150, 214], { ro: 0.5, h: 1.2 }); S.frame(1, 1, 16, 18, [120, 190, 236], { ro: 0.5, h: 0.6 }); for (const [cx, cy] of [[0, 0], [17, 0], [0, 19], [17, 19]]) S.px(cx, cy, [214, 206, 190]);
      return S; }); k.hang(R, x, y, z, 0.56, 0.62, 0.025); };
  // 挂钟
  k.clock = (x, y, z) => { const R = tex("clock", () => { const S = new Surf(12, 12, [112, 74, 40], 0.6); S.disc(6, 6, 5.2, [236, 230, 212], { ro: 0.4 }); for (let a = 0; a < 12; a++) S.px(6 + Math.round(Math.cos(a / 12 * 6.283) * 4.2 - 0.5), 6 + Math.round(Math.sin(a / 12 * 6.283) * 4.2 - 0.5), [60, 54, 50]); S.line(5, 5, 5, 2, [40, 36, 34]); S.line(5, 5, 8, 6, [40, 36, 34]); S.px(5, 5, [170, 50, 44]); return S.bevel(0, 0, 12, 12, 1.14, 0.74); }); k.hang(R, x, y, z, 0.36, 0.36, 0.03); };
  // 月历
  k.calendar = (x, y, z) => { const R = tex("calendar", () => { const S = new Surf(12, 16, [236, 230, 214], 0.85).grain(0, 0, 12, 16, 0.03, 985); S.rect(0, 0, 12, 4, [178, 56, 48]); for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++) S.px(1 + i * 2, 6 + j * 2, (i + j * 5) % 7 === 6 ? [190, 70, 60] : [96, 92, 88]); S.px(5, 10, [190, 70, 60]); S.px(6, 10, [190, 70, 60]); return S.bevel(0, 0, 12, 16, 1.04, 0.86); }); k.hang(R, x, y, z, 0.36, 0.48, 0.012); };
  // 搪瓷牌：字符画 rows 用 c 画字，深绿底
  k.sign = (x, y, z, w, h, rows, seed = 986) => { const sw = Math.max(...rows.map((s) => s.length)) + 4, sh = rows.length + 4, R = tex("sign" + seed, () => { const S = metal(sw, sh, [44, 78, 62], seed, { ro: 0.4, rust: 0.3, chips: 0 }), C = [228, 218, 190]; S.frame(1, 1, sw - 2, sh - 2, C); stamp(S, 2, 2, rows, { c: C }); return S.bevel(0, 0, sw, sh, 1.12, 0.74); }); k.hang(R, x, y, z, w, h, 0.02); };
  // 搁板 + 一排瓶瓶罐罐
  k.shelf = (xa, xb, y, z, d = 0.18) => { const w = tex("wallShelf", () => wood(32, 3, 987, { pw: 3, tone: -0.3 })), CAN = [[190, 70, 50], [70, 120, 170], [220, 190, 90], [90, 150, 90], [206, 206, 196], [150, 90, 150]];
    G.box(xa, xb, y, y + 0.04, z, z + d, { all: w, bottom: w }, {}); for (const bx of [xa + 0.06, xb - 0.09]) G.box(bx, bx + 0.03, y - 0.1, y, z, z + d * 0.8, { all: STEELD, bottom: STEELD }, {});
    for (let x = xa + 0.08; x < xb - 0.08; x += 0.12 + rnd() * 0.06) { const col = CAN[Math.floor(rnd() * CAN.length)], R = tex("can" + col[0], () => { const S = metal(6, 8, col, 988 + col[0], { chips: 0, ro: 0.35 }); S.rect(0, 3, 6, 2, [236, 232, 220]); S.rect(0, 0, 6, 1, [200, 200, 206]); return S.bevel(0, 0, 6, 8, 1.15, 0.72); }), hh = 0.1 + rnd() * 0.1;
      if (rnd() < 0.5) G.cyl(x, z + d * 0.5, y + 0.04, y + 0.04 + hh, 0.04, 0.04, 7, R, R); else G.box(x - 0.045, x + 0.045, y + 0.04, y + 0.04 + hh, z + d * 0.25, z + d * 0.8, { all: R }, {}); } };
  // 一排挂钩，上面挂着外套和帽子
  k.hooks = (x, y, z) => { const bar = tex("hookBar", () => wood(24, 3, 989, { pw: 3, tone: -0.6 })), coat = tex("hookCoat", () => fabric(12, 22, [86, 104, 78], 990, { weave: 0.04, fold: 1.4, fx: 3, fy: 24 }), 1), cap = tex("hookCap", () => fabric(10, 8, [150, 60, 48], 991, { weave: 0.04, fold: 0.6 }));
    G.box(x, x + 0.7, y, y + 0.06, z, z + 0.025, { all: bar, bottom: bar }, {}); for (const hx of [x + 0.12, x + 0.35, x + 0.58]) G.box(hx - 0.012, hx + 0.012, y - 0.02, y + 0.03, z + 0.025, z + 0.06, { all: STEELD, bottom: STEELD }, {});
    G.box(x + 0.02, x + 0.24, y - 0.56, y + 0.02, z + 0.03, z + 0.075, { s: coat, all: coat, bottom: coat }, { bevel: 0.015 }); G.box(x + 0.27, x + 0.45, y - 0.13, y + 0.02, z + 0.03, z + 0.09, { s: cap, all: cap, bottom: cap }, { bevel: 0.02 }); };
  // 朝南墙面上的一扇窗：发亮的天光玻璃 + 白窗框 + 窗台 + 拉到两边的布帘 + 帘杆。o.col 帘子颜色，o.stripe 帘子上的条纹
  k.windowN = (xa, xb, y0, y1, z, o = {}) => {
    const glass = tex("winSky", () => { const S = new Surf(16, 14, [150, 190, 236], 0.05); S.each(0, 0, 16, 14, (x, y, i) => { const kk = 1.1 - y / 28 + (x - y > 4 && x - y < 8 ? 0.14 : 0); for (let q = 0; q < 3; q++) S.c[i * 3 + q] *= kk; }); S.emit(0, 0, 16, 14, [118, 150, 190]); return S; });
    const fr = tex("winFrame", () => lacquer(16, 3, 981, [226, 220, 204], { ro: 0.6 })), xm = (xa + xb) / 2, ccol = o.col || [196, 92, 70];
    G.box(xa, xb, y0, y1, z, z + 0.012, { s: glass, all: fr }, {});
    for (const [a, b, c2, d] of [[xa - 0.05, xb + 0.05, y1, y1 + 0.05], [xa - 0.05, xa, y0, y1], [xb, xb + 0.05, y0, y1], [xm - 0.02, xm + 0.02, y0, y1]]) G.box(a, b, c2, d, z, z + 0.04, { all: fr, bottom: fr }, {});
    G.box(xa, xb, (y0 + y1) / 2 - 0.015, (y0 + y1) / 2 + 0.015, z + 0.012, z + 0.03, { all: fr, bottom: fr }, {});
    G.box(xa - 0.08, xb + 0.08, y0 - 0.05, y0, z, z + 0.09, { all: fr, top: fr, bottom: fr }, { bevel: 0.01 });
    const cur = tex("curtain" + ccol.join(), () => fabric(12, 26, ccol, 982, { weave: 0.03, fold: 1.6, fx: 2.2, fy: 30, stripe: o.stripe, v: true }), 1.2);
    G.box(xa - 0.16, xb + 0.16, y1 + 0.075, y1 + 0.1, z + 0.05, z + 0.075, { all: STEELD, bottom: STEELD }, {});
    for (const [a, b] of [[xa - 0.14, xa + 0.2], [xb - 0.2, xb + 0.14]]) G.box(a, b, y0 - 0.12, y1 + 0.08, z + 0.045, z + 0.085, { s: cur, all: cur, bottom: cur }, { tint: jit(0.05) });
    glow(xm, (y0 + y1) / 2, z + 0.1, (xb - xa) * 1.2, (y1 - y0) * 1.3, [0.62, 0.8, 1], 0.1);
  };
  // 壁灯：金属罩 + 灯泡（朝南墙面上）。y = 灯泡的高度
  k.sconce = (x, z, col, r, i, y = 1.14) => {
    const warm = tex("bulbWarm", () => { const S = new Surf(8, 8, [255, 214, 150], 0.3); S.emit(0, 0, 8, 8, [255, 214, 150]); return S; });
    G.box(x - 0.1, x + 0.1, y + 0.1, y + 0.16, z, z + 0.14, { all: STEELD, bottom: STEELD }, { bevel: 0.01 }); G.box(x - 0.035, x + 0.035, y + 0.06, y + 0.16, z, z + 0.05, { all: STEELD, bottom: STEELD }, {}); G.box(x - 0.05, x + 0.05, y, y + 0.1, z + 0.03, z + 0.12, { all: warm, bottom: warm }, {});
    glow(x, y + 0.04, z + 0.13, 0.62, 0.62, col, 0.22); light([x, y - 0.04, z + 0.3], r, col, i, (t) => 0.96 + 0.04 * Math.sin(t * 9.1 + x) * Math.sin(t * 2.3));
  };
  // 台灯：底座 + 细杆 + 发亮的布灯罩
  k.tableLamp = (x, y, z, col = [1, 0.8, 0.55], r = 3.6, i = 3.4) => {
    const shade = tex("lampShade", () => { const S = fabric(24, 8, [244, 214, 160], 983, { weave: 0.03 }); S.emit(0, 0, 24, 8, [112, 86, 50]); S.rect(0, 0, 24, 1, null, { k: 0.8 }); S.rect(0, 7, 24, 1, null, { k: 0.8 }); return S; }), shadeT = tex("lampShadeT", () => { const S = new Surf(8, 8, [255, 236, 190], 0.4); S.emit(0, 0, 8, 8, [150, 128, 88]); return S; });
    G.cyl(x, z, y, y + 0.03, 0.06, 0.05, 8, STEELD, STEELD); G.cyl(x, z, y + 0.03, y + 0.17, 0.012, 0.012, 5, STEELL, null); G.cyl(x, z, y + 0.15, y + 0.29, 0.115, 0.07, 10, shade, shadeT);
    glow(x, y + 0.22, z + 0.05, 0.6, 0.55, col, 0.2); light([x, y + 0.3, z + 0.08], r, col, i, (t) => 0.97 + 0.03 * Math.sin(t * 6.7 + x * 3.1) * Math.sin(t * 1.7));
  };
  // ---- 桌上 / 柜上的小东西 ----
  k.mug = (x, y, z, col = [232, 230, 222]) => { const R = tex("mug" + col[0], () => { const S = metal(12, 6, col, 1001 + col[0], { ro: 0.3, chips: 0 }); S.rect(0, 0, 12, 1, [70, 110, 170]); return S; }), top = tex("mugTop", () => { const S = new Surf(8, 8, [232, 230, 222], 0.3); S.disc(4, 4, 2.6, [70, 44, 28], { ro: 0.15 }); return S; });
    G.cyl(x, z, y, y + 0.085, 0.04, 0.044, 8, R, top); G.box(x + 0.04, x + 0.07, y + 0.02, y + 0.065, z - 0.008, z + 0.008, { all: R, bottom: R }, {}); };
  k.plate = (x, y, z, r = 0.1, bread) => { const top = tex("plateTop", () => { const S = new Surf(12, 12, [240, 238, 230], 0.25); S.each(0, 0, 12, 12, (px, py, i) => { const d = Math.hypot(px - 5.5, py - 5.5); if (d > 3.4 && d < 4.4) { S.c[i * 3] *= 0.86; S.c[i * 3 + 1] *= 0.88; S.c[i * 3 + 2] *= 0.94; } }); return S; }), side = flat("plateSide", [220, 218, 210], 0.3);
    G.cyl(x, z, y, y + 0.014, r * 0.7, r, 12, side, top); if (bread) { const b = tex("bread", () => { const S = new Surf(8, 6, [206, 150, 84], 0.9).grain(0, 0, 8, 6, 0.1, 1003, 0.2); S.rect(1, 1, 6, 4, [232, 196, 130]); return S; }); G.box(x - 0.05, x + 0.045, y + 0.014, y + 0.05, z - 0.035, z + 0.035, { all: b }, { bevel: 0.012 }); } };
  k.paper = (x, y, z, w = 0.3, d = 0.2, ang = 0.2) => { const R = tex("newspaper", () => { const S = new Surf(20, 13, [226, 220, 200], 0.9).grain(0, 0, 20, 13, 0.03, 1004); S.rect(1, 1, 12, 2, [60, 56, 54]); S.rect(14, 1, 5, 5, [128, 124, 116]); for (let l = 0; l < 4; l++) for (let c2 = 0; c2 < 2; c2++) for (let px = 0; px < 8; px++) if (hash2(px + c2 * 9, l, 1005) > 0.25) S.px(1 + c2 * 9 + px, 5 + l * 2, [120, 116, 108]); return S; });
    G.at(x, y, z, ang, 0, 0, () => G.box(x - w / 2, x + w / 2, y, y + 0.008, z - d / 2, z + d / 2, { top: R, all: PLAIN }, {})); };
  k.books = (x, y, z, n = 3, ang = 0.15) => { const COL = [[176, 62, 50], [62, 104, 150], [86, 132, 92], [214, 178, 84], [126, 78, 132]]; for (let i = 0; i < n; i++) { const col = COL[Math.floor(rnd() * COL.length)], R = flat("bookF" + col[0], col, 0.7, 0, 0.06), P = flat("bookP", [226, 218, 196], 0.9), w = 0.2 + rnd() * 0.05, d = 0.14 + rnd() * 0.03, a = ang + (rnd() - 0.5) * 0.5;
      G.at(x, y, z, a, 0, 0, () => G.box(x - w / 2, x + w / 2, y + i * 0.034, y + i * 0.034 + 0.032, z - d / 2, z + d / 2, { top: R, all: P, w: R }, { bevel: 0.005 })); } };
  k.kettle = (x, y, z, col = [72, 110, 150]) => { const R = tex("kettle" + col[0], () => metal(24, 8, col, 1006, { ro: 0.3, chips: 1, rust: 0.2 })), top = tex("kettleT" + col[0], () => { const S = metal(10, 10, col, 1007, { ro: 0.3, chips: 0 }); S.disc(5, 5, 1.6, [30, 30, 34]); return S; });
    G.cyl(x, z, y, y + 0.1, 0.085, 0.07, 10, R, top); G.cyl(x, z, y + 0.1, y + 0.125, 0.022, 0.018, 6, STEELD, STEELD);
    G.at(x + 0.08, y + 0.05, z, 0, 0, -0.9, () => G.box(x + 0.07, x + 0.1, y + 0.03, y + 0.13, z - 0.014, z + 0.014, { all: R, bottom: R }, {}));
    for (const [dx, w, ya, yb] of [[-0.085, 0.014, 0.08, 0.17], [0.071, 0.014, 0.08, 0.17], [-0.085, 0.17, 0.155, 0.175]]) G.box(x + dx, x + dx + w, y + ya, y + yb, z - 0.01, z + 0.01, { all: STEELD, bottom: STEELD }, {}); };      // 提梁：两根立柱 + 一道横梁
  k.radio = (x, y, z) => { const R = tex("radio", () => { const S = lacquer(20, 10, 1008, [126, 78, 44]); S.rect(2, 2, 9, 6, [50, 44, 40], { h: -0.6 }); for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) S.px(3 + i * 2, 3 + j * 2, [20, 18, 16]); S.rect(13, 2, 5, 3, [236, 220, 150], { e: [150, 126, 60] }); S.px(15, 3, [190, 60, 48]); S.disc(14, 7.5, 1.2, [200, 200, 204], { me: 1 }); S.disc(17.5, 7.5, 1.2, [200, 200, 204], { me: 1 }); return S.bevel(0, 0, 20, 10, 1.14, 0.74); }), sd = tex("radioS", () => lacquer(8, 10, 1009, [112, 68, 38]));
    G.box(x - 0.15, x + 0.15, y, y + 0.16, z - 0.06, z + 0.06, { s: R, all: sd }, { bevel: 0.012 }); G.cyl(x + 0.11, z, y + 0.16, y + 0.3, 0.006, 0.004, 4, STEELL, null); };
  k.photo = (x, y, z, ang = -0.15) => { const R = tex("photoStand", () => { const S = new Surf(9, 8, [150, 104, 60], 0.6); S.rect(1, 1, 7, 6, [208, 198, 170]); S.rect(2, 3, 2, 4, [86, 96, 120]); S.rect(5, 2, 2, 5, [150, 90, 80]); S.px(2, 2, [226, 190, 160]); S.px(5, 1, [226, 190, 160]); return S.bevel(0, 0, 9, 8, 1.14, 0.74); });
    G.at(x, y, z, ang, -0.22, 0, () => G.box(x - 0.09, x + 0.09, y, y + 0.16, z - 0.01, z + 0.01, { s: R, all: PLAIN, bottom: PLAIN }, {})); };
  k.bottle = (x, y, z, col = [70, 120, 84], h = 0.16) => { const R = flat("bottle" + col[0], col, 0.12, 0, 0.03); G.cyl(x, z, y, y + h * 0.62, 0.032, 0.032, 7, R, null); G.cyl(x, z, y + h * 0.62, y + h * 0.8, 0.032, 0.012, 7, R, null); G.cyl(x, z, y + h * 0.8, y + h, 0.012, 0.012, 5, R, STEELD); };
  // 玩具战车（主角的宝贝）：车体 + 两条履带 + 炮塔 + 一根炮管，朝东
  k.toyTank = (x, y, z, s = 1) => { const body = tex("toyBody", () => metal(12, 6, [176, 58, 46], 1010, { ro: 0.4, chips: 1 })), trk = flat("toyTrack", [40, 40, 44], 0.8, 0.3);
    G.box(x - 0.11 * s, x + 0.11 * s, y, y + 0.035 * s, z - 0.075 * s, z + 0.075 * s, { all: trk }, { bevel: 0.01 });
    G.box(x - 0.1 * s, x + 0.1 * s, y + 0.025 * s, y + 0.07 * s, z - 0.05 * s, z + 0.05 * s, { all: body }, { bevel: 0.012 });
    G.box(x - 0.045 * s, x + 0.045 * s, y + 0.07 * s, y + 0.11 * s, z - 0.04 * s, z + 0.04 * s, { all: body }, { bevel: 0.012 });
    G.box(x + 0.04 * s, x + 0.17 * s, y + 0.082 * s, y + 0.098 * s, z - 0.008 * s, z + 0.008 * s, { all: STEELD, bottom: STEELD }, {}); };

  // ---- 栏杆（原版 5D：上面一道浅色扶手，下面一排竖条）。从 a0 到 a1，dir = "x" 时立在 z = fixed，dir = "z" 时立在 x = fixed ----
  k.railing = (a0, a1, fixed, dir = "x", o = {}) => {
    const hgt = o.h || 0.6, per = o.per || 7, n = o.n || Math.max(1, Math.round(a1 - a0));      // 人物一格高，栏杆 0.6 格 = 齐腰
    const paint = tex("railPaint", () => metal(6, 30, [206, 204, 196], 1021, { ro: 0.5, rust: 0.5, chips: 1 })), top = tex("railTop", () => metal(32, 5, [222, 220, 210], 1022, { ro: 0.45, rust: 0.3 }).bevel(0, 0, 32, 5, 1.1, 0.78)), low = tex("railLow", () => metal(32, 3, [112, 112, 116], 1023, { ro: 0.5, rust: 0.6, chips: 0 }));
    const B = (u0, u1, y0, y1, w, R, oo) => dir === "x" ? G.box(u0, u1, y0, y1, fixed - w, fixed + w, R, oo) : G.box(fixed - w, fixed + w, y0, y1, u0, u1, R, oo);
    for (let i = 0; i <= n; i++) { if (o.skipPost && o.skipPost(i)) continue; const u = a0 + (a1 - a0) * i / n; B(u - 0.04, u + 0.04, 0, hgt + 0.02, 0.04, { all: paint, top: sub(paint, 0, 0, 6, 6) }, { bevel: 0.012, tint: jit(0.06) }); }
    B(a0 - 0.05, a1 + 0.05, hgt - 0.07, hgt, 0.05, { all: top, bottom: top }, { bevel: 0.012 });
    B(a0, a1, 0.07, 0.115, 0.022, { all: low, bottom: low }, {});
    for (let i = 0; i < n; i++) for (let j = 0; j < per; j++) { const u = a0 + (a1 - a0) * (i + (j + 0.5) / per) / n; B(u - 0.014, u + 0.014, 0.115, hgt - 0.07, 0.014, { all: paint }, { tint: jit(0.08) }); }
  };
  // ---- 波纹铁皮棚（原版 78 的斜纹屋面）：里边 p0 → p1（高），外边 q0 → q1（低），之间拉一片，分成 n 道楞（楞脊真的鼓起来）----
  // 三种铁皮（镀锌的、锈红的、灰蓝的）每 per 道楞换一张。g = 画进哪一批网格（默认 G）
  k.corrugated = (p0, p1, q0, q1, n, o = {}) => {
    const g = o.G || G, sheets = [tex("tinA", () => tin(48, 28, [176, 178, 178], 1031, 0.5)), tex("tinB", () => tin(48, 28, [156, 140, 126], 1032, 1.1)), tex("tinC", () => tin(48, 28, [152, 166, 170], 1033, 0.7))];      // 都是灰调子（原版 78 号图块是灰白斜纹）：镀锌的为主，夹几张发锈的、发蓝的
    const amp = o.amp || 0.02, per = o.per || 8, L = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    let tint = jit(0.08), R = sheets[0];
    for (let i = 0; i < n; i++) {
      if (i % per === 0) { tint = jit(0.07); const q = rnd(); R = sheets[q < 0.56 ? 0 : q < 0.8 ? 1 : 2]; }
      const u0 = (i % per) / per * R.w, du = R.w / per, a0 = L(p0, p1, i / n), am = L(p0, p1, (i + 0.5) / n), a1 = L(p0, p1, (i + 1) / n), b0 = L(q0, q1, i / n), bm = L(q0, q1, (i + 0.5) / n), b1 = L(q0, q1, (i + 1) / n);
      am[1] += amp; bm[1] += amp;
      g.quad(a0, am, bm, b0, sub(R, u0, 0, du / 2, R.h), { tint }); g.quad(am, a1, b1, bm, sub(R, u0 + du / 2, 0, du / 2, R.h), { tint });
    }
  };
  // 花盆（原版 63 / 60 的蓝盆）：收口的圆盆 + 一圈盆沿 + 盆土。叶子另外用植被那边的叶簇做
  k.pot = (x, z, r = 0.2, h = 0.26, col = [70, 150, 214], y = 0) => { const R = tex("pot" + col[0], () => { const S = metal(24, 9, col, 1041 + col[0], { ro: 0.3, chips: 1 }); S.rect(0, 0, 24, 2, [Math.min(255, col[0] * 1.3), Math.min(255, col[1] * 1.2), Math.min(255, col[2] * 1.1)]); S.rect(0, 6, 24, 1, [col[0] * 0.7, col[1] * 0.7, col[2] * 0.75]); return S; }), soil = tex("potSoil", () => new Surf(8, 8, [62, 46, 32], 0.95).grain(0, 0, 8, 8, 0.2, 1042, 0.2));
    G.cyl(x, z, y, y + h * 0.82, r * 0.68, r, 12, R, null, { tint: jit(0.06) }); G.cyl(x, z, y + h * 0.82, y + h, r * 1.08, r * 1.08, 12, R, soil, { tint: jit(0.06) }); solid(x - r, x + r, z - r, z + r, 0.4); };
  return k;
}
