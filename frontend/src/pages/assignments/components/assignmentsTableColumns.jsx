import React from 'react'
import { Button, Popconfirm, Select, Space, Tag, Tooltip } from 'antd'
import { CheckOutlined, DeleteOutlined, EditOutlined, EyeOutlined } from '@ant-design/icons'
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
  isIncidentPage,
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
    sorter: (a, b) => {
      if (!a.created_at && !b.created_at) return 0
      if (!a.created_at) return 1
      if (!b.created_at) return -1
      return dayjs(b.created_at).valueOf() - dayjs(a.created_at).valueOf()
    },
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
    sorter: (a, b) => {
      if (!a.execution_date && !b.execution_date) return 0
      if (!a.execution_date) return 1
      if (!b.execution_date) return -1
      return dayjs(b.execution_date).valueOf() - dayjs(a.execution_date).valueOf()
    },
    sortOrder: sortState.field === 'execution_date' ? sortState.order : null,
  }

  const endDateColumn = {
    title: 'Ngày kết thúc',
    dataIndex: 'end_date',
    key: 'end_date',
    render: (date) => (date ? dayjs(date).format(DATE_TIME_FMT) : '-'),
    width: '10%',
    sorter: (a, b) => {
      if (!a.end_date && !b.end_date) return 0
      if (!a.end_date) return 1
      if (!b.end_date) return -1
      return dayjs(b.end_date).valueOf() - dayjs(a.end_date).valueOf()
    },
  }

  const leaderColumn = {
    title: 'Người phụ trách',
    dataIndex: 'leader_name',
    key: 'leader_name',
    width: '10%',
  }

  const assignmentsColumn = {
    title: 'Nhân viên',
    key: 'assignments',
    render: (_, record) => {
      const assignmentCount = record.assignments?.length || 0
      if (assignmentCount === 0) return '-'
      const userNames = record.assignments
        ?.map((a) => a.user_name)
        .filter(Boolean)
        .join(', ') || '-'
      if (userNames.length > 30) {
        return (
          <Tooltip title={userNames}>
            <span>{userNames.substring(0, 30)}...</span>
          </Tooltip>
        )
      }
      return userNames
    },
    width: '12%',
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
    width: 130,
    fixed: 'right',
    align: 'center',
    render: (_, record) => (
      <Space>
        <Tooltip title="Xem chi tiết">
          <Button type="link" icon={<EyeOutlined />} onClick={() => handleView(record)} />
        </Tooltip>
        {canEdit && (
          <Tooltip title="Sửa">
            <Button type="link" icon={<EditOutlined />} onClick={() => handleEdit(record)} />
          </Tooltip>
        )}
        {canDelete && (
          <Popconfirm
            title="Xác nhận xóa"
            description="Bạn có chắc chắn muốn xóa phân công này?"
            onConfirm={() => handleDelete(record.id)}
            okText="Xóa"
            okType="danger"
          >
            <Tooltip title="Xóa">
              <Button type="link" danger icon={<DeleteOutlined />} />
            </Tooltip>
          </Popconfirm>
        )}
      </Space>
    ),
  }

  const renderDateRangeCell = (_, record) => {
    const start =
      record.execution_date && dayjs(record.execution_date).isValid()
        ? dayjs(record.execution_date).format(DATE_TIME_FMT)
        : null
    const end =
      record.end_date && dayjs(record.end_date).isValid()
        ? dayjs(record.end_date).format(DATE_TIME_FMT)
        : null

    if (!start && !end) {
      return <span style={{ color: '#999' }}>-</span>
    }

    const tooltip = [start, end].filter(Boolean).join(' → ')

    return (
      <Tooltip title={tooltip}>
        <div className="assignments-date-range">
          {start ? <div>{start}</div> : null}
          {end ? <div>{end}</div> : null}
        </div>
      </Tooltip>
    )
  }

  const renderActionButtons = (record, { completeDescription } = {}) => {
    const canComplete =
      canEdit && (record.status === 'in_progress' || record.status === 'active')
    return (
      <Space size={0}>
        <Tooltip title="Xem chi tiết">
          <Button type="link" size="small" icon={<EyeOutlined />} onClick={() => handleView(record)} />
        </Tooltip>
        {canComplete && (
          <Popconfirm
            title="Xác nhận hoàn thành"
            description={completeDescription}
            onConfirm={() => handleComplete?.(record)}
            okText="Hoàn thành"
            cancelText="Hủy"
          >
            <Tooltip title="Hoàn thành">
              <Button
                type="link"
                size="small"
                icon={<CheckOutlined />}
                style={{ color: '#52c41a' }}
              />
            </Tooltip>
          </Popconfirm>
        )}
        {canEdit && (
          <Tooltip title="Sửa">
            <Button type="link" size="small" icon={<EditOutlined />} onClick={() => handleEdit(record)} />
          </Tooltip>
        )}
        {canDelete && (
          <Popconfirm
            title="Xác nhận xóa"
            description="Bạn có chắc chắn muốn xóa phân công này?"
            onConfirm={() => handleDelete(record.id)}
            okText="Xóa"
            okType="danger"
          >
            <Tooltip title="Xóa">
              <Button type="link" size="small" danger icon={<DeleteOutlined />} />
            </Tooltip>
          </Popconfirm>
        )}
      </Space>
    )
  }

  // --- Cột trang Công việc bảo trì: width cố định, cột Thời gian 2 dòng ---
  const maintenanceColumns = [
    {
      title: 'STT',
      key: 'stt',
      width: 52,
      align: 'center',
      fixed: 'left',
      render: (_, __, index) => (tableCurrent - 1) * tablePageSize + index + 1,
    },
    {
      title: 'Thời gian',
      key: 'date_range',
      width: 132,
      className: 'assignments-col-date',
      sorter: (a, b) => {
        if (!a.execution_date && !b.execution_date) return 0
        if (!a.execution_date) return 1
        if (!b.execution_date) return -1
        return dayjs(b.execution_date).valueOf() - dayjs(a.execution_date).valueOf()
      },
      sortOrder: sortState.field === 'date_range' || sortState.field === 'execution_date' ? sortState.order : null,
      render: renderDateRangeCell,
    },
    {
      title: 'Người phụ trách',
      dataIndex: 'leader_name',
      key: 'leader_name',
      width: 130,
      ellipsis: true,
      render: (text) => renderEllipsisCell(text),
    },
    {
      title: 'Nhân viên',
      key: 'assignments',
      width: 110,
      ellipsis: true,
      render: (_, record) => {
        const userNames = (record.assignments || [])
          .map((a) => a.user_name)
          .filter(Boolean)
        if (userNames.length === 0) {
          return <span style={{ color: '#999' }}>-</span>
        }
        const full = userNames.join(', ')
        const label = userNames.length === 1 ? userNames[0] : `${userNames.length} người`
        return (
          <Tooltip title={full}>
            <span style={ELLIPSIS_STYLE}>{label}</span>
          </Tooltip>
        )
      },
    },
    {
      title: 'Khu vực',
      key: 'zone',
      width: 100,
      ellipsis: true,
      render: (_, record) => renderEllipsisCell(resolveZoneName(record, buildings, buildingsTree)),
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 150,
      ellipsis: true,
      render: (text) => renderEllipsisCell(text),
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 120,
      ellipsis: true,
      render: (name) => renderEllipsisCell(name),
    },
    {
      title: 'Đợt',
      dataIndex: 'so_thu_tu_dot',
      key: 'so_thu_tu_dot',
      width: 72,
      align: 'center',
      render: (dot) => (dot ? `Đợt ${dot}` : '-'),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 118,
      render: (status, record) => (
        <Tag color={getStatusColor?.(status) || 'default'} style={{ margin: 0 }}>
          {getStatusLabel(status, record.work_type)}
        </Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 148,
      fixed: 'right',
      align: 'center',
      render: (_, record) =>
        renderActionButtons(record, {
          completeDescription: 'Đánh dấu công việc bảo trì này là hoàn thành?',
        }),
    },
  ]

  // --- Cột trang Công việc sự cố: width cố định, cân đối 1 hàng ---
  const incidentColumns = [
    {
      title: 'STT',
      key: 'stt',
      width: 52,
      align: 'center',
      fixed: 'left',
      render: (_, __, index) => (tableCurrent - 1) * tablePageSize + index + 1,
    },
    {
      title: 'Thời gian',
      key: 'date_range',
      width: 130,
      className: 'assignments-col-date',
      sorter: (a, b) => {
        if (!a.execution_date && !b.execution_date) return 0
        if (!a.execution_date) return 1
        if (!b.execution_date) return -1
        return dayjs(b.execution_date).valueOf() - dayjs(a.execution_date).valueOf()
      },
      sortOrder: sortState.field === 'date_range' || sortState.field === 'execution_date' ? sortState.order : null,
      render: renderDateRangeCell,
    },
    {
      title: 'Khu vực',
      key: 'zone',
      width: 110,
      ellipsis: true,
      render: (_, record) => renderEllipsisCell(resolveZoneName(record, buildings, buildingsTree)),
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 160,
      ellipsis: true,
      render: (text) => renderEllipsisCell(text),
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 130,
      ellipsis: true,
      render: (name) => renderEllipsisCell(name),
    },
    {
      title: 'Người phụ trách',
      dataIndex: 'leader_name',
      key: 'leader_name',
      width: 140,
      ellipsis: true,
      render: (text) => renderEllipsisCell(text),
    },
    {
      title: 'Nhân viên',
      key: 'assignments',
      width: 120,
      ellipsis: true,
      render: (_, record) => {
        const userNames = (record.assignments || [])
          .map((a) => a.user_name)
          .filter(Boolean)
        if (userNames.length === 0) {
          return <span style={{ color: '#999' }}>-</span>
        }
        const full = userNames.join(', ')
        const label = userNames.length === 1 ? userNames[0] : `${userNames.length} người`
        return (
          <Tooltip title={full}>
            <span style={ELLIPSIS_STYLE}>{label}</span>
          </Tooltip>
        )
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 118,
      render: (status, record) => (
        <Tag color={getStatusColor?.(status) || 'default'} style={{ margin: 0 }}>
          {getStatusLabel(status, record.work_type)}
        </Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 140,
      fixed: 'right',
      align: 'center',
      render: (_, record) =>
        renderActionButtons(record, {
          completeDescription: 'Đánh dấu công việc sự cố này là hoàn thành?',
        }),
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
    leaderColumn,
    assignmentsColumn,
    statusColumn,
    actionColumn,
  ]

  if (isMaintenancePage) return maintenanceColumns
  if (isIncidentPage) return incidentColumns
  return defaultColumns
}
