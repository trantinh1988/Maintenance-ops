import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// Docker Desktop / CI: giảm peak RAM (tránh SIGTRAP exit 133 khi vite/esbuild minify vendor chunk lớn)
const isLowMemBuild = process.env.CI === 'true' || process.env.VITE_LOW_MEM === '1'

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // Bản production: bỏ console.log / console.debug (log gỡ lỗi lộ dữ liệu nghiệp vụ ra DevTools);
  // giữ console.warn / console.error để vẫn chẩn đoán được sự cố.
  esbuild: mode === 'production' ? { pure: ['console.log', 'console.debug'] } : undefined,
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
    sourcemap: false,
    reportCompressedSize: !isLowMemBuild,
    // vendor (antd + icons + React, gộp một chunk có chủ đích — xem manualChunks) ≈ 1,55 MB, gzip ≈ 490 KB, cache 1 năm.
    // Riêng antd đã ~1 MB nên không tách về dưới 1 MB được; ngưỡng đặt sát kích thước thật để vẫn báo khi
    // thêm thư viện lớn vào node_modules hoặc một trang bị gộp nhầm vào vendor (2026-11-19).
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      maxParallelFileOps: isLowMemBuild ? 1 : undefined,
      output: {
        // Gộp toàn bộ node_modules vào 1 vendor chunk để tránh lỗi thứ tự load
        // (antd/icons phụ thuộc React.createContext; nếu tách chunk riêng dễ bị race condition)
        // Lợi ích: vendor.js được cache 1 năm, chỉ tải lại khi cập nhật thư viện
        manualChunks(id) {
          // Thư viện Excel không phụ thuộc React → tách riêng, chỉ tải khi mở trang có xuất Excel
          if (id.includes('node_modules/xlsx-js-style/')) {
            return 'xlsx'
          }
          // Thiệp mời: tạo / đọc mã QR — chỉ tải ở trang Sự kiện
          if (id.includes('node_modules/jsqr/')) return 'jsqr'
          if (id.includes('node_modules/qrcode-generator/')) return 'qrgen'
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
}))
