// 右边面板能调的东西（存在 localStorage 的 xmas.cfg，下次打开照旧；照片的像素另存 xmas.photo.<id>，一张一个键）。
// 颜色都是 sRGB 的 [r, g, b]（0..255），和 paint.js / hero.js 画材质用的一样。

// 人物的样子：发型 / 帽子是几何的款式，别的是颜色（换颜色 = 重画那几块材质，patch.js）
export const LOOK_OPTS = {
  hat: [["beanie", "毛线帽"], ["santa", "圣诞帽"], ["earmuff", "耳罩"], ["none", "不戴"]],
  hair: [["short", "短发"], ["long", "长发"], ["twin", "双马尾"], ["bun", "丸子头"]],
};
export const SWATCH = {
  skin: [[250, 214, 188], [246, 202, 174], [226, 172, 136], [196, 136, 98], [150, 98, 66]],
  hair: [[40, 30, 28], [84, 48, 24], [108, 64, 34], [168, 112, 60], [222, 180, 110], [178, 70, 40], [236, 232, 226]],
  wear: [[204, 40, 50], [220, 160, 50], [40, 134, 90], [44, 76, 170], [242, 236, 224], [236, 140, 160], [120, 60, 150], [60, 62, 70], [150, 200, 230], [130, 80, 50]],
};
export const LOOKS = [
  { skin: [246, 202, 174], hair: "short", hairCol: [108, 64, 34], hat: "beanie", hatCol: [204, 40, 50], scarf: [40, 134, 90], coat: [220, 160, 50], mitt: [200, 38, 46], pants: [50, 58, 92], boot: [122, 74, 42] },
  { skin: [250, 214, 188], hair: "long", hairCol: [40, 30, 28], hat: "earmuff", hatCol: [236, 140, 160], scarf: [242, 236, 224], coat: [150, 200, 230], mitt: [242, 236, 224], pants: [60, 62, 70], boot: [236, 232, 226] },
];
// 霓虹灯牌的颜色（线性 HDR 的“管子本色”，着色器里再乘亮度）
export const NEON_COLS = [["pink", "粉", [1.0, 0.18, 0.55]], ["blue", "冰蓝", [0.2, 0.62, 1.0]], ["warm", "暖白", [1.0, 0.62, 0.3]], ["green", "绿", [0.25, 1.0, 0.4]], ["red", "红", [1.0, 0.1, 0.08]], ["violet", "紫", [0.62, 0.25, 1.0]]];
export const NEON_FONTS = [["pacifico", "圆体手写"], ["neonderthaw", "霓虹手写"], ["greatvibes", "花体"], ["monoton", "复古"]];
export const EGGS = [["random", "随机"], ["bear", "小熊"], ["balloon", "爱心气球"], ["train", "小火车"], ["ring", "戒指"], ["penguin", "小企鹅"]];
export const ACTS = [["free", "各走各的"], ["hand", "牵手"], ["hug", "拥抱"], ["watch", "一起看树"], ["dance", "转圈圈"]];
export const MAX_GIFTS = 24, MAX_PHOTOS = 8;

const clone = (o) => JSON.parse(JSON.stringify(o));
export const DEFAULT = {
  v: 3,      // 存档的版本：老存档读进来按下面 loadCfg 里的规矩升一下
  gifts: { n: 19, egg: "random", note: "圣诞快乐！" },
  people: clone(LOOKS), two: true, edit: 0, ctrl: 0, act: "hand",
  // 灯牌默认圆体手写（用户：霓虹手写那款线太细，看不清）
  // at = 挂在树上哪儿 [绕树干的角度, 字的中心多高]，null = 默认正前方
  neon: { on: true, text: "Merry Christmas", font: "pacifico", col: "pink", blink: true, at: null },
  photos: [],      // [{ id, a, y, roll, cap }]：a / y = 挂在树上哪儿（绕树干的角度、高度），没挂上的 a = null
  scene: { time: "dusk", bg: 1, lights: 1, snow: 1, spin: false, res: "std" },
  shot: { phone: "3:4", pc: "16:9" },      // 拍照的画幅（用户：手机端和电脑端要不同的画幅），各记各的
  panel: true,
};

const KEY = "xmas.cfg";
// 读的时候按默认值补全（以后加了新的项，老的存档也能用）
const merge = (d, s) => { if (Array.isArray(d)) return Array.isArray(s) ? s : d; if (d && typeof d === "object") { const o = {}; for (const k in d) o[k] = s && k in s ? merge(d[k], s[k]) : clone(d[k]); return o; } return s === undefined || (typeof s !== typeof d && d !== null) ? d : s; };
export function loadCfg() {
  let s = null; try { s = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}
  const c = merge(DEFAULT, s || {});
  c.people = [0, 1].map((i) => merge(LOOKS[i], (s && s.people && s.people[i]) || {}));
  // v1 → v2：默认字体从霓虹手写换成圆体手写；老存档里还是霓虹手写的一起换（没人特意挑过它：那时它就是默认）
  if (s && (s.v || 1) < 2 && c.neon.font === "neonderthaw") c.neon.font = "pacifico";
  // v2 → v3：灯牌原来吊在一颗钉子上（nail = [角度, 钉子多高]），字的中心在钉子下面 0.6 格左右；现在直接挂在树上，记字的中心。
  // 钉在树边上的（字被树挡在外面吊着），现在贴到树上就侧过去看不见了：绕回离正面 0.9 以内（0.44 = 默认机位看树的方向）
  if (s && (s.v || 1) < 3 && s.neon && Array.isArray(s.neon.nail)) { const [a, y] = s.neon.nail, d = Math.atan2(Math.sin(a - 0.44), Math.cos(a - 0.44));
    c.neon.at = [0.44 + Math.max(-0.9, Math.min(0.9, d)), Math.max(1.1, Math.min(5, y - 0.6))]; }
  c.v = DEFAULT.v;
  return c;
}
let saveT = 0;
export function saveCfg(c) { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {} }, 300); }
export const photoData = {
  get: (id) => { try { return localStorage.getItem("xmas.photo." + id); } catch (e) { return null; } },
  set: (id, d) => { try { localStorage.setItem("xmas.photo." + id, d); return true; } catch (e) { return false; } },
  del: (id) => { try { localStorage.removeItem("xmas.photo." + id); } catch (e) {} },
};
