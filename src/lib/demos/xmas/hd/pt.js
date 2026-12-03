// 低分辨率下的“点”（草里的花、灰尘 / 洞里的光尘、焊接火花、踩起来的草屑、大地图的小动物、战斗粒子）—— 不许是方块
// 3D 画面长边只有 360 像素（用户 11-25 定）：想要的点往往不到 1 像素，显卡最少也画 1 像素的硬方块（两三个挨着就是 2×2 的方块），
// 再放大到屏幕上就是一个个小方块（11-25 晚用户：“为啥这些花是方的，洞穴阳光洒下来的光影微尘也是”）。改成：
//   ptGauss（会发光的：灰尘 / 光尘、火花）：一团高斯光斑，σ 至少 0.65 像素、画到 ±3σ —— 不管点落在像素的哪个位置都是圆的，慢慢飘的时候也不一闪一闪
//   ptDisc（实物：野花、落叶、蝴蝶、草屑）：实心、边上一圈柔的小圆（半径至少 1 像素）—— 大的时候是一颗实的圆点，不像高斯那样发虚发光
//   两种都是：比想要的小多少就按面积减淡多少（总亮度和想要的那么大差不多，再留一点余量让它还看得见：系数开 0.6 次方）
//   ptMin（本来就是圆形柔边的：小动物、战斗粒子）：只把最小点径从 1 像素提到 4 像素，同样按面积减淡
// 用法：顶点着色器里拼 PT_VS、gl_PointSize = ptGauss(想要的直径像素) 或 ptDisc(…)；片元着色器里拼 PT_FS、透明度乘 ptMask()（ptMin 的乘 vPtA）
export const PT_VS = /* glsl */`
varying float vPtA, vPtK;
float ptGauss(float want){ float sg = max(.65, want * .42); vPtA = pow(min(1., want * want / (6.2832 * sg * sg)), .6); vPtK = 0.; return sg * 6.; }
float ptDisc(float want){ float s = max(1., want * .5); vPtA = pow(min(1., want * want / (3.937 * s * s)), .6); vPtK = 1.; return s * 3.6; }
float ptMin(float want){ float ps = max(want, 4.); vPtA = pow(max(want, 0.) / ps, 1.2); vPtK = 0.; return ps; }`;
// 高斯：d 以点径为单位，±3σ = ±0.5 → exp(-18 d²)；实心圆：(r / 半径)² = 12.96 d²，exp(-½ q²) 是平顶、边上一圈柔
export const PT_FS = /* glsl */`
varying float vPtA, vPtK;
float ptMask(){ vec2 d = gl_PointCoord - .5; float r2 = dot(d, d); if (r2 > .25) discard;
  if (vPtK < .5) return exp(-18. * r2) * vPtA;
  float q = r2 * 12.96; return exp(-.5 * q * q) * vPtA; }`;
// 立牌（纸片人、战斗里的怪和队员）的像素：3D 画面长边 360 时，FC 的 1 个像素 ≈ 1.4 个画面像素 —— 最近点取色会一列宽一列窄，人一走、镜头一转就一闪一闪。
// 改成“锐利双线性”：格子里面照原样取那一格，只在两格交界那一个画面像素宽的地方按位置混（手动取四个格子中心，贴图照旧是最近点）——
// 每格看着一样宽、边缘跟着位置平滑地挪，不闪；1024 时一格正好 4 个像素，和以前逐像素一样。透明的格子是全 0：混完按不透明度还原颜色，边上不发黑
// hdSharp(贴图, uv, 贴图有几格宽高)
export const SHARP = /* glsl */`
vec4 hdSharp(sampler2D tx, vec2 uv, vec2 sz){
  vec2 t = uv * sz, fw = clamp(fwidth(t), vec2(1e-4), vec2(1.)), e = floor(t + .5), p = e + clamp((t - e) / fw, -.5, .5) - .5, i = floor(p), f = p - i;
  vec2 u0 = (i + .5) / sz, u1 = (i + 1.5) / sz;
  vec4 c = mix(mix(texture2D(tx, u0), texture2D(tx, vec2(u1.x, u0.y)), f.x), mix(texture2D(tx, vec2(u0.x, u1.y)), texture2D(tx, u1), f.x), f.y);
  c.rgb /= max(c.a, 1e-3); return c;
}`;
