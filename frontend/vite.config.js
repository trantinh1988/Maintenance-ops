import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: [
      'baotri.giabaosecurity.vn',
      'maintenance-ops.dlez.cloud',
      'maintenance-ops.local',
      'localhost',
      '.local' // Cho phép tất cả .local domains
    ],
    watch: {
      usePolling: true
    },
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
      '/task-api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/task-api/, '') || '/',
      },
    },
    // Lưu ý: HMR (Hot Module Replacement) có thể không hoạt động qua reverse proxy
    // Nếu cần HMR, có thể truy cập trực tiếp frontend:3000 hoặc cấu hình WebSocket proxy trong Nginx
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: undefined
      }
    }
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  }
})
