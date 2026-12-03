// 像素材质：全部在 CPU 上“画”出来（反照率 / 高度 → 法线 / 粗糙 / 金属 / 自发光），再拼进图集。
// 贴图密度每格 32 像素、最近邻采样：材质本身是像素画，光影是高清的。颜色一律写 sRGB 0-255。
import * as THREE from "three";
import { T, REG, hash2, vnoise, fbm, clamp, smooth, rng } from "./lib.js";

export class Surf {
  constructor(w, h, col = [128, 128, 128], ro = 0.85, me = 0) {
    this.w = w; this.h = h; const n = w * h;
    this.c = new Float32Array(n * 3); this.hh = new Float32Array(n); this.ro = new Float32Array(n).fill(ro); this.me = new Float32Array(n).fill(me); this.em = null;
    for (let i = 0; i < n; i++) { this.c[i * 3] = col[0]; this.c[i * 3 + 1] = col[1]; this.c[i * 3 + 2] = col[2]; }
  }
  // 画一个像素。o：a 混合比、k 乘亮度、ro / me 粗糙金属、h 设高度、dh 加高度、e 自发光颜色
  px(x, y, col, o) {
    x |= 0; y |= 0; if (x < 0 || y < 0 || x >= this.w || y >= this.h) return this;
    const i = y * this.w + x, c = this.c;
    if (col) { const a = o && o.a !== undefined ? o.a : 1; c[i * 3] += (col[0] - c[i * 3]) * a; c[i * 3 + 1] += (col[1] - c[i * 3 + 1]) * a; c[i * 3 + 2] += (col[2] - c[i * 3 + 2]) * a; }
    if (o) {
      if (o.k !== undefined) { c[i * 3] *= o.k; c[i * 3 + 1] *= o.k; c[i * 3 + 2] *= o.k; }
      if (o.ro !== undefined) this.ro[i] = o.ro; if (o.me !== undefined) this.me[i] = o.me;
      if (o.h !== undefined) this.hh[i] = o.h; if (o.dh !== undefined) this.hh[i] += o.dh;
      if (o.e) { if (!this.em) this.em = new Float32Array(this.w * this.h * 3); this.em[i * 3] = o.e[0]; this.em[i * 3 + 1] = o.e[1]; this.em[i * 3 + 2] = o.e[2]; }
    }
    return this;
  }
  rect(x, y, w, h, col, o) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, col, o); return this; }
  frame(x, y, w, h, col, o) { for (let i = 0; i < w; i++) { this.px(x + i, y, col, o); this.px(x + i, y + h - 1, col, o); } for (let j = 1; j < h - 1; j++) { this.px(x, y + j, col, o); this.px(x + w - 1, y + j, col, o); } return this; }
  line(x0, y0, x1, y1, col, o) {
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0; const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx - dy;
    for (;;) { this.px(x0, y0, col, o); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 > -dy) { e -= dy; x0 += sx; } if (e2 < dx) { e += dx; y0 += sy; } }
    return this;
  }
  disc(cx, cy, r, col, o) { for (let j = Math.floor(cy - r); j <= cy + r; j++) for (let i = Math.floor(cx - r); i <= cx + r; i++) { const dx = i + 0.5 - cx, dy = j + 0.5 - cy; if (dx * dx + dy * dy <= r * r) this.px(i, j, col, o); } return this; }
  // 每个像素调一次 f(x, y, 像素序号)，在里面直接改各通道
  each(x, y, w, h, f) { for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j++) for (let i = Math.max(0, x); i < Math.min(this.w, x + w); i++) f(i, j, j * this.w + i); return this; }
  mul(x, y, w, h, k) { return this.each(x, y, w, h, (i, j, n) => { this.c[n * 3] *= k; this.c[n * 3 + 1] *= k; this.c[n * 3 + 2] *= k; }); }
  // 颗粒：逐像素亮度抖动 + 低频色块
  grain(x, y, w, h, amt, seed = 1, blot = 0, scale = 6) {
    return this.each(x, y, w, h, (i, j, n) => { const k = 1 + (hash2(i, j, seed) - 0.5) * 2 * amt + (blot ? (fbm(i / scale, j / scale, 3, seed + 3) - 0.5) * 2 * blot : 0); this.c[n * 3] *= k; this.c[n * 3 + 1] *= k; this.c[n * 3 + 2] *= k; });
  }
  // 像素画的描边立体感：上 / 左提亮，下 / 右压暗，各 1 像素
  bevel(x, y, w, h, hi = 1.14, lo = 0.8, dh = 0) {
    for (let i = 0; i < w; i++) { this.px(x + i, y, null, { k: hi, dh }); this.px(x + i, y + h - 1, null, { k: lo, dh: -dh }); }
    for (let j = 1; j < h - 1; j++) { this.px(x, y + j, null, { k: (hi + 1) / 2, dh }); this.px(x + w - 1, y + j, null, { k: (lo + 1) / 2, dh: -dh }); }
    return this;
  }
  // 竖向流痕（锈、水渍）：从 (x, y) 往下拖 len 像素
  streak(x, y, len, col, a0 = 0.6, seed = 1) { for (let j = 0; j < len; j++) { const a = a0 * (1 - j / len) * (0.6 + 0.4 * hash2(x, y + j, seed)); this.px(x, y + j, col, { a }); if (hash2(x + 9, y + j, seed) > 0.6) this.px(x + (hash2(x, j, seed + 1) > 0.5 ? 1 : -1), y + j, col, { a: a * 0.5 }); } return this; }
  rivet(x, y, col = [226, 222, 212]) { this.rect(x, y, 2, 2, col, { h: 1.6, ro: 0.3, me: 1 }); this.px(x, y, [248, 246, 240]); this.px(x + 2, y + 1, null, { k: 0.72 }); this.px(x + 2, y + 2, null, { k: 0.72 }); this.px(x + 1, y + 2, null, { k: 0.72 }); return this; }
  emit(x, y, w, h, col) { if (!this.em) this.em = new Float32Array(this.w * this.h * 3); return this.each(x, y, w, h, (i, j, n) => { this.em[n * 3] = col[0]; this.em[n * 3 + 1] = col[1]; this.em[n * 3 + 2] = col[2]; }); }
  // 凹处压暗（非方向性）：比周围低的像素暗一点
  cavity(k = 0.1) {
    const w = this.w, h = this.h, hh = this.hh, c = this.c, at = (x, y) => hh[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)];
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) * 0.25 - hh[y * w + x];
    for (let i = 0; i < w * h; i++) { const f = 1 - clamp(out[i] * k, -0.12, 0.3); c[i * 3] *= f; c[i * 3 + 1] *= f; c[i * 3 + 2] *= f; }
    return this;
  }
}
export const pick = (ramp, t) => ramp[clamp(Math.floor(t), 0, ramp.length - 1)];

