import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Checkbox, Popconfirm, Select, Space, Spin, Table, message } from 'antd'
import { CopyOutlined, DeleteOutlined, SaveOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  bulkUpdateTaskDailyStaffing,
  fetchTaskDailyStaffing,
} from '../api/projectApi'
import {
  formatStaffingHeadcountLabel,
  enumerateTaskDates,
  gridToDaysPayload,
} from './staffingUtils'

/** Tab "Nhân viên" — Quản lý người dùng (Users.jsx): role technician */
const isTaskEmployee = (user) => user?.role === 'technician'

const fmtDayHeader = (d) => dayjs(d).format('DD/MM')

const StaffingTaskGrid = ({ taskNode, taskRecord, users, canEdit, onSaved, isMobile }) => {
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [staffingData, setStaffingData] = useState(null)
  const [checked, setChecked] = useState(new Map())
  const [extraUserIds, setExtraUserIds] = useState([])
  const [removedUserIds, setRemovedUserIds] = useState([])

  const taskId = taskNode?.entityId
  const startDate = taskNode?.startDate || taskRecord?.start_date
  const finishDate = taskNode?.finishDate || taskRecord?.due_date
  const dateColumns = useMemo(
    () => enumerateTaskDates(startDate, finishDate),
    [startDate, finishDate]
  )

  const loadStaffing = useCallback(async () => {
    if (!taskId) return
    setLoading(true)
    try {
      const data = await fetchTaskDailyStaffing(taskId)
      setStaffingData(data)
      const map = new Map()
      ;(data?.days || []).forEach((day) => {
        ;(day.user_ids || []).forEach((uid) => {
          if (!map.has(uid)) map.set(uid, new Set())
          map.get(uid).add(day.work_date)
        })
      })
      setChecked(map)
    } catch {
      message.error('Không tải được lịch phân công')
    } finally {
      setLoading(false)
    }
  }, [taskId])

  const assignmentKey = useMemo(
    () => (taskRecord?.assignments || []).map((a) => a.user).sort((a, b) => a - b).join(','),
    [taskRecord?.assignments]
  )

  useEffect(() => {
    setRemovedUserIds([])
    setExtraUserIds([])
    loadStaffing()
  }, [taskId, assignmentKey, loadStaffing])

  const usersById = useMemo(() => {
    const map = {}
    ;(users || []).forEach((u) => {
      if (u?.id != null) map[u.id] = u
    })
    // Tên từ API daily-staffing (không phụ thuộc /users?status=active) — giữ NV đã nghỉ trên lịch sử
    ;(staffingData?.days || []).forEach((day) => {
      ;(day.users || []).forEach((u) => {
        if (u?.id == null || map[u.id]) return
        map[u.id] = {
          id: u.id,
          full_name: u.name || null,
          username: u.name || null,
          is_terminated: true,
        }
      })
    })
    // Fallback: tên từ pool assignment của task
    ;(taskRecord?.assignments || []).forEach((a) => {
      const uid = a.user ?? a.user_id
      if (uid == null || map[uid]) return
      map[uid] = {
        id: uid,
        full_name: a.user_name || null,
        username: a.user_name || null,
        is_terminated: true,
      }
    })
    return map
  }, [users, staffingData, taskRecord])

  const displayUserName = (userId) => {
    const u = usersById[userId]
    return u?.full_name || u?.username || `#${userId}`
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
    ;(taskRecord?.assignments || []).forEach((a) => {
      if (!removed.has(a.user)) ids.add(a.user)
    })
    checked.forEach((_, uid) => {
      if (!removed.has(Number(uid))) ids.add(Number(uid))
    })
    ;(staffingData?.days || []).forEach((d) => {
      ;(d.user_ids || []).forEach((id) => {
        if (!removed.has(id)) ids.add(id)
      })
    })
    return Array.from(ids).sort((a, b) => a - b)
  }, [taskRecord, checked, staffingData, extraUserIds, removedUserIds])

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
    message.success('Đã sao chép từ ngày trước sang các ngày liền kề')
  }

  const handleSave = async () => {
    if (!taskId || !dateColumns.length) return
    setSaving(true)
    try {
      const days = gridToDaysPayload(dateColumns, rowUserIds, checked)
        .filter((day) => (day.user_ids || []).length > 0)
      await bulkUpdateTaskDailyStaffing(taskId, {
        // Replace toàn bộ lịch của task để không giữ sót ngày cũ đã bỏ tick.
        replace_range: true,
        days,
        personnel_ids: rowUserIds,
      })
      message.success('Đã lưu phân công nhân sự')
      setRemovedUserIds([])
      setExtraUserIds([])
      await loadStaffing()
      onSaved?.()
    } catch {
      message.error('Không lưu được phân công')
    } finally {
      setSaving(false)
    }
  }

  const dailyTotals = useMemo(() => {
    const totals = {}
    dateColumns.forEach((d) => {
      totals[d] = rowUserIds.filter((uid) => checked.get(uid)?.has(d)).length
    })
    return totals
  }, [dateColumns, rowUserIds, checked])

  const summaryLabel = formatStaffingHeadcountLabel(staffingData?.staffing_summary)

  const addableUsers = (users || []).filter(
    (u) => isTaskEmployee(u) && !rowUserIds.includes(u.id),
  )

  if (!taskNode) {
    return (
      <div className="staffing-grid-empty">
        Chọn một công việc ở cây bên trái để lập phân công theo ngày.
      </div>
    )
  }

  if (!dateColumns.length) {
    return (
      <Alert
        type="warning"
        showIcon
        message="Công việc chưa có ngày bắt đầu / kết thúc"
        description="Thiết lập Start và Finish trên Workspace trước khi lập lịch nhân sự."
      />
    )
  }

  // ─── Mobile layout ────────────────────────────────────────────
  if (isMobile) {
    return (
      <div className="staffing-mobile-grid">
        <div className="staffing-grid-header">
          <div>
            <div className="staffing-grid-title">{taskNode.name}</div>
            <div className="staffing-grid-meta">
              {dayjs(startDate).format('DD/MM/YYYY')} — {dayjs(finishDate).format('DD/MM/YYYY')}
              {summaryLabel ? <span className="staffing-grid-summary"> · NS: {summaryLabel}</span> : null}
            </div>
          </div>
          {canEdit && (
            <Space>
              <Button
                size="small"
                icon={<CopyOutlined />}
                title="Sao chép ngày trước"
                onClick={copyFromPreviousDay}
              />
              <Button
                type="primary"
                size="small"
                icon={<SaveOutlined />}
                loading={saving}
                onClick={handleSave}
              >
                Lưu
              </Button>
            </Space>
          )}
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>
        ) : (
          <>
            {rowUserIds.map((userId) => (
              <div key={userId} className="staffing-mobile-user-row">
                <div className="staffing-mobile-user-name">
                  <span>{displayUserName(userId)}</span>
                  {canEdit && (
                    <Popconfirm
                      title="Xóa nhân sự khỏi công việc?"
                      description="Nhân sự sẽ bị gỡ sau khi bấm Lưu."
                      onConfirm={() => removeUserFromGrid(userId)}
                      okText="Xóa" cancelText="Hủy"
                    >
                      <Button type="text" danger size="small" icon={<DeleteOutlined />} />
                    </Popconfirm>
                  )}
                </div>
                <div className="staffing-mobile-dates-scroll">
                  {dateColumns.map((d) => {
                    const active = checked.get(userId)?.has(d) || false
                    return (
                      <button
                        key={d}
                        className={`staffing-date-chip${active ? ' active' : ''}`}
                        onClick={() => toggleCell(userId, d)}
                        disabled={!canEdit}
                        aria-label={`${displayUserName(userId)} ${d}`}
                        type="button"
                      >
                        <span className="staffing-date-chip-day">{fmtDayHeader(d)}</span>
                        <span className="staffing-date-chip-mark">{active ? '✓' : '—'}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}

            <div className="staffing-mobile-user-row staffing-mobile-totals-row">
              <div className="staffing-mobile-user-name"><strong>Tổng</strong></div>
              <div className="staffing-mobile-dates-scroll">
                {dateColumns.map((d) => (
                  <span
                    key={d}
                    className={`staffing-date-chip total${(dailyTotals[d] || 0) > 0 ? ' has-staff' : ''}`}
                  >
                    <span className="staffing-date-chip-day">{fmtDayHeader(d)}</span>
                    <span className="staffing-date-chip-mark">{dailyTotals[d] || 0}</span>
                  </span>
                ))}
              </div>
            </div>

            {canEdit && (
              <div className="staffing-mobile-add-user">
                <Select
                  showSearch
                  allowClear
                  placeholder="+ Thêm nhân sự"
                  optionFilterProp="label"
                  options={addableUsers.map((u) => ({
                    value: u.id,
                    label: u.full_name || u.username,
                  }))}
                  onChange={(id) => {
                    if (id && !extraUserIds.includes(id) && !rowUserIds.includes(id)) {
                      setExtraUserIds((prev) => [...prev, id])
                    }
                  }}
                />
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  // ─── Desktop layout ────────────────────────────────────────
  const columns = [
    {
      title: 'Nhân sự',
      dataIndex: 'userId',
      key: 'user',
      fixed: 'left',
      width: 160,
      render: (userId) => displayUserName(userId),
    },
    ...dateColumns.map((d) => ({
      title: fmtDayHeader(d),
      key: d,
      width: 52,
      align: 'center',
      render: (_, row) => (
        <Checkbox
          checked={checked.get(row.userId)?.has(d) || false}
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
          width: 48,
          align: 'center',
          render: (_, row) => (
            <Popconfirm
              title="Xóa nhân sự khỏi công việc?"
              description="Nhân sự sẽ bị gỡ khỏi Workspace sau khi bấm Lưu."
              onConfirm={() => removeUserFromGrid(row.userId)}
              okText="Xóa"
              cancelText="Hủy"
            >
              <Button
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
                aria-label="Xóa nhân sự"
              />
            </Popconfirm>
          ),
        }]
      : []),
  ]

  const dataSource = rowUserIds.map((userId) => ({ key: userId, userId }))

  return (
    <div className="staffing-task-grid">
      <div className="staffing-grid-header">
        <div>
          <div className="staffing-grid-title">{taskNode.name}</div>
          <div className="staffing-grid-meta">
            {dayjs(startDate).format('DD/MM/YYYY')} — {dayjs(finishDate).format('DD/MM/YYYY')}
            {summaryLabel ? (
              <span className="staffing-grid-summary"> · NS: {summaryLabel}</span>
            ) : null}
          </div>
        </div>
        <Space wrap>
          {canEdit && (
            <>
              <Button size="small" icon={<CopyOutlined />} onClick={copyFromPreviousDay}>
                Sao chép ngày trước
              </Button>
              <Button
                type="primary"
                size="small"
                icon={<SaveOutlined />}
                loading={saving}
                onClick={handleSave}
              >
                Lưu
              </Button>
            </>
          )}
        </Space>
      </div>

      {loading ? (
        <div className="staffing-grid-loading">
          <Spin />
        </div>
      ) : (
        <>
          <Table
            className="staffing-grid-table"
            size="small"
            bordered
            pagination={false}
            scroll={{ x: 160 + dateColumns.length * 52 + (canEdit ? 48 : 0) }}
            columns={columns}
            dataSource={dataSource}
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
                </Table.Summary.Row>
              </Table.Summary>
            )}
          />
          {canEdit && (
            <div className="staffing-add-user">
              <Select
                showSearch
                allowClear
                placeholder="Thêm nhân sự vào lưới"
                style={{ width: 280 }}
                optionFilterProp="label"
                options={addableUsers.map((u) => ({
                  value: u.id,
                  label: u.full_name || u.username,
                }))}
                onChange={(id) => {
                  if (id && !extraUserIds.includes(id) && !rowUserIds.includes(id)) {
                    setExtraUserIds((prev) => [...prev, id])
                  }
                }}
              />
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default StaffingTaskGrid
