// 霓虹灯牌：一行霓虹管字（Merry Christmas / 名字，面板里改字、字体、颜色），直接挂在圣诞树上（卡在针叶上，和照片一样）：
//   没有钉子、没有绳子、没有底板。原来两个钩子 + 两串金珠（用户：两个球两个圈太啰嗦）→ 一颗钉子 + 一根绳吊着（钉子挪到树边上时，
//   字被树挡在外面，绳子从侧面看成了一道横杠，用户：不要横线，直接挂树上）。现实里没有牌子，霓虹管照样清清楚楚。
// 摆法：板面朝外、跟着树的斜度往上仰一点；中线离树轴多远按字的上下沿那一段树的外轮廓算（中间贴着枝尖，两头是平的、自然离开一点）。
//   按住字拖到树上任何地方：悬在外面一点跟着手走、横着快挪时下沿落在后面晃；松手往里一卡、回弹两下、抖下一点雪。
// 画法（字要清楚）：管子是不透明的（正常混合）：管芯近白、外圈饱和的颜色，后面的树透不过来——原来用加亮混合，粉色叠在亮绿的树上成了一片发白的雾，看不清字；
//   管子投在后面针叶上一道很淡的影子（往右下偏、虚）把字从树上分出来；外面再加一圈很淡的光晕（加亮）。
import * as THREE from "three";
import { NEON_COLS } from "./config.js";

const HS = 0.48;      // 贴图高（格）
const FRONT = 0.44;      // 默认机位看树的方向（绕树的角度）

// uBias：深度往镜头挪多少格（正交镜头，画面上的位置不动）。字贴着枝尖挂，往外支出来的彩球、枝尖比管子近，不挪的话会挡住字
const VS = /* glsl */`uniform float uBias; varying vec2 vUv; void main(){ vUv = uv; vec4 v = viewMatrix * modelMatrix * vec4(position, 1.); v.z += uBias; gl_Position = projectionMatrix * v; }`;
// 管子：贴图（sRGB）→ 线性 × 亮度；uOn 亮几成（闪烁、开灯），uRev 从左往右亮到哪儿（换字时一个字母一个字母地亮起来）；灭着的地方剩一点玻璃管的颜色
const TUBE_FS = /* glsl */`uniform sampler2D tT; uniform float uOn, uRev, uGain, uTime; uniform vec3 uCol; varying vec2 vUv;
void main(){ vec4 c = texture2D(tT, vUv); if (c.a < .12) discard;
  float on = uOn * smoothstep(uRev, uRev - .04, vUv.x) * (.96 + .04 * sin(uTime * 120.));
  vec3 glass = uCol * .06 + vec3(.025);      // 灭着的管子：一点点玻璃的颜色
  gl_FragColor = vec4(mix(glass, pow(c.rgb, vec3(2.2)) * uGain, on), c.a); }`;
const HALO_FS = /* glsl */`uniform sampler2D tH; uniform float uOn, uRev, uGain; uniform vec3 uCol; varying vec2 vUv;
void main(){ float a = texture2D(tH, vUv).a * uOn * smoothstep(uRev + .1, uRev - .2, vUv.x); gl_FragColor = vec4(uCol * a * uGain, 1.); }`;
// 影子：画布贴图（管子往右下偏、虚开的一道暗），正常混合压在后面的针叶上
const PLATE_FS = /* glsl */`uniform sampler2D tP; uniform float uOn; uniform vec3 uCol; varying vec2 vUv;
void main(){ vec4 c = texture2D(tP, vUv); if (c.a < .01) discard; gl_FragColor = vec4(vec3(0.), c.a); }`;

let fontsP = null;
const loadFonts = () => fontsP || (fontsP = import("./fonts.js").then(async ({ FONTS }) => {
  for (const k in FONTS) { const bin = Uint8Array.from(atob(FONTS[k]), (ch) => ch.charCodeAt(0)), f = new FontFace("xm-" + k, bin.buffer); await f.load(); document.fonts.add(f); }
}).catch((e) => console.warn("霓虹字体没加载上", e)));

