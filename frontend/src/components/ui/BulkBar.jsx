import { Button } from 'antd'
import { CloseOutlined } from '@ant-design/icons'

/**
 * Thanh thao tác hàng loạt — chỉ hiện khi có dòng được chọn, nên thanh công cụ
 * bình thường không bị chật bởi các nút "Xóa đã chọn"…
 *   <BulkBar count={selected.length} onClear={() => setSelected([])}>
 *     <Popconfirm …><Button danger>Xóa</Button></Popconfirm>
 *   </BulkBar>
 */
const BulkBar = ({ count = 0, onClear, children }) => {
  if (!count) return null
  return (
    <div className="ui-bulk-bar" role="region" aria-label="Thao tác với các dòng đã chọn">
      <span className="ui-bulk-bar-count">
        Đã chọn <strong>{count}</strong>
      </span>
      <div className="ui-bulk-bar-actions">{children}</div>
      {onClear && (
        <Button type="text" size="small" icon={<CloseOutlined />} onClick={onClear}>
          Bỏ chọn
        </Button>
      )}
    </div>
  )
}

export default BulkBar
