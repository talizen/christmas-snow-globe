// 右边的面板（窄屏 / 竖屏时在画面下面）：礼物、人物、霓虹灯牌、照片、场景。
// buildPanel(容器, cfg, api)：控件直接读写 cfg，改了就调 api.changed(哪一块)；refresh() 按 cfg 重画控件的状态（场景里改了东西，比如键盘换了彩灯，面板跟着变）。
import { LOOK_OPTS, SWATCH, NEON_COLS, NEON_FONTS, EGGS, ACTS, MAX_GIFTS, MAX_PHOTOS } from "./config.js";

export const PANEL_CSS = `
.xm-root .xm-panel{flex:none;width:304px;min-height:0;align-self:stretch;overflow-y:auto;overscroll-behavior:contain;background:linear-gradient(#0d1224,#0a0e1c);border-left:1px solid rgba(244,234,210,.12);color:#e9e2cf;font-size:13px;scrollbar-width:thin;scrollbar-color:rgba(244,234,210,.2) transparent}
.xm-root.pfold .xm-panel{display:none}
.xm-root.narrow{flex-direction:column}      /* 站点的容器（.demo-stage）自己设了 align-items:center：.xm-root 上要显式写 stretch，不然面板按内容撑高、画面被挤成 0 高 */
.xm-root.narrow .xm-panel{width:auto;height:44%;border-left:0;border-top:1px solid rgba(244,234,210,.14)}
.xm-panel .xp-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;padding:12px 14px 10px;background:#0d1224;border-bottom:1px solid rgba(244,234,210,.08)}
.xm-panel .xp-title{flex:1;font-size:15px;font-weight:600;letter-spacing:.5px;color:#f6e7c1}
.xm-panel .xp-sec{border-bottom:1px solid rgba(244,234,210,.07)}
.xm-panel .xp-sh{display:flex;align-items:center;gap:8px;padding:11px 14px;cursor:pointer;font-weight:600;color:#f1e6cc}
.xm-panel .xp-sh:hover{background:rgba(255,255,255,.03)}
.xm-panel .xp-sh .xp-ic{width:20px;text-align:center}
.xm-panel .xp-sh .xp-chev{margin-left:auto;opacity:.5;transition:transform .2s}
.xm-panel .xp-sec.shut .xp-chev{transform:rotate(-90deg)}
.xm-panel .xp-sec.shut .xp-body{display:none}
.xm-panel .xp-body{padding:2px 14px 14px;display:flex;flex-direction:column;gap:10px}
.xm-panel .xp-row{display:flex;align-items:center;gap:10px;min-height:26px}
.xm-panel .xp-row>.xp-l{flex:none;width:52px;color:#b9b2a2;font-size:12px}
.xm-panel .xp-row>.xp-c{flex:1;min-width:0;display:flex;flex-wrap:wrap;gap:5px;align-items:center}
.xm-panel .xp-note{font-size:12px;line-height:1.55;color:#958e80}
.xm-panel button.xp-chip,.xm-panel button.xp-btn{font:12px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#e9e2cf;background:rgba(255,255,255,.05);border:1px solid rgba(244,234,210,.16);border-radius:13px;padding:4px 10px;cursor:pointer;backdrop-filter:none}
.xm-panel button.xp-chip:hover,.xm-panel button.xp-btn:hover{background:rgba(255,255,255,.1)}
.xm-panel button.xp-chip.on{background:rgba(196,140,40,.5);border-color:rgba(255,220,150,.7);color:#fff8e6}
.xm-panel button.xp-btn.main{background:rgba(196,140,40,.32);border-color:rgba(255,220,150,.45)}
.xm-panel .xp-sw{width:20px;height:20px;border-radius:50%;border:2px solid rgba(255,255,255,.18);cursor:pointer;padding:0;box-sizing:border-box}
.xm-panel .xp-sw.on{border-color:#fff3d0;box-shadow:0 0 0 2px rgba(255,210,120,.5)}
.xm-panel input[type=color]{width:22px;height:22px;border:0;padding:0;background:none;cursor:pointer}
.xm-panel input[type=range]{flex:1;accent-color:#d6a443;min-width:0}
.xm-panel .xp-val{width:26px;text-align:right;font-variant-numeric:tabular-nums;color:#f1e6cc}
.xm-panel input[type=text]{flex:1;min-width:0;font:13px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#fff6e0;background:rgba(255,255,255,.06);border:1px solid rgba(244,234,210,.18);border-radius:8px;padding:6px 9px;outline:none}
.xm-panel input[type=text]:focus{border-color:rgba(255,210,120,.6)}
.xm-panel .xp-tabs{display:flex;gap:6px}
.xm-panel .xp-photos{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}
.xm-panel .xp-ph{position:relative;aspect-ratio:.84;background:#f4f1ea;border-radius:3px;padding:3px 3px 9px;box-sizing:border-box;cursor:grab;touch-action:none;box-shadow:0 2px 6px rgba(0,0,0,.4)}
.xm-panel .xp-ph img{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none;border-radius:1px}
.xm-panel .xp-ph.hung{opacity:.45}
.xm-panel .xp-ph .xp-x{position:absolute;right:-6px;top:-6px;width:17px;height:17px;border-radius:50%;background:#2a2f44;color:#fff;font-size:11px;line-height:17px;text-align:center;cursor:pointer;border:1px solid rgba(255,255,255,.25)}
.xm-panel .xp-add{aspect-ratio:.84;border:1.5px dashed rgba(244,234,210,.3);border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:22px;color:rgba(244,234,210,.6);cursor:pointer}
.xm-panel .xp-add:hover{border-color:rgba(255,210,120,.7);color:#ffd88a}
.xm-panel .xp-dis{opacity:.4;pointer-events:none}
.xm-root .xp-ghost{position:fixed;z-index:50;width:52px;aspect-ratio:.84;background:#f4f1ea;padding:3px 3px 9px;box-sizing:border-box;border-radius:3px;pointer-events:none;box-shadow:0 6px 18px rgba(0,0,0,.55);transform:translate(-50%,-60%) rotate(-6deg)}
.xm-root .xp-ghost img{width:100%;height:100%;object-fit:cover;display:block}`;

