import { Button, Descriptions, Drawer, Space, Tag, Typography } from 'antd'
import { EditOutlined, ToolOutlined } from '@ant-design/icons'
import { getEquipmentStatusLabel } from '../equipmentReportData'

const { Text } = Typography

const STATUS_COLOR = {
  active: 'success',
  error: 'error',
  maintenance: 'warning',
  warranty: 'cyan',
  inactive: 'default',
}

/**
 * Drawer chỉ xem — Chi tiết thiết bị (danh sách / cột Model).
 */
export default function EquipmentDetailModal({
  open,
  equipment,
  onClose,
  onEdit,
  canEdit = false,
}) {
  const status = equipment?.status
  const statusLabel = getEquipmentStatusLabel(status)

  return (
    <Drawer
      title={
        <Space>
          <ToolOutlined style={{ color: '#667eea' }} />
          <span>Chi tiết thiết bị</span>
        </Space>
      }
      open={open}
      onClose={onClose}
      width="min(560px, 96vw)"
      destroyOnClose
      className="mnt-form-drawer"
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Đóng</Button>
          {canEdit && equipment ? (
            <Button type="primary" icon={<EditOutlined />} onClick={() => onEdit?.(equipment)}>
              Sửa
            </Button>
          ) : null}
        </Space>
      }
    >
      {!equipment ? (
        <Text type="secondary">Không có dữ liệu thiết bị.</Text>
      ) : (
        <Descriptions column={1} size="small" bordered labelStyle={{ width: 140 }}>
          <Descriptions.Item label="Danh mục">{equipment.category_name || '—'}</Descriptions.Item>
          <Descriptions.Item label="Khu vực">{equipment.zone_name || '—'}</Descriptions.Item>
          <Descriptions.Item label="Công trình">{equipment.building_name || '—'}</Descriptions.Item>
          <Descriptions.Item label="Hệ thống">{equipment.system_type_name || '—'}</Descriptions.Item>
          <Descriptions.Item label="Tên thiết bị">{equipment.name || '—'}</Descriptions.Item>
          <Descriptions.Item label="Model">{equipment.model || '—'}</Descriptions.Item>
          <Descriptions.Item label="Số lượng">{equipment.quantity ?? 1}</Descriptions.Item>
          <Descriptions.Item label="Kích thước">{equipment.size || '—'}</Descriptions.Item>
          <Descriptions.Item label="Đường kính">{equipment.diameter || '—'}</Descriptions.Item>
          <Descriptions.Item label="Tình trạng">
            {status ? (
              <Tag color={STATUS_COLOR[status] || 'default'}>{statusLabel}</Tag>
            ) : (
              '—'
            )}
          </Descriptions.Item>
          <Descriptions.Item label="Ghi chú">
            <div style={{ whiteSpace: 'pre-wrap' }}>{equipment.notes || '—'}</div>
          </Descriptions.Item>
        </Descriptions>
      )}
    </Drawer>
  )
}
