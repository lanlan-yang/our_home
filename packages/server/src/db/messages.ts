import type { Town } from '@our-town/protocol';

/** 数据库 Worker 对外暴露的命令集合，每条命令都有明确的返回类型。 */
export interface DbCommands {
  ping: { request: { type: 'ping' }; result: DbStatus };
  town: { request: { type: 'town' }; result: Town };
  migrate: { request: { type: 'migrate' }; result: MigrationReport };
  close: { request: { type: 'close' }; result: { closed: true } };
}

export type DbRequest = DbCommands[keyof DbCommands]['request'];
export type DbResult<T extends DbRequest> = DbCommands[T['type']]['result'];

/** 持久化状态：健康检查与启动校验共用的最小事实。 */
export interface DbStatus {
  schemaVersion: number;
  expectedSchemaVersion: number;
}

/**
 * 唯一的“结构版本是否可用”判定：启动门禁与健康检查都走这里，
 * 避免两处各写一半条件而慢慢分叉。
 */
export function schemaMatchesCode(status: DbStatus): boolean {
  return status.schemaVersion > 0 && status.schemaVersion === status.expectedSchemaVersion;
}

export interface MigrationReport extends DbStatus {
  appliedVersions: number[];
}

export interface DbRequestMessage {
  id: number;
  request: DbRequest;
}

export type DbResponseMessage =
  | { id: number; ok: true; data: unknown }
  | { id: number; ok: false; error: string };
