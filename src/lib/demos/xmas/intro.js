// 入场动画（拿来录屏）：开头 0.6 秒黑场，然后约 13 秒，整个场景一节一节“长”出来，灯一层层亮，最后镜头开始转。时间都从黑场之后算（秒）：
//   0.2–2.0    小岛从画面下面升上来（全黑，没有雪）
//   1.85       石台弹出来；2.15 树座、2.3 红丝绒树裙铺开
//   2.1–6.1    圣诞树一节一节长出来：树干往上窜，九层针叶伞从下往上一层接一层冒出来，每层像伞那样从收拢到张开（绕着树一圈有先有后、
//              张过头一点再回弹）；最上面那层先收着口（是个树尖），上一层盖下来以后才放开
//   每层长好以后：这一圈的金珠链顺着绕一圈、大彩灯的电线绕上去（灯珠跟着一颗颗冒出来），彩球、拐杖糖、铃铛、蝴蝶结……一颗颗转着弹上去，小暖光点点冒出来
//   6.0–7.3    礼物绕着树一个个落下来（弹两下），摞着的后落
//   6.45–9.4   别的东西按离树多远一件件长出来（各有各的长法，见下面 RECIPE）：路灯（底座 → 杆往上长 → 灯头）、
//              小屋（墙立起来 → 屋顶从上面落下来 → 门、窗台 → 烟囱，然后冒烟）、松树（树干 → 三层伞一层层张开）、
//              雪人（三个雪球一个个摞上去 → 脸 → 围巾 → 胳膊 → 帽子落下来）、柴堆（一根根落下来）、栅栏（柱子一根根立起来、横杆伸出来）、长椅、雪橇（上面的礼物后放）；雪越下越大
//   8.7        小孩蹦出来（多个小人一个接一个）
//   9.4        小屋的窗、门灯、路灯一闪一闪地亮起来
//   10.2–12.4  树上的灯从下往上一层层亮（每颗先闪几下才稳住）
//   12.45      树顶的星“啪”地亮起来，闪一下
//   13.1       镜头开始转（慢慢加速）
//
// 做法：几何一直是世界坐标（灯的阴影图按几何本身拍，不看网格的变换），所以不动网格的矩阵，直接改顶点：
//   搭场景时每一小段几何记成一“段”（props.js 的 k.seg：树的每层伞、每个挂件、小屋的墙 / 屋顶……，记在 Geo.segs，xmas.js 交到 geometry.userData.segs），
//   这里开播时把每份几何的原始位置 / 法线拷一份，每帧按各段的进度把变换后的位置写回去（只写在动的那几段）；没出场的段塌成一个点（三角形面积为 0，什么都不画）。
//   共用同一份几何的网格（树的灯珠加亮层 treeGlow、礼物的 giftGlow）自然跟着变。灯珠 / 小暖光是点（改点的大小），电线是线（一段段往前伸）。
//   播完把原始数组原样拷回去、矩阵都是单位矩阵：和没播过一模一样。
// 给别人接东西的口子：
//   world.introExtras.push({ t0, dur, show(u) })：播的时候每帧调 show(u)，u = (t − t0) / dur 夹在 0..1；播完 / 停下调 show(1)。时间点参考下面的 PHASE。
//   makeIntro(world, heroes)：heroes 是一个小人或者小人数组（每个要有 .mesh），按数组顺序一个接一个蹦出来（缩放 .mesh.scale，播完回到原来的大小）。
//   world.parts 里 kind = "gift" / "gifts" 的每一项（以及里面 k.present 记的每个礼物）都按绕树的角度排着一个个落下来，几项都行。
//   别的新件放进 world.parts（{ kind, mesh, dist? }）就按离树多远自动排进 6.45 以后；里面用 k.seg 记了段、kind 在 RECIPE 里的，按 RECIPE 长，没有的整件弹出来。
// play(秒) 开始；update(秒) 每帧调，返回 { active, t, done }。调试：seek(t) 钉在某一刻（HDV.intro.seek(4.2)），resume() 接着播，stop() 直接到结尾。
// 坑：播的时候几何是塌着的，别在入场动画进行时拍灯的阴影图（bakePointShadows）。
import * as THREE from "three";

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const span = (t, a, b) => clamp01((t - a) / (b - a));
const outCubic = (u) => 1 - Math.pow(1 - u, 3);
const outBack = (u, s = 1.7) => { const v = u - 1; return 1 + (s + 1) * v * v * v + s * v * v; };
const outBounce = (x) => { const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) { x -= 1.5 / d; return n * x * x + 0.75; } if (x < 2.5 / d) { x -= 2.25 / d; return n * x * x + 0.9375; } x -= 2.625 / d; return n * x * x + 0.984375; };
// 弹出来：0 → 稍大一点 → 1
const pop = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : outBack(u, 2.2));
const hashF = (n) => { const x = Math.sin(n) * 43758.5453; return x - Math.floor(x); };

