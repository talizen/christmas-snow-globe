// 圣诞雪夜的像素材质：全部在 CPU 上“画”（Surf：颜色 + 高度 + 粗糙 + 金属 + 自发光），同一套色阶、同一套手法。
// 颜色写 sRGB 0-255（“白天的固有色”：夜里的蓝靠月光和天光自己染上去，暖色靠灯）。
import { T, rng, hash2, fbm, clamp, smooth } from "./hd/lib.js";
import { Surf, pick } from "./hd/tex.js";

export const R = {
  snow: [[168, 176, 194], [190, 198, 214], [208, 215, 228], [224, 229, 239], [236, 240, 247], [247, 249, 253]],
  pine: [[8, 24, 22], [12, 34, 28], [18, 48, 36], [26, 64, 44], [38, 82, 52], [54, 102, 60], [76, 124, 70]],
  tree: [[18, 52, 38], [26, 74, 48], [36, 98, 58], [50, 124, 66], [72, 150, 74], [104, 176, 86], [146, 200, 104]],      // 圣诞树的针叶：比小松树亮、偏翠绿，叶尖往黄绿走（用户嫌原来“黑绿、不透亮”）
  rock: [[30, 34, 48], [42, 48, 64], [58, 66, 84], [78, 86, 106], [100, 108, 128]],
  stone: [[76, 76, 82], [94, 94, 100], [112, 112, 116], [130, 128, 130], [150, 146, 146]],
  plaster: [[190, 176, 152], [206, 192, 168], [220, 208, 186], [232, 222, 202], [242, 234, 218]],
  beam: [[48, 32, 24], [62, 42, 30], [78, 54, 38], [96, 68, 46]],
  falu: [[96, 28, 26], [118, 36, 32], [138, 44, 38], [156, 54, 46], [174, 66, 54]],
  tile: [[78, 36, 32], [98, 46, 38], [118, 58, 46]],
  brick: [[88, 44, 38], [108, 56, 46], [128, 68, 54], [146, 82, 64]],
  ice: [[18, 34, 52], [26, 48, 70], [38, 66, 92], [56, 90, 118], [84, 122, 150]],
  bark: [[44, 30, 22], [60, 42, 30], [78, 56, 38], [98, 72, 48]],
  iron: [[22, 24, 30], [32, 34, 42], [46, 48, 58], [64, 66, 78]],
  holly: [[20, 52, 34], [30, 72, 42], [44, 94, 50], [66, 118, 60]],
};
const set = (S, i, col, h, ro, me) => { S.c[i * 3] = col[0]; S.c[i * 3 + 1] = col[1]; S.c[i * 3 + 2] = col[2]; if (h !== undefined) S.hh[i] = h; if (ro !== undefined) S.ro[i] = ro; if (me !== undefined) S.me[i] = me; };

// ---- 雪 ----
// 一片雪面：缓缓的起伏（高度 → 法线上有柔和的明暗）、风吹出来的细纹、零星几颗闪光的冰晶（低粗糙，月光一扫一闪）
export function snowSurf(w, h, seed, o = {}) {
  const S = new Surf(w, h), tone = o.tone === undefined ? 3.6 : o.tone;
  S.each(0, 0, w, h, (x, y, i) => {
    const g = hash2(x, y, seed), n = fbm(x / 8, y / 8, 3, seed + 1), rp = fbm(x / 3 + y / 11, y / 2.2, 2, seed + 2);
    let col = pick(R.snow, tone + (n - 0.5) * 1.5 + (rp - 0.5) * 0.5 + (g - 0.5) * 0.4), hh = n * 1.6 + rp * 0.5, ro = 0.9, me = 0;
    if (g > 0.991) { col = [255, 255, 255]; ro = 0.16; me = 0.3; hh += 0.5; }
    set(S, i, col, hh, ro, me);
  });
  return S;
}
// 积雪的侧面（屋檐、台沿）：上面圆鼓鼓的亮边，往下渐暗，下沿不齐（一坨坨往下垂）
export function snowSide(w, h, seed) {
  const S = new Surf(w, h);
  S.each(0, 0, w, h, (x, y, i) => {
    const g = hash2(x, y, seed), sag = Math.floor(fbm(x / 4, 1.3, 2, seed + 1) * 3), v = y / Math.max(1, h - 1);
    if (y >= h - 1 - (2 - sag) && y > 0) { set(S, i, pick(R.snow, 1.2 + g * 0.6), -1.2, 0.9); return; }
    set(S, i, pick(R.snow, 4.6 - v * 2.4 + (g - 0.5) * 0.4), (1 - v) * 1.8, 0.9);
    if (y === 0) S.c.set([248, 250, 254], i * 3);
  });
  return S;
}

