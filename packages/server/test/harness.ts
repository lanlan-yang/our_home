import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** 运行系统测试共用的进程入口与工具：全部从真实 CLI/HTTP 进入，不 mock 内部模块。 */

export const SERVER_ENTRY = fileURLToPath(new URL('../src/index.ts', import.meta.url));
export const MIGRATE_ENTRY = fileURLToPath(new URL('../src/cli/migrate.ts', import.meta.url));
export const ADMIN_ENTRY = fileURLToPath(new URL('../src/cli/admin.ts', import.meta.url));
export const STATUS_ENTRY = fileURLToPath(new URL('../src/cli/status.ts', import.meta.url));
export const TSX_ARGS = ['--experimental-sqlite', '--import', 'tsx'];

export interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export function runNode(entry: string, args: string[], env: NodeJS.ProcessEnv): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...TSX_ARGS, entry, ...args], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

export interface RunningServer {
  url: string;
  stop: () => Promise<void>;
  /** 服务进程的 stdout/stderr 快照，用于断言脱敏日志不泄露敏感内容。 */
  logs: () => { stdout: string; stderr: string };
}

export function startServer(dataDir: string): Promise<RunningServer> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...TSX_ARGS, SERVER_ENTRY], {
      env: { ...process.env, DATA_DIR: dataDir, PORT: '0', HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        reject(new Error(`server did not start in time; stderr: ${stderr}`));
      }
    }, 30_000);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      const match = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(stdout);
      if (match !== null && !settled) {
        settled = true;
        clearTimeout(timer);
        const url = match[1]!;
        resolve({
          url,
          logs: () => ({ stdout, stderr }),
          stop: async () => {
            if (child.exitCode !== null) {
              return;
            }
            const closed = new Promise<void>((done) => {
              child.once('close', () => {
                done();
              });
            });
            child.kill();
            await closed;
          },
        });
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    });
    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`server exited early with code ${String(code)}; stderr: ${stderr}`));
      }
    });
  });
}

export interface ParsedSetCookie {
  name: string;
  value: string;
  attributes: Map<string, string | true>;
}

/** 解析 Set-Cookie 响应头，用于像浏览器一样检查安全属性与按路径回传 Cookie。 */
export function parseSetCookies(headers: Headers): ParsedSetCookie[] {
  return headers.getSetCookie().map((line) => {
    const parts = line.split(';');
    const [nameValue, ...rawAttributes] = parts;
    const equalsIndex = nameValue!.indexOf('=');
    const name = nameValue!.slice(0, equalsIndex).trim();
    const value = nameValue!.slice(equalsIndex + 1).trim();
    const attributes = new Map<string, string | true>();
    for (const raw of rawAttributes) {
      const trimmed = raw.trim();
      if (trimmed === '') {
        continue;
      }
      const index = trimmed.indexOf('=');
      if (index === -1) {
        attributes.set(trimmed.toLowerCase(), true);
      } else {
        attributes.set(trimmed.slice(0, index).toLowerCase(), trimmed.slice(index + 1));
      }
    }
    return { name, value, attributes };
  });
}

/** 最小浏览器 Cookie 罐：保存收到的 Cookie，并像浏览器一样只回传路径匹配的 Cookie。 */
export class CookieJar {
  readonly #cookies = new Map<string, ParsedSetCookie>();

  store(headers: Headers): ParsedSetCookie[] {
    const received = parseSetCookies(headers);
    for (const cookie of received) {
      this.#cookies.set(cookie.name, cookie);
    }
    return received;
  }

  headerFor(path: string): string {
    const matched: string[] = [];
    for (const cookie of this.#cookies.values()) {
      const cookiePath = cookie.attributes.get('path');
      const prefix = typeof cookiePath === 'string' ? cookiePath : '/';
      // 与浏览器一致：Cookie 路径按路径段前缀匹配。
      const pathMatches = path === prefix || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`);
      if (pathMatches) {
        matched.push(`${cookie.name}=${cookie.value}`);
      }
    }
    return matched.join('; ');
  }

  get(name: string): ParsedSetCookie | undefined {
    return this.#cookies.get(name);
  }
}

export interface JsonResponse {
  status: number;
  headers: Headers;
  body: unknown;
}

export async function requestJson(
  url: string,
  options: { method?: string; body?: unknown; jar?: CookieJar; headers?: Record<string, string> } = {},
): Promise<JsonResponse> {
  const path = new URL(url).pathname;
  const headers: Record<string, string> = {
    accept: 'application/json',
    ...options.headers,
  };
  let payload: string | undefined;
  if (options.body !== undefined) {
    payload = JSON.stringify(options.body);
    headers['content-type'] = 'application/json';
  }
  if (options.jar !== undefined) {
    const cookieHeader = options.jar.headerFor(path);
    if (cookieHeader !== '') {
      headers.cookie = cookieHeader;
    }
  }
  const response = await fetch(url, {
    method: options.method ?? (payload === undefined ? 'GET' : 'POST'),
    headers,
    ...(payload === undefined ? {} : { body: payload }),
  });
  const text = await response.text();
  let body: unknown;
  try {
    body = text === '' ? undefined : JSON.parse(text);
  } catch {
    body = text;
  }
  if (options.jar !== undefined) {
    options.jar.store(response.headers);
  }
  return { status: response.status, headers: response.headers, body };
}
