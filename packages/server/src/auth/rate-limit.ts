/** 登录码校验失败限速：按来源统计滑动窗口内的尝试次数，超过上限即退避。 */
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;

export class LoginRateLimiter {
  readonly #attempts = new Map<string, number[]>();

  #recent(key: string, nowMs: number): number[] {
    const cutoff = nowMs - WINDOW_MS;
    const existing = this.#attempts.get(key) ?? [];
    const recent = existing.filter((timestamp) => timestamp > cutoff);
    if (recent.length === 0) {
      this.#attempts.delete(key);
    } else {
      this.#attempts.set(key, recent);
    }
    return recent;
  }

  /**
   * 尝试前原子地占用一个名额：返回 null 表示已占用可继续校验；
   * 返回秒数表示已触发限速。先占用再等待数据库，避免并发突发请求绕过上限。
   */
  tryAcquire(key: string, nowMs: number): number | null {
    const recent = this.#recent(key, nowMs);
    if (recent.length >= MAX_FAILURES) {
      const oldest = recent[0]!;
      const waitMs = Math.max(1_000, oldest + WINDOW_MS - nowMs);
      return Math.ceil(waitMs / 1_000);
    }
    recent.push(nowMs);
    this.#attempts.set(key, recent);
    return null;
  }

  /** 本次尝试不是登录码失败（成功、仅需补昵称等）时退还名额。 */
  refund(key: string): void {
    const recent = this.#attempts.get(key);
    if (recent === undefined) {
      return;
    }
    recent.pop();
    if (recent.length === 0) {
      this.#attempts.delete(key);
    } else {
      this.#attempts.set(key, recent);
    }
  }
}
