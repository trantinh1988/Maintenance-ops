import './workQueuePage.css'

/**
 * Đầu trang hàng đợi: dòng tóm tắt bên trái, thao tác (Năm, Bộ lọc, Xuất, nút chính) bên phải.
 * Không lặp tiêu đề trang — header của AppLayout đã hiện (pageTitle.js).
 * `children` = khối thêm dưới dòng tóm tắt (vd. thanh công cụ mobile).
 */
const PageHeader = ({ headline, actions, children }) => (
  <header className="wqp-header">
    <div className="wqp-header-text">
      {headline && <p className="wqp-headline">{headline}</p>}
      {children}
    </div>
    {actions && <div className="wqp-header-actions">{actions}</div>}
  </header>
)

export default PageHeader
