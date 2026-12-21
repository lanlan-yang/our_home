import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 开发期由 Vite 代理到本机服务端；生产由 Nginx 分发静态资源并转发 /api 与 /healthz。
const serverTarget = process.env.SERVER_ORIGIN ?? 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': serverTarget,
      '/healthz': serverTarget,
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
