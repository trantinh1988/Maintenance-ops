import { Tag } from 'antd'
import { RowActions } from '../../../../components/ui'
import { EditOutlined, RedoOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { getMaintenanceScheduleStatus } from '../../utils'
import { StackCell, formatRange, siteSubline } from './cells'

/** Column defs — tab Danh sách công trình */
export function createBuildingColumns({
  cyclesByMonths,
  handleRenewContract,
  handleEdit,
  canEdit,
  activeContractKeys,
}) {
  return [
    {
      // Gộp Danh mục + Khu vực vào dòng phụ (trước là 3 cột + STT)
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 260,
      defaultSortOrder: 'ascend',
      sorter: (a, b) => {
        const nameA = (a.building_name || '').toLowerCase()
        const nameB = (b.building_name || '').toLowerCase()
        return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
      },
      render: (text, record) => (
        <StackCell strong main={text} sub={siteSubline(record.zone_name, record.category_name)} />
      ),
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 160,
      ellipsis: true,
    },
    {
      title: 'Chu kỳ',
      dataIndex: 'cycle_months',
      key: 'cycle_months',
      width: 110,
      render: (months) => {
        const cycle = cyclesByMonths.get(Number(months))
        return (
          <StackCell
            main={months ? `${months} tháng` : '-'}
            sub={cycle ? `${cycle.so_dot_trong_nam} đợt/năm` : null}
          />
        )
      },
    },
    {
      // Gộp Ngày bắt đầu HĐ + Ngày hết hạn HĐ
      title: 'Thời hạn HĐ',
      dataIndex: 'next_maintenance_date',
      key: 'next_maintenance_date',
      width: 220,
      sorter: (a, b) => {
        if (!a.next_maintenance_date && !b.next_maintenance_date) return 0
        if (!a.next_maintenance_date) return 1
        if (!b.next_maintenance_date) return -1
        return dayjs(a.next_maintenance_date).unix() - dayjs(b.next_maintenance_date).unix()
      },
      render: (date, record) => {
        let hint = null
        if (date) {
          const daysUntil = dayjs(date).startOf('day').diff(dayjs().startOf('day'), 'days')
          if (daysUntil <= 7 && daysUntil >= 0) hint = `Còn ${daysUntil} ngày`
        }
        return (
          <div className="mnt-cell-stack">
            <span>{formatRange(record.last_maintenance_date, date)}</span>
            {hint ? <Tag color="warning" className="mnt-cell-tag">{hint}</Tag> : null}
          </div>
        )
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 130,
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
