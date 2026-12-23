/**
 * 程序化作画用的确定性随机与平滑噪声。
 * 全部由坐标和盐值哈希出来，不碰 Math.random，同一张图两次生成逐像素一致。
 */

/** 确定性哈希：同一坐标与盐值永远得到同一个 [0,1) 小数。 */
export function hash2(x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 三次平滑插值：让噪声格点之间过渡不掉棱角。 */
export function smoothstep01(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * 值噪声：在 `cell` 像素的方格点上取哈希，格内按平滑权重插值，返回 [0,1)。
 * 草地的明暗斑块、水面波纹的疏密、岸线的摆动都用它。
 */
export function valueNoise(x: number, y: number, cell: number, salt = 0): number {
  const gx = x / cell;
  const gy = y / cell;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = smoothstep01(gx - x0);
  const fy = smoothstep01(gy - y0);
  const v00 = hash2(x0, y0, salt);
  const v10 = hash2(x0 + 1, y0, salt);
  const v01 = hash2(x0, y0 + 1, salt);
  const v11 = hash2(x0 + 1, y0 + 1, salt);
  const top = v00 + (v10 - v00) * fx;
  const bottom = v01 + (v11 - v01) * fx;
  return top + (bottom - top) * fy;
}

/** 两个八度叠加的噪声：粗网格决定大块起伏，细网格补细节。 */
export function fbmNoise(x: number, y: number, coarse: number, salt = 0): number {
  return valueNoise(x, y, coarse, salt) * 0.65 + valueNoise(x, y, coarse / 3, salt + 1) * 0.35;
}