// ---- 针叶（圣诞树、小松树的一层）----
// 一层“伞”展开成一张图：横向绕一圈，纵向从这一层的顶（被上一层压着，暗）到下沿（露在外面，亮）。
// 一簇簇往下、往外撇的针叶（5 根一把，叶尖亮），簇和簇之间是深的缝（高度低 → 法线把每一簇勾出来）；
// 上面压着一团团雪（簇的上半边，最上一排最亮、下沿一道蓝灰的阴影）
export function needleSurf(W, H, seed, o = {}) {
  const RP = o.ramp || R.pine, lift = o.lift || 0, tipRo = o.tipRo || 0.72, cav = o.cav === undefined ? 0.12 : o.cav;
  const S = new Surf(W, H, RP[1], 0.85), rnd = rng(seed), snowK = o.snow === undefined ? 0.5 : o.snow, CK = o.clump || 1;
  S.each(0, 0, W, H, (x, y, i) => { const v = y / H, g = hash2(x, y, seed), n = fbm(x / 9, y / 6, 3, seed + 1);
    set(S, i, pick(RP, 0.2 + lift + v * 1.8 + (n - 0.5) * 1.4 + (g - 0.5) * 0.5), -1.4 + v * 0.5 + (g - 0.5) * 0.3, 0.82); });
  const wrap = (x) => ((Math.round(x) % W) + W) % W, sprigs = [];
  for (let gy = -3, row = 0; gy < H; gy += 4, row++) for (let gx = (row & 1) * 3 + rnd() * 2; gx < W; gx += 5 + rnd() * 1.5) {
    const x0 = gx + (rnd() - 0.5) * 1.5, y0 = gy + (rnd() - 0.5) * 1.5, v = clamp(y0 / H, 0, 1), L = 3 + Math.floor(rnd() * 2 + v * 2.5);
    sprigs.push([x0, y0, v, L]);
    for (let f = -2; f <= 2; f++) for (let s = 0; s < L; s++) {
      const px = wrap(x0 + f * 0.55 * s * 0.7 + f * 0.35), py = Math.round(y0 + s * (1 - Math.abs(f) * 0.08));
      if (py < 0 || py >= H) continue;
      const tone = 1.4 + lift + v * 2.4 + (s / L) * 1.3 + (f === 0 ? 0.3 : 0) + (hash2(px, py, seed + 3) - 0.5) * 0.7, tip = s >= L - 1;
      S.px(px, py, pick(RP, tone + (tip ? 0.6 * lift : 0)), { h: 0.4 + (s / L) * 0.9 + v * 0.3, ro: tip ? tipRo : 0.72 });      // 叶尖：亮一档、光滑一点（接住彩灯的小高光）
    }
  }
  if (snowK > 0) for (const [x0, y0, v, L] of sprigs) {
    if (rnd() > snowK * (0.25 + v * 0.75) || fbm(x0 / 12, y0 / 7, 2, seed + 9) < 0.38) continue;
    const rx = (1.6 + rnd() * 1.6 + v) * CK, ry = (0.9 + rnd() * 0.5) * Math.sqrt(CK), cy = y0 + 0.6;
    for (let py = Math.floor(cy - ry - 1); py <= Math.ceil(cy + ry + 1); py++) for (let dx = -Math.ceil(rx) - 1; dx <= Math.ceil(rx) + 1; dx++) {
      if (py < 0 || py >= H) continue;
      const px = wrap(x0 + dx), q = (dx / rx) ** 2 + ((py - cy) / ry) ** 2 + (hash2(px, py, seed + 5) - 0.5) * 0.5;
      if (q > 1) continue;
      const top = py < cy - ry * 0.3, bot = py > cy + ry * 0.35;
      S.px(px, py, pick(R.snow, (top ? 5 : bot ? 1.6 : 3.6 + (hash2(px, py, seed + 7) - 0.5)) - (CK < 1 ? 0.6 : 0)), { h: top ? 2.4 : bot ? 1.2 : 2, ro: 0.88, me: 0 });
    }
  }
  return S.cavity(cav);
}
// 圣诞树的针叶（成簇着色；用户嫌原来放大以后一格格随机明暗，像马赛克、像棋盘）：贴图每格 64 像素（和人物一样，场景其它东西是 32），
//   一簇簇针叶像瓦片一样一排排往下压：上面一排的叶尖盖住下面一排的根（所以从下往上画），每簇先往右下投一道淡影子；
//   每簇只用相邻的三档颜色（像素画的做法：亮面 / 中间 / 暗边，档位一簇一个，相邻的簇差一档，看得出一簇一簇）：根那半截暗一档、叶尖那半截亮一档，
//   左边迎光再亮一档，几道斜着往下撇的亮线是针，右边和下沿压暗一档（描边）；
//   簇和簇之间的缝是深绿（树的里面），平滑渐变，没有逐像素的随机明暗。叶尖光滑一点（接住彩灯的小高光）。
// 贴图怎么对到伞面上（tree.js 按这个给 UV）：伞面一圈分 seg 块，每块在贴图里占一格宽 Wq = period(H) / seg 的“槽”，块在槽里是个居中的等腰梯形
//   （第 y 行宽 period(y) / seg：上窄下宽，和树上一样），像素在树上是方的、横竖两个方向也是正交的。
//   不能整圈按一行的周长平铺（x = 角度 × 这一行的周长）：上下两行周长差很多，贴图的横轴在树上被拧成斜的（最多八十来度），
//   法线贴图按贴图的横竖轴算凹凸，簇左右两边的高低被当成上下的，照出来一道道斜的亮痕。
// period(y)：第 y 行绕树一圈是多少像素（这一圈的真实周长 × 64）。簇按在树上的位置（这一行的弧长）画，跨过块的分界照样连着画（两边的槽各画一份，多画 1.5 像素的边）。
export function treeNeedleSurf(W, H, period, seg, seed, o = {}) {
  const RP = o.ramp || R.tree, lift = o.lift || 0, snowK = o.snow === undefined ? 0.15 : o.snow, tipRo = o.tipRo || 0.4, rnd = rng(seed);
  const CW = o.cw || 13, CH = o.ch || 10, M = 1.5;      // 簇的横向间距、竖向排距（像素）；槽边多画多少
  const S = new Surf(W, H, RP[0], 0.85), Wq = period(H) / seg;
  const lerp3 = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  // 缝：从这一层的顶（被上一层压着）往下沿渐渐亮一点，平滑渐变，不分档
  S.each(0, 0, W, H, (x, y, i) => set(S, i, lerp3(RP[0], RP[2], 0.2 + 0.5 * y / H), -0.4, 0.85));
  // 第 y 行弧长 [a0, a1]（不取模，可以越过一圈的两头）盖到的贴图像素：f(像素序号, 这个像素中心的弧长 a，和 a0 同一圈)
  const span = (y, a0, a1, f) => { if (y < 0 || y >= H) return; const q = period(y + 0.5) / seg;
    for (let i = Math.floor((a0 - M) / q); i <= Math.floor((a1 + M) / q); i++) {
      const lo = Math.max(a0, i * q - M), hi = Math.min(a1, (i + 1) * q + M); if (lo > hi) continue;
      const ii = ((i % seg) + seg) % seg, sh = (ii + 0.5) * Wq - (i + 0.5) * q;      // 弧长 → 贴图 x
      for (let x = Math.floor(lo + sh); x <= Math.floor(hi + sh); x++) { const a = x + 0.5 - sh; if (a < lo || a > hi || x < 0 || x >= W) continue; f(y * W + x, a); }
    } };
  const rows = [];
  for (let gy = -CH, row = 0; gy < H + 2; gy += CH * (0.9 + rnd() * 0.2), row++) {
    const yc = Math.max(0, Math.min(H - 1, Math.round(gy))), n = Math.max(1, Math.round(period(yc + 0.5) / (CW * (0.95 + rnd() * 0.1)))), off = (row & 1) * 0.5 + rnd() * 0.2, list = [];
    for (let k = 0; k < n; k++) { const v = Math.max(0, Math.min(1, (gy + CH) / H));
      list.push({ phi: (k + off + (rnd() - 0.5) * 0.3) / n, y0: Math.round(gy + (rnd() - 0.5) * 2), L: Math.round(CH * 1.9 + rnd() * 4 + v * 4), w: CW * 0.52 + rnd() * 1.5, b: Math.floor(2 + lift * 0.6 + v * 0.9 + rnd() * 0.9), v, snow: rnd() < snowK * (0.3 + v * 0.7), nd: Math.floor(rnd() * 5) }); }
    rows.push(list);
  }
  const dim = (i, k, dh) => { S.c[i * 3] *= k; S.c[i * 3 + 1] *= k; S.c[i * 3 + 2] *= k; S.hh[i] += dh; };
  for (let r = rows.length - 1; r >= 0; r--) for (const c of rows[r]) {
    // 第 y 行这一簇的中线（弧长）、半宽：根细、四成处最宽、叶尖收圆；中线跟着这一行的周长走（同一个角度：在树上顺着枝条往外撇）
    const shape = (y) => { const t = (y - c.y0 + 0.5) / c.L; if (t < 0 || t > 1) return null; const yc = Math.max(0, Math.min(H - 1, y));
      return { t, xc: c.phi * period(yc + 0.5), w: c.w * Math.pow(Math.sin(Math.PI * Math.min(1, 0.1 + t * 0.95)), 0.6) + 0.5 }; };
    // 影子：往右下偏一格、两格，压暗已经画好的（下面那几排）
    for (let y = c.y0; y < c.y0 + c.L; y++) { const s = shape(y); if (s) span(y + 2, s.xc - s.w + 1, s.xc + s.w + 1, (i) => dim(i, 0.82, -0.15)); }
    for (let y = c.y0; y < c.y0 + c.L; y++) { const s = shape(y), sb = shape(y + 1); if (!s) continue;
      span(y, s.xc - s.w, s.xc + s.w, (i, a) => {
        const dx = a - s.xc, d = dx / s.w, edgeB = !sb || Math.abs((a - sb.xc) / sb.w) > 1;      // 下沿：下一行这儿已经不是这一簇了
        // 针：左半边几道斜着往下撇的亮线（每 4 行一道，从中线往左下）
        const needle = d < 0.2 && ((y - c.y0 + c.nd - Math.abs(dx) * 1.1) % 5 + 5) % 5 < 1 && s.t > 0.2;
        let tone = c.b + (s.t > 0.5 ? 1 : 0);
        if (d > 0.62 || edgeB) tone -= 1;      // 右边、下沿：描一圈暗边，簇和簇分得开
        else if ((d < -0.3 && s.t > 0.3) || needle) tone += 1;      // 左边迎光、针
        set(S, i, pick(RP, tone), 0.2 + s.t * 0.6 + Math.sqrt(1 - d * d) * 0.5, s.t > 0.75 && !edgeB ? tipRo : 0.72, 0);      // 高度：一簇是个缓缓的拱，叶尖翘起来
      });
    }
    // 一团雪压在簇的上半截（圆鼓鼓的一坨：上面亮、下沿一道蓝灰的影子）
    if (c.snow) { const cy = c.y0 + c.L * 0.38, s0 = shape(Math.round(cy)); if (s0) { const rx = s0.w * (0.7 + rnd() * 0.25), ry = 2.2 + rnd() * 1.2;
      for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) { const f = (y + 0.5 - cy) / ry; if (Math.abs(f) > 1) continue; const hw = rx * Math.sqrt(1 - f * f);
        span(y, s0.xc - hw, s0.xc + hw, (i, a) => set(S, i, pick(R.snow, f < -0.35 ? 5 : f > 0.45 ? 1.5 : a - s0.xc > rx * 0.4 ? 2.8 : 3.8), 2 - f, 0.88, 0)); } } }
  }
  return S.cavity(o.cav === undefined ? 0.07 : o.cav);
}
// 树干 / 木头的树皮
export function barkSurf(w, h, seed) {
  const S = new Surf(w, h);
  S.each(0, 0, w, h, (x, y, i) => { const rg = fbm(x / 2.2, y / 9, 3, seed), g = hash2(x, y, seed + 1); set(S, i, pick(R.bark, rg * 4.2 - 0.3 + (g - 0.5) * 0.8), rg * 2.2, 0.95); });
  return S;
}
// 原木的截面：一圈圈年轮
export function logEnd(n, seed) {
  const S = new Surf(n, n), c = (n - 1) / 2;
  S.each(0, 0, n, n, (x, y, i) => { const d = Math.hypot(x - c, y - c), g = hash2(x, y, seed);
    if (d > c - 0.6) { set(S, i, R.bark[1], -0.5, 0.95); return; }
    set(S, i, [180 - d * 9 + (Math.floor(d) % 2 ? -12 : 6) + g * 8, 136 - d * 8 + (Math.floor(d) % 2 ? -10 : 4), 90 - d * 6], 0, 0.9); });
  return S;
}