// 把一张 Surf 写进 RGBA8 数组（法线从高度差分得到；(nx, ny) 沿贴图的右 / 下方向）
function blit(S, A, N, O, E, AW, ax, ay, pad, bump, ya = -pad, yb = S.h + pad) {
  const w = S.w, h = S.h, hh = S.hh;
  for (let y = ya; y < yb; y++) for (let x = -pad; x < w + pad; x++) {
    const sx = clamp(x, 0, w - 1), sy = clamp(y, 0, h - 1), i = sy * w + sx, o = ((ay + y) * AW + ax + x) * 4;
    A[o] = clamp(S.c[i * 3], 0, 255); A[o + 1] = clamp(S.c[i * 3 + 1], 0, 255); A[o + 2] = clamp(S.c[i * 3 + 2], 0, 255); A[o + 3] = 255;
    const hl = hh[sy * w + Math.max(0, sx - 1)], hr = hh[sy * w + Math.min(w - 1, sx + 1)], hu = hh[Math.max(0, sy - 1) * w + sx], hd = hh[Math.min(h - 1, sy + 1) * w + sx];
    let nx = (hl - hr) * bump, ny = (hu - hd) * bump, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    N[o] = nx * 127.5 + 127.5; N[o + 1] = ny * 127.5 + 127.5; N[o + 2] = nz * 127.5 + 127.5; N[o + 3] = 255;
    O[o] = 255; O[o + 1] = clamp(S.ro[i], 0.03, 1) * 255; O[o + 2] = clamp(S.me[i], 0, 1) * 255; O[o + 3] = 255;
    if (E) { if (S.em) { E[o] = clamp(S.em[i * 3], 0, 255); E[o + 1] = clamp(S.em[i * 3 + 1], 0, 255); E[o + 2] = clamp(S.em[i * 3 + 2], 0, 255); } E[o + 3] = 255; }
  }
}
function dataTex(d, w, h, srgb) { const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }

export class Atlas {
  constructor(w = 2048, h = 2048) { this.w = w; this.h = h; this.A = new Uint8Array(w * h * 4); this.N = new Uint8Array(w * h * 4); this.O = new Uint8Array(w * h * 4); this.E = new Uint8Array(w * h * 4); this.x = 0; this.y = 0; this.rowH = 0; this.used = 0; }
  add(S, bump = 0.55) {
    const P = 2, w = S.w + P * 2, h = S.h + P * 2;
    if (this.x + w > this.w) { this.x = 0; this.y += this.rowH; this.rowH = 0; }
    if (this.y + h > this.h) throw new Error("HD 图集放不下了");
    const r = { x: this.x + P, y: this.y + P, w: S.w, h: S.h };
    blit(S, this.A, this.N, this.O, this.E, this.w, r.x, r.y, P, bump);
    this.x += w; if (h > this.rowH) this.rowH = h; this.used += w * h;
    return r;
  }
  textures({ pixelStable = false } = {}) {
    const textures = { A: dataTex(this.A, this.w, this.h, true), N: dataTex(this.N, this.w, this.h), O: dataTex(this.O, this.w, this.h), E: dataTex(this.E, this.w, this.h, true) };
    if (pixelStable) {
      for (const texture of Object.values(textures)) texture.magFilter = texture.minFilter = THREE.LinearFilter;
      textures.pixelGrid = new THREE.Vector2(this.w, this.h);
    }
    return textures;
  }
}
export function* surfTexturesGen(S, bump = 0.55) {
  const n = S.w * S.h * 4, A = new Uint8Array(n), N = new Uint8Array(n), O = new Uint8Array(n);
  for (let y = 0; y < S.h; y += 24) { blit(S, A, N, O, null, S.w, 0, 0, 0, bump, y, Math.min(S.h, y + 24)); yield; }
  return { A: dataTex(A, S.w, S.h, true), N: dataTex(N, S.w, S.h), O: dataTex(O, S.w, S.h) };
}
// 取图集里一块的子区域（单位：贴图像素）
export const sub = (r, x, y, w, h) => ({ x: r.x + x, y: r.y + y, w, h });

