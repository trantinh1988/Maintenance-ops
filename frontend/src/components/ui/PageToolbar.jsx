/**
 * Thanh công cụ đầu danh sách — bố cục chung mọi trang:
 *   trái: tìm kiếm, bộ lọc, chọn năm/tab   ·   phải: nút thao tác (nút chính đặt cuối cùng)
 * Trên mobile tự xuống dòng; phần phải canh phải.
 */
const PageToolbar = ({ left, right, className = '' }) => (
  <div className={`ui-page-toolbar ${className}`.trim()}>
    <div className="ui-page-toolbar-left">{left}</div>
    {right && <div className="ui-page-toolbar-right">{right}</div>}
  </div>
)

export default PageToolbar
