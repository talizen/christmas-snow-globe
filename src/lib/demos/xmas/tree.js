// 圣诞树（整个场景的主角，细节都堆在这里）：
//   九层往上收的针叶伞（每层是鼓起来的弧面，下沿一圈参差的枝尖，枝上落着一层薄雪）、
//   金色珠链（每层一圈一段段垂下来的弧）、大彩灯（另一圈垂弧，灯珠之间一根深绿的电线）、满树几百颗一闪一闪的小暖光、
//   彩球（三种大小：亮面 / 条纹 / 闪粉 / 磨砂雪花五种花样）、挂在枝尖下的玻璃冰柱、拐杖糖、松果、小金星、红丝绒蝴蝶结、
//   树顶一颗大金星（fx.js 的立牌 + 一盏会投影的真灯）、树下红丝绒树裙（白绒边）、一堆礼物。
//   还有金铃铛、姜饼人、白色雪花片。
// 树身、挂件、礼物都建在 TG（单独一份几何）：灯珠照亮针叶的那一层（fx.js bulbGlowMaterial）就画在它上面。
// 入场动画按“段”长出来（intro.js）：每层伞（tier）、树干、树座、树裙、每层一圈珠链（beads）、每个挂件（orn）各记一段（k.seg，记在 TG.segs 里）。
import { T, rng, hash2, fbm, clamp } from "./hd/lib.js";
import { Surf, sub, pick } from "./hd/tex.js";
import { fabric } from "./hd/kit.js";
import { R, needleSurf, treeNeedleSurf, iceSurf, snowSurf } from "./paint.js";
import { BULB_COL } from "./props.js";

// 一层伞的轮廓：下沿 (rb, y0) → 鼓出来的腰 (rm, ym) → 顶 (rt, y1)
const prof = (t) => { const ym = t.y0 + (t.y1 - t.y0) * 0.42, rm = t.rt + (t.rb - t.rt) * 0.64; return [[t.rb, t.y0], [rm, ym], [t.rt, t.y1]]; };
export function tierR(t, y) {
  if (y < t.y0 || y > t.y1) return 0;
  const P = prof(t); for (let i = 0; i < 2; i++) { const [ra, ya] = P[i], [rb, yb] = P[i + 1]; if (y <= yb) return ra + (rb - ra) * (y - ya) / (yb - ya); }
  return t.rt;
}
export const envR = (tiers, y) => { let r = 0; for (const t of tiers) r = Math.max(r, tierR(t, y)); return r; };

