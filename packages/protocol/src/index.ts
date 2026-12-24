import { z } from 'zod';

/**
 * HTTP 协议显式版本化：v0.1 不保持跨前端版本兼容，
 * 客户端用同一个常量校验服务端响应。
 */
export const API_VERSION = 1 as const;
export const API_BASE_PATH = '/api/v1' as const;
export const HEALTH_PATH = '/healthz' as const;
/** 用一次性登录码激活账号（首次同时设置昵称）。 */
export const AUTH_ACTIVATE_PATH = `${API_BASE_PATH}/auth/activate` as const;
/** 当前登录镇民的身份查询。 */
export const ME_PATH = `${API_BASE_PATH}/me` as const;
/** 当前登录镇民更新“我的形象”选择。 */
export const ME_AVATAR_PATH = `${API_BASE_PATH}/me/avatar` as const;

/** 昵称长度上限（按 Unicode 码点计）；客户端提示与服务端校验共用同一个值。 */
export const NICKNAME_MAX_LENGTH = 20 as const;

/**
 * 昵称规范化与校验：去首尾空白、Unicode NFC 归一化后必须为 1～20 个码点，
 * 且不含控制、格式（含零宽字符）或未分配字符。客户端与服务端共用同一规则。
 */
export function normalizeNickname(raw: string): string | null {
  const trimmed = raw.trim().normalize('NFC');
  if (trimmed === '') {
    return null;
  }
  if ([...trimmed].length > NICKNAME_MAX_LENGTH) {
    return null;
  }
  if (/\p{C}/u.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/** 地图瓦片边长（像素）：小镇地图与地块坐标都以它为对齐单位。 */
export const MAP_TILE_SIZE = 16 as const;
/** 地图横向瓦片数。 */
export const MAP_TILES_X = 96 as const;
/** 地图纵向瓦片数。 */
export const MAP_TILES_Y = 54 as const;
/** 地图总宽度（像素），与地面底图和场景世界坐标同一套单位。 */
export const MAP_WIDTH = MAP_TILE_SIZE * MAP_TILES_X;
/** 地图总高度（像素）。 */
export const MAP_HEIGHT = MAP_TILE_SIZE * MAP_TILES_Y;

/** 唯一小镇的地图规格：协议、服务端、模拟包与渲染层共用同一份尺寸。 */
export const TOWN_MAP = {
  tileSize: MAP_TILE_SIZE,
  tilesX: MAP_TILES_X,
  tilesY: MAP_TILES_Y,
  width: MAP_WIDTH,
  height: MAP_HEIGHT,
} as const;

/** 地图规格的协议校验：五个字段固定为当前地图尺寸。 */
export const TownMapSchema = z.object({
  tileSize: z.literal(TOWN_MAP.tileSize),
  tilesX: z.literal(TOWN_MAP.tilesX),
  tilesY: z.literal(TOWN_MAP.tilesY),
  width: z.literal(TOWN_MAP.width),
  height: z.literal(TOWN_MAP.height),
});
export type TownMap = z.infer<typeof TownMapSchema>;

/**
 * 一个预设小屋地块在地图上的固定位置与尺寸。
 * 单位是地图像素（不是旧的抽象网格坐标），左上角为 `(x, y)`，四边都对齐瓦片格。
 */
export const PlotSchema = z
  .object({
    id: z.string().uuid(),
    plotIndex: z.number().int().min(0),
    label: z.string().min(1),
    x: z.number().int().min(0).multipleOf(MAP_TILE_SIZE),
    y: z.number().int().min(0).multipleOf(MAP_TILE_SIZE),
    width: z.number().int().positive().multipleOf(MAP_TILE_SIZE),
    height: z.number().int().positive().multipleOf(MAP_TILE_SIZE),
  })
  .refine((plot) => plot.x + plot.width <= MAP_WIDTH && plot.y + plot.height <= MAP_HEIGHT, {
    message: '小屋地块超出地图范围',
  });
export type Plot = z.infer<typeof PlotSchema>;

/** 唯一小镇的空壳：名称、地图规格与预设地块，登录、移动、聊天与小屋编辑不在此协议内。 */
export const TownSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  map: TownMapSchema,
  plots: z.array(PlotSchema),
});
export type Town = z.infer<typeof TownSchema>;

