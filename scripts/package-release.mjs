#!/usr/bin/env node
/**
 * 生成不可变发布包（在 Linux CI 中运行）：
 *   dist/、migrations/、生产依赖 node_modules 与 release.json 一起打进 tar.gz。
 * 服务器只负责解包与运行，不需要 npm install 或任何构建工具。
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const USAGE = `用法：
  node scripts/package-release.mjs [--release-id <commit>-<run>] [--out-dir <dir>]

说明：
  需要先在仓库根执行 npm ci 与 npm run build。
  输出 <out-dir>/our-town-<releaseId>.tar.gz 与同名 .sha256 校验文件。`;

/** 解析 `--key value` / `--key=value` / `--flag` 形式的打包参数。 */
function parseArgs(argv) {
  const flags = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      continue;
    }
    const equals = token.indexOf('=');
    if (equals !== -1) {
      flags.set(token.slice(2, equals), token.slice(equals + 1));
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags.set(token.slice(2), next);
      index += 1;
    } else {
      flags.set(token.slice(2), true);
    }
  }
  return flags;
}

/** 运行 git 读取提交信息；仓库不可用或非 git 检出时返回 null。 */
function runGit(args) {
  const result = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' });
  if (result.status !== 0) {
    return null;
  }
  return result.stdout.trim();
}

/** 本地默认发布 id：短提交号 + UTC 时间戳，满足 ADR-0005 的 <commit>-<run> 命名习惯。 */
function defaultReleaseId() {
  const shortCommit = runGit(['rev-parse', '--short=7', 'HEAD']) ?? 'local';
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  return `${shortCommit}-${stamp}`;
}

/** 把仓库内一个相对路径（源代码目录或构建产物）复制进 stage，缺失就报错提醒先构建。 */
function copyInto(stage, relativePath) {
  const source = join(REPO_ROOT, relativePath);
  const destination = join(stage, relativePath);
  if (!existsSync(source)) {
    throw new Error(`missing build output: ${relativePath} (run \`npm run build\` first)`);
  }
  mkdirSync(dirname(destination), { recursive: true });
  cpSync(source, destination, { recursive: true });
}

/** 清单：每个工作区打进制品的目录（package.json + 构建产物，server 额外带 migrations）。 */
function workspaceEntries() {
  return [
    { name: '@our-town/protocol', dir: 'packages/protocol', include: ['package.json', 'dist'] },
    { name: '@our-town/simulation', dir: 'packages/simulation', include: ['package.json', 'dist'] },
    {
      name: '@our-town/server',
      dir: 'packages/server',
      include: ['package.json', 'dist', 'migrations'],
    },
    { name: '@our-town/web', dir: 'packages/web', include: ['package.json', 'dist'] },
  ];
}

/**
 * 只复制 lockfile 中标记为生产依赖的包（dev 依赖一律不进发布包）。
 * 直接取仓库里已由 `npm ci` 安装好的真实目录，不用在临时目录再装一遍，也避免 symlink 进入制品。
 */
function copyProductionDependencies(stage) {
  const lock = JSON.parse(readFileSync(join(REPO_ROOT, 'package-lock.json'), 'utf8'));
  const packages = lock.packages ?? {};
  for (const [key, entry] of Object.entries(packages)) {
    if (!key.startsWith('node_modules/') || entry === null || typeof entry !== 'object') {
      continue;
    }
    if (entry.dev === true || entry.link === true) {
      continue;
    }
    const source = join(REPO_ROOT, key);
    const destination = join(stage, key);
    if (!existsSync(source)) {
      if (entry.optional === true) {
        continue;
      }
      throw new Error(`missing installed production dependency: ${key} (run \`npm ci\` first)`);
    }
    if (existsSync(destination)) {
      // 嵌套依赖已随上层包一起复制。
      continue;
    }
    mkdirSync(dirname(destination), { recursive: true });
    cpSync(source, destination, { recursive: true, dereference: true });
  }
}

