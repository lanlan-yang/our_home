/**
 * 隔离发布演示与测试共用的小工具：从真实发布包派生新版本制品（模拟下一次发布 / 结构升级）。
 * 不 mock 任何服务端或发布脚本逻辑，只操作 tar.gz 与 release.json。
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

/** 统一调用系统 tar 并检查退出码；失败时带上 stderr 方便定位测试夹具问题。 */
function runTar(args) {
  const result = spawnSync('tar', args, { encoding: 'utf8' });
  if (result.error) {
    throw new Error(`failed to run tar: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`tar ${args.join(' ')} failed: ${String(result.stderr).trim()}`);
  }
}

/** 读取发布包根目录的 release.json。 */
export function readArtifactManifest(artifactPath) {
  const workDir = mkdtempSync(join(tmpdir(), 'our-town-manifest-'));
  try {
    runTar(['-xzf', artifactPath, '-C', workDir, 'release.json']);
    return JSON.parse(readFileSync(join(workDir, 'release.json'), 'utf8'));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/** 基于已有发布包重新打包一个派生制品：可修改 release.json 或补充迁移文件。 */
/**
 * 基于已有发布包重新打包派生制品：解包到临时目录，改 release.json 或补充迁移文件，再重打包并写 .sha256。
 * 这样端到端演示无需重复打包同一份构建产物，同时仍然走真实的部署校验流程。
 */
export function deriveArtifact(sourceArtifact, destinationArtifact, mutate) {
  const workDir = mkdtempSync(join(tmpdir(), 'our-town-derive-'));
  try {
    runTar(['-xzf', sourceArtifact, '-C', workDir]);
    const manifestPath = join(workDir, 'release.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const updated = mutate(manifest, workDir) ?? manifest;
    writeFileSync(manifestPath, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
    const entries = readdirSync(workDir).sort();
    rmSync(destinationArtifact, { force: true });
    runTar(['-czf', destinationArtifact, '-C', workDir, ...entries]);
    const digest = createHash('sha256').update(readFileSync(destinationArtifact)).digest('hex');
    writeFileSync(
      `${destinationArtifact}.sha256`,
      `${digest}  ${basename(destinationArtifact)}\n`,
      'utf8',
    );
    return updated;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/** 让本地回环上空闲端口可用，供隔离演示的临时服务使用。 */
/** 让内核分配一个空闲回环端口并立即释放，供隔离演示的临时服务使用。 */
export function getFreeLoopbackPort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => {
        resolve(port);
      });
    });
  });
}

/** 删除包含只读发布目录与 current 链接的临时工作区：先恢复写权限、先摘链接，再递归删除。 */
export function removeTreeWritable(target) {
  if (!existsSync(target)) {
    return;
  }
  // 第一遍递归把只读目录/文件恢复为可写，否则非 root 用户无法删除其内容。
  const makeWritable = (path) => {
    let stats;
    try {
      stats = lstatSync(path);
    } catch {
      return;
    }
    if (stats.isSymbolicLink()) {
      return;
    }
    if (stats.isDirectory()) {
      try {
        chmodSync(path, 0o755);
      } catch {
        // Windows 上 chmod 语义有限，忽略即可。
      }
      for (const name of readdirSync(path)) {
        makeWritable(join(path, name));
      }
    } else if (stats.isFile()) {
      try {
        chmodSync(path, stats.mode & 0o111 ? 0o755 : 0o644);
      } catch {
        // 同上。
      }
    }
  };
  makeWritable(target);
  // 先移除 symlink 本身，避免 rmSync 跟随它误删或报错。
  const walkAndRemoveLinks = (path) => {
    let stats;
    try {
      stats = lstatSync(path);
    } catch {
      return;
    }
    if (stats.isSymbolicLink()) {
      // 只移除链接本身，绝不跟随到 releases 目录。
      unlinkSync(path);
      return;
    }
    if (stats.isDirectory()) {
      for (const name of readdirSync(path)) {
        walkAndRemoveLinks(join(path, name));
      }
    }
  };
  walkAndRemoveLinks(target);
  rmSync(target, { recursive: true, force: true });
}
