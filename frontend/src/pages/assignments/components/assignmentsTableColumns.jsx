import React from 'react'
import { Button, Popconfirm, Select, Space, Tag, Tooltip } from 'antd'
import { DeleteOutlined, EditOutlined, EyeOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'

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
  handleStatusChange,
  handleView,
  handleEdit,
  handleDelete,
  canEdit = true,
  canDelete = true,
}) => {
  const sttColumn = {
    title: 'STT',
    key: 'stt',
    width: '5%',
    align: 'center',
    render: (_, __, index) => (tableCurrent - 1) * tablePageSize + index + 1,
  }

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
    render: (_, record) => {
      if (record.zone_name) {
        return record.zone_name
      }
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
      const zoneName = findZoneName(buildingsTree)
      return zoneName || '-'
    },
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

  const dotColumn = {
    title: 'Đợt',
    dataIndex: 'so_thu_tu_dot',
    key: 'so_thu_tu_dot',
    render: (dot) => (dot ? `Đợt ${dot}` : '-'),
    width: '6%',
  }

  const executionDateColumn = {
    title: 'Ngày thực hiện',
    dataIndex: 'execution_date',
    key: 'execution_date',
    render: (date) => (date ? dayjs(date).format('DD/MM/YYYY HH:mm') : '-'),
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
    render: (date) => (date ? dayjs(date).format('DD/MM/YYYY HH:mm') : '-'),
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

  const maintenanceColumns = [
    sttColumn,
    executionDateColumn,
    endDateColumn,
    leaderColumn,
    assignmentsColumn,
    zoneColumn,
    buildingColumn,
    systemColumn,
    dotColumn,
    statusColumn,
    actionColumn,
  ]

  const incidentColumns = [
    sttColumn,
    executionDateColumn,
    endDateColumn,
    zoneColumn,
    buildingColumn,
    systemColumn,
    leaderColumn,
    assignmentsColumn,
    statusColumn,
    actionColumn,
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