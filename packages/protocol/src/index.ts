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

/** 一个预设地块在小镇中的固定位置与尺寸，单位为小镇坐标。 */
export const PlotSchema = z.object({
  id: z.string().uuid(),
  plotIndex: z.number().int().min(0),
  label: z.string().min(1),
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});
export type Plot = z.infer<typeof PlotSchema>;

/** 唯一小镇的空壳：名称与预设地块，登录、移动、聊天与小屋编辑不在此协议内。 */
export const TownSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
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

/** 当前镇民的身份：只包含对外可见的镇民 id 与昵称。 */
export const ResidentSchema = z.object({
  id: z.string().uuid(),
  nickname: z.string().min(1),
});
export type Resident = z.infer<typeof ResidentSchema>;

/** 激活请求只提交登录码；昵称仅在首次激活时必填。 */
export const ActivateRequestSchema = z.object({
  code: z.string().min(1),
  nickname: z.string().optional(),
});
export type ActivateRequest = z.infer<typeof ActivateRequestSchema>;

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
