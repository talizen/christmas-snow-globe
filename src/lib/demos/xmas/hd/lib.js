// HD-2D 画面层公共库：常量、噪声、太阳和“进光口”数据、所有材质共用的光照着色器库。
// 世界坐标：x = 地图列，z = 地图行（往南为正），y = 高度，单位都是“格”，不做任何变形。
// 相机是俯角 45° 的正交相机，竖直方向的视野按 sin45° 收窄 → 画面位置 =（x, z − y），和 FC 的斜投影逐格一致。
import * as THREE from "three";

export const T = 32;                                        // 贴图密度：每格 32 个贴图像素（FC 的 2 倍），最近邻采样
export const REG = { x0: -9, z0: -9, w: 36, h: 36 };        // 地面图集 / 环境光图覆盖的格子范围（镜头能看到的全部）
export const WALL_H = 1.5;                                  // 墙剖切高度：原版墙面 1.5 格 + 墙顶 0.5 格
export const NPL = 12, NOP = 6, NACT = 8, NSP = 8;      // NSP = 夜里的动态灯（探照灯光锥 / 身边一圈光）几盏：web/hd/night.js 每帧挑
// 室内灯的静态阴影图集：每盏灯 6 个面（3×2 排一块），最多 8 盏灯排成 4×2 块；存的是“离灯多远 / PLS_RANGE”。
// 每面 512 像素：离灯 3 格远的地方，一个阴影像素 ≈ 0.012 格（不到画面上 1 个像素），楼梯踏步这种 0.06 格高的小东西也分得清。
export const PLS = { face: 512, range: 8, tan: 1.06, cols: 4, rows: 2 };

// 太阳：东偏南 25°、仰角 40°（光往西偏北走）。朝南的墙面是掠射光，墙顶最亮，影子往左上方落。
const AZ = 25 * Math.PI / 180, EL = 36 * Math.PI / 180;
export const SUN = new THREE.Vector3(Math.cos(EL) * Math.cos(AZ), Math.sin(EL), Math.cos(EL) * Math.sin(AZ));
export const SUN_DEF = { az: 25, el: 36 };
// 改太阳方向（度）：az = 从正东往南转多少（0 = 正东，90 = 正南，180 = 正西，270 = 正北），el = 仰角。SUN 这个向量原地改，用到它的地方（阴影相机、进光口）下一帧就跟上。
// 方位角避开正好对着坐标轴的那几个值（进光口那套算法要除以方向分量）
export function setSunDir(az, el) {
  let a = ((az % 360) + 360) % 360; const q = a % 90; if (q < 0.4) a += 0.4 - q; else if (q > 89.6) a -= q - 89.6;
  const ar = a * Math.PI / 180, er = clamp(el, 12, 80) * Math.PI / 180;
  SUN.set(Math.cos(er) * Math.cos(ar), Math.sin(er), Math.cos(er) * Math.sin(ar));
  return SUN;
}

// 进光口：屋里有屋顶，太阳只能从这些口子进来（解析计算，不靠阴影图里的屋顶）。
// axis 0 = 平面 x=c（a = z，b = y）；1 = 平面 z=c（a = x，b = y）；2 = 平面 y=c（a = x，b = z）。na / nb = 窗棂把口子分成几格。
export const OPENINGS = [
  { axis: 0, c: 10.9, a0: 6.04, a1: 9.46, b0: 0, b1: 1.62, na: 0, nb: 0 },      // 东侧车库口（卷帘门卷上去了）
  { axis: 0, c: 10.9, a0: 6.04, a1: 9.46, b0: 1.74, b1: 3.2, na: 6, nb: 2 },    // 车库口上方的一排气窗（在剖切面以上，看不见，但窗格的影子落在大厅地上）
  { axis: 0, c: 10.5, a0: 10.5, a1: 13.3, b0: 1.56, b1: 2.7, na: 4, nb: 2 },    // 工作间东墙的高窗
  { axis: 0, c: 9.5, a0: 3.35, a1: 5.05, b0: 1.56, b1: 2.55, na: 3, nb: 2 },    // 店面东墙的高窗（外面是树，漏下来的是碎光）
  { axis: 1, c: 14.9, a0: 6.06, a1: 6.94, b0: 0, b1: 1.9, na: 0, nb: 0 },       // 南门
];
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// 和着色器里的 hdOpen 同一套算法（烘环境光图时在 CPU 上用）。list = 哪一层的进光口（不给 = 一层）
export function openAt(x, y, z, list = OPENINGS) {
  let v = 0;
  for (const o of list) {
    let t, qa, qb;
    if (o.axis === 0) { t = (o.c - x) / SUN.x; qa = z + SUN.z * t; qb = y + SUN.y * t; }
    else if (o.axis === 1) { t = (o.c - z) / SUN.z; qa = x + SUN.x * t; qb = y + SUN.y * t; }
    else { t = (o.c - y) / SUN.y; qa = x + SUN.x * t; qb = z + SUN.z * t; }
    if (t <= 0) continue;
    const w = 0.012 + t * 0.009;
    const m = sstep(o.a0 - w, o.a0 + w, qa) * sstep(o.a1 + w, o.a1 - w, qa) * sstep(o.b0 - w, o.b0 + w, qb) * sstep(o.b1 + w, o.b1 - w, qb);
    if (m > v) v = m;
  }
  return v;
}

