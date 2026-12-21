import { z } from 'zod';

/**
 * HTTP 协议显式版本化：v0.1 不保持跨前端版本兼容，
 * 客户端用同一个常量校验服务端响应。
 */
export const API_VERSION = 1 as const;
export const API_BASE_PATH = '/api/v1' as const;
export const HEALTH_PATH = '/healthz' as const;

/** 一个预设地块在小镇中的固定位置与尺寸，单位为世界单位。 */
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

/** 唯一小镇的空壳：名称与预置地块，登录、移动、聊天与小屋编辑不在此协议内。 */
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
