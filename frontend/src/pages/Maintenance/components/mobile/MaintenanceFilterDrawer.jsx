import { Button, Drawer, Space } from 'antd'
import { FilterOutlined } from '@ant-design/icons'

/**
 * Drawer bộ lọc bottom — dùng chung 5 tab mobile.
 * Nội dung filter truyền qua children; không giữ state riêng.
 */
const MaintenanceFilterDrawer = ({
  open,
  onClose,
  title = 'Bộ lọc',
  activeCount = 0,
  onClear,
  onApply,
  children,
}) => (
  <Drawer
    title={
      <Space size={8}>
        <FilterOutlined />
        <span>{title}</span>
        {activeCount > 0 ? (
          <span className="mnt-m-filter-count">{activeCount}</span>
        ) : null}
      </Space>
    }
    placement="bottom"
    height="auto"
    open={open}
    onClose={onClose}
    className="mnt-m-filter-drawer"
    styles={{
      body: { paddingBottom: 16, maxHeight: '70vh', overflowY: 'auto' },
    }}
    footer={
      <div className="mnt-m-filter-drawer-footer">
        {onClear ? <Button onClick={onClear}>Xóa lọc</Button> : <span />}
        <Button type="primary" onClick={onApply || onClose}>
          Áp dụng
        </Button>
      </div>
    }
  >
    <div className="mnt-m-filter-drawer-body">{children}</div>
  </Drawer>
)

export default MaintenanceFilterDrawer