export const INTRO_LEN = 13.1, LEAD = 0.6;
// 各段的起点（秒，黑场之后算）：别人往 world.introExtras 里加东西时照这个对时间
export const PHASE = { island: 0.2, bed: 1.85, tree: 2.4, gifts: 6.0, props: 6.45, heroes: 8.7, lights: 9.4, rise: 10.2, star: 12.45 };

// 配角各段的长法：at = 从这件东西出场算起第几秒开始，step = 同一件里同种的第 n 段再往后挪多少，dur = 多长，how = 动法（见 HOW），h = 从多高落下来
const RECIPE = {
  wall: { at: 0, dur: 0.45, how: "rise" }, roof: { at: 0.3, dur: 0.75, how: "drop", h: 1.1 }, door: { at: 0.55, dur: 0.35, how: "pop" },
  sill: { at: 0.6, dur: 0.3, step: 0.07, how: "pop" }, chimney: { at: 0.95, dur: 0.4, how: "rise" },
  lampBase: { at: 0, dur: 0.3, how: "pop" }, pole: { at: 0.12, dur: 0.5, how: "rise" }, lampHead: { at: 0.55, dur: 0.4, how: "pop" },
  trunk: { at: 0, dur: 0.3, how: "extrude" }, tier: { at: 0.12, dur: 0.5, step: 0.2, how: "tier" },
  ball: { at: 0, dur: 0.5, step: 0.28, how: "drop", h: 0.8 }, face: { at: 1.05, dur: 0.3, how: "popC" }, scarf: { at: 1.1, dur: 0.35, how: "spread" },
  arm: { at: 1.15, dur: 0.35, step: 0.1, how: "pop" }, hat: { at: 1.25, dur: 0.55, how: "drop", h: 0.7 },
  present: { at: 0.35, dur: 0.45, step: 0.15, how: "drop", h: 0.35 },
  log: { at: 0, dur: 0.4, step: 0.07, how: "drop", h: 0.5 }, cap: { at: 0.75, dur: 0.4, how: "drop", h: 0.3 },
  post: { at: 0, dur: 0.35, step: 0.07, how: "rise" }, rail: { at: 0.3, dur: 0.35, step: 0.07, how: "spread" },
  rest: { at: 0, dur: 0.6, how: "pop" },
};
const GIFT_KINDS = new Set(["gift", "gifts"]);

