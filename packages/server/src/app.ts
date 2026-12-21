import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import {
  API_BASE_PATH,
  API_VERSION,
  HEALTH_PATH,
  HealthResponseSchema,
  TownResponseSchema,
} from '@our-town/protocol';
import type { DbClient } from './db/client.js';

/** 健康检查最多等这么久，超时即视为持久化不可用，绝不挂住探针。 */
const HEALTH_TIMEOUT_MS = 1_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('database probe timed out'));
    }, ms);
    timer.unref();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

async function persistenceReady(db: DbClient): Promise<boolean> {
  try {
    const status = await withTimeout(db.ping(), HEALTH_TIMEOUT_MS);
    return status.schemaVersion > 0 && status.schemaVersion === status.expectedSchemaVersion;
  } catch {
    return false;
  }
}

export function buildApp(db: DbClient): FastifyInstance {
  const app = Fastify({ logger: false });

  app.get(HEALTH_PATH, async (_request, reply) => {
    const ready = await persistenceReady(db);
    const body = HealthResponseSchema.parse(
      ready
        ? { status: 'ok', persistence: 'ready' }
        : { status: 'unavailable', persistence: 'unavailable' },
    );
    // 公共探针不缓存，也不暴露版本、路径或堆栈。
    reply.header('cache-control', 'no-store');
    return reply.status(ready ? 200 : 503).send(body);
  });

  app.get(`${API_BASE_PATH}/town`, async (_request, reply) => {
    const town = await db.getTown();
    reply.header('cache-control', 'no-store');
    return TownResponseSchema.parse({ apiVersion: API_VERSION, town });
  });

  // 未预期错误一律收敛为最小响应，细节只写服务端日志。
  app.setErrorHandler((error: FastifyError, _request, reply) => {
    console.error('[server] request failed:', error.message);
    return reply.status(500).send({ error: 'internal_error' });
  });

  return app;
}
