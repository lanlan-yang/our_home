import { randomUUID } from 'node:crypto';
import { LOGIN_CODE_TTL_MS, generateLoginCode } from '../auth/secrets.js';
import { resolveConfig } from '../config.js';
import { DbClient } from '../db/client.js';
import { schemaMatchesCode } from '../db/messages.js';

/**
 * 管理员服务器端 CLI：预建账号与镇民、生成或重新生成 7 天有效的一次性登录码。
 * 登录码明文只在本次输出中出现一次，数据库只保存摘要；不提供管理网页或公开注册。
 */

const USAGE = `用法：
  npm run admin -w @our-town/server -- create-resident
  npm run admin -w @our-town/server -- regenerate-code <residentId>`;

function printNewCode(display: string, expiresAt: string): void {
  console.log(`[admin] login code: ${display}`);
  console.log(`[admin] login code expires at: ${expiresAt}`);
  console.log('[admin] 登录码只显示这一次，数据库只保存摘要，请立即转交给朋友');
}

async function main(): Promise<void> {
  const [command, residentId] = process.argv.slice(2);
  if (command !== 'create-resident' && command !== 'regenerate-code') {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (command === 'regenerate-code' && (residentId === undefined || residentId === '')) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const config = resolveConfig();
  const db = new DbClient(config.dataDir);
  try {
    const status = await db.ping();
    if (!schemaMatchesCode(status)) {
      throw new Error(
        `database schema version ${status.schemaVersion} does not match expected ${status.expectedSchemaVersion}; run \`npm run db:migrate\` first`,
      );
    }

    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + LOGIN_CODE_TTL_MS).toISOString();
    const code = generateLoginCode();
    const loginCode = { id: randomUUID(), codeHash: code.hash, createdAt, expiresAt };

    if (command === 'create-resident') {
      const accountId = randomUUID();
      const newResidentId = randomUUID();
      await db.adminCreateResident({
        accountId,
        residentId: newResidentId,
        createdAt,
        loginCode,
      });
      console.log(`[admin] account id: ${accountId}`);
      console.log(`[admin] resident id: ${newResidentId}`);
      printNewCode(code.display, expiresAt);
      return;
    }

    const outcome = await db.adminRegenerateLoginCode({
      residentId: residentId!,
      loginCode,
    });
    if (outcome.outcome === 'resident_not_found') {
      throw new Error(`resident not found: ${residentId}`);
    }
    console.log(`[admin] resident id: ${residentId}`);
    printNewCode(code.display, expiresAt);
  } finally {
    await db.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(`[admin] failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