// ================= 改顶点：一份几何的原始数组 + 按段写变换 =================
const GA = new WeakMap();
function gaOf(geo) {
  let g = GA.get(geo); if (g) return g;
  const Pa = geo.attributes.position, Na = geo.attributes.normal || null;
  g = { geo, Pa, Na, P: Pa.array, N: Na ? Na.array : null, p0: Pa.array.slice(), n0: Na ? Na.array.slice() : null, dp: false, dn: false, segs: null };
  GA.set(geo, g); return g;
}
// 记下的段 → 每段管哪些顶点（套着记的段：顶点归最小的那一段；没记进任何一段的顶点算一段 "rest"），再算各段的包围盒
function segsOf(g) {
  if (g.segs) return g.segs;
  const V = g.P.length / 3, list = g.geo.userData.segs || [], own = new Int32Array(V).fill(-1);
  const ord = list.map((s, i) => i).sort((a, b) => (list[b].v1 - list[b].v0) - (list[a].v1 - list[a].v0));
  for (const i of ord) own.fill(i, list[i].v0, list[i].v1);
  const out = list.map((s) => ({ ...s, ga: g, R: [] })), rest = { kind: "rest", ga: g, R: [] };
  for (let v = 0; v < V;) { const o = own[v]; let e = v + 1; while (e < V && own[e] === o) e++; (o < 0 ? rest : out[o]).R.push([v, e]); v = e; }
  const res = out.filter((s) => s.R.length); if (rest.R.length) res.push(rest);
  for (const s of res) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9; const P = g.p0;
    for (const [a, b] of s.R) for (let i = a * 3; i < b * 3; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]); }
    Object.assign(s, { bx: (x0 + x1) / 2, bz: (z0 + z1) / 2, by0: y0, by1: y1, bcy: (y0 + y1) / 2 }); }
  return (g.segs = res);
}
function restore(s) {
  const g = s.ga; for (const [a, b] of s.R) { g.P.set(g.p0.subarray(a * 3, b * 3), a * 3); if (s.nrot && g.N) g.N.set(g.n0.subarray(a * 3, b * 3), a * 3); }
  g.dp = true; if (s.nrot) g.dn = true; s.nrot = false;
}
// 绕支点 (px, py, pz) 缩放 (sx, sy, sz)、绕竖轴转 ry，再往上挪 dy（转的话法线也跟着转）
function affine(s, px, py, pz, sx, sy, sz, ry = 0, dy = 0) {
  const g = s.ga, P = g.P, p0 = g.p0, N = g.N, n0 = g.n0, c = Math.cos(ry), sn = Math.sin(ry), rot = ry !== 0 && N;
  for (const [a, b] of s.R) for (let i = a * 3, e = b * 3; i < e; i += 3) {
    const x = (p0[i] - px) * sx, y = (p0[i + 1] - py) * sy, z = (p0[i + 2] - pz) * sz;
    P[i] = px + x * c + z * sn; P[i + 1] = py + y + dy; P[i + 2] = pz - x * sn + z * c;
    if (rot) { const nx = n0[i], nz = n0[i + 2]; N[i] = nx * c + nz * sn; N[i + 2] = -nx * sn + nz * c; }
  }
  g.dp = true;
  if (rot) { g.dn = true; s.nrot = true; } else if (s.nrot) { for (const [a, b] of s.R) N.set(n0.subarray(a * 3, b * 3), a * 3); g.dn = true; s.nrot = false; }
}
const hide = (s, px = s.bx, py = s.by0, pz = s.bz) => affine(s, px, py, pz, 0, 0, 0);
// 进度没变就不重写；u ≤ 0 塌掉、u ≥ 1 拷回原样，中间交给 fn
const step = (s, u, key, fn) => { if (key === s.last) return; s.last = key; if (u >= 1) restore(s); else if (u <= 0) hide(s); else fn(u); };
const prog = (s, t) => (s.dur > 0 ? clamp01((t - s.t0) / s.dur) : t >= s.t0 ? 1 : 0);
const pivot = (s, dflt) => s.p || dflt;