// ---- 调色板 ----
export const PAL = {
  cream: [[172, 162, 143], [190, 180, 160], [205, 196, 176], [217, 209, 190], [228, 221, 205]],     // 室内钢板的旧米色漆
  steel: [[70, 72, 78], [96, 99, 106], [122, 126, 133], [146, 150, 157], [170, 174, 181]],
  plate: [[160, 158, 152], [174, 172, 166], [187, 185, 178], [198, 196, 189], [208, 206, 199]],     // 工作间的浅色钢板地面（原版 55 号图块）
  rust: [[92, 52, 34], [124, 72, 42], [152, 94, 54], [176, 118, 66]],
  conc: [[128, 124, 116], [148, 144, 135], [166, 162, 152], [183, 179, 169], [198, 194, 184], [212, 208, 198]],   // 室外素混凝土
  cap: [[170, 157, 132], [188, 175, 150], [203, 192, 168], [216, 206, 184], [227, 219, 199]],        // 墙顶剖面（原版的米黄墙顶）
  moss: [[40, 62, 32], [56, 84, 38], [78, 108, 46], [104, 132, 56]],
  wood: [[96, 64, 36], [122, 84, 46], [146, 104, 58], [168, 124, 72], [190, 146, 90]],
  sand: [[160, 136, 96], [177, 153, 110], [192, 168, 124], [205, 183, 140], [217, 197, 156]],
  soil: [[62, 46, 32], [80, 60, 40], [100, 76, 50]],
  grassG: [[88, 104, 64], [102, 120, 72], [116, 136, 80], [130, 150, 88]],                               // 草底下的地皮（比草叶暗）
  grassB: [[106, 120, 78], [126, 140, 88], [146, 158, 100], [166, 176, 112], [186, 194, 128]],              // 草叶
  dry: [[146, 150, 86], [168, 168, 98], [188, 184, 112]],
  checkL: [176, 170, 157], checkD: [108, 107, 110],
  yellow: [[178, 126, 44], [198, 144, 54], [214, 160, 66], [228, 178, 82]],
  leaf: [[26, 58, 40], [36, 80, 44], [52, 106, 46], [78, 134, 50], [112, 162, 58], [150, 186, 72]],
};

// 草地色调：地皮和草叶用同一张“斑块图”，颜色才连得上（返回 0..1）
export function grassTone(x, z) { return clamp(fbm(x * 0.33 + 3.1, z * 0.33 + 7.7, 3, 61) * 0.7 + fbm(x * 1.5 + 20, z * 1.5 + 4, 2, 67) * 0.3, 0, 1); }

