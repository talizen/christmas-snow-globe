// 时间更替（Time of Day）底座：运行机器的真实时间 → 太阳 / 月亮在哪 → 一套光照参数。纯计算，不依赖 three，浏览器和 node 工具共用。
// 用户 2026-11-23 定：除洞穴这类不见天的图以外，所有场景跟着机器时间实时变光影。
//
// 这里只出“数”，不碰任何共用 uniform：往画面上接的那一步在 hd.js 的 todStep（每秒采样一次）。默认开；
//   ?tod=0          关：画面回到固定的上午那一套（改公用代码前后逐像素对比、调太阳方向用；?hdt= 钉画面时间时也自动关）
//   ?tod=18:30      钉在这个钟点（拍图 / 对比用）
//   ?tod=1&todx=720 时间快进 720 倍（2 分钟过一天，看日夜过渡用）
//// 坐标约定同 lib.js setSunDir：az = 从正东往南转多少度（0 正东、90 正南、180 正西、270 正北），el = 仰角。x = 东，z = 南。
// 锚点：仰角 36° 的白天 = 现在游戏里手调定稿的那套颜色（lib.js makeUniforms 里的默认值），sample() 在锚点上原样返回它们（tools/tod-check.mjs 验）。

const R = Math.PI / 180, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const LAT = 36;      // 假想纬度（北纬 36°：原作是日本关东一带的废土）；影子长短、白天长短都由它定

// ---- 天文：够用的近似（误差 1° 上下，肉眼看不出）----
const dayOfYear = (d) => (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 86400000;
const hours = (d) => d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600 + d.getMilliseconds() / 3600000;      // 本地钟点当成当地太阳时（不做经度 / 时差修正：玩家看表是几点，天上就是几点的样子）
function altAz(dec, H) {      // 赤纬、时角（弧度）→ 项目里的 { az, el }（度）
  const p = LAT * R, el = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H));
  const azN = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(p) - Math.tan(dec) * Math.cos(p)) / R + 180;      // 从正北顺时针
  return { az: ((azN - 90) % 360 + 360) % 360, el: el / R };
}
export function sunPos(date) {
  const dec = -23.44 * R * Math.cos(2 * Math.PI * (dayOfYear(date) + 10) / 365);
  return altAz(dec, (hours(date) - 12) * 15 * R);
}
// 月相 0 = 朔、0.5 = 望；月亮比太阳每天晚升约 49 分钟
export function moonPhase(date) { const p = ((date.getTime() / 86400000 + 2440587.5 - 2451550.1) / 29.530588853) % 1; return p < 0 ? p + 1 : p; }
export function moonPos(date) {
  const ph = moonPhase(date), lon = 2 * Math.PI * ((dayOfYear(date) - 80) / 365 + ph);      // 月亮的黄经 ≈ 太阳黄经 + 月相
  return altAz(23.44 * R * Math.sin(lon), (hours(date) - 12) * 15 * R - ph * 2 * Math.PI);
}