export function makeNeon(world, cfg, fx) {
  const { TREE, U, scene } = world, envR = world.lvl.envR, tiers = TREE.tiers;
  const treeR = (y) => envR(tiers, y);
  const grp = new THREE.Group(); scene.add(grp);
  // ---- 贴图：字、光晕 ----
  const cvT = document.createElement("canvas"), cvH = document.createElement("canvas"), cvP = document.createElement("canvas");
  const tT = new THREE.CanvasTexture(cvT), tH = new THREE.CanvasTexture(cvH), tP = new THREE.CanvasTexture(cvP);
  for (const t of [tT, tP]) { t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; }
  tH.generateMipmaps = false; tH.minFilter = THREE.LinearFilter;
  const col = new THREE.Vector3(1, 0.2, 0.6);
  const uT = { tT: { value: tT }, uOn: { value: 1 }, uRev: { value: 2 }, uGain: { value: 1.7 }, uTime: U.uTime, uCol: { value: col }, uBias: { value: 0.3 } };
  const uH = { tH: { value: tH }, uOn: uT.uOn, uRev: uT.uRev, uGain: { value: 0.08 }, uCol: { value: col }, uBias: uT.uBias };
  const uP = { tP: { value: tP }, uOn: uT.uOn, uCol: { value: col }, uBias: { value: 0 } };      // 影子不挪：彩球挡着影子是对的
  const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide };
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: uP, vertexShader: VS, fragmentShader: PLATE_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  // 管子写深度：景深按深度决定虚多少，不写的话，伸出树外、背后是天的那几个字取到的是天的深度（最远），被虚成一大团粉色的光（用户发现过）
  const tube = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: uT, vertexShader: VS, fragmentShader: TUBE_FS, transparent: true, depthWrite: true, side: THREE.DoubleSide }));
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: uH, vertexShader: VS, fragmentShader: HALO_FS, ...add }));
  plate.renderOrder = 3; tube.renderOrder = 4; halo.renderOrder = 5;
  for (const m of [plate, tube, halo]) { m.frustumCulled = false; m.matrixAutoUpdate = false; grp.add(m); }

  let W = 1.6, H = HS, WC = 1.7, HC = 0.5, OX = 0, OY = -0.25, texOK = false;      // W × H = 字的外框（点选、摆放都按它）；WC × HC = 整张贴图；OX / OY = 贴图中心离外框上沿正中多远
  const st = { on: 0, flick: 0, nextFl: 4, rev: 2, revT: -1, drag: null };
  // ---- 画字 ----
  // 画布换了尺寸，显卡上的贴图要扔掉重建：three 的贴图一旦传上去尺寸就定了（texStorage），新画布只盖住旧图的一角，
  // 剩下的地方还留着上一次的字（用户：把 Merry Christmas 改成 Merry，后面还挂着几个旧字母）
  const resize = (cv, t, w, h) => { if (cv.width !== w || cv.height !== h) { t.dispose(); cv.width = w; cv.height = h; } };
  let drawN = 0;
  async function drawText() {
    const n = cfg.neon, text = (n.text || "").trim(), my = ++drawN;
    if (!text) { texOK = false; return; }
    await loadFonts();
    if (my !== drawN) return;      // 打字快的时候好几次重画排着队：只认最后一次
    const fam = `"xm-${n.font}", "Brush Script MT", cursive`, PX = 150, c = NEON_COLS.find((q) => q[0] === n.col) || NEON_COLS[0], rgb = c[2];
    const m = document.createElement("canvas").getContext("2d"); m.font = `${PX}px ${fam}`;
    const tw = Math.ceil(m.measureText(text).width), pad = Math.round(PX * 0.42), w = Math.min(4096, tw + pad * 2), h = Math.round(PX * 1.75), k = w < tw + pad * 2 ? w / (tw + pad * 2) : 1;
    const css = (r, g, b, a = 1) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`, hue = rgb.map((v) => 255 * Math.min(1, v)), core = rgb.map((v) => 255 * Math.min(1, 0.55 + v * 0.45));
    const cx = w / 2, cy = h * 0.53, TW = PX * k * 0.075;      // TW：管子描粗的那一圈（管子比字形粗一点，远看才是一根根实的管子）
    const setF = (q) => { q.font = `${PX * k}px ${fam}`; q.textAlign = "center"; q.textBaseline = "middle"; q.lineJoin = "round"; q.lineCap = "round"; };
    // 字的外框：实际字形的包围盒再宽出一圈管子
    const mt = (setF(m), m.font = `${PX * k}px ${fam}`, m.textAlign = "center", m.textBaseline = "middle", m.measureText(text));
    const bx0 = Math.max(0, cx - mt.actualBoundingBoxLeft - TW), bx1 = Math.min(w, cx + mt.actualBoundingBoxRight + TW), by0 = Math.max(0, cy - mt.actualBoundingBoxAscent - TW), by1 = Math.min(h, cy + mt.actualBoundingBoxDescent + TW);
    // 影子：管子投在后面针叶上（往右下偏、虚开），两层：贴着的一层深一点、外面一层很淡
    resize(cvP, tP, w, h); const p = cvP.getContext("2d"); p.clearRect(0, 0, w, h); setF(p);
    for (const [bl, a, ox, oy] of [[PX * 0.03, 0.55, 0.03, 0.05], [PX * 0.1, 0.25, 0.05, 0.08]]) { p.filter = `blur(${bl}px)`; p.fillStyle = p.strokeStyle = `rgba(0,0,0,${a})`; p.lineWidth = TW * 2; p.strokeText(text, cx + PX * ox, cy + PX * oy); p.fillText(text, cx + PX * ox, cy + PX * oy); }
    p.filter = "none"; tP.needsUpdate = true;
    // 管子：先描一圈颜色（比字形粗出 TW），再把字形本身填成近白的芯：一根根实心的管子，中间亮、边上是颜色
    resize(cvT, tT, w, h); const x = cvT.getContext("2d"); x.clearRect(0, 0, w, h); setF(x);
    x.strokeStyle = css(...hue); x.lineWidth = TW * 2; x.strokeText(text, cx, cy);
    x.fillStyle = css(...core); x.fillText(text, cx, cy);
    tT.needsUpdate = true;
    // 光晕：同样的字，糊开（小画布 + 大模糊）：洒在板子上的颜色
    const sw = Math.max(64, Math.round(w / 6)), sh = Math.max(32, Math.round(h / 6)); resize(cvH, tH, sw, sh); const y = cvH.getContext("2d");
    y.clearRect(0, 0, sw, sh); y.font = `${PX * k / 6}px ${fam}`; y.textAlign = "center"; y.textBaseline = "middle"; y.filter = `blur(${PX / 6 * 0.35}px)`; y.fillStyle = "#fff";
    for (let q = 0; q < 2; q++) y.fillText(text, sw / 2, cy / 6); tH.needsUpdate = true;
    col.set(...rgb);
    // 大小：贴图高 HS；太长就整体缩，宽最多 2.5 格。摆放用字的外框（W × H），贴图相对外框上沿正中挪多少（OX, OY）
    const asp = w / h; HC = HS; WC = HC * asp; if (WC > 2.5) { WC = 2.5; HC = WC / asp; }
    W = (bx1 - bx0) / w * WC; H = (by1 - by0) / h * HC; OX = (w / 2 - (bx0 + bx1) / 2) / w * WC; OY = -(h / 2 - by0) / h * HC;
    texOK = true;
  }
  // ---- 挂在哪儿、怎么摆 ----
  // cfg.neon.at = [绕树角度, 字的外框中心多高]，默认正前方
  const AT0 = [FRONT, 3.46], atNow = () => cfg.neon.at || AT0, YMIN = 1.1, YMAX = 5;
  const TILT = 0.38;      // 板面跟着树的斜度往上仰一点（和照片一样；树的外轮廓每升 1 格往里收 0.44）
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  // 显示出来的样子：cur = 现在挂在哪（拖的时候平滑地跟上 at），out = 离开树多远（拿着的时候悬在外面一点），
  // roll / pitch = 晃（绕板面法线歪、下沿往外翘），带阻尼的弹簧；支点是上沿正中，像挂在一根枝子上
  const cur = [...atNow()], sw = { out: 0, roll: 0, rollV: 0, pitch: 0, pitchV: 0, vt: 0, anim: null };
  const ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3(), org = new THREE.Vector3(), ctr = new THREE.Vector3(), tmp = new THREE.Vector3(), mx = new THREE.Matrix4();
  // 板面中线离树轴多远：字的外框上下沿之间每个高度上，树的外轮廓（枝尖）+ 板面往树里靠的那一点（越往上越靠里），取最大，再离开一点。
  // 中间正好贴着枝尖，两头是平的、自然离开树一点；往外支出来的彩球比管子近，也不挡字（管子的深度往镜头挪了 uBias）
  function dist(yc) { const h = H * 0.55 + 0.04; let d = 0; for (let k = 0; k <= 10; k++) { const y = yc - h + 2 * h * k / 10; d = Math.max(d, treeR(y) + TILT * (y - yc)); } return d + 0.03; }
  function pose(a, yc, out, roll, pitch) {
    az.set(Math.sin(a), TILT, Math.cos(a)).normalize(); ax.set(Math.cos(a), 0, -Math.sin(a)); ay.crossVectors(az, ax).normalize();
    const d = dist(yc) + out;
    ctr.set(TREE.x + Math.sin(a) * d, yc, TREE.z + Math.cos(a) * d);
    org.copy(ctr).addScaledVector(ay, H / 2);      // 上沿正中：晃的支点，转完从它往下挂
    if (roll) { ax.applyAxisAngle(az, roll); ay.applyAxisAngle(az, roll); }
    if (pitch) { ay.applyAxisAngle(ax, -pitch); az.applyAxisAngle(ax, -pitch); }
    ctr.copy(org).addScaledVector(ay, -H / 2);
  }
  // 卡上去：从外面 o0 格往里一插（ti 秒），回弹两下、晃两下；snow：那一处的枝子抖下一点雪
  function stick(o0, ti = 0.14, snow = true) {
    sw.anim = { t: 0, o0, ti }; sw.rollV += (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.6); sw.pitchV += 1.4;
    if (!snow || !fx) return; const [a, yc] = atNow(), d = dist(yc) + 0.05;
    for (let k = -1; k <= 1; k++) { const s = k * W * 0.32, p = [TREE.x + Math.sin(a) * d + Math.cos(a) * s, yc + H * 0.5 + 0.06, TREE.z + Math.cos(a) * d - Math.sin(a) * s];
      fx.conf.emit(p, 7, { cols: [[0.85, 0.9, 1.0], [0.7, 0.76, 0.9]], spd: 0.4, up: 0.35, life: 2, size: 0.85, jit: 0.2, ground: TREE.bedY + 0.02 }); }
  }
  // ---- 每帧 ----
  const LI = world.level.lights.length - 1;      // 借用的那盏真灯（树的补光里最后一盏）
  let lastText = "", lastFont = "", lastCol = "";
  // 入场动画：u ≤ 0 藏着；一过 0，字从树前面飞过来卡到树上（回弹、晃两下、抖雪），从左往右一个字一个字地亮起来
  let introHide = false;
  function introShow(u) {
    if (u <= 0) { introHide = true; return; }
    if (introHide) { introHide = false; cur[0] = atNow()[0]; cur[1] = atNow()[1]; sw.out = 0.7; stick(0.7, 0.32); st.revT = 0; uT.uRev.value = -0.05; }
  }
  function update(dt, t) {
    const n = cfg.neon, show = n.on && texOK && !!(n.text || "").trim() && !introHide;
    if (n.text !== lastText || n.font !== lastFont || n.col !== lastCol) { const fresh = n.text !== lastText || n.font !== lastFont; lastText = n.text; lastFont = n.font; lastCol = n.col; drawText().then(() => { if (fresh) { st.revT = 0; } }); }
    grp.visible = show; if (!show) return;
    const h = Math.min(dt, 0.05);
    // 挂的位置平滑跟上设置（拖的时候设置一直在变）；横着挪得快时下沿落在后面（绕法线歪），弹簧拉回来
    const [wa, wy] = atNow(), k = Math.min(1, h * 16), da = wrap(wa - cur[0]) * k;
    cur[0] = wrap(cur[0] + da); cur[1] += (wy - cur[1]) * k;
    if (h > 0) sw.vt += (da * dist(cur[1]) / h - sw.vt) * Math.min(1, h * 10);
    const tgt = Math.max(-0.35, Math.min(0.35, -sw.vt * 0.08));
    sw.rollV += ((tgt - sw.roll) * 55 - sw.rollV * 3.2) * h; sw.roll += sw.rollV * h;
    sw.pitchV += (-sw.pitch * 60 - sw.pitchV * 3.6) * h; sw.pitch = Math.max(-0.3, Math.min(0.5, sw.pitch + sw.pitchV * h));
    // 离开树多远：拿着的时候悬在外面 0.16（看得出是拿起来了），卡上去的动画，平时贴着
    if (sw.anim) { const A = sw.anim, u = (A.t += h); sw.out = u < A.ti ? A.o0 * (1 - (u / A.ti) ** 2) : -Math.sin((u - A.ti) * 26) * Math.exp(-(u - A.ti) * 8) * 0.03; if (u > A.ti + 1) { sw.anim = null; sw.out = 0; } }
    else sw.out += ((st.drag && st.drag.moved ? 0.16 : 0) - sw.out) * Math.min(1, h * 12);
    pose(cur[0], cur[1], sw.out, sw.roll, sw.pitch);
    // 亮灭：开灯 / 换字时从左往右一个字一个字地亮（每处先闪两下）；闪烁开着时隔几秒“滋”地暗一下
    if (st.revT >= 0) { st.revT += dt; uT.uRev.value = -0.05 + st.revT * 0.9; if (uT.uRev.value > 1.2) { st.revT = -1; uT.uRev.value = 2; } }
    let on = 1; if (n.blink) { st.nextFl -= dt; if (st.nextFl <= 0) { st.flick = 0.18 + Math.random() * 0.35; st.nextFl = 3 + Math.random() * 7; } if (st.flick > 0) { st.flick -= dt; on = Math.random() < 0.5 ? 0.15 : 0.9; } }
    if (st.revT >= 0) on *= 0.85 + 0.15 * Math.sin(t * 40);
    st.on += (on - st.on) * Math.min(1, dt * 30); uT.uOn.value = st.on * (world.st.lightK ?? 1);
    // 贴图相对外框上沿正中（org）摆：x = 从左往右，y = 往上，z = 朝外
    const place = (m, sx, sy, dx, dy, dz) => { mx.makeBasis(ax, ay, az); mx.scale(tmp.set(sx, sy, 1)); mx.setPosition(org.x + ax.x * dx + ay.x * dy + az.x * dz, org.y + ax.y * dx + ay.y * dy + az.y * dz, org.z + ax.z * dx + ay.z * dy + az.z * dz); m.matrix.copy(mx); m.matrixWorldNeedsUpdate = true; };
    place(plate, WC, HC, OX, OY, -0.03); place(tube, WC, HC, OX, OY, 0.004); place(halo, WC * 1.04, HC * 1.12, OX, OY, 0.008);
    st.center = ctr.clone(); st.normal = az.clone();
  }
  // world.update 每帧把所有真灯重写一遍：要在它后面再写借来的那一盏
  function afterWorld() {
    const show = grp.visible, i = LI;
    if (!show || !st.center) { if (st.lit) { st.lit = false; U.uPLsh.value[i] = st.sh0; } return; }
    if (!st.lit) { st.lit = true; st.sh0 = U.uPLsh.value[i]; } U.uPLsh.value[i] = 0;
    const out = st.center.clone(); const rx = out.x - TREE.x, rz = out.z - TREE.z, rl = Math.hypot(rx, rz) || 1; out.x += rx / rl * 0.18; out.z += rz / rl * 0.18;
    const k = 1.5 * uT.uOn.value; U.uPLp.value[i].set(out.x, out.y, out.z, 2.6); U.uPLc.value[i].set(col.x * k, col.y * k, col.z * k, 0);
  }
  // 射线 → 点没点中牌子（返回打中的点）
  const rayHit = new THREE.Vector3(), plane = new THREE.Plane();
  function pickSign(ray) {
    if (!grp.visible || !st.center) return null;
    plane.setFromNormalAndCoplanarPoint(st.normal, st.center); if (!ray.intersectPlane(plane, rayHit)) return null;
    const d = rayHit.clone().sub(st.center); return Math.abs(d.dot(ax)) < W * 0.5 && Math.abs(d.dot(ay)) < H * 0.5 ? rayHit.clone() : null;
  }
  // 射线和树的外轮廓第一次碰上的地方（沿射线一小步一小步走）→ [绕树角度, 高度]
  function treeHit(ray) {
    const o = ray.origin, d = ray.direction;
    // 先找射线离树轴最近的那一段，再从镜头那边往里走
    for (let s = 0, t0 = Math.max(0, -(o.clone().sub(new THREE.Vector3(TREE.x, 3, TREE.z)).dot(d)) - 6); s < 600; s++) {
      const t = t0 + s * 0.02, x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (y < 0.7 || y > 5.75) continue;
      if (Math.hypot(x - TREE.x, z - TREE.z) < treeR(y)) return [Math.atan2(x - TREE.x, z - TREE.z), y];
    }
    return null;
  }
  // 树上哪儿：撞上树的外轮廓的那一处；没撞上（在树两边外面）就取射线离树轴最近的那一点 —— 拖到树外面，字就停在树的边上
  function treeAt(ray) {
    const h = treeHit(ray); if (h) return h;
    const o = ray.origin, d = ray.direction, dh = d.x * d.x + d.z * d.z; if (dh < 1e-6) return null;
    const t = -((o.x - TREE.x) * d.x + (o.z - TREE.z) * d.z) / dh;
    return [Math.atan2(o.x + d.x * t - TREE.x, o.z + d.z * t - TREE.z), o.y + d.y * t];
  }
  // 拖字：按下时记下手点在树上哪儿、和字差多少，拖的时候字跟着手在树上挪（悬在外面一点、横着快挪时晃）；松手卡进去。
  // 绕树最多拖到离正对镜头的那一面 SIDE（55°）：再往边上字就侧过去、只剩一条线了（转镜头再拖就能挂到背面去）
  const SIDE = 0.95;
  function dragSign(ray, start) {
    if (start) { const h = treeAt(ray), [a, y] = atNow(); st.drag = h ? { da: wrap(a - h[0]), dy: y - h[1], a0: a, y0: y, moved: false } : null; if (st.drag) sw.anim = null; }
    if (!st.drag || !ray) return; const h = treeAt(ray); if (!h) return;
    const fa = Math.atan2(-ray.direction.x, -ray.direction.z), a = wrap(fa + Math.max(-SIDE, Math.min(SIDE, wrap(h[0] + st.drag.da - fa)))), y = Math.max(YMIN, Math.min(YMAX, h[1] + st.drag.dy));
    if (!st.drag.moved && Math.abs(wrap(a - st.drag.a0)) * 1.5 + Math.abs(y - st.drag.y0) > 0.04) st.drag.moved = true;
    if (st.drag.moved) cfg.neon.at = [a, y];
  }
  // 松手：挪过就卡进去（回弹、抖雪）；只是点了一下就晃一晃
  const endDrag = () => { const d = st.drag; st.drag = null; if (!d) return; if (d.moved) stick(Math.max(0.05, sw.out)); else { sw.rollV += (Math.random() < 0.5 ? -1 : 1) * 1.6; sw.pitchV += 1; } };
  function reset() { cfg.neon.at = null; stick(0.3); }
  pose(cur[0], cur[1], 0, 0, 0);
  world.level.noRefl.push(halo);      // 光晕太大太糊，倒影里不要（管子本身的倒影留着）
  const dbg = () => ({ at: [...cur], C: ctr.toArray(), W, H, out: sw.out, roll: sw.roll, texOK });
  return { introShow, dbg, _cv: cvT, _cvH: cvH, _u: uT, group: grp, update, afterWorld, pickSign, dragSign, endDrag, reset, get dragging() { return !!(st.drag && st.drag.moved); }, get visible() { return grp.visible; } };
}