// ---- 地面：整块唯一的一张图 ----
export const K = { OUT: 0, CHECK: 2, YELLOW: 3, STEEL: 4, SCUFF: 5, CONC: 6, SAND: 7 };
// env：kindAt(x, z) 室内地面种类（室外返回 OUT）、sandAt(x, z) 室外这点是不是沙地（0..1 平滑权重）、wallDist(x, z) 离最近墙面多远、track(x, z) 车辙强度
export function* paintGroundGen(env) {
  const W = REG.w * T, H = REG.h * T, S = new Surf(W, H);
  const c = S.c, hh = S.hh, ro = S.ro, me = S.me;
  const kindRow = new Uint8Array(W);
  for (let py = 0; py < H; py++) {
    if ((py & 3) === 3) yield;
    const z = REG.z0 + (py + 0.5) / T;
    for (let px = 0; px < W; px++) {
      const x = REG.x0 + (px + 0.5) / T, i = py * W + px, u = px & (T - 1), v = py & (T - 1), g = hash2(px, py, 7);
      let k = env.kindAt(x, z), r = 0, gg = 0, b = 0, h = 0, rr = 0.9, m = 0;
      if (k === K.OUT) {
        const n1 = fbm(x * 1.3 + 11, z * 1.3 + 5, 3, 23), s = env.sandAt(x, z) + (n1 - 0.5) * 0.8 + (fbm(x * 5, z * 5, 2, 29) - 0.5) * 0.25;
        if (s > 0.5) k = K.SAND;
        else {
          const t = grassTone(x, z), idx = t * 4.6 - 0.5 + (g - 0.5) * 0.8, col = pick(PAL.grassG, idx);
          r = col[0]; gg = col[1]; b = col[2]; h = g * 0.8; rr = 0.95;
          const bare = fbm(x * 0.8 + 50, z * 0.8 + 9, 3, 31);
          if (bare < 0.2 || s > 0.44) { const so = pick(PAL.soil, (bare < 0.2 ? bare * 9 : 1.4) + g), a = s > 0.44 ? 1 : 0.55; r += (so[0] - r) * a; gg += (so[1] - gg) * a; b += (so[2] - b) * a; h = -0.4 + g * 0.5; }
        }
      }
      if (k === K.SAND) {
        const n = fbm(x * 0.55 + 2, z * 0.55 + 8, 4, 37), n2 = fbm(x * 2.4, z * 2.4, 3, 41), col = pick(PAL.sand, 0.6 + n * 3.4 + (n2 - 0.5) * 1.7 + (g - 0.5) * 0.6);
        r = col[0]; gg = col[1]; b = col[2]; h = n2 * 1.1 + g * 0.35; rr = 0.96;
        const tr = env.track(x, z);
        if (tr > 0.02) { const kk = 1 - tr * 0.3; r *= kk; gg *= kk; b *= kk; h -= tr * 1.3; }
        const pc = hash2(px >> 1, py >> 1, 43);
        if (pc > 0.975) { const lit = (px & 1) + (py & 1) === 0, pg = 118 + hash2(px >> 1, py >> 1, 45) * 60; r = pg * (lit ? 1.16 : 0.84); gg = r * 0.98; b = r * 0.93; h += 1.5; }
        else if (pc < 0.012) { r *= 0.72; gg *= 0.72; b *= 0.72; h -= 0.8; }
      } else if (k === K.CHECK || k === K.SCUFF) {
        const cx = px >> 2, cy = py >> 2, ck = (cx + cy) & 1, va = hash2(cx, cy, 5), base = ck ? PAL.checkL : PAL.checkD, kv = 0.95 + 0.1 * va;
        r = base[0] * kv; gg = base[1] * kv; b = base[2] * kv;
        const wr = smooth(0.5, 0.78, fbm(x * 0.6 + 3, z * 0.6 + 1, 3, 11));
        r += (146 - r) * wr * 0.4; gg += (138 - gg) * wr * 0.4; b += (124 - b) * wr * 0.4;
        const gk = 0.97 + 0.06 * g; r *= gk; gg *= gk; b *= gk;
        h = (va - 0.5) * 0.5; rr = 0.3 + 0.3 * wr;
        if ((px & 3) === 3 && (py & 3) === 3) { r *= 0.9; gg *= 0.9; b *= 0.9; h -= 0.3; }
        if (va > 0.965 && (px & 3) < 2 && (py & 3) < 2) { r *= 0.8; gg *= 0.8; b *= 0.8; h -= 0.5; rr = 0.8; }
        const pol = smooth(0.6, 0.72, fbm(x * 0.7 + 9, z * 0.7 + 4, 3, 21)); rr += (0.1 - rr) * pol * 0.8;
        if (k === K.SCUFF) {
          // 原版 56 号图块：棋盘地砖上散着一片黑色碎点 —— 做成磕碎的地砖：一个个小坑，夹着几粒翘起来的碎渣
          const cl = fbm(x * 2.4 + 7, z * 2.4, 2, 13), hq = hash2(px >> 1, py >> 1, 14);
          r *= 0.95; gg *= 0.95; b *= 0.95;
          if (hq > 0.87 - cl * 0.2) { const dk = 62 + hash2(px, py, 15) * 20; r = dk; gg = dk - 2; b = dk - 4; h = -1.5; rr = 0.92; }
          else if (hq < 0.035) { r *= 1.16; gg *= 1.16; b *= 1.14; h = 0.9; rr = 0.6; }
        }
      } else if (k === K.YELLOW) {
        const tn = fbm(x * 1.7 + 4, z * 1.7 + 6, 3, 15), col = pick(PAL.yellow, 0.4 + tn * 3.2 + (g - 0.5) * 0.8), wv = (((u >> 1) + (v >> 1)) & 1) ? 1.035 : 0.965;
        r = col[0] * wv; gg = col[1] * wv; b = col[2] * wv; rr = 0.88; h = (wv - 1) * 4;
        if (u === 0 || v === 0 || u === T - 1 || v === T - 1) { r = 112; gg = 78; b = 30; h = -1.4; }
        else if (u === 1 || v === 1) { r *= 1.12; gg *= 1.12; b *= 1.12; }
        else if (((u === 5 || u === T - 6) && v >= 5 && v <= T - 6) || ((v === 5 || v === T - 6) && u >= 5 && u <= T - 6)) { if (((u + v) >> 1) & 1) { r = 238; gg = 202; b = 118; h = 0.6; } }
        if ((u === 3 || u === 4 || u === T - 5 || u === T - 4) && (v === 3 || v === 4 || v === T - 5 || v === T - 4)) { r = 244; gg = 214; b = 140; h = 1.2; }
      } else if (k === K.STEEL) {
        // 原版 55 号图块：一格一块的浅色钢板，四周一圈深色的缝，左右两边各三颗铆钉
        const tn = fbm(x * 1.1 + 2, z * 1.1 + 3, 3, 17), pv = hash2(Math.floor(x), Math.floor(z), 19), e = Math.min(u, v, T - 1 - u, T - 1 - v);
        const col = pick(PAL.plate, 1.6 + tn * 2 + (pv - 0.5) * 1.5 + (hash2(px >> 3, py, 3) - 0.5) * 0.8 + (g - 0.5) * 0.35);
        r = col[0]; gg = col[1]; b = col[2]; m = 0.3; rr = 0.32 + 0.12 * hash2(px >> 3, py, 4);
        const rvU = (u === 3 || u === 4) ? 1 : (u === T - 5 || u === T - 4) ? 2 : 0, rvV = (v === 5 || v === 6 || v === 15 || v === 16 || v === 25 || v === 26);
        if (e === 0) { r = 60; gg = 60; b = 64; h = -1.8; rr = 0.85; m = 0; }                                    // 板缝
        else if (e === 1) { const lit = u === 1 || v === 1, kk = lit ? 1.1 : 0.84; r *= kk; gg *= kk; b *= kk; h = 0.4; }   // 板边的倒角
        else if (rvU && rvV) { const hi = (u === 3 || u === T - 5) && (v === 5 || v === 15 || v === 25); r = hi ? 250 : 222; gg = hi ? 250 : 222; b = hi ? 246 : 218; h = 1.7; rr = 0.22; m = 0.9; }   // 铆钉
        else if ((rvU && (v === 7 || v === 17 || v === 27)) || ((u === 5 || u === T - 3) && (v === 6 || v === 7 || v === 16 || v === 17 || v === 26 || v === 27))) { r *= 0.7; gg *= 0.7; b *= 0.7; }   // 铆钉的影子
        else {
          const ru = fbm(x * 2.2 + 30, z * 2.2 + 40, 3, 47);
          if (ru + (e < 4 ? 0.12 : 0) > 0.84) { const rc = pick(PAL.rust, 1.5 + (ru - 0.8) * 10 + g), a = 0.45; r += (rc[0] - r) * a; gg += (rc[1] - gg) * a; b += (rc[2] - b) * a; m = 0.1; rr = 0.8; }   // 缝边一点锈
          const sc = hash2(px >> 4, py, 51); if (sc > 0.93 && hash2(px >> 1, py, 52) > 0.3) { r *= 1.07; gg *= 1.07; b *= 1.07; h = -0.3; }                                                // 拖东西留下的细划痕
          const oil = smooth(0.7, 0.78, fbm(x * 1.6 + 70, z * 1.6 + 80, 3, 53));
          if (oil > 0) { const a = oil * 0.5; r += (52 - r) * a; gg += (50 - gg) * a; b += (50 - b) * a; rr += (0.1 - rr) * oil; }                                                           // 一小滩机油
        }
      } else if (k === K.CONC) {
        const tn = fbm(x * 0.9 + 12, z * 0.9 + 3, 4, 71), col = pick(PAL.conc, 2.2 + tn * 3 + (g - 0.5) * 0.8);
        r = col[0]; gg = col[1] * 0.99; b = col[2] * 0.97; rr = 0.82; h = g * 0.3;
        if (g > 0.97) { r *= 0.7; gg *= 0.7; b *= 0.7; h = -0.6; }
      }
      // 室内：墙根积灰
      if (k !== K.OUT && k !== K.SAND) {
        const d = env.wallDist(x, z), dirt = smooth(0.42, 0.02, d + (fbm(x * 3 + 5, z * 3 + 9, 2, 59) - 0.5) * 0.28) * 0.55;
        if (dirt > 0) { r += (66 - r) * dirt; gg += (58 - gg) * dirt; b += (48 - b) * dirt; rr += (0.92 - rr) * dirt; m *= 1 - dirt; }
      }
      c[i * 3] = r; c[i * 3 + 1] = gg; c[i * 3 + 2] = b; hh[i] = h; ro[i] = rr; me[i] = m; kindRow[px] = k;
    }
  }
  return S;
}