// ---- 光色关键帧：按“太阳仰角”排，不按钟点排（冬夏昼长不同，按仰角才对）----
// 每一档：sun 主光颜色（线性、已含强度）、skyCol / gndCol 半球光、skyAmb 烘环境光图用的天光、sky0 天顶、sky1 地平线雾色、sky2 太阳侧光晕 [r,g,b,强度]、
//         fx 屋里阳光的曝光倍数（uFx.w）、expo 整体曝光、lamp 灯和窗户亮几成、star 星星、fog 远景雾加多少
// ★ 这张表就是美术调的地方（下一窗）：36° 那一档是现有定稿，别动；其它档现在是按大气散射常识给的起步值。
export const KEYS = [
  { el: -18, sun: [0, 0, 0],          skyCol: [0.060, 0.085, 0.170], gndCol: [0.030, 0.034, 0.050], skyAmb: [0.074, 0.104, 0.200], sky0: [0.006, 0.012, 0.036], sky1: [0.030, 0.045, 0.090], sky2: [0.30, 0.38, 0.60, 0.5], fx: 1.6,  expo: 1.14, grade: [0.93, 0.98, 1.09, 0.90], lamp: 1,    star: 1,   fog: 0.10 },
  { el: -6,  sun: [0, 0, 0],          skyCol: [0.115, 0.135, 0.240], gndCol: [0.050, 0.048, 0.058], skyAmb: [0.126, 0.146, 0.250], sky0: [0.024, 0.046, 0.140], sky1: [0.320, 0.230, 0.270], sky2: [1.20, 0.50, 0.25, 0.6], fx: 1.6,  expo: 1.10, grade: [0.97, 0.97, 1.07, 0.94], lamp: 1,    star: 0.5, fog: 0.14 },
  { el: -1,  sun: [0.62, 0.34, 0.16], skyCol: [0.200, 0.215, 0.350], gndCol: [0.130, 0.098, 0.070], skyAmb: [0.200, 0.215, 0.330], sky0: [0.070, 0.130, 0.360], sky1: [0.900, 0.480, 0.300], sky2: [1.60, 0.62, 0.22, 1.0], fx: 2.4,  expo: 1.08, grade: [1.02, 0.99, 0.98, 1.00], lamp: 0.85, star: 0.1, fog: 0.16 },
  { el: 4,   sun: [1.70, 0.80, 0.30], skyCol: [0.240, 0.300, 0.520], gndCol: [0.270, 0.186, 0.104], skyAmb: [0.222, 0.272, 0.440], sky0: [0.130, 0.240, 0.560], sky1: [1.000, 0.640, 0.380], sky2: [1.60, 0.80, 0.35, 1.0], fx: 2.2,  expo: 1.0,  grade: [1.05, 0.99, 0.93, 1.03], lamp: 0.45, star: 0,   fog: 0.12 },
  { el: 12,  sun: [2.05, 1.28, 0.68], skyCol: [0.280, 0.400, 0.700], gndCol: [0.340, 0.270, 0.160], skyAmb: [0.270, 0.350, 0.540], sky0: [0.180, 0.340, 0.740], sky1: [1.000, 0.760, 0.520], sky2: [1.50, 0.90, 0.48, 1.0], fx: 2.0,  expo: 1.0,  grade: [1.02, 1.00, 0.97, 1.01], lamp: 0,    star: 0,   fog: 0.04 },
  { el: 36,  sun: [2.10, 1.62, 1.05], skyCol: [0.300, 0.460, 0.800], gndCol: [0.400, 0.330, 0.200], skyAmb: [0.290, 0.390, 0.600], sky0: [0.200, 0.400, 0.820], sky1: [1.000, 0.820, 0.600], sky2: [1.40, 0.95, 0.55, 1.0], fx: 1.85, expo: 1.0,  grade: [1, 1, 1, 1],             lamp: 0,    star: 0,   fog: 0 },
  { el: 70,  sun: [2.20, 1.90, 1.50], skyCol: [0.320, 0.500, 0.860], gndCol: [0.440, 0.380, 0.250], skyAmb: [0.310, 0.420, 0.640], sky0: [0.190, 0.400, 0.860], sky1: [0.900, 0.860, 0.760], sky2: [1.20, 1.05, 0.80, 0.8], fx: 1.6,  expo: 1.0,  grade: [1.00, 1.00, 1.01, 0.99], lamp: 0,    star: 0,   fog: 0 },
];
// 月光当主光：满月 MOON.col；月亮低于 minEl 不当主光，换成一份很淡的“星光”（固定从西南高处来，STAR），夜里的东西才有明暗面、不是一片平涂
export const MOON = { col: [0.30, 0.40, 0.62], minEl: 4 }, STAR = { az: 215, el: 52, k: 0.3 };
export const ANCHOR = KEYS.find((k) => k.el === 36);
const FIELDS = ["sun", "skyCol", "gndCol", "skyAmb", "sky0", "sky1"];
function keyAt(el) {
  if (el <= KEYS[0].el) return KEYS[0]; if (el >= KEYS[KEYS.length - 1].el) return KEYS[KEYS.length - 1];
  let i = 0; while (KEYS[i + 1].el < el) i++;
  const a = KEYS[i], b = KEYS[i + 1]; let t = (el - a.el) / (b.el - a.el); t = t * t * (3 - 2 * t);
  const o = { el }; for (const f of FIELDS) o[f] = mix3(a[f], b[f], t);
  for (const f of ["sky2", "grade"]) o[f] = [0, 1, 2, 3].map((q) => lerp(a[f][q], b[f][q], t));
  for (const f of ["fx", "expo", "lamp", "star", "fog"]) o[f] = lerp(a[f], b[f], t);
  return o;
}
// 主光方向的下限：影子图和“进光口”算法在太阳贴着地平线时会拉出无限长的影子（lib.js setSunDir 也夹在 12° 以上），
// 所以主光仰角不低于 KEY_MIN_EL —— 日出日落那一段靠颜色和强度变化表现，影子长度到 14° 为止。
export const KEY_MIN_EL = 14, KEY_MAX_EL = 78;

