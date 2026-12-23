// 无依赖静态服务：给 viewer/index.html 提供仓库根下的 ply2d ESM 与切片文件。
// 用法：node serve.mjs [--port 8100] [--root <仓库根目录，默认当前目录>]
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

// 简易参数解析
const argv = process.argv.slice(2);
function argValue(flag, fallback) {
  const idx = argv.indexOf(flag);
  return idx >= 0 && argv[idx + 1] ? argv[idx + 1] : fallback;
}
const PORT = Number(argValue("--port", "8100"));
const ROOT = path.resolve(argValue("--root", process.cwd()));

// 常见静态资源 MIME
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary",
};

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const rel = decodeURIComponent(url.pathname);
      // 防目录穿越：解析后必须仍在 ROOT 内
      const file = path.normalize(path.join(ROOT, rel));
      if (!file.startsWith(ROOT)) {
        res.writeHead(403);
        res.end("forbidden");
        return;
      }
      const data = await readFile(file);
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
        "Cache-Control": "no-store",
      });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end(`not found: ${req.url}`);
    }
  })
  .listen(PORT, "127.0.0.1", () => {
    console.log(`[blender-3d-asset] http://localhost:${PORT}/  (root: ${ROOT})`);
  });
