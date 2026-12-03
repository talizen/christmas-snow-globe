// 树上的照片（拍立得）：面板里上传（只存在这台设备的 localStorage，不上传），拖到树上松手就“卡”进针叶里 ——
// 先在落点外面一点悬着（拖的时候就能看到挂在哪儿），松手往里一插、回弹两下、歪一点，那一处的枝子抖下几片雪。树上的照片能拖着换地方，拖出树外就取下来。
// 每张照片一套自己的小贴图（世界材质：吃场景的灯光、月光阴影、冰面倒影；白相纸 + 照片，带一点点自发光，夜里也认得出脸），
// 不进图集（图集开场就定了）。照片按 80×80 像素存（中间裁成正方形），相纸 90×104。
import * as THREE from "three";
import { hash2 } from "./hd/lib.js";
import { Surf, Atlas } from "./hd/tex.js";
import { Geo, worldMaterial } from "./hd/scene.js";
import { photoData, MAX_PHOTOS } from "./config.js";

const PX = 80, FW = 90, FH = 104, BORDER = 5, CW = 0.42, CH = CW * FH / FW, DEPTH = 0.012;

// 一张图片文件 → 正方形 80×80 的 JPEG（data URL）
export async function photoFromFile(file) {
  const bmp = await createImageBitmap(file), s = Math.min(bmp.width, bmp.height), cv = document.createElement("canvas"); cv.width = cv.height = PX * 2;
  const x = cv.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, PX * 2, PX * 2);
  const c2 = document.createElement("canvas"); c2.width = c2.height = PX; c2.getContext("2d").drawImage(cv, 0, 0, PX, PX);      // 先画到两倍大再缩：缩得平滑
  return c2.toDataURL("image/jpeg", 0.88);
}
const loadImg = (src) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });

