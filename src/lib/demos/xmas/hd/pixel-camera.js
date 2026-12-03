// Snap an unparented raster camera along its own right and up axes. The
// optional UV offset describes how to put the sampled image back on screen.
export function snapOrthographicCamera(camera, width, height, offset) {
  camera.updateMatrixWorld();
  const m = camera.matrixWorld.elements, p = camera.position;
  const projection = camera.projectionMatrix.elements;
  const spanX = 2 / projection[0], spanY = 2 / projection[5];
  const pixelX = spanX / width, pixelY = spanY / height;
  const right = m[0] * p.x + m[1] * p.y + m[2] * p.z;
  const up = m[4] * p.x + m[5] * p.y + m[6] * p.z;
  const dr = Math.round(right / pixelX) * pixelX - right;
  const du = Math.round(up / pixelY) * pixelY - up;
  p.set(p.x + m[0] * dr + m[4] * du, p.y + m[1] * dr + m[5] * du, p.z + m[2] * dr + m[6] * du);
  camera.updateMatrixWorld();
  if (offset) offset.set(dr / spanX, du / spanY);
}