// ---- 石头、砖、铁 ----
// 不规则的石块墙（一块块错缝，缝深、块面中间鼓）
export function stoneSurf(w, h, seed, o = {}) {
  const S = new Surf(w, h), bh = o.bh || 5, bw = o.bw || 8, ramp = o.ramp || R.stone;
  S.each(0, 0, w, h, (x, y, i) => {
    const row = Math.floor(y / bh), off = Math.floor(hash2(row, 1, seed) * bw), bx = Math.floor((x + off) / bw), u = (x + off) % bw, v = y % bh, g = hash2(x, y, seed + 2);
    if (u === 0 || v === 0) { set(S, i, [50, 50, 56], -1.4, 0.95); return; }
    const k = hash2(bx, row, seed + 3), e = Math.min(u - 1, bw - 1 - u, v - 1, bh - 1 - v);
    set(S, i, pick(ramp, 0.8 + k * 3 + (g - 0.5) * 0.6 + (v === 1 ? 0.6 : 0)), 0.4 + Math.min(e, 2) * 0.35 + g * 0.2, 0.85);
  });
  return S;
}
export function brickSurf(w, h, seed) {
  const S = new Surf(w, h);
  S.each(0, 0, w, h, (x, y, i) => { const row = Math.floor(y / 3), off = row & 1 ? 3 : 0, g = hash2(x, y, seed);
    if (y % 3 === 0 || (x + off) % 6 === 0) { set(S, i, [70, 60, 60], -1, 0.95); return; }
    set(S, i, pick(R.brick, 1.5 + (hash2(Math.floor((x + off) / 6), row, seed + 1) - 0.5) * 2.4 + (g - 0.5) * 0.5), 0.4 + g * 0.3, 0.8); });
  return S;
}
export function ironSurf(w, h, seed, tone = 1.6) {
  const S = new Surf(w, h, R.iron[1], 0.45, 0.6);
  S.each(0, 0, w, h, (x, y, i) => { const g = hash2(x, y, seed), n = fbm(x / 5, y / 5, 2, seed + 1); set(S, i, pick(R.iron, tone + (n - 0.5) * 1.4 + (g - 0.5) * 0.4), n * 0.6, 0.42, 0.6); });
  return S;
}
// 冰（屋檐的冰凌、岛沿的冰柱）：浅青、很光滑，往尖上越来越透（暗）
export function iceSurf(w, h, seed) {
  const S = new Surf(w, h);
  S.each(0, 0, w, h, (x, y, i) => { const v = y / h, g = hash2(x, y, seed); set(S, i, [150 + 70 * (1 - v) + g * 20, 196 + 40 * (1 - v) + g * 14, 228 + 20 * (1 - v)], (x === 1 ? 1 : 0), 0.08, 0.1); });
  return S;
}

