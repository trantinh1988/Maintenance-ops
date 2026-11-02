import { Button, Popconfirm } from 'antd'
import { DeleteOutlined, EditOutlined, ExportOutlined, ImportOutlined } from '@ant-design/icons'
import { BulkBar } from '../../../../components/ui'
import { ALLOCATED_STATUSES } from '../constants'

/**
 * Thao tác với thiết bị đã chọn trong cây kho: xuất chung một phiếu, nhận trả một lần, sửa, xóa.
 * Chỉ hiện khi có dòng được chọn.
 */
const InventoryBulkBar = ({
  selectedAssets,
  canEdit,
  canDelete,
  onClear,
  onCheckout,
  onCheckin,
  onEdit,
  onDelete,
}) => {
  const inStock = selectedAssets.filter((a) => a.lifecycle_status === 'in_stock')
  const lent = selectedAssets.filter((a) => ALLOCATED_STATUSES.includes(a.lifecycle_status) && a.current_movement)

  return (
    <BulkBar count={selectedAssets.length} onClear={onClear}>
      {canEdit && inStock.length > 0 && (
        <Button size="small" type="primary" icon={<ExportOutlined />} onClick={() => onCheckout(inStock)}>
          Xuất kho ({inStock.length})
        </Button>
      )}
      {canEdit && lent.length > 0 && (
        <Button size="small" icon={<ImportOutlined />} onClick={() => onCheckin(lent)}>
          Nhận trả ({lent.length})
        </Button>
      )}
      {canEdit && selectedAssets.length === 1 && (
        <Button size="small" icon={<EditOutlined />} onClick={() => onEdit(selectedAssets[0])}>
          Sửa
        </Button>
      )}
      {canDelete && inStock.length > 0 && (
        <Popconfirm
          title={`Xóa ${inStock.length} thiết bị trong kho?`}
          description={
            inStock.length < selectedAssets.length
              ? 'Thiết bị đang mượn hoặc đang xử lý không bị xóa.'
              : 'Thiết bị chuyển sang trạng thái đã thanh lý.'
          }
          okText="Xóa"
          okButtonProps={{ danger: true }}
          cancelText="Hủy"
          onConfirm={() => onDelete(inStock)}
        >
          <Button size="small" danger icon={<DeleteOutlined />}>
            Xóa ({inStock.length})
          </Button>
        </Popconfirm>
      )}
    </BulkBar>
  )
}

export default InventoryBulkBar
