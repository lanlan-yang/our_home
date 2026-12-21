import { resolveConfig } from '../config.js';
import { DbClient } from '../db/client.js';

/**
 * 显式迁移入口：应用全新数据目录要先跑这条命令。
 * 幂等——重复执行只补齐缺失的迁移，并保证唯一小镇与预设地块只存在一份。
 */
const config = resolveConfig();
const db = new DbClient(config.dataDir);

try {
  const report = await db.migrate();
  console.log(`[migrate] data dir: ${config.dataDir}`);
  console.log(`[migrate] schema version: ${report.schemaVersion}`);
  console.log(
    `[migrate] applied: ${
      report.appliedVersions.length === 0 ? 'none (already up to date)' : report.appliedVersions.join(', ')
    }`,
  );
} catch (error) {
  console.error(`[migrate] failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
