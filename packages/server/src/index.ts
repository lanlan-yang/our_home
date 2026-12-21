import { buildApp } from './app.js';
import { resolveConfig } from './config.js';
import { DbClient } from './db/client.js';
import { schemaMatchesCode } from './db/messages.js';
import { formatError } from './logging.js';

const config = resolveConfig();
const db = new DbClient(config.dataDir);

async function main(): Promise<void> {
  const status = await db.ping();
  if (!schemaMatchesCode(status)) {
    // 启动只检查版本；结构变更必须由显式迁移完成，应用绝不自动迁移或降级。
    throw new Error(
      `database schema version ${status.schemaVersion} does not match expected ${status.expectedSchemaVersion}; run \`npm run db:migrate\` before starting`,
    );
  }

  const app = buildApp(db);
  await app.listen({ host: config.host, port: config.port });

  const address = app.server.address();
  const port = typeof address === 'object' && address !== null ? address.port : config.port;
  console.log(`[server] listening on http://${config.host}:${port}`);

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[server] received ${signal}, shutting down`);
    await app.close();
    await db.close();
  };
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

main().catch(async (error: unknown) => {
  console.error(`[server] failed to start: ${formatError(error)}`);
  await db.close();
  process.exitCode = 1;
});
