import type { Point2D } from '../types/plan';

/**
 * Resolve sistema linear Ax = b por Eliminação Gaussiana com pivoteamento parcial.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) {
      throw new Error('Pontos colineares ou degenerados para homografia.');
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Calcula matriz de homografia 3x3 (em row-major length 9, com h8 = 1)
 * que mapeia pontos srcPts[i] -> dstPts[i] (i = 0..3).
 */
export function computeHomography(
  srcPts: [Point2D, Point2D, Point2D, Point2D],
  dstPts: [Point2D, Point2D, Point2D, Point2D]
): number[] {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = srcPts[i].x;
    const sy = srcPts[i].y;
    const dx = dstPts[i].x;
    const dy = dstPts[i].y;

    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);

    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const h = solveLinearSystem(A, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyHomography(H: number[], p: Point2D): Point2D {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  const safeW = Math.abs(w) < 1e-12 ? 1e-12 : w;
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) / safeW,
    y: (H[3] * p.x + H[4] * p.y + H[5]) / safeW,
  };
}

/**
 * Retifica (desentorta) uma região quadrilateral de uma imagem HTMLImageElement
 * para um retângulo plano com proporção real da parede/muro, usando interpolação bilinear.
 */
export function rectifyImageOnCanvas(
  img: HTMLImageElement,
  srcQuadNorm: [Point2D, Point2D, Point2D, Point2D],
  outWidth = 1024,
  outHeight = 512
): string {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) throw new Error('Canvas 2D indisponível.');
  srcCtx.drawImage(img, 0, 0, srcW, srcH);
  const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;

  // Ordem esperada: TL, TR, BR, BL -> mapeando de destino retangular para origem (inverse warp)
  const dstQuad: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: outWidth - 1, y: 0 },
    { x: outWidth - 1, y: outHeight - 1 },
    { x: 0, y: outHeight - 1 },
  ];
  const srcQuadPx: [Point2D, Point2D, Point2D, Point2D] = [
    { x: srcQuadNorm[0].x * (srcW - 1), y: srcQuadNorm[0].y * (srcH - 1) },
    { x: srcQuadNorm[1].x * (srcW - 1), y: srcQuadNorm[1].y * (srcH - 1) },
    { x: srcQuadNorm[2].x * (srcW - 1), y: srcQuadNorm[2].y * (srcH - 1) },
    { x: srcQuadNorm[3].x * (srcW - 1), y: srcQuadNorm[3].y * (srcH - 1) },
  ];

  // Inverse homography: dst -> src
  const H = computeHomography(dstQuad, srcQuadPx);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outWidth;
  outCanvas.height = outHeight;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) throw new Error('Canvas 2D indisponível.');

  const outImg = outCtx.createImageData(outWidth, outHeight);
  const dst = outImg.data;

  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const denom = H[6] * x + H[7] * y + H[8];
      const sx = (H[0] * x + H[1] * y + H[2]) / denom;
      const sy = (H[3] * x + H[4] * y + H[5]) / denom;

      const outIdx = (y * outWidth + x) * 4;
      if (sx < 0 || sx >= srcW - 1 || sy < 0 || sy >= srcH - 1) {
        dst[outIdx] = 226;
        dst[outIdx + 1] = 232;
        dst[outIdx + 2] = 240;
        dst[outIdx + 3] = 255;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const dx = sx - x0;
      const dy = sy - y0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x0 + 1) * 4;
      const i01 = ((y0 + 1) * srcW + x0) * 4;
      const i11 = ((y0 + 1) * srcW + x0 + 1) * 4;

      const w00 = (1 - dx) * (1 - dy);
      const w10 = dx * (1 - dy);
      const w01 = (1 - dx) * dy;
      const w11 = dx * dy;

      dst[outIdx] = Math.round(srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11);
      dst[outIdx + 1] = Math.round(srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11);
      dst[outIdx + 2] = Math.round(srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11);
      dst[outIdx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas.toDataURL('image/jpeg', 0.86);
}
