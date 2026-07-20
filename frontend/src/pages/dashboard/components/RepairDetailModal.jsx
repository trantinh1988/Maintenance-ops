import { useEffect, useState } from 'react'
import { Modal, Descriptions, Spin, Tag } from 'antd'
import dayjs from 'dayjs'
import api from '../../../utils/api'
import {
  getRepairStatusColor,
  getRepairStatusLabel,
  getWarrantyStatusLabel,
} from '../utils/statusLabels'

const formatDate = (dateStr) => (dateStr ? dayjs(dateStr).format('DD/MM/YYYY') : '-')
const formatDateTime = (dateStr) => (dateStr ? dayjs(dateStr).format('DD/MM/YYYY HH:mm') : '-')

const RepairDetailModal = ({ open, repairId, onClose }) => {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open || !repairId) {
      setData(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setData(null)
    api
      .get(`/repairs/${repairId}/`)
      .then((res) => {
        if (!cancelled) setData(res.data)
      })
      .catch((err) => {
        console.error('Error fetching repair detail:', err)
        if (!cancelled) setData(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, repairId])

  return (
    <Modal
      title="Chi tiết sửa chữa"
      open={open}
      onCancel={onClose}
      footer={null}
      width={700}
      destroyOnClose
    >
      {loading && !data ? (
        <div style={{ textAlign: 'center', padding: 40 }}>
          <Spin size="large" />
          <div style={{ marginTop: 16 }}>Đang tải dữ liệu...</div>
        </div>
      ) : data ? (
        <Descriptions bordered column={1} size="small" style={{ marginBottom: 0 }}>
          <Descriptions.Item label="Tiêu đề/Mô tả">{data.description || '-'}</Descriptions.Item>
          <Descriptions.Item label="Công trình">
            {data.building_name || data.equipment?.building_name || data.equipment_building_name_display || '-'}
          </Descriptions.Item>
          <Descriptions.Item label="Hệ thống">
            {data.system_type_name || data.equipment?.system_type_name || data.equipment_system_type_name_display || '-'}
          </Descriptions.Item>
          <Descriptions.Item label="Thiết bị">
            {data.equipment_name || data.equipment?.name || '-'}
          </Descriptions.Item>
          <Descriptions.Item label="Model">{data.model || '-'}</Descriptions.Item>
          <Descriptions.Item label="Serial Number">{data.serial_number || '-'}</Descriptions.Item>
          <Descriptions.Item label="Địa chỉ">{data.address || '-'}</Descriptions.Item>
          <Descriptions.Item label="Số điện thoại">{data.phone || '-'}</Descriptions.Item>
          <Descriptions.Item label="Nơi sửa chữa">
            {data.repair_location === 'at_company'
              ? 'Sửa tại công ty'
              : data.repair_location === 'at_site'
                ? 'Sửa tại công trình'
                : '-'}
          </Descriptions.Item>
          <Descriptions.Item label="Ngày nhận">{formatDate(data.receive_date) || '-'}</Descriptions.Item>
          <Descriptions.Item label="Ngày dự kiến trả">{formatDate(data.expected_return_date) || '-'}</Descriptions.Item>
          <Descriptions.Item label="Ngày hoàn thành">{formatDate(data.actual_return_date) || '-'}</Descriptions.Item>
          <Descriptions.Item label="Trạng thái">
            <Tag color={getRepairStatusColor(data.status)}>{getRepairStatusLabel(data.status)}</Tag>
          </Descriptions.Item>
          <Descriptions.Item label="Trạng thái bảo hành">
            <Tag
              color={
                data.warranty_status === 'in_warranty'
                  ? 'green'
                  : data.warranty_status === 'out_of_warranty'
                    ? 'red'
                    : 'default'
              }
            >
              {getWarrantyStatusLabel(data.warranty_status)}
            </Tag>
          </Descriptions.Item>
          {(data.assigned_to_names?.length > 0 || data.assigned_to_names) && (
            <Descriptions.Item label="Người xử lý">
              {Array.isArray(data.assigned_to_names)
                ? data.assigned_to_names.join(', ')
                : data.assigned_to_names}
            </Descriptions.Item>
          )}
          {data.is_chargeable && data.estimated_cost != null && (
            <Descriptions.Item label="Chi phí dự kiến">
              {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(data.estimated_cost)}
            </Descriptions.Item>
          )}
          {data.is_chargeable && data.actual_cost != null && (
            <Descriptions.Item label="Chi phí thực tế">
              {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(data.actual_cost)}
            </Descriptions.Item>
          )}
          <Descriptions.Item label="Ngày tạo">{formatDateTime(data.created_at) || '-'}</Descriptions.Item>
        </Descriptions>
      ) : null}
    </Modal>
  )
}

export default RepairDetailModal