// ---- 墙 ----
// 半木结构：奶油色灰泥 + 深色木梁（四角立柱、上下横梁、中间两根柱、几根斜撑）+ 底下一圈石头墙基。top = 上面几行是山墙的三角（梁在那里只画中柱）
export function timberWall(W, H, seed, o = {}) {
  const S = new Surf(W, H), top = o.top || 0, PL = 7;
  S.each(0, 0, W, H, (x, y, i) => { const g = hash2(x, y, seed), n = fbm(x / 9, y / 9, 3, seed + 1), st = smooth(0.58, 0.8, fbm(x / 3, y / 16, 2, seed + 2)) * 0.12;
    const c = pick(R.plaster, 2.2 + (n - 0.5) * 2 + (g - 0.5) * 0.5); set(S, i, [c[0] * (1 - st), c[1] * (1 - st), c[2] * (1 - st * 0.8)], (g - 0.5) * 0.4, 0.92); });
  const beam = (x0, y0, w, h) => S.each(x0, y0, w, h, (x, y, i) => { const g = hash2(x, y, seed + 4), gr = fbm(x / 1.5, y / 6, 2, seed + 5);
    set(S, i, pick(R.beam, 1.2 + (gr - 0.5) * 1.6 + (g - 0.5) * 0.5 + ((x === x0 || y === y0) ? 0.6 : 0)), 0.8, 0.85); });
  const yb = H - PL, yt = top;
  beam(0, yt, W, 3); beam(0, yb - 3, W, 3);
  beam(0, yt, 3, yb - yt); beam(W - 3, yt, 3, yb - yt);
  for (const f of o.posts || [1 / 3, 2 / 3]) beam(Math.round(W * f) - 1, yt, 3, yb - yt);
  for (const [a, b, c, d] of o.braces || []) for (let s = 0; s <= 1; s += 1 / 60) { const x = Math.round(a + (c - a) * s), y = Math.round(b + (d - b) * s); beam(x, y, 2, 2); }
  if (top > 0) { beam(Math.round(W / 2) - 1, 0, 3, top); }
  // 石头墙基
  S.each(0, yb, W, PL, (x, y, i) => { const row = Math.floor((y - yb) / 3.5), off = (row & 1) * 3, u = (x + off) % 6, g = hash2(x, y, seed + 6);
    if (u === 0 || (y - yb) % 4 === 0) { set(S, i, [56, 54, 58], -1.2, 0.95); return; }
    set(S, i, pick(R.stone, 1 + hash2(Math.floor((x + off) / 6), row, seed + 7) * 2.6 + (g - 0.5) * 0.6), 0.6, 0.85); });
  return S;
}
// 北欧红木屋：竖向的板 + 压条（亮一点、凸一点），四角白色包边，底下石头墙基
export function faluWall(W, H, seed, o = {}) {
  const S = new Surf(W, H), PL = 6;
  S.each(0, 0, W, H, (x, y, i) => { const b = Math.floor(x / 5), u = x % 5, g = hash2(x, y, seed), gr = fbm(x / 1.4, y / 9, 2, seed + b);
    let c = pick(R.falu, 1.6 + (hash2(b, 3, seed) - 0.5) * 1.2 + (gr - 0.5) * 1.2 + (g - 0.5) * 0.4), hh = 0;
    if (u === 0) { c = c.map((v) => v * 1.18); hh = 1; } else if (u === 1) { c = c.map((v) => v * 0.72); hh = -0.6; }
    set(S, i, c, hh, 0.8); });
  if (!o.noCorner) for (const x0 of [0, W - 3]) S.each(x0, 0, 3, H - PL, (x, y, i) => set(S, i, pick(R.snow, 3 + (hash2(x, y, seed + 2) - 0.5) * 0.8 - (x === x0 + 2 ? 0.8 : 0)), 1, 0.7));
  if (o.top) S.each(0, o.top, W, 2, (x, y, i) => set(S, i, pick(R.snow, 3.2 - (y - o.top) * 1.2), 1, 0.7));
  S.each(0, H - PL, W, PL, (x, y, i) => { const row = Math.floor((y - H + PL) / 3), off = (row & 1) * 3, u = (x + off) % 6;
    if (u === 0 || (y - H + PL) % 3 === 0) { set(S, i, [52, 50, 56], -1.2, 0.95); return; }
    set(S, i, pick(R.stone, 1 + hash2(Math.floor((x + off) / 6), row, seed + 7) * 2.6), 0.6, 0.85); });
  return S;
}
// 一扇亮着暖光的窗：深色窗框、十字窗棂、两边拉开的窗帘、窗台上一盏蜡烛的剪影、玻璃下角结的霜（白、不发光）
// o.shutter：两侧百叶窗的颜色；o.round：顶上一个小半圆（阁楼窗）
export function paintWin(S, cx, cy, w, h, seed, o = {}) {
  const x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h / 2), rr = rng(seed);
  if (!S.em) S.em = new Float32Array(S.w * S.h * 3);
  if (o.shutter) for (const sx of [x0 - 5, x0 + w + 1]) S.each(sx, y0 - 1, 4, h + 2, (x, y, i) => { const g = hash2(x, y, seed);
    set(S, i, o.shutter.map((v) => v * ((y - y0) % 3 === 0 ? 0.72 : 1) * (0.94 + g * 0.1)), (y - y0) % 3 === 0 ? -0.6 : 0.6, 0.7); });
  S.rect(x0 - 1, y0 - 1, w + 2, h + 2, o.frame || [56, 40, 30], { h: 1, ro: 0.7 });
  const candle = rr() < 0.7, cpos = Math.floor(w * (0.3 + rr() * 0.4)), cat = !candle && rr() < 0.5;
  S.each(x0, y0, w, h, (x, y, i) => {
    const u = x - x0, v = y - y0;
    let col = [255, 204, 126], k = 1.05 - (v / h) * 0.3 + (hash2(u >> 1, v >> 1, seed) - 0.5) * 0.06;
    if (u < 3 || u >= w - 3) { col = o.curtain || [196, 62, 52]; k *= 0.86 + ((u & 1) ? 0.08 : 0); }
    if (candle && v >= h - 6 && Math.abs(u - cpos) <= 0) { col = [250, 240, 220]; k = 1.15; }
    if (candle && v === h - 7 && u === cpos) { col = [255, 236, 160]; k = 1.6; }
    if (cat && v >= h - 5 && u >= cpos - 2 && u <= cpos + 2 && !(v === h - 5 && (u === cpos)) ) { col = [40, 26, 20]; k = 1; }
    const fr = (h - 1 - v) + Math.min(u, w - 1 - u) * 0.7 + hash2(u, v, seed + 2) * 1.8;
    if (fr < 3.2) { set(S, i, [222, 232, 246], -0.8, 0.5, 0); S.em[i * 3] = S.em[i * 3 + 1] = S.em[i * 3 + 2] = 0; return; }
    set(S, i, col.map((c) => c * k), -1.6, 0.25, 0); S.em.set(col.map((c) => c * k * 0.85), i * 3);
  });
  const mc = o.frame || [56, 40, 30];
  S.rect(x0 + (w >> 1), y0, 1, h, mc, { h: 0, e: [0, 0, 0] }); S.rect(x0, y0 + (h >> 1) - 1, w, 1, mc, { h: 0, e: [0, 0, 0] });
}
// 门：竖向木板、门框、顶上一个小亮窗、金色门把手，门上挂一个花环（深浅绿的一圈、几颗红果子、下面一个红蝴蝶结）
export function doorSurf(W, H, col, seed, o = {}) {
  const S = new Surf(W, H);
  S.each(0, 0, W, H, (x, y, i) => { const b = Math.floor(x / 4), g = hash2(x, y, seed), gr = fbm(x / 1.6, y / 8, 2, seed + b);
    set(S, i, col.map((v) => v * (0.88 + (hash2(b, 1, seed) - 0.5) * 0.12 + (gr - 0.5) * 0.14 + (g - 0.5) * 0.05) * (x % 4 === 0 ? 0.7 : 1)), x % 4 === 0 ? -0.8 : 0.3, 0.6); });
  S.frame(0, 0, W, H, col.map((v) => v * 0.6), { h: 1 });
  if (!S.em) S.em = new Float32Array(W * H * 3);
  S.each(3, 3, W - 6, 4, (x, y, i) => { set(S, i, [255, 206, 130], -1, 0.2); S.em.set([230, 170, 90], i * 3); });
  S.rect(W - 4, Math.round(H * 0.56), 2, 2, [230, 190, 90], { me: 1, ro: 0.25, h: 1.4 });
  if (o.wreath !== false) {
    const cx = (W - 1) / 2, cy = Math.round(H * 0.38), r0 = 2.4, r1 = 4.6;
    for (let y = Math.floor(cy - r1); y <= cy + r1; y++) for (let x = Math.floor(cx - r1); x <= cx + r1; x++) {
      const d = Math.hypot(x - cx, y - cy); if (d < r0 || d > r1) continue;
      const g = hash2(x, y, seed + 9), up = y < cy;
      if (g > 0.86) S.px(x, y, [210, 30, 36], { h: 2, ro: 0.3 });
      else S.px(x, y, pick(R.holly, 1 + (up ? 1.3 : 0.4) + (g - 0.5) * 1.6 + (d > r1 - 1 ? -0.6 : 0)), { h: 1.6 + g, ro: 0.6 });
    }
    for (const [dx, dy] of [[-2, 0], [-1, 0], [-1, -1], [0, 0], [1, 0], [1, -1], [2, 0], [-1, 1], [1, 1], [-2, 2], [2, 2]]) S.px(Math.round(cx + dx), Math.round(cy + r1 - 1 + dy), dy < 0 ? [236, 60, 60] : [190, 26, 32], { h: 2.2, ro: 0.4 });
  }
  return S.cavity(0.1);
}
// 屋顶的瓦（屋檐那一条侧面看得到的瓦头）
export function tileEdge(w, h, seed) {
  const S = new Surf(w, h);
  S.each(0, 0, w, h, (x, y, i) => { const u = x % 4, g = hash2(x, y, seed); set(S, i, pick(R.tile, 1 + (u === 0 ? -1 : u === 1 ? 0.8 : 0) + (g - 0.5) * 0.6 + (y === 0 ? 0.8 : 0)), u === 0 ? -1 : 0.6, 0.6); });
  return S;
}