/**
 * 把工作区包以真实目录放进 node_modules/@our-town/*，
 * 服务器运行时用普通 Node 模块解析即可，不依赖 npm workspaces 的符号链接。
 */
function linkWorkspacePackages(stage) {
  for (const workspace of workspaceEntries()) {
    const destination = join(stage, 'node_modules', ...workspace.name.split('/'));
    cpSync(join(stage, workspace.dir), destination, { recursive: true });
  }
}

/** 从迁移文件名前四位读取制品期望的数据库结构版本（与 db-worker 的迁移编号规则一致）。 */
function readSchemaVersion() {
  const migrationsDir = join(REPO_ROOT, 'packages/server/migrations');
  const versions = readdirSync(migrationsDir)
    .filter((name) => /^\d{4}_.*\.sql$/.test(name))
    .map((name) => Number.parseInt(name.slice(0, 4), 10))
    .filter((version) => Number.isInteger(version));
  if (versions.length === 0) {
    throw new Error('no migrations found; cannot determine schema version');
  }
  return Math.max(...versions);
}

/** 用系统 tar 生成单一发布包（保留统一顶层目录结构，服务器端只需解包）。 */
function createArchive(stageDir, artifactPath) {
  const entries = readdirSync(stageDir).sort();
  rmSync(artifactPath, { force: true });
  const result = spawnSync('tar', ['-czf', artifactPath, '-C', stageDir, ...entries], {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  if (result.error) {
    throw new Error(`failed to run tar: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`tar failed with exit code ${String(result.status)}`);
  }
}

/** 打包主流程：组装 stage -> 复制生产依赖 -> 写 release.json -> tar + sha256 -> 清理 stage。 */
function main() {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.get('help') === true) {
    console.log(USAGE);
    return;
  }
  const releaseId = flags.has('release-id') ? String(flags.get('release-id')) : defaultReleaseId();
  if (!RELEASE_ID_PATTERN.test(releaseId)) {
    throw new Error(`invalid release id: ${releaseId}`);
  }
  const outDir = resolve(
    flags.has('out-dir') ? String(flags.get('out-dir')) : join(REPO_ROOT, 'dist-release'),
  );

  // 阶段目录放在仓库 .tmp 下（已忽略），避免污染工作区。
  const stageDir = join(REPO_ROOT, '.tmp', `release-stage-${releaseId}`);
  rmSync(stageDir, { recursive: true, force: true });
  mkdirSync(stageDir, { recursive: true });

  try {
    copyInto(stageDir, 'package.json');
    copyInto(stageDir, 'package-lock.json');
    for (const workspace of workspaceEntries()) {
      for (const item of workspace.include) {
        copyInto(stageDir, `${workspace.dir}/${item}`);
      }
    }

    console.log(`[package] copying production dependencies for ${releaseId}`);
    copyProductionDependencies(stageDir);
    linkWorkspacePackages(stageDir);

    const schemaVersion = readSchemaVersion();
    const manifest = {
      releaseId,
      commit: runGit(['rev-parse', 'HEAD']) ?? 'unknown',
      builtAt: new Date().toISOString(),
      schemaVersion,
      format: 1,
    };
    writeFileSync(
      join(stageDir, 'release.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );

    mkdirSync(outDir, { recursive: true });
    const artifactPath = join(outDir, `our-town-${releaseId}.tar.gz`);
    createArchive(stageDir, artifactPath);

    const digest = createHash('sha256').update(readFileSync(artifactPath)).digest('hex');
    writeFileSync(`${artifactPath}.sha256`, `${digest}  ${basename(artifactPath)}\n`, 'utf8');

    console.log(`[package] release id: ${releaseId}`);
    console.log(`[package] schema version: ${String(schemaVersion)}`);
    console.log(`[package] artifact: ${artifactPath}`);
    console.log(`[package] sha256: ${digest}`);
  } finally {
    // 保留 stage 便于本地排查？为避免占空间与陈旧产物，默认清理。
    rmSync(stageDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(`[package] failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