// date → 一整套参数。key = 主光（白天太阳、夜里月亮；换班那一刻强度是 0，不会跳）
export function sample(date) {
  const s = sunPos(date), m = moonPos(date), ph = moonPhase(date), k = keyAt(s.el);
  const dark = clamp((-s.el - 6) / 6, 0, 1);      // 太阳的主光在 −6° 归零（KEYS），月亮 / 星光从 −6° 往下才接手：换班那一刻两边都是 0
  const moonLit = 0.5 - 0.5 * Math.cos(ph * 2 * Math.PI), moonUp = clamp((m.el - MOON.minEl) / 10, 0, 1), moonK = moonUp * (0.3 + 0.7 * moonLit) * dark;
  const starK = clamp((MOON.minEl - m.el) / 10, 0, 1) * STAR.k * dark;
  const night = s.el < -6, useMoon = night && m.el > MOON.minEl;
  const src = !night ? s : useMoon ? m : STAR, key = { az: src.az, el: clamp(src.el, KEY_MIN_EL, KEY_MAX_EL), moon: night };
  const keyCol = !night ? k.sun : MOON.col.map((c) => c * (useMoon ? moonK : starK));
  const sky2 = night ? [MOON.col[0] * 2, MOON.col[1] * 2, MOON.col[2] * 2, useMoon ? 0.5 * moonUp : 0] : k.sky2;
  return { date, hours: hours(date), sun: s, moon: m, moonPhase: ph, moonK, starK, key, keyCol, skyCol: k.skyCol, gndCol: k.gndCol, skyAmb: k.skyAmb, sky0: k.sky0, sky1: k.sky1, sky2, fx: k.fx, expo: k.expo, grade: k.grade, lamp: k.lamp, star: k.star, fog: k.fog, night: clamp((-s.el + 2) / 10, 0, 1),
    // 环境光图是按锚点的天光 ANCHOR.skyAmb 烘的：露天部分每帧乘这个比值就跟上了天色，不用重烘
    lmK: k.skyAmb.map((c, i) => c / ANCHOR.skyAmb[i]),
    // 室内环境光图重烘时用：门窗漫进来的天光（按天光亮度）、阳光落地后的反弹（按主光）
    lmDay: k.skyAmb.map((c, i) => c / ANCHOR.skyAmb[i]), lmSun: keyCol.map((c, i) => c / ANCHOR.sun[i]) };
}
// ---- 时钟：真实时间 / 钉住 / 快进 ----
export function makeClock(search) {
  const q = new URLSearchParams(search || ""), v = q.get("tod"), x = +(q.get("todx") || 1) || 1;
  if (v === "0") return null;      // ?tod=0 = 关（画面回到固定的上午那一套，太阳方向可以手调）；不带参数 = 跟机器时间
  const t0 = Date.now(); let fixed = null;
  const mm = /^(\d{1,2})[:：.](\d{2})$/.exec(v);
  if (mm) { fixed = new Date(); fixed.setHours(+mm[1], +mm[2], 0, 0); }
  return { fixed: !!fixed && x === 1, speed: x, now: () => { const base = fixed ? fixed.getTime() : t0; return new Date(fixed && x === 1 ? base : base + (Date.now() - t0) * x); } };
}

// 哪些图不跟时间走（不见天）：洞穴 / 地下。别的图（镇子、野外、带窗的室内）都跟。新图在这里登记一行就行。
export const NO_SKY = new Set([0x8a, 0x8b, 0x8c, 0x8d, 0x8e, 0x8f, 0xda, 0xdf, 0xe3]);      // 南洞 / 北洞各层、地道、地下室、废弃设施
export const followsClock = (mapId) => !NO_SKY.has(mapId);