// ---- 墙面 ----
// 室内墙面：一格一块的铆钉钢板（原版 07 / 0A 图块），旧米色漆，板缝、铆钉（右上 + 左下，照原版）、掉漆、锈痕、踢脚
export function paintPanel(len, hpx, seed, o = {}) {
  const W = Math.round(len * T), S = new Surf(W, hpx), off = Math.round((o.offset || 0) * T);      // offset：这段墙起点离整格线多远（板缝对齐整格）
  S.each(0, 0, W, hpx, (x, y, i) => {
    const gx = x + off, k = Math.floor(gx / T), u = ((gx % T) + T) % T, g = hash2(gx, y, seed), n = fbm(gx / 13, y / 13, 3, seed + 2), pk = (hash2(k, 3, seed) - 0.5) * 1.5;
    const col = pick(PAL.cream, 2.2 + pk + (n - 0.5) * 3.4 + (g - 0.5) * 0.5);
    let r = col[0], gg = col[1], b = col[2], h = 0, rr = 0.52, m = 0;
    const dirt = smooth(hpx - 16, hpx - 3, y + (fbm(gx / 5, 3.3, 2, seed + 5) - 0.5) * 12) * 0.22;
    r += (98 - r) * dirt; gg += (86 - gg) * dirt; b += (68 - b) * dirt; rr += 0.3 * dirt;
    const edge = Math.min(u, T - 1 - u), chip = fbm(gx / 2.6, y / 2.6, 2, seed + 9);
    if (edge < 3 && chip > 0.76 - (2 - edge) * 0.05) { r = 128 + g * 16; gg = 126 + g * 14; b = 122 + g * 12; m = 0; rr = 0.5; h = -0.35; }
    if (u === 0) { r = 70; gg = 64; b = 56; h = -1.6; rr = 0.9; m = 0; } else if (u === T - 1) { r *= 0.8; gg *= 0.8; b *= 0.8; }
    else if (u === 1) { r *= 1.12; gg *= 1.12; b *= 1.12; }
    else if (u === T - 2) { r *= 0.86; gg *= 0.86; b *= 0.86; }
    S.c[i * 3] = r; S.c[i * 3 + 1] = gg; S.c[i * 3 + 2] = b; S.hh[i] = h; S.ro[i] = rr; S.me[i] = m;
  });
  const k0 = Math.floor(off / T), k1 = Math.floor((off + W - 1) / T), rnd = rng(seed * 7 + 1);
  for (let k = k0; k <= k1; k++) {
    const x0 = k * T - off;
    // 板子中缝（原版钢板是一块到底，这里加一道压条分上下）
    // 三颗铆钉照原版的位置：右上、左中、右下
    S.rivet(x0 + T - 8, 10); S.rivet(x0 + 5, Math.round(hpx * 0.5) - 1); S.rivet(x0 + T - 8, hpx - 13);
    S.streak(x0 + T - 7, 12, 5 + Math.floor(rnd() * 8), PAL.rust[1], 0.45, seed + k); S.streak(x0 + 6, Math.round(hpx * 0.5) + 1, 4 + Math.floor(rnd() * 6), PAL.rust[1], 0.4, seed + k + 3);
    if (rnd() < 0.5) S.streak(x0 + 3 + Math.floor(rnd() * 26), 6, 8 + Math.floor(rnd() * 16), [92, 80, 62], 0.35, seed + k + 5);
    for (let s = 0; s < 2; s++) if (rnd() < 0.6) { const sx = x0 + 4 + Math.floor(rnd() * 22), sy = 14 + Math.floor(rnd() * 20), L = 3 + Math.floor(rnd() * 6); S.line(sx, sy, sx + L, sy - Math.floor(L * 0.5), null, { k: 1.14, dh: -0.2 }); }
  }
  // 墙顶压顶的侧面（上 4 像素，颜色跟墙顶一致）+ 压顶下的阴影线；踢脚（下 5 像素深色钢带）
  S.each(0, 0, W, 4, (x, y, i) => { const col = pick(PAL.cap, 2.6 + (hash2(x + off, y, seed + 21) - 0.5) * 1.4 - y * 0.25); S.c[i * 3] = col[0]; S.c[i * 3 + 1] = col[1]; S.c[i * 3 + 2] = col[2]; S.hh[i] = 0.5; S.ro[i] = 0.9; S.me[i] = 0; });
  S.each(0, 4, W, 1, (x, y, i) => { S.c[i * 3] = 52; S.c[i * 3 + 1] = 46; S.c[i * 3 + 2] = 40; S.hh[i] = -0.8; });
  S.each(0, 5, W, 1, (x, y, i) => { S.c[i * 3] *= 0.8; S.c[i * 3 + 1] *= 0.8; S.c[i * 3 + 2] *= 0.8; });
  S.each(0, hpx - 5, W, 5, (x, y, i) => { const g = hash2(x + off, y, seed + 31), v = 74 + g * 14 - (y === hpx - 1 ? 22 : 0) + (y === hpx - 5 ? 26 : 0); S.c[i * 3] = v; S.c[i * 3 + 1] = v * 0.97; S.c[i * 3 + 2] = v * 0.94; S.me[i] = 1; S.ro[i] = 0.5; S.hh[i] = 0.7; });
  return S.cavity(0.1);
}
// 室外墙面：素混凝土（原版 18-1A 那种上白下灰的抖动面）：模板缝、对拉螺栓孔、雨水流痕、裂缝、墙根泥和青苔
export function paintConcrete(len, hpx, seed, o = {}) {
  const W = Math.round(len * T), S = new Surf(W, hpx), off = Math.round((o.offset || 0) * T), mossK = o.moss === undefined ? 1 : o.moss, mudK = o.mud === undefined ? 1 : o.mud;     // mud：墙根溅上来的泥（楼上的外墙面不要）
  S.each(0, 0, W, hpx, (x, y, i) => {
    const gx = x + off, u = ((gx % T) + T) % T, g = hash2(gx, y, seed), n = fbm(gx / 16, y / 16, 4, seed + 2), fy = y / hpx;
    const col = pick(PAL.conc, 4.4 - fy * 2.3 + (n - 0.5) * 3 + (g - 0.5) * 0.7);
    let r = col[0], gg = col[1], b = col[2] * 0.985, h = (g - 0.5) * 0.5, rr = 0.92;
    const st = smooth(0.52, 0.8, fbm(gx / 3.2, y / 22, 3, seed + 4)) * (1 - fy * 0.5) * 0.3;                 // 雨水往下淌的深色痕
    r *= 1 - st; gg *= 1 - st; b *= 1 - st * 0.9;
    if (u === 0) { r *= 0.74; gg *= 0.74; b *= 0.74; h = -1.1; } else if (u === 1) { r *= 1.06; gg *= 1.06; b *= 1.06; }
    if (y === Math.round(hpx * 0.5)) { r *= 0.8; gg *= 0.8; b *= 0.8; h = -0.9; }
    const sp = smooth(hpx - 9, hpx, y + (fbm(gx / 4, 1.7, 2, seed + 6) - 0.5) * 6) * mudK;                              // 墙根溅上来的泥
    r += (150 - r) * sp * 0.55; gg += (126 - gg) * sp * 0.55; b += (90 - b) * sp * 0.55;
    const mo = fbm(gx / 6, y / 5, 3, seed + 8) + (fy - 0.62) * 1.5;
    if (mossK > 0 && mo * mossK > 0.78) { const mc = pick(PAL.moss, (mo - 0.72) * 14 + g * 1.4); r = mc[0]; gg = mc[1]; b = mc[2]; h = 0.9; rr = 0.97; }
    S.c[i * 3] = r; S.c[i * 3 + 1] = gg; S.c[i * 3 + 2] = b; S.hh[i] = h; S.ro[i] = rr;
  });
  const k0 = Math.floor(off / T), k1 = Math.floor((off + W - 1) / T), rnd = rng(seed * 5 + 3);
  for (let k = k0; k <= k1; k++) {
    const x0 = k * T - off;
    for (const [dx, dy] of [[7, 0.25], [23, 0.25], [7, 0.75], [23, 0.75]]) { const y = Math.round(hpx * dy); S.rect(x0 + dx, y, 2, 2, [70, 66, 60], { h: -1.8 }); S.px(x0 + dx, y + 2, null, { k: 1.1 }); S.px(x0 + dx + 1, y + 2, null, { k: 1.1 }); }
    if (rnd() < 0.45) {                                                                                         // 裂缝：往下走的折线
      let cx = x0 + 3 + Math.floor(rnd() * 26), cy = 5 + Math.floor(rnd() * 8); const L = 10 + Math.floor(rnd() * 22);
      for (let s = 0; s < L && cy < hpx - 1; s++) { S.px(cx, cy, [58, 54, 50], { h: -1.5 }); S.px(cx + 1, cy, null, { k: 1.1 }); cy++; const q = rnd(); if (q < 0.28) cx--; else if (q > 0.72) cx++; }
    }
  }
  S.each(0, 0, W, 4, (x, y, i) => { const col = pick(PAL.cap, 2.8 + (hash2(x + off, y, seed + 21) - 0.5) * 1.4 - y * 0.25); S.c[i * 3] = col[0]; S.c[i * 3 + 1] = col[1]; S.c[i * 3 + 2] = col[2]; S.hh[i] = 0.5; });
  S.each(0, 4, W, 1, (x, y, i) => { S.c[i * 3] = 70; S.c[i * 3 + 1] = 64; S.c[i * 3 + 2] = 56; S.hh[i] = -0.8; });
  S.each(0, 5, W, 2, (x, y, i) => { const k = y === 5 ? 0.78 : 0.9; S.c[i * 3] *= k; S.c[i * 3 + 1] *= k; S.c[i * 3 + 2] *= k; });
  return S.cavity(0.1);
}
// 墙顶剖面：整栋房子的墙顶画成一张图。solid(x, z) = 这点是不是墙，edge = 离墙边多远
// 墙顶的样子是用户 2026-11-20 定的（“墙顶别改”）：米色剖切面 + 一圈细描边 + 淡缝 + 发丝裂纹。不要加砌块缝、青苔，也不要往墙顶上摆东西。
// styleAt(x, z)（全游戏放行加的，可不给）：这一点的墙顶换一种材质 → { ramp 色阶, lo / span 取色范围, brick 砖缝 / rock 岩面起伏 / grid 整格缝 / dark 黑洞洞（不描边不长地衣）, ro }；返回空 = 照原来的米黄剖面
export function* paintCapMapGen(x0, z0, w, h, solid, seed, outdoor, styleAt) {
  const W = Math.round(w * T), H = Math.round(h * T), S = new Surf(W, H);
  for (let ys = 0; ys < H; ys += 16) { yield; S.each(0, ys, W, 16, (px, py, i) => {
    const x = x0 + (px + 0.5) / T, z = z0 + (py + 0.5) / T; if (!solid(x, z)) return;
    const g = hash2(px, py, seed), n = fbm(x * 1.4, z * 1.4, 4, seed + 1), e = 1 / T, st = styleAt ? styleAt(x, z) : null;
    const ed = !solid(x - e, z) || !solid(x + e, z) || !solid(x, z - e) || !solid(x, z + e), ed2 = !solid(x - 2 * e, z) || !solid(x + 2 * e, z) || !solid(x, z - 2 * e) || !solid(x, z + 2 * e);
    if (st) {
      const rk = st.rock ? fbm(x * 2.7 + 5, z * 2.7 + 1, 3, seed + 3) : 0.5, col = pick(st.ramp, st.lo + (n - 0.5) * st.span + (g - 0.5) * (st.dark ? 0.3 : 1.1) + (rk - 0.5) * 2.2);
      let r = col[0], gg = col[1], b = col[2], hgt = (g - 0.5) * 0.4 + (st.rock ? (rk - 0.5) * 3.4 + (fbm(x * 7.1, z * 7.1, 2, seed + 4) - 0.5) * 1.6 : 0);
      if (st.brick) { const row = py >> 2, bu = (px + ((row & 1) ? 4 : 0)) & 7; if ((py & 3) === 0 || bu === 0) { r *= 0.7; gg *= 0.7; b *= 0.7; hgt = -0.9; } else if ((py & 3) === 1) { r *= 1.06; gg *= 1.06; b *= 1.06; } }
      if (st.grid) { const ux = ((px % T) + T) % T, uz = ((py % T) + T) % T, gs = st.grid; if (ux % gs === 0 || uz % gs === 0) { r *= 0.8; gg *= 0.8; b *= 0.8; hgt = -0.8; } }
      if (st.rock) { const cr = Math.abs(fbm(x * 1.9 + 3, z * 1.9 + 8, 3, seed + 6) - 0.5); if (cr < 0.012) { r *= 0.5; gg *= 0.5; b *= 0.5; hgt = -1.8; } }
      if (!st.dark) { if (ed) { r *= 1.08; gg *= 1.08; b *= 1.08; } else if (ed2 && !st.rock) { r = r * 0.5 + 16; gg = gg * 0.5 + 14; b = b * 0.5 + 12; hgt = -0.7; }
        if (st.moss) { const li = fbm(x * 3.3 + 9, z * 3.3 + 2, 3, seed + 5) + st.moss - 0.5; if (li > 0.62) { const mc = pick(PAL.moss, (li - 0.6) * 9 + g * 1.4), a = Math.min(1, (li - 0.62) * 5); r += (mc[0] - r) * a; gg += (mc[1] - gg) * a; b += (mc[2] - b) * a; hgt += 0.5 * a; } }
        const dk = smooth(0.6, 0.85, fbm(x * 0.9 + 4, z * 0.9 + 8, 3, seed + 7)) * 0.16; r *= 1 - dk; gg *= 1 - dk; b *= 1 - dk; }
      S.c[i * 3] = r; S.c[i * 3 + 1] = gg; S.c[i * 3 + 2] = b; S.hh[i] = hgt; S.ro[i] = st.ro === undefined ? 0.92 : st.ro; if (st.me) S.me[i] = st.me;
      return;
    }
    const col = pick(PAL.cap, 2.5 + (n - 0.5) * 3.2 + (g - 0.5) * 1.2);
    let r = col[0], gg = col[1], b = col[2], hgt = (g - 0.5) * 0.4;
    const ux = ((px % T) + T) % T, uz = ((py % T) + T) % T;
    if (ux === 0 || uz === 0) { r *= 0.8; gg *= 0.8; b *= 0.8; hgt = -0.8; } else if (ux === 1 || uz === 1) { r *= 1.05; gg *= 1.05; b *= 1.05; }
    if (ed) { r *= 1.06; gg *= 1.06; b *= 1.06; } else if (ed2) { r = r * 0.42 + 30; gg = gg * 0.42 + 26; b = b * 0.42 + 20; hgt = -0.7; }       // 原版墙顶那圈深色描边（往里收 1 像素）
    const li = fbm(x * 3.3 + 9, z * 3.3 + 2, 3, seed + 5);
    if (li > 0.7) { const a = (li - 0.7) * 2.2; r += (150 - r) * a; gg += (150 - gg) * a; b += (104 - b) * a; }       // 地衣
    const dk = smooth(0.6, 0.85, fbm(x * 0.9 + 4, z * 0.9 + 8, 3, seed + 7)) * 0.16; r *= 1 - dk; gg *= 1 - dk; b *= 1 - dk;
    S.c[i * 3] = r; S.c[i * 3 + 1] = gg; S.c[i * 3 + 2] = b; S.hh[i] = hgt; S.ro[i] = 0.9;
  }); }
  { const rc = rng(seed + 55);                                                                               // 剖面上的发丝裂纹
    for (let n = 0; n < 16; n++) { let px = Math.floor(rc() * W), py = Math.floor(rc() * H); const L = 8 + Math.floor(rc() * 22), dx = rc() < 0.5 ? 1 : -1, hz = rc() < 0.5;
      for (let s = 0; s < L; s++) { if (!solid(x0 + (px + 0.5) / T, z0 + (py + 0.5) / T)) break; if (styleAt) { const st = styleAt(x0 + (px + 0.5) / T, z0 + (py + 0.5) / T); if (st) { if (st.dark || st.rock) break; S.px(px, py, null, { k: 0.6, h: -0.9 }); const q = rc(); if (hz) { px += dx; if (q > 0.7) py++; } else { py++; if (q > 0.7) px += dx; } continue; } } S.px(px, py, [124, 110, 88], { h: -0.9 }); const q = rc(); if (hz) { px += dx; if (q > 0.7) py++; } else { py++; if (q > 0.7) px += dx; } } } }
  if (outdoor) { const rnd = rng(seed + 99);                                                                    // 落在墙顶上的几片叶子
    for (let n = 0; n < 26; n++) { const px = Math.floor(rnd() * (W - 4)), py = Math.floor(rnd() * (H - 3)); if (!solid(x0 + px / T, z0 + py / T) || !solid(x0 + (px + 3) / T, z0 + (py + 2) / T)) continue; if (styleAt) { const st = styleAt(x0 + px / T, z0 + py / T); if (st && st.dark) continue; }
      const lc = [[122, 132, 52], [150, 120, 50], [96, 120, 46]][Math.floor(rnd() * 3)]; S.rect(px, py, 2, 1, lc, { h: 0.9 }); S.px(px + (rnd() < 0.5 ? 2 : -1), py + (rnd() < 0.5 ? 1 : 0), lc, { h: 0.9, k: 0.85 }); } }
  return S.cavity(0.08);
}
