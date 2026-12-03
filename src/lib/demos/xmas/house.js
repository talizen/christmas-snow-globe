// 小屋：四面墙（窗户、门、花环都画在墙面贴图里）、双坡屋顶（底下的檐板、一条瓦头、上面一层厚雪、檐下一排冰凌）、
// 烟囱（冒烟）、门框、台阶、门灯、窗台（台上压雪）、屋檐下一串彩灯。
// 先按“屋脊沿 x、门在 s 面”的本地坐标搭，再整个绕自己的中心转 o.rot（Geo.at），灯、光晕、占地这些世界坐标用 W() 换算。
import { T, rng, hash2, clamp } from "./hd/lib.js";
import { Surf, sub, pick } from "./hd/tex.js";
import { wood } from "./hd/kit.js";
import { R, snowSurf, snowSide, timberWall, faluWall, paintWin, doorSurf, tileEdge, brickSurf, stoneSurf } from "./paint.js";
import { BULB_COL } from "./props.js";

// 一条屋檐 / 山墙边的侧面：上面 ts 那么厚的雪，下面 tb 那么厚的一条瓦
function eaveSurf(w, tsPx, tbPx, seed) {
  const S = new Surf(w, tsPx + tbPx), a = snowSide(w, tsPx, seed), b = tileEdge(w, tbPx, seed + 1);
  for (const [src, y0] of [[a, 0], [b, tsPx]]) for (let y = 0; y < src.h; y++) for (let x = 0; x < w; x++) { const i = (y + y0) * w + x, j = y * w + x; S.c.set(src.c.subarray(j * 3, j * 3 + 3), i * 3); S.hh[i] = src.hh[j]; S.ro[i] = src.ro[j]; S.me[i] = src.me[j]; }
  return S;
}

