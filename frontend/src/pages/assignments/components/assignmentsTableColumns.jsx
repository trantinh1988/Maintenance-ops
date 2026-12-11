import React from 'react'
import { customerDiffers } from '../../../components/customers/SiteCustomerCell'
import { Select, Tag, Tooltip } from 'antd'
import { RowActions, StatusTag } from '../../../components/ui'
import { MAINTENANCE_STEPS, maintenanceListRow } from '../maintenanceQueueModel'
import { CheckOutlined, DeleteOutlined, EditOutlined, EyeOutlined } from '@ant-design/icons'
import PeopleCell from '../../../components/people/PeopleCell'
import dayjs from 'dayjs'

const ELLIPSIS_STYLE = {
  display: 'inline-block',
  maxWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  verticalAlign: 'middle',
}

const resolveZoneName = (record, buildings, buildingsTree) => {
  if (record.zone_name) return record.zone_name
  const building = buildings.find((b) => b.id === record.building)
  if (!building) return '-'
  const findZoneName = (nodes) => {
    if (!nodes || !Array.isArray(nodes)) return null
    for (const node of nodes) {
      if (node.building_type === 'zone' && node.children) {
        if (node.children.some((child) => child.id === building.id)) {
          return node.name
        }
      }
      if (node.children) {
        const found = findZoneName(node.children)
        if (found) return found
      }
    }
    return null
  }
  return findZoneName(buildingsTree) || '-'
}

const renderEllipsisCell = (text) => {
  const value = text || '-'
  return (
    <Tooltip title={value === '-' ? null : value}>
      <span style={ELLIPSIS_STYLE}>{value}</span>
    </Tooltip>
  )
}