// ---- 礼物 ----
// 礼物盒的一面：纸的底色 + 小花纹（圆点 / 条纹 / 星点），正中一道丝带（亮边、凸起）
export function giftSide(w, h, col, rib, pat, seed, ribbon = true) {
  const S = new Surf(w, h, col, 0.55);
  const c2 = col.map((v) => Math.min(255, v * 1.35 + 30));
  S.each(0, 0, w, h, (x, y, i) => { const g = hash2(x, y, seed); let c = col.map((v) => v * (0.94 + g * 0.1));
    if (pat === 1 && ((x + y * 2) % 6 === 0 || (x + y * 2) % 6 === 1)) c = c2;
    if (pat === 2 && (x % 4 === 1 && y % 4 === 1)) c = c2;
    if (pat === 3 && hash2(x >> 1, y >> 1, seed + 3) > 0.86 && ((x + y) & 1)) c = [250, 230, 150];
    set(S, i, c, 0, 0.55); });
  if (ribbon) { const m = Math.floor(w / 2) - 1; S.each(m, 0, 3, h, (x, y, i) => set(S, i, rib.map((v) => v * (x === m ? 1.25 : x === m + 2 ? 0.75 : 1)), 1.2, 0.3, 0.2)); }
  return S.bevel(0, 0, w, h, 1.12, 0.8);
}
export function giftTop(w, h, col, rib, pat, seed) {
  const S = giftSide(w, h, col, rib, pat, seed, false), mx = Math.floor(w / 2) - 1, my = Math.floor(h / 2) - 1;
  S.each(mx, 0, 3, h, (x, y, i) => set(S, i, rib.map((v) => v * (x === mx ? 1.25 : x === mx + 2 ? 0.8 : 1)), 1.2, 0.3, 0.2));
  S.each(0, my, w, 3, (x, y, i) => set(S, i, rib.map((v) => v * (y === my ? 1.25 : y === my + 2 ? 0.8 : 1)), 1.2, 0.3, 0.2));
  return S;
}