const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const unhex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1);

export function buildPanel(host, cfg, api) {
  const ups = [];      // refresh() 时挨个调：按 cfg 更新控件
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  host.innerHTML = "";
  const head = el("div", "xp-head"); head.append(el("div", "xp-title", "🎄 布置你的圣诞"));
  const fold = el("button", "xp-btn", "收起 ›"); fold.title = "收起面板（画面铺满）"; fold.onclick = () => api.fold(true); head.append(fold);
  host.append(head);
  const shut = (() => { try { return JSON.parse(localStorage.getItem("xmas.shut") || "{}"); } catch (e) { return {}; } })();
  const section = (id, ic, title, open = true) => {
    const s = el("div", "xp-sec"), h = el("div", "xp-sh", `<span class="xp-ic">${ic}</span>${title}<span class="xp-chev">▾</span>`), b = el("div", "xp-body");
    if (shut[id] ?? !open) s.classList.add("shut");
    h.onclick = () => { s.classList.toggle("shut"); shut[id] = s.classList.contains("shut"); try { localStorage.setItem("xmas.shut", JSON.stringify(shut)); } catch (e) {} };
    s.append(h, b); host.append(s); return b;
  };
  const row = (b, label) => { const r = el("div", "xp-row"), c = el("div", "xp-c"); r.append(el("div", "xp-l", label), c); b.append(r); return c; };
  const note = (b, t) => { const n = el("div", "xp-note", t); b.append(n); return n; };
  const chips = (c, opts, get, set) => { const bs = opts.map(([v, t]) => { const x = el("button", "xp-chip", t); x.onclick = () => { set(v); refresh(); }; c.append(x); return [v, x]; });
    ups.push(() => { const g = get(); for (const [v, x] of bs) x.classList.toggle("on", v === g); }); };
  const swatches = (c, cols, get, set) => {
    const bs = cols.map((col) => { const x = el("button", "xp-sw"); x.style.background = hex(col); x.onclick = () => { set(col.slice()); refresh(); }; c.append(x); return [col, x]; });
    const pick = el("input"); pick.type = "color"; pick.title = "自己挑颜色"; pick.oninput = () => { set(unhex(pick.value)); for (const [, x] of bs) x.classList.remove("on"); }; c.append(pick);
    ups.push(() => { const g = get(); let hit = false; for (const [col, x] of bs) { const on = same(col, g); x.classList.toggle("on", on); hit ||= on; } if (document.activeElement !== pick) pick.value = hex(g); }); };
  const slider = (c, min, max, step, get, set) => { const r = el("input"); r.type = "range"; r.min = min; r.max = max; r.step = step; const v = el("span", "xp-val"); r.oninput = () => { set(+r.value); v.textContent = r.value; }; c.append(r, v); ups.push(() => { r.value = get(); v.textContent = get(); }); };
  const text = (c, ph, max, get, set) => { const t = el("input"); t.type = "text"; t.placeholder = ph; t.maxLength = max; t.oninput = () => set(t.value); t.onkeydown = (e) => e.stopPropagation(); c.append(t); ups.push(() => { if (document.activeElement !== t) t.value = get(); }); return t; };
  const btn = (c, t, fn, main) => { const x = el("button", "xp-btn" + (main ? " main" : ""), t); x.onclick = fn; c.append(x); return x; };
  const toggle = (c, get, set, on = "开", off = "关") => chips(c, [[true, on], [false, off]], get, set);

  // ---- 礼物 ----
  { const b = section("gifts", "🎁", "礼物");
    slider(row(b, "数量"), 0, MAX_GIFTS, 1, () => cfg.gifts.n, (v) => { cfg.gifts.n = v; api.changed("gifts"); });
    chips(row(b, "彩蛋"), EGGS, () => cfg.gifts.egg, (v) => { cfg.gifts.egg = v; api.changed("egg"); });
    text(row(b, "祝福语"), "拆开时弹出来的一句话（可不填）", 40, () => cfg.gifts.note, (v) => { cfg.gifts.note = v; api.changed("egg"); });
    const c = row(b, ""); btn(c, "全部拆开", () => api.openAll(), true); btn(c, "全部包好", () => api.wrapAll());
    note(b, "点树下的礼物就能拆开；拆开的再点一下，重新包好。"); }

  // ---- 人物 ----
  { const b = section("people", "🧣", "人物");
    toggle(row(b, "人数"), () => cfg.two, (v) => { cfg.two = v; if (!v) { cfg.edit = 0; cfg.ctrl = 0; } api.changed("two"); }, "两个人", "一个人");
    const acts = row(b, "动作"); chips(acts, ACTS, () => cfg.act, (v) => { cfg.act = v; api.changed("act"); });
    const ctrl = row(b, "操控"); chips(ctrl, [[0, "小人 1"], [1, "小人 2"]], () => cfg.ctrl, (v) => { cfg.ctrl = v; api.changed("ctrl"); });
    const tabs = row(b, "装扮"); chips(tabs, [[0, "小人 1"], [1, "小人 2"]], () => cfg.edit, (v) => { cfg.edit = v; });
    ups.push(() => { for (const r of [acts, ctrl, tabs]) r.parentNode.classList.toggle("xp-dis", !cfg.two); });
    const L = () => cfg.people[cfg.edit], ch = () => api.changed("look" + cfg.edit);
    chips(row(b, "帽子"), LOOK_OPTS.hat, () => L().hat, (v) => { L().hat = v; ch(); });
    swatches(row(b, "帽子色"), SWATCH.wear, () => L().hatCol, (v) => { L().hatCol = v; ch(); });
    chips(row(b, "发型"), LOOK_OPTS.hair, () => L().hair, (v) => { L().hair = v; ch(); });
    swatches(row(b, "发色"), SWATCH.hair, () => L().hairCol, (v) => { L().hairCol = v; ch(); });
    swatches(row(b, "肤色"), SWATCH.skin, () => L().skin, (v) => { L().skin = v; ch(); });
    swatches(row(b, "围巾"), SWATCH.wear, () => L().scarf, (v) => { L().scarf = v; ch(); });
    swatches(row(b, "大衣"), SWATCH.wear, () => L().coat, (v) => { L().coat = v; ch(); });
    swatches(row(b, "手套"), SWATCH.wear, () => L().mitt, (v) => { L().mitt = v; ch(); });
    swatches(row(b, "裤子"), SWATCH.wear, () => L().pants, (v) => { L().pants = v; ch(); });
    swatches(row(b, "靴子"), SWATCH.wear, () => L().boot, (v) => { L().boot = v; ch(); });
    note(b, "WASD / 方向键走（Shift 跑），另一个人会跟着；手机上按住画面左下角的摇杆走。"); }

  // ---- 霓虹灯牌 ----
  { const b = section("neon", "💡", "霓虹灯牌");
    toggle(row(b, "灯牌"), () => cfg.neon.on, (v) => { cfg.neon.on = v; api.changed("neon"); }, "挂上", "不挂");
    text(row(b, "文字"), "Merry Christmas / 名字", 22, () => cfg.neon.text, (v) => { cfg.neon.text = v; api.changed("neonText"); });
    chips(row(b, "字体"), NEON_FONTS, () => cfg.neon.font, (v) => { cfg.neon.font = v; api.changed("neonText"); });
    const cc = row(b, "颜色"); { const bs = NEON_COLS.map(([v, t, c]) => { const x = el("button", "xp-sw"); x.title = t; const s = c.map((q) => Math.round(255 * Math.min(1, q * 0.8 + 0.2))); x.style.background = hex(s); x.style.boxShadow = `0 0 8px ${hex(s)}`; x.onclick = () => { cfg.neon.col = v; api.changed("neon"); refresh(); }; cc.append(x); return [v, x]; });
      ups.push(() => { for (const [v, x] of bs) x.classList.toggle("on", v === cfg.neon.col); }); }
    toggle(row(b, "闪烁"), () => cfg.neon.blink, (v) => { cfg.neon.blink = v; api.changed("neon"); });
    const c = row(b, ""); btn(c, "挂回原处", () => api.resetNeon());
    note(b, "灯牌直接挂在树上：按住字拖到树上任何地方，松手就卡在那儿；点一下会晃一晃。"); }

  // ---- 照片 ----
  { const b = section("photos", "📷", "照片");
    const grid = el("div", "xp-photos"); b.append(grid);
    const file = el("input"); file.type = "file"; file.accept = "image/*"; file.multiple = true; file.style.display = "none"; file.onchange = () => { if (file.files.length) api.upload([...file.files]); file.value = ""; }; b.append(file);
    const draw = () => {
      grid.innerHTML = "";
      for (const p of cfg.photos) {
        const d = el("div", "xp-ph" + (p.a !== null && p.a !== undefined ? " hung" : "")), im = el("img"); im.src = api.photoURL(p.id) || ""; d.append(im); d.title = "拖到树上";
        const x = el("div", "xp-x", "×"); x.title = "删掉"; x.onpointerdown = (e) => e.stopPropagation(); x.onclick = (e) => { e.stopPropagation(); api.removePhoto(p.id); }; d.append(x);
        d.onpointerdown = (e) => { e.preventDefault(); api.dragPhoto(p.id, e, im.src); };
        grid.append(d);
      }
      if (cfg.photos.length < MAX_PHOTOS) { const a = el("div", "xp-add", "＋"); a.title = "上传照片"; a.onclick = () => file.click(); grid.append(a); }
    };
    ups.push(draw);
    note(b, `最多 ${MAX_PHOTOS} 张（只存在这台设备的浏览器里，不上传）。拖到树上就卡进针叶里；树上的照片可以拖着换地方，拖出树外就取下来。`); }

  // ---- 场景 ----
  { const b = section("scene", "🌙", "场景", true);
    chips(row(b, "时间"), [["dusk", "傍晚"], ["night", "夜晚"]], () => cfg.scene.time, (v) => { cfg.scene.time = v; api.changed("scene"); });
    chips(row(b, "背景"), [[1, "全黑"], [0, "天空"], [2, "黑底星星"]], () => cfg.scene.bg, (v) => { cfg.scene.bg = v; api.changed("scene"); });
    toggle(row(b, "彩灯"), () => cfg.scene.lights > 0.5, (v) => { cfg.scene.lights = v ? 1 : 0; api.changed("scene"); });
    chips(row(b, "下雪"), [[0, "停"], [0.4, "小"], [1, "大"]], () => cfg.scene.snow, (v) => { cfg.scene.snow = v; api.changed("scene"); });
    toggle(row(b, "自转"), () => cfg.scene.spin, (v) => { cfg.scene.spin = v; api.changed("spin"); });
    chips(row(b, "清晰度"), [["eco", "省电"], ["std", "自动"], ["hi", "高清"]], () => cfg.scene.res, (v) => { cfg.scene.res = v; api.changed("res"); });
    const c = row(b, ""); btn(c, "📷 拍照", () => api.shot()); btn(c, "▶ 重播入场动画", () => api.intro()); }

  const refresh = () => { for (const u of ups) u(); };
  refresh();
  return { refresh };
}
