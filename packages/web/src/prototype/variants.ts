/**
 * PROTOTYPE (throwaway, #47 exploration): Variants of character rendering styles for Our Town.
 *
 * Question being answered:
 *   "Besides flat Workbench ellipsoids at 24x32, which Blender rendering / proportion /
 *    outline / resolution pipeline makes town characters look far more exquisite and lively?"
 *
 * Switchable on the real Our Town canvas via `?prototype=avatar&variant=<key>`.
 * Throwaway code: delete or move to a scratch branch once a direction is chosen.
 */
import baselineAtlasUrl from '../../../town-view/assets/characters/lowpoly-painter-01/atlas.png';
import baselineManifestJson from '../../../town-view/assets/characters/lowpoly-painter-01/character.json';

export type PrototypeVariantKey = 'baseline' | 'A' | 'B' | 'C' | 'D';

export interface PrototypeClipConfig {
  walk: { start: number; count: number; fps: number; speedPxPerSec: number };
  idle?: { start: number; count: number; fps: number };
  blink?: { col: number; durationMs: number; intervalMs: number };
}

export interface PrototypeCharacterManifest {
  key: PrototypeVariantKey;
  id: string;
  label: string;
  subtitle: string;
  cell: { w: number; h: number };
  anchor: { x: number; y: number };
  worldScale: number;
  hiResFactor: number;
  grid: { columns: number; rows: number };
  directions: readonly string[];
  frames: number;
  engine: string;
  clips: PrototypeClipConfig;
}

export interface PrototypeVariantInfo {
  key: PrototypeVariantKey;
  shortLabel: string;
  title: string;
  pipeline: string;
  pros: readonly string[];
  tradeoffs: readonly string[];
  atlasUrl: string;
  manifest: PrototypeCharacterManifest;
}

const atlasModules = import.meta.glob<string>('./assets/*/atlas.png', {
  eager: true,
  import: 'default',
});
const manifestModules = import.meta.glob<PrototypeCharacterManifest>('./assets/*/manifest.json', {
  eager: true,
  import: 'default',
});

function loadGeneratedVariant(key: 'A' | 'B' | 'C' | 'D'): {
  atlasUrl: string;
  manifest: PrototypeCharacterManifest;
} {
  const atlasUrl = atlasModules[`./assets/${key}/atlas.png`];
  const manifest = manifestModules[`./assets/${key}/manifest.json`];
  if (!atlasUrl || !manifest) {
    throw new Error(`Prototype variant ${key} assets missing under packages/web/src/prototype/assets/${key}/`);
  }
  return { atlasUrl, manifest };
}

const baselineManifest: PrototypeCharacterManifest = {
  key: 'baseline',
  id: baselineManifestJson.id,
  label: '现有管线对照组（48×64 缩 0.5×）',
  subtitle: 'Workbench FLAT · 无待机/眨眼',
  cell: baselineManifestJson.cell,
  anchor: baselineManifestJson.anchor,
  worldScale: 0.5,
  hiResFactor: 1,
  grid: baselineManifestJson.grid,
  directions: baselineManifestJson.directions,
  frames: baselineManifestJson.frames,
  engine: 'BLENDER_WORKBENCH',
  clips: {
    walk: {
      start: 0,
      count: baselineManifestJson.frames,
      fps: baselineManifestJson.fps,
      speedPxPerSec: baselineManifestJson.speedPxPerSec,
    },
  },
};

export const PROTOTYPE_VARIANT_KEYS: readonly PrototypeVariantKey[] = [
  'baseline',
  'A',
  'B',
  'C',
  'D',
];

export function buildPrototypeVariants(): Record<PrototypeVariantKey, PrototypeVariantInfo> {
  const a = loadGeneratedVariant('A');
  const b = loadGeneratedVariant('B');
  const c = loadGeneratedVariant('C');
  const d = loadGeneratedVariant('D');

  return {
    baseline: {
      key: 'baseline',
      shortLabel: 'Baseline 现状',
      title: '现有管线对照组（48×64 缩 0.5×）',
      pipeline: 'Workbench FLAT · 48×64 → 0.5× 最近邻 · 11 骨 · 8×8',
      pros: ['零额外成本，已有 5 个角色资产', '单层像素风格统一'],
      tradeoffs: ['隔行抽样会丢眼睛', '平涂椭球缺少层次与发丝细节', '无待机呼吸/眨眼/二次运动'],
      atlasUrl: baselineAtlasUrl,
      manifest: baselineManifest,
    },
    A: {
      key: 'A',
      shortLabel: 'EEVEE 赛璐珞 24',
      title: 'A · 原生 24×32 · EEVEE 三阶赛璐珞 + 色偏描边',
      pipeline: 'EEVEE 3-Stop Cel · 24×32 1:1 · 色偏 Sel-Out · 14 骨 · 8×13',
      pros: ['完全契合 #47 原生 24×32 与 1:1 渲染', '冷紫暗部 + 暖光高光，色彩瞬间鲜活', '头发/裙摆/贝雷帽带惯性二次运动 + 眨眼'],
      tradeoffs: ['24×32 像素有限，画笔/调色盘仅 1–2px'],
      atlasUrl: a.atlasUrl,
      manifest: a.manifest,
    },
    B: {
      key: 'B',
      shortLabel: '精雕发束 32×40',
      title: 'B · 原生 32×40 · 精雕发束 + ID 内折线',
      pipeline: 'EEVEE 4-Stop Cel + Material-ID 折线 · 32×40 1:1 · 14 骨 · 8×13',
      pros: ['像素预算放大约 1.7×，睫毛/高光/画笔/调色盘全清晰', '材质 ID 通道精准画出刘海与衣襟内折线', '仍然 1:1 参与小镇 y 深度排序遮挡'],
      tradeoffs: ['人物比现有 24×32 略高（接近建筑比例上限）', '需同步调大头顶气泡与碰撞预期'],
      atlasUrl: b.atlasUrl,
      manifest: b.manifest,
    },
    C: {
      key: 'C',
      shortLabel: '绘本陶土 24',
      title: 'C · 原生 24×32 · 绘本微雕陶土风（Cycles + AO）',
      pipeline: 'Cycles 16spp + 软接触 AO · 无硬黑边 · 24×32 1:1 · 8×13',
      pros: ['帽檐/下巴/裙摆自带柔和环境光遮蔽（AO）', '去掉黑边后像微缩手办/《短途旅行》绘本感', '32 色量化保持温暖克制'],
      tradeoffs: ['无描边在草地边缘轮廓略软', 'Cycles 烘焙单角色耗时更长'],
      atlasUrl: c.atlasUrl,
      manifest: c.manifest,
    },
    D: {
      key: 'D',
      shortLabel: 'HD-2D 高清 48',
      title: 'D · 高清 48×64 · 2× 密像素直出精绘层',
      pipeline: 'EEVEE 4-Stop Cel + ID 折线 · 48×64 直画 2× 层 · 8×13',
      pros: ['零抽样丢眼，24×32 占位内塞下 4× 信息密度', '眼神高光、蝴蝶结、裙褶、画笔毫发毕现', '不改变角色与房子树木的相对身高比例'],
      tradeoffs: ['出现轻度 mixel（人物像素密度是地面 2×）', '需独立高清叠加层处理房子/树木前方遮挡'],
      atlasUrl: d.atlasUrl,
      manifest: d.manifest,
    },
  };
}

export function parsePrototypeVariantKey(raw: string | null): PrototypeVariantKey {
  if (raw && (PROTOTYPE_VARIANT_KEYS as readonly string[]).includes(raw)) {
    return raw as PrototypeVariantKey;
  }
  return 'A';
}
