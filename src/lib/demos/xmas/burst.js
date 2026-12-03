// 一次性的粒子（拆礼物的彩纸 / 金色闪光、照片卡进树里抖下来的雪、拥抱冒出来的小爱心光点）：
// 一个环形缓冲，emit() 往里写一批；运动全在着色器里按“初速度 + 空气阻力 + 重力”的解析解算，落到地面就停在那儿，寿命到了淡掉。
// mode 0 = 实物（彩纸、雪：实心小圆点，正常混合、写深度），1 = 发光（闪光：高斯光斑，加亮混合，一闪一闪）
import * as THREE from "three";
import { PT_VS, PT_FS } from "./hd/pt.js";

const VS = /* glsl */`
${PT_VS}
attribute vec4 aV; attribute vec4 aT; attribute vec3 aC;
uniform float uTime, uPx, uMode, uG;
varying vec3 vCol; varying float vA;
void main(){
  float u = uTime - aT.x, life = aT.y;
  if (u < 0. || u > life) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; vA = 0.; return; }
  float k = aT.w < .5 ? 2.2 : .9, e = 1. - exp(-k * u);      // 阻力：彩纸飘得慢（终端速度小），闪光、雪沉一点
  vec3 p = position + aV.xyz * e / k; p.y -= uG / k * (u - e / k);
  float sd = fract(aT.w * 7.31) * 6.28;
  if (aT.w < .5) { p.x += sin(u * 5.5 + sd) * .05 * min(u, 1.); p.z += cos(u * 4.7 + sd) * .05 * min(u, 1.); }      // 彩纸左右飘
  p.y = max(p.y, aV.w);
  vA = smoothstep(0., .06, u) * (1. - smoothstep(life * .7, life, u));
  vCol = aC;
  if (uMode > .5) { vCol *= .55 + .45 * sin(u * 26. + sd * 3.); gl_PointSize = ptGauss(uPx * aT.z); }
  else { vCol *= .78 + .22 * sin(u * 9. + sd);  gl_PointSize = ptDisc(uPx * aT.z); }      // 彩纸翻着落：一明一暗
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
const FS = /* glsl */`${PT_FS}
uniform float uMode; varying vec3 vCol; varying float vA;
void main(){ float a = ptMask() * vA; if (uMode < .5) { if (a < .3) discard; gl_FragColor = vec4(vCol, 1.); } else { if (a < .01) discard; gl_FragColor = vec4(vCol * a, a); } }`;

export function makeBurst(U, { n = 600, mode = 0, g = 3.2 } = {}) {
  const P = new Float32Array(n * 3), V = new Float32Array(n * 4), Tm = new Float32Array(n * 4).fill(-1e4), C = new Float32Array(n * 3), geo = new THREE.BufferGeometry();
  for (let i = 0; i < n; i++) Tm[i * 4 + 1] = 0;
  geo.setAttribute("position", new THREE.BufferAttribute(P, 3)); geo.setAttribute("aV", new THREE.BufferAttribute(V, 4)); geo.setAttribute("aT", new THREE.BufferAttribute(Tm, 4)); geo.setAttribute("aC", new THREE.BufferAttribute(C, 3));
  const uni = { uTime: U.uTime, uPx: { value: 2 }, uMode: { value: mode }, uG: { value: g } };
  const mat = new THREE.ShaderMaterial({ uniforms: uni, vertexShader: VS, fragmentShader: FS, transparent: mode > 0, depthWrite: mode === 0,
    blending: mode > 0 ? THREE.AdditiveBlending : THREE.NormalBlending });
  const mesh = new THREE.Points(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = mode > 0 ? 8 : 5; mesh.castShadow = false;
  let at = 0;
  // 一批：p 出发点，cnt 颗；o：spd 速度、up 往上的偏置、spread 张开多少、cols 颜色表（HDR）、life、size、ground 落到多高为止、kind（0 彩纸飘 / 1 直落）
  const emit = (p, cnt, o = {}) => {
    const t = U.uTime.value, cols = o.cols || [[1, 1, 1]], spd = o.spd ?? 1.6, up = o.up ?? 1.2, sp = o.spread ?? 1;
    for (let q = 0; q < cnt; q++) {
      const i = at++ % n, a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * sp, s = spd * (0.5 + Math.random() * 0.7);
      P.set([p[0] + (Math.random() - 0.5) * (o.jit || 0), p[1], p[2] + (Math.random() - 0.5) * (o.jit || 0)], i * 3);
      const dir = o.dir || [0, 0, 0];
      V.set([Math.cos(a) * r * s + dir[0], up * s + Math.random() * 0.4 + dir[1], Math.sin(a) * r * s + dir[2], o.ground ?? 0.02], i * 4);
      Tm.set([t + (o.delay || 0) * Math.random(), (o.life || 2.4) * (0.7 + Math.random() * 0.5), (o.size || 1) * (0.7 + Math.random() * 0.6), (o.kind || 0) + Math.random() * 0.49], i * 4);
      C.set(cols[(Math.random() * cols.length) | 0], i * 3);
    }
    for (const k of ["position", "aV", "aT", "aC"]) geo.attributes[k].needsUpdate = true;
  };
  return { mesh, uni, emit, setScale: (k) => { uni.uPx.value = k; } };
}
