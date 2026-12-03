// 两个人：一个听键盘 / 摇杆（cfg.ctrl），另一个跟着、配合动作（cfg.act）：
//   free  各走各的：另一个人在岛上随便溜达，走到一处站一会儿，看看树、看看你
//   hand  牵手：并排走（她在你右手边），两只牵着的手伸过去握在一起，步子对上；站着的时候偶尔转头看对方
//   hug   拥抱：你一停下，对方走到你面前，两人面对面抱住（胳膊往前环），头歪一点，冒几颗小爱心；一走就松开、跟上
//   watch 一起看树：停下来以后并排站着、一起朝树，抬头看树顶的星，隔一会儿头靠过去
//   dance 转圈圈：停下来以后面对面拉着双手，绕着两人中间那一点转圈，一蹦一蹦
// update(dt, t) 每帧调：算出两个人各自的 drive，再调 hero.step。
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function makeCouple(world, heroes, cfg, fx) {
  const TREE = world.TREE, st = { still: 0, wander: null, wanderT: 0, spinA: 0, spinK: 0, heartT: 0 };
  // 朝一点走：离得远就走（远了跑），到了就停
  const seek = (h, x, z, sp = 1.15, stop = 0.04) => { const dx = x - h.x, dz = z - h.z, d = Math.hypot(dx, dz); if (d < stop) return null; const v = Math.min(d > 1.2 ? 2.4 : sp, d * 4.5); return [dx / d * v, dz / d * v]; };
  const faceTo = (h, x, z) => Math.atan2(x - h.x, z - h.z);
  const towardTree = (h) => faceTo(h, TREE.x, TREE.z);
  // 在某人身边一点（side = 1 右手边；front = 往前）：按这个人现在的朝向
  const beside = (h, side, front = 0, dist = 0.36) => { const c = Math.cos(h.yaw), s = Math.sin(h.yaw); return [h.x + c * side * dist + s * front, h.z - s * side * dist + c * front]; };
  // 那一点能不能站（站不了就退回到直接跟在身后）
  const ok = (x, z) => !world.blocked(x, z, 0.16);
  const avoidOf = (o) => (x, z) => Math.hypot(x - o.x, z - o.z) < 0.26;
  function pickWander(h) { for (let n = 0; n < 30; n++) { const a = Math.random() * Math.PI * 2, r = 2.8 + Math.random() * 3.2, x = TREE.x + Math.sin(a) * r, z = TREE.z + Math.cos(a) * r; if (ok(x, z) && Math.hypot(x - h.x, z - h.z) > 1) return [x, z]; } return [h.x, h.z]; }
  const two = () => cfg.two && heroes[1];
  function update(dt, t) {
    const A = heroes[cfg.two ? cfg.ctrl : 0], B = two() ? heroes[1 - cfg.ctrl] : null;
    const vA = A.input(), act = cfg.act;
    st.still = vA ? 0 : st.still + dt;
    const together = B && act !== "free" && Math.hypot(A.x - B.x, A.z - B.z) < 0.7;
    const settled = st.still > 0.45;
    let dA = { v: vA, avoid: B && (act === "free" || !together) ? avoidOf(B) : null }, dB = {};
    if (B) {
      if (act === "free") {
        st.wanderT -= dt; if (!st.wander || st.wanderT <= 0) { st.wander = pickWander(B); st.wanderT = 5 + Math.random() * 6; }
        const v = seek(B, st.wander[0], st.wander[1], 0.85, 0.08); dB = { v, avoid: avoidOf(A), face: v ? undefined : (st.wanderT % 6 < 3 ? towardTree(B) : faceTo(B, A.x, A.z)) };
      } else if (act === "hand" || !settled) {
        // 并排：在 A 的右手边；那儿站不了就到左手边，再不行跟在后面
        let side = 1, p = beside(A, 1); if (!ok(p[0], p[1])) { p = beside(A, -1); side = -1; } if (!ok(p[0], p[1])) { p = beside(A, 0, -0.42, 0); side = 0; }
        const v = seek(B, p[0], p[1], vA ? Math.hypot(vA[0], vA[1]) * 1.15 + 0.3 : 1.15, 0.03);
        const hold = act === "hand" && side !== 0 && Math.hypot(B.x - p[0], B.z - p[1]) < 0.18;
        dB = { v, face: A.yaw, sync: hold && A.moving ? A : null };
        if (hold) {
          // 牵着的手：A 的右手（side = 1）/ 左手，B 的另一只；胳膊往对方那边伸一点、稍微往前
          const armA = [-0.45, side * 0.33], armB = [-0.45, -side * 0.33], looking = !A.moving && (t % 7) < 2.2;
          dA.pose = { k: 1, [side > 0 ? "armR" : "armL"]: armA, head: looking ? [0.02, side * 0.55, 0] : undefined };
          dB.pose = { k: 1, [side > 0 ? "armL" : "armR"]: armB, head: looking ? [0.02, -side * 0.55, 0] : undefined };
          if (!A.moving) dB.face = A.yaw;
        }
      } else if (act === "hug") {
        // 抱的位置停下来那一刻定住：A 不动，B 走到 A 朝 B 那个方向 0.27 格的地方（不然 A 转身、位置跟着转，追不上）
        if (!st.hugDir) { const dx = B.x - A.x, dz = B.z - A.z, d = Math.hypot(dx, dz) || 1; st.hugDir = [dx / d, dz / d]; if (!ok(A.x + st.hugDir[0] * 0.27, A.z + st.hugDir[1] * 0.27)) st.hugDir = [Math.sin(A.yaw), Math.cos(A.yaw)]; }
        const p = [A.x + st.hugDir[0] * 0.27, A.z + st.hugDir[1] * 0.27], v = seek(B, p[0], p[1], 1.0, 0.02), close = Math.hypot(B.x - p[0], B.z - p[1]) < 0.06;
        dB = { v, face: faceTo(B, A.x, A.z) }; dA.face = faceTo(A, B.x, B.z);
        if (close) { const hug = { k: 1, armL: [-1.25, 0.42], armR: [-1.25, -0.42], body: [0.1, 0], head: [0.08, 0, 0.18] };
          dA.pose = hug; dB.pose = { ...hug, head: [0.08, 0, -0.18] };
          st.heartT -= dt; if (st.heartT <= 0) { st.heartT = 0.5 + Math.random() * 0.6; const m = [(A.x + B.x) / 2, 0.95, (A.z + B.z) / 2]; fx.spark.emit(m, 3, { cols: [[3, 0.6, 1.2], [3, 1.2, 1.6]], spd: 0.25, up: 0.5, life: 1.6, size: 1.5, kind: 1, ground: -9 }); } }
      } else if (act === "watch") {
        const p = beside(A, 1, 0, 0.34), v = seek(B, p[0], p[1], 1.0, 0.03);
        dA.face = towardTree(A); dB = { v, face: towardTree(B) };
        const lean = (t % 9) > 5 ? 1 : 0;
        dA.pose = { k: 1, head: [-0.32, 0, lean * -0.16], armR: [-0.12, 0.3] }; dB.pose = { k: 1, head: [-0.32, 0, lean * 0.16], armL: [-0.12, -0.3] };
      } else if (act === "dance") {
        // 两人中间那一点（停下来那一刻定住）为圆心转
        if (!st.center || st.still < 0.5) { st.center = [(A.x + B.x) / 2, (A.z + B.z) / 2]; st.spinA = Math.atan2(A.x - st.center[0], A.z - st.center[1]); st.spinK = 0; }
        st.spinK = Math.min(1, st.spinK + dt / 1.5); st.spinA += dt * 2.2 * st.spinK;
        const R = 0.21, c = st.center, pa = [c[0] + Math.sin(st.spinA) * R, c[1] + Math.cos(st.spinA) * R], pb = [c[0] - Math.sin(st.spinA) * R, c[1] - Math.cos(st.spinA) * R];
        const hop = Math.abs(Math.sin(t * 6.6)) * 0.035 * st.spinK, pose = { k: 1, armL: [-1.05, 0.12], armR: [-1.05, -0.12], hop, head: [-0.06, 0, 0] };
        dA = { face: faceTo(A, c[0], c[1]), pose }; dB = { face: faceTo(B, c[0], c[1]), pose };
        // 两个人直接沿着圆挪（不走路：脚下一蹦一蹦）；圈上有东西挡着就不转
        if (ok(pa[0], pa[1]) && ok(pb[0], pb[1])) { const k = Math.min(1, dt * 6); A.x += (pa[0] - A.x) * k; A.z += (pa[1] - A.z) * k; B.x += (pb[0] - B.x) * k; B.z += (pb[1] - B.z) * k; }
      }
      if (act !== "dance" || !settled) st.center = null;
      if (act !== "hug" || !settled) st.hugDir = null;
    }
    A.step(dt, t, dA);
    if (B) B.step(dt, t, dB);
    return A;
  }
  return { update, get lead() { return heroes[cfg.two ? cfg.ctrl : 0]; } };
}
