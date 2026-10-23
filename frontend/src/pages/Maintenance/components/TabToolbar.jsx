import { PageToolbar } from '../../../components/ui'

/**
 * Thanh công cụ thống nhất cho mọi tab của trang Kế hoạch bảo trì (dùng PageToolbar chung).
 * - Cụm TRÁI: hành động theo ngữ cảnh (Thêm, Đồng bộ...)
 * - Cụm PHẢI: tiện ích (Năm, Bộ lọc, Làm mới, Xuất...)
 */
export default function TabToolbar({ left, right }) {
  return <PageToolbar className="mnt-toolbar" left={left} right={right} />
}
