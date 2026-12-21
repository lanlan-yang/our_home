import { createHash, randomBytes } from 'node:crypto';

/** 访问令牌 7 天有效；刷新令牌 30 天无活动窗口；一次性登录码 7 天有效。 */
export const ACCESS_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const LOGIN_CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** 两枚令牌 Cookie：同源、HttpOnly、Secure、SameSite=Lax；刷新 Cookie 只发往刷新接口。 */
export const ACCESS_COOKIE = 'ourtown_access';
export const REFRESH_COOKIE = 'ourtown_refresh';
export const REFRESH_COOKIE_PATH = '/api/v1/auth/refresh';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function encodeBase32(bytes: Uint8Array): string {
  let buffer = 0;
  let bits = 0;
  let output = '';
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(buffer << (5 - bits)) & 31];
  }
  return output;
}

/** 输入规范化：忽略空白与连字符并转大写，让朋友手输登录码时不因格式失败。 */
export function normalizeLoginCode(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

/** 登录码摘要（带用途前缀的 SHA-256），数据库中只保存该摘要。 */
export function hashLoginCode(canonicalCode: string): string {
  return createHash('sha256').update(`login-code:${canonicalCode}`).digest('hex');
}

export interface GeneratedLoginCode {
  /** 展示给管理员的一次性明文（按 4 字符分组，带连字符便于抄写）。 */
  display: string;
  /** 发送给服务端校验时的规范形式（无连字符大写）。 */
  canonical: string;
  /** 写入数据库的摘要。 */
  hash: string;
}

/** 160 位随机登录码：高熵、不可猜测，只在创建时显示一次。 */
export function generateLoginCode(): GeneratedLoginCode {
  const canonical = encodeBase32(randomBytes(20));
  const display = canonical.match(/.{1,4}/g)?.join('-') ?? canonical;
  return { display, canonical, hash: hashLoginCode(canonical) };
}

/** 256 位随机不透明令牌（访问令牌与刷新令牌共用生成器）。 */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/** 会话令牌种类：访问令牌用于每次请求，刷新令牌只用于刷新接口。 */
export type SessionTokenKind = 'access' | 'refresh';

/** 服务端只保存令牌摘要；用途前缀避免访问令牌与刷新令牌摘要互相串用。 */
export function hashSessionToken(kind: SessionTokenKind, token: string): string {
  return createHash('sha256').update(`${kind}-token:${token}`).digest('hex');
}
