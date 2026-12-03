// 拍照（右上角「📷 拍照」/ C 键 / 面板「场景」）：像手机相机那样先进取景模式 —— 画面上一个取景框（框外压暗），
//   照样能转镜头、拉近、走动来构图；按快门咔嚓一声、白光一闪，拍下的就是框里那一块（另画一张高清的，不带界面），弹出预览：保存、分享、再拍一张、完成。
// 画幅（用户：手机端和电脑端要不同的画幅）：手机默认竖的 3:4，电脑默认横的 16:9，取景模式底下能换（9:16 / 3:4 / 1:1 / 4:3 / 16:9），两边各记各的（cfg.shot.phone / pc）。
// 真正画图的是 main.js 的 capture(框)：只画框里那一块，直接画成照片的尺寸（长边电脑 4096、手机 2560），雪花和灯珠的大小、景深、天空都按整个画面换算，和屏幕上一样。
// 预览开着时场景定在拍的那一刻（主循环不走）。
export const SHOTS = [["9:16", 9 / 16], ["3:4", 3 / 4], ["1:1", 1], ["4:3", 4 / 3], ["16:9", 16 / 9]];
const PAD = 16, BAR = 112;      // 取景框离画面边多远、底下留给按钮的高度（CSS 像素）

export const SNAP_CSS = `
.xm-root .xm-flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:20}
.xm-root .xm-flash.go{animation:xmFlash .5s ease-out}
@keyframes xmFlash{0%{opacity:.9}100%{opacity:0}}
.xm-root .xm-vf{position:absolute;inset:0;pointer-events:none;display:none;z-index:6}
.xm-root.cam .xm-vf{display:block}
.xm-root.cam .xm-ui,.xm-root.cam .xm-status,.xm-root.cam .xm-stick,.xm-root.cam .xm-tags{display:none!important}
.xm-root .xm-vf .frame{position:absolute;outline:1px solid rgba(255,255,255,.35)}
.xm-root .xm-vf .shade{position:absolute;background:rgba(0,0,0,.45)}
.xm-root .xm-vf .frame i{position:absolute;width:18px;height:18px;border:0 solid rgba(255,255,255,.95)}
.xm-root .xm-vf .frame i:nth-child(1){left:-2px;top:-2px;border-left-width:3px;border-top-width:3px}
.xm-root .xm-vf .frame i:nth-child(2){right:-2px;top:-2px;border-right-width:3px;border-top-width:3px}
.xm-root .xm-vf .frame i:nth-child(3){left:-2px;bottom:-2px;border-left-width:3px;border-bottom-width:3px}
.xm-root .xm-vf .frame i:nth-child(4){right:-2px;bottom:-2px;border-right-width:3px;border-bottom-width:3px}
.xm-root .xm-vf .bar{position:absolute;left:0;right:0;bottom:10px;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:auto}
.xm-root .xm-vf .asp{display:flex;gap:5px}
.xm-root .xm-vf .asp button{padding:3px 9px}
.xm-root .xm-vf .asp button.on,.xm-root .xm-shot .row button.on{background:rgba(196,140,40,.7);border-color:rgba(255,220,150,.8)}
.xm-root .xm-vf .ctl{display:flex;align-items:center;gap:26px}
.xm-root .xm-vf .ctl button.x{width:40px;height:40px;padding:0;border-radius:50%;font-size:15px}
.xm-root .xm-vf .ctl .sp{width:40px}
.xm-root .xm-vf .shut{width:60px;height:60px;padding:0;border-radius:50%;background:rgba(255,255,255,.18);border:3px solid #fff;display:flex;align-items:center;justify-content:center}
.xm-root .xm-vf .shut::after{content:"";width:46px;height:46px;border-radius:50%;background:#fff;transition:transform .12s}
.xm-root .xm-vf .shut:active::after{transform:scale(.88)}
.xm-root .xm-shot{position:absolute;inset:0;z-index:21;display:none;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:rgba(4,6,16,.74);padding:16px;box-sizing:border-box;container-type:size}
.xm-root .xm-shot.show{display:flex}
.xm-root .xm-shot .pic{position:relative;background:#fbf8f0;padding:8px;border-radius:4px;box-shadow:0 10px 40px rgba(0,0,0,.6);transform:rotate(-1.2deg);animation:xmPop .35s ease-out;display:flex;max-width:100%;min-height:0}
@keyframes xmPop{0%{transform:scale(.86) rotate(-4deg);opacity:0}100%{transform:rotate(-1.2deg);opacity:1}}
.xm-root .xm-shot img{display:block;max-width:calc(100vw - 60px);max-height:calc(100vh - 200px);max-width:calc(100cqw - 40px);max-height:calc(100cqh - 120px);object-fit:contain;background:#000}
.xm-root .xm-shot img:not([src]){width:240px;height:180px}
.xm-root .xm-shot .busy{position:absolute;inset:8px;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.45);color:#f4ead2;font-size:13px}
.xm-root .xm-shot.busy .busy{display:flex}
.xm-root .xm-shot .row{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;align-items:center}
.xm-root .xm-shot .row button.main{background:rgba(196,140,40,.85);border-color:rgba(255,220,150,.9);color:#fff;padding:6px 16px;font-size:13px}
.xm-root .xm-shot .tip{color:#b8b09c;font-size:12px}`;

