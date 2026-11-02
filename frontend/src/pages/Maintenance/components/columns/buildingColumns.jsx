import { Space, Tag } from 'antd'
import { RowActions } from '../../../../components/ui'
import {
  AppstoreOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  ToolOutlined,
  CheckCircleOutlined,
  CalendarOutlined,
  EditOutlined,
  RedoOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { getMaintenanceScheduleStatus } from '../../utils'

/** Column defs — tab Danh sách công trình */
export function createBuildingColumns({
  buildingsPagination,
  cyclesByMonths,
  handleRenewContract,
  handleEdit,
  canEdit,
  activeContractKeys,
}) {
  return [
    {
      title: 'STT',
      key: 'stt',
      width: 60,
      render: (_value, _record, index) => {
        const start = (buildingsPagination.current - 1) * buildingsPagination.pageSize
        return start + index + 1
      },
    },
    {
      title: 'Danh mục',
      dataIndex: 'category_name',
      key: 'category_name',
      width: 150,
      render: (text) => (
        <Space>
          <AppstoreOutlined style={{ color: '#722ed1' }} />
          <span>{text || '-'}</span>
        </Space>
      ),
    },
    {
      title: 'Khu vực',
      dataIndex: 'zone_name',
      key: 'zone_name',
      width: 150,
      render: (text) => (
        <Space>
          <EnvironmentOutlined style={{ color: '#faad14' }} />
          <span>{text || '-'}</span>
        </Space>
      ),
    },
    {
      title: 'Tên công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 200,
      defaultSortOrder: 'ascend',
      sorter: (a, b) => {
        const nameA = (a.building_name || '').toLowerCase()
        const nameB = (b.building_name || '').toLowerCase()
        return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
      },
      render: (text) => (
        <Space>
          <HomeOutlined style={{ color: '#1677ff' }} />
          <span style={{ fontWeight: 500 }}>{text}</span>
        </Space>
      ),
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 150,
      render: (text) => (
        <Space>
          <ToolOutlined style={{ color: '#722ed1' }} />
          <span>{text}</span>
        </Space>
      ),
    },
    {
      title: 'Chu kỳ',
      dataIndex: 'cycle_months',
      key: 'cycle_months',
      width: 120,
      render: (months) => {
        const cycle = cyclesByMonths.get(Number(months))
        return (
          <Space direction="vertical" size="small">
            <Tag color="blue">{months} tháng</Tag>
            {cycle && (
              <span style={{ fontSize: 11, color: '#999' }}>
                {cycle.so_dot_trong_nam} đợt/năm
              </span>
            )}
          </Space>
        )
      },
    },
    {
      title: 'Ngày bắt đầu HĐ',
      dataIndex: 'last_maintenance_date',
      key: 'last_maintenance_date',
      width: 150,
      render: (date) => {
        if (!date) {
          return <span style={{ color: '#999' }}>Chưa có</span>
        }
        return (
          <Space>
            <CheckCircleOutlined style={{ color: '#52c41a' }} />
            <span>{dayjs(date).format('DD/MM/YYYY')}</span>
          </Space>
        )
      },
    },
    {
      title: 'Ngày hết hạn HĐ',
      dataIndex: 'next_maintenance_date',
      key: 'next_maintenance_date',
      width: 150,
      render: (date) => {
        if (!date) return '-'
        const endDate = dayjs(date).startOf('day')
        const today = dayjs().startOf('day')
        const daysUntil = endDate.diff(today, 'days')
        const isUrgent = daysUntil <= 7 && daysUntil >= 0

        return (
          <Space direction="vertical" size="small">
            <Space>
              <CalendarOutlined style={{ color: 'var(--app-text-secondary)' }} />
              <span>{endDate.format('DD/MM/YYYY')}</span>
            </Space>
            {isUrgent && (
              <Tag color="warning" size="small">Còn {daysUntil} ngày</Tag>
            )}
          </Space>
        )
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 150,
      render: (_, record) => {
        const { label, color } = getMaintenanceScheduleStatus(record, activeContractKeys)
        return <Tag color={color}>{label}</Tag>
      },
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 88,
      align: 'right',
      fixed: 'right',
      render: (_, record) => {
        const showRenew = ['expired', 'expiring'].includes(getMaintenanceScheduleStatus(record, activeContractKeys).key)
        return (
          <RowActions
            actions={[
              {
                key: 'renew',
                label: 'Gia hạn HĐ (tạo hợp đồng mới)',
                icon: <RedoOutlined />,
                hidden: !(showRenew && canEdit),
                onClick: () => handleRenewContract(record),
              },
              { key: 'edit', label: 'Sửa', icon: <EditOutlined />, hidden: !canEdit, onClick: () => handleEdit(record) },
            ]}
          />
        )
      },
    },
  ]
}
