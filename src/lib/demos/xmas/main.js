// 圣诞雪夜：入口。渲染器、正交镜头（照 v6 的 aimAt：竖向不拉伸）、后期、开关、鼠标镜头、主循环。
// 世界 = src/xmas.js 的 buildXmasWorldGen；特效在 src/fx.js。
// startXmas(容器, env)：本地 index.html 和合集站（site/lib/demos/xmas，build-site.mjs 同步过去）都调它。
//   画面铺满容器；env 管事件 / 动画帧 / 定时器（站点的案例运行器换页时统一收掉），不给就用本地的简单版。
// 网址参数：?k=0.6（视野倍数）&yaw=25（度）&pitch=16&t=秒（钉住时间）&res=360（低清宽度）&spin=1&lights=0&snow=0..1&bg=0..2&stable=0
//   ?time=dusk / night 时段（傍晚 / 夜晚，面板「场景 → 时间」）；?intro=1 打开就播入场动画（I 键 / 右上角「▶ 入场」重播；播的时候界面自动藏起来，录屏用）；?ui=0 一直不显示界面
import * as THREE from "three";
import { bakePointShadows } from "./hd/scene.js";
import { Post } from "./hd/post.js";
import { snapOrthographicCamera } from "./hd/pixel-camera.js";
import { buildXmasWorldGen } from "./xmas.js";
import { makeHero, heroParts } from "./hero.js";
import { makeIntro, INTRO_LEN, PHASE } from "./intro.js";
import { buildPanel, PANEL_CSS } from "./panel.js";
import { loadCfg, saveCfg } from "./config.js";
import { makeGifts } from "./gifts.js";
import { makeBurst } from "./burst.js";
import { makeCouple } from "./couple.js";
import { makePatcher } from "./patch.js";
import { makeNeon } from "./neon.js";
import { makePhotos } from "./photos.js";
import { makeSnap, SNAP_CSS } from "./snap.js";

const CSS = `
.xm-root{position:relative;width:100%;height:100%;overflow:hidden;background:#000;font:14px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;user-select:none;-webkit-user-select:none;display:flex;flex-direction:row;align-items:stretch;justify-content:flex-start}
.xm-root .xm-stage{position:relative;flex:1;min-width:0;min-height:0;overflow:hidden;align-self:stretch}
.xm-root .xm-cv{position:absolute;inset:0;width:100%;height:100%;display:block}
.xm-root .xm-tags{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.xm-root .xm-card{position:absolute;transform:translate(-50%,-100%);padding:7px 13px;border-radius:10px;background:rgba(255,248,232,.94);color:#7a2430;font:600 14px -apple-system,"PingFang SC",sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.45);white-space:nowrap;transition:opacity .4s,transform .4s}
.xm-root .xm-card.hide{opacity:0;transform:translate(-50%,-80%)}
.xm-root .xm-stick{position:absolute;left:22px;bottom:22px;width:104px;height:104px;border-radius:50%;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.18);touch-action:none;display:none}
.xm-root .xm-stick i{position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(255,240,210,.3);border:1px solid rgba(255,240,210,.5)}
@media (pointer:coarse){.xm-root .xm-stick{display:block}}`
+ PANEL_CSS + SNAP_CSS + `
.xm-root .xm-status{position:absolute;left:12px;top:10px;color:#f4ead2;text-shadow:0 1px 2px #000;pointer-events:none}
.xm-root .xm-ui{position:absolute;right:12px;top:10px;display:flex;flex-direction:column;align-items:flex-end;gap:6px;color:#f4ead2;font-size:12px;text-shadow:0 1px 2px #000}
.xm-root .xm-bar{display:flex;gap:6px}
.xm-root button{font:12px sans-serif;color:#f4ead2;background:rgba(8,12,30,.55);border:1px solid rgba(244,234,210,.28);border-radius:14px;padding:4px 11px;cursor:pointer;backdrop-filter:blur(4px)}
.xm-root button:hover{background:rgba(30,40,80,.7)}
.xm-root button.on{background:rgba(196,140,40,.55);border-color:rgba(255,220,150,.7)}
.xm-root .xm-help{text-align:right;line-height:1.7;pointer-events:none}
.xm-root .xm-ui.folded .xm-help,.xm-root.narrow .xm-help{display:none}
@media (pointer:coarse){.xm-root .xm-help{display:none}}`;
const HTML = `<div class="xm-stage"><canvas class="xm-cv"></canvas><div class="xm-tags"></div><div class="xm-status">载入中…</div><div class="xm-stick"><i></i></div>
<div class="xm-ui"><div class="xm-bar"><button data-k="shot" title="C">📷 拍照</button><button data-k="intro" title="I">▶ 入场</button><button data-k="spin" title="T">⟳ 自动旋转</button><button data-k="fold" title="H">收起说明</button><button data-k="panel" title="打开右边的面板">☰ 布置</button></div>
<div class="xm-help"><span data-k="fps"></span><br>WASD / 方向键 走 · Shift 跑 · 拖动 转镜头 / 俯仰 · 右键 / Shift 拖 平移 · 滚轮 朝光标拉近 · 双击 拉近 / 退回 · Q / E 转 30° · R 回正 · C 拍照 · I 入场 · H 收起说明<br><span data-k="fx"></span></div></div></div>
<div class="xm-panel"></div>`;
// 本地用的 env（站点里换成 site/lib/demoEnv.js 的 createDemoEnv）
function localEnv() {
  return { on: (t, ty, fn, o) => t.addEventListener(ty, fn, o), raf: (fn) => requestAnimationFrame(fn), timeout: (fn, ms) => setTimeout(fn, ms), trackRenderer: (r) => r, addCleanup: () => {}, get disposed() { return false; } };
}
const clamp01 = (v) => Math.max(0, Math.min(1, v));

