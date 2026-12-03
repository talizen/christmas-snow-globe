// 颜色：想让它上屏是某个 sRGB 色，反推进后期之前该给多少 HDR 值（后期 = 曝光 → ACES → 调色 → S 曲线 → gamma）。
// 自发光、天幕、光晕这些不吃光照的东西要“看起来正好是这个颜色”时用它。
import * as THREE from "three";

const aces = (x) => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
const scurve = (c) => c + (c * c * (3 - 2 * c) - c) * 0.42;
function inv(f, y, lo, hi) { for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (f(m) < y) lo = m; else hi = m; } return (lo + hi) / 2; }
// E = 后期总曝光（0.88 × 场景 expo × 时间更替 expo），grade = 调色乘数（场景 grade × 时间更替 grade）
export function makeToHDR(E, grade) {
  return (hex, k = 1) => {
    const s = typeof hex === "number" ? [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255] : hex;
    return new THREE.Vector3(...s.map((v, i) => {
      const L = Math.pow(v / 255, 2.2), g = inv(scurve, Math.min(0.995, L), 0, 1), a = Math.min(0.985, g / grade[i]);
      return inv(aces, a, 0, 60) / E * k;
    }));
  };
}
