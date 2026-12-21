/** 登录码校验失败限速：按来源 IP 统计滑动窗口内的失败次数，超过上限即退避。 */
export interface RateLimitOptions {
  /** 窗口内允许的最大失败次数；第 maxFailures + 1 次尝试会被拒绝。 */
  maxFailures?: number;
  /** 滑动窗口长度（毫秒）。 */
  windowMs?: number;
}

const DEFAULT_MAX_FAILURES = 10;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;

export class LoginRateLimiter {
  readonly #maxFailures: number;
  readonly #windowMs: number;
  readonly #failures = new Map<string, number[]>();

  constructor(options: RateLimitOptions = {}) {
    this.#maxFailures = options.maxFailures ?? DEFAULT_MAX_FAILURES;
    this.#windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  }

  #recent(key: string, nowMs: number): number[] {
    const cutoff = nowMs - this.#windowMs;
    const existing = this.#failures.get(key) ?? [];
    const recent = existing.filter((timestamp) => timestamp > cutoff);
    if (recent.length === 0) {
      this.#failures.delete(key);
    } else {
      this.#failures.set(key, recent);
    }
    return recent;
  }

  /** 已触发限速时返回需要等待的秒数，否则返回 null。 */
  retryAfterSeconds(key: string, nowMs: number): number | null {
    const recent = this.#recent(key, nowMs);
    if (recent.length < this.#maxFailures) {
      return null;
    }
    const oldest = recent[0]!;
    const waitMs = Math.max(1_000, oldest + this.#windowMs - nowMs);
    return Math.ceil(waitMs / 1_000);
  }

  recordFailure(key: string, nowMs: number): void {
    const recent = this.#recent(key, nowMs);
    recent.push(nowMs);
    this.#failures.set(key, recent);
  }
}
