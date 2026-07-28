import { useEffect, useState } from 'react'
import { Tag, Space, Button } from 'antd'
import { ToolOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import api from '../../../utils/api'
import {
  getRepairStatusColor,
  getRepairStatusLabel,
  getWarrantyStatusLabel,
  getWarrantyStatusColor,
  getRepairTaskTitle,
} from '../utils/statusLabels'
import { getRepairDetailNav } from '../utils/scheduleAssignmentNav'
import DashboardDetailModalShell from './detailModal/DashboardDetailModalShell'
import DetailFields, { DetailSection, DetailNote, DetailPeople } from './detailModal/DetailFields'
import {
  formatDate,
  formatDateTime,
  formatMoneyVnd,
  formatRepairLocation,
} from './detailModal/formatters'

const RepairDetailModal = ({ open, repairId, onClose }) => {
  const navigate = useNavigate()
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

  const buildingName =
    data?.building_name || data?.equipment?.building_name || data?.equipment_building_name_display || '-'
  const systemName =
    data?.system_type_name ||
    data?.equipment?.system_type_name ||
    data?.equipment_system_type_name_display ||
    '-'
  const equipmentName = data?.equipment_name || data?.equipment?.name || '-'
  const title = data ? getRepairTaskTitle(data) : 'Chi tiết sửa chữa'

  const fields = data
    ? [
        { key: 'building', label: 'Công trình', value: buildingName },
        { key: 'system', label: 'Hệ thống', value: systemName },
        { key: 'equipment', label: 'Thiết bị', value: equipmentName },
        { key: 'model', label: 'Model', value: data.model || '-' },
        { key: 'serial', label: 'Serial Number', value: data.serial_number || '-' },
        { key: 'location', label: 'Nơi sửa chữa', value: formatRepairLocation(data.repair_location) },
        { key: 'address', label: 'Địa chỉ', value: data.address || '-', span: 2 },
        { key: 'phone', label: 'Số điện thoại', value: data.phone || '-' },
        { key: 'receive', label: 'Ngày nhận', value: formatDate(data.receive_date) },
        { key: 'expected', label: 'Ngày dự kiến trả', value: formatDate(data.expected_return_date) },
        { key: 'actual', label: 'Ngày hoàn thành', value: formatDate(data.actual_return_date) },
        {
          key: 'assignees',
          label: 'Người xử lý',
          show: !!(data.assigned_to_names?.length || data.assigned_to_names),
          span: 2,
          value: <DetailPeople names={data.assigned_to_names} emptyText="-" />,
        },
        {
          key: 'est_cost',
          label: 'Chi phí dự kiến',
          show: !!(data.is_chargeable && data.estimated_cost != null),
          value: formatMoneyVnd(data.estimated_cost),
        },
        {
          key: 'act_cost',
          label: 'Chi phí thực tế',
          show: !!(data.is_chargeable && data.actual_cost != null),
          value: formatMoneyVnd(data.actual_cost),
        },
        { key: 'created', label: 'Ngày tạo', value: formatDateTime(data.created_at) },
      ]
    : []

  const repairDetailNav = data ? getRepairDetailNav(data) : null

  return (
    <DashboardDetailModalShell
      open={open}
      onClose={onClose}
      title={
        <Space size={8}>
          <ToolOutlined />
          <span>Chi tiết sửa chữa</span>
        </Space>
      }
      subtitle={data ? title : undefined}
      headerExtra={
        data ? (
          <Space size={6} wrap>
            <Tag color={getRepairStatusColor(data.status)} style={{ margin: 0 }}>
              {getRepairStatusLabel(data.status)}
            </Tag>
            <Tag color={getWarrantyStatusColor(data.warranty_status)} style={{ margin: 0 }}>
              {getWarrantyStatusLabel(data.warranty_status)}
            </Tag>
          </Space>
        ) : null
      }
      loading={loading && !data}
      empty={!loading && !data && open && !!repairId}
      emptyDescription="Không tải được chi tiết sửa chữa"
      footerExtra={
        repairDetailNav ? (
          <Button
            type="primary"
            onClick={() => {
              onClose?.()
              navigate(repairDetailNav.path)
            }}
          >
            {repairDetailNav.label}
          </Button>
        ) : null
      }
    >
      {data ? (
        <>
          <DetailSection title="Mô tả">
            <DetailNote>{data.description}</DetailNote>
          </DetailSection>
          <DetailFields items={fields} />
        </>
      ) : null}
    </DashboardDetailModalShell>
  )
}

export default RepairDetailModal