export const TownResponseSchema = z.object({
  apiVersion: z.literal(API_VERSION),
  town: TownSchema,
});
export type TownResponse = z.infer<typeof TownResponseSchema>;

/**
 * 公共健康检查只暴露最小信息：进程是否可服务、持久化是否就绪。
 * 版本、路径与堆栈一律不进入该响应。
 */
export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'unavailable']),
  persistence: z.enum(['ready', 'unavailable']),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/**
 * 分层化身可选目录的服务端权威 id 列表：#43 素材目录与协议校验共用同一套选项，
 * 未知目录项和夹带速度、能力等额外字段的组合都会被拒绝。
 */
export const AVATAR_HAIR_STYLE_IDS = ['short', 'long', 'bun', 'curly', 'ponytail', 'buzz'] as const;
export const AVATAR_HAIR_COLOR_IDS = ['ink', 'brown', 'chestnut', 'flax'] as const;
export const AVATAR_FACIAL_HAIR_IDS = ['clean', 'stubble', 'mustache', 'goatee', 'beard'] as const;
export const AVATAR_HEADWEAR_IDS = [
  'none',
  'straw-hat',
  'cap',
  'beanie',
  'flower-crown',
  'headphones',
  'bunny-ears',
] as const;
export const AVATAR_OUTFIT_IDS = ['gardener', 'fisher', 'painter', 'hiker', 'tea', 'chef'] as const;
export const AVATAR_OUTFIT_COLOR_IDS = ['moss', 'navy', 'brick', 'ochre', 'denim', 'plum'] as const;

/** 一套分层化身选择的协议校验：六项必须齐全且都属于目录，禁止夹带额外字段。 */
export const AvatarSelectionSchema = z
  .object({
    hairStyle: z.enum(AVATAR_HAIR_STYLE_IDS),
    hairColor: z.enum(AVATAR_HAIR_COLOR_IDS),
    facialHair: z.enum(AVATAR_FACIAL_HAIR_IDS),
    headwear: z.enum(AVATAR_HEADWEAR_IDS),
    outfit: z.enum(AVATAR_OUTFIT_IDS),
    outfitColor: z.enum(AVATAR_OUTFIT_COLOR_IDS),
  })
  .strict();
export type AvatarSelection = z.infer<typeof AvatarSelectionSchema>;

/** 当前镇民的身份：对外可见的镇民 id、昵称与已保存的分层化身选择（未选择前为 null）。 */
export const ResidentSchema = z.object({
  id: z.string().uuid(),
  nickname: z.string().min(1),
  avatar: AvatarSelectionSchema.nullable(),
});
export type Resident = z.infer<typeof ResidentSchema>;

/** 激活请求提交登录码，首次激活时同时提交昵称与化身选择；avatar 由处理器单独校验以返回稳定错误码。 */
export const ActivateRequestSchema = z
  .object({
    code: z.string().min(1),
    nickname: z.string().optional(),
    avatar: z.unknown().optional(),
  })
  .strict();
export type ActivateRequest = z.infer<typeof ActivateRequestSchema>;

/** “我的形象”更新请求：提交完整六项化身选择，不允许局部补丁或额外属性。 */
export const UpdateAvatarRequestSchema = z
  .object({
    avatar: z.unknown(),
  })
  .strict();
export type UpdateAvatarRequest = z.infer<typeof UpdateAvatarRequestSchema>;

/** 激活成功与身份查询返回相同的身份形状。 */
export const IdentityResponseSchema = z.object({
  apiVersion: z.literal(API_VERSION),
  resident: ResidentSchema,
});
export type IdentityResponse = z.infer<typeof IdentityResponseSchema>;
export const ActivateResponseSchema = IdentityResponseSchema;
export const MeResponseSchema = IdentityResponseSchema;
export type ActivateResponse = z.infer<typeof ActivateResponseSchema>;
export type MeResponse = z.infer<typeof MeResponseSchema>;

/** 所有 API 错误都由稳定的错误码与可理解的中文提示组成。 */
export const ApiErrorCodeSchema = z.enum([
  'invalid_code',
  'nickname_required',
  'nickname_invalid',
  'nickname_taken',
  'avatar_required',
  'avatar_invalid',
  'rate_limited',
  'unauthorized',
  'forbidden',
  'invalid_request',
  'not_found',
  'internal_error',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  error: ApiErrorCodeSchema,
  message: z.string().min(1),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
