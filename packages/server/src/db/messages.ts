import type { BakedCharacterId, Resident, Town } from '@our-town/protocol';

/** 数据库 Worker 对外暴露的命令集合，每条命令都有明确的返回类型。 */
export interface DbCommands {
  ping: { request: { type: 'ping' }; result: DbStatus };
  town: { request: { type: 'town' }; result: Town };
  migrate: { request: { type: 'migrate' }; result: MigrationReport };
  close: { request: { type: 'close' }; result: { closed: true } };
  'admin:create-resident': {
    request: {
      type: 'admin:create-resident';
      accountId: string;
      residentId: string;
      createdAt: string;
      loginCode: LoginCodeInput;
    };
    result: { accountId: string; residentId: string };
  };
  'admin:regenerate-login-code': {
    request: {
      type: 'admin:regenerate-login-code';
      residentId: string;
      loginCode: LoginCodeInput;
    };
    result: RegenerateLoginCodeOutcome;
  };
  'auth:activate': {
    request: {
      type: 'auth:activate';
      codeHash: string;
      now: string;
      nickname?: string;
      avatar?: BakedCharacterId;
      session: NewSessionInput;
    };
    result: ActivateOutcome;
  };
  'auth:resolve-access': {
    request: { type: 'auth:resolve-access'; tokenHash: string; now: string };
    result: Resident | null;
  };
  'me:update-avatar': {
    request: { type: 'me:update-avatar'; tokenHash: string; now: string; avatar: BakedCharacterId };
    result: UpdateAvatarOutcome;
  };
}

export type DbRequest = DbCommands[keyof DbCommands]['request'];
export type DbResult<T extends DbRequest> = DbCommands[T['type']]['result'];

/** 一次性登录码：主线程只把摘要与有效期交给 Worker，明文不进入数据库边界。 */
export interface LoginCodeInput {
  id: string;
  codeHash: string;
  createdAt: string;
  expiresAt: string;
}

export interface SessionTokenInput {
  id: string;
  hash: string;
  expiresAt: string;
}

/** 激活成功时要写入的初始双令牌会话：摘要由主线程计算，Worker 只负责事务落库。 */
export interface NewSessionInput {
  id: string;
  createdAt: string;
  refreshExpiresAt: string;
  accessToken: SessionTokenInput;
  refreshToken: SessionTokenInput;
}

/** 激活事务的结果：业务错误以稳定码返回，不依赖异常文本。 */
export type ActivateOutcome =
  | { outcome: 'ok'; resident: Resident }
  | { outcome: 'invalid_code' }
  | { outcome: 'nickname_required' }
  | { outcome: 'nickname_invalid' }
  | { outcome: 'nickname_taken' }
  | { outcome: 'avatar_required' }
  | { outcome: 'avatar_invalid' };

/** “我的形象”更新结果：令牌失效、目录项非法或全部字段校验失败时返回稳定码。 */
export type UpdateAvatarOutcome =
  | { outcome: 'ok'; resident: Resident }
  | { outcome: 'unauthorized' }
  | { outcome: 'avatar_invalid' };

export type RegenerateLoginCodeOutcome =
  | { outcome: 'ok' }
  | { outcome: 'resident_not_found' };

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
