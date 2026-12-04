import { Tooltip } from 'antd'
import { InfoCircleOutlined } from '@ant-design/icons'

/**
 * Khối trong form Drawer: tiêu đề (+ số bước, mô tả, thao tác bên phải) và nội dung.
 * Dùng chung cho các Drawer tạo / sửa phiếu để bố cục đồng bộ giữa các trang.
 * `description` = tình trạng của chính bản ghi; diễn giải chung của khối → `tooltip` (ⓘ cạnh tiêu đề).
 */
const FormSection = ({ title, step = null, description = null, tooltip = null, extra = null, className = '', children }) => (
  <section className={`ui-form-section${className ? ` ${className}` : ''}`}>
    {title ? (
      <header className="ui-form-section-head">
        <div className="ui-form-section-heading">
          <div className="ui-form-section-title">
            {step != null ? <span className="ui-form-section-step">{step}</span> : null}
            {title}
            {tooltip ? (
              <Tooltip title={tooltip}>
                <InfoCircleOutlined className="ui-form-section-tip" aria-label="Giải thích" />
              </Tooltip>
            ) : null}
          </div>
          {description ? <div className="ui-form-section-desc">{description}</div> : null}
        </div>
        {extra}
      </header>
    ) : null}
    <div className="ui-form-section-body">{children}</div>
  </section>
)

export default FormSection