export function startXmas(root, env = localEnv()) {
  root.classList.add("xm-root");
  const style = document.createElement("style"); style.textContent = CSS;
  root.innerHTML = HTML; root.prepend(style);
  const $ = (k) => root.querySelector(`[data-k="${k}"]`);
  const statusEl = root.querySelector(".xm-status"), say = (s) => { statusEl.textContent = s; };
  const sleep = (ms) => new Promise((r) => env.timeout(r, ms));

const q = new URLSearchParams(location.search);
const pixels = { pixelStable: q.get("stable") !== "0" };
// 后期各趟按画面的几分之一画（性能）：环境光遮蔽 1/2、体积光 1/4（冰面倒影留 1/2：降到 1/4 测不出差别，池子里的倒影还糊；?ao= / ?vol= / ?refl= 调，对照用）
const POSTO = { ...pixels, aoDiv: +(q.get("ao") || 2), volDiv: +(q.get("vol") || 4), reflDiv: +(q.get("refl") || 2) };
// 画面铺满容器（任意长宽比）：竖向的取景固定（树总是整棵在画面里），宽了就往两边多看一些，窄了（竖屏）往上下多看
const RES = Math.max(160, Math.min(2048, Math.round(+(q.get("res") || 360)) || 360));
const stage = root.querySelector(".xm-stage");
const box = () => { const r = stage.getBoundingClientRect(); return [Math.max(1, r.width), Math.max(1, r.height)]; };
const aspect = () => { const [w, h] = box(); return Math.max(0.3, w / h); };
let W = RES, H = Math.round(RES / aspect());
const VK = +(q.get("k") || 0.6), YAW0 = (+(q.get("yaw") ?? 25)) * Math.PI / 180, PITCH0 = +(q.get("pitch") || 16), CY = +(q.get("cy") || 2.85);      // 接近平视：树立在画面正中
const T_FIX = q.get("t") === null ? null : +q.get("t");

// ---- 镜头：v6 的 aimAt（正交；竖向不按 sin(俯角) 收窄，转着看不会左右压扁）----
const PIX = { w: W, h: H };
// 画面半宽 / 半高（视野倍数 1 时，世界单位）：横屏按高 7.5 取景，竖屏按宽 8
const viewExt = () => { const a = PIX.w / PIX.h, A0 = 1024 / 960; return a >= A0 ? [7.5 * a, 7.5] : [8, 8 / a]; };
// pan：镜头在画面平面里平移（世界单位，x = 画面右、y = 画面上）：拉近看哪儿就挪到哪儿（PAN）
function aimAt(g, cx, cz, yaw, lv, pitch = 40, zoom = 1, snap = false, pan = null) {
  const cam = g.camera, U = g.world.U, D = 60, pr = Math.min(80, Math.max(5, pitch)) * Math.PI / 180, c = Math.cos(pr), sn = Math.sin(pr);
  const tx = cx + lv.ox, tz = cz + lv.oz, k = zoom;
  if (g.viewK !== k || g.viewP !== pr || g.viewA !== PIX.w / PIX.h) { g.viewK = k; g.viewP = pr; g.viewA = PIX.w / PIX.h;
    const a = PIX.w / PIX.h, A0 = 1024 / 960, HH = a >= A0 ? 7.5 : 8 / a, HW = a >= A0 ? 7.5 * a : 8;
    cam.left = -HW * k; cam.right = HW * k; cam.top = HH * k; cam.bottom = -HH * k; cam.updateProjectionMatrix(); g.post.setView(k); }
  cam.position.set(tx + Math.sin(yaw) * c * D, lv.fy + sn * D, tz + Math.cos(yaw) * c * D);
  cam.up.set(0, 1, 0); cam.lookAt(tx, lv.fy, tz); cam.updateMatrixWorld();
  if (pan && (pan.x || pan.y)) { const m = cam.matrixWorld.elements; cam.position.x += m[0] * pan.x + m[4] * pan.y; cam.position.y += m[1] * pan.x + m[5] * pan.y; cam.position.z += m[2] * pan.x + m[6] * pan.y; cam.updateMatrixWorld(); }
  if (snap && !pixels.pixelStable) snapOrthographicCamera(cam, PIX.w, PIX.h);
  const e = cam.matrixWorld.elements;
  U.uCamR.value.set(e[0], e[1], e[2]); U.uCamU.value.set(e[4], e[5], e[6]); U.uViewDir.value.set(e[8], e[9], e[10]);
}
// ---- 开关：O 全部后期、1 环境光遮蔽、2 体积光、3 泛光、B 景深、L 低清、P 超采样（同 v6）----
const FX = { post: true, ao: true, vol: true, bloom: true, dof: +(q.get("dof") ?? 1), low: q.get("low") === "1", ss: 1 };
function applyFx(post) {
  const on = (k) => FX.post && FX[k];
  post.mResolve.uniforms.aoK.value = on("ao") ? 0.7 : 0;
  if (!on("vol")) post.mVol.uniforms.uVol.value.y = 0, post.mVol.uniforms.uVol.value.x = 0;
  post.mFinal.uniforms.bloom.value = on("bloom") ? 0.5 : 0;
  const d = FX.post ? FX.dof : 0; if (post.dofLevel !== d) post.setDof(d);
  post.mDof.uniforms.uMaxPx.value = (d >= 2 ? 7.5 : 4.4) * PIX.w / 1024 * 0.62;      // 按画面宽（拍照只画一块时 PIX 是“整个画面画这么密时”的宽）      // 虚化半径收小一点：24 次采样在大半径上会露出一粒粒的采样点（远处的雪花）
}
// 景深：树（连树下的礼物）这一段必须清楚，前后的房子、松树、岛边虚一点
const BOX = []; for (const x of [-2.3, 2.3]) for (const y of [0, 6.3]) for (const z of [-2.7, 1.9]) BOX.push(new THREE.Vector3(x, y, z));
function draw(g, lv, t) {
  const U = g.world.U, S = U.uSunDir.value, sx = S.dot(U.uCamR.value), sy = S.dot(U.uCamU.value), sl = Math.hypot(sx, sy) || 1;
  g.post.setEnv(lv.env, [sx / sl, sy / sl]);
  const N = g.world.NIGHT, u = g.post.mFinal.uniforms; u.uTod.value.set(N.grade[0], N.grade[1], N.grade[2], N.grade[3]); u.uTodE.value = N.expo;
  u.uCool.value = g.world.st.bg ? 0 : 1;      // 黑背景：调色别往暗部加蓝（不然黑的上屏是深蓝）
  const cam = g.camera, f = new THREE.Vector3(); cam.getWorldDirection(f); let n0 = 1e9, n1 = -1e9;
  for (const p of BOX) { const d = p.clone().sub(cam.position).dot(f); n0 = Math.min(n0, d); n1 = Math.max(n1, d); }
  g.post.band = { near: n0, far: n1, minY: -0.8, w: 1 };
  applyFx(g.post);
  g.world.sky.update(t, PIX.w * FX.ss, PIX.h * FX.ss, Math.max(1, Math.round(PIX.h * FX.ss / 375)), cam, U.uSunDir.value);
  g.post.render(g.world.scene, cam, 1, t, lv.noRefl, 0, 0, null);
}

async function main() {
  const canvas = root.querySelector(".xm-cv");
  const renderer = env.trackRenderer(new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: true }));
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.BasicShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  const t0 = performance.now();
  // 右边面板的设置（localStorage 里的 xmas.cfg）；背景默认全黑（K 键 / 面板换：夜空 / 全黑 / 黑底星星）
  const cfg = loadCfg();
  if (q.get("bg") !== null) cfg.scene.bg = +q.get("bg");
  if (q.get("time")) cfg.scene.time = q.get("time");
  const gen = buildXmasWorldGen({ ...pixels, heroParts: (a) => heroParts(a, cfg.people), time: cfg.scene.time, bg: cfg.scene.bg, expo: +(q.get("expo") || 0) || undefined, moon: +(q.get("moon") || 0) || undefined }); let r, n = 0;
  for (;;) { const ts = performance.now(); do { r = gen.next(); n++; } while (!r.done && performance.now() - ts < 30); if (r.done) break; say("建场景… " + n); await sleep(0); if (env.disposed) return; }
  const world = r.value, U = world.U, L = world.level;
  if (q.get("lights") === "0") cfg.scene.lights = 0;
  if (q.get("snow") !== null) cfg.scene.snow = +q.get("snow");
  world.st.want = world.st.on = cfg.scene.lights; world.st.snow = cfg.scene.snow;
  say("贴图上传 / 烘灯光阴影…");
  const camera = new THREE.OrthographicCamera(-8, 8, 7.5, -7.5, 1, 140);
  const post = new Post(renderer, W, H, 1, U, POSTO); post.dofTaps = 24;
  post.setDof(FX.dof);
  for (const tx of world.textures) renderer.initTexture(tx);
  L.pls = bakePointShadows(renderer, world, L); await sleep(0);
  world.setLevel(L);
  const g = { renderer, post, world, camera, pxk: H / 337.5 };      // 点的大小（雪、灯珠）按画面高度算：竖向取景是固定的
  world.setPointScale(g.pxk * FX.ss);
  // 高清：每 CSS 像素最多 1.5 个渲染像素，总像素封顶 240 万（显卡吃得消的量）；低清：宽 RES
  // 清晰度（面板「场景 → 清晰度」）：每 CSS 像素几个渲染像素 + 总像素封顶。手机（触屏）默认比电脑高：屏幕小、像素密，1.5 倍看着糊（用户：手机上清晰度再高一些）
  const coarse = matchMedia("(pointer: coarse)").matches;
  const RESK = { eco: [1, 1.2e6], std: coarse ? [2.25, 1.6e6] : [1.5, 2.4e6], hi: coarse ? [3, 2.8e6] : [2, 4.5e6] };
  // 「自动」（std）：跟不上屏幕的刷新率（60 / 120 Hz）就按 DYN.k 往下降一点（最低 DYN.min：电脑每 CSS 像素 1 个渲染像素，手机 1.5 个：再低手机上就糊了），连着 3 秒够快再往回加（办公室的做法）；省电、高清不变
  const DYN = { k: 1, min: (coarse ? 1.5 : 1) / RESK.std[0], hz: 60, minDt: 1e9, good: 0, cool: 3, ceil: 9, ceilT: 0, lastUp: 0 };
  const hiRes = () => { const [bw, bh] = box(), auto = (cfg.scene.res || "std") === "std", [mk, mp] = RESK[cfg.scene.res] || RESK.std, k = Math.min(mk, devicePixelRatio, Math.sqrt(mp / (bw * bh))) * (auto ? DYN.k : 1); return [Math.round(bw * k), Math.round(bh * k)]; };
  // 每秒看一次帧率调 DYN.k。像素数和显卡耗时大致成正比，边长按帧率比的平方根降；帧率不到 15 多半是页面在后台被降速了，不算
  function autoRes(fps) {
    if (FX.low || q.get("res") || (cfg.scene.res || "std") !== "std" || document.hidden || fps < 15 || intro.active) return;
    DYN.hz = DYN.minDt < 11.5 ? 120 : 60; const target = DYN.hz * 0.95, now = performance.now();
    if (DYN.cool > 0) { DYN.cool--; return; }      // 刚换过分辨率：这一秒不算（重建渲染目标会卡一下）
    if (now - DYN.ceilT > 60000) DYN.ceil = 9;
    let k = DYN.k;
    if (fps < target - 6) {      // 掉帧：按差多少降
      if (now - DYN.lastUp < 4000) { DYN.ceil = DYN.k; DYN.ceilT = now; }      // 刚加上去就掉：这一档 60 秒内先别再试
      k = Math.max(DYN.min, k * Math.max(0.8, Math.min(0.96, Math.sqrt(fps / target)))); DYN.good = 0;
    } else if (fps >= target - 1.5) { if (++DYN.good >= 3 && k < 1 && k * 1.06 < DYN.ceil) { k = Math.min(1, k * 1.06); DYN.good = 0; DYN.lastUp = now; } }
    else DYN.good = 0;
    if (Math.abs(k - DYN.k) > 0.005) { DYN.k = k; DYN.cool = 1; setRes(false); g.viewK = null; }
  }
  function setRes(low) {
    const [w, h] = low ? [RES, Math.round(RES / aspect())] : hiRes();
    renderer.setSize(w, h, false); PIX.w = w; PIX.h = h; g.pxk = h / 337.5;
    g.post.dispose();
    g.post = new Post(renderer, w, h, FX.ss, U, POSTO); g.post.setView(g.viewK || VK); g.post.dofLevel = -1; g.post.dofTaps = 24;
    pointScale();
  }
  // 点的大小（雪、灯珠、白气、彩纸）都按画面高度算
  function pointScale() { const k = g.pxk * FX.ss; world.setPointScale(k); for (const h of heroes) h.setScale(k); fx.conf.setScale(1.5 * k); fx.spark.setScale(2.2 * k); }
  // ---- 一次性的粒子：彩纸（实心、写深度）、金色闪光（加亮；不进冰面倒影：倒影图分辨率低，小亮点会被放大）----
  let neon = null;      // 霓虹灯牌（小人建好以后再建）
  const fx = { conf: makeBurst(U, { n: 900, mode: 0, g: 2.4 }), spark: makeBurst(U, { n: 500, mode: 1, g: 0.8 }) };
  world.scene.add(fx.conf.mesh, fx.spark.mesh); L.noRefl.push(fx.spark.mesh);
  // ---- 树下的礼物 ----
  const gifts = makeGifts(world, world.giftData, fx); gifts.setCfg(cfg); gifts.setCount(cfg.gifts.n);
  world.camDir = new THREE.Vector3(0, 0, -1);
  // 礼物拆开时弹出来的一张小卡片（网页元素，每帧挂到礼物上方）
  const tagsEl = root.querySelector(".xm-tags"), cards = new Set(), pv = new THREE.Vector3();
  const card = { show(gf, text) { if (!text) return; card.hide(gf); const el = document.createElement("div"); el.className = "xm-card hide"; el.textContent = text; tagsEl.append(el); const c = { gf, el, t0: performance.now() }; gf.cardEl = c; cards.add(c); env.timeout(() => el.classList.remove("hide"), 20); },
    hide(gf) { const c = gf.cardEl; if (!c) return; gf.cardEl = null; c.el.classList.add("hide"); env.timeout(() => { c.el.remove(); cards.delete(c); }, 450); } };
  gifts.setCard(card);
  const toScreen = (x, y, z) => { pv.set(x, y, z).project(camera); const [bw, bh] = box(); return [(pv.x + 1) / 2 * bw, (1 - pv.y) / 2 * bh, pv.z]; };
  function drawCards(now) { for (const c of cards) { if (now - c.t0 > 5500 && c.gf.cardEl === c) card.hide(c.gf); const P = c.gf.grp.position, A = c.gf.cardAt || [P.x, P.y + c.gf.s.h + 0.42, P.z], [x, y] = toScreen(A[0], A[1], A[2]); c.el.style.left = x + "px"; c.el.style.top = y + "px"; } }
  // ---- 小人 ----
  // ---- 小人（两个：一个听键盘，另一个跟着配合动作，couple.js）----
  // 开场站在小路和冰池塘之间的雪地上、面朝镜头（原来站在路上，默认镜头里雪橇正好挡在两个人前面）
  const hero = makeHero(world, { idx: 0, x: 1.22, z: 2.95, yaw: YAW0, look: cfg.people[0] }), hero2 = makeHero(world, { idx: 1, x: 1.56, z: 2.8, yaw: YAW0, look: cfg.people[1] });
  const heroes = [hero, hero2];
  hero2.held = hero.held; hero2.stick = hero.stick;      // 两个人共用一份键盘 / 摇杆输入：听谁的看 cfg.ctrl
  hero2.setVisible(cfg.two);
  const patcher = makePatcher(renderer, world.atlas, world.tex), lookDirty = new Set();
  if (q.get("res")) FX.low = RES <= 400;
  if (!FX.low && !q.get("res")) { setRes(false); g.viewK = null; }
  else setRes(true);
  // 容器大小变了（窗口缩放、站点里进出全屏）：150 毫秒没再变就按新尺寸重建画面
  // 窄屏 / 竖屏：面板挪到画面下面（看容器本身的长宽，站点里容器不一定等于窗口）
  const layout = () => { const r = root.getBoundingClientRect(); root.classList.toggle("narrow", r.width < 720 || r.width < r.height * 0.95); root.classList.toggle("pfold", !cfg.panel || q.get("ui") === "0"); };      // ?ui=0（录屏）：面板也不要
  layout();
  let rsN = 0; const ro = new ResizeObserver(() => { layout(); const my = ++rsN; env.timeout(() => { if (my === rsN && !env.disposed) { setRes(FX.low); g.viewK = null; } }, 150); }); ro.observe(stage); ro.observe(root); env.addCleanup(() => ro.disconnect());
  const hud = $("fx"), ui = root.querySelector(".xm-ui"), spinBtn = $("spin"), foldBtn = $("fold"), panelBtn = $("panel"), BGN = ["夜空", "全黑", "黑底星星"];
  // 右上角：自动旋转开关；说明文字可以收起来（记在 localStorage，下次打开照旧）
  const fold = { v: (() => { try { return localStorage.getItem("xmas.fold") === "1"; } catch (e) { return false; } })() };
  const setFold = (v) => { fold.v = v; try { localStorage.setItem("xmas.fold", v ? "1" : "0"); } catch (e) {} drawHud(); };
  const PATN = ["常亮", "追光", "闪烁", "交替", "常亮 + 追光"];
  function drawHud() {
    const o = (v) => v ? "开" : "关", st = world.st;
    panelBtn.style.display = cfg.panel ? "none" : "";
    spinBtn.classList.toggle("on", cam.spin); spinBtn.textContent = cam.spin ? "⟳ 自动旋转：开" : "⟳ 自动旋转：关";
    ui.classList.toggle("folded", fold.v); foldBtn.textContent = fold.v ? "展开说明" : "收起说明";
    hud.innerHTML = `G 彩灯 ${o(st.want > 0.5)} · M 花样 ${PATN[st.pat]}${st.auto ? "（自动换）" : ""} · N 雪 ${["停", "小", "大"][st.snow >= 0.99 ? 2 : st.snow > 0.01 ? 1 : 0]} · T 自转 ${o(cam.spin)} · K 背景 ${BGN[st.bg]}<br>O 后期 ${o(FX.post)} · 1 环境光遮蔽 ${o(FX.ao)} · 2 体积光 ${o(FX.vol)} · 3 泛光 ${o(FX.bloom)} · B 景深 ${["关", "标准", "强"][FX.dof]} · L 低清 ${o(FX.low)} · P 超采样 ${FX.ss > 1 ? "2×" : "关"}`;
  }
  // 镜头：右键拖 = 转 / 俯仰，滚轮 = 远近，Q / E 转 30°，R 回正，T 自转（打开时慢慢转，一拖、一走就停）
  const cam = { yaw: YAW0, want: YAW0, pitch: PITCH0, wantP: PITCH0, spin: q.get("spin") === null ? cfg.scene.spin : q.get("spin") === "1", spinK: 1, drag: null };      // spinK：转速从 0 慢慢加到 1（入场动画播完开始转的时候）
  const ZK = { k: VK, want: VK }, PAN = { x: 0, y: 0, anchor: null, drag: null, F: null };
  const cv = renderer.domElement;
  cv.style.touchAction = "none"; cv.style.cursor = "grab";
  env.on(cv, "contextmenu", (e) => e.preventDefault());
  // 鼠标 / 手指 → 场景里的一条射线（正交镜头：平行光线）
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const rayAt = (e) => { const r = stage.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); return ray.ray; };
  let down = null;
  let signDrag = false, photoDrag = false;
  // ---- 缩放 / 平移（用户：东西偏小，手机要能双指放大）：拉近的时候以手指 / 光标底下那一点为中心（那一点在画面上不动），能拉到 0.12 倍 ----
  // PAN 是画面平面里的平移；W = 某一点在画面平面里的坐标 = pan + ndc × 半宽高 × 视野倍数，缩放时让 W 不变就是“朝那一点缩放”
  const ZMIN = 0.12, ZMAX = 1.4;
  const ndcOf = (x, y) => { const r = stage.getBoundingClientRect(); return [(x - r.left) / r.width * 2 - 1, -((y - r.top) / r.height) * 2 + 1]; };
  const zoomAt = (ndcXY, k1, now) => { const E = viewExt(), k0 = ZK.k; PAN.anchor = { m: ndcXY, W: [PAN.x + ndcXY[0] * E[0] * k0, PAN.y + ndcXY[1] * E[1] * k0] }; ZK.want = Math.max(ZMIN, Math.min(ZMAX, k1)); if (now) ZK.k = ZK.want; };
  const touches = new Map(); let pinch = null, lastTap = null;
  const pinchState = () => { const [a, b] = [...touches.values()]; return { d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), m: ndcOf((a.x + b.x) / 2, (a.y + b.y) / 2) }; };
  env.on(cv, "pointerdown", (e) => {
    if (e.pointerType === "touch") { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (touches.size === 2 && !photoDrag && !signDrag) {      // 第二根手指：转成双指缩放 + 平移
      cam.drag = null; down = null; const s = pinchState(), E = viewExt(); pinch = { d0: s.d, k0: ZK.k, W: [PAN.x + s.m[0] * E[0] * ZK.k, PAN.y + s.m[1] * E[1] * ZK.k] }; PAN.anchor = null; cv.setPointerCapture(e.pointerId); return; } }
    if (pinch) return;
    // 右键 / 中键 / 按着 Shift 拖 = 平移
    if (e.button === 1 || e.button === 2 || e.shiftKey) { cv.setPointerCapture(e.pointerId); const E = viewExt(); PAN.drag = { x: e.clientX, y: e.clientY, p: [PAN.x, PAN.y], s: [2 * E[0] * ZK.k / stage.clientWidth, 2 * E[1] * ZK.k / stage.clientHeight] }; PAN.anchor = null; return; }
    down = { x: e.clientX, y: e.clientY, t: performance.now() }; cv.setPointerCapture(e.pointerId);
    const r = rayAt(e), ph = photos.pick(r); if (ph) { photoDrag = true; photos.begin(ph.p.id); photos.move(r); cv.style.cursor = "grabbing"; return; }
    const hit = neon.pickSign(r); if (hit) { signDrag = true; neon.dragSign(r, hit); cv.style.cursor = "grabbing"; return; }
    cam.drag = [e.clientX, e.clientY, cam.want, cam.wantP]; cv.style.cursor = "grabbing"; });
  env.on(cv, "pointermove", (e) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) { if (touches.size < 2) return; const s = pinchState(), E = viewExt(), k = Math.max(ZMIN, Math.min(ZMAX, pinch.k0 * pinch.d0 / s.d)); ZK.k = ZK.want = k; PAN.x = pinch.W[0] - s.m[0] * E[0] * k; PAN.y = pinch.W[1] - s.m[1] * E[1] * k; if (cam.spin) { cam.spin = false; drawHud(); } return; }
    if (PAN.drag) { const d = PAN.drag; PAN.x = d.p[0] - (e.clientX - d.x) * d.s[0]; PAN.y = d.p[1] + (e.clientY - d.y) * d.s[1]; return; }
    if (photoDrag) { photos.move(rayAt(e)); return; } if (signDrag) { neon.dragSign(rayAt(e)); return; } if (!cam.drag) { hover(e); return; } const d = cam.drag;
    if (cam.spin && Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 6) { cam.spin = false; drawHud(); }
    cam.want = d[2] - (e.clientX - d[0]) * 0.006; cam.wantP = Math.max(6, Math.min(70, d[3] + (e.clientY - d[1]) * 0.006 * 180 / Math.PI)); });
  const endDrag = () => { cam.drag = null; cv.style.cursor = "grab"; if (signDrag) { signDrag = false; neon.endDrag(); saveCfg(cfg); } if (photoDrag) { photoDrag = false; photos.end(); saveCfg(cfg); panel && panel.refresh(); } };
  // 点一下（按下到抬起挪了不到 6 像素、不到半秒）：点中礼物就拆 / 包
  // 双击 / 双指轻点两下：拉近到那一点；已经很近了就退回默认
  const tap = (e) => { const r = rayAt(e), gi = gifts.pick(r); if (gi >= 0) { gifts.click(gi); lastTap = null; return true; }
    const now = performance.now(); if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) { lastTap = null;
      if (ZK.want > 0.3) zoomAt(ndcOf(e.clientX, e.clientY), Math.min(0.22, ZK.want * 0.4)); else { PAN.anchor = null; ZK.want = VK; } if (cam.spin) { cam.spin = false; drawHud(); } return true; }
    lastTap = { t: now, x: e.clientX, y: e.clientY }; return false; };
  const hover = (e) => { const r = rayAt(e); cv.style.cursor = gifts.pick(r) >= 0 ? "pointer" : photos.pick(r) || neon.pickSign(r) ? "move" : "grab"; };
  const lift = (e) => { touches.delete(e.pointerId); if (pinch) { if (touches.size === 0) pinch = null; return true; } if (PAN.drag) { PAN.drag = null; return true; } return false; };
  env.on(cv, "pointerup", (e) => { if (lift(e)) return; const d = down; down = null; endDrag(); if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6 && performance.now() - d.t < 500) tap(e); });
  env.on(cv, "pointercancel", (e) => { lift(e); down = null; endDrag(); });
  // 滚轮 / 触控板双指：朝光标那一点缩放（触控板的捏合是带 ctrl 的滚轮，步子大一点）
  env.on(cv, "wheel", (e) => { e.preventDefault(); zoomAt(ndcOf(e.clientX, e.clientY), ZK.want * Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); if (cam.spin) { cam.spin = false; drawHud(); } }, { passive: false });
  env.on(window, "keydown", (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || snap.open) return;
    const c = e.code, st = world.st;
    if (c === "KeyQ") cam.want -= Math.PI / 6;
    else if (c === "KeyE") cam.want += Math.PI / 6;
    else if (c === "KeyR") { cam.want = YAW0 + Math.round((cam.yaw - YAW0) / (Math.PI * 2)) * Math.PI * 2; cam.wantP = PITCH0; ZK.want = VK; PAN.anchor = null; }
    else if (c === "KeyT") { cam.spin = !cam.spin; cam.spinK = 0; cfg.scene.spin = cam.spin; changed("scene"); }
    else if (c === "KeyH") { setFold(!fold.v); return; }
    else if (c === "KeyI") { playIntro(); return; }
    else if (c === "KeyC") { takeShot(); return; }
    else if (c === "KeyK") { cfg.scene.bg = (world.st.bg + 1) % world.BGN; world.setBg(cfg.scene.bg); changed("scene"); }
    else if (c === "KeyG") { st.want = st.want > 0.5 ? 0 : 1; cfg.scene.lights = st.want; changed("scene"); }
    else if (c === "KeyM") { st.pat = (st.pat + 1) % world.PATS.length; st.patT = 0; st.auto = false; }
    else if (c === "KeyN") { st.snow = st.snow >= 0.99 ? 0 : st.snow > 0.01 ? 1 : 0.4; cfg.scene.snow = st.snow; changed("scene"); }
    else if (c === "KeyO") FX.post = !FX.post;
    else if (c === "Digit1") FX.ao = !FX.ao;
    else if (c === "Digit2") FX.vol = !FX.vol;
    else if (c === "Digit3") FX.bloom = !FX.bloom;
    else if (c === "KeyB") FX.dof = (FX.dof + 1) % 3;
    else if (c === "KeyL") { FX.low = !FX.low; setRes(FX.low); g.viewK = null; }
    else if (c === "KeyP") { FX.ss = FX.ss > 1 ? 1 : 2; g.post.setScale(FX.ss); pointScale(); }
    else return;
    drawHud();
  });
  hero.bindKeys(() => cam.yaw, () => { if (cam.spin) { cam.spin = false; drawHud(); } }, env.on);
  hero2.bindKeys(() => cam.yaw, () => {}, () => {});      // 只要它的镜头方向，键盘事件 hero 那边已经收了
  const couple = makeCouple(world, heroes, cfg, fx);
  // ---- 霓虹灯牌：直接挂在树上，按住字拖到树上任何地方 ----
  neon = makeNeon(world, cfg, fx);
  // ---- 照片：面板里上传，拖到树上 ----
  const photos = makePhotos(world, cfg, fx, { onChange: () => { saveCfg(cfg); panel && panel.refresh(); } });
  // 从面板拖出来：一张小卡片跟着手指 / 鼠标走；到了画面上、对着树的时候卡片藏起来，换成树上那张真照片（就挂在松手会挂的地方）
  function dragFromPanel(id, e, src) {
    if (!photos.begin(id)) return;
    const gh = document.createElement("div"); gh.className = "xp-ghost"; const im = document.createElement("img"); im.src = src; gh.append(im); root.append(gh);
    const mv = (ev) => { gh.style.left = ev.clientX + "px"; gh.style.top = ev.clientY + "px"; const r = stage.getBoundingClientRect(), inS = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      photos.move(inS ? rayAt(ev) : null); gh.style.opacity = inS && photoHit() ? "0" : "1"; };
    const photoHit = () => photos.dragging && photos.hitNow && photos.hitNow();
    const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); gh.remove(); photos.end(); saveCfg(cfg); panel.refresh(); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up); env.addCleanup(up); mv(e);
  }
  // 手机：左下角的摇杆
  { const stk = root.querySelector(".xm-stick"), knob = stk.querySelector("i"); let id = null;
    const set = (e) => { const r = stk.getBoundingClientRect(), dx = (e.clientX - r.left - r.width / 2) / (r.width / 2), dy = (e.clientY - r.top - r.height / 2) / (r.height / 2), l = Math.hypot(dx, dy), k = l > 1 ? 1 / l : 1;
      hero.stick[0] = dx * k; hero.stick[1] = -dy * k; knob.style.transform = `translate(${dx * k * 30}px, ${dy * k * 30}px)`; if (cam.spin) { cam.spin = false; drawHud(); } };
    env.on(stk, "pointerdown", (e) => { id = e.pointerId; stk.setPointerCapture(id); set(e); e.preventDefault(); });
    env.on(stk, "pointermove", (e) => { if (e.pointerId === id) set(e); });
    const end = () => { id = null; hero.stick[0] = hero.stick[1] = 0; knob.style.transform = ""; };
    env.on(stk, "pointerup", end); env.on(stk, "pointercancel", end); }
  env.on(spinBtn, "click", () => { cam.spin = !cam.spin; cam.spinK = 0; cfg.scene.spin = cam.spin; changed("scene"); drawHud(); });
  env.on(foldBtn, "click", () => setFold(!fold.v));
  // ---- 入场动画：镜头回到默认机位、界面藏起来；播完镜头开始转 ----
  // 入场动画：小人按“人数”传（一个人的时候第二个不能被它显示出来）；礼物、灯牌、照片接在 introExtras 上
  const introHeroes = cfg.two ? [hero, hero2] : [hero];
  world.introExtras = [
    { t0: PHASE.gifts, dur: 1.6, show: (u) => gifts.introPose(u) },
    { t0: PHASE.lights + 0.35, dur: 1, show: (u) => neon.introShow(u) },
    { t0: PHASE.rise + 0.3, dur: 1.8, show: (u) => photos.introShow(u) },
  ];
  const intro = makeIntro(world, introHeroes), noUI = q.get("ui") === "0";
  const showUI = (v) => { ui.style.visibility = v && !noUI ? "" : "hidden"; statusEl.style.visibility = v && !noUI ? "" : "hidden"; };
  showUI(true);
  const playIntro = () => { snap.exit(); cam.want = cam.yaw = YAW0; cam.wantP = cam.pitch = PITCH0; ZK.k = ZK.want = VK * 1.05; PAN.x = PAN.y = 0; PAN.anchor = null; PAN.F = null; cam.spin = false; showUI(false); intro.play(performance.now() / 1000); };
  env.on($("intro"), "click", (e) => { e.currentTarget.blur(); playIntro(); });
  env.on(panelBtn, "click", () => setPanel(true));
  // ---- 拍照（src/snap.js）：只画取景框那一块，直接画成照片的尺寸（不带界面）；画完渲染器、后期、镜头原样放回 ----
  // 多大：长边电脑 4096、手机 2560（3:4 就是 3072×4096 / 1920×2560，和手机相机的照片差不多；原来按整个画面画 900 / 400 万像素再裁，竖幅只剩 1712×2282 / 1203×1603，用户嫌不够高清）。
  // 先按屏幕的取景摆好镜头，再把正交镜头的四条边收到框上；跟分辨率有关的都按“整个画面画这么密时有多大”算（PIX 临时设成那么大）：
  //   雪花和灯珠的大小（g.pxk）、景深的虚化半径（applyFx 按 PIX.w）、天空的渐变 / 星星 / 月亮（uSub / uFragOff）；泛光按像素算，密度一样就一样
  const aim = { args: null, t: 0 }, freezeSt = { on: false };
  function capture(r, longSide) {
    if (!aim.args) return null;
    const gl = renderer.getContext(), vp = gl.getParameter(gl.MAX_VIEWPORT_DIMS), lim = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), vp[0], vp[1]);
    const fx = r.x1 - r.x0, fy = r.y1 - r.y0, asp = r.a || fx * PIX.w / (fy * PIX.h), LONG = Math.min(lim, longSide || (coarse ? 2560 : 4096));
    const w = Math.max(16, Math.round(asp >= 1 ? LONG : LONG * asp)), h = Math.max(16, Math.round(asp >= 1 ? LONG / asp : LONG)), Wf = w / fx, Hf = h / fy;
    const keep = { w: PIX.w, h: PIX.h, rw: renderer.domElement.width, rh: renderer.domElement.height, post: g.post, pxk: g.pxk, ss: FX.ss }, sky = world.sky.uni;
    let px = null, P = null, oom = false;
    try {
      g.viewK = null; aimAt(g, ...aim.args);
      const c = camera, l = c.left, rt = c.right, t = c.top, b = c.bottom;
      c.left = l + r.x0 * (rt - l); c.right = l + r.x1 * (rt - l); c.top = t - r.y0 * (t - b); c.bottom = t - r.y1 * (t - b); c.updateProjectionMatrix();
      P = new Post(renderer, w, h, 1, U, POSTO); P.setView(ZK.k); P.dofLevel = -1; P.dofTaps = 24;
      renderer.setSize(w, h, false); PIX.w = Wf; PIX.h = Hf; g.pxk = Hf / 337.5; g.post = P; FX.ss = 1; pointScale();
      sky.uSub.value.set(r.x0, 1 - r.y1, fx, fy); sky.uFragOff.value.set(r.x0 * Wf, (1 - r.y1) * Hf);
      draw(g, L, aim.t);
      px = new Uint8Array(w * h * 4); renderer.setRenderTarget(null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);      // 读出来从下往上
      oom = gl.getError() === gl.OUT_OF_MEMORY;
    } finally {      // 原样放回，再把这一刻在原来的画布上补画一遍（拍的时候画布被拉成了照片的尺寸）
      sky.uSub.value.set(0, 0, 1, 1); sky.uFragOff.value.set(0, 0);
      if (P) P.dispose(); g.post = keep.post; FX.ss = keep.ss; renderer.setSize(keep.rw, keep.rh, false); PIX.w = keep.w; PIX.h = keep.h; g.pxk = keep.pxk; pointScale(); g.viewK = null;
      aimAt(g, ...aim.args); draw(g, L, aim.t);
    }
    if (oom || gl.isContextLost()) return LONG > 1200 && !gl.isContextLost() ? capture(r, Math.round(LONG * 0.7)) : null;      // 显存不够：缩小一点再画
    // 一行行倒过来放进 2D 画布（透明度一律给满：JPEG 不认透明）
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const x2 = cv.getContext("2d"), im = x2.createImageData(w, h), row = w * 4;
    for (let j = 0; j < h; j++) im.data.set(px.subarray((h - 1 - j) * row, (h - j) * row), j * row);
    for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255;
    x2.putImageData(im, 0, 0); return cv;
  }
  // 取景框只占画面的一部分：进取景模式时把镜头拉远 / 拉近，让框的上下正好装下原来画面竖向取景的那一段（7.5 × 视野倍数，横屏画面就是整个画面的上下），
  //   横幅往两边多看、竖幅把两边裁掉（树撑满）；换画幅时框的上下那一段不变；退出时换算回去。框不在画面正中（底下让出按钮）：每帧把镜头挪过去（camPan）
  const vertK = (fy) => viewExt()[1] * fy / 7.5;      // 视野倍数 k 时，框的上下那一段 = 7.5 × k × vertK
  const zk = (k) => Math.max(ZMIN, Math.min(ZMAX, k));
  const camSpin = { was: false };
  const snap = makeSnap(root, stage, env, { capture, cfg, saveCfg, coarse, freeze: (v) => { freezeSt.on = v; if (!v) last = 0; },
    // 自动旋转（用户：拍照的时候自动关掉）：进取景就停（转着没法构图），退出时原来开着的再接着转（不改存档里的设置）
    onCam: (on, r) => { const f = vertK(r.y1 - r.y0); ZK.want = zk(on ? ZK.want / f : ZK.want * f); PAN.anchor = null;
      if (on) { camSpin.was = cam.spin; if (cam.spin) { cam.spin = false; drawHud(); } } else if (camSpin.was && !cam.spin) { cam.spin = true; cam.spinK = 0; drawHud(); } },
    onRect: (a, b) => { ZK.want = zk(ZK.want * (a.y1 - a.y0) / (b.y1 - b.y0)); PAN.anchor = null; } });
  const takeShot = () => { if (intro.active) return; snap.toggle(); };
  env.on($("shot"), "click", (e) => { e.currentTarget.blur(); takeShot(); });
  // ---- 右边的面板 ----
  const setPanel = (v) => { cfg.panel = v; saveCfg(cfg); layout(); drawHud(); };
  function changed(what) {
    saveCfg(cfg); const st = world.st;
    if (what === "scene") { if (world.time !== cfg.scene.time) world.setTime(cfg.scene.time); world.setBg(cfg.scene.bg); st.want = cfg.scene.lights; st.snow = cfg.scene.snow; if (cam.spin !== cfg.scene.spin) { cam.spin = cfg.scene.spin; cam.spinK = 0; } drawHud(); }
    if (what === "spin") { cam.spin = cfg.scene.spin; cam.spinK = 0; drawHud(); }
    if (what === "res" && !FX.low) { DYN.k = 1; DYN.cool = 3; DYN.ceil = 9; setRes(false); g.viewK = null; }
    if (what === "gifts") gifts.setCount(cfg.gifts.n);
    if (what === "two") { hero2.setVisible(cfg.two); introHeroes.length = 1; if (cfg.two) introHeroes.push(hero2); }
    if (what === "look0" || what === "look1") lookDirty.add(+what[4]);      // 换装：攒到下一帧再重画（拖颜色选择器时一秒几十次）
    for (const fn of onCfg) fn(what);
    panel && panel.refresh();
  }
  const onCfg = [];      // 各个玩法模块（礼物、人物、灯牌、照片）挂上来：设置变了它们自己跟着改
  const api = { changed, fold: () => setPanel(false), intro: () => playIntro(), shot: () => { if (!intro.active) snap.enter(); }, openAll: () => gifts.openAll(), wrapAll: () => gifts.wrapAll(), resetNeon: () => { neon.reset(); saveCfg(cfg); }, upload: (f) => photos.upload(f), removePhoto: (id) => photos.del(id), dragPhoto: (id, e, src) => dragFromPanel(id, e, src), photoURL: (id) => photos.url(id) };
  let panel = null; panel = buildPanel(root.querySelector(".xm-panel"), cfg, api);
  drawHud();
  renderer.compile(world.scene, camera);
  say("");
  window.HDV = { g, L, world, cam, FX, hero, hero2, couple, neon, photos, ZK, PAN, zoomAt: (x, y, k) => zoomAt(ndcOf(x, y), k), api, panel, gifts, cfg, fx, get intro() { return intro; }, ms: Math.round(performance.now() - t0), stats: world.stats,
    dyn: DYN, setPost: (o) => { Object.assign(POSTO, o); setRes(FX.low); g.viewK = null; },      // 调试：换后期各趟的分辨率（{ aoDiv, volDiv, reflDiv }）
    // 测显卡耗时：同步连画 n 帧（等显卡画完再计时），比屏幕上的 fps 稳（fps 会被垂直同步卡在 60 / 120）
    bench: (n = 30) => { const gl = renderer.getContext(), px = new Uint8Array(4), tb = last / 1000; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t1 = performance.now();
      for (let i = 0; i < n; i++) { world.update(tb + i / 60); draw(g, L, tb + i / 60); } gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return +((performance.now() - t1) / n).toFixed(2); } };
  let last = 0, fpsN = 0, fpsT = 0, fpsMs = 0, lastPat = -1, lastOn = -1;
  const fpsEl = $("fps");
  const frame = (nowMs) => {
    env.raf(frame);
    if (freezeSt.on) return;      // 拍照预览开着：场景定在拍的那一刻（换画幅重画的还是这一刻）
    const t0f = performance.now();
    if (last) DYN.minDt = Math.min(DYN.minDt, nowMs - last);
    fpsN++; if (nowMs - fpsT >= 1000) { const fps = fpsN * 1000 / (nowMs - fpsT); if (fpsEl) fpsEl.textContent = `${Math.round(fps)} fps · ${PIX.w}×${PIX.h} · JS ${fpsMs.toFixed(1)} ms/帧`; fpsN = 0; fpsT && autoRes(fps); fpsT = nowMs; }
    const dt = Math.min(0.1, (nowMs - (last || nowMs)) / 1000); last = nowMs;
    const t = T_FIX === null ? nowMs / 1000 : T_FIX;
    // 入场动画（按真实时间走，不受 ?t= 钉住影响）
    { const r = intro.update(nowMs / 1000); if (r.active) ZK.want = VK * (1.05 - 0.05 * Math.min(1, r.t / INTRO_LEN)); if (r.done) { cam.spin = true; cam.spinK = 0; showUI(true); drawHud(); } }
    if (cam.spin && !cam.drag) { cam.spinK = Math.min(1, cam.spinK + dt / 2.5); cam.want += dt * 0.12 * cam.spinK * cam.spinK; }
    cam.yaw += (cam.want - cam.yaw) * Math.min(1, dt * 10); if (Math.abs(cam.want - cam.yaw) < 1e-4) cam.yaw = cam.want;
    cam.pitch += (cam.wantP - cam.pitch) * Math.min(1, dt * 10); if (Math.abs(cam.wantP - cam.pitch) < 1e-3) cam.pitch = cam.wantP;
    ZK.k += (ZK.want - ZK.k) * Math.min(1, dt * 10); if (Math.abs(ZK.want - ZK.k) < 1e-4) ZK.k = ZK.want;
    // 画面中心对准岛中间 CY 高的那一点（换算成视线落到地面的那一点）；拉近以后慢慢移到小人身上
    const tp = Math.tan(cam.pitch * Math.PI / 180), sy = -Math.sin(cam.yaw), cy2 = -Math.cos(cam.yaw);
    const b0 = CY / tp, cx = sy * b0, cz = cy2 * b0;      // 画面中心对准树中间 CY 高的那一点（C0），再按 PAN 在画面平面里挪
    // 画面平面的两个轴（右、上）：转镜头的时候，盯着的那一点（PAN.F）不动，换算成新轴上的平移（绕着看的那一点转）
    { const pr = cam.pitch * Math.PI / 180, c = Math.cos(pr), sn = Math.sin(pr), Rv = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)], B = [Math.sin(cam.yaw) * c, sn, Math.cos(cam.yaw) * c];
      const Uv = [B[1] * Rv[2] - B[2] * Rv[1], B[2] * Rv[0] - B[0] * Rv[2], B[0] * Rv[1] - B[1] * Rv[0]], dot = (P, V) => P[0] * V[0] + (P[1] - CY) * V[1] + P[2] * V[2];
      if (PAN.F && (cam.yaw !== PAN.yaw || cam.pitch !== PAN.pitch)) { PAN.x = dot(PAN.F, Rv); PAN.y = dot(PAN.F, Uv); }
      if (PAN.anchor) { const E = viewExt(), A = PAN.anchor; PAN.x = A.W[0] - A.m[0] * E[0] * ZK.k; PAN.y = A.W[1] - A.m[1] * E[1] * ZK.k; if (ZK.k === ZK.want) PAN.anchor = null; }
      // 拉近了又在走：镜头慢慢跟上小人（停下来就停在那儿，不往回拽）
      const lead = couple.lead; if (lead.moving && ZK.k < 0.5 && !pinch && !PAN.drag) { const H = [lead.x, 0.45, lead.z], f = Math.min(1, dt * 3); PAN.anchor = null; PAN.x += (dot(H, Rv) - PAN.x) * f; PAN.y += (dot(H, Uv) - PAN.y) * f; }
      // 拉得越远能挪得越少，回到默认远近（VK）就回到正中
      const lim = 9 * clamp01((VK - ZK.k) / (VK * 0.5)), [ex, ey] = viewExt(); PAN.x = Math.max(-lim * ex / 7.5, Math.min(lim * ex / 7.5, PAN.x)); PAN.y = Math.max(-lim * ey / 7.5 * 0.7, Math.min(lim * ey / 7.5 * 0.7, PAN.y));
      PAN.F = [Rv[0] * PAN.x + Uv[0] * PAN.y, CY + Rv[1] * PAN.x + Uv[1] * PAN.y, Rv[2] * PAN.x + Uv[2] * PAN.y]; PAN.yaw = cam.yaw; PAN.pitch = cam.pitch; }
    const still = cam.yaw === cam.want && cam.pitch === cam.wantP && ZK.k === ZK.want;
    // 取景模式：框的中心对准原来画面中心看的那一点（框偏上，镜头就往下挪同样多）
    let pan = PAN; if (snap.cam && snap.rect) { const r = snap.rect, E = viewExt(); pan = { x: PAN.x - ((r.x0 + r.x1) / 2 - 0.5) * 2 * E[0] * ZK.k, y: PAN.y - (0.5 - (r.y0 + r.y1) / 2) * 2 * E[1] * ZK.k }; }
    aimAt(g, cx, cz, cam.yaw, L, cam.pitch, ZK.k, still, pan); aim.args = [cx, cz, cam.yaw, L, cam.pitch, ZK.k, true, pan]; aim.t = t;
    for (const i of lookDirty) heroes[i].setLook(cfg.people[i], patcher); lookDirty.clear();
    couple.update(dt, t);
    world.update(t);
    camera.getWorldDirection(world.camDir); gifts.update(dt, t); drawCards(nowMs);
    neon.update(dt, t); neon.afterWorld(); photos.update(dt);
    if (world.st.pat !== lastPat || world.st.want !== lastOn) { lastPat = world.st.pat; lastOn = world.st.want; drawHud(); }
    draw(g, L, t);
    window.HDV.frames = (window.HDV.frames || 0) + 1;
    fpsMs += (performance.now() - t0f - fpsMs) * 0.1;
  };
  if (q.get("intro") === "1") playIntro();
  env.raf(frame);
}
main().catch((e) => { console.error(e); say("出错：" + (e && e.message || e)); });
}