export const buildAssignmentsColumns = ({
  isMaintenancePage,
  tableCurrent,
  tablePageSize,
  sortState,
  buildings,
  buildingsTree,
  getWorkTypeLabel,
  getStatusOptions,
  getStatusLabel,
  getStatusColor,
  handleStatusChange,
  handleComplete,
  handleView,
  handleEdit,
  handleDelete,
  canEdit = true,
  canDelete = true,
}) => {
  const createdAtColumn = {
    title: 'Ngày phân công',
    dataIndex: 'created_at',
    key: 'created_at',
    render: (date) => (date ? dayjs(date).format('DD/MM/YYYY') : '-'),
    width: '8%',
    sorter: true,
    sortOrder: sortState.field === 'created_at' ? sortState.order : null,
  }

  const zoneColumn = {
    title: 'Khu vực',
    key: 'zone',
    render: (_, record) => resolveZoneName(record, buildings, buildingsTree),
    width: '10%',
  }

  const buildingColumn = {
    title: 'Công trình',
    dataIndex: 'building_name',
    key: 'building_name',
    width: '12%',
  }

  const workTypeColumn = {
    title: 'Loại thực hiện',
    dataIndex: 'work_type',
    key: 'work_type',
    render: (type) => <Tag color="blue">{getWorkTypeLabel(type)}</Tag>,
    width: '8%',
  }

  const systemColumn = {
    title: 'Hệ thống',
    dataIndex: 'system_type_name',
    key: 'system_type_name',
    render: (name) => name || '-',
    width: '10%',
  }

  const DATE_TIME_FMT = 'DD/MM/YYYY HH:mm'

  const executionDateColumn = {
    title: 'Ngày thực hiện',
    dataIndex: 'execution_date',
    key: 'execution_date',
    render: (date) => (date ? dayjs(date).format(DATE_TIME_FMT) : '-'),
    width: '10%',
    sorter: true,
    sortOrder: sortState.field === 'execution_date' ? sortState.order : null,
  }

  const endDateColumn = {
    title: 'Ngày kết thúc',
    dataIndex: 'end_date',
    key: 'end_date',
    render: (date) => (date ? dayjs(date).format(DATE_TIME_FMT) : '-'),
    width: '10%',
    sorter: true,
    sortOrder: sortState.field === 'end_date' ? sortState.order : null,
  }

  const peopleColumn = {
    title: 'Phụ trách · nhân viên',
    key: 'people',
    width: '18%',
    render: (_, record) => (
      <PeopleCell
        leaderId={record.leader}
        leaderName={record.leader_name}
        staff={(record.assignments || []).map((a) => a.user_name)}
        unassignedLabel="Chưa có phụ trách"
      />
    ),
  }

  const statusColumn = {
    title: 'Trạng thái',
    dataIndex: 'status',
    key: 'status',
    render: (status, record) => {
      return (
        <Select
          value={status}
          onChange={(value) => handleStatusChange(record.id, value)}
          style={{
            width: '100%',
          }}
          size="small"
          className={`status-select status-${status}`}
        >
          {getStatusOptions(record.work_type).map((option) => (
            <Select.Option key={option.value} value={option.value}>
              {option.label}
            </Select.Option>
          ))}
        </Select>
      )
    },
    width: '10%',
  }

  const actionColumn = {
    title: 'Thao tác',
    key: 'action',
    width: 112,
    fixed: 'right',
    align: 'right',
    render: (_, record) => (
      <RowActions
        actions={[
          { key: 'view', label: 'Xem chi tiết', icon: <EyeOutlined />, onClick: () => handleView(record) },
          { key: 'edit', label: 'Sửa', icon: <EditOutlined />, hidden: !canEdit, onClick: () => handleEdit(record) },
          {
            key: 'delete',
            label: 'Xóa',
            icon: <DeleteOutlined />,
            danger: true,
            hidden: !canDelete,
            confirm: 'Xóa phân công này?',
            onClick: () => handleDelete(record.id),
          },
        ]}
      />
    ),
  }

  // --- Tab Danh sách của Điều phối bảo trì: việc gì → khi nào → bước → ai → thao tác ---
  // Bước / hạn / nhân sự cùng luật hàng đợi (maintenanceListRow); bấm dòng = Xem chi tiết.
  const today = dayjs().startOf('day')
  const rowInfo = (record) => maintenanceListRow(record, today)
  const fmtDate = (v) => (v && dayjs(v).isValid() ? dayjs(v) : null)

  const maintenanceColumns = [
    {
      title: 'Công trình',
      key: 'building_name',
      width: 220,
      render: (_, record) => {
        const zone = resolveZoneName(record, buildings, buildingsTree)
        return (
          <div className="mlist-cell">
            <Tooltip title={record.building_name || null}>
              <strong className="mlist-main">{record.building_name || '—'}</strong>
            </Tooltip>
            {(zone && zone !== '-') || customerDiffers(record.customer, record.building_name) ? (
              <span className="mlist-sub">
                {[zone && zone !== '-' ? zone : null,
                  customerDiffers(record.customer, record.building_name) ? `KH: ${record.customer.name}` : null,
                ].filter(Boolean).join(' · ')}
              </span>
            ) : null}
          </div>
        )
      },
    },
    {
      title: 'Hệ thống · Đợt',
      key: 'system_dot',
      width: 180,
      render: (_, record) => (
        <div className="mlist-cell">
          <Tooltip title={record.system_type_name || null}>
            <span className="mlist-main">{record.system_type_name || '—'}</span>
          </Tooltip>
          {record.so_thu_tu_dot ? (
            <span className="mlist-sub">
              Đợt {record.so_thu_tu_dot}
              {/* Việc làm bù đợt nợ của HĐ đã hết hạn (services/round_debts.py) */}
              {record.makeup_schedule_id ? ' · làm bù HĐ cũ' : ''}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      title: 'Thời gian',
      key: 'date_range',
      width: 160,
      sorter: true,
      sortOrder: sortState.field === 'date_range' || sortState.field === 'execution_date' ? sortState.order : null,
      render: (_, record) => {
        const start = fmtDate(record.execution_date)
        const end = fmtDate(record.end_date)
        const { due } = rowInfo(record)
        if (!start && !end) return <span className="mlist-sub">—</span>
        const range = start && end && !end.isSame(start, 'day')
          ? `${start.format('DD/MM')} → ${end.format('DD/MM/YYYY')}`
          : (start || end).format('DD/MM/YYYY')
        const full = [start?.format('DD/MM/YYYY HH:mm'), end?.format('DD/MM/YYYY HH:mm')].filter(Boolean).join(' → ')
        return (
          <div className="mlist-cell">
            <Tooltip title={full}><span className="mlist-main">{range}</span></Tooltip>
            {due && due.tone !== 'neutral' ? (
              <Tooltip title={due.title || null}>
                <span className={`mlist-due is-${due.tone}`}>{due.text}</span>
              </Tooltip>
            ) : due ? <span className="mlist-sub">{due.text}</span> : null}
          </div>
        )
      },
    },
    {
      title: 'Bước',
      key: 'step',
      width: 150,
      render: (_, record) => {
        const info = rowInfo(record)
        const tag = <StatusTag tone={info.stepTone} style={{ margin: 0 }}>{info.stepLabel}</StatusTag>
        return (
          <div className="mlist-cell">
            {info.stepNote ? <Tooltip title={info.stepNote}>{tag}</Tooltip> : tag}
            {info.overdue && <span className="mlist-sub">{MAINTENANCE_STEPS[info.step]}</span>}
          </div>
        )
      },
    },
    {
      title: 'Phụ trách · nhân viên',
      key: 'people',
      width: 220,
      render: (_, record) => {
        const info = rowInfo(record)
        return (
          <PeopleCell
            leaderId={info.leaderId}
            leaderName={info.leader}
            staff={info.others}
            unassignedLabel="Chưa có phụ trách"
            emptyStaff={info.noStaff ? { text: 'Chưa có nhân sự', tone: 'warning' } : null}
          />
        )
      },
    },
    {
      // Cùng kiểu cột thao tác của Sự cố / Sửa chữa / Hạng mục nhỏ: ✓ Xác nhận hoàn thành · Sửa · Xóa
      // (bấm dòng = Xem chi tiết; xếp người = Sửa)
      title: '',
      key: 'action',
      width: 100,
      fixed: 'right',
      align: 'center',
      render: (_, record) => {
        const info = rowInfo(record)
        return (
          <RowActions
            actions={[
              {
                key: 'complete',
                label: 'Xác nhận hoàn thành',
                icon: <CheckOutlined />,
                tone: 'success',
                hidden: !canEdit || !info.canComplete,
                onClick: () => handleComplete?.(record),
              },
              {
                key: 'edit',
                label: info.primary === 'staff' ? 'Sửa · xếp người' : 'Sửa',
                icon: <EditOutlined />,
                hidden: !canEdit,
                onClick: () => handleEdit(record),
              },
              {
                key: 'delete',
                label: 'Xóa',
                icon: <DeleteOutlined />,
                danger: true,
                hidden: !canDelete,
                confirm: 'Xóa phân công này?',
                onClick: () => handleDelete(record.id),
              },
            ]}
          />
        )
      },
    },
  ]

  const defaultColumns = [
    createdAtColumn,
    zoneColumn,
    buildingColumn,
    workTypeColumn,
    systemColumn,
    executionDateColumn,
    endDateColumn,
    peopleColumn,
    statusColumn,
    actionColumn,
  ]

  if (isMaintenancePage) return maintenanceColumns
  return defaultColumns
}
