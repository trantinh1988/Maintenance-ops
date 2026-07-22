import { Modal, Button, Space, Spin, Empty } from 'antd'

const MODAL_WIDTH = 640

/**
 * Shared shell so schedule / repair / incident detail modals share size & chrome.
 * Does not own data-fetching — only layout, loading, and optional footer actions.
 */
const DashboardDetailModalShell = ({
  open,
  onClose,
  title,
  subtitle,
  headerExtra,
  loading = false,
  empty = false,
  emptyDescription = 'Không có dữ liệu',
  footerExtra,
  children,
}) => (
  <Modal
    className="dashboard-detail-modal"
    title={null}
    open={open}
    onCancel={onClose}
    footer={null}
    width={MODAL_WIDTH}
    centered
    destroyOnClose
    styles={{
      body: { padding: 0 },
    }}
  >
    <div className="dashboard-detail-modal__inner">
      <header className="dashboard-detail-modal__header">
        <div className="dashboard-detail-modal__header-main">
          <div className="dashboard-detail-modal__title">{title}</div>
          {subtitle ? <div className="dashboard-detail-modal__subtitle">{subtitle}</div> : null}
        </div>
        {headerExtra ? <div className="dashboard-detail-modal__header-extra">{headerExtra}</div> : null}
      </header>

      <div className="dashboard-detail-modal__body">
        {loading ? (
          <div className="dashboard-detail-modal__loading">
            <Spin size="default" />
            <span>Đang tải…</span>
          </div>
        ) : empty ? (
          <div className="dashboard-detail-modal__empty">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyDescription} />
          </div>
        ) : (
          children
        )}
      </div>

      <footer className="dashboard-detail-modal__footer">
        <Space>
          {footerExtra}
          <Button onClick={onClose}>Đóng</Button>
        </Space>
      </footer>
    </div>
  </Modal>
)

export default DashboardDetailModalShell
export { MODAL_WIDTH }
