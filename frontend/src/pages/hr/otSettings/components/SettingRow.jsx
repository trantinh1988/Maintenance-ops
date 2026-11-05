import { Card } from 'antd'

/**
 * Khung chung của trang Cài đặt OT: mỗi mục = một dòng «tên + giải thích» bên trái, ô nhập bên phải.
 * Ô nhập đặt Form.Item noStyle (hoặc Form.Item không label) bên trong children để vẫn hiện lỗi.
 */
export const SettingRow = ({ title, help, children }) => (
  <div className="ot-row">
    <div className="ot-row-text">
      <div className="ot-row-title">{title}</div>
      {help ? <div className="ot-row-help">{help}</div> : null}
    </div>
    <div className="ot-row-control">{children}</div>
  </div>
)

/** Một nhóm cài đặt: tiêu đề + một câu nói nhóm này để làm gì. */
export const SettingSection = ({ title, desc, extra, children }) => (
  <Card className="glass ot-card ot-section" title={title} extra={extra}>
    {desc ? <div className="ot-section-desc">{desc}</div> : null}
    {children}
  </Card>
)
