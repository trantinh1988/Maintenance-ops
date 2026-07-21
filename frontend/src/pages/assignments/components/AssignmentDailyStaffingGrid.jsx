import { useMemo, useState } from 'react'
import { Alert, Button, Checkbox, Popconfirm, Select, Space, Table } from 'antd'
import { CopyOutlined, DeleteOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { enumerateTaskDates } from '../staffingUtils'
import './assignmentDailyStaffing.css'

const fmtDayHeader = (d) => dayjs(d).format('DD/MM')

/**
 * Lưới phân công NV theo ngày — controlled (lưu cùng form drawer).
 * checked: Map<userId, Set<dateStr>>
 */
const AssignmentDailyStaffingGrid = ({
  startDate,
  endDate,
  users = [],
  checked,
  onChange,
  canEdit = true,
}) => {
  const [extraUserIds, setExtraUserIds] = useState([])
  const [removedUserIds, setRemovedUserIds] = useState([])

  const dateColumns = useMemo(
    () => enumerateTaskDates(startDate, endDate || startDate),
    [startDate, endDate],
  )

  const usersById = useMemo(
    () => Object.fromEntries((users || []).map((u) => [u.id, u])),
    [users],
  )

  const setChecked = (updater) => {
    const next = typeof updater === 'function' ? updater(checked || new Map()) : updater
    onChange?.(next)
  }

  const removeUserFromGrid = (userId) => {
    setRemovedUserIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]))
    setExtraUserIds((prev) => prev.filter((id) => id !== userId))
    setChecked((prev) => {
      const next = new Map(prev)
      next.delete(userId)
      return next
    })
  }

  const rowUserIds = useMemo(() => {
    const removed = new Set(removedUserIds)
    const ids = new Set(extraUserIds.filter((id) => !removed.has(id)))
    ;(checked || new Map()).forEach((_, uid) => {
      if (!removed.has(Number(uid))) ids.add(Number(uid))
    })
    return Array.from(ids).sort((a, b) => a - b)
  }, [checked, extraUserIds, removedUserIds])

  const toggleCell = (userId, dateStr) => {
    if (!canEdit) return
    setChecked((prev) => {
      const next = new Map(prev)
      const set = new Set(next.get(userId) || [])
      if (set.has(dateStr)) set.delete(dateStr)
      else set.add(dateStr)
      if (set.size) next.set(userId, set)
      else next.delete(userId)
      return next
    })
  }

  const copyFromPreviousDay = () => {
    if (!canEdit || dateColumns.length < 2) return
    setChecked((prev) => {
      const next = new Map(prev)
      for (let i = 1; i < dateColumns.length; i += 1) {
        const prevDate = dateColumns[i - 1]
        const curDate = dateColumns[i]
        rowUserIds.forEach((uid) => {
          if (next.get(uid)?.has(prevDate)) {
            if (!next.has(uid)) next.set(uid, new Set())
            next.get(uid).add(curDate)
          }
        })
      }
      return next
    })
  }

  const dailyTotals = useMemo(() => {
    const totals = {}
    dateColumns.forEach((d) => {
      totals[d] = rowUserIds.filter((uid) => checked?.get(uid)?.has(d)).length
    })
    return totals
  }, [dateColumns, rowUserIds, checked])

  const addableUsers = (users || []).filter((u) => !rowUserIds.includes(u.id))

  if (!startDate) {
    return (
      <Alert
        type="info"
        showIcon
        message="Chọn ngày bắt đầu để lập phân công theo ngày"
        style={{ marginTop: 8 }}
      />
    )
  }

  if (!dateColumns.length) {
    return (
      <Alert
        type="warning"
        showIcon
        message="Khoảng ngày không hợp lệ"
        description="Ngày kết thúc phải sau hoặc bằng ngày bắt đầu."
        style={{ marginTop: 8 }}
      />
    )
  }

  const columns = [
    {
      title: 'Nhân viên',
      dataIndex: 'userId',
      key: 'user',
      fixed: 'left',
      width: 150,
      render: (userId) => {
        const u = usersById[userId]
        const code = u?.employee_code ? ` [${u.employee_code}]` : ''
        return `${u?.full_name || u?.username || `#${userId}`}${code}`
      },
    },
    ...dateColumns.map((d) => ({
      title: fmtDayHeader(d),
      key: d,
      width: 48,
      align: 'center',
      render: (_, row) => (
        <Checkbox
          checked={checked?.get(row.userId)?.has(d) || false}
          disabled={!canEdit}
          onChange={() => toggleCell(row.userId, d)}
        />
      ),
    })),
    ...(canEdit
      ? [{
          title: '',
          key: 'actions',
          fixed: 'right',
          width: 40,
          align: 'center',
          render: (_, row) => (
            <Popconfirm
              title="Xóa nhân viên khỏi lưới?"
              onConfirm={() => removeUserFromGrid(row.userId)}
              okText="Xóa"
              cancelText="Hủy"
            >
              <Button type="text" size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          ),
        }]
      : []),
  ]

  const dataSource = rowUserIds.map((userId) => ({ key: userId, userId }))

  return (
    <div className="assignment-daily-staffing">
      <div className="assignment-daily-staffing-header">
        <div className="assignment-daily-staffing-title">Phân công theo ngày</div>
        <div className="assignment-daily-staffing-meta">
          {dayjs(startDate).format('DD/MM/YYYY')}
          {' — '}
          {dayjs(endDate || startDate).format('DD/MM/YYYY')}
        </div>
        {canEdit && dateColumns.length > 1 && (
          <Space>
            <Button size="small" icon={<CopyOutlined />} onClick={copyFromPreviousDay}>
              Sao chép ngày trước
            </Button>
          </Space>
        )}
      </div>

      <Table
        className="assignment-daily-staffing-table"
        size="small"
        bordered
        pagination={false}
        scroll={{ x: 150 + dateColumns.length * 48 + (canEdit ? 40 : 0), y: 220 }}
        columns={columns}
        dataSource={dataSource}
        locale={{ emptyText: 'Thêm nhân viên vào lưới bên dưới' }}
        summary={() => (
          <Table.Summary fixed>
            <Table.Summary.Row>
              <Table.Summary.Cell index={0}>
                <strong>Tổng</strong>
              </Table.Summary.Cell>
              {dateColumns.map((d, i) => (
                <Table.Summary.Cell key={d} index={i + 1} align="center">
                  <strong>{dailyTotals[d] || 0}</strong>
                </Table.Summary.Cell>
              ))}
              {canEdit ? <Table.Summary.Cell index={dateColumns.length + 1} /> : null}
            </Table.Summary.Row>
          </Table.Summary>
        )}
      />

      {canEdit && (
        <div className="assignment-daily-staffing-add">
          <Select
            showSearch
            allowClear
            placeholder="+ Thêm nhân viên"
            style={{ width: '100%', maxWidth: 320 }}
            optionFilterProp="label"
            options={addableUsers.map((u) => {
              const code = u.employee_code ? ` [${u.employee_code}]` : ''
              return {
                value: u.id,
                label: `${u.full_name || u.username || ''}${code}`.trim(),
              }
            })}
            filterOption={(input, option) =>
              (option?.label || '').toLowerCase().includes(input.toLowerCase().trim())
            }
            onChange={(id) => {
              if (id && !extraUserIds.includes(id) && !rowUserIds.includes(id)) {
                setRemovedUserIds((prev) => prev.filter((x) => x !== id))
                setExtraUserIds((prev) => [...prev, id])
              }
            }}
          />
        </div>
      )}
    </div>
  )
}

export default AssignmentDailyStaffingGrid
