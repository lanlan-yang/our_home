import { readFileSync } from 'node:fs';
import { resolveConfig } from '../config.js';
import { DbClient } from '../db/client.js';
import { schemaMatchesCode } from '../db/messages.js';

/**
 * 运行状态命令：在主机本地检查当前发布版本、数据库结构兼容性与最小健康检查结果。
 * 默认输出可读文本；加 `--json` 时只输出一行 JSON，供发布脚本或监控采集。
 * 只有健康检查为 ok、持久化就绪且数据库结构版本与代码一致时才以 0 退出。
 */

interface ReleaseInfo {
  releaseId: string;
  commit?: string;
  builtAt?: string;
  schemaVersion?: number;
}

type HealthView =
  | { reachable: true; status: string; persistence: string }
  | { reachable: false };

interface StatusReport {
  status: 'ok' | 'degraded';
  release: ReleaseInfo | null;
  health: HealthView;
  persistence: {
    reachable: boolean;
    schemaVersion: number;
    expectedSchemaVersion: number;
    compatible: boolean;
  };
}

/** 发布包根目录的 release.json（开发仓库里不存在，此时 release 为 null）。 */
const RELEASE_MANIFEST_URL = new URL('../../../../release.json', import.meta.url);

/** 读取发布根目录的 release.json；开发仓库或文件异常时返回 null，由调用方按开发检出展示。 */
function readReleaseInfo(): ReleaseInfo | null {
  try {
    const raw = JSON.parse(readFileSync(RELEASE_MANIFEST_URL, 'utf8')) as Record<string, unknown>;
    // 缺少合法 releaseId 时视为非发布包环境，不伪造版本信息。
    if (typeof raw.releaseId !== 'string' || raw.releaseId === '') {
      return null;
    }
    return {
      releaseId: raw.releaseId,
      ...(typeof raw.commit === 'string' ? { commit: raw.commit } : {}),
      ...(typeof raw.builtAt === 'string' ? { builtAt: raw.builtAt } : {}),
      ...(typeof raw.schemaVersion === 'number' ? { schemaVersion: raw.schemaVersion } : {}),
    };
  } catch {
    return null;
  }
}

/** 拼出最小健康检查地址：监听通配地址时探针连回环，IPv6 字面量加方括号。 */
function buildHealthUrl(host: string, port: number): string {
  const probeHost = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host;
  const formattedHost = probeHost.includes(':') ? `[${probeHost}]` : probeHost;
  return `http://${formattedHost}:${String(port)}/healthz`;
}

/** 探测 /healthz，仅提取 status 与 persistence 两个最小字段；连接失败按不可达处理。 */
async function probeHealth(url: string): Promise<HealthView> {
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(1_500),
    });
    const body = (await response.json()) as Record<string, unknown>;
    return {
      reachable: true,
      status: typeof body.status === 'string' ? body.status : 'unknown',
      persistence: typeof body.persistence === 'string' ? body.persistence : 'unknown',
    };
  } catch {
    return { reachable: false };
  }
}

/** 默认人类可读输出：发布版本、健康状态、结构版本兼容性与总体状态各一行。 */
function printHuman(report: StatusReport): void {
  const releaseText =
    report.release === null
      ? '(dev checkout)'
      : `${report.release.releaseId}${
          report.release.schemaVersion === undefined ? '' : ` (schema ${String(report.release.schemaVersion)})`
        }`;
  console.log(`[status] release: ${releaseText}`);
  if (report.health.reachable) {
    console.log(`[status] health: ${report.health.status} (persistence ${report.health.persistence})`);
  } else {
    console.log('[status] health: unreachable');
  }
  const { schemaVersion, expectedSchemaVersion, compatible } = report.persistence;
  console.log(
    `[status] schema: ${String(schemaVersion)}/${String(expectedSchemaVersion)} ${
      compatible ? 'compatible' : 'incompatible or unmigrated'
    }`,
  );
  console.log(`[status] overall: ${report.status}`);
}

/** 入口：读取配置与数据库版本，探测健康端点，输出文本或 JSON，并按总体状态设置退出码。 */
async function main(): Promise<void> {
  // --json 供发布脚本与监控采集，人类可读输出供运维直接查看。
  const json = process.argv.includes('--json');
  const config = resolveConfig();
  const db = new DbClient(config.dataDir);
  try {
    let persistence: StatusReport['persistence'] = {
      reachable: false,
      schemaVersion: 0,
      expectedSchemaVersion: 0,
      compatible: false,
    };
    try {
      const ping = await db.ping();
      persistence = {
        reachable: true,
        schemaVersion: ping.schemaVersion,
        expectedSchemaVersion: ping.expectedSchemaVersion,
        compatible: schemaMatchesCode(ping),
      };
    } catch {
      // 持久化探测失败不抛出，作为 degraded 状态报告出来。
    }

    const health = await probeHealth(buildHealthUrl(config.host, config.port));
    const healthy =
      health.reachable &&
      health.status === 'ok' &&
      health.persistence === 'ready' &&
      persistence.compatible;
    const report: StatusReport = {
      status: healthy ? 'ok' : 'degraded',
      release: readReleaseInfo(),
      health,
      persistence,
    };

    if (json) {
      console.log(JSON.stringify(report));
    } else {
      printHuman(report);
    }
    if (report.status !== 'ok') {
      process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(`[status] failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
