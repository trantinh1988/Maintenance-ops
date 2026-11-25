import { defineConfig } from 'vite'
import path from 'path'

// Trang thiệp mời công khai (tên miền thiepmoi.…) — bản build RIÊNG, không dùng React / antd / mã của app
// quản lý. Ra thư mục dist-invite/; frontend nginx phục vụ ở cổng 8081, nginx chính chỉ mở trang này
// + /api/public/invite/ cho tên miền thiệp (xem nginx/default.conf). Dev: npm run dev:invite (cổng 5174).
export default defineConfig(({ mode }) => ({
  root: path.resolve(__dirname, 'invite'),
  base: '/',
  publicDir: false,
  esbuild: mode === 'production' ? { pure: ['console.log', 'console.debug'] } : undefined,
  server: {
    host: '0.0.0.0',
    port: 5174,
    proxy: {
      '/api': { target: process.env.VITE_INVITE_API || 'http://localhost:8000', changeOrigin: true },
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist-invite'),
    emptyOutDir: true,
    sourcemap: false,
  },
}))
