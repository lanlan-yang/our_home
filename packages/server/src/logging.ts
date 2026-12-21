/**
 * 脱敏日志工具：日志只允许包含最小运行事实（请求方法、去查询串的路径、状态码、耗时与错误摘要）。
 * 令牌、登录码、Cookie、请求正文与请求体一律不写入日志；即使上层误把敏感文本塞进消息，也会在这里被擦除。
 */

/** 自由文本里可能出现的 Cookie / Authorization 头片段，整段替换掉。 */
const AUTH_HEADER_PATTERN = /\b(?:cookie|set-cookie|authorization)\s*:\s*[^\r\n]+/gi;
/** 会话 Cookie 键值整组隐藏，连 Cookie 名也不写入日志。 */
const COOKIE_PAIR_PATTERN = /\b(?:ourtown_(?:access|refresh))=[^\s;,"']+/gi;
/** Bearer 令牌整段隐藏。 */
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
/** 一次性登录码的展示形式：4 字符一组的 Base32 分组（4～8 组）。 */
const GROUPED_LOGIN_CODE_PATTERN = /\b[A-Z2-7]{4}(?:-[A-Z2-7]{4}){3,7}\b/g;
/** 登录码的规范形式（无连字符的 32 位 Base32）。 */
const CANONICAL_LOGIN_CODE_PATTERN = /\b[A-Z2-7]{32}\b/g;

/** 结构化字段中永远不允许落日志的键名（小写、去掉下划线/连字符后比较）。 */
const SENSITIVE_KEYS = new Set([
  'authorization',
  'body',
  'code',
  'cookie',
  'cookies',
  'header',
  'headers',
  'logincode',
  'nickname',
  'password',
  'payload',
  'requestbody',
  'secret',
  'session',
  'setcookie',
  'token',
  'tokens',
  'accesstoken',
  'refreshtoken',
  'sessiontoken',
]);

function isSensitiveKey(key: string): boolean {
  // 去掉分隔符并转小写，让 access_token、access-token 与 accessToken 走同一判定。
  return SENSITIVE_KEYS.has(key.replace(/[_-]/g, '').toLowerCase());
}

/** 对一段自由文本做脱敏，并压成单行，避免日志换行注入。 */
export function redactText(value: string): string {
  return value
    .replace(AUTH_HEADER_PATTERN, '[REDACTED]')
    .replace(COOKIE_PAIR_PATTERN, '[REDACTED]')
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(GROUPED_LOGIN_CODE_PATTERN, '[REDACTED]')
    .replace(CANONICAL_LOGIN_CODE_PATTERN, '[REDACTED]')
    .replace(/[\r\n]+/g, ' ');
}

/** 对结构化字段递归脱敏：敏感键整项替换，其余字符串走文本脱敏。 */
export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 4) {
    return '[TRUNCATED]';
  }
  if (typeof value === 'string') {
    return redactText(value);
  }
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value === null ||
    value === undefined
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const sanitized: Record<string, unknown> = {};
    for (const [key, fieldValue] of Object.entries(value)) {
      sanitized[key] = isSensitiveKey(key) ? '[REDACTED]' : redactValue(fieldValue, depth + 1);
    }
    return sanitized;
  }
  return '[REDACTED]';
}

/** 把异常压成可安全写入日志的一行摘要：只保留类型、错误码与脱敏且截断后的消息，不输出堆栈。 */
export function formatError(error: unknown): string {
  if (error instanceof Error) {
    const rawCode = (error as { code?: unknown }).code;
    const codePart =
      typeof rawCode === 'string' || typeof rawCode === 'number' ? ` (${String(rawCode)})` : '';
    const message = redactText(error.message).slice(0, 300);
    return `${error.name}${codePart}: ${message}`;
  }
  return redactText(String(error)).slice(0, 300);
}

export interface AccessLogEntry {
  method: string;
  /** 原始请求 URL；日志里会去掉查询串与片段并脱敏。 */
  path: string;
  status: number;
  durationMs: number;
}

/** 生成单行访问日志：不包含请求头、Cookie、正文，也不包含查询字符串参数。 */
export function accessLogLine(entry: AccessLogEntry): string {
  const method = entry.method.toUpperCase().replace(/[^A-Z]/g, '') || 'UNKNOWN';
  const pathOnly = entry.path.split(/[?#]/, 1)[0] ?? '/';
  const path = (redactText(pathOnly).slice(0, 200) || '/').replace(/\s+/g, '%20');
  const status = Number.isInteger(entry.status) ? entry.status : 0;
  const durationMs = Number.isFinite(entry.durationMs) ? Math.max(0, Math.round(entry.durationMs)) : 0;
  return `[access] ${method} ${path} ${status} ${durationMs}ms`;
}

/** 访问日志统一走这里，便于测试替换/捕获。 */
export function logAccess(entry: AccessLogEntry): void {
  console.log(accessLogLine(entry));
}