// 一层伞从收拢到张开：u = 自己长到哪儿，c = 顶上那一圈的收口放开到哪儿（还是最上面一层的时候收成树尖）。
// 每个顶点按它在“枝条”上的位置算：离轴的半径按 f 从顶圈往外张（张过头一点再回来），从顶圈往下垂的高度按 f 拉长，整层再按 g 从挂点长出来；
// 绕树一圈各处先后差一点（lag），越晚张开的越拧着一点（tw）。gy = "top"：从顶上的挂点往下长（大树：树干先窜上去）；"bottom"：从下沿往上冒（小松树：树干矮）
function writeTier(s, u, c) {
  const g = s.ga, P = g.P, p0 = g.p0, N = g.N, n0 = g.n0, cx = s.cx, cz = s.cz, y1 = s.y1, y0 = s.y0, rt = s.rt;
  const yA = s.ym !== undefined ? s.ym : (y0 + y1) / 2, yB = yA + (y1 - yA) * 0.3, cc = 0.1 + 0.9 * c, rT = rt * cc, sg = s.i % 2 ? 1 : -1, Y = s.gy === "bottom" ? y0 : y1;
  for (const [a, b] of s.R) for (let i = a * 3, e = b * 3; i < e; i += 3) {
    const dx = p0[i] - cx, dz = p0[i + 2] - cz, y = p0[i + 1], r = Math.hypot(dx, dz), an = Math.atan2(dx, dz);
    const lag = 0.12 * (0.5 + 0.5 * Math.sin(an * 5 + s.i * 1.7)), v = (u - lag) / 0.88;
    if (v <= 0) { P[i] = cx; P[i + 1] = Y; P[i + 2] = cz; if (N) { N[i] = n0[i]; N[i + 2] = n0[i + 2]; } continue; }
    // 先收着长出来（gg 快），再张开（f：慢起步、张过头一点再回来）
    const vv = Math.min(1, v), gg = outCubic(Math.min(1, v * 1.8)), f = 0.12 + 0.88 * outBack(vv * vv * (3 - 2 * vv), 1.5);
    const w = y > yB ? Math.min(1, (y - yB) / (y1 - yB)) ** 2 : 0, r1 = r * (1 - w * (1 - cc));
    const r2 = Math.max(0, rT + (r1 - rT) * f) * gg, yy = y1 - (y1 - y) * (0.3 + 0.7 * f), tw = (1 - f) * 0.7 * sg, a2 = an + tw;
    P[i] = cx + Math.sin(a2) * r2; P[i + 1] = Y + (yy - Y) * gg; P[i + 2] = cz + Math.cos(a2) * r2;
    if (N) { const ct = Math.cos(tw), st = Math.sin(tw), nx = n0[i], nz = n0[i + 2]; N[i] = nx * ct + nz * st; N[i + 2] = -nx * st + nz * ct; }
  }
  g.dp = g.dn = true; s.nrot = true;
}
// 往上长（树干）：高过 H 的顶点压到 H，像从地里抽出来
function writeExtrude(s, H) { const g = s.ga, P = g.P, p0 = g.p0; for (const [a, b] of s.R) for (let i = a * 3, e = b * 3; i < e; i += 3) { P[i] = p0[i]; P[i + 1] = Math.min(p0[i + 1], H); P[i + 2] = p0[i + 2]; } g.dp = true; }
// 一圈珠链：n 颗，顺着链子一颗接一颗弹出来（K = 同时在弹的有几颗）
function writeBeads(s, u) {
  const g = s.ga, P = g.P, p0 = g.p0, n = s.n, per = (s.v1 - s.v0) / n, K = 7;
  if (!s.cen) { s.cen = new Float32Array(n * 3); for (let j = 0; j < n; j++) { const a = (s.v0 + j * per) * 3; let x = 0, y = 0, z = 0; for (let q = 0; q < per; q++) { x += p0[a + q * 3]; y += p0[a + q * 3 + 1]; z += p0[a + q * 3 + 2]; } s.cen.set([x / per, y / per, z / per], j * 3); } }
  for (let j = 0; j < n; j++) { const uj = clamp01((u * (n + K) - j) / K), k = uj <= 0 ? 0 : uj >= 1 ? 1 : outBack(uj, 2.6), cx = s.cen[j * 3], cy = s.cen[j * 3 + 1], cz = s.cen[j * 3 + 2];
    for (let i = (s.v0 + j * per) * 3, e = i + per * 3; i < e; i += 3) { P[i] = cx + (p0[i] - cx) * k; P[i + 1] = cy + (p0[i + 1] - cy) * k; P[i + 2] = cz + (p0[i + 2] - cz) * k; } }
  g.dp = true;
}
// 动法：每段每帧调一次（s.t0 / s.dur 排好了）
const HOW = {
  pop: (s, t) => { const u = prog(s, t); step(s, u, u, () => { const k = outBack(u, 2.2), p = pivot(s, [s.bx, s.by0, s.bz]); affine(s, p[0], p[1], p[2], k, k, k); }); },
  popC: (s, t) => { const u = prog(s, t); step(s, u, u, () => { const k = outBack(u, 2.2), p = pivot(s, [s.bx, s.bcy, s.bz]); affine(s, p[0], p[1], p[2], k, k, k); }); },
  // 挂件：挂点在顶上，转着、往下落一点弹上枝头
  orn: (s, t) => { const u = prog(s, t); step(s, u, u, () => { const k = outBack(u, 2.4), e = outCubic(u), p = pivot(s, [s.bx, s.by1, s.bz]); affine(s, p[0], p[1], p[2], k, k, k, (1 - e) * 2.4 * s.spin, 0.12 * (1 - e)); }); },
  // 立起来：竖着从 0 长到 1（长过头一点）
  rise: (s, t) => { const u = prog(s, t); step(s, u, u, () => affine(s, s.bx, s.by0, s.bz, 1, Math.max(0, outBack(u, 1.6)), 1)); },
  // 从上面落下来、弹两下（一出来先很快长到原大）
  drop: (s, t) => { const u = prog(s, t); step(s, u, u, () => { const k = outCubic(Math.min(1, u * 3)); affine(s, s.bx, s.by0, s.bz, k, k, k, 0, (s.h || 0.6) * (1 - outBounce(u))); }); },
  // 横着铺开（树裙、围巾、栅栏横杆）
  spread: (s, t) => { const u = prog(s, t); step(s, u, u, () => { const k = outBack(u, 2); affine(s, s.bx, s.by0, s.bz, k, outCubic(Math.min(1, u * 2)), k); }); },
  extrude: (s, t) => { const u = prog(s, t), H = s.by0 + (s.by1 - s.by0) * outCubic(u); step(s, u, u, () => writeExtrude(s, H)); },
  tier: (s, t) => { const u = prog(s, t), n = s.next, c = n ? span(t, n.t0 + 0.45 * n.dur, n.t0 + 0.75 * n.dur) : 1;
    if (u === s.lu && c === s.lc) return; s.lu = u; s.lc = c; s.last = undefined;
    if (u >= 1 && c >= 1) restore(s); else if (u <= 0) hide(s, s.cx, s.gy === "bottom" ? s.y0 : s.y1, s.cz); else writeTier(s, u, c); },
  beads: (s, t) => { const u = prog(s, t); step(s, u, u, () => writeBeads(s, u)); },
  // 大树的树干：跟着正在长的那层伞往上窜（顶总是刚好到那层的挂点）
  trunk: (s, t) => { const H = s.H(t), u = H <= s.by0 + 1e-4 ? 0 : H >= s.by1 ? 1 : 0.5; step(s, u, H, () => writeExtrude(s, H)); },
  // 没有顶点属性的网格：到点就整个显示
  show: (s, t) => { s.mesh.visible = t >= s.t0; },
};

