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
    }
    // Lưu ý: HMR (Hot Module Replacement) có thể không hoạt động qua reverse proxy
    // Nếu cần HMR, có thể truy cập trực tiếp frontend:3000 hoặc cấu hình WebSocket proxy trong Nginx
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Cảnh báo khi chunk > 1MB
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        // Gộp toàn bộ node_modules vào 1 vendor chunk để tránh lỗi thứ tự load
        // (antd/icons phụ thuộc React.createContext; nếu tách chunk riêng dễ bị race condition)
        // Lợi ích: vendor.js được cache 1 năm, chỉ tải lại khi cập nhật thư viện
        manualChunks(id) {
          if (id.includes('node_modules/')) {
            return 'vendor'
          }
        }
      }
    }
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  }
})
