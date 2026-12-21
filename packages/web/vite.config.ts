import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 开发期由 Vite 代理到本机服务端；生产由 Nginx 分发静态资源并转发 /api 与 /healthz。
const serverTarget = process.env.SERVER_ORIGIN ?? 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // 保留浏览器的 Host 头，服务端的同源 Origin 校验才能与开发页面的 Origin 对齐。
    proxy: {
      '/api': { target: serverTarget, changeOrigin: false },
      '/healthz': { target: serverTarget, changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