export function buildTree(k, TG, TR) {
  const { x: cx, z: cz, tiers } = TR, rnd = rng(20261225), out = k.out, A_ = k.A_, tex = k.tex, flat = k.flat;
  const mark = (kind, d, fn) => k.seg(kind, fn, d, TG);      // 入场动画的一段（见文件头）
  const P3 = (a, r, y) => [cx + Math.sin(a) * r, y, cz + Math.cos(a) * r];
  // ---- 针叶伞：三圈点（下沿锯齿 / 腰 / 顶）拼两段弧面，再加一圈朝下的底面 ----
  const under = tex("needleU2", () => { const S = needleSurf(128, 24, 5301, { snow: 0, ramp: R.tree }); S.mul(0, 0, 128, 24, 0.55); return S; }, 0.6);
  const tips = [];
  // 针叶伞面的贴图：每格 TD = 64 像素（和人物一样；用户嫌原来 32 像素、逐像素随机明暗，拉近了像马赛克），成簇着色（paint.js treeNeedleSurf）。
  // UV：一圈分 seg 块，每块在贴图里占一个槽，块在槽里是居中的等腰梯形，三圈（顶 / 腰 / 下沿）各按自己的真实周长 ÷ seg 宽（见 paint.js treeNeedleSurf）：
  // 贴图像素在树上是方的、横竖正交。原来整张长方形的图贴到上窄下宽的梯形上，顶上的像素被挤成细条，梯形拆成两个三角形以后还被拉成斜的菱形
  const TD = 64;
  const quadUV = (P, UV, N) => { const ix = P.map((p, j) => TG.vert(p, N[j], UV[j][0], UV[j][1])); TG.idx.push(ix[0], ix[3], ix[2], ix[0], ix[2], ix[1]); };
  tiers.forEach((t, ti) => {
    const seg = t.seg, rr = rng(5400 + ti), a0 = rr() * 6.283, [pH, pM, pT] = prof(t);
    const vMid = Math.round(Math.hypot(pM[0] - pT[0], pM[1] - pT[1]) * TD), H = vMid + Math.round(Math.hypot(pH[0] - pM[0], pH[1] - pM[1]) * TD);
    const Pt = 2 * Math.PI * pT[0] * TD, Pm = 2 * Math.PI * pM[0] * TD, Ph = 2 * Math.PI * t.rb * TD, W = Math.ceil(Ph) + 1, Wq = Ph / seg;
    const period = (y) => y <= vMid ? Pt + (Pm - Pt) * y / vMid : Pm + (Ph - Pm) * Math.min(1, (y - vMid) / (H - vMid));
    const Rt = A_(treeNeedleSurf(W, H, period, seg, 5500 + ti * 11, { snow: 0.16, ramp: R.tree, lift: 0.7, tipRo: 0.38, cav: 0.05 }), 0.5);      // 凹凸强度 0.5：簇的边上高低一跳，强了每格亮暗不一，又像噪点
    const jr = [], jy = [], jm = []; for (let i = 0; i < seg; i++) { jr.push(rr()); jy.push(rr()); jm.push(rr()); }
    const ring = { h: [], m: [], t: [], u: [], nh: [], nm: [], nt: [] };
    const nrm = (a, dr, dy) => { const l = Math.hypot(dr, dy) || 1, ny = dr / l, nr = dy / l; return [Math.sin(a) * nr, ny, Math.cos(a) * nr]; };
    for (let i = 0; i <= seg; i++) {
      const ii = i % seg, a = a0 + i / seg * Math.PI * 2, tip = ii % 2 === 0, big = ii % 4 === 0;
      const rh = t.rb * (tip ? (big ? 1.06 : 1.0) + jr[ii] * 0.08 : 0.84 + jr[ii] * 0.05), yh = t.y0 + (tip ? -(0.05 + jy[ii] * 0.08 + (big ? 0.04 : 0)) * Math.min(1, t.rb) : 0.06 * Math.min(1, t.rb));
      const rm = pM[0] * (0.97 + jm[ii] * 0.07);
      ring.h.push(P3(a, rh, yh)); ring.m.push(P3(a, rm, pM[1])); ring.t.push(P3(a, pT[0], pT[1]));
      ring.u.push(P3(a, Math.min(0.14, t.rb * 0.2), t.y0 + 0.22 * Math.min(1.2, t.rb)));
      ring.nt.push(nrm(a, pM[0] - pT[0], pT[1] - pM[1])); ring.nm.push(nrm(a, pH[0] - pT[0], pT[1] - pH[1])); ring.nh.push(nrm(a, (pH[0] - pM[0]) * (tip ? 0.8 : 1.2), pM[1] - pH[1]));
      if (tip && i < seg) tips.push({ p: P3(a, rh, yh), a, ti, big });
    }
    const D = [0, -1, 0];
    mark("tier", { cx, cz, y0: t.y0, y1: t.y1, ym: pM[1], rt: t.rt, i: ti }, () => {
    const uv = (P, i, side, v) => [Rt.x + (i + 0.5) * Wq + side * P / seg / 2, Rt.y + v];      // 第 i 块的槽里，左边（side = −1）/ 右边（+1）
    for (let i = 0; i < seg; i++) {
      quadUV([ring.t[i], ring.t[i + 1], ring.m[i + 1], ring.m[i]], [uv(Pt, i, -1, 0.02), uv(Pt, i, 1, 0.02), uv(Pm, i, 1, vMid), uv(Pm, i, -1, vMid)], [ring.nt[i], ring.nt[i + 1], ring.nm[i + 1], ring.nm[i]]);
      quadUV([ring.m[i], ring.m[i + 1], ring.h[i + 1], ring.h[i]], [uv(Pm, i, -1, vMid), uv(Pm, i, 1, vMid), uv(Ph, i, 1, H - 0.02), uv(Ph, i, -1, H - 0.02)], [ring.nm[i], ring.nm[i + 1], ring.nh[i + 1], ring.nh[i]]);
      TG.quad(ring.h[i], ring.h[i + 1], ring.u[i + 1], ring.u[i], sub(under, (under.w * i / seg) % (under.w - 4), 0, 4, under.h), { n: [D, D, D, D], tint: [0.5, 0.5, 0.56] });
    }
    });
  });
  // 树干、树座
  mark("trunk", null, () => { TG.cyl(cx, cz, 0.1, 0.9, 0.2, 0.16, 9, k.BARK, null); TG.cyl(cx, cz, 0.9, tiers[tiers.length - 1].y1 - 0.4, 0.16, 0.05, 7, k.BARK, null); });
  const STAND = tex("stand", () => { const S = new Surf(24, 8, [36, 92, 60], 0.4, 0.5); S.rect(0, 0, 24, 1, [200, 170, 80], { me: 1, ro: 0.3 }); S.rect(0, 6, 24, 1, [200, 170, 80], { me: 1, ro: 0.3 }); return S; });
  mark("stand", null, () => TG.cyl(cx, cz, TR.bedY, TR.bedY + 0.22, 0.34, 0.3, 12, STAND, STAND));
  // ---- 树裙：红丝绒，边上一圈金色的花纹带、白绒边，下摆一波一波 ----
  mark("skirt", null, () => {
    const r1 = 1.25, y = TR.bedY + 0.015, seg = 36;
    const SK = tex("skirt", () => { const W = Math.round(2 * r1 * T), S = fabric(W, W, [150, 18, 30], 5601, { weave: 0.06, fold: 1.2, fx: 4, fy: 4 });
      S.each(0, 0, W, W, (x, y2, i) => { const d = Math.hypot(x - W / 2 + 0.5, y2 - W / 2 + 0.5) / (W / 2), a = Math.atan2(y2 - W / 2, x - W / 2);
        if (d > 0.74 && d < 0.82) { const on = Math.floor((a + Math.PI) / (Math.PI * 2) * 40) % 2; S.c.set(on ? [214, 170, 70] : [120, 14, 24], i * 3); S.me[i] = on ? 0.8 : 0; S.ro[i] = on ? 0.3 : 0.8; S.hh[i] = on ? 0.6 : 0; } });
      return S; }, 0.6);
    const W = SK.w, uv = (x, z) => [clamp((x - cx + r1) * T, 0.5, W - 0.5), clamp((z - cz + r1) * T, 0.5, W - 0.5)];
    const rim = (a) => r1 * (1 + 0.05 * Math.sin(a * 9));
    for (let i = 0; i < seg; i++) { const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, p = P3(a1, rim(a1), y), q = P3(a0, rim(a0), y), c = [cx, y + 0.03, cz];
      TG.tri(c, [p[0], y + 0.005, p[2]], [q[0], y + 0.005, q[2]], SK, [uv(cx, cz), uv(p[0], p[2]), uv(q[0], q[2])]); }
    const FUR = tex("fur", () => { const S = new Surf(48, 6, [240, 236, 228], 0.95); S.each(0, 0, 48, 6, (x, y2, i) => { const g = hash2(x, y2, 5602); S.c.set(pick(R.snow, 3.4 + (g - 0.5) * 1.6 + (y2 === 0 ? 1 : 0)), i * 3); S.hh[i] = g * 2; }); return S; }, 0.8);
    for (let i = 0; i < seg; i++) { const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, o0 = P3(a0, rim(a0) + 0.04, y), o1 = P3(a1, rim(a1) + 0.04, y), t0 = P3(a0, rim(a0) - 0.02, y + 0.05), t1 = P3(a1, rim(a1) - 0.02, y + 0.05);
      TG.quad(t1, t0, o0, o1, sub(FUR, (i * 4) % 44, 0, 4, 6), { n: [[Math.sin(a1) * 0.6, 0.8, Math.cos(a1) * 0.6], [Math.sin(a0) * 0.6, 0.8, Math.cos(a0) * 0.6], [Math.sin(a0), 0.3, Math.cos(a0)], [Math.sin(a1), 0.3, Math.cos(a1)]] }); }
  });

  // ---- 垂弧：每层在外表面上一圈挂点，挂点之间垂下来 ----
  const swag = (y, n, sag, a0, step, fn) => {
    for (let s = 0; s < n; s++) {
      const aA = a0 + s / n * Math.PI * 2, aB = a0 + (s + 1) / n * Math.PI * 2, L = (aB - aA) * envR(tiers, y), m = Math.max(2, Math.round(L / step));
      for (let j = 0; j < m; j++) { const f = j / m, a = aA + (aB - aA) * f, yy = y - sag * Math.sin(Math.PI * f), r = envR(tiers, yy) + 0.025; fn(P3(a, r, yy), a, s, j, f); }
    }
  };
  const visBand = (ti) => { const t = tiers[ti], nx = tiers[ti + 1]; return [t.y0, nx ? nx.y0 : t.y1]; };
  // 金色珠链
  const BEAD = flat("bead", [240, 192, 84], 0.3, 0.35, 0.08), BEAD2 = flat("bead2", [250, 232, 190], 0.25, 0.3, 0.06);      // 金珠子：金属度别太高（夜里四周是黑的，全金属只映出一片黑）
  for (let ti = 0; ti < tiers.length - 2; ti++) {
    const [ya, yb] = visBand(ti), y = ya + (yb - ya) * 0.42, n = Math.max(4, Math.round(2 * Math.PI * envR(tiers, y) / 1.05));
    const bd = { n: 0, ti };      // 一圈珠链是一段（n 颗，每颗一样多的顶点）：入场时顺着绕上去
    mark("beads", bd, () => swag(y, n, 0.16 * Math.min(1, tiers[ti].rb), rnd() * 6.28, 0.042, (p, a, s, j) => { const b = 0.016; bd.n++; TG.box(p[0] - b, p[0] + b, p[1] - b, p[1] + b, p[2] - b, p[2] + b, { all: j % 5 === 0 ? BEAD2 : BEAD }, {}); }));
  }
  // 大彩灯：另一圈垂弧（挂在上一层伞的下沿底下一点），每 0.19 格一颗；灯珠之间一根电线
  const bulbs = [], wire = [];
  for (let ti = 0; ti < tiers.length - 1; ti++) {
    const [ya, yb] = visBand(ti), y = ya + (yb - ya) * 0.78, n = Math.max(3, Math.round(2 * Math.PI * envR(tiers, y) / 1.25)), a0 = rnd() * 6.28;
    let prev = null;
    swag(y, n, 0.2 * Math.min(1, tiers[ti].rb), a0, 0.19, (p, a, s, j) => {
      const i = bulbs.length, q = [p[0] + Math.sin(a) * 0.015, p[1] - 0.02, p[2] + Math.cos(a) * 0.015];
      bulbs.push({ p: q, c: BULB_COL[(i + ti) % 5], seed: (i % 2) * 0.5 + rnd() * 0.49, ph: clamp(q[1] / 6, 0, 1) + a * 0.002, s: 1.1 });
      if (prev) wire.push(prev, p); prev = p;
    });
  }
  // 满树的小暖光（不照针叶，只发光、一闪一闪）
  const fairy = [];
  for (let tries = 0; tries < 2000 && fairy.length < 300; tries++) {
    const y = 0.65 + rnd() * (tiers[tiers.length - 1].y1 - 0.9), a = rnd() * Math.PI * 2, r = envR(tiers, y); if (r < 0.1) continue;
    const ti = tiers.findIndex((t, i) => y >= t.y0 && y < (tiers[i + 1] ? tiers[i + 1].y0 : t.y1)); if (ti < 0) continue;
    const p = P3(a, r * (0.94 + rnd() * 0.06) + 0.02, y);
    fairy.push({ p, c: rnd() < 0.85 ? [1, 0.74, 0.42] : [1, 0.86, 0.66], seed: rnd(), ph: rnd(), s: 0.55 + rnd() * 0.25, fairy: 1 });
  }
  // ---- 挂件 ----
  const taken = bulbs.map((b) => b.p);
  const free = (p, d) => !taken.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < d);
  const onSurf = (minY, maxY, pad) => { for (let n = 0; n < 60; n++) { const y = minY + rnd() * (maxY - minY), a = rnd() * Math.PI * 2, r = envR(tiers, y); if (r < 0.15) continue; const p = P3(a, r + pad, y); if (free(p, pad * 2 + 0.07)) return { p, a, y, r }; } return null; };
  // 彩球：五种花样 × 几种颜色
  const COLS = [[188, 22, 32], [212, 164, 52], [192, 198, 210], [34, 78, 186], [122, 26, 48], [24, 110, 72], [204, 90, 150]];
  const ornTex = (ci, kind) => tex("orn" + ci + "_" + kind, () => {
    const c = COLS[ci], c2 = COLS[(ci + 2) % COLS.length], S = new Surf(20, 10, c, kind === 3 ? 0.65 : 0.2, kind === 3 ? 0.1 : 0.6);
    S.each(0, 0, 20, 10, (x, y, i) => { const g = hash2(x, y, 5700 + ci * 7 + kind), kk = 1.22 - y * 0.075 + (g - 0.5) * 0.05; S.c[i * 3] *= kk; S.c[i * 3 + 1] *= kk; S.c[i * 3 + 2] *= kk;
      if (kind === 1 && (y === 4 || y === 5)) { S.c.set(c2, i * 3); }                                                  // 条纹
      if (kind === 1 && (y === 3 || y === 6) && x % 2 === 0) S.c.set([236, 220, 160], i * 3);
      if (kind === 2 && g > 0.82) { S.c.set([255, 246, 220], i * 3); S.ro[i] = 0.05; S.me[i] = 1; }                         // 闪粉
      if (kind === 3 && hash2(x >> 1, y >> 1, 5710 + ci) > 0.78 && ((x + y) & 1)) { S.c.set([244, 248, 255], i * 3); S.ro[i] = 0.8; }   // 磨砂 + 雪花点
      if (kind === 4 && y >= 3 && y <= 6 && (x + y) % 4 === 0) S.c.set([236, 212, 120], i * 3); });                        // 金色斜纹
    S.rect(0, 0, 20, 1, [214, 190, 110], { me: 1, ro: 0.3 });
    return S; }, 0.25);
  const CAP = flat("ornCap2", [206, 180, 104], 0.28, 1);
  let nOrn = 0;
  for (let i = 0; i < 96; i++) {
    const big = i < 26, small = i >= 64, rad = big ? 0.12 + rnd() * 0.04 : small ? 0.055 + rnd() * 0.02 : 0.08 + rnd() * 0.03;
    const top = big ? 2.6 : small ? 5.4 : 4.6, s = onSurf(0.55, top, rad * 0.7); if (!s) continue;
    const p = [s.p[0], s.p[1] - rad * 0.3, s.p[2]]; taken.push(p); nOrn++;
    mark("orn", null, () => {
    k.sphere(TG, p[0], p[1], p[2], rad, rad * 1.02, rad, ornTex(Math.floor(rnd() * COLS.length), Math.floor(rnd() * 5)), 10, 7);
    TG.cyl(p[0], p[2], p[1] + rad * 0.92, p[1] + rad * 1.22, rad * 0.3, rad * 0.28, 6, CAP, CAP); });
  }
  // 玻璃冰柱：挂在大枝尖下面
  const ICE = tex("iceOrn", () => { const S = iceSurf(8, 16, 5801); S.each(0, 0, 8, 16, (x, y, i) => { S.me[i] = 0.5; S.ro[i] = 0.06; if ((x + y) % 5 === 0) S.c.set([236, 246, 255], i * 3); }); return S; }, 0.4);
  for (const tp of tips) { if (!tp.big || tp.ti > 6 || rnd() > 0.55) continue;
    const p = [tp.p[0] - Math.sin(tp.a) * 0.04, tp.p[1] - 0.08, tp.p[2] - Math.cos(tp.a) * 0.04];
    if (!free(p, 0.12)) continue; taken.push(p);
    mark("orn", null, () => { k.sphere(TG, p[0], p[1], p[2], 0.028, 0.06, 0.028, ICE, 6, 5); TG.cyl(p[0], p[2], p[1] - 0.2, p[1] - 0.04, 0.003, 0.024, 6, ICE, null); TG.cyl(p[0], p[2], p[1] + 0.05, p[1] + 0.075, 0.012, 0.012, 5, CAP, CAP); }); }
  // 拐杖糖：红白斜纹，一根直杆 + 顶上一个弯钩，贴着外表面挂
  const CANE = tex("cane", () => { const S = new Surf(4, 16, [246, 242, 236], 0.3); S.each(0, 0, 4, 16, (x, y, i) => { if ((x + y) % 6 < 2) S.c.set([206, 22, 34], i * 3); }); return S; }, 0.3);
  for (let i = 0; i < 14; i++) { const s = onSurf(0.8, 4.2, 0.05); if (!s) continue; taken.push(s.p); const [x, y, z] = s.p;
    const rz = (rnd() - 0.5) * 0.4; mark("orn", null, () => TG.at(x, y, z, s.a, 0, rz, () => { const b = 0.014;
      TG.box(x - b, x + b, y - 0.15, y + 0.02, z - b, z + b, { all: CANE }, {});
      for (let q = 0; q <= 6; q++) { const an = Math.PI * q / 6, hx = x + 0.035 - Math.cos(an) * 0.035, hy = y + 0.02 + Math.sin(an) * 0.035; TG.box(hx - b, hx + b, hy - b, hy + b, z - b, z + b, { all: sub(CANE, 0, q * 2, 4, 4) }, {}); } })); }
  // 松果：一颗颗鳞片，尖上一点雪
  const CONE = tex("pinecone", () => { const S = new Surf(12, 10, [92, 58, 34], 0.85); S.each(0, 0, 12, 10, (x, y, i) => { const u = (x + (y & 1) * 2) % 4; S.c.set(pick(R.bark, u === 0 ? 0.4 : 2.2 + (hash2(x, y, 5901) - 0.5)), i * 3); S.hh[i] = u === 0 ? -1 : 1; if (y <= 1) S.c.set(pick(R.snow, 4), i * 3); }); return S.cavity(0.1); }, 0.8);
  for (let i = 0; i < 12; i++) { const s = onSurf(0.7, 4.8, 0.05); if (!s) continue; taken.push(s.p); mark("orn", null, () => k.sphere(TG, s.p[0], s.p[1] - 0.02, s.p[2], 0.04, 0.065, 0.04, CONE, 8, 6)); }
  // 小金星（压出来的金属片：正反两面的五角星 + 侧边）
  const GOLD = flat("goldStar", [228, 182, 62], 0.2, 1, 0.1), SILV = flat("silvStar", [222, 226, 236], 0.2, 1, 0.08);
  const star5 = (x, y, z, a, r, M) => TG.at(x, y, z, a, 0, rnd() * 0.6 - 0.3, () => {
    const pts = []; for (let q = 0; q < 10; q++) { const an = Math.PI / 2 + q * Math.PI / 5, rr = q % 2 ? r * 0.45 : r; pts.push([x + Math.cos(an) * rr, y + Math.sin(an) * rr]); }
    const d = 0.012, uv = [[2, 2], [5, 2], [5, 5]];
    for (let q = 0; q < 10; q++) { const p0 = pts[q], p1 = pts[(q + 1) % 10];
      TG.tri([x, y, z + d * 1.6], [p0[0], p0[1], z + d], [p1[0], p1[1], z + d], M, uv); TG.tri([x, y, z - d * 1.6], [p1[0], p1[1], z - d], [p0[0], p0[1], z - d], M, uv);
      TG.quad([p0[0], p0[1], z + d], [p1[0], p1[1], z + d], [p1[0], p1[1], z - d], [p0[0], p0[1], z - d], M); } });
  for (let i = 0; i < 16; i++) { const s = onSurf(0.8, 5.0, 0.04); if (!s) continue; taken.push(s.p); const r = 0.06 + rnd() * 0.03; mark("orn", null, () => star5(s.p[0], s.p[1], s.p[2], s.a, r, i % 3 ? GOLD : SILV)); }
  // 红丝绒蝴蝶结
  const VEL = tex("velvet", () => { const S = fabric(12, 8, [176, 16, 30], 5951, { weave: 0.08, fold: 1.4, fx: 2, fy: 3, ro: 0.75 }); S.rect(0, 0, 12, 1, [222, 60, 70]); return S; }, 0.8);
  for (let i = 0; i < 14; i++) { const s = onSurf(0.9, 5.2, 0.05); if (!s) continue; taken.push(s.p); const [x, y, z] = s.p, w = 0.06 + rnd() * 0.02;
    mark("orn", { p: [x, y + 0.02, z] }, () => TG.at(x, y, z, s.a, 0, 0, () => {
      for (const sg of [-1, 1]) { TG.at(x, y, z, 0, 0, sg * 0.55, () => TG.box(Math.min(x + sg * 0.01, x + sg * w), Math.max(x + sg * 0.01, x + sg * w), y - 0.02, y + 0.02, z - 0.012, z + 0.02, { all: VEL }, { bevel: 0.006 }));
        TG.at(x, y, z, 0, 0, sg * 0.35, () => TG.box(x + sg * 0.006 - 0.008, x + sg * 0.006 + 0.008, y - 0.1, y, z - 0.008, z + 0.012, { all: VEL }, {})); }
      TG.box(x - 0.016, x + 0.016, y - 0.02, y + 0.02, z - 0.012, z + 0.026, { all: VEL }, { bevel: 0.006 }); })); }

  // 金铃铛：往下张开的铃身 + 一圈铃口 + 底下一颗铃舌，顶上一个小红结
  const BELL = flat("bell", [226, 182, 70], 0.22, 0.85, 0.08), RIBN = flat("bellRib", [190, 24, 34], 0.6);
  for (let i = 0; i < 12; i++) { const s = onSurf(0.9, 4.6, 0.06); if (!s) continue; taken.push(s.p); const [x, y, z] = s.p, r = 0.05 + rnd() * 0.015;
    mark("orn", null, () => { TG.cyl(x, z, y - r * 1.1, y + r * 0.5, r, r * 0.35, 9, BELL, BELL); TG.cyl(x, z, y - r * 1.25, y - r * 1.1, r * 1.12, r * 1.05, 9, BELL, null);
    k.sphere(TG, x, y - r * 1.35, z, r * 0.3, r * 0.3, r * 0.3, BELL, 5, 3); TG.box(x - 0.025, x + 0.025, y + r * 0.5, y + r * 0.5 + 0.02, z - 0.012, z + 0.012, { all: RIBN }, {}); }); }
  // 姜饼人：烤成棕色的小人（头、身子、胳膊、腿），白糖霜画的眼睛、纽扣和手脚上的波浪线
  const GB = tex("ginger", () => { const S = new Surf(8, 8, [168, 96, 46], 0.8); S.each(0, 0, 8, 8, (x, y, i) => { const g = hash2(x, y, 5961); S.c[i * 3] *= 0.92 + g * 0.16; S.c[i * 3 + 1] *= 0.92 + g * 0.16; S.c[i * 3 + 2] *= 0.9 + g * 0.14; }); return S; }, 0.5);
  const ICING = flat("icing", [248, 244, 236], 0.4), BTN = flat("gbBtn", [200, 30, 40], 0.4);
  for (let i = 0; i < 9; i++) { const s = onSurf(0.9, 4.4, 0.04); if (!s) continue; taken.push(s.p); const [x, y, z] = s.p, d = 0.012;
    const rz = (rnd() - 0.5) * 0.5; mark("orn", null, () => TG.at(x, y, z, s.a, 0, rz, () => {
      const B = (x0, x1, y0, y1, R0 = GB, dz = 0) => TG.box(x + x0, x + x1, y + y0, y + y1, z - d + dz, z + d + dz, { all: R0 }, { bevel: 0.004 });
      B(-0.028, 0.028, 0.03, 0.082); B(-0.03, 0.03, -0.05, 0.032); B(-0.07, 0.07, -0.005, 0.022); B(-0.03, -0.004, -0.11, -0.045); B(0.004, 0.03, -0.11, -0.045);
      for (const ex of [-0.012, 0.012]) B(ex - 0.005, ex + 0.005, 0.054, 0.064, ICING, 0.004);
      for (const by of [0.008, -0.022]) B(-0.006, 0.006, by - 0.006, by + 0.006, BTN, 0.004);
      for (const hx of [-0.062, 0.052]) B(hx, hx + 0.01, -0.002, 0.02, ICING, 0.004); })); }
  // 白色雪花片：三根细条交成六个角，每个角上再分两个小叉
  const FLK = flat("flake", [242, 246, 252], 0.3, 0.2);
  for (let i = 0; i < 12; i++) { const s = onSurf(1.0, 5.2, 0.04); if (!s) continue; taken.push(s.p); const [x, y, z] = s.p, r = 0.055 + rnd() * 0.025;
    const rz = rnd(); mark("orn", null, () => TG.at(x, y, z, s.a, 0, rz, () => { for (let q = 0; q < 3; q++) TG.at(x, y, z, 0, 0, q * Math.PI / 3, () => { TG.box(x - r, x + r, y - 0.006, y + 0.006, z - 0.006, z + 0.006, { all: FLK }, {});
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) TG.at(x + sx * r * 0.6, y, z, 0, 0, sx * sy * 0.8, () => TG.box(x + sx * r * 0.6 - 0.018, x + sx * r * 0.6 + 0.018, y - 0.004, y + 0.004, z - 0.005, z + 0.005, { all: FLK }, {})); }); })); }

  out.bulbs.push(...bulbs);
  out.solids.push([cx - 1.8, cx + 1.8, cz - 1.8, cz + 1.8, 0.6]);
  out.hm.push(["tree", cx, cz, tiers, envR]);
  return { bulbs, fairy, wire, tips, nOrn };
}
