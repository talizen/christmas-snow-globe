// 运行时改图集里的一块（换衣服颜色、贴照片）：图集在开场一次画完、整张传给显卡，这里只重画那一块，再用 texSubImage2D 只传那一块。
// 用法：const P = makePatcher(renderer, atlas, tex)；P.repaint(rect, Surf, bump) 换掉一块（颜色 / 法线 / 粗糙度金属度 / 自发光四张图一起）；
//       P.writeA(rect, rgba, w, h, ox, oy) 只往颜色图的 (rect.x + ox, rect.y + oy) 写一块 sRGB 像素（照片：法线、粗糙度用开场画的那份）。
// rect 必须是开场 atlas.add 拿到的那块，Surf 的尺寸也要和当时一样（四周 2 像素的边一起重画）。
import { Atlas } from "./hd/tex.js";

export function makePatcher(renderer, atlas, tex) {
  const gl = renderer.getContext(), keys = ["A", "N", "O", "E"];
  // 往一张图集贴图的 (x, y) 传一块 w×h 的 RGBA；贴图还没传过显卡就整张重传
  const upload = (k, x, y, w, h, data) => {
    const t = tex[k]; if (!t) return;
    const p = renderer.properties.get(t);
    if (!p.__webglTexture) { t.needsUpdate = true; return; }
    renderer.state.bindTexture(gl.TEXTURE_2D, p.__webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
  };
  // 把小图的一块抄进大图集的数组（大图集的数组也留着最新的，万一要整张重传）
  const copyIn = (dst, src, sw, x0, y0, w, h) => { for (let y = 0; y < h; y++) dst.set(src.subarray(y * sw * 4, (y * sw + w) * 4), ((y0 + y) * atlas.w + x0) * 4); };
  return {
    repaint(r, S, bump = 0.55) {
      if (S.w !== r.w || S.h !== r.h) throw new Error(`patch：尺寸不对 ${S.w}×${S.h} ≠ ${r.w}×${r.h}`);
      const P = 2, w = S.w + P * 2, h = S.h + P * 2, tmp = new Atlas(w, h); tmp.add(S, bump);
      for (const k of keys) { copyIn(atlas[k], tmp[k], w, r.x - P, r.y - P, w, h); upload(k, r.x - P, r.y - P, w, h, tmp[k]); }
    },
    writeA(r, rgba, w, h, ox = 0, oy = 0) {
      copyIn(atlas.A, rgba, w, r.x + ox, r.y + oy, w, h); upload("A", r.x + ox, r.y + oy, w, h, rgba);
    },
  };
}
