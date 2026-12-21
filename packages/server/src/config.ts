import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface RuntimeConfig {
  /** 应用只监听回环，公网入口由 Nginx 终止 TLS 后转发。 */
  host: string;
  port: number;
  /** 数据库文件所在目录，位于发布目录之外，随部署保留。 */
  dataDir: string;
}

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 8787;
/** 默认数据目录固定指向仓库根（src 与 dist 到根都是三层），与启动时的工作目录无关。 */
const DEFAULT_DATA_DIR = fileURLToPath(new URL('../../../data', import.meta.url));
/** 生产环境只允许绑定这些回环地址：公网入口只能由 Nginx 承担（ADR-0005）。 */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

export function resolveConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const rawPort = env.PORT;
  const port = rawPort === undefined || rawPort === '' ? DEFAULT_PORT : Number.parseInt(rawPort, 10);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`invalid PORT: ${String(rawPort)}`);
  }
  const rawDataDir = env.DATA_DIR;
  if ((rawDataDir === undefined || rawDataDir === '') && env.NODE_ENV === 'production') {
    // 生产环境必须显式指定：默认值指向仓库根，部署到不可变发布目录后会随 release 一起被替换，
    // 那等于每次发布换一座空小镇（ADR-0005 要求数据目录与发布目录分离）。
    throw new Error('DATA_DIR must be set explicitly when NODE_ENV=production');
  }
  const host = env.HOST === undefined || env.HOST === '' ? DEFAULT_HOST : env.HOST;
  if (env.NODE_ENV === 'production' && !LOOPBACK_HOSTS.has(host)) {
    // 生产进程只能监听回环：即使配置写错，也拒绝直接暴露到公网。
    throw new Error(`HOST must be a loopback address when NODE_ENV=production: ${host}`);
  }
  const dataDir = resolve(
    rawDataDir === undefined || rawDataDir === '' ? DEFAULT_DATA_DIR : rawDataDir,
  );
  return { host, port, dataDir };
}