export function buildHouse(k, G, o) {
  const { cx, cz, L, D, h, rh } = o, rot = o.rot || 0, x0 = cx - L / 2, x1 = cx + L / 2, z0 = cz - D / 2, z1 = cz + D / 2, b = { x0, x1, z0, z1 };
  const ov = 0.22, og = 0.16, kS = rh / (D / 2), yr = h + rh, ye = h - ov * kS, tb = 0.05, ts = 0.1, TT = tb + ts;
  const Lp = Math.round(L * T), Dp = Math.round(D * T), Hp = Math.round(h * T), Rp = Math.round(rh * T), seed = o.seed || 3000, rnd = rng(seed);
  const c = Math.cos(rot), s = Math.sin(rot), W = (x, y, z) => { const dx = x - cx, dz = z - cz; return [cx + dx * c + dz * s, y, cz - dx * s + dz * c]; }, WN = (n) => [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
  const out = k.out;
  // ---- 墙面贴图：长墙 L × h，山墙 D × (h + rh)（上面 Rp 行是三角）----
  const wall = o.style === "timber" ? timberWall : faluWall;
  const F = {
    s: wall(Lp, Hp, seed + 1, { posts: o.posts, braces: o.braces }), n: wall(Lp, Hp, seed + 2, { posts: o.posts }),
    e: wall(Dp, Hp + Rp, seed + 3, { top: Rp, posts: [0.5] }), w: wall(Dp, Hp + Rp, seed + 4, { top: Rp, posts: [0.5] }),
  };
  const topY = (f) => (f === "s" || f === "n") ? h : h + rh;
  const facePt = (f, u, y, d) => f === "s" ? [x0 + u, y, z1 + d] : f === "n" ? [x1 - u, y, z0 - d] : f === "e" ? [x1 + d, y, z1 - u] : [x0 - d, y, z0 + u];
  const NRM = { s: [0, 0, 1], n: [0, 0, -1], e: [1, 0, 0], w: [-1, 0, 0] };
  const onFace = (f, u0, u1, y0, y1, d0, d1, tx, oo = {}) => {
    if (f === "s") G.box(x0 + u0, x0 + u1, y0, y1, z1 + d0, z1 + d1, tx, oo);
    else if (f === "n") G.box(x1 - u1, x1 - u0, y0, y1, z0 - d1, z0 - d0, tx, oo);
    else if (f === "e") G.box(x1 + d0, x1 + d1, y0, y1, z1 - u1, z1 - u0, tx, oo);
    else G.box(x0 - d1, x0 - d0, y0, y1, z0 + u0, z0 + u1, tx, oo);
  };
  for (const wn of o.wins) paintWin(F[wn.f], wn.u * T, (topY(wn.f) - wn.y) * T, Math.round(wn.w * T), Math.round(wn.h * T), seed + 10 + wn.u * 7, { shutter: o.shutter, curtain: o.curtain, frame: o.frame });
  if (o.attic) paintWin(F[o.attic.f], o.attic.u * T, (topY(o.attic.f) - o.attic.y) * T, Math.round(o.attic.w * T), Math.round(o.attic.h * T), seed + 99, { curtain: o.curtain, frame: o.frame });
  const RT = {}; for (const f in F) RT[f] = k.A_(F[f].cavity(0.08), 0.7);
  const TRIM = k.flat("trim" + o.style, o.trim || [226, 220, 206], 0.6), SNOWT = k.SNOWT, SNOWS = k.SNOWS;
  G.at(cx, 0, cz, rot, 0, 0, () => {
    // ---- 墙 + 山墙三角 ----（k.seg：入场动画里墙先立起来、屋顶再落下来，见 intro.js）
    k.seg("wall", () => {
    G.box(x0, x1, 0, h, z0, z1, { s: RT.s, n: RT.n, e: sub(RT.e, 0, Rp, Dp, Hp), w: sub(RT.w, 0, Rp, Dp, Hp) }, { skip: ["top"] });
    G.tri([x1, h, z1], [x1, h, z0], [x1, yr, cz], RT.e, [[0, Rp], [Dp, Rp], [Dp / 2, 0]]);
    G.tri([x0, h, z0], [x0, h, z1], [x0, yr, cz], RT.w, [[0, Rp], [Dp, Rp], [Dp / 2, 0]]);
    }, null, G);
    // ---- 屋顶：两坡。每坡 = 底下的檐板（朝下）+ 上面的雪面 + 檐口一条（雪 + 瓦头）+ 两头山墙边的一条 ----
    const slant = Math.hypot(D / 2 + ov, rh + ov * kS), Wr = Math.round((L + 2 * og) * T), Hr = Math.round(slant * T);
    const xa = x0 - og, xb = x1 + og, tsP = Math.round(ts * T), tbP = Math.max(2, Math.round(tb * T));
    const SOF = k.tex("soffit" + o.style, () => wood(32, 16, seed + 21, { pw: 4, tone: -1.4 }), 0.5), EAVE = k.A_(eaveSurf(Wr, tsP, tbP, seed + 22), 0.7), RAKE = k.A_(eaveSurf(Hr, tsP, tbP, seed + 23), 0.7);
    k.seg("roof", () => { for (const sg of [1, -1]) {
      const ze = cz + sg * (D / 2 + ov), A = sg > 0 ? xa : xb, B = sg > 0 ? xb : xa;
      const top = k.A_(snowSurf(Wr, Hr, seed + 30 + sg, { tone: 3.9 }), 0.45);
      G.quad([A, yr + TT, cz], [B, yr + TT, cz], [B, ye + TT, ze], [A, ye + TT, ze], top);
      G.quad([A, ye, ze], [B, ye, ze], [B, yr, cz], [A, yr, cz], SOF);
      G.quad([A, ye + TT, ze], [B, ye + TT, ze], [B, ye, ze], [A, ye, ze], EAVE);
      for (const xe of [xa, xb]) {
        const P = [[xe, ye + TT, ze], [xe, yr + TT, cz], [xe, yr, cz], [xe, ye, ze]], want = xe === xb ? 1 : -1, got = Math.sign(ze - cz);
        if (want === got) G.quad(P[0], P[1], P[2], P[3], RAKE); else G.quad(P[1], P[0], P[3], P[2], RAKE);
      }
      // 冰凌
      for (let x = xa + 0.04; x < xb - 0.03; x += 0.06 + rnd() * 0.07) if (rnd() < 0.62) k.icicle(G, x, ye + 0.005, ze + sg * 0.004, 0.05 + rnd() * rnd() * 0.24, 0.012 + rnd() * 0.01);
    } }, null, G);
    // ---- 烟囱 ----
    if (o.chim) {
      const sg = o.chim.s, cx0 = x0 + o.chim.u, cx1 = cx0 + 0.24, czA = cz + sg * 0.12, czB = cz + sg * 0.38, zl = Math.min(czA, czB), zh = Math.max(czA, czB), yt = yr + 0.36;
      const BR = k.tex("brick", () => brickSurf(16, 32, seed + 41), 0.6), CAP = k.tex("chimCap", () => stoneSurf(16, 6, seed + 42, { bh: 3, bw: 8 }), 0.6), HOLE = k.flat("hole", [14, 10, 10], 0.95);
      k.seg("chimney", () => {
      G.box(cx0, cx1, h - 0.2, yt, zl, zh, { all: BR }, { skip: ["top"] });
      G.box(cx0 - 0.03, cx1 + 0.03, yt, yt + 0.06, zl - 0.03, zh + 0.03, { all: CAP, top: SNOWT }, {});
      G.quad([cx0 + 0.04, yt + 0.061, zl + 0.04], [cx1 - 0.04, yt + 0.061, zl + 0.04], [cx1 - 0.04, yt + 0.061, zh - 0.04], [cx0 + 0.04, yt + 0.061, zh - 0.04], HOLE);
      for (const [a0, a1] of [[cx0 - 0.03, cx0 + 0.05], [cx1 - 0.05, cx1 + 0.03]]) k.snowCap(G, a0, a1, yt + 0.06, 0.035, zl - 0.03, zh + 0.03, 0.006);
      }, null, G);
      out.smoke.push({ p: W((cx0 + cx1) / 2, yt + 0.12, (zl + zh) / 2), n: 14, w: 0.12, rise: 1.4 });
    }
    // ---- 门：门扇（略凸出墙面）、门框、门楣、石台阶（上面有雪）、门边一盏门灯 ----
    k.seg("door", () => {
      const d = o.door, dw = 0.44, dh = 0.82, u0 = d.u - dw / 2, u1 = d.u + dw / 2;
      const DOOR = k.tex("door" + o.style, () => doorSurf(Math.round(dw * T), Math.round(dh * T), o.doorCol, seed + 51));
      onFace(d.f, u0, u1, 0.06, 0.06 + dh, 0, 0.03, { [d.f]: DOOR, all: TRIM }, {});
      onFace(d.f, u0 - 0.05, u0, 0, 0.06 + dh + 0.04, 0, 0.05, { all: TRIM }); onFace(d.f, u1, u1 + 0.05, 0, 0.06 + dh + 0.04, 0, 0.05, { all: TRIM });
      onFace(d.f, u0 - 0.08, u1 + 0.08, 0.06 + dh + 0.04, 0.06 + dh + 0.09, 0, 0.07, { all: TRIM }, { bevel: 0.01 });
      onFace(d.f, u0 - 0.08, u1 + 0.08, 0.06 + dh + 0.09, 0.06 + dh + 0.12, -0.005, 0.075, { top: SNOWT, all: SNOWS }, { bevel: 0.015 });
      const STEP = k.tex("step", () => stoneSurf(24, 8, seed + 52, { bh: 8, bw: 12 }), 0.6);
      onFace(d.f, u0 - 0.1, u1 + 0.1, 0, 0.06, 0, 0.26, { all: STEP, top: STEP }, { bevel: 0.01 });
      onFace(d.f, u0 - 0.1, u0 + 0.08, 0.06, 0.09, 0.02, 0.26, { top: SNOWT, all: SNOWS }, { bevel: 0.012 }); onFace(d.f, u1 - 0.06, u1 + 0.1, 0.06, 0.09, 0.02, 0.26, { top: SNOWT, all: SNOWS }, { bevel: 0.012 });
      const LAN = k.em("doorLamp", [255, 214, 150], [255, 196, 120]);
      const lu = u1 + 0.17;
      onFace(d.f, lu - 0.07, lu + 0.07, 0.86, 1.06, 0.03, 0.15, { all: LAN }, {});
      onFace(d.f, lu - 0.09, lu + 0.09, 1.06, 1.1, 0.01, 0.17, { all: k.IRON }, { bevel: 0.008 });
      onFace(d.f, lu - 0.08, lu + 0.08, 1.1, 1.125, 0.015, 0.165, { top: SNOWT, all: SNOWS }, { bevel: 0.008 });
      onFace(d.f, lu - 0.015, lu + 0.015, 0.9, 1.0, 0, 0.03, { all: k.IRON }, {});
      const lp = W(...facePt(d.f, lu, 0.96, 0.34)), gp = W(...facePt(d.f, lu, 0.96, 0.18));
      out.lights.push({ p: lp, r: 3.2, c: [1, 0.68, 0.38], i: 2.6, mode: 0, shadow: true, flicker: (t) => 0.95 + 0.05 * Math.sin(t * 9.7 + cx) * Math.sin(t * 3.1) });
      out.glows.push([gp[0], gp[1], gp[2], 0.6, 0.6, [1, 0.72, 0.42], 0.45]);
    }, null, G);
    // ---- 窗台（压着雪）+ 夜里透出来的光 ----
    for (const wn of o.wins) {
      const ys = wn.y - wn.h / 2 - 0.035;
      k.seg("sill", () => {
      onFace(wn.f, wn.u - wn.w / 2 - 0.06, wn.u + wn.w / 2 + 0.06, ys - 0.03, ys, 0, 0.07, { all: TRIM }, { bevel: 0.006 });
      onFace(wn.f, wn.u - wn.w / 2 - 0.05, wn.u + wn.w / 2 + 0.05, ys, ys + 0.035, 0.005, 0.072, { top: SNOWT, all: SNOWS }, { bevel: 0.012 });
      }, null, G);
      const n = WN(NRM[wn.f]), p = W(...facePt(wn.f, wn.u, wn.y, 0.06));
      out.nglows.push([p[0] + n[0] * 0.02, p[1], p[2] + n[2] * 0.02, wn.w * 2.2, wn.h * 1.8, [1, 0.66, 0.34], 0.36]);
      if (wn.light) { const lp = W(...facePt(wn.f, wn.u, wn.y - 0.05, 0.5)); out.lights.push({ p: lp, r: 2.6, c: [1, 0.62, 0.32], i: 1.6, mode: 0 }); }
    }
  });
  // ---- 屋檐下的灯串：一段段垂下来的弧（每 0.5 格一个挂钩）----
  const garl = typeof o.garland === "function" ? o.garland({ ye, yr, ov, og, TT, x0, x1, z0, z1, cz }) : (o.garland || []);
  for (const g of garl) {
    const pts = []; let len = 0;
    for (let i = 0; i < g.length; i++) { pts.push(g[i]); if (i) len += Math.hypot(g[i][0] - g[i - 1][0], g[i][1] - g[i - 1][1], g[i][2] - g[i - 1][2]); }
    const n = Math.floor(len / 0.13);
    for (let i = 0; i <= n; i++) {
      let d = i / n * len, j = 0; while (j < pts.length - 2 && d > Math.hypot(pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1], pts[j + 1][2] - pts[j][2])) { d -= Math.hypot(pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1], pts[j + 1][2] - pts[j][2]); j++; }
      const a = pts[j], bb = pts[j + 1], sl = Math.hypot(bb[0] - a[0], bb[1] - a[1], bb[2] - a[2]) || 1, f = clamp(d / sl, 0, 1), along = i / n * len, sag = 0.05 * Math.sin(Math.PI * ((along / 0.5) % 1));
      const lp = [a[0] + (bb[0] - a[0]) * f, a[1] + (bb[1] - a[1]) * f - sag, a[2] + (bb[2] - a[2]) * f];
      out.eaveBulbs.push({ p: W(...lp), c: BULB_COL[(i + (o.seed || 0)) % 5], seed: (i % 2) * 0.5 + hash2(i, 3, seed) * 0.49, ph: i / n, s: 0.85 });
    }
    const m = g[Math.floor(g.length / 2)], wp = W(m[0], m[1] - 0.25, m[2]);
    out.spots.push({ p: [wp[0], wp[1], wp[2]], r: 1.5, c: [1, 0.55, 0.4], k: 0.55, ph: 0.3 });
  }
  // ---- 占地、飘雪的高度 ----
  const cs = [W(x0, 0, z0), W(x1, 0, z1)];
  out.solids.push([Math.min(cs[0][0], cs[1][0]), Math.max(cs[0][0], cs[1][0]), Math.min(cs[0][2], cs[1][2]), Math.max(cs[0][2], cs[1][2]), 0.7]);
  out.hm.push(["roof", { cx, cz, rot, xa: x0 - og, xb: x1 + og, za: cz - D / 2 - ov, zb: cz + D / 2 + ov, yr: yr + TT, kS }]);
  return { ye, yr, ov, og, TT, x0, x1, z0, z1, W };
}
