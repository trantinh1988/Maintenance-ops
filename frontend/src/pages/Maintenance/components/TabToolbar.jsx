/**
 * Thanh công cụ thống nhất cho mọi tab của trang Kế hoạch bảo trì.
 * - Cụm TRÁI: hành động theo ngữ cảnh (Thêm, Xóa đã chọn, Đồng bộ...)
 * - Cụm PHẢI: tiện ích (Năm, Bộ lọc, Làm mới, Xuất...)
 * Nhờ đó vị trí nút giống nhau giữa các tab, dễ thao tác.
 */
export default function TabToolbar({ left, right }) {
  return (
    <div className="page-action-bar mnt-toolbar">
      <div className="page-pill-toolbar page-pill-toolbar-left">{left}</div>
      <div className="page-pill-toolbar page-pill-toolbar-right">{right}</div>
    </div>
  )
}
