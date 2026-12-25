import { randomUUID } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply } from 'fastify';
import {
  API_BASE_PATH,
  API_VERSION,
  AUTH_ACTIVATE_PATH,
  ActivateRequestSchema,
  ActivateResponseSchema,
  BakedCharacterIdSchema,
  HEALTH_PATH,
  HealthResponseSchema,
  ME_AVATAR_PATH,
  ME_PATH,
  MeResponseSchema,
  NICKNAME_MAX_LENGTH,
  TownResponseSchema,
  UpdateAvatarRequestSchema,
  type BakedCharacterId,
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
import { formatError, logAccess } from './logging.js';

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

/** 发放同源安全 Cookie：HttpOnly、Secure、SameSite=Lax，按路径与有效期写入。 */
function setSessionCookie(
  reply: FastifyReply,
  name: string,
  value: string,
  path: string,
  ttlMs: number,
): void {
  reply.setCookie(name, value, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path,
    maxAge: Math.floor(ttlMs / 1000),
  });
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
  const app = Fastify({
    logger: false,
    bodyLimit: BODY_LIMIT_BYTES,
    // 只信任本机回环上的 Nginx 转发头，让限速能按真实来源 IP 区分，同时防止外部伪造。
    trustProxy: '127.0.0.1',
  });
  const rateLimiter = new LoginRateLimiter();

  // @fastify/cookie：提供 request.cookies 解析与 reply.setCookie 序列化。
  app.register(fastifyCookie);

  // API 响应一律不缓存；静态资源缓存策略由 Nginx 处理。
  app.addHook('onSend', async (request, reply) => {
    if (request.url.startsWith(`${API_BASE_PATH}/`)) {
      reply.header('cache-control', 'no-store');
    }
  });

  // 脱敏访问日志：只记录方法、去查询串的路径、状态码与耗时，不记录请求头、Cookie 或正文。
  app.addHook('onResponse', async (request, reply) => {
    logAccess({
      method: request.method,
      path: request.url,
      status: reply.statusCode,
      durationMs: reply.elapsedTime,
    });
  });

  // 非安全方法必须使用 JSON，并在浏览器带 Origin 时校验与 Host 同源。
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith(`${API_BASE_PATH}/`)) {
      return;
    }
    if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') {
      return;
    }
    const contentType = request.headers['content-type'];
    const mediaType = contentType?.split(';')[0]?.trim().toLowerCase();
    if (mediaType !== 'application/json') {
      return sendError(reply, 415, 'invalid_request', '请求必须使用 application/json');
    }
    const origin = request.headers.origin;
    if (origin === undefined) {
      // 非浏览器客户端（CLI、测试）不带 Origin；浏览器跨站请求一定会带。
      return;
    }
    const host = request.headers.host;
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host;
    } catch {
      originHost = null;
    }
    if (originHost === null || host === undefined || originHost !== host) {
      return sendError(reply, 403, 'forbidden', '请求来源不被允许');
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
    const parsed = ActivateRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'invalid_request', '请求格式不正确：请提交登录码与昵称');
    }

    // 在等待数据库前原子占用限速名额；只有“登录码无效”才真正消耗名额。
    const sourceKey = request.ip;
    const retryAfter = rateLimiter.tryAcquire(sourceKey, now.getTime());
    if (retryAfter !== null) {
      reply.header('retry-after', String(retryAfter));
      return sendError(reply, 429, 'rate_limited', '尝试次数过多，请稍后再试');
    }

    // 化身选择按目录严格校验：未知 id、旧分层对象或额外字段都返回稳定错误码。
    let avatar: BakedCharacterId | undefined;
    if (parsed.data.avatar !== undefined) {
      const parsedAvatar = BakedCharacterIdSchema.safeParse(parsed.data.avatar);
      if (!parsedAvatar.success) {
        rateLimiter.refund(sourceKey);
        return sendError(reply, 400, 'avatar_invalid', '化身选择不在可选目录内或格式不正确');
      }
      avatar = parsedAvatar.data;
    }

    const newSession = buildSession(now);
    const result = await db.authActivate({
      codeHash: hashLoginCode(normalizeLoginCode(parsed.data.code)),
      now: now.toISOString(),
      ...(parsed.data.nickname === undefined ? {} : { nickname: parsed.data.nickname }),
      ...(avatar === undefined ? {} : { avatar }),
      session: newSession.session,
    });

    switch (result.outcome) {
      case 'ok': {
        rateLimiter.refund(sourceKey);
        // 两枚令牌只放同源安全 Cookie；前端脚本无法直接读取。
        setSessionCookie(reply, ACCESS_COOKIE, newSession.accessToken, '/', ACCESS_TOKEN_TTL_MS);
        setSessionCookie(
          reply,
          REFRESH_COOKIE,
          newSession.refreshToken,
          REFRESH_COOKIE_PATH,
          REFRESH_TOKEN_TTL_MS,
        );
        return reply.status(200).send(
          ActivateResponseSchema.parse({
            apiVersion: API_VERSION,
            resident: result.resident,
          }),
        );
      }
      case 'nickname_required':
        rateLimiter.refund(sourceKey);
        return sendError(reply, 400, 'nickname_required', '首次进入小镇，请先设置一个昵称');
      case 'nickname_invalid':
        rateLimiter.refund(sourceKey);
        return sendError(
          reply,
          400,
          'nickname_invalid',
          `昵称不能为空，且不超过 ${String(NICKNAME_MAX_LENGTH)} 个字符`,
        );
      case 'nickname_taken':
        rateLimiter.refund(sourceKey);
        return sendError(reply, 409, 'nickname_taken', '这个昵称已经被使用了，请换一个');
      case 'avatar_required':
        rateLimiter.refund(sourceKey);
        return sendError(reply, 400, 'avatar_required', '进入小镇前，请先选择你的化身形象');
      case 'avatar_invalid':
        rateLimiter.refund(sourceKey);
        return sendError(reply, 400, 'avatar_invalid', '化身选择不在可选目录内或格式不正确');
      case 'invalid_code':
        // 过期、非法、已使用统一错误与同一提示，不枚举账号是否存在；名额保留为失败计数。
        return sendError(reply, 401, 'invalid_code', '登录码无效或已过期');
    }
  });

  app.get(ME_PATH, async (request, reply) => {
    const token = request.cookies[ACCESS_COOKIE];
    const resident =
      token === undefined || token === ''
        ? null
        : await db.authResolveAccess(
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

  app.put(ME_AVATAR_PATH, async (request, reply) => {
    const token = request.cookies[ACCESS_COOKIE];
    if (token === undefined || token === '') {
      return sendError(reply, 401, 'unauthorized', '尚未登录或登录已失效');
    }
    const parsedBody = UpdateAvatarRequestSchema.safeParse(request.body);
    const parsedAvatar = parsedBody.success
      ? BakedCharacterIdSchema.safeParse(parsedBody.data.avatar)
      : undefined;
    if (parsedAvatar === undefined || !parsedAvatar.success) {
      return sendError(reply, 400, 'avatar_invalid', '化身选择不在可选目录内或格式不正确');
    }
    const outcome = await db.updateAvatar({
      tokenHash: hashSessionToken('access', token),
      now: new Date().toISOString(),
      avatar: parsedAvatar.data,
    });
    switch (outcome.outcome) {
      case 'ok':
        return reply
          .status(200)
          .send(MeResponseSchema.parse({ apiVersion: API_VERSION, resident: outcome.resident }));
      case 'unauthorized':
        return sendError(reply, 401, 'unauthorized', '尚未登录或登录已失效');
      case 'avatar_invalid':
        return sendError(reply, 400, 'avatar_invalid', '化身选择不在可选目录内或格式不正确');
    }
  });

  app.setNotFoundHandler((_request, reply) =>
    sendError(reply, 404, 'not_found', '接口不存在'),
  );

  // 未预期错误一律收敛为最小响应，细节只写服务端日志；请求格式类错误给出可理解提示。
  app.setErrorHandler((error: FastifyError, _request, reply) => {
    const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (statusCode === 413) {
      return sendError(reply, 413, 'invalid_request', '请求体过大');
    }
    if (statusCode === 415) {
      return sendError(reply, 415, 'invalid_request', '请求必须使用 application/json');
    }
    if (statusCode >= 400 && statusCode < 500) {
      return sendError(reply, statusCode, 'invalid_request', '请求格式不正确');
    }
    // 5xx 只写脱敏后的错误摘要，不输出堆栈、请求体或请求头。
    console.error(`[server] request failed: ${formatError(error)}`);
    return sendError(reply, 500, 'internal_error', '服务器暂时无法处理请求');
  });

  return app;
}
