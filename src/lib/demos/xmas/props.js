// 圣诞雪夜的构件：岛、礼物、树台、小松树、路灯、雪人、长椅、雪橇、木牌、栅栏、柴堆（圣诞树本身在 tree.js）。
// 全是 Geo 拼的几何 + paint.js 画的像素材质。坐标：x = 东，z = 南（镜头默认在东南往西北看），y = 高；单位“格”，每格 32 个贴图像素。
// 收集到 kit.out 里：lights（真灯）、glows / nglows（光晕）、solids（环境光图和碰撞）、bulbs（树上的灯珠）、eaveBulbs（屋檐的灯串）、
// smoke（烟囱）、spots（夜里的动态灯槽）、hm（飘雪的高度图要知道的东西：[类型, ...]）
import { T, rng, hash2, fbm, clamp } from "./hd/lib.js";
import { Surf, sub, pick } from "./hd/tex.js";
import { wood, fabric, metal } from "./hd/kit.js";
import { R, snowSurf, snowSide, needleSurf, barkSurf, logEnd, stoneSurf, ironSurf, iceSurf, giftSide, giftTop } from "./paint.js";

export const BULB_COL = [[1.0, 0.68, 0.34], [1.0, 0.14, 0.1], [0.16, 1.0, 0.3], [0.28, 0.48, 1.0], [1.0, 0.58, 0.08]];      // 暖白、红、绿、蓝、琥珀（线性颜色）

