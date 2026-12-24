import { Worker } from 'node:worker_threads';
import type { Resident, Town } from '@our-town/protocol';
import type {
  ActivateOutcome,
  DbCommands,
  DbRequest,
  DbResponseMessage,
  DbResult,
  DbStatus,
  MigrationReport,
  RegenerateLoginCodeOutcome,
  UpdateAvatarOutcome,
} from './messages.js';

type CommandInput<K extends keyof DbCommands> = Omit<DbCommands[K]['request'], 'type'>;

const moduleUrl = new URL(import.meta.url);
// 源码里 worker 是 .ts（由 tsx 加载），构建后是 .js；按当前模块的扩展名选择，避免两套入口。
const workerExtension = moduleUrl.pathname.endsWith('.ts') ? '.ts' : '.js';
const workerUrl = new URL(`./db-worker${workerExtension}`, moduleUrl);

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

/** 主线程侧的数据库入口：把命令发给专用 Worker，主线程自身不加载同步驱动。 */
export class DbClient {
  readonly #worker: Worker;
  readonly #pending = new Map<number, Pending>();
  #nextId = 1;
  #closed = false;

  constructor(dataDir: string) {
    this.#worker = new Worker(workerUrl, { workerData: { dataDir } });
    this.#worker.on('message', (message: DbResponseMessage) => {
      const pending = this.#pending.get(message.id);
      if (pending === undefined) {
        return;
      }
      this.#pending.delete(message.id);
      if (message.ok) {
        pending.resolve(message.data);
      } else {
        pending.reject(new Error(message.error));
      }
    });
    this.#worker.on('error', (error: Error) => {
      this.#failAll(error);
    });
    this.#worker.on('exit', (code) => {
      this.#closed = true;
      if (code !== 0) {
        this.#failAll(new Error(`database worker exited with code ${code}`));
      }
    });
  }

  #failAll(error: Error): void {
    for (const pending of this.#pending.values()) {
      pending.reject(error);
    }
    this.#pending.clear();
  }

  #call<T extends DbRequest>(request: T): Promise<DbResult<T>> {
    if (this.#closed) {
      return Promise.reject(new Error('database worker is closed'));
    }
    const id = this.#nextId;
    this.#nextId += 1;
    return new Promise<DbResult<T>>((resolve, reject) => {
      this.#pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.#worker.postMessage({ id, request });
    });
  }

  /** 读写游标是否可用，以及数据库结构版本与代码期望是否一致。 */
  ping(): Promise<DbStatus> {
    return this.#call({ type: 'ping' });
  }

  getTown(): Promise<Town> {
    return this.#call({ type: 'town' });
  }

  /** 显式迁移：只由 CLI 或显式脚本调用，应用启动不会自动执行。 */
  migrate(): Promise<MigrationReport> {
    return this.#call({ type: 'migrate' });
  }

  /** 管理员 CLI：创建账号、镇民与第一枚一次性登录码（只收到摘要）。 */
  adminCreateResident(
    input: CommandInput<'admin:create-resident'>,
  ): Promise<{ accountId: string; residentId: string }> {
    return this.#call({ type: 'admin:create-resident', ...input });
  }

  /** 管理员 CLI：为已有镇民重新生成登录码，并让旧未使用码失效。 */
  adminRegenerateLoginCode(
    input: CommandInput<'admin:regenerate-login-code'>,
  ): Promise<RegenerateLoginCodeOutcome> {
    return this.#call({ type: 'admin:regenerate-login-code', ...input });
  }

  /** 激活事务：校验码与昵称、消费登录码并落库初始会话。 */
  authActivate(input: CommandInput<'auth:activate'>): Promise<ActivateOutcome> {
    return this.#call({ type: 'auth:activate', ...input });
  }

  /** 按访问令牌摘要解析当前镇民；无效时返回 null。 */
  authResolveAccess(tokenHash: string, now: string): Promise<Resident | null> {
    return this.#call({ type: 'auth:resolve-access', tokenHash, now });
  }

  /** “我的形象”：按访问令牌摘要定位镇民并整体更新六项化身选择。 */
  updateAvatar(input: CommandInput<'me:update-avatar'>): Promise<UpdateAvatarOutcome> {
    return this.#call({ type: 'me:update-avatar', ...input });
  }

  async close(): Promise<void> {
    if (this.#closed) {
      return;
    }
    try {
      // 先让 Worker 自己关库（WAL checkpoint 与句柄释放都在它内部），再终止线程。
      await this.#call({ type: 'close' });
    } catch {
      // 关库失败不应该阻止进程退出。
    }
    this.#closed = true;
    this.#failAll(new Error('database worker is closing'));
    await this.#worker.terminate();
  }
}