// 咔嚓：两下很短的噪声（带通滤波：先高后低），像快门一开一合
function shutterSound(A) {
  try {
    if (!A) return; if (A.state === "suspended") A.resume();
    const t = A.currentTime;
    for (const [dt, f, gv] of [[0, 2600, 0.32], [0.075, 1300, 0.24]]) {
      const n = A.createBufferSource(), len = Math.round(A.sampleRate * 0.045), b = A.createBuffer(1, len, A.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      n.buffer = b; const bp = A.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = f; bp.Q.value = 1.1;
      const g = A.createGain(); g.gain.value = gv; n.connect(bp); bp.connect(g); g.connect(A.destination); n.start(t + dt);
    }
  } catch (e) {}
}

// root：整个场景（预览盖住画面和面板）；stage：画面那一块（取景框、闪光盖在它上面）
// capture({ x0, x1, y0, y1 }：框在画面里的位置，0..1，y 从上往下) → 2D 画布；freeze(bool) 定住 / 接着动
// onCam(on, 框)：进 / 出取景模式；onRect(旧框, 新框)：框变了（换画幅、窗口变了）—— main.js 用它们调镜头远近，让框里正好装下原来画面上下那一段
export function makeSnap(root, stage, env, { capture, freeze, cfg, saveCfg, coarse, onCam = () => {}, onRect = () => {} }) {
  const flash = document.createElement("div"); flash.className = "xm-flash";
  const vf = document.createElement("div"); vf.className = "xm-vf";
  // 框外压暗用四条暗块（一圈超大的 box-shadow 在有的浏览器里画不出来）
  vf.innerHTML = `<div class="shade"></div><div class="shade"></div><div class="shade"></div><div class="shade"></div><div class="frame"><i></i><i></i><i></i><i></i></div><div class="bar"><div class="asp"></div><div class="ctl"><button class="x" title="退出拍照（Esc）">✕</button><button class="shut" title="拍（空格）"></button><span class="sp"></span></div></div>`;
  stage.append(vf, flash);
  const box = document.createElement("div"); box.className = "xm-shot";
  box.innerHTML = `<div class="pic"><img alt="圣诞雪夜"><div class="busy">冲洗中…</div></div><div class="row"></div><div class="tip"></div>`;
  root.append(box);
  const shades = [...vf.querySelectorAll(".shade")], frame = vf.querySelector(".frame"), img = box.querySelector("img"), row = box.querySelector(".row"), tip = box.querySelector(".tip");
  const key = coarse ? "phone" : "pc", st = { cam: false, open: false, url: null, blob: null, rect: null };
  const curAsp = () => { const v = cfg.shot && cfg.shot[key]; return SHOTS.some((s) => s[0] === v) ? v : coarse ? "3:4" : "16:9"; };
  // ---- 取景框 ----
  const aspBtns = SHOTS.map(([k]) => { const b = document.createElement("button"); b.textContent = k; env.on(b, "click", () => { cfg.shot = { ...(cfg.shot || {}), [key]: k }; saveCfg(cfg); layout(); }); vf.querySelector(".asp").append(b); return [k, b]; });
  // 框尽量大：左右上各留 PAD，底下留出按钮；按画幅放进去、居中
  function layout() {
    const k = curAsp(), a = SHOTS.find((s) => s[0] === k)[1], W = stage.clientWidth, H = stage.clientHeight, aw = Math.max(40, W - PAD * 2), ah = Math.max(40, H - PAD - BAR);
    const w = aw / ah > a ? ah * a : aw, h = w / a, x = (W - w) / 2, y = PAD + (ah - h) / 2;
    Object.assign(frame.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
    const px = (v) => v + "px", R = [[0, 0, W, y], [0, y + h, W, H - y - h], [0, y, x, h], [x + w, y, W - x - w, h]];      // 上、下、左、右
    R.forEach(([l, t, ww, hh], i) => Object.assign(shades[i].style, { left: px(l), top: px(t), width: px(Math.max(0, ww)), height: px(Math.max(0, hh)) }));
    const old = st.rect; st.rect = { x0: x / W, x1: (x + w) / W, y0: y / H, y1: (y + h) / H, a };      // a：画幅的长宽比（照片按它定尺寸，量出来的框有取整误差）
    if (st.cam && old && Math.abs((old.y1 - old.y0) - (st.rect.y1 - st.rect.y0)) > 1e-4) onRect(old, st.rect);
    for (const [kk, b] of aspBtns) b.classList.toggle("on", kk === k);
  }
  env.on(window, "resize", () => { if (st.cam) layout(); });
  const [xBtn, shutBtn] = vf.querySelectorAll(".ctl button");
  env.on(xBtn, "click", () => exit()); env.on(shutBtn, "click", () => shoot());
  // ---- 预览 ----
  const mk = (t, fn, cls) => { const b = document.createElement("button"); b.textContent = t; if (cls) b.className = cls; env.on(b, "click", fn); row.append(b); return b; };
  const canShare = (f) => { try { return !!(navigator.canShare && navigator.canShare({ files: [f] })); } catch (e) { return false; } };
  const fileName = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `圣诞雪夜-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.jpg`; };
  mk("保存图片", () => { if (!st.blob) return; const a = document.createElement("a"); a.href = st.url; a.download = fileName(); document.body.append(a); a.click(); a.remove(); }, "main");
  // 分享：手机上能直接存到相册 / 发给别人（Web Share 带文件）；不支持的浏览器不显示
  const shareBtn = mk("分享", async () => { if (!st.blob) return; try { await navigator.share({ files: [new File([st.blob], fileName(), { type: "image/jpeg" })], title: "圣诞雪夜" }); } catch (e) {} });
  mk("再拍一张", () => closeCard());
  mk("完成", () => { closeCard(); exit(); });
  let ac = null; const audio = () => { try { return ac || (ac = new (window.AudioContext || window.webkitAudioContext)()); } catch (e) { return null; } };
  env.addCleanup(() => { if (ac) ac.close(); if (st.url) URL.revokeObjectURL(st.url); });

  function enter() { if (st.cam) return; st.rect = null; layout(); st.cam = true; root.classList.add("cam"); onCam(true, st.rect); }
  function exit() { if (!st.cam) return; closeCard(); st.cam = false; root.classList.remove("cam"); onCam(false, st.rect); }
  function shoot() {
    if (!st.cam || st.open) return; layout(); const rect = { ...st.rect };
    st.open = true; freeze(true); shutterSound(audio());
    flash.classList.remove("go"); void flash.offsetWidth; flash.classList.add("go");
    if (st.url) { URL.revokeObjectURL(st.url); st.url = null; st.blob = null; } img.removeAttribute("src"); tip.textContent = ""; shareBtn.style.display = "none";
    box.classList.add("show", "busy");
    env.timeout(() => {      // 先让闪光、“冲洗中”显示出来再画（画一张高清的要几十到几百毫秒）
      if (!st.open) return; let cv = null;
      try { cv = capture(rect); } catch (e) { console.warn("拍照失败", e); }
      if (!cv) { box.classList.remove("busy"); tip.textContent = "这张没拍成，再试一次"; return; }
      cv.toBlob((blob) => {
        box.classList.remove("busy"); if (!blob || !st.open) return;
        st.blob = blob; st.url = URL.createObjectURL(blob); img.src = st.url;
        shareBtn.style.display = canShare(new File([blob], "x.jpg", { type: "image/jpeg" })) ? "" : "none";
        tip.textContent = `${cv.width} × ${cv.height}` + (coarse ? " · 长按图片也能存到相册" : "");
      }, "image/jpeg", 0.95);
    }, 40);
  }
  function closeCard() { if (!st.open) return; st.open = false; box.classList.remove("show", "busy"); freeze(false); }
  env.on(box, "pointerdown", (e) => { if (e.target === box) closeCard(); });      // 点卡片外面的暗处 = 再拍一张
  env.on(window, "keydown", (e) => {
    if (!st.cam || e.repeat) return;
    if (e.code === "Escape") { if (st.open) closeCard(); else exit(); e.preventDefault(); }
    else if ((e.code === "Space" || e.code === "Enter") && !st.open && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) { shoot(); e.preventDefault(); }
  });
  return { enter, exit, toggle: () => (st.cam ? exit() : enter()), shoot, get cam() { return st.cam; }, get open() { return st.open; }, get rect() { return st.rect; } };
}