export function makePhotos(world, cfg, fx, opts = {}) {
  const { TREE, U, scene } = world, envR = world.lvl.envR, tiers = TREE.tiers, treeR = (y) => envR(tiers, y);
  // 照片贴着的那一层：各层伞下沿枝尖连成的外轮廓往里一点（真实轮廓在两层伞之间是凹进去的，挂在凹处会被上一层的伞边整个盖住）
  const surfR = (y) => Math.max(treeR(y), 2.3 - 0.44 * (y - 0.52) - 0.16);
  const items = new Map(), grp = new THREE.Group(); scene.add(grp);
  // 一张拍立得：相纸（白、粗糙、四周压暗一点）+ 照片（光滑一点，略带自发光）；背面是相纸背面
  async function build(p) {
    const url = photoData.get(p.id) || p.url; if (!url) return null;
    const im = await loadImg(url), cv = document.createElement("canvas"); cv.width = cv.height = PX; const x = cv.getContext("2d"); x.drawImage(im, 0, 0, PX, PX); const px = x.getImageData(0, 0, PX, PX).data;
    const S = new Surf(FW, FH, [242, 238, 228], 0.92), back = new Surf(FW, 8, [230, 226, 216], 0.95);
    S.each(0, 0, FW, FH, (i, j, n) => { const g = hash2(i, j, 7801), e = Math.min(i, j, FW - 1 - i, FH - 1 - j); const k = (0.96 + g * 0.05) * (e < 1 ? 0.86 : 1); S.c[n * 3] *= k; S.c[n * 3 + 1] *= k; S.c[n * 3 + 2] *= k; });
    for (let j = 0; j < PX; j++) for (let i = 0; i < PX; i++) { const o = (j * PX + i) * 4, c = [px[o], px[o + 1], px[o + 2]]; S.px(BORDER + i, BORDER + j, c, { ro: 0.35, h: -0.3, e: c.map((v) => v * 0.16) }); }
    S.frame(BORDER - 1, BORDER - 1, PX + 2, PX + 2, null, { k: 0.88, h: -0.2 });
    const at = new Atlas(FW + 4, FH + 4 + 12), r = at.add(S, 0.4), rb = at.add(back, 0.4), tex = at.textures({ pixelStable: true }), mat = worldMaterial(U, tex, false);
    const g = new Geo(at), w = CW / 2;
    g.box(-w, w, -CH * 0.25, CH * 0.75, -DEPTH / 2, DEPTH / 2, { s: r, n: rb, all: rb, top: rb, bottom: rb }, {});
    const mesh = new THREE.Mesh(g.build(), mat); mesh.castShadow = true; mesh.frustumCulled = false; mesh.visible = false; grp.add(mesh);
    return { mesh, mat, tex };
  }
  // 树上 (绕树角度, 高度) 那一处：位置（插进针叶里多深 = sink）、朝向（朝外、跟着树的斜度往上仰一点）、歪一点（roll）
  const Q = new THREE.Quaternion(), M = new THREE.Matrix4(), vx = new THREE.Vector3(), vy = new THREE.Vector3(), vz = new THREE.Vector3();
  function pose(it, a, y, sink, roll, wob = 0) {
    const r = Math.max(0.15, surfR(y) + 0.03 - sink), n = vz.set(Math.sin(a), 0.38, Math.cos(a)).normalize();
    vx.set(Math.cos(a), 0, -Math.sin(a)); vy.crossVectors(n, vx).normalize(); M.makeBasis(vx, vy, n); Q.setFromRotationMatrix(M);
    it.mesh.quaternion.copy(Q); it.mesh.rotateZ(roll + wob); it.mesh.rotateX(-wob * 0.6);
    it.mesh.position.set(TREE.x + Math.sin(a) * r, y, TREE.z + Math.cos(a) * r);
  }
  const st = { drag: null };
  // ---- 运行时 ----
  async function add(p) { if (items.has(p.id)) return items.get(p.id); const it = { p, mesh: null, t: 9, anim: null, pending: true }; items.set(p.id, it);
    const b = await build(p); if (!b) { items.delete(p.id); return null; } Object.assign(it, b); it.pending = false; place(it); return it; }
  function place(it) { const p = it.p; if (!it.mesh) return; const hung = p.a !== null && p.a !== undefined; it.mesh.visible = hung || st.drag?.it === it; if (hung) pose(it, p.a, p.y, 0.06, p.roll || 0); }
  function remove(id) { const it = items.get(id); if (it && it.mesh) { grp.remove(it.mesh); it.mesh.geometry.dispose(); it.mat.dispose(); for (const k in it.tex) it.tex[k]?.dispose?.(); } items.delete(id); }
  // 卡进去：从外面 0.2 格一插到底（0.06 格深），回弹两下；歪的角度晃两下停住；那一处抖下雪
  function stick(it, a, y) {
    it.p.a = a; it.p.y = y; it.p.roll = (Math.random() - 0.5) * 0.5; it.anim = { t: 0 };
    const sp = [TREE.x + Math.sin(a) * (surfR(y) + 0.05), y + 0.05, TREE.z + Math.cos(a) * (surfR(y) + 0.05)];
    fx.conf.emit(sp, 14, { cols: [[0.85, 0.9, 1.0], [0.7, 0.76, 0.9]], spd: 0.45, up: 0.4, life: 2.2, size: 0.9, jit: 0.15, ground: TREE.bedY + 0.02 });
    fx.spark.emit(sp, 6, { cols: [[2.4, 2.2, 1.6]], spd: 0.35, up: 0.5, life: 0.7, size: 1, kind: 1, ground: -9 });
  }
  function update(dt) {
    for (const it of items.values()) {
      if (!it.mesh) continue;
      if (st.drag && st.drag.it === it) { const h = st.drag.hit; it.mesh.visible = !!h; if (h) pose(it, h[0], h[1], -0.16 - Math.sin(performance.now() / 180) * 0.01, 0); continue; }
      if (it.anim) { const A = it.anim; A.t += dt; const u = A.t;
        const push = u < 0.12 ? -0.14 + 0.2 * (u / 0.12) * (u / 0.12) : 0.06 + Math.sin((u - 0.12) * 26) * Math.exp(-(u - 0.12) * 8) * 0.03, wob = Math.sin(u * 18) * Math.exp(-u * 5) * 0.18;
        pose(it, it.p.a, it.p.y, push, it.p.roll, wob); it.mesh.visible = true; if (u > 1.2) { it.anim = null; place(it); } }
    }
  }
  // 射线 → 树的外轮廓第一次碰上的地方 [绕树角度, 高度]
  function treeHit(ray) {
    const o = ray.origin, d = ray.direction, c = new THREE.Vector3(TREE.x, 3, TREE.z), t0 = Math.max(0, c.clone().sub(o).dot(d) - 6);
    for (let s = 0; s < 600; s++) { const t = t0 + s * 0.02, x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t; if (y < 0.75 || y > 5.6) continue; if (Math.hypot(x - TREE.x, z - TREE.z) < treeR(y) + 0.02) return [Math.atan2(x - TREE.x, z - TREE.z), y]; }
    return null;
  }
  // 射线 → 点中了树上哪张照片
  function pick(ray) { let best = null, bd = 1e9; const inv = new THREE.Matrix4(), r = new THREE.Ray(), box = new THREE.Box3(new THREE.Vector3(-CW / 2, -CH * 0.25, -0.03), new THREE.Vector3(CW / 2, CH * 0.75, 0.03)), hit = new THREE.Vector3();
    for (const it of items.values()) { if (!it.mesh || !it.mesh.visible || it.p.a === null || it.p.a === undefined) continue; it.mesh.updateMatrixWorld(true); inv.copy(it.mesh.matrixWorld).invert(); r.copy(ray).applyMatrix4(inv);
      if (r.intersectBox(box, hit)) { const d = hit.applyMatrix4(it.mesh.matrixWorld).distanceTo(ray.origin); if (d < bd) { bd = d; best = it; } } }
    return best; }
  // 拖：begin(照片) → move(射线或 null：不在画面上) → end()：落在树上就卡进去，落在别处就取下来
  function begin(id) { const it = items.get(id); if (!it) return false; st.drag = { it, hit: null, was: [it.p.a, it.p.y] }; it.anim = null; return true; }
  function move(ray) { if (!st.drag) return; st.drag.hit = ray ? treeHit(ray) : null; }
  function end() { const d = st.drag; if (!d) return null; st.drag = null; const it = d.it;
    if (d.hit) stick(it, d.hit[0], d.hit[1]); else { it.p.a = null; it.p.y = null; it.mesh && (it.mesh.visible = false); }
    return !!d.hit; }
  // 设置里的照片清单变了（上传、删掉、开场读存档）：建 / 删
  function sync() { const ids = new Set(cfg.photos.map((p) => p.id)); for (const id of [...items.keys()]) if (!ids.has(id)) remove(id); for (const p of cfg.photos) { const it = items.get(p.id); if (it) { it.p = p; place(it); } else add(p); } }
  async function upload(files) {
    for (const f of files) { if (cfg.photos.length >= MAX_PHOTOS) break; if (!/^image\//.test(f.type)) continue;
      try { const url = await photoFromFile(f), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ok = photoData.set(id, url), p = { id, a: null, y: null, roll: 0 };
        if (!ok) p.url = url;      // 存不下（隐私模式 / 满了）：这次打开先用着，下次就没了
        cfg.photos.push(p); await add(p); } catch (e) { console.warn("照片读不了", e); } }
    opts.onChange && opts.onChange();
  }
  function del(id) { cfg.photos = cfg.photos.filter((p) => p.id !== id); photoData.del(id); remove(id); opts.onChange && opts.onChange(); }
  const url = (id) => photoData.get(id) || cfg.photos.find((p) => p.id === id)?.url || null;
  // 入场动画：树上的照片先藏着，按从下往上一张张卡进去（同一个“插进针叶、回弹、抖雪”）
  let introList = null;
  function introShow(u) {
    if (u <= 0) { introList = [...items.values()].filter((it) => it.mesh && it.p.a !== null && it.p.a !== undefined).sort((a, b) => a.p.y - b.p.y); for (const it of introList) { it.mesh.visible = false; it.anim = null; it.introDone = false; } return; }
    if (!introList) return; const n = introList.length;
    introList.forEach((it, k) => { const u0 = n > 1 ? k / n * 0.8 : 0; if (!it.introDone && u >= u0) { it.introDone = true; const r = it.p.roll; stick(it, it.p.a, it.p.y); it.p.roll = r; } });
    if (u >= 1) { for (const it of introList) if (!it.introDone) place(it); introList = null; }
  }
  sync();
  return { introShow, group: grp, update, pick, begin, move, end, sync, upload, del, url, hitNow: () => !!(st.drag && st.drag.hit), get dragging() { return !!st.drag; } };
}
