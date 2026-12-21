import { resolveConfig } from '../config.js';
import { DbClient } from '../db/client.js';

/**
 * 只读查询数据库结构版本：通过 DbClient 的专用 SQLite Worker 读取，
 * 不直接打开数据库文件（遵循 ADR-0004），也不执行任何迁移。
 * 发布脚本用它校验迁移后的结构版本与制品清单一致，并判断回滚目标是否兼容。
 */
async function main(): Promise<void> {
  const config = resolveConfig();
  const db = new DbClient(config.dataDir);
  try {
    const status = await db.ping();
    console.log(
      JSON.stringify({
        schemaVersion: status.schemaVersion,
        expectedSchemaVersion: status.expectedSchemaVersion,
      }),
    );
  } finally {
    await db.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(`[schema] failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
