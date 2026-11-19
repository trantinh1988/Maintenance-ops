import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert, Button, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Spin,
  Table, TimePicker, Tooltip, message,
} from 'antd'
import {
  AimOutlined, ClockCircleOutlined, CopyOutlined, DeleteOutlined, SaveOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../utils/api'
import { confirmStaffingRemoval } from '../../../components/staffingReason/askStaffingRemovalReason'
import { nameLookup } from '../../../components/staffingReason/staffingRemovalModel'
import { isEmployeeProfile } from '../../../utils/rolePermissions'
import {
  bulkUpdateTaskDailyStaffing,
  fetchProjectTask,
  fetchTaskDailyStaffing,
  patchProjectTaskOvertime,
} from '../api/projectApi'
import { formatStaffingHeadcountLabel } from './staffingUtils'
import {
  daysToCheckedMap,
  enumerateTaskDates,
  getCellShift,
  gridToDaysPayload,
  nextShiftInCycle,
  SHIFT_LABEL_SHORT,
  weightFromShift,
} from '../../assignments/staffingUtils'
import {
  buildOtClearedNotePayload,
  buildOvertimeNotePayload,
  formatOtPreviewLabel,
  hasKhoanOvertimeNote,
  isOffDayDate,
  mergeOvertimeDates,
  normalizeDateList,
  OVERNIGHT_RANGE_HINT,
  previewOtHours,
  toTimeRangeValue,
  removeOvertimeDates,
} from '../../../utils/sundayOvertimeUtils'
import '../../assignments/components/assignmentDailyStaffing.css'
import useOtGrid from '../../../components/otPlan/useOtGrid'
import { useWorkCalendar } from '../../../utils/workCalendar'
import './projectStaffing.css'
import { ConflictTooltip } from './StaffingConflicts'
import {
  dayColClass, DayLabel, dayTitle, ShiftLegend, todayKey, useScrollToToday,
} from '../../assignments/components/staffingGridParts'

/** Hồ sơ nhân viên có mã NV — không lấy tài khoản Quản trị vào lưới phân công. */
const isTaskEmployee = (user) => isEmployeeProfile(user)

const fmtDayHeader = (d) => dayjs(d).format('DD/MM')
const isSundayDate = (d) => dayjs(d).day() === 0

const formatOtBadge = (notes, dateStr) => {
  if (!hasKhoanOvertimeNote(notes, dateStr)) return null
  const raw = notes?.[dateStr]
  const from = String(raw?.time_from || raw?.from || '').slice(0, 5)
  const to = String(raw?.time_to || raw?.to || '').slice(0, 5)
  if (!from || !to) return 'OT'
  return `${from}–${to}`
}

const StaffingTaskGrid = ({ taskNode, taskRecord, users, canEdit, onSaved, isMobile, conflictMap = null, projectId = null }) => {
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [staffingData, setStaffingData] = useState(null)
  /** Map<userId, Map<dateStr, shift>> */
  const [checked, setChecked] = useState(new Map())
  const [extraUserIds, setExtraUserIds] = useState([])
  const [removedUserIds, setRemovedUserIds] = useState([])
  const [overtimeDates, setOvertimeDates] = useState([])
  const [overtimeNotes, setOvertimeNotes] = useState({})
  const [otModalOpen, setOtModalOpen] = useState(false)
  const [otDate, setOtDate] = useState(null)
  const [otSaving, setOtSaving] = useState(false)
  const [otForm] = Form.useForm()

  const taskId = taskNode?.entityId
  const startDate = taskNode?.startDate || taskRecord?.start_date
  const finishDate = taskNode?.finishDate || taskRecord?.due_date
  const dateColumns = useMemo(
    () => enumerateTaskDates(startDate, finishDate),
    [startDate, finishDate],
  )
  const today = useMemo(todayKey, [])
  useWorkCalendar(dateColumns[0]) // tô ngày lễ trên tiêu đề cột
  const { wrapRef, hasToday, scrollToToday } = useScrollToToday(dateColumns, today, !loading)

  const watchRange = Form.useWatch('overtimeTimeRange', otForm)
  const watchBreakMode = Form.useWatch('breakMode', otForm)
  const watchBreakMinutes = Form.useWatch('breakMinutes', otForm)
  const otPreview = useMemo(() => {
    const [from, to] = watchRange || []
    if (!from || !to || !otDate) return null
    return previewOtHours({
      timeFrom: from,
      timeTo: to,
      breakMode: watchBreakMode || 'auto',
      breakMinutes: watchBreakMinutes,
      isOffDay: isOffDayDate(otDate),
    })
  }, [watchRange, watchBreakMode, watchBreakMinutes, otDate])

  const loadStaffing = useCallback(async () => {
    if (!taskId) return
    setLoading(true)
    try {
      const [data, task] = await Promise.all([
        fetchTaskDailyStaffing(taskId),
        fetchProjectTask(taskId).catch(() => null),
      ])
      setStaffingData(data)
      setChecked(daysToCheckedMap(data?.days || [], {
        rangeStart: startDate,
        rangeEnd: finishDate,
      }))
      const notes = task?.overtime_date_notes && typeof task.overtime_date_notes === 'object'
        ? task.overtime_date_notes
        : (taskRecord?.overtime_date_notes && typeof taskRecord.overtime_date_notes === 'object'
          ? taskRecord.overtime_date_notes
          : {})
      setOvertimeNotes(notes)
      setOvertimeDates(normalizeDateList(
        task?.overtime_dates ?? taskRecord?.overtime_dates ?? [],
      ))
    } catch {
      message.error('Không tải được lịch phân công')
    } finally {
      setLoading(false)
    }
  }, [taskId, startDate, finishDate, taskRecord])

  const assignmentKey = useMemo(
    () => (taskRecord?.assignments || []).map((a) => a.user).sort((a, b) => a - b).join(','),
    [taskRecord?.assignments],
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

  const getRowMap = (checkedMap, userId) => {
    const id = Number(userId)
    return checkedMap?.get(id) ?? checkedMap?.get(userId) ?? null
  }

  const removeUserFromGrid = (userId) => {
    setRemovedUserIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]))
    setExtraUserIds((prev) => prev.filter((id) => id !== userId))
    setChecked((prev) => {
      const next = new Map(prev)
      next.delete(userId)
      next.delete(Number(userId))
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

  // Ô Tăng ca theo người × ngày (đặc tả OT mục 6). Bật thì thay ngoài giờ theo tiêu đề ngày (cách cũ).
  const ot = useOtGrid({
    source: projectId && taskId ? { sourceType: 'project', sourceId: projectId, projectTaskId: taskId } : null,
    from: dateColumns[0],
    to: dateColumns[dateColumns.length - 1],
    rowUserIds,
    nameOf: displayUserName,
    shiftLabelOf: (uid, d) => {
      const shift = getCellShift(checked, uid, d)
      return shift ? SHIFT_LABEL_SHORT[shift] : ''
    },
  })
  const canEditOldOt = canEdit && !ot.enabled

  const cycleCell = (userId, dateStr) => {
    if (!canEdit) return
    const id = Number(userId)
    setExtraUserIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
    setChecked((prev) => {
      const next = new Map(prev)
      const row = new Map(getRowMap(next, id) || [])
      const current = row.get(dateStr) || null
      const upcoming = nextShiftInCycle(current)
      if (!upcoming) row.delete(dateStr)
      else row.set(dateStr, upcoming)
      next.delete(userId)
      next.set(id, row)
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
          const shift = getCellShift(next, uid, prevDate)
          if (!shift) return
          if (!next.has(uid)) next.set(uid, new Map())
          next.get(uid).set(curDate, shift)
        })
      }
      return next
    })
    message.success('Đã sao chép ca từ ngày trước sang các ngày liền kề')
  }

  const handleSave = async () => {
    if (!taskId || !dateColumns.length) return
    setSaving(true)
    try {
      const days = gridToDaysPayload(dateColumns, rowUserIds, checked)
        .filter((day) => (day.assignments || []).length > 0)
      // Người bị rút khỏi lưới (từ hôm nay) → hỏi nguyên nhân, gửi kèm tin Telegram
      const reasonHeaders = await confirmStaffingRemoval({
        loadBefore: async () => (await fetchTaskDailyStaffing(taskId))?.days,
        afterDays: days,
        nameOf: nameLookup(Object.values(usersById)),
      })
      if (reasonHeaders === null) return
      await bulkUpdateTaskDailyStaffing(taskId, {
        replace_range: true,
        days,
        personnel_ids: rowUserIds,
      }, { headers: reasonHeaders })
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

  const openOtModal = (dateStr) => {
    if (!canEdit) return
    setOtDate(dateStr)
    const raw = overtimeNotes?.[dateStr]
    const hasKhoan = hasKhoanOvertimeNote(overtimeNotes, dateStr)
    otForm.setFieldsValue({
      overtimeTimeRange: hasKhoan
        ? (toTimeRangeValue(raw.time_from || raw.from, raw.time_to || raw.to)
          || [dayjs('17:00', 'HH:mm'), dayjs('20:00', 'HH:mm')])
        : [dayjs('17:00', 'HH:mm'), dayjs('20:00', 'HH:mm')],
      breakMode: hasKhoan ? (raw.break_mode || 'auto') : (isOffDayDate(dateStr) ? 'auto' : 'none'),
      breakMinutes: hasKhoan ? (parseInt(raw.break_minutes, 10) || 0) : 0,
      note: hasKhoan ? (raw.note || '') : '',
    })
    setOtModalOpen(true)
  }

  const closeOtModal = () => {
    setOtModalOpen(false)
    setOtDate(null)
    otForm.resetFields()
  }

  const syncOtMonth = async (dateStr) => {
    const d = dayjs(dateStr)
    if (!d.isValid()) return
    try {
      await api.post('/hr/overtime/sync/', { year: d.year(), month: d.month() + 1 })
    } catch {
      // Không chặn lưu OT nếu sync thất bại — user có thể sync tay trên tab OT
    }
  }

  const handleSaveOt = async () => {
    if (!taskId || !otDate) return
    try {
      const values = await otForm.validateFields()
      const [from, to] = values.overtimeTimeRange || []
      const notePayload = buildOvertimeNotePayload({
        timeFrom: from.format('HH:mm'),
        timeTo: to.format('HH:mm'),
        note: values.note || '',
        breakMode: values.breakMode || 'auto',
        breakMinutes: values.breakMinutes,
      })
      const nextNotes = { ...overtimeNotes, [otDate]: notePayload }
      const nextDates = mergeOvertimeDates(overtimeDates, [otDate])
      setOtSaving(true)
      await patchProjectTaskOvertime(taskId, {
        overtime_dates: nextDates,
        overtime_date_notes: nextNotes,
      })
      setOvertimeNotes(nextNotes)
      setOvertimeDates(nextDates)
      await syncOtMonth(otDate)
      message.success(`Đã gắn ngoài giờ ${from.format('HH:mm')}–${to.format('HH:mm')} cho ${fmtDayHeader(otDate)}`)
      closeOtModal()
      onSaved?.()
    } catch (e) {
      if (e?.errorFields) return
      message.error(e?.response?.data?.detail || 'Không lưu được ngoài giờ')
    } finally {
      setOtSaving(false)
    }
  }

  const handleClearOt = async () => {
    if (!taskId || !otDate) return
    setOtSaving(true)
    try {
      const nextNotes = { ...overtimeNotes, [otDate]: buildOtClearedNotePayload() }
      const nextDates = removeOvertimeDates(overtimeDates, [otDate])
      await patchProjectTaskOvertime(taskId, {
        overtime_dates: nextDates,
        overtime_date_notes: nextNotes,
      })
      setOvertimeNotes(nextNotes)
      setOvertimeDates(nextDates)
      await syncOtMonth(otDate)
      message.success(`Đã gỡ ngoài giờ ngày ${fmtDayHeader(otDate)}`)
      closeOtModal()
      onSaved?.()
    } catch (e) {
      message.error(e?.response?.data?.detail || 'Không gỡ được ngoài giờ')
    } finally {
      setOtSaving(false)
    }
  }

  const dailyTotals = useMemo(() => {
    const totals = {}
    dateColumns.forEach((d) => {
      let headcount = 0
      let personDays = 0
      rowUserIds.forEach((uid) => {
        const shift = getCellShift(checked, uid, d)
        if (!shift) return
        headcount += 1
        personDays += weightFromShift(shift)
      })
      totals[d] = { headcount, personDays: Math.round(personDays * 100) / 100 }
    })
    return totals
  }, [dateColumns, rowUserIds, checked])

  const summaryLabel = formatStaffingHeadcountLabel(staffingData?.staffing_summary)
  const totalPersonDays = staffingData?.staffing_summary?.total_person_days

  const addableUsers = (users || []).filter(
    (u) => isTaskEmployee(u) && !rowUserIds.includes(u.id),
  )

  const renderDateTitle = (d) => {
    const otLabel = formatOtBadge(overtimeNotes, d)
    const sunday = isSundayDate(d)
    const otHint = canEditOldOt
      ? (otLabel ? `Ngoài giờ: ${otLabel} — bấm để sửa` : 'Bấm để gắn ngoài giờ ngày này')
      : (otLabel ? `Ngoài giờ: ${otLabel}` : undefined)
    const title = [dayTitle(d, today), otHint].filter(Boolean).join(' · ') || undefined
    return (
      <Tooltip title={title}>
        <button
          type="button"
          className={`staffing-date-ot-header${otLabel ? ' is-ot' : ''}${sunday ? ' is-sunday' : ''}`}
          onClick={() => openOtModal(d)}
          disabled={!canEditOldOt && !otLabel}
        >
          <DayLabel date={d} />
          {otLabel ? (
            <span className="staffing-date-ot-badge">
              <ClockCircleOutlined /> OT
            </span>
          ) : canEditOldOt ? (
            <span className="staffing-date-ot-hint">
              <ClockCircleOutlined />
            </span>
          ) : null}
        </button>
      </Tooltip>
    )
  }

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
        description="Thiết lập ngày bắt đầu và kết thúc trên Bảng tiến độ trước khi lập lịch nhân sự."
      />
    )
  }

  const renderShiftButton = (userId, d) => {
    const shift = getCellShift(checked, userId, d)
    const label = shift ? SHIFT_LABEL_SHORT[shift] : '·'
    const sunday = isSundayDate(d)
    // Trùng lịch theo dữ liệu đã lưu; chỉ đánh dấu khi ô vẫn đang có ca
    const clashes = shift ? conflictMap?.get(`${userId}|${d}`) : null
    const button = (
      <button
        type="button"
        className={`assignment-shift-cell assignment-shift-cell--${shift || 'empty'}${sunday ? ' assignment-shift-cell--sunday' : ''}${clashes ? ' assignment-shift-cell--conflict' : ''}`}
        title={!clashes ? dayTitle(d, today) : undefined}
        disabled={!canEdit}
        onClick={() => cycleCell(userId, d)}
        aria-label={`${displayUserName(userId)} ${d}${sunday ? ' Chủ nhật' : ''}${clashes ? ' trùng lịch' : ''}`}
      >
        {label}
      </button>
    )
    const cellEl = clashes ? <Tooltip title={<ConflictTooltip others={clashes} />}>{button}</Tooltip> : button
    return ot.wrapCell(userId, d, shift, cellEl)
  }

  const otModal = (
    <Modal
      title={otDate ? `Ngoài giờ — ${dayjs(otDate).format('DD/MM/YYYY')}` : 'Ngoài giờ'}
      open={otModalOpen}
      onCancel={closeOtModal}
      onOk={handleSaveOt}
      okText="Lưu OT"
      cancelText="Hủy"
      confirmLoading={otSaving}
      destroyOnClose
      width={480}
      footer={(_, { OkBtn, CancelBtn }) => (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <div>
            {hasKhoanOvertimeNote(overtimeNotes, otDate) ? (
              <Button danger onClick={handleClearOt} loading={otSaving}>
                Gỡ OT ngày này
              </Button>
            ) : null}
          </div>
          <Space>
            <CancelBtn />
            <OkBtn />
          </Space>
        </div>
      )}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message="Áp dụng cho mọi NV đã gắn N/S/C ngày này (phòng Kỹ thuật)."
        description="Lưu sẽ cập nhật công việc dự án và đồng bộ tab Ngoài giờ."
      />
      <Form form={otForm} layout="vertical">
        <Form.Item
          label="Khoản thời gian ngoài giờ"
          name="overtimeTimeRange"
          rules={[{ required: true, message: 'Chọn khoảng thời gian OT' }]}
          extra={OVERNIGHT_RANGE_HINT}
        >
          <TimePicker.RangePicker order={false} format="HH:mm" minuteStep={15} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item label="Cách trừ nghỉ" name="breakMode" initialValue="none">
          <Select
            options={[
              { value: 'auto', label: 'Tự động (ngày nghỉ dài / full ca)' },
              { value: 'manual', label: 'Nhập tay số phút nghỉ' },
              { value: 'none', label: 'Không trừ nghỉ' },
            ]}
          />
        </Form.Item>
        {watchBreakMode === 'manual' ? (
          <Form.Item label="Phút nghỉ" name="breakMinutes" initialValue={0}>
            <InputNumber min={0} max={24 * 60} step={15} style={{ width: '100%' }} addonAfter="phút" />
          </Form.Item>
        ) : null}
        <Form.Item label="Ghi chú" name="note">
          <Input.TextArea rows={2} maxLength={500} showCount placeholder="VD: Thi công ngoài giờ" />
        </Form.Item>
        {otPreview ? (
          <Alert
            type="success"
            showIcon
            message={formatOtPreviewLabel(otPreview, { prefix: 'Số giờ OT', fractionDigits: 1 })}
          />
        ) : null}
      </Form>
    </Modal>
  )

  // ─── Mobile layout (synced date scroll) ─────────────────────
  if (isMobile) {
    return (
      <div className="staffing-mobile-grid" ref={wrapRef}>
        <div className="staffing-grid-header">
          <div>
            <div className="staffing-grid-title">{taskNode.name}</div>
            <div className="staffing-grid-meta">
              {dayjs(startDate).format('DD/MM/YYYY')} — {dayjs(finishDate).format('DD/MM/YYYY')}
              {summaryLabel ? <span className="staffing-grid-summary"> · NS: {summaryLabel}</span> : null}
              {totalPersonDays != null ? (
                <span className="staffing-grid-summary"> · NC: {totalPersonDays}</span>
              ) : null}
            </div>
            <div className="staffing-grid-meta" style={{ marginTop: 2 }}>
              {ot.enabled
                ? 'Chạm ô: N/S/C · Giữ ngón tay trên ô: Tăng ca · Vuốt ngang để xem ngày'
                : 'Chạm ô: N/S/C · Chạm OT: gắn ngoài giờ · Vuốt ngang để xem ngày'}
            </div>
          </div>
          {(canEdit || hasToday) && (
            <Space>
              {hasToday && dateColumns.length > 1 && (
                <Button size="small" icon={<AimOutlined />} onClick={() => scrollToToday()} aria-label="Tới hôm nay" />
              )}
              {canEdit && (
                <>
                  <Button size="small" icon={<CopyOutlined />} onClick={copyFromPreviousDay} aria-label="Sao chép ngày trước" />
                  {ot.toolbar}
                  <Button type="primary" size="small" icon={<SaveOutlined />} loading={saving} onClick={handleSave}>
                    Lưu
                  </Button>
                </>
              )}
            </Space>
          )}
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>
        ) : (
          <>
            <div className="staffing-mobile-synced">
              <div className="staffing-mobile-synced__names">
                <div className="staffing-mobile-synced__name-cell staffing-mobile-synced__name-cell--ot">
                  OT / Ngày
                </div>
                {rowUserIds.map((userId) => (
                  <div key={userId} className="staffing-mobile-synced__name-cell">
                    <span>{displayUserName(userId)}</span>
                    {canEdit && (
                      <Popconfirm
                        title="Xóa nhân sự khỏi công việc?"
                        onConfirm={() => removeUserFromGrid(userId)}
                        okText="Xóa"
                        cancelText="Hủy"
                      >
                        <Button type="text" danger size="small" icon={<DeleteOutlined />} aria-label="Xóa nhân sự" />
                      </Popconfirm>
                    )}
                  </div>
                ))}
                <div className="staffing-mobile-synced__name-cell staffing-mobile-synced__name-cell--total">
                  <strong>Người / công</strong>
                </div>
              </div>
              <div className="staffing-mobile-synced__scroll">
                <div
                  className="staffing-mobile-synced__dates-inner"
                  style={{ minWidth: Math.max(dateColumns.length * 56, 200) }}
                >
                  <div className="staffing-mobile-synced__ot-row">
                    {dateColumns.map((d) => {
                      const sunday = isSundayDate(d)
                      const isToday = d === today
                      return (
                        <button
                          key={d}
                          type="button"
                          className={`staffing-date-ot-chip${formatOtBadge(overtimeNotes, d) ? ' is-ot' : ''}${sunday ? ' is-sunday' : ''}${isToday ? ' is-today assignment-col-today-anchor' : ''}`}
                          title={dayTitle(d, today)}
                          onClick={() => openOtModal(d)}
                          disabled={!canEditOldOt && !formatOtBadge(overtimeNotes, d)}
                        >
                          <DayLabel date={d} />
                          <span>{formatOtBadge(overtimeNotes, d) || (canEditOldOt ? 'OT+' : '')}</span>
                        </button>
                      )
                    })}
                  </div>
                  {rowUserIds.map((userId) => (
                    <div key={userId} className="staffing-mobile-synced__shift-row">
                      {dateColumns.map((d) => (
                        <div key={d} className={`staffing-date-chip staffing-date-chip--shift${isSundayDate(d) ? ' is-sunday' : ''}${d === today ? ' is-today' : ''}`}>
                          {renderShiftButton(userId, d)}
                        </div>
                      ))}
                    </div>
                  ))}
                  <div className="staffing-mobile-synced__shift-row staffing-mobile-synced__totals-row">
                    {dateColumns.map((d) => (
                      <span
                        key={d}
                        className={`staffing-date-chip total${(dailyTotals[d]?.headcount || 0) > 0 ? ' has-staff' : ''}${isSundayDate(d) ? ' is-sunday' : ''}${d === today ? ' is-today' : ''}`}
                        title={dayTitle(d, today)}
                      >
                        <span className="staffing-date-chip-mark">
                          {dailyTotals[d]?.headcount || 0}/{dailyTotals[d]?.personDays || 0}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {canEdit && (
              <div className="staffing-mobile-add-user">
                <Select
                  showSearch
                  value={null}
                  placeholder="+ Thêm nhân sự"
                  optionFilterProp="label"
                  options={addableUsers.map((u) => ({
                    value: u.id,
                    label: u.full_name || u.username,
                  }))}
                  onChange={(id) => {
                    if (id && !extraUserIds.includes(id) && !rowUserIds.includes(id)) {
                      setExtraUserIds((prev) => [...prev, id])
                      setChecked((prev) => {
                        const next = new Map(prev)
                        next.set(Number(id), new Map())
                        return next
                      })
                    }
                  }}
                />
              </div>
            )}
            <ShiftLegend canEdit={canEdit} extra={ot.legend} />
          </>
        )}
        {otModal}
        {ot.modals}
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
      className: 'assignment-col-name',
      render: (userId) => displayUserName(userId),
    },
    ...dateColumns.map((d) => {
      const colClass = dayColClass(d, today)
      return {
        title: renderDateTitle(d),
        key: d,
        width: hasKhoanOvertimeNote(overtimeNotes, d) ? 56 : 48,
        align: 'center',
        onHeaderCell: () => (colClass ? { className: colClass } : {}),
        onCell: () => (colClass ? { className: colClass } : {}),
        render: (_, row) => renderShiftButton(row.userId, d),
      }
    }),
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
              description="Nhân sự sẽ bị gỡ khỏi bảng tiến độ sau khi bấm Lưu."
              onConfirm={() => removeUserFromGrid(row.userId)}
              okText="Xóa"
              cancelText="Hủy"
            >
              <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xóa nhân sự" />
            </Popconfirm>
          ),
        }]
      : []),
  ]

  const dataSource = rowUserIds.map((userId) => ({ key: userId, userId }))

  return (
    <div className="staffing-task-grid" ref={wrapRef}>
      <div className="staffing-grid-header">
        <div>
          <div className="staffing-grid-title">{taskNode.name}</div>
          <div className="staffing-grid-meta">
            {dayjs(startDate).format('DD/MM/YYYY')} — {dayjs(finishDate).format('DD/MM/YYYY')}
            {summaryLabel ? (
              <span className="staffing-grid-summary"> · NS: {summaryLabel}</span>
            ) : null}
            {totalPersonDays != null ? (
              <span className="staffing-grid-summary"> · NC: {totalPersonDays}</span>
            ) : null}
            {canEditOldOt ? <span className="staffing-grid-hint"> · Bấm tiêu đề ngày để gắn ngoài giờ (OT)</span> : null}
          </div>
        </div>
        <Space wrap>
          {hasToday && dateColumns.length > 1 && (
            <Button size="small" icon={<AimOutlined />} onClick={() => scrollToToday()}>
              Hôm nay
            </Button>
          )}
          {canEdit && (
            <>
              <Button size="small" icon={<CopyOutlined />} onClick={copyFromPreviousDay}>
                Sao chép ngày trước
              </Button>
              {ot.toolbar}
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
            className="staffing-grid-table assignment-daily-staffing-table"
            size="small"
            bordered
            pagination={false}
            scroll={{ x: 160 + dateColumns.length * 52 + (canEdit ? 48 : 0) }}
            columns={columns}
            dataSource={dataSource}
            summary={() => (
              <Table.Summary fixed>
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0} className="assignment-col-name">
                    <span className="assignment-staffing-total-label" title="Số người / số ngày công trong ngày">
                      Người / công
                    </span>
                  </Table.Summary.Cell>
                  {dateColumns.map((d, i) => {
                    const headcount = dailyTotals[d]?.headcount || 0
                    return (
                      <Table.Summary.Cell
                        key={d}
                        index={i + 1}
                        align="center"
                        className={dayColClass(d, today)}
                      >
                        <span className={`assignment-staffing-total${headcount ? '' : ' is-zero'}`} title={dayTitle(d, today)}>
                          {headcount}
                          <span className="assignment-staffing-total__days">/{dailyTotals[d]?.personDays || 0}</span>
                        </span>
                      </Table.Summary.Cell>
                    )
                  })}
                  {canEdit ? <Table.Summary.Cell index={dateColumns.length + 1} /> : null}
                </Table.Summary.Row>
              </Table.Summary>
            )}
          />
          <div className="assignment-daily-staffing-footer">
            {canEdit && (
              <Select
                showSearch
                value={null}
                placeholder="+ Thêm nhân sự vào lưới"
                className="assignment-daily-staffing-add"
                optionFilterProp="label"
                options={addableUsers.map((u) => ({
                  value: u.id,
                  label: u.full_name || u.username,
                }))}
                onChange={(id) => {
                  if (id && !extraUserIds.includes(id) && !rowUserIds.includes(id)) {
                    setExtraUserIds((prev) => [...prev, id])
                    setChecked((prev) => {
                      const next = new Map(prev)
                      next.set(Number(id), new Map())
                      return next
                    })
                  }
                }}
              />
            )}
            <ShiftLegend
              canEdit={canEdit}
              extra={ot.enabled ? ot.legend : (
                <span className="assignment-staffing-legend__item">
                  <span className="staffing-date-ot-badge"><ClockCircleOutlined /> OT</span>
                  Ngày có ngoài giờ
                </span>
              )}
            />
          </div>
        </>
      )}
      {otModal}
      {ot.modals}
    </div>
  )
}

export default StaffingTaskGrid