export function makeIntro(world, heroes) {
  const { treeMesh, groundMesh, bulbs, fairy, wire, star, st, snow, smoke } = world;
  const TREE = world.TREE, tiers = TREE.tiers, NT = tiers.length;
  const HE = Array.isArray(heroes) ? heroes : heroes ? [heroes] : [];      // 传数组的话之后再往里加的小人也算
  if (!world.introExtras) world.introExtras = [];
  groundMesh.matrixAutoUpdate = false;
  const starS0 = star.uni.uS.value, snow0 = () => world.st.snow;
  // ---- 大树每层伞的时间：下面的层大、慢一点，越往上越快 ----
  const TT = [], TD = []; for (let i = 0, t = PHASE.tree; i < NT; i++) { TT.push(t); TD.push(0.85 - 0.03 * i); t += 0.44 - 0.015 * i; }
  const done = (i) => TT[i] + TD[i];
  // 这个高度上的东西要等哪一层长好：能盖到这里的最上面那层（伞的下沿往下垂一点，留 0.25）
  const tierAfter = (y) => { let k = 0; for (let i = 0; i < NT; i++) if (tiers[i].y0 - 0.25 <= y) k = i; return k; };
  const TREE_END = done(NT - 1) + 0.9;

  // ---- 点（灯珠、小暖光）和线（电线）：原始数据 ----
  const ptsOf = (m) => { const A = m.geometry.attributes.aB, P = m.geometry.attributes.position.array; return { A, a0: A.array.slice(), P, n: A.count, birth: new Float32Array(A.count) }; };
  const BU = ptsOf(bulbs.mesh), FA = ptsOf(fairy.mesh);
  const WA = wire.geometry.attributes.position, W0 = WA.array.slice();
  // 树周围的两团暖光、树顶星的光晕：和路灯的光晕是同一个网格（world.glowM，按 lightK 一起显示），单独改这几个的亮度：跟着树灯 / 星亮起来
  const GC = world.glowM && world.glowM.geometry.attributes.iCol, GP = world.glowM && world.glowM.geometry.attributes.iPos, GC0 = GC ? GC.array.slice() : null, treeGlows = [];
  if (GC) for (let i = 0; i < GP.count; i++) if (Math.abs(GP.array[i * 3] - TREE.x) < 1e-4 && Math.abs(GP.array[i * 3 + 2] - TREE.z) < 1e-4) treeGlows.push([i, GP.array[i * 3 + 1]]);
  // 电线是一对对端点；前一对的终点 = 后一对的起点就是同一串（每层一串）
  const chains = []; { const np = W0.length / 6; let cur = null;
    for (let k = 0; k < np; k++) { const a = k * 6, cont = cur && W0[a] === W0[a - 3] && W0[a + 1] === W0[a - 2] && W0[a + 2] === W0[a - 1];
      if (!cont) chains.push(cur = { k0: k, k1: k, top: -1e9 }); cur.k1 = k + 1; cur.top = Math.max(cur.top, W0[a + 1], W0[a + 4]); } }
  // 每颗灯珠挂在哪串电线的第几个点上（灯珠就在挂点旁边一点点）
  const bulbAt = []; for (let i = 0; i < BU.n; i++) { let best = 1e9, bc = -1, bj = 0;
    chains.forEach((c, ci) => { for (let k = c.k0; k <= c.k1; k++) { const a = k < c.k1 ? k * 6 : (k - 1) * 6 + 3, d = Math.hypot(W0[a] - BU.P[i * 3], W0[a + 1] - BU.P[i * 3 + 1], W0[a + 2] - BU.P[i * 3 + 2]); if (d < best) { best = d; bc = ci; bj = k - c.k0; } } });
    bulbAt.push(best < 0.2 ? [bc, bj] : null); }

  const T1 = new THREE.Matrix4();
  const ia = { active: false, t0: 0, snowWas: 1, hold: null };
  const baseS = new Map();      // 每个小人原来的大小
  let SEGS = [], GAS = [], smokeT = 8.5;

  // ---- 排时间表：每一段什么时候开始、多长、怎么动 ----
  function plan() {
    SEGS = []; GAS = [];
    const add = (s, t0, dur, how, extra) => { Object.assign(s, { t0, dur, how, last: undefined, lu: undefined, lc: undefined }, extra); SEGS.push(s); };
    // 大树
    { const g = gaOf(treeMesh.geometry); GAS.push(g); const ss = segsOf(g), tierS = [], orn = [];
      for (const s of ss) {
        if (s.kind === "tier") { add(s, TT[s.i], TD[s.i], "tier", { gy: "top" }); tierS[s.i] = s; }
        else if (s.kind === "trunk") add(s, 0, 0, "trunk", { H: (t) => { let H = 0; for (let i = 0; i < NT; i++) { if (t < TT[i] - 0.3) break; const a = i ? tiers[i - 1].y1 - 0.05 : s.by0; H = Math.max(H, a + (tiers[i].y1 - 0.05 - a) * outCubic(span(t, TT[i] - 0.3, TT[i] + 0.05))); } return H; } });
        else if (s.kind === "stand") add(s, 2.15, 0.35, "pop");
        else if (s.kind === "skirt") add(s, 2.3, 0.55, "spread");
        else if (s.kind === "beads") { const i = Math.max(s.ti || 0, tierAfter(s.by1)); add(s, done(i) - 0.1, 0.85, "beads"); }
        else if (s.kind === "orn") orn.push(s);
        else add(s, TREE_END, 0.5, "pop");
      }
      tierS.forEach((s, i) => { s.next = tierS[i + 1] || null; });
      // 挂件：等它那一层长好，一层里的按随机顺序平均排开，一颗接一颗
      const by = []; for (const s of orn) { const i = tierAfter(s.by1); (by[i] || (by[i] = [])).push(s); }
      by.forEach((L, i) => { if (!L) return; L.forEach((s, j) => { s.h0 = hashF(j * 7.31 + i * 3.7 + s.bx * 11.3); }); L.sort((a, b) => a.h0 - b.h0);
        L.forEach((s, j) => add(s, done(i) - 0.05 + (j + 0.5 * s.h0) / L.length * 0.85, 0.34, "orn", { spin: s.h0 > 0.5 ? 1 : -1 })); });
    }
    // 电线 + 灯珠：每串等它那一层长好，顺着绕上去；灯珠在电线伸到它那里时冒出来
    chains.forEach((c) => { c.t0 = done(tierAfter(c.top)) + 0.05; c.dur = 0.9; c.last = undefined; });
    for (let i = 0; i < BU.n; i++) { const b = bulbAt[i]; if (!b) { BU.birth[i] = TREE_END; continue; } const c = chains[b[0]]; BU.birth[i] = c.t0 + b[1] / (c.k1 - c.k0) * c.dur; }
    for (let i = 0; i < FA.n; i++) FA.birth[i] = done(tierAfter(FA.P[i * 3 + 1])) + 0.05 + hashF(i * 5.17) * 0.8;
    // 配角：按离树多远排（近的先出来）；石台最早；礼物另排（绕着树一圈）
    const gifts = []; smokeT = 0;
    for (const p of world.parts) {
      if (!p.mesh) continue;
      const geo = p.mesh.geometry, ok = geo && geo.attributes && geo.attributes.position;
      const d = p.dist !== undefined ? p.dist : ok ? (() => { geo.computeBoundingSphere(); const c = geo.boundingSphere.center; return Math.hypot(c.x - TREE.x, c.z - TREE.z); })() : Math.hypot(p.mesh.position.x - TREE.x, p.mesh.position.z - TREE.z);
      const P0 = p.kind === "bed" ? PHASE.bed : PHASE.props + Math.max(0, d - 3.3) * 0.55 + hashF(d * 13.7) * 0.15;
      if (!ok) { add({ mesh: p.mesh }, GIFT_KINDS.has(p.kind) ? PHASE.gifts + 0.6 : P0, 0, "show"); continue; }
      const g = gaOf(geo); GAS.push(g);
      const ss = segsOf(g), nth = {}, tierS = [];
      for (const s of ss) {
        if (GIFT_KINDS.has(p.kind)) { gifts.push(s); continue; }
        const R = RECIPE[s.kind] || RECIPE.rest, n = nth[s.kind] = (nth[s.kind] || 0) + 1;
        add(s, P0 + R.at + (n - 1) * (R.step || 0), R.dur, R.how, { h: R.h, gy: "bottom" });
        if (s.kind === "chimney") smokeT = Math.max(smokeT, s.t0 + s.dur);
        if (s.kind === "tier") tierS[s.i] = s;
      }
      tierS.forEach((s, i) => { if (s) s.next = tierS[i + 1] || null; });
    }
    if (!smokeT) smokeT = 8.5;
    // 礼物：从正对镜头那边开始绕树一圈，一个接一个落下来；摞在上面的晚一点
    if (gifts.length) { const yb = Math.min(...gifts.map((s) => s.by0)), A0 = 25 * Math.PI / 180;
      const ang = (s) => { const a = Math.atan2(s.bx - TREE.x, s.bz - TREE.z) - A0; return ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); };
      gifts.sort((a, b) => ang(a) - ang(b)).forEach((s, i) => add(s, PHASE.gifts + i * Math.min(0.045, 1.1 / gifts.length) + (s.by0 > yb + 0.05 ? 0.3 : 0), 0.5, "drop", { h: 0.45 })); }
  }

  // ---- 每帧：这一刻的样子 ----
  function setPts(Q, t, dur) { const A = Q.A.array; let ch = false;
    for (let i = 0; i < Q.n; i++) { const v = Q.a0[i * 4 + 2] * pop(span(t, Q.birth[i], Q.birth[i] + dur)); if (A[i * 4 + 2] !== v) { A[i * 4 + 2] = v; ch = true; } }
    if (ch) Q.A.needsUpdate = true; }
  function setWire(t) { const A = WA.array; let ch = false;
    for (const c of chains) { const m = c.k1 - c.k0, q = clamp01((t - c.t0) / c.dur) * m; if (q === c.last) continue; c.last = q; ch = true;
      for (let k = c.k0; k < c.k1; k++) { const a = k * 6, f = clamp01(q - (k - c.k0));
        if (f <= 0) { for (let j = 0; j < 6; j++) A[a + j] = j % 3 === 1 ? -999 : 0; continue; }      // 还没伸到：挪到画面外
        for (let j = 0; j < 3; j++) { A[a + j] = W0[a + j]; A[a + 3 + j] = W0[a + j] + (W0[a + 3 + j] - W0[a + j]) * f; } } }
    if (ch) WA.needsUpdate = true; }
  const flush = () => { for (const g of GAS) { if (g.dp) { g.Pa.needsUpdate = true; g.dp = false; } if (g.dn && g.Na) { g.Na.needsUpdate = true; g.dn = false; } } };
  function apply(t) {
    ia.t = t;
    // 岛：从下面升上来
    { const u = span(t, PHASE.island, 2.0), dy = -6 * (1 - outBack(u, 0.9));
      T1.makeTranslation(0, dy, 0); groundMesh.matrix.copy(T1); groundMesh.matrixWorldNeedsUpdate = true; groundMesh.visible = u > 0; }
    for (const s of SEGS) HOW[s.how](s, t);
    flush();
    setWire(t); setPts(BU, t, 0.22); setPts(FA, t, 0.3);
    // 小人：一个接一个蹦出来（竖着先长、横着跟上，落地一压）
    HE.forEach((h, i) => { if (!h || !h.mesh) return; if (!baseS.has(h)) baseS.set(h, h.mesh.scale.clone()); const b = baseS.get(h), u = span(t, PHASE.heroes + i * 0.3, PHASE.heroes + i * 0.3 + 0.55);
      const sy = pop(u), sx = pop(span(u, 0.1, 1)) * (1 + 0.1 * Math.sin(Math.PI * clamp01((u - 0.55) / 0.45)));
      h.mesh.scale.set(Math.max(1e-3, b.x * sx), Math.max(1e-3, b.y * sy), Math.max(1e-3, b.z * sx)); h.mesh.visible = u > 0.002; });
    // 别人接进来的东西
    for (const e of world.introExtras) e.show(e.dur > 0 ? clamp01((t - e.t0) / e.dur) : t >= e.t0 ? 1 : 0);
    // 雪：东西出来以后越下越大；烟囱的烟等烟囱长好
    snow.uni.uAmt.value = ia.snowWas * outCubic(span(t, 3.0, 8.5)); st.snowHold = true;
    smoke.mesh.visible = t > smokeT;
    // 配角的灯：一闪一闪地亮起来
    { const u = span(t, PHASE.lights, PHASE.lights + 0.7); st.lightK = u >= 1 ? 1 : u <= 0 ? 0 : (hashF(Math.floor(t * 22)) < 0.35 + u * 0.6 ? 1 : 0.08); }
    // 树上的灯从下往上亮
    st.rise = t < PHASE.rise ? -1 : t > PHASE.rise + 2.4 ? 99 : 0.2 + (t - PHASE.rise) / 2.2 * 5.9;
    // 树的光晕：树灯亮到哪儿就亮几成，星的那团跟着星
    if (GC) { for (const [i, y] of treeGlows) { const k = y > TREE.star - 0.3 ? outCubic(span(t, PHASE.star, PHASE.star + 0.5)) : clamp01((st.rise - y + 1.5) / 3); for (let q = 0; q < 3; q++) GC.array[i * 4 + q] = GC0[i * 4 + q] * k; } GC.needsUpdate = true; }
    // 星
    { const T0 = PHASE.star, u = span(t, T0, T0 + 0.5); star.uni.uS.value = starS0 * (u <= 0 ? 0 : outBack(u, 2.6)); st.starK = outCubic(u); st.starFlash = 1 + 2.2 * Math.exp(-Math.max(0, t - T0 - 0.2) * 4) * (t > T0 + 0.05 ? 1 : 0); star.mesh.visible = u > 0; }
  }
  function finish() {
    for (const g of GAS) { g.P.set(g.p0); g.Pa.needsUpdate = true; if (g.N) { g.N.set(g.n0); g.Na.needsUpdate = true; } g.dp = g.dn = false; for (const s of g.segs || []) { s.nrot = false; s.last = s.lu = s.lc = undefined; } }
    for (const s of SEGS) if (s.how === "show") s.mesh.visible = true;
    WA.array.set(W0); WA.needsUpdate = true; for (const c of chains) c.last = undefined;
    if (GC) { GC.array.set(GC0); GC.needsUpdate = true; }
    for (const Q of [BU, FA]) { Q.A.array.set(Q.a0); Q.A.needsUpdate = true; }
    groundMesh.matrix.identity(); groundMesh.matrixWorldNeedsUpdate = true; groundMesh.visible = true;
    for (const h of HE) { if (!h || !h.mesh) continue; const b = baseS.get(h); if (b) h.mesh.scale.copy(b); h.mesh.visible = true; }
    baseS.clear();
    for (const e of world.introExtras) e.show(1);
    snow.uni.uAmt.value = ia.snowWas; st.snowHold = false; smoke.mesh.visible = true;
    st.lightK = 1; st.rise = 99; st.starK = 1; st.starFlash = 1; star.uni.uS.value = starS0; star.mesh.visible = true;
    ia.active = false; ia.hold = null;
  }
  function start(now) { if (ia.active) finish(); ia.snowWas = snow0(); plan(); ia.t0 = now; ia.wait = 4; ia.ok = 0; ia.last = now; ia.hold = null; ia.active = true; apply(0); }
  return {
    get active() { return ia.active; }, get t() { return ia.active ? ia.t : -1; }, PHASE, LEN: INTRO_LEN,
    // 开场头几帧很慢（编着色器、拍灯的阴影）：等画面真的跑起来（连着 4 帧都在 50 毫秒以内）才开始计时，不然录屏时前几秒的动画被跳过去。
    // 帧间隔老在 50 毫秒上下（机器慢、窗口在后台被降频）的时候 4 帧凑不齐：连着 10 帧都在 100 毫秒以内也算跑起来了
    play(now) { start(now); },
    stop: finish,
    // 调试：钉在某一刻（不在播就先开始播）；resume() 从钉住的那一刻接着播
    seek(t) { if (!ia.active) start(performance.now() / 1000); ia.wait = 0; ia.hold = t; apply(t); },
    resume(now = performance.now() / 1000) { if (ia.hold === null) return; ia.t0 = now - LEAD - ia.hold; ia.hold = null; },
    info: () => ({ segs: SEGS.length, chains: chains.length, bulbs: BU.n, fairy: FA.n, kinds: SEGS.reduce((o, s) => ((o[s.kind || s.how] = (o[s.kind || s.how] || 0) + 1), o), {}) }),
    // 返回：动画进行到哪儿（秒）、播完没有
    update(now) { if (!ia.active) return { active: false };
      if (ia.hold !== null) { apply(ia.hold); return { active: true, t: ia.hold }; }
      if (ia.wait > 0) { const d = now - ia.last; ia.ok = d < 0.1 ? ia.ok + 1 : 0; ia.wait = ia.ok >= 10 ? 0 : d < 0.05 ? ia.wait - 1 : 4; ia.last = now; ia.t0 = now; apply(0); return { active: true, t: 0 }; }
      const t = now - ia.t0 - LEAD;      // 开头留一小段黑场（录屏好起头）
      if (t >= INTRO_LEN + 0.3) { finish(); return { active: false, done: true }; } apply(Math.max(0, t)); return { active: true, t: Math.max(0, t) }; },
  };
}
