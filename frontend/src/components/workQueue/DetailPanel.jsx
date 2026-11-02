import { Button, Drawer, Spin } from 'antd'
import { CloseOutlined } from '@ant-design/icons'
import useIsMobile from '../../hooks/useIsMobile'
import './workQueuePage.css'

/**
 * Khung chi tiết phiếu. `inline` (màn hình ≥ 1200px, trang tự quyết) = cột nằm cạnh danh sách;
 * ngược lại = AntD Drawer. Nội dung, nút ở đầu (`extra`) và chân (`footer`) do trang truyền vào.
 */
const DetailPanel = ({
  open,
  inline = false,
  title,
  extra,
  footer,
  loading = false,
  onClose,
  width = 640,
  className = '',
  children,
}) => {
  const isMobile = useIsMobile()

  if (inline) {
    if (!open) return null
    return (
      <aside className={`wqp-detail ${className}`.trim()} aria-label={typeof title === 'string' ? title : 'Chi tiết'}>
        <div className="wqp-detail-head">
          <strong className="wqp-detail-title">{title}</strong>
          <span className="wqp-detail-extra">
            {extra}
            <Button size="small" icon={<CloseOutlined />} aria-label="Đóng chi tiết" onClick={onClose} />
          </span>
        </div>
        <Spin spinning={loading}>
          <div className="wqp-detail-body">{children}</div>
        </Spin>
        {footer && <div className="wqp-detail-foot">{footer}</div>}
      </aside>
    )
  }

  return (
    <Drawer
      title={title}
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : width}
      className={`${className} mnt-form-drawer`.trim()}
      extra={extra}
      footer={footer ? <div className="wqp-detail-foot is-drawer">{footer}</div> : null}
    >
      <Spin spinning={loading}>
        <div className="wqp-detail-body">{children}</div>
      </Spin>
    </Drawer>
  )
}

export default DetailPanel