// ---- 随机数 / 噪声（确定性）----
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function hash2(x, y, s = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function vnoise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 4, s = 0) { let a = 0.5, f = 1, r = 0, n = 0; for (let i = 0; i < oct; i++) { r += a * vnoise(x * f, y * f, s + i * 17); n += a; a *= 0.5; f *= 2.03; } return r / n; }
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = sstep;
export const srgb2lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };

// 可平铺的平滑噪声贴图（风、云影、空气里的灰尘浓度都从它取）
export function makeNoiseTexture() {
  const N = 256, d = new Uint8Array(N * N * 4);
  const pn = (x, y, per, s) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = (i) => ((i % per) + per) % per;
    const a = hash2(w(xi), w(yi), s), b = hash2(w(xi + 1), w(yi), s), c = hash2(w(xi), w(yi + 1), s), e = hash2(w(xi + 1), w(yi + 1), s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
  };
  for (let ch = 0; ch < 4; ch++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let r = 0, a = 0.5, n = 0, per = 4 + ch;
    for (let o = 0; o < 5; o++) { r += a * pn(x / N * per, y / N * per, per, 91 + ch * 13 + o); n += a; a *= 0.5; per *= 2; }
    d[(y * N + x) * 4 + ch] = clamp(Math.round(((r / n - 0.5) * 1.9 + 0.5) * 255), 0, 255);
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

// ---- 共用 uniform ----
export function makeUniforms() {
  const v4 = (n) => Array.from({ length: n }, () => new THREE.Vector4(0, 0, 0, 0));
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat); white.needsUpdate = true;
  const zero = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat); zero.needsUpdate = true;
  const U = {
    uShadow: { value: white }, uShadowM: { value: new THREE.Matrix4() }, uShadowP: { value: new THREE.Vector4(1 / 4096, 1, 0.001, 0.02) }, uShadowQ: { value: new THREE.Vector4(0.004, 0.0004, 0.006, 0) },
    uSunDir: { value: SUN.clone() }, uSunCol: { value: new THREE.Color(2.1, 1.62, 1.05) },      // 室外按压一档曝光来打光；进到屋里的阳光再乘 uFx.w（屋里屋外各自曝光，光斑才有层次）
    uSkyCol: { value: new THREE.Color(0.3, 0.46, 0.8) }, uGndCol: { value: new THREE.Color(0.4, 0.33, 0.2) }, uSkyAmb: { value: new THREE.Color(0.29, 0.39, 0.6) },
    uViewDir: { value: new THREE.Vector3(0, 0.7071, 0.7071) }, uCamR: { value: new THREE.Vector3(1, 0, 0) }, uCamU: { value: new THREE.Vector3(0, 0.7071, -0.7071) },
    uLM: { value: white }, uReg: { value: new THREE.Vector4(REG.x0, REG.z0, REG.w, REG.h) },
    // 时间更替（tod.js）：环境光图里“露天”的那部分（alpha = 0）每帧乘 (1 + uLmD)，天色一变地面、草、外墙跟着变，不用重烘；0 = 白天锚点（和以前一样）。
    // 写成“差值”：哪种材质没带这个 uniform（值 = 0）画面也不变。uEmis = 自发光倍数（屏幕、灯罩、霓虹；夜里调高），所有世界材质共用这一个。
    uLmD: { value: new THREE.Vector3(0, 0, 0) }, uEmis: { value: 2.5 }, uLampK: { value: 0 },      // uLampK = 灯亮几成（0 白天 … 1 夜里）：只在夜里亮的光晕（窗户里透出来的灯光）按它乘
    uNoise: { value: white }, uTime: { value: 0 }, uFx: { value: new THREE.Vector4(0.58, 0.5, 0, 1.85) },
    uSPp: { value: v4(NSP) }, uSPd: { value: v4(NSP) }, uSPc: { value: v4(NSP) },      // 夜里的动态灯（hd/night.js）：p = 位置 + 半径；d = 光锥朝向 + cos(半角)（≤ -1 = 一圈光，不分方向）；c = 颜色 × 强度
    uPLp: { value: v4(NPL) }, uPLc: { value: v4(NPL) }, uOpA: { value: v4(NOP) }, uOpB: { value: v4(NOP) }, uActor: { value: v4(NACT) },
    // 室内里的一块露天平台（楼顶露台）：环境光图的“室内”只按平面位置分，这块会被当成室内、照不到太阳。
    // uOutB = 平台的平面范围 (x0, x1, z0, z1)，uOutY = 平台面高度：范围内、这个高度以上的像素按室外打光（默认 x0 > x1 的空范围 = 不起作用）
    uOutB: { value: new THREE.Vector4(1, 0, 1, 0) }, uOutY: { value: 0 },
    // 阴影的采样次数（性能档）：x = 太阳阴影找遮挡物（最多 12）、y = 太阳阴影过滤（最多 16）、z = 点光源阴影外圈（最多 6）。0 = 用最多那一档（原画质）。
    // 每像素的采样转角是随机的，降到 8 / 12 / 3 抖动以后看不出差别（office 为了 120 fps 用的这一档）
    uHdQ: { value: new THREE.Vector4(0, 0, 0, 0) },
    // 远景雾（scene.js 世界材质）：uFogP = 中心 x, z, 从多远开始, 多远全淡进 uFogC；w ≤ 0 = 不起雾
    uFogC: { value: new THREE.Color(0, 0, 0) }, uFogP: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWind: { value: new THREE.Vector4(-0.94, -0.34, 1, 0) },                // xy = 风向（往西偏北吹），z = 强度
    tRefl: { value: white }, uReflM: { value: new THREE.Matrix4() }, uReflK: { value: 0 },   // 地面镜面倒影（后期那边每帧先画一张倒影图）
    uPLS: { value: white }, uPLsh: { value: new Array(NPL).fill(0) },       // 室内灯的静态阴影图集；每盏灯用图集里的第几块（0 = 这盏灯没有阴影，否则 = 块号 + 1）
    uPxOff: { value: new THREE.Vector2() },                                 // 镜头在世界里走过了多少个像素（把抖动图案钉在世界上用）
    uActTex: { value: white },                                              // 人物剪影图集（灯光下人物的影子按剪影算）
    // 多层楼共用一个世界：镜头在二楼时，y 低于 uLvl.x 的东西（楼下的院子、草、一层外墙）按“地面那一层”的环境光图 uLMg 受光，
    // 其余按当前这一层的 uLM。一层自己用时 uLvl.x = −1000（全部走 uLM，和只有一层时完全一样）。
    uLMg: { value: white }, uLvl: { value: new THREE.Vector4(-1000, 1000, 0, 0) },
    // 植被互动场（trample.js）：草 / 灌木被人压弯、拨开的程度和速度；建好之前是一张全 0 的图（谁都不弯）
    tTrG: { value: zero }, tTrB: { value: zero },
    // 世界地图（透视的环绕镜头）用的几样；别的地图保持默认值 = 完全不起作用：
    uFar: { value: new THREE.Vector4(0, 0, 1e6, 1e6 + 1) },                 // 草叶淡出：离 (x, y) 这一点 z 格开始变矮、w 格缩没（远处的草叶本来就比一个像素还小，不画）
    uSky0: { value: new THREE.Color(0.2, 0.4, 0.82) }, uSky1: { value: new THREE.Color(1.0, 0.82, 0.6) }, uSky2: { value: new THREE.Vector4(1.4, 0.95, 0.55, 1) },      // 天顶色、地平线上的雾色、太阳那一侧的光晕（rgb + 强度）
    uFog: { value: new THREE.Vector4(0, 0.3, 0, 1) },                       // 远景雾：x 浓度（0 = 没有）、y 随高度衰减、z 雾面高度、w 最浓时盖住多少
    uFogB: { value: new THREE.Vector4(0, 0, 0, 0) },                        // x = 离相机多少格以内不起雾
    uCamPos: { value: new THREE.Vector3(0, 60, 60) },                       // 相机位置（透视相机才有意义：水面、地形的高光按每个像素自己的视线算）
    // 带水的地图（现在只有世界地图）：后期那边先把“没有水的画面”拷一张（rgb = 颜色，a = 那个像素的地面比水面高多少格），水面着色器透过它看水底、找岸上的倒影；
    // uWVP = 这一帧相机的“世界 → 画面”矩阵。别的地图不画水面，这两样没人用。
    tWScene: { value: zero }, uWVP: { value: new THREE.Matrix4() },
    // 地牢式剖切（洞穴等有岩体的地图上原地开打时，web/nb/view.js 设）：世界材质里，从这一点顺着视线往里看、落在战场那一圈（x, z 圆心，z 分量 = 半径）里的岩体不画，
    // w = 剖开多少（0 = 完全不剖，平时就是 0，着色器整段跳过）；uCut2.x = 地面高（地面本身不剖）
    uCut: { value: new THREE.Vector4(0, 0, 1, 0) }, uCut2: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  setOpenings(U, OPENINGS);
  return U;
}
// 把一层楼的进光口装进着色器（换楼层时调）
export function setOpenings(U, list) {
  for (let i = 0; i < NOP; i++) {
    const o = list[i];
    if (!o) { U.uOpA.value[i].set(-1, 0, 0, 0); U.uOpB.value[i].set(0, 0, 0, 0); continue; }
    U.uOpA.value[i].set(o.axis, o.c, o.a0, o.a1); U.uOpB.value[i].set(o.b0, o.b1, o.na, o.nb);
  }
}

// ---- 天色（世界地图的天空、远景雾、水面映的天都取它，颜色才对得上）----
// 用到的 uniform（uSunDir, uSky0, uSky1, uSky2）由引用它的着色器自己声明：GLSL_LIB 里声明过了，后期那几趟不带 GLSL_LIB 的各自声明。
// hdSky = 朝 d 方向看到的天；hdSkyFog = 那个方向远处的雾色（地平线那一圈的颜色 + 迎着太阳的暖光，不含天顶的蓝）
export const GLSL_SKY = /* glsl */`
vec3 hdSky(vec3 d){
  float y = max(d.y, 0.), s = max(dot(d, uSunDir), 0.);
  vec3 c = mix(uSky1, uSky0, pow(smoothstep(0., .5, y), .6));
  c += uSky2.rgb * (pow(s, 5.) * .32 + pow(s, 40.) * .8) * uSky2.a * (1. - .6 * smoothstep(.15, .6, y));
  float nk = smoothstep(.1, .04, uSky0.b);      // 天顶够黑 = 夜里（时间更替）：出星星；主光方向上那一小团最亮的就是月亮
  if (nk > 0.) { vec3 q = floor(d * 170.); float h = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453); c += vec3(.8, .86, 1.) * step(.9972, h) * (.4 + .6 * fract(h * 91.7)) * nk * smoothstep(.02, .3, d.y); c += uSky2.rgb * smoothstep(.9994, .9997, s) * 1.6 * uSky2.a * nk; }
  return c;
}
vec3 hdSkyFog(vec3 d){
  float s = max(dot(normalize(vec3(d.x, 0., d.z) + vec3(1e-4, 0., 0.)), normalize(vec3(uSunDir.x, 0., uSunDir.z))), 0.);
  return uSky1 * (.86 + .14 * smoothstep(-.3, .3, d.y)) + uSky2.rgb * (pow(s, 4.) * .3 + pow(s, 24.) * .35) * uSky2.a;
}
`;
// ---- 光照着色器库（顶点 / 片元都能用；片元专用的软阴影另放）----
export const GLSL_LIB = /* glsl */`
#define NPL ${NPL}
#define NOP ${NOP}
#define NACT ${NACT}
#define NSP ${NSP}
uniform sampler2D uShadow; uniform mat4 uShadowM; uniform vec4 uShadowP; uniform vec4 uShadowQ;
uniform vec3 uSunDir, uSunCol, uSkyCol, uGndCol, uSkyAmb, uViewDir, uCamR, uCamU;
uniform vec4 uFar, uSky2, uFog; uniform vec3 uSky0, uSky1, uCamPos;
${GLSL_SKY}
uniform sampler2D uLM; uniform vec4 uReg; uniform vec3 uLmD;
uniform sampler2D uNoise; uniform float uTime; uniform vec4 uFx; uniform vec4 uWind;
uniform vec4 uPLp[NPL]; uniform vec4 uPLc[NPL]; uniform vec4 uSPp[NSP]; uniform vec4 uSPd[NSP]; uniform vec4 uSPc[NSP];
uniform vec4 uOpA[NOP]; uniform vec4 uOpB[NOP];
uniform vec4 uOutB; uniform float uOutY; uniform vec4 uHdQ;
uniform vec4 uActor[NACT];
uniform sampler2D uPLS; uniform float uPLsh[NPL]; uniform sampler2D uActTex; uniform vec2 uPxOff;
uniform sampler2D uLMg; uniform vec4 uLvl;
const float PLS_RANGE = ${PLS.range.toFixed(1)}, PLS_TAN = ${PLS.tan};
float hdShTap(vec2 uv){ return unpackRGBAToDepth(texture2D(uShadow, uv)); }
const vec2 HDP8[8] = vec2[8](vec2(-.326, -.406), vec2(-.840, -.074), vec2(-.696, .457), vec2(-.203, .621), vec2(.962, -.195), vec2(.473, -.480), vec2(.519, .767), vec2(.185, -.893));
// 草、叶子、花用的阴影：8 次采样，每根草自己转一个角度 → 结果是连续的，影子边缘经过时不会一格一格地跳
float hdShadowV(vec3 p, float rnd){
  vec4 c = uShadowM * vec4(p, 1.);
  if (c.x < .003 || c.x > .997 || c.y < .003 || c.y > .997 || c.z > 1.) return 1.;
  float z = c.z - uShadowP.z, r = uShadowQ.y * 9., a = rnd * 6.2832, cs = cos(a), sn = sin(a), s = 0.; mat2 R = mat2(cs, sn, -sn, cs);
  for (int i = 0; i < 8; i++) s += step(z, hdShTap(c.xy + R * HDP8[i] * r));
  return s * .125;
}
// 灯 fi 的阴影图：朝 d 方向（灯 → 受光点）看过去，最近的遮挡物有多远
float hdPLTap(float fi, vec3 d){
  vec3 a = abs(d); float ma = max(a.x, max(a.y, a.z)), f; vec2 uv;
  if (ma == a.x) { if (d.x > 0.) { uv = vec2(d.z, d.y); f = 0.; } else { uv = vec2(-d.z, d.y); f = 1.; } }
  else if (ma == a.y) { if (d.y > 0.) { uv = vec2(d.x, d.z); f = 2.; } else { uv = vec2(d.x, -d.z); f = 3.; } }
  else { if (d.z > 0.) { uv = vec2(-d.x, d.y); f = 4.; } else { uv = vec2(d.x, d.y); f = 5.; } }
  uv = uv / (ma * PLS_TAN) * .5 + .5;
  vec2 cell = vec2(mod(f, 3.) + mod(fi, 4.) * 3., floor(f / 3.) + floor(fi * .25) * 2.);
  return unpackRGBAToDepth(texture2D(uPLS, (cell + uv) / vec2(12., 4.)));
}
// 灯光下的静态阴影（家具、楼梯、墙）：四次采样，采样点散开的角度随距离放大 → 离遮挡物越远影子越虚
// 返回 x = 没被挡住的比例，y = 遮挡物离受光点近不近（1 = 紧挨着，比如楼梯踏步、桌腿；0 = 隔着老远的一堵墙）。
// 图里存的是遮挡物的“背面”（受光的正面不在图里），所以比较时几乎不用留余量：只留 0.005 格，防的是和背面正好贴在同一个平面上的地面。
// （原先留了 0.028 格、受光点还往外推了 0.03 格，楼梯踏步才 0.06-0.14 格高 → 踏步根上漏出一条亮边。）
// 背着灯的面不查图，直接算被挡住：它自己就是那个遮挡物。
vec2 hdPLShadow(float fi, vec3 q, vec3 Ng, vec3 L, float rnd){
  vec3 d = q - L; float dl = length(d), zr = dl / PLS_RANGE - .0006;
  float face = smoothstep(-.02, .1, -dot(Ng, d) / dl);
  if (face <= 0.) return vec2(0., .7);
  vec3 t1 = normalize(cross(d, vec3(.3, .9, .32))), t2 = cross(d / dl, t1);
  float a = rnd * 6.2832, sp = dl * .011, s = 0., g = 0.;
  float z0 = hdPLTap(fi, d); if (z0 < zr) g += (zr - z0) * 2.; else s += 2.;
  // 外圈 n 次（uHdQ.z，默认 6）：随机转角 rnd 每像素不同，降到 3 次抖动后看不出差别
  int n = uHdQ.z > .5 ? int(uHdQ.z) : 6; float fn = float(n), N = fn + 2.;
  for (int k = 0; k < 6; k++){ if (k >= n) break; float an = a + float(k) * 6.2832 / fn, rr = sp * (mod(float(k), 2.) < .5 ? 1. : .55), z = hdPLTap(fi, d + (t1 * cos(an) + t2 * sin(an)) * rr); if (z < zr) g += zr - z; else s += 1.; }
  float gk = s < N - .5 ? smoothstep(1.7, .2, g / (N - s) * PLS_RANGE) : 0.;
  return vec2(s / N * face, mix(.7, gk, face));
}
float hdActAlpha(int i, vec2 uv){
  vec2 c = vec2(mod(float(i), 4.), floor(float(i) * .25));
  return texture2D(uActTex, (c * 18. + 1. + clamp(uv, 0., 1.) * 16.) / vec2(72., 36.)).r;
}
// 人物挡灯：从受光点朝灯看过去，视线穿没穿过人物的剪影（人物当成一块正对着灯的立牌；灯按挂在天花板上算，影子不至于拖得没边）。
// 离人物越远影子越虚、越淡。
float hdActorShadow(vec3 p, vec3 L){
  float s = 1.;
  for (int i = 0; i < NACT; i++){
    vec4 a = uActor[i]; if (a.w <= 0.) continue;
    vec2 h = p.xz - a.xz; if (dot(h, h) > 7.3) continue;
    vec3 Lv = vec3(L.x, max(L.y, a.y + 2.25), L.z);
    vec2 n2 = Lv.xz - a.xz; float nl = length(n2); if (nl < .04) continue; n2 /= nl;
    vec3 dir = Lv - p; float den = dot(dir.xz, n2); if (den < 1e-4) continue;
    float t = dot(a.xz - p.xz, n2) / den; if (t <= .002 || t >= 1.) continue;
    vec3 H = p + dir * t; float v = H.y - a.y; if (v < -.02 || v > 1.02) continue;
    float u = dot(H.xz - a.xz, vec2(n2.y, -n2.x)) + .5; if (u < -.12 || u > 1.12) continue;
    float far = length(H - p), sp = .018 + far * .055;
    float al = (hdActAlpha(i, vec2(u - sp, v)) + hdActAlpha(i, vec2(u + sp, v)) + hdActAlpha(i, vec2(u, v - sp)) + hdActAlpha(i, vec2(u, v + sp)) + hdActAlpha(i, vec2(u, v)) * 2.) / 6.;
    s *= 1. - al * smoothstep(2.4, .15, far);
  }
  return s;
}
// 一次采样的硬阴影（顶点阶段、体积光用）
float hdShadowHard(vec3 p){
  vec4 c = uShadowM * vec4(p, 1.);
  if (c.x < .003 || c.x > .997 || c.y < .003 || c.y > .997 || c.z > 1.) return 1.;
  return step(c.z - uShadowP.z, hdShTap(c.xy));
}
// 四次采样的软一点的阴影（草、叶子用）
float hdShadow4(vec3 p){ return hdShadowV(p, fract(p.x * 7.31 + p.z * 3.17)); }
// 云影：两层慢慢飘的噪声
float hdCloud(vec2 xz){
  vec2 u = xz * .05 + uTime * vec2(-.0625, -.025);      // 2026-11-21 用户嫌云影不明显：原来噪声 48 格一周期、一块云比整个画面还大看不出在动 → 20 格一周期（一块云 5-8 格）、飘 1.35 格 / 秒、更深（uFx.x 0.42 → 0.58）、边更利
  float c = texture2D(uNoise, u).r * .62 + texture2D(uNoise, u * 2.6 + .37).g * .38;
  return 1. - uFx.x * smoothstep(.47, .6, c);
}
// 屋里某点朝太阳看过去，是不是正好穿过某个进光口（带随距离变宽的半影和窗棂）
float hdOpen(vec3 p){
  float v = 0.;
  for (int i = 0; i < NOP; i++){
    vec4 A = uOpA[i], B = uOpB[i]; if (A.x < -.5) continue;
    float t; vec2 q;
    if (A.x < .5) { t = (A.y - p.x) / uSunDir.x; q = vec2(p.z + uSunDir.z * t, p.y + uSunDir.y * t); }
    else if (A.x < 1.5) { t = (A.y - p.z) / uSunDir.z; q = vec2(p.x + uSunDir.x * t, p.y + uSunDir.y * t); }
    else { t = (A.y - p.y) / uSunDir.y; q = vec2(p.x + uSunDir.x * t, p.z + uSunDir.z * t); }
    if (t <= 0.) continue;
    float w = .012 + t * .009;
    float m = smoothstep(A.z - w, A.z + w, q.x) * smoothstep(A.w + w, A.w - w, q.x) * smoothstep(B.x - w, B.x + w, q.y) * smoothstep(B.y + w, B.y - w, q.y);
    if (m > .001 && B.z > .5) {
      float ca = (A.w - A.z) / B.z, da = abs(fract((q.x - A.z) / ca + .5) - .5) * ca;
      float cb = (B.y - B.x) / max(B.w, 1.), db = abs(fract((q.y - B.x) / cb + .5) - .5) * cb;
      float bw = .03, k = min(1., bw / (w * .8));
      m *= 1. - k * (1. - smoothstep(max(bw - w, 0.), bw + w, da));
      if (B.w > 1.5) m *= 1. - k * (1. - smoothstep(max(bw - w, 0.), bw + w, db));
    }
    v = max(v, m);
  }
  return v;
}
// 人物脚下的接触阴影
float hdContact(vec3 p){
  float k = 0.;
  for (int i = 0; i < NACT; i++){
    vec4 a = uActor[i]; if (a.w <= 0.) continue;
    float dy = p.y - a.y; if (dy < -.1 || dy > .35) continue;
    vec2 d = (p.xz - a.xz - vec2(-.03, -.01)) * vec2(1., 1.9); float l = length(d);
    k = max(k, smoothstep(a.w, a.w * .12, l) * .62 + smoothstep(a.w * .5, a.w * .1, l) * .38);
  }
  return 1. - uFx.y * k;
}
vec4 hdLmT(vec4 v){ v.rgb *= vec3(1.) + uLmD * (1. - v.a); return v; }      // 露天部分跟着天色走（时间更替）
vec4 hdLM(vec2 xz){ return hdLmT(texture2D(uLM, (xz - uReg.xy) / uReg.zw)); }
// 按高度挑环境光图：比当前楼层低的东西（从二楼往下看到的院子、草地、一层外墙）用地面那一层的图
// 三层：≥ uLvl.x = 当前楼层；uLvl.y 到 uLvl.x 之间 = 楼下的屋面、屋檐、外墙上半截，一律按露天算（那张地面图在一层房间的范围里记的是室内）；再往下 = 地面那一层
// 只在最后一处返回（三条分支各自 return 时，Windows 上 D3D 编译器报 X4000“f_hdLM3 可能没赋值”，11-23 补跑记过）；算出来的值和原来一样
vec4 hdLM3(vec3 p){ vec2 uv = (p.xz - uReg.xy) / uReg.zw; vec4 r = vec4(uSkyAmb, 0.); if (p.y >= uLvl.x) r = hdLmT(texture2D(uLM, uv)); else if (p.y <= uLvl.y) r = hdLmT(texture2D(uLMg, uv)); return r; }
vec3 hdBrdf(vec3 N, vec3 V, vec3 L, vec3 base, float rough, float metal){
  float nl = dot(N, L); if (nl <= 0.) return vec3(0.);
  vec3 H = normalize(V + L); float nh = max(dot(N, H), 0.), nv = max(dot(N, V), .06), vh = max(dot(V, H), 0.);
  float a = max(rough * rough, .03), a2 = a * a, dd = nh * nh * (a2 - 1.) + 1., D = a2 / (dd * dd);
  float k = (rough + 1.) * (rough + 1.) * .125, G = (nl / (nl * (1. - k) + k)) * (nv / (nv * (1. - k) + k));
  vec3 F0 = mix(vec3(.04), base, metal), F = F0 + (1. - F0) * pow(1. - vh, 5.);
  vec3 spec = min(D * G * F / (4. * nl * nv), vec3(5.));
  return (base * (1. - metal) + spec) * nl;
}
// 夜里的动态灯（hd/night.js）：第 i 盏照到 p 有几成、光从哪个方向来（L）。光锥边缘软；不投影（野外，没墙挡）
float hdSpotAtt(int i, vec3 p, out vec3 L){
  vec4 sp = uSPp[i]; L = vec3(0., 1., 0.); if (sp.w <= 0.) return 0.;
  vec3 d = sp.xyz - p; float r2 = dot(d, d), x2 = r2 / (sp.w * sp.w); if (x2 >= 1.) return 0.;
  L = d * inversesqrt(r2 + 1e-6); vec4 sd = uSPd[i]; float att = (1. - x2) * (1. - x2) / (1. + r2 * .35);
  if (sd.w > -1.) att *= smoothstep(sd.w, mix(sd.w, 1., .5), dot(-L, sd.xyz));
  return att;
}
vec3 hdSpots(vec3 p, vec3 N){ vec3 s = vec3(0.); for (int i = 0; i < NSP; i++){ vec3 L; float a = hdSpotAtt(i, p, L); if (a < .002) continue; s += uSPc[i].rgb * a * max(dot(N, L) * .6 + .4, 0.); } return s; }
// 漫反射点光（人物、粒子用，不算高光）
vec3 hdPointsDiffuse(vec3 p, vec3 N, float inA){
  vec3 s = vec3(0.);
  for (int i = 0; i < NPL; i++){
    vec4 lp = uPLp[i]; if (lp.w <= 0.) continue;
    vec3 d = lp.xyz - p; float r2 = dot(d, d), x2 = r2 / (lp.w * lp.w); if (x2 >= 1.) continue;
    vec4 lc = uPLc[i]; float att = (1. - x2) * (1. - x2) / (1. + r2 * 1.6);
    att *= lc.w < .5 ? 1. : (lc.w < 1.5 ? inA : 1. - inA);
    if (att < .002) continue;
    if (uPLsh[i] > .5) att *= .12 + .88 * step(sqrt(r2) / PLS_RANGE - .004, hdPLTap(uPLsh[i] - 1., -d));
    s += lc.rgb * att * max(dot(N, d * inversesqrt(r2)) * .6 + .4, 0.);
  }
  return s + hdSpots(p, N);
}
`;
// 片元专用：可变半影软阴影 + 完整光照
export const GLSL_LIGHT = /* glsl */`
const vec2 HDPD[16] = vec2[16](vec2(-.94201624, -.39906216), vec2(.94558609, -.76890725), vec2(-.094184101, -.92938870), vec2(.34495938, .29387760), vec2(-.91588581, .45771432), vec2(-.81544232, -.87912464), vec2(-.38277543, .27676845), vec2(.97484398, .75648379), vec2(.44323325, -.97511554), vec2(.53742981, -.47373420), vec2(-.26496911, -.41893023), vec2(.79197514, .19090188), vec2(-.24188840, .99706507), vec2(-.81409955, .91437590), vec2(.19984126, .78641367), vec2(.14383161, -.14100790));
float hdIGN(vec2 fc){ return fract(52.9829189 * fract(dot(fc, vec2(.06711056, .00583715)))); }
float hdDither(){ return hdIGN(gl_FragCoord.xy + uPxOff); }          // 钉在世界上的抖动值（镜头平移时不跟着屏幕走）
float hdDbgA = 1.; vec3 hdDbgC = vec3(0.);       // 调试显示用：灯被挡掉的比例、只算灯的直射
float hdShadow(vec3 p, vec3 n, float rnd){
  vec4 c = uShadowM * vec4(p + n * uShadowP.w, 1.);
  if (c.x < .01 || c.x > .99 || c.y < .01 || c.y > .99 || c.z > 1.) return 1.;
  float a = rnd * 6.2832, cs = cos(a), sn = sin(a); mat2 R = mat2(cs, sn, -sn, cs);
  float zr = c.z - uShadowP.z, sb = 0., nb = 0.;
  int nB = uHdQ.x > .5 ? int(uHdQ.x) : 12, nF = uHdQ.y > .5 ? int(uHdQ.y) : 16;      // 采样次数：uHdQ（默认 12 / 16）
  for (int i = 0; i < 12; i++){ if (i >= nB) break; float d = hdShTap(c.xy + R * HDPD[i] * uShadowQ.x); if (d < zr) { sb += d; nb += 1.; } }
  if (nb < .5) return 1.;
  float pen = clamp((zr - sb / nb) * uShadowP.y, uShadowQ.y, uShadowQ.z), s = 0.;
  for (int i = 0; i < 16; i++){ if (i >= nF) break; s += step(zr, hdShTap(c.xy + R * HDPD[i] * pen)); }
  return s / float(nF);
}
// p = 世界坐标，N = 着色法线，Ng = 几何法线，cut = 1 表示墙体剖切面（按室外受光）
vec3 hdLight(vec3 p, vec3 N, vec3 Ng, vec3 base, float rough, float metal, float cut, float ao, float rnd){
  vec3 V = uViewDir;
  vec4 lm = hdLM3(p + vec3(Ng.x, 0., Ng.z) * .2);
  float outB = step(uOutY, p.y) * step(uOutB.x, p.x) * step(p.x, uOutB.y) * step(uOutB.z, p.z) * step(p.z, uOutB.w);      // uOutB 范围里的露台按室外
  float inF = lm.a * (1. - cut) * (1. - outB);
  float hk = mix(.62, .96, inF); vec3 amb = mix(lm.rgb, uSkyAmb, max(cut, outB)) * (hk + (1. - hk) * N.y);
  amb += uGndCol * (1. - inF) * max(-N.y * .5 + .5, 0.) * .5 * (1. - cut);
  // 完全在屋里、这一层又没有进光口：太阳照不进来，不用查阴影图（每个室内像素省掉 20 多次采样）
  float sh = inF > .996 && uOpA[0].x < -.5 ? 0. : hdShadow(p, Ng, rnd);
  if (inF > .004) sh *= mix(1., hdOpen(p) * uFx.w, inF);
  float cl = hdCloud(p.xz); cl = mix(cl, 1. - (1. - cl) * .517, cut);     // 墙顶（剖切面）的云影保持原来的深浅（0.3），别处的云影 0.58
  sh *= mix(cl, 1., inF * .6);
  float ct = hdContact(p);
  vec3 cA = base * (1. - metal) * amb * ao * ct;
  vec3 col = hdBrdf(N, V, uSunDir, base, rough, metal) * uSunCol * sh * mix(1., ct, .6);
  vec3 R = reflect(-V, N), F0 = mix(vec3(.04), base, metal); float fr = pow(1. - max(dot(N, V), 0.), 5.), gl = (1. - rough) * (1. - rough);
  vec3 env = mix(mix(uGndCol, uSkyCol, smoothstep(-.15, .45, R.y)), lm.rgb * 1.5, inF);
  cA += env * (F0 + (max(vec3(1. - rough), F0) - F0) * fr) * gl * ao;
  float ws = 0., wd = 0.;
  for (int i = 0; i < NPL; i++){
    vec4 lp = uPLp[i]; if (lp.w <= 0.) continue;
    vec3 d = lp.xyz - p; float r2 = dot(d, d), x2 = r2 / (lp.w * lp.w); if (x2 >= 1.) continue;
    vec4 lc = uPLc[i]; float att = (1. - x2) * (1. - x2) / (1. + r2 * 1.6);
    att *= lc.w < .5 ? 1. : (lc.w < 1.5 ? lm.a : 1. - lm.a);
    if (att < .002) continue;
    float sv = 1., gk = 0., sa = 1.;
    if (uPLsh[i] > .5) { vec2 q = hdPLShadow(uPLsh[i] - 1., p, Ng, lp.xyz, rnd); sv = q.x; gk = q.y; sa = hdActorShadow(p, lp.xyz); }
    vec3 pl = hdBrdf(N, V, d * inversesqrt(r2), base, rough, metal) * lc.rgb * att * sv * sa * mix(1., ct, .5) * mix(1., ao, .5);
    col += pl; hdDbgC += pl;
    float w = att * (lc.r + lc.g + lc.b);
    ws += w; wd += w * (1. - sa * (1. - (1. - sv) * gk));
  }
  for (int i = 0; i < NSP; i++){ vec3 L; float a = hdSpotAtt(i, p, L); if (a < .002) continue; col += hdBrdf(N, V, L, base, rough, metal) * uSPc[i].rgb * a * mix(1., ao, .5); }      // 夜里的动态灯（探照灯、身边一圈光）
  // 屋里的环境光大半是这些灯照到墙上、地上再弹回来的：哪盏灯被挡了，它那一份环境光也跟着暗下去（人物挡的全算；家具、楼梯只算紧挨着的那一段）
  hdDbgA = 1. - wd / (ws + .01);
  col += cA * (1. - uShadowQ.w * (1. - cut) * wd / (ws + .01));
  // 墙顶（剖切面）用户说了别改：阳光后来调低调暖了，这里按比例补回去，墙顶的亮度和颜色保持交付时那样
  col *= mix(vec3(1.), vec3(0.996, 1.04, 1.128), cut);
  return col;
}
`;
