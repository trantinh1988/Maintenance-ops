import { Button, Drawer, Popconfirm, Typography } from 'antd'
import { DeleteOutlined, EditOutlined, EnvironmentOutlined, HomeOutlined, RightOutlined, ToolOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { FormDrawerFooter, StatusTag } from '../../../components/ui'
import { equipmentSpecText, getEquipmentStatusLabel, getEquipmentStatusTone } from '../equipmentReportData'
import { MAX_EQUIPMENT_PHOTOS } from '../equipmentPhotos'
import EquipmentPhotos, { useEquipmentPhotos } from './EquipmentPhotos'

const { Text } = Typography

const Fact = ({ label, value, wide = false }) => (
  <div className={`eq-detail-fact${wide ? ' is-wide' : ''}`}>
    <span className="eq-detail-fact__label">{label}</span>
    <span className="eq-detail-fact__value">{value || <Text type="secondary">—</Text>}</span>
  </div>
)

function DetailPhotos({ equipmentId, canUpload, onChanged }) {
  const photos = useEquipmentPhotos(equipmentId)
  return <EquipmentPhotos equipmentId={equipmentId} photos={photos} canUpload={canUpload} onChanged={onChanged} />
}

/**
 * Drawer chỉ xem — Chi tiết thiết bị: tên + tình trạng, vị trí, thông số, ghi chú.
 * Sửa / Xóa ở chân drawer theo quyền.
 */
export default function EquipmentDetailModal({
  open,
  equipment,
  onClose,
  onEdit,
  onDelete,
  canEdit = false,
  canDelete = false,
  onPhotosChanged,
}) {
  const navigate = useNavigate()
  const status = equipment?.status || 'active'
  const buildingId = equipment?.building ?? equipment?.building_id
  const systemId = equipment?.system_type ?? equipment?.system_type_id
  const spec = equipment ? equipmentSpecText(equipment) : ''

  return (
    <Drawer
      title="Chi tiết thiết bị"
      open={open}
      onClose={onClose}
      width="min(520px, 100vw)"
      destroyOnClose
      className="mnt-form-drawer"
      footer={
        equipment ? (
          <FormDrawerFooter
            summary={equipment.updated_at ? (
              <Text type="secondary">
                Cập nhật {new Date(equipment.updated_at).toLocaleDateString('vi-VN')}
              </Text>
            ) : null}
          >
            {canDelete && (
              <Popconfirm
                title="Xóa thiết bị này?"
                okText="Xóa"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
                onConfirm={() => onDelete?.(equipment)}
              >
                <Button danger icon={<DeleteOutlined />}>Xóa</Button>
              </Popconfirm>
            )}
            {canEdit && (
              <Button type="primary" icon={<EditOutlined />} onClick={() => onEdit?.(equipment)}>
                Sửa
              </Button>
            )}
          </FormDrawerFooter>
        ) : null
      }
    >
      {!equipment ? (
        <Text type="secondary">Không có dữ liệu thiết bị.</Text>
      ) : (
        <div className="eq-detail">
          <header className="eq-detail__head">
            <div className="eq-detail__title">{equipment.name || '—'}</div>
            <div className="eq-detail__subtitle">
              <StatusTag tone={getEquipmentStatusTone(status)}>{getEquipmentStatusLabel(status)}</StatusTag>
              {equipment.model ? <span>{equipment.model}</span> : null}
              <span className="eq-detail__qty">× {Number(equipment.quantity || 1).toLocaleString('vi-VN')}</span>
            </div>
          </header>

          {(canEdit || equipment.photo_count > 0) && (
            <section className="eq-detail__photos">
              <div className="eq-detail__section-title">
                Ảnh thiết bị
                <Text type="secondary"> · tối đa {MAX_EQUIPMENT_PHOTOS} ảnh</Text>
              </div>
              <DetailPhotos equipmentId={equipment.id} canUpload={canEdit} onChanged={onPhotosChanged} />
            </section>
          )}

          <section className="eq-detail__place">
            <div className="eq-detail__place-row">
              <HomeOutlined />
              <span>
                <strong>{equipment.building_name || '—'}</strong>
                {equipment.zone_name ? <Text type="secondary"> · {equipment.zone_name}</Text> : null}
              </span>
            </div>
            <div className="eq-detail__place-row">
              <ToolOutlined />
              <span>{equipment.system_type_name || '—'}</span>
              {buildingId && systemId ? (
                <Button
                  type="link"
                  size="small"
                  className="eq-detail__link"
                  onClick={() => navigate(`/buildings/${buildingId}/systems/${systemId}`)}
                >
                  Xem hệ thống tại công trình <RightOutlined />
                </Button>
              ) : null}
            </div>
            {equipment.category_name ? (
              <div className="eq-detail__place-row">
                <EnvironmentOutlined />
                <Text type="secondary">{equipment.category_name}</Text>
              </div>
            ) : null}
          </section>

          <section className="eq-detail__facts">
            <Fact label="Model" value={equipment.model} />
            <Fact label="Serial" value={equipment.serial_number} />
            <Fact label="Số lượng" value={String(equipment.quantity || 1)} />
            <Fact label="Thông số" value={spec} />
            <Fact
              label="Ghi chú"
              wide
              value={equipment.notes ? <span style={{ whiteSpace: 'pre-wrap' }}>{equipment.notes}</span> : null}
            />
          </section>
        </div>
      )}
    </Drawer>
  )
}
