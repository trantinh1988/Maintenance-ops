import { Space, Tag, Button, Tooltip } from 'antd'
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
          <HomeOutlined style={{ color: '#1890ff' }} />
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
              <CalendarOutlined style={{ color: '#1890ff' }} />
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
      width: 100,
      fixed: 'right',
      render: (_, record) => {
        const showRenew = getMaintenanceScheduleStatus(record, activeContractKeys).key === 'expired'
        return (
          <Space onClick={(e) => e.stopPropagation()}>
            {showRenew && canEdit && (
              <Tooltip title="Gia hạn HĐ (tạo hợp đồng mới)">
                <Button
                  type="link"
                  icon={<RedoOutlined />}
                  onClick={() => handleRenewContract(record)}
                />
              </Tooltip>
            )}
            {canEdit && (
              <Tooltip title="Sửa">
                <Button
                  type="link"
                  icon={<EditOutlined />}
                  onClick={() => handleEdit(record)}
                />
              </Tooltip>
            )}
          </Space>
        )
      },
    },
  ]
}
