import { randomUUID } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply } from 'fastify';
import {
  API_BASE_PATH,
  API_VERSION,
  AUTH_ACTIVATE_PATH,
  ActivateRequestSchema,
  ActivateResponseSchema,
  HEALTH_PATH,
  HealthResponseSchema,
  ME_PATH,
  MeResponseSchema,
  NICKNAME_MAX_LENGTH,
  TownResponseSchema,
  type ApiErrorCode,
} from '@our-town/protocol';
import {
  ACCESS_COOKIE,
  ACCESS_TOKEN_TTL_MS,
  REFRESH_COOKIE,
  REFRESH_COOKIE_PATH,
  REFRESH_TOKEN_TTL_MS,
  generateToken,
  hashLoginCode,
  hashSessionToken,
  normalizeLoginCode,
} from './auth/secrets.js';
import { LoginRateLimiter } from './auth/rate-limit.js';
import type { DbClient } from './db/client.js';
import { schemaMatchesCode, type NewSessionInput } from './db/messages.js';

/** 健康检查最多等这么久，超时即视为持久化不可用，绝不挂住探针。 */
const HEALTH_TIMEOUT_MS = 1_000;
/** 请求体上限 16 KiB：登录与后续接口都不需要更大的请求体。 */
const BODY_LIMIT_BYTES = 16 * 1024;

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
    return schemaMatchesCode(await withTimeout(db.ping(), HEALTH_TIMEOUT_MS));
  } catch {
    return false;
  }
}

function sendError(
  reply: FastifyReply,
  status: number,
  code: ApiErrorCode,
  message: string,
): FastifyReply {
  return reply.status(status).send({ error: code, message });
}

interface NewSessionWithPlainTokens {
  session: NewSessionInput;
  accessToken: string;
  refreshToken: string;
}

/** 生成初始双令牌会话：明文只在内存与 Cookie 中出现，交给 Worker 的只有摘要。 */
function buildSession(now: Date): NewSessionWithPlainTokens {
  const createdAt = now.toISOString();
  const accessToken = generateToken();
  const refreshToken = generateToken();
  const refreshExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS).toISOString();
  return {
    accessToken,
    refreshToken,
    session: {
      id: randomUUID(),
      createdAt,
      refreshExpiresAt,
      accessToken: {
        id: randomUUID(),
        hash: hashSessionToken('access', accessToken),
        expiresAt: new Date(now.getTime() + ACCESS_TOKEN_TTL_MS).toISOString(),
      },
      refreshToken: {
        id: randomUUID(),
        hash: hashSessionToken('refresh', refreshToken),
        expiresAt: refreshExpiresAt,
      },
    },
  };
}

export function buildApp(db: DbClient): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: BODY_LIMIT_BYTES });
  const rateLimiter = new LoginRateLimiter();

  // @fastify/cookie：提供 request.cookies 解析与 reply.setCookie 序列化。
  app.register(fastifyCookie);

  // API 响应一律不缓存；静态资源缓存策略由 Nginx 处理。
  app.addHook('onSend', async (request, reply) => {
    if (request.url.startsWith(`${API_BASE_PATH}/`)) {
      reply.header('cache-control', 'no-store');
    }
  });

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
    return reply.status(200).send(TownResponseSchema.parse({ apiVersion: API_VERSION, town }));
  });

  app.post(AUTH_ACTIVATE_PATH, async (request, reply) => {
    const now = new Date();
    const nowMs = now.getTime();
    const sourceKey = request.ip;

    // 先看是否处于失败退避期：被限速时连合法登录码也要等窗口过去。
    const retryAfter = rateLimiter.retryAfterSeconds(sourceKey, nowMs);
    if (retryAfter !== null) {
      reply.header('retry-after', String(retryAfter));
      return sendError(reply, 429, 'rate_limited', '尝试次数过多，请稍后再试');
    }

    const parsed = ActivateRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'invalid_request', '请求格式不正确：请提交登录码与昵称');
    }

    const newSession = buildSession(now);
    const outcome = await db.authActivate({
      codeHash: hashLoginCode(normalizeLoginCode(parsed.data.code)),
      now: now.toISOString(),
      ...(parsed.data.nickname === undefined ? {} : { nickname: parsed.data.nickname }),
      session: newSession.session,
    });

    switch (outcome.outcome) {
      case 'ok': {
        // 两枚令牌只放同源安全 Cookie；前端脚本无法直接读取。
        reply.setCookie(ACCESS_COOKIE, newSession.accessToken, {
          httpOnly: true,
          secure: true,
          sameSite: 'lax',
          path: '/',
          maxAge: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
        });
        reply.setCookie(REFRESH_COOKIE, newSession.refreshToken, {
          httpOnly: true,
          secure: true,
          sameSite: 'lax',
          path: REFRESH_COOKIE_PATH,
          maxAge: Math.floor(REFRESH_TOKEN_TTL_MS / 1000),
        });
        return reply.status(200).send(
          ActivateResponseSchema.parse({
            apiVersion: API_VERSION,
            resident: outcome.resident,
          }),
        );
      }
      case 'nickname_required':
        return sendError(reply, 400, 'nickname_required', '首次进入小镇，请先设置一个昵称');
      case 'nickname_invalid':
        return sendError(
          reply,
          400,
          'nickname_invalid',
          `昵称不能为空，且不超过 ${String(NICKNAME_MAX_LENGTH)} 个字符`,
        );
      case 'nickname_taken':
        return sendError(reply, 409, 'nickname_taken', '这个昵称已经被使用了，请换一个');
      case 'invalid_code':
        // 过期、非法、已使用统一错误与同一提示，不枚举账号是否存在。
        rateLimiter.recordFailure(sourceKey, nowMs);
        return sendError(reply, 401, 'invalid_code', '登录码无效或已过期');
    }
  });

  app.get(ME_PATH, async (request, reply) => {
    const token = request.cookies[ACCESS_COOKIE];
    if (token === undefined || token === '') {
      return sendError(reply, 401, 'unauthorized', '尚未登录或登录已失效');
    }
    const resident = await db.authResolveAccess(
      hashSessionToken('access', token),
      new Date().toISOString(),
    );
    if (resident === null) {
      return sendError(reply, 401, 'unauthorized', '尚未登录或登录已失效');
    }
    return reply
      .status(200)
      .send(MeResponseSchema.parse({ apiVersion: API_VERSION, resident }));
  });

  app.setNotFoundHandler((_request, reply) =>
    sendError(reply, 404, 'not_found', '接口不存在'),
  );

  // 未预期错误一律收敛为最小响应，细节只写服务端日志；请求格式类错误给出可理解提示。
  app.setErrorHandler((error: FastifyError, _request, reply) => {
    const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (statusCode >= 400 && statusCode < 500) {
      return sendError(reply, statusCode, 'invalid_request', '请求格式不正确');
    }
    console.error('[server] request failed:', error.message);
    return sendError(reply, 500, 'internal_error', '服务器暂时无法处理请求');
  });

  return app;
}