// ---- 地面 ----
// 整个岛面一张图：厚雪（起伏、风纹、闪光）、清出来的石子路（石头一块块冒出来，缝里塞着雪，路两边扫起来的雪埂）、
// 结冰的小池塘（深色、很光滑 → 地面倒影把树和彩灯映出来；冰裂纹、岸边一圈霜白）、一串脚印、雪橇的两道辙
export function paintGround(r, env) {
  const W = Math.round(2 * r * T), S = new Surf(W, W);
  S.each(0, 0, W, W, (px, py, i) => {
    const x = -r + (px + 0.5) / T, z = -r + (py + 0.5) / T, g = hash2(px, py, 11), n = fbm(x * 0.9, z * 0.9, 3, 13), dn = fbm(x * 2.4 + 5, z * 2.4, 2, 17), rp = fbm(x * 1.4 + z * 5.5, z * 1.2 - x * 0.4, 2, 19);
    let col = pick(R.snow, (env.tone || 3.4) + (n - 0.5) * 1.7 + (dn - 0.5) * 0.7 + (rp - 0.5) * 0.4 + (g - 0.5) * 0.4), hh = n * 2 + dn * 0.7 + rp * 0.5 + g * 0.15, ro = 0.9, me = 0;
    if (g > 0.991) { col = [255, 255, 255]; ro = 0.16; me = 0.25; hh += 0.5; }
    // 石子路
    const dp = env.pathD(x, z), hw = 0.29 + (fbm(x * 3, z * 3, 2, 23) - 0.5) * 0.12;
    if (dp < hw) {
      const C = 6; let f1 = 99, f2 = 99, cid = 0;
      const cx = Math.floor(px / C), cy = Math.floor(py / C);
      for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const qx = cx + k, qy = cy + j, sx = qx * C + 1 + hash2(qx, qy, 29) * (C - 2), sy = qy * C + 1 + hash2(qx, qy, 31) * (C - 2), d = Math.hypot(px - sx, py - sy);
        if (d < f1) { f2 = f1; f1 = d; cid = qx * 7919 + qy; } else if (d < f2) f2 = d; }
      const cover = fbm(x * 1.7, z * 1.7, 3, 37) - 0.25 * (1 - dp / hw);
      if (f2 - f1 < 1.2) { col = pick(R.snow, 2.4 + g * 0.8); hh = -0.4; ro = 0.9; }
      else if (cover > 0.6) { col = pick(R.snow, 2.8 + (cover - 0.6) * 6); hh = 0.4; ro = 0.9; }
      else { const k = hash2(cid, 3, 41); col = pick(R.stone, 0.6 + k * 3.2 + (g - 0.5) * 0.5 - f1 * 0.08); hh = 1.3 - f1 * 0.25; ro = 0.66; me = 0; }
    } else if (dp < hw + 0.13) { const e = 1 - (dp - hw) / 0.13; hh += 1.8 * e; col = pick(R.snow, 4.2 + e * 0.8 + (g - 0.5) * 0.4); }
    // 池塘
    const pe = env.pondE(x, z);
    if (pe < 0.88) {
      const fr = smooth(0.62, 0.88, pe), nn = fbm(x * 1.2, z * 1.2, 3, 43), cr = Math.abs(fbm(x * 1.6 + 3, z * 1.6, 3, 47) - 0.5) < 0.011 || Math.abs(fbm(x * 3.1, z * 3.1 + 7, 2, 53) - 0.5) < 0.008;
      col = pick(R.ice, 1.8 + (nn - 0.5) * 2 + pe * 1.4); ro = 0.05; me = 0; hh = 0;
      if (cr) { col = [120, 152, 180]; ro = 0.35; hh = -0.3; }
      if (fr > 0) { const w2 = fr * (0.5 + hash2(px >> 1, py >> 1, 59) * 0.5); col = col.map((c, k) => c + ([226, 234, 246][k] - c) * w2); ro = 0.05 + w2 * 0.8; hh = w2 * 0.6; }
    } else if (pe < 1.08) { const e = 1 - Math.abs(pe - 0.98) / 0.1; hh += 1.6 * e; col = pick(R.snow, 4 + e); }
    set(S, i, col, hh, ro, me);
  });
  // 脚印：一左一右，一个个往下按的小椭圆（底下暗一点、蓝一点，前沿挤起一道亮边）
  for (const [wx, wz, a] of env.prints) {
    const ca = Math.cos(a), sa = Math.sin(a), cpx = (wx + r) * T, cpy = (wz + r) * T;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const u = (dx * ca + dy * sa) / 1.6, v = (-dx * sa + dy * ca) / 2.6, q = u * u + v * v, x = Math.round(cpx + dx), y = Math.round(cpy + dy);
      if (x < 0 || y < 0 || x >= W || y >= W) continue; const i = y * W + x;
      if (q < 1) { S.c[i * 3] *= 0.8; S.c[i * 3 + 1] *= 0.84; S.c[i * 3 + 2] *= 0.92; S.hh[i] = -1.4; }
      else if (q < 1.5 && v > 0.4) { S.hh[i] += 0.8; }
    }
  }
  // 雪橇辙
  for (const [ax, az, bx, bz] of env.tracks) { const L = Math.hypot(bx - ax, bz - az) * T;
    for (let s = 0; s <= L; s++) { const x = Math.round((ax + (bx - ax) * s / L + r) * T), y = Math.round((az + (bz - az) * s / L + r) * T);
      for (const d of [0, 1]) { const i = (y) * W + x + d; if (i < 0 || i >= W * W) continue; S.c[i * 3] *= 0.82; S.c[i * 3 + 1] *= 0.86; S.c[i * 3 + 2] *= 0.93; S.hh[i] = -1.1; } } }
  return S;
}