export function makeXmasKit(atlas, G, TG, GG) {
  const A_ = (S, b) => atlas.add(S, b), cache = new Map();
  const tex = (k, fn, b) => { let r = cache.get(k); if (!r) cache.set(k, r = A_(fn(), b)); return r; };
  const flat = (k, col, ro = 0.8, me = 0, n = 0.05) => tex("flat" + k, () => new Surf(8, 8, col, ro, me).grain(0, 0, 8, 8, n, 7));
  const em = (k, col, e, ro = 0.3) => tex("em" + k, () => { const S = new Surf(8, 8, col, ro); S.emit(0, 0, 8, 8, e); return S; });
  const out = { lights: [], glows: [], nglows: [], solids: [], bulbs: [], eaveBulbs: [], smoke: [], spots: [], hm: [] };
  const SNOWT = tex("snowT", () => snowSurf(16, 16, 501), 0.45), SNOWS = tex("snowS", () => snowSide(16, 6, 502), 0.6);
  const BARK = tex("bark", () => barkSurf(24, 32, 911), 0.7), IRON = tex("iron", () => ironSurf(16, 16, 931)), ICE = tex("ice", () => iceSurf(4, 16, 941), 0.3);
  const k = { A_, tex, flat, em, out, SNOWT, SNOWS, BARK, IRON, ICE };
  // 换一份几何接着画（入场动画要每件东西单独一个网格：下面这些构件都画进闭包里的 G，换掉它就画进新的那份）
  k.setG = (g) => { G = g; }; k.getG = () => G;
  // 入场动画（intro.js）用：fn 里画进几何 g 的那一段顶点记成一“段”（g.segs），kind 决定这一段怎么长出来，d 是附带的数据（比如一层伞的轴心、高度）。
  // 段可以套着记（礼物套在雪橇里）：顶点归最小的那一段；没记进任何一段的顶点算这件东西的 "rest"
  // d.p = 指定的支点（不给就按这一段的包围盒算）：和顶点一样，要换算掉外面套着的 Geo.at 变换
  k.seg = (kind, fn, d, g = G) => { const v0 = g.p.length / 3, xf = g.xf; fn(); const s = { kind, v0, v1: g.p.length / 3, ...d };      // d 在 fn 之后才读（珠链的颗数是画的时候数的）
    if (s.p && xf) { const e = xf.elements, [x, y, z] = s.p; s.p = [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; }
    (g.segs || (g.segs = [])).push(s); };

  // 椭球（经纬网格）：u 绕一圈，v 从顶到底
  k.sphere = (g, cx, cy, cz, rx, ry, rz, Rt, nu = 10, nv = 6, o = {}) => {
    const P = (i, j) => { const a = i / nu * Math.PI * 2, f = j / nv * Math.PI; return [cx + Math.sin(a) * Math.sin(f) * rx, cy + Math.cos(f) * ry, cz + Math.cos(a) * Math.sin(f) * rz]; };
    const N = (i, j) => { const a = i / nu * Math.PI * 2, f = j / nv * Math.PI, n = [Math.sin(a) * Math.sin(f) / rx, Math.cos(f) / ry, Math.cos(a) * Math.sin(f) / rz], l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) g.quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), sub(Rt, Rt.w * i / nu, Rt.h * j / nv, Rt.w / nu, Rt.h / nv), { n: [N(i, j), N(i + 1, j), N(i + 1, j + 1), N(i, j + 1)], tint: o.tint });
  };
  // 冰凌：两片交叉的三角（正反面都建：世界材质只画正面）
  k.icicle = (g, x, y, z, len, w) => {
    const tip = [x, y - len, z], uv = [[0, 0], [3, 0], [1.5, 15]];
    g.tri([x + w, y, z], [x - w, y, z], tip, ICE, uv); g.tri([x - w, y, z], [x + w, y, z], tip, ICE, uv);
    g.tri([x, y, z - w], [x, y, z + w], tip, ICE, uv); g.tri([x, y, z + w], [x, y, z - w], tip, ICE, uv);
  };
  // 一块积雪（盖在东西顶上）：顶面雪、侧面雪檐，顶边倒圆
  k.snowCap = (g, x0, x1, y, th, z0, z1, ov = 0.015) => g.box(x0 - ov, x1 + ov, y, y + th, z0 - ov, z1 + ov, { top: SNOWT, all: SNOWS }, { bevel: Math.min(th * 0.6, 0.03) });

  // ================= 岛 =================
  // 一块圆形的雪岛：顶面一整张地面图（会映出倒影），岛沿一圈鼓出来的雪檐（下面挂冰凌），侧面是岩石，底下挂几块多面体的大石头
  k.island = (r, y1, groundS) => {
    const top = A_(groundS, 0.55), N = 72, W = groundS.w;
    const uvT = (x, z) => [clamp((x + r) * T, 0.5, W - 0.5), clamp((z + r) * T, 0.5, W - 0.5)];
    const ring = (rr, y) => { const P = []; for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2; P.push([Math.sin(a) * rr, y, Math.cos(a) * rr, Math.sin(a), Math.cos(a)]); } return P; };
    const r0 = ring(r - 0.05, 0), r1 = ring(r + 0.035, -0.07), r2 = ring(r - 0.01, -0.12), r3 = ring(r * 0.97, y1);
    for (let i = 0; i < N; i++) { const p = r0[i], q = r0[i + 1]; GG.tri([0, 0, 0], [p[0], 0, p[2]], [q[0], 0, q[2]], top, [uvT(0, 0), uvT(p[0], p[2]), uvT(q[0], q[2])], { flag: 2 }); }
    const lipT = tex("islLip", () => snowSide(64, 6, 951), 0.6), lipU = tex("islLipU", () => snowSurf(64, 4, 952, { tone: 1.8 }), 0.4);
    const sideS = tex("islSide", () => { const W2 = 512, H2 = Math.round((-0.12 - y1) * T) + 2, S = new Surf(W2, H2);
      S.each(0, 0, W2, H2, (x, y, i) => { const g = hash2(x, y, 961), n = fbm(x / 9, y / 5, 3, 963), col = pick(R.rock, 2.6 - y / H2 * 2 + (n - 0.5) * 1.8 + (g - 0.5) * 0.6); S.c.set(col, i * 3); S.hh[i] = (n - 0.5) * 2 + g * 0.4; S.ro[i] = 0.85; });
      for (let x = 0; x < W2; x++) { const L = Math.floor(fbm(x / 3, 2, 2, 965) * 6 + 1); for (let y = 0; y < L; y++) S.px(x, y, pick(R.snow, 3.5 - y * 0.5), { h: 1, ro: 0.9 }); }
      return S.cavity(0.1); }, 0.8);
    let acc = 0;
    for (let i = 0; i < N; i++) {
      const a = r0[i], b = r0[i + 1], c1 = r1[i], d1 = r1[i + 1], c2 = r2[i], d2 = r2[i + 1], c3 = r3[i], d3 = r3[i + 1], len = Math.hypot(b[0] - a[0], b[2] - a[2]) * 1.05, u0 = (acc * T) % (sideS.w - 40); acc += len;
      const n0 = [a[3], 0, a[4]], n1 = [b[3], 0, b[4]], m0 = [a[3] * 0.6, 0.8, a[4] * 0.6], m1 = [b[3] * 0.6, 0.8, b[4] * 0.6], dn0 = [a[3] * 0.4, -0.9, a[4] * 0.4], dn1 = [b[3] * 0.4, -0.9, b[4] * 0.4];
      GG.quad(a.slice(0, 3), b.slice(0, 3), d1.slice(0, 3), c1.slice(0, 3), sub(lipT, (i * 7) % 56, 0, 8, 6), { n: [m0, m1, n1, n0] });
      GG.quad(c1.slice(0, 3), d1.slice(0, 3), d2.slice(0, 3), c2.slice(0, 3), sub(lipU, (i * 7) % 56, 0, 8, 4), { n: [dn0, dn1, dn1, dn0] });
      GG.quad(c2.slice(0, 3), d2.slice(0, 3), d3.slice(0, 3), c3.slice(0, 3), sub(sideS, u0, 0, Math.max(1, len * T), sideS.h), { n: [n0, n1, n1, n0] });
      GG.tri([0, y1, 0], d3.slice(0, 3), c3.slice(0, 3), sideS, [[2, sideS.h - 2], [4, sideS.h - 2], [3, sideS.h - 2]]);
    }
    // 雪檐下挂的冰凌
    const rr = rng(971);
    for (let a = 0; a < Math.PI * 2; a += 0.035 + rr() * 0.05) { if (rr() < 0.35) continue; const s = Math.sin(a), c = Math.cos(a), R0 = r + 0.012; k.icicle(GG, s * R0, -0.09, c * R0, 0.08 + rr() * rr() * 0.42, 0.016 + rr() * 0.012); }
    // 底下挂的石头
    const rockR = tex("rock", () => { const Q = new Surf(32, 32); Q.each(0, 0, 32, 32, (x, y, i) => { const g = hash2(x, y, 981), n = fbm(x / 6, y / 6, 3, 983); Q.c.set(pick(R.rock, 1.2 + (n - 0.5) * 2.2 + (g - 0.5) * 0.6), i * 3); Q.hh[i] = n * 3; Q.ro[i] = 0.9; }); return Q.cavity(0.1); }, 0.9);
    const r2r = rng(991);
    for (const [x, y, z, w, hh, d, nn] of [[-1.4, -0.95, 0.4, 3.6, 0.6, 3.2, 8], [1.9, -0.9, -0.6, 3.0, 0.5, 2.8, 7], [0.2, -1.5, 0.1, 2.2, 0.6, 2.0, 7], [0.4, -2.2, -0.1, 1.1, 0.5, 1.0, 6], [-2.6, -0.85, -1.8, 1.6, 0.4, 1.4, 6]]) {
      const yt = y1 + 0.02, ym = y - hh * 0.2, tp = [], md = [], apex = [x + (r2r() - 0.5) * w * 0.3, y - hh * 1.7, z + (r2r() - 0.5) * d * 0.3];
      for (let q = 0; q < nn; q++) { const a = Math.PI / 2 - q / nn * Math.PI * 2, j = 0.85 + r2r() * 0.3; tp.push([x + Math.cos(a) * w * 0.55 * j, yt, z + Math.sin(a) * d * 0.55 * j]); md.push([x + Math.cos(a + 0.2) * w * 0.42 * j, ym + (r2r() - 0.5) * hh * 0.5, z + Math.sin(a + 0.2) * d * 0.42 * j]); }
      for (let q = 0; q < nn; q++) { const q1 = (q + 1) % nn, u = (q * 4) % 28;
        GG.tri(tp[q], md[q], md[q1], rockR, [[u, 0], [u, 16], [u + 4, 16]]); GG.tri(tp[q], md[q1], tp[q1], rockR, [[u, 0], [u + 4, 16], [u + 4, 0]]); GG.tri(md[q], apex, md[q1], rockR, [[u, 16], [u + 2, 31], [u + 4, 16]]); }
    }
  };

  // ================= 针叶伞（圣诞树 / 小松树的一层）=================
  // t = { y0 下沿, y1 顶, rb 下沿半径, rt 顶半径, seg 段数（偶数：尖、凹交替）}。下沿是一圈锯齿：单数段的尖往下垂、往外伸，双数段往里收
  k.tier = (g, cx, cz, t, Rt, seed, Ru) => {
    const seg = t.seg, rnd = rng(seed), a0 = rnd() * 6.283, jr = [], jy = [];
    for (let i = 0; i < seg; i++) { jr.push(rnd()); jy.push(rnd()); }
    const kk = (t.rb - t.rt) / (t.y1 - t.y0), nl = Math.hypot(1, kk), hem = [], top = [], nrm = [], und = [];
    for (let i = 0; i <= seg; i++) {
      const ii = i % seg, a = a0 + i / seg * Math.PI * 2, tip = ii % 2 === 0, s = Math.sin(a), c = Math.cos(a);
      const rr = t.rb * (tip ? 1.04 + jr[ii] * 0.07 : 0.83 + jr[ii] * 0.06), yy = t.y0 + (tip ? -0.07 - jy[ii] * 0.07 * t.rb : 0.05 * t.rb);
      hem.push([cx + s * rr, yy, cz + c * rr]); top.push([cx + s * t.rt, t.y1, cz + c * t.rt]);
      const up = tip ? kk * 0.9 : kk * 1.35, l = Math.hypot(1, up); nrm.push([s / l, up / l, c / l]);
      und.push([cx + s * Math.min(0.12, t.rb * 0.2), t.y0 + 0.2 * t.rb, cz + c * Math.min(0.12, t.rb * 0.2)]);
    }
    const D = [0, -1, 0];
    for (let i = 0; i < seg; i++) {
      const u0 = Rt.w * i / seg, du = Rt.w / seg;
      g.quad(top[i], top[i + 1], hem[i + 1], hem[i], sub(Rt, u0, 0, du, Rt.h), { n: [nrm[i], nrm[i + 1], nrm[i + 1], nrm[i]] });
      g.quad(hem[i], hem[i + 1], und[i + 1], und[i], sub(Ru, (Ru.w * i / seg) % Ru.w, 0, Math.min(du, Ru.w), Ru.h), { n: [D, D, D, D], tint: [0.5, 0.5, 0.55] });
    }
    void nl;
  };
  // 一棵松树的外表面半径（高度 y 处）：各层里最大的那个
  k.envR = (tiers, y) => { let r = 0; for (const t of tiers) if (y >= t.y0 && y <= t.y1) r = Math.max(r, t.rb + (t.rt - t.rb) * (y - t.y0) / (t.y1 - t.y0)); return r; };

  // 树下的礼物盒：盒身（花纹纸 + 正中一道丝带）、盒顶（十字丝带）、蝴蝶结（两个斜着翘起的环 + 中间一个结）
  k.present = (g, x, z, y0, w, d, h, ang, col, rib, pat, seed) => {
    const key = [col, rib, pat, w, d, h].join("_"), wp = Math.max(4, Math.round(w * T)), dp = Math.max(4, Math.round(d * T)), hp = Math.max(4, Math.round(h * T));
    const sw = tex("gs" + key, () => giftSide(wp, hp, col, rib, pat, seed)), sd = tex("gd" + key, () => giftSide(dp, hp, col, rib, pat, seed + 1)), tp = tex("gt" + key, () => giftTop(wp, dp, col, rib, pat, seed + 2));
    const RIB = flat("rib" + rib.join(), rib, 0.3, 0.2);
    k.seg("present", () => g.at(x, y0, z, ang, 0, 0, () => {
      g.box(x - w / 2, x + w / 2, y0, y0 + h, z - d / 2, z + d / 2, { top: tp, s: sw, n: sw, e: sd, w: sd }, { bevel: 0.008 });
      const yt = y0 + h, s = Math.min(1, w / 0.3);
      for (const sg of [-1, 1]) g.at(x, yt, z, 0, 0, sg * 0.75, () => g.box(Math.min(x + sg * 0.012, x + sg * 0.075 * s), Math.max(x + sg * 0.012, x + sg * 0.075 * s), yt, yt + 0.026, z - 0.024, z + 0.024, { all: RIB }, {}));
      g.box(x - 0.02, x + 0.02, yt, yt + 0.03, z - 0.026, z + 0.026, { all: RIB }, {});
    }), null, g);
  };
  // 树周围一圈石砌矮台（顶上盖雪），里面是一层厚雪
  k.treeBed = (cx, cz, r0, r1, h, fill) => {
    const seg = 28, side = tex("bedSide", () => stoneSurf(Math.round(2 * Math.PI * r1 * T), Math.round(h * T), 601, { bh: 4, bw: 9 }), 0.7);
    const P = (a, r, y) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
    G.cyl(cx, cz, 0, h, r1, r1, seg, side, null);
    const inner = tex("bedIn", () => stoneSurf(Math.round(2 * Math.PI * r0 * T), Math.round((h - fill + 0.04) * T), 602, { bh: 4, bw: 9 }), 0.7);
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, du = inner.w / seg, du2 = SNOWT.w / 4;
      G.quad(P(a0, r0, h), P(a1, r0, h), P(a1, r0, fill - 0.04), P(a0, r0, fill - 0.04), sub(inner, du * i, 0, du, inner.h), { n: [[-Math.cos(a0), 0, -Math.sin(a0)], [-Math.cos(a1), 0, -Math.sin(a1)], [-Math.cos(a1), 0, -Math.sin(a1)], [-Math.cos(a0), 0, -Math.sin(a0)]] });
      G.quad(P(a1, r0, h), P(a0, r0, h), P(a0, r1, h), P(a1, r1, h), sub(SNOWT, (i % 4) * du2, 0, du2, 9));
    }
    G.cyl(cx, cz, h, h + 0.05, r1 + 0.02, r1 - 0.05, seg, SNOWS, null);
    G.cyl(cx, cz, h, h + 0.04, r0 + 0.05, r0 - 0.01, seg, SNOWS, null);
    const fillT = tex("bedFill", () => snowSurf(Math.round(2 * r0 * T), Math.round(2 * r0 * T), 603, { tone: 3.2 }), 0.45), Wf = fillT.w;
    const uv = (x, z) => [clamp((x - cx + r0) * T, 0.5, Wf - 0.5), clamp((z - cz + r0) * T, 0.5, Wf - 0.5)];
    for (let i = 0; i < seg; i++) { const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, p = P(a1, r0, fill), q = P(a0, r0, fill);
      G.tri([cx, fill + 0.04, cz], p, q, fillT, [uv(cx, cz), uv(p[0], p[2]), uv(q[0], q[2])]); }
    out.solids.push([cx - r1, cx + r1, cz - r1, cz + r1, 0.25]);
    out.hm.push(["disc", cx, cz, r1 + 0.03, h + 0.05]);
  };

  // ================= 小松树（岛边上，挂满雪）=================
  const pineT = [0, 1, 2].map((i) => tex("pineN" + i, () => needleSurf(Math.round(2 * Math.PI * [0.58, 0.44, 0.3][i] * T), Math.round([0.85, 0.72, 0.68][i] * T), 1601 + i, { snow: 0.95 }), 0.85));
  const pineU = tex("pineU", () => { const S = needleSurf(64, 12, 1611, { snow: 0 }); S.mul(0, 0, 64, 12, 0.5); return S; }, 0.6);
  k.pine = (x, z, s, seed) => {
    const tiers = [{ y0: 0.22 * s, y1: 0.92 * s, rb: 0.58 * s, rt: 0.13 * s, seg: 16 }, { y0: 0.62 * s, y1: 1.28 * s, rb: 0.44 * s, rt: 0.09 * s, seg: 14 }, { y0: 0.98 * s, y1: 1.66 * s, rb: 0.3 * s, rt: 0, seg: 12 }];
    k.seg("trunk", () => G.cyl(x, z, 0, 0.4 * s, 0.07 * s, 0.05 * s, 6, BARK, null));
    tiers.forEach((t, i) => k.seg("tier", () => k.tier(G, x, z, t, pineT[i], seed + i, pineU), { cx: x, cz: z, y0: t.y0, y1: t.y1, rt: t.rt, i }));
    out.solids.push([x - 0.45 * s, x + 0.45 * s, z - 0.45 * s, z + 0.45 * s, 0.5]);
    out.hm.push(["tree", x, z, tiers]);
  };

  // ================= 路灯 =================
  // 铸铁灯柱（柱身缠一圈冬青花环、领口一个红蝴蝶结）、四面玻璃的灯笼（自发光）、尖顶上一小堆雪；一盏带阴影的真灯 + 光晕
  k.lamp = (x, z) => {
    const col = tex("lampCol", () => { const S = ironSurf(10, 56, 1701); for (let y = 0; y < 56; y++) { const cx2 = Math.round(((y * 0.42) % 10)); for (let d = -1; d <= 1; d++) { const px = (cx2 + d + 10) % 10, g = hash2(px, y, 1702); S.px(px, y, g > 0.9 ? [200, 30, 36] : pick(R.holly, 1 + g * 2.4 - Math.abs(d) * 0.6), { h: 1.4, ro: 0.6, me: 0 }); } } return S; });
    const glass = tex("lampGlass", () => { const S = new Surf(8, 10, [255, 210, 140], 0.2); S.emit(0, 0, 8, 10, [255, 196, 110]); S.rect(3, 0, 1, 10, [40, 36, 40], { e: [0, 0, 0] }); S.rect(0, 4, 8, 1, [40, 36, 40], { e: [0, 0, 0] }); return S; });
    const RED = flat("ribbonRed", [200, 30, 36], 0.4);
    k.seg("lampBase", () => { G.cyl(x, z, 0, 0.1, 0.13, 0.11, 8, IRON, IRON); G.cyl(x, z, 0.1, 0.2, 0.08, 0.06, 8, IRON, IRON); });
    k.seg("pole", () => {
    G.cyl(x, z, 0.2, 1.72, 0.045, 0.038, 8, col, null);
    G.cyl(x, z, 1.72, 1.78, 0.07, 0.07, 8, IRON, IRON);
    for (const s of [-1, 1]) G.at(x, 1.7, z + 0.05, 0, 0, s * 0.6, () => G.box(Math.min(x, x + s * 0.08), Math.max(x, x + s * 0.08), 1.69, 1.72, z + 0.04, z + 0.075, { all: RED }, {}));
    for (const s of [-1, 1]) G.at(x, 1.69, z + 0.06, 0, 0, s * 0.2, () => G.box(x + s * 0.01 - 0.012, x + s * 0.01 + 0.012, 1.52, 1.69, z + 0.05, z + 0.07, { all: RED }, {}));
    });
    k.seg("lampHead", () => {
    G.box(x - 0.1, x + 0.1, 1.8, 2.1, z - 0.1, z + 0.1, { all: glass }, {});
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) G.box(x + dx * 0.105 - 0.015, x + dx * 0.105 + 0.015, 1.78, 2.12, z + dz * 0.105 - 0.015, z + dz * 0.105 + 0.015, { all: IRON }, {});
    G.box(x - 0.13, x + 0.13, 1.76, 1.8, z - 0.13, z + 0.13, { all: IRON }, { bevel: 0.01 });
    G.at(x, 2.12, z, Math.PI / 4, 0, 0, () => G.cyl(x, z, 2.12, 2.3, 0.19, 0.02, 4, IRON, null));
    G.cyl(x, z, 2.12, 2.21, 0.15, 0.05, 8, SNOWS, SNOWT);
    G.cyl(x, z, 2.28, 2.36, 0.015, 0.015, 5, IRON, IRON); k.sphere(G, x, 2.38, z, 0.03, 0.03, 0.03, IRON, 6, 4);
    });
    out.lights.push({ p: [x, 1.95, z], r: 4.6, c: [1, 0.7, 0.4], i: 3.4, mode: 0, shadow: true, flicker: (t) => 0.97 + 0.03 * Math.sin(t * 7.3 + x) * Math.sin(t * 2.1) });
    out.glows.push([x, 1.95, z, 1.0, 1.0, [1, 0.72, 0.42], 0.5]);
    out.solids.push([x - 0.12, x + 0.12, z - 0.12, z + 0.12, 0.3]);
  };

  // ================= 雪人 =================
  // 三个雪球、煤球眼睛和嘴、胡萝卜鼻子、三颗纽扣、红白条纹围巾（垂下一截带流苏）、黑礼帽（红帽带 + 一枝冬青）、树枝手臂；整个朝 yaw 方向转
  k.snowman = (x, z, yaw) => {
    const ST = tex("smSnow", () => snowSurf(36, 18, 1801, { tone: 3.9 }), 0.7), COAL = flat("coal", [22, 20, 24], 0.5), CAR = tex("carrot", () => { const S = new Surf(12, 8, [236, 112, 30], 0.6); for (let y = 1; y < 8; y += 2) S.rect(0, y, 12, 1, [196, 82, 22], { h: -0.5 }); return S; });
    const SCARF = tex("scarf", () => fabric(24, 8, [200, 32, 40], 1802, { weave: 0.05, stripe: [[236, 226, 214], 6, 2], v: true }));
    const SCARFV = tex("scarfV", () => { const S = fabric(6, 14, [200, 32, 40], 1803, { weave: 0.05, stripe: [[236, 226, 214], 5, 2] }); for (let x = 0; x < 6; x += 2) S.rect(x, 12, 1, 2, [236, 226, 214]); return S; });
    const HAT = tex("hat", () => fabric(16, 8, [24, 22, 28], 1804, { weave: 0.03, ro: 0.5 })), BAND = flat("hatBand", [190, 28, 36], 0.5), HOL = flat("hollyL", R.holly[2], 0.5);
    G.at(x, 0, z, yaw, 0, 0, () => {
      k.seg("ball", () => k.sphere(G, x, 0.36, z, 0.4, 0.37, 0.4, ST, 14, 8)); k.seg("ball", () => k.sphere(G, x, 0.9, z, 0.29, 0.27, 0.29, ST, 12, 8)); k.seg("ball", () => k.sphere(G, x, 1.32, z, 0.2, 0.2, 0.2, ST, 12, 7));
      const on = (cy, r, dx, dy) => { const zz = Math.sqrt(Math.max(0, r * r - dx * dx - dy * dy)); return [x + dx, cy + dy, z + zz]; };
      k.seg("face", () => {
      for (const dx of [-0.07, 0.07]) { const p = on(1.32, 0.2, dx, 0.05); G.box(p[0] - 0.02, p[0] + 0.02, p[1] - 0.02, p[1] + 0.022, p[2] - 0.02, p[2] + 0.015, { all: COAL }, { bevel: 0.006 }); }
      for (let i = 0; i < 5; i++) { const dx = (i - 2) * 0.04, p = on(1.32, 0.2, dx, -0.075 + Math.abs(i - 2) * 0.014); G.box(p[0] - 0.012, p[0] + 0.012, p[1] - 0.012, p[1] + 0.012, p[2] - 0.016, p[2] + 0.008, { all: COAL }, {}); }
      for (const dy of [0.1, 0, -0.1]) { const p = on(0.9, 0.29, 0, dy); G.box(p[0] - 0.024, p[0] + 0.024, p[1] - 0.022, p[1] + 0.022, p[2] - 0.02, p[2] + 0.012, { all: COAL }, { bevel: 0.006 }); }
      { const p = on(1.32, 0.2, 0, -0.005); G.at(p[0], p[1], p[2] - 0.02, 0, Math.PI / 2, 0, () => G.cyl(p[0], p[2] - 0.02, p[1], p[1] + 0.17, 0.035, 0.004, 7, CAR, CAR)); }
      });
      k.seg("scarf", () => {
      G.cyl(x, z, 1.1, 1.19, 0.215, 0.2, 14, SCARF, SCARF);
      G.at(x + 0.1, 1.14, z + 0.17, 0, 0.25, -0.18, () => G.box(x + 0.06, x + 0.15, 0.86, 1.14, z + 0.16, z + 0.2, { all: SCARFV }, {}));
      });
      k.seg("hat", () => {
      G.cyl(x, z, 1.47, 1.5, 0.23, 0.23, 14, HAT, HAT); G.cyl(x, z, 1.5, 1.74, 0.135, 0.14, 14, HAT, HAT); G.cyl(x, z, 1.5, 1.555, 0.143, 0.143, 14, BAND, null);
      for (const [dx, a] of [[0.02, 0.5], [0.06, -0.3]]) G.at(x + 0.1, 1.53, z + 0.1, 0.8, 0, a, () => G.box(x + 0.08 + dx, x + 0.13 + dx, 1.52, 1.545, z + 0.1, z + 0.13, { all: HOL }, {}));
      for (const dx of [0, 0.025]) k.sphere(G, x + 0.12 + dx, 1.545, z + 0.105, 0.014, 0.014, 0.014, BAND, 5, 3);
      });
      for (const s of [-1, 1]) { const ax = x + s * 0.26; k.seg("arm", () => G.at(ax, 0.98, z, 0, 0, -s * 1.0, () => { G.cyl(ax, z, 0.98, 1.4, 0.018, 0.011, 5, BARK, null); G.at(ax, 1.3, z, 0, 0, s * 0.6, () => G.cyl(ax, z, 1.3, 1.4, 0.009, 0.006, 4, BARK, null)); }), { p: [ax, 0.98, z] }); }
    });
    out.solids.push([x - 0.4, x + 0.4, z - 0.4, z + 0.4, 0.6]);
    out.hm.push(["disc", x, z, 0.35, 1.5]);
  };

  // ================= 长椅（朝 yaw 方向坐）=================
  k.bench = (x, z, yaw) => {
    const SL = tex("benchSlat", () => wood(32, 4, 1901, { pw: 4, tone: 0.2, warm: 1.2 }).bevel(0, 0, 32, 4, 1.12, 0.76));
    G.at(x, 0, z, yaw, 0, 0, () => {
      for (const sx of [-0.42, 0.42]) { G.box(x + sx - 0.025, x + sx + 0.025, 0, 0.4, z - 0.15, z - 0.11, { all: IRON }, {}); G.box(x + sx - 0.025, x + sx + 0.025, 0, 0.38, z + 0.11, z + 0.15, { all: IRON }, {});
        G.box(x + sx - 0.025, x + sx + 0.025, 0.36, 0.39, z - 0.16, z + 0.17, { all: IRON }, {}); G.box(x + sx - 0.025, x + sx + 0.025, 0.4, 0.8, z - 0.2, z - 0.16, { all: IRON }, {});
        G.box(x + sx - 0.025, x + sx + 0.025, 0.52, 0.55, z - 0.17, z + 0.15, { all: IRON }, {}); }
      for (const dz of [-0.11, 0, 0.11]) G.box(x - 0.52, x + 0.52, 0.39, 0.425, z + dz - 0.048, z + dz + 0.048, { all: SL }, { bevel: 0.006 });
      for (const y of [0.55, 0.7]) G.box(x - 0.52, x + 0.52, y, y + 0.08, z - 0.205, z - 0.165, { all: SL }, { bevel: 0.006 });
      k.snowCap(G, x - 0.46, x + 0.46, 0.425, 0.05, z - 0.13, z + 0.13, 0.005);
      k.snowCap(G, x - 0.5, x + 0.5, 0.78, 0.035, z - 0.21, z - 0.16, 0.008);
    });
    out.solids.push([x - 0.3, x + 0.3, z - 0.55, z + 0.55, 0.4]);
  };

  // ================= 雪橇（上面一个礼物、一根红绳）=================
  k.sled = (x, z, yaw) => {
    const DK = tex("sledDeck", () => wood(32, 6, 2001, { pw: 6, tone: 0.6, warm: 1.4 }).bevel(0, 0, 32, 6, 1.12, 0.78)), RUN = tex("sledRun", () => metal(16, 4, [176, 32, 36], 2002, { ro: 0.3, chips: 1 }));
    G.at(x, 0, z, yaw, 0, 0, () => {
      for (const sz of [-0.2, 0.2]) { G.box(x - 0.48, x + 0.42, 0.02, 0.05, z + sz - 0.02, z + sz + 0.02, { all: RUN }, {}); G.at(x + 0.42, 0.05, z + sz, 0, 0, 1.0, () => G.box(x + 0.42, x + 0.58, 0.035, 0.065, z + sz - 0.02, z + sz + 0.02, { all: RUN }, {}));
        for (const px of [-0.35, 0, 0.3]) G.box(x + px - 0.018, x + px + 0.018, 0.05, 0.16, z + sz - 0.016, z + sz + 0.016, { all: RUN }, {}); }
      for (const dz of [-0.17, -0.06, 0.06, 0.17]) G.box(x - 0.46, x + 0.4, 0.16, 0.19, z + dz - 0.05, z + dz + 0.05, { all: DK }, { bevel: 0.005 });
      k.present(G, x - 0.1, z, 0.19, 0.3, 0.26, 0.2, 0.2, [40, 110, 70], [226, 196, 90], 2, 2003);
      k.present(G, x + 0.2, z + 0.04, 0.19, 0.18, 0.18, 0.14, -0.3, [230, 226, 214], [200, 30, 36], 1, 2004);
      k.snowCap(G, x - 0.46, x - 0.28, 0.19, 0.03, z - 0.2, z + 0.2, 0.005);
    });
    out.solids.push([x - 0.5, x + 0.5, z - 0.3, z + 0.3, 0.3]);
  };

  // ================= 木牌 "MERRY XMAS" =================
  const FONT = { M: ["x.x", "xxx", "xxx", "x.x", "x.x"], E: ["xxx", "x..", "xx.", "x..", "xxx"], R: ["xx.", "x.x", "xx.", "x.x", "x.x"], Y: ["x.x", "x.x", ".x.", ".x.", ".x."], X: ["x.x", "x.x", ".x.", "x.x", "x.x"], A: [".x.", "x.x", "xxx", "x.x", "x.x"], S: [".xx", "x..", ".x.", "..x", "xx."], " ": ["", "", "", "", ""] };
  k.sign = (x, z, yaw, text = "MERRY XMAS") => {
    const tw = [...text].reduce((s, c) => s + (c === " " ? 2 : 4), -1), BW = tw + 6, BH = 11;
    const board = tex("sign" + text, () => { const S = wood(BW, BH, 2101, { pw: 4, tone: -0.2, warm: 1.2 }); S.frame(0, 0, BW, BH, [70, 46, 30], { h: 1 });
      let cx = 3; for (const c of text) { const g = FONT[c] || FONT[" "]; g.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === "x") S.px(cx + i, 3 + j, (cx + j) % 7 < 3 ? [214, 40, 44] : [236, 226, 200], { h: 1.2, ro: 0.5 }); }); cx += c === " " ? 2 : 4; }
      return S.cavity(0.1); });
    const POST = tex("signPost", () => wood(4, 24, 2102, { v: true, pw: 4, tone: -0.4 }).bevel(0, 0, 4, 24, 1.1, 0.75)), BS = tex("signSide", () => wood(8, 4, 2103, { pw: 4, tone: -0.5 }));
    const w = BW / T, h = BH / T;
    G.at(x, 0, z, yaw, 0, 0, () => {
      for (const s of [-1, 1]) { G.box(x + s * (w / 2 - 0.08) - 0.03, x + s * (w / 2 - 0.08) + 0.03, 0, 0.62 + h, z - 0.03, z + 0.03, { all: POST }, {}); k.snowCap(G, x + s * (w / 2 - 0.08) - 0.03, x + s * (w / 2 - 0.08) + 0.03, 0.62 + h, 0.03, z - 0.03, z + 0.03, 0.006); }
      G.box(x - w / 2, x + w / 2, 0.56, 0.56 + h, z + 0.03, z + 0.06, { s: board, n: board, all: BS }, {});
      k.snowCap(G, x - w / 2, x + w / 2, 0.56 + h, 0.035, z + 0.03, z + 0.06, 0.012);
    });
  };

  // ================= 木栅栏（立柱 + 两道横杆，顶上压雪）=================
  k.fence = (pts) => {
    const POST = tex("fPost", () => wood(4, 20, 2201, { v: true, pw: 4, tone: -0.6 }).bevel(0, 0, 4, 20, 1.1, 0.75)), RAIL = tex("fRail", () => wood(32, 3, 2202, { pw: 3, tone: -0.3 }));
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, az] = pts[s], [bx, bz] = pts[s + 1], L = Math.hypot(bx - ax, bz - az), ang = Math.atan2(bx - ax, bz - az) - Math.PI / 2, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      k.seg("rail", () => G.at(mx, 0, mz, ang, 0, 0, () => { for (const y of [0.26, 0.5]) { G.box(mx - L / 2, mx + L / 2, y, y + 0.05, mz - 0.02, mz + 0.02, { all: RAIL }, {}); } k.snowCap(G, mx - L / 2, mx + L / 2, 0.55, 0.035, mz - 0.02, mz + 0.02, 0.012); }));
    }
    for (const [px, pz] of pts) k.seg("post", () => { G.box(px - 0.035, px + 0.035, 0, 0.62, pz - 0.035, pz + 0.035, { all: POST }, {}); k.snowCap(G, px - 0.035, px + 0.035, 0.62, 0.045, pz - 0.035, pz + 0.035, 0.012); });
  };

  // ================= 柴堆（一根根原木，截面朝外，顶上盖雪）=================
  k.woodpile = (x, z) => {
    const END = tex("logEnd", () => logEnd(7, 2301), 0.7);
    const r = 0.075, L = 0.55;
    [[4, 0], [3, 1], [2, 2]].forEach(([n, row]) => { for (let i = 0; i < n; i++) { const lx = x + (i - (n - 1) / 2) * r * 2.05, ly = r + row * r * 1.75;
      k.seg("log", () => G.at(lx, ly, z, 0, Math.PI / 2, 0, () => G.cyl(lx, z, ly - L / 2, ly + L / 2, r, r * 0.97, 7, BARK, END))); } });
    k.seg("cap", () => G.box(x - 0.18, x + 0.18, 0.4, 0.44, z - L / 2, z + L / 2, { top: SNOWT, all: SNOWS }, { bevel: 0.02 }));
    out.solids.push([x - 0.32, x + 0.32, z - 0.3, z + 0.3, 0.4]);
  };

  return k;
}
