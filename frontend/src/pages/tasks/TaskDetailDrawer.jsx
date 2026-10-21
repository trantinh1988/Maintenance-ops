import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  Checkbox,
  DatePicker,
  Drawer,
  Empty,
  Image,
  Input,
  Modal,
  Select,
  Space,
  Tag,
  Upload,
  message,
} from 'antd'
import { Link } from 'react-router-dom'
import { CameraOutlined, DeleteOutlined, DownloadOutlined, SwapOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import useIsMobile from '../../hooks/useIsMobile'
import {
  deleteWorkPhoto,
  fetchDailyNotes,
  fetchWorkPhotoBlob,
  fetchWorkPhotos,
  handoverStaffTask,
  markWorkDay,
  saveDailyNote,
  updateStaffTaskStatus,
  uploadWorkPhoto,
} from './api'
import { PHOTO_PHASES, PROJECT_STATUS_ACTIONS, ROLE_LABELS, SOURCE_META, displayStatus } from './constants'

const STATUS_ACTIONS = [
  { value: 'assigned', label: 'Chờ thực hiện' },
  { value: 'in_progress', label: 'Đang làm' },
  { value: 'done', label: 'Hoàn thành' },
]

function focusDay(task, dayKey) {
  if (!task) return ''
  const today = dayjs().format('YYYY-MM-DD')
  if (dayKey === 'today') return today
  if (/^\d{4}-\d{2}-\d{2}$/.test(dayKey || '')) return dayKey
  const days = [...new Set([
    ...(task.work_dates || []),
    ...Object.keys(task.executors_by_date || {}),
  ])].filter(Boolean).sort()
  if (dayKey === 'later') {
    const horizon = dayjs().add(14, 'day').format('YYYY-MM-DD')
    return days.find((day) => day > horizon) || days[days.length - 1] || ''
  }
  if (dayKey === 'unstaffed') return ''
  if (dayKey === 'overdue' || dayKey === 'past') {
    return [...days].reverse().find((day) => day < today) || days[0] || ''
  }
  if (days.includes(today)) return today
  return days.find((day) => day >= today) || days[days.length - 1] || ''
}

function formatRange(task, dayKey) {
  if (dayKey === 'unstaffed') {
    const start = task.start_at ? dayjs(task.start_at) : null
    const due = task.due_at ? dayjs(task.due_at) : null
    const span = start && due
      ? `${start.format('DD/MM/YYYY')} → ${due.format('DD/MM/YYYY')}`
      : due
        ? `đến ${due.format('DD/MM/YYYY')}`
        : ''
    return span
      ? `Trong hạn ${span}. Tuần này chưa phân công theo ngày.`
      : 'Tuần này chưa phân công theo ngày.'
  }
  const focus = focusDay(task, dayKey)
  if (focus) return `Ngày phân công: ${dayjs(focus).format('DD/MM/YYYY')}`
  const dates = [...(task.work_dates || [])].filter(Boolean).sort()
  if (dates.length) {
    const shown = dates.slice(0, 8).map((day) => dayjs(day).format('DD/MM'))
    const extra = dates.length - shown.length
    const label = extra > 0 ? `${shown.join(', ')} +${extra}` : shown.join(', ')
    return `Ngày phân công: ${label}`
  }
  const start = task.start_at ? dayjs(task.start_at) : null
  const due = task.due_at ? dayjs(task.due_at) : null
  if (start && due) return `${start.format('DD/MM/YYYY HH:mm')} → ${due.format('DD/MM/YYYY HH:mm')}`
  if (start) return start.format('DD/MM/YYYY HH:mm')
  if (due) return `Hạn ${due.format('DD/MM/YYYY HH:mm')}`
  return 'Chưa xếp ngày'
}

function ExecutorByDay({ task, dayKey }) {
  if (dayKey === 'unstaffed') {
    return <div>Người thực hiện: Chưa phân công theo ngày trong tuần này</div>
  }
  const byDate = task.executors_by_date || {}
  const focus = focusDay(task, dayKey)
  const days = focus ? (byDate[focus] ? [focus] : []) : Object.keys(byDate).sort()
  if (focus && !days.length) {
    return <div>Người thực hiện {dayjs(focus).format('DD/MM/YYYY')}: Chưa phân công theo ngày</div>
  }
  if (!days.length) return <div>Người thực hiện: Chưa phân công theo ngày</div>
  return (
    <div>
      {days.map((day) => (
        <div key={day}>
          Người thực hiện {dayjs(day).format('DD/MM/YYYY')}: {(byDate[day] || []).join(', ')}
        </div>
      ))}
    </div>
  )
}

const PHOTO_BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='

function photoStamp(photo) {
  const raw = photo?.created_at || photo?.taken_at
  if (!raw) return ''
  const at = dayjs(raw)
  return at.isValid() ? at.format('DD/MM/YYYY - HH:mm:ss') : ''
}

function phaseLabel(photo) {
  return PHOTO_PHASES.find((item) => item.value === photo?.phase)?.label || photo?.phase || ''
}

function PhotoTile({ photo, onOpen, onDelete }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let url = ''
    let alive = true
    fetchWorkPhotoBlob(photo.id, 'thumb')
      .then((next) => {
        url = next
        if (alive) setSrc(next)
        else URL.revokeObjectURL(next)
      })
      .catch(() => {})
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [photo.id])

  return (
    <figure className="task-photo-tile">
      {src ? <img src={src} alt={photo.caption || 'Ảnh hiện trường'} onClick={() => onOpen(photo)} /> : <div style={{ height: 110 }} />}
      <figcaption>
        {photoStamp(photo) ? <div>{photoStamp(photo)}</div> : null}
        <div>{PHOTO_PHASES.find((item) => item.value === photo.phase)?.label || photo.phase}</div>
        <div>{photo.uploaded_by_name || '—'}</div>
        {photo.caption ? <div>{photo.caption}</div> : null}
        {onDelete ? (
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => onDelete(photo)} />
        ) : null}
      </figcaption>
    </figure>
  )
}

export default function TaskDetailDrawer({
  task,
  open,
  dayKey,
  onClose,
  assignees,
  currentUserId,
  viewerOwns = false,
  canEdit,
  onChanged,
}) {
  const isMobile = useIsMobile()
  const [saving, setSaving] = useState(false)
  const [savedNotes, setSavedNotes] = useState({})
  const [doneDays, setDoneDays] = useState({})
  const [drafts, setDrafts] = useState({})
  const [pendingStatus, setPendingStatus] = useState('')
  const [handoverOpen, setHandoverOpen] = useState(false)
  const [recipientId, setRecipientId] = useState(null)
  const [reason, setReason] = useState('')
  const [handoverNote, setHandoverNote] = useState('')
  const [photos, setPhotos] = useState([])
  const [photoDate, setPhotoDate] = useState(() => dayjs())
  const [phase, setPhase] = useState('during')
  const [caption, setCaption] = useState('')
  const [viewer, setViewer] = useState(null)
  const viewerGen = useRef(0)
  const viewerRef = useRef(null)
  viewerRef.current = viewer

  const focusedDay = focusDay(task, dayKey)
  const scheduleKey = [...(task?.work_dates || [])].join(',')

  const noteDay = photoDate.format('YYYY-MM-DD')
  const note = Object.prototype.hasOwnProperty.call(drafts, noteDay) ? drafts[noteDay] : (savedNotes[noteDay] || '')

  useEffect(() => {
    setHandoverOpen(false)
    setReason('')
    setHandoverNote('')
    setRecipientId(null)
    if (focusedDay) {
      setPhotoDate(dayjs(focusedDay))
      return
    }
    const dates = scheduleKey ? scheduleKey.split(',') : []
    if (!dates.length) return
    const today = dayjs().format('YYYY-MM-DD')
    const next = dates.includes(today) ? today : (dates.find((day) => day >= today) || dates[dates.length - 1])
    setPhotoDate(dayjs(next))
  }, [focusedDay, scheduleKey, task?.id, task?.progress_note])

  useEffect(() => {
    if (!open || !task) return undefined
    let alive = true
    fetchWorkPhotos(task.source_type, task.source_id)
      .then((rows) => {
        if (alive) setPhotos(rows)
      })
      .catch(() => {
        if (alive) setPhotos([])
      })
    return () => {
      alive = false
    }
  }, [open, task])

  useEffect(() => {
    if (!open || !task) return undefined
    let alive = true
    fetchDailyNotes(task.source_type, task.source_id)
      .then((rows) => {
        if (!alive) return
        const next = {}
        const marked = {}
        rows.forEach((row) => {
          const day = String(row.work_date || '').slice(0, 10)
          if (!day) return
          next[day] = row.body || ''
          if (row.done) marked[day] = true
        })
        setSavedNotes(next)
        setDoneDays(marked)
      })
      .catch(() => {
        if (alive) {
          setSavedNotes({})
          setDoneDays({})
        }
      })
    return () => {
      alive = false
    }
  }, [open, task?.id, task?.source_id, task?.source_type])

  useEffect(() => {
    setDrafts({})
  }, [task?.id])

  const grouped = useMemo(() => {
    const map = new Map()
    photos.forEach((photo) => {
      const day = String(photo.work_date || '').slice(0, 10)
      if (!day) return
      const list = map.get(day) || []
      if (!list.some((item) => item.id === photo.id)) list.push(photo)
      map.set(day, list)
    })
    return Array.from(map.entries()).sort((left, right) => left[0].localeCompare(right[0]))
  }, [photos])

  const orderedPhotos = useMemo(
    () => grouped.flatMap(([, items]) => items),
    [grouped],
  )

  const closeViewer = () => {
    viewerGen.current += 1
    setViewer((current) => {
      current?.urls.forEach((url) => {
        if (url) URL.revokeObjectURL(url)
      })
      return null
    })
  }

  useEffect(() => {
    if (!open) closeViewer()
  }, [open])

  useEffect(() => () => {
    viewerGen.current += 1
    viewerRef.current?.urls.forEach((url) => {
      if (url) URL.revokeObjectURL(url)
    })
  }, [])

  if (!task) return null
  const source = SOURCE_META[task.source_type] || { label: task.source_label, color: '#1677ff' }
  const workDates = [...(task.work_dates || [])].filter(Boolean)
  const projectTask = task.source_type === 'project'
  const status = displayStatus(task)
  const statusActions = projectTask ? PROJECT_STATUS_ACTIONS : STATUS_ACTIONS
  const currentStatus = projectTask ? task.source_status : task.status
  const openTask = task.status === 'assigned' || task.status === 'in_progress'
  const canChangeStatus = projectTask
    ? statusActions.some((item) => item.value === task.source_status)
    : openTask || task.status === 'done'
  const executorView = task.viewer_role === 'executor'
  const mine = !executorView && (viewerOwns || Number(task.assignee_id) === Number(currentUserId))
  const canOperate = !executorView && (mine || canEdit)

  const canWriteNote = canOperate && (openTask || canChangeStatus)
  const todayKey = dayjs().format('YYYY-MM-DD')
  const sortedDates = [...workDates].sort()
  const lastWorkDay = sortedDates[sortedDates.length - 1] || ''
  const dayOnSchedule = dayKey === 'unstaffed'
    ? sortedDates.includes(noteDay)
    : (!sortedDates.length || sortedDates.includes(noteDay))
  const canMarkDay = canOperate && openTask && noteDay <= todayKey && dayOnSchedule
  const dayDone = Boolean(doneDays[noteDay])
  const otherDays = [...new Set([...Object.keys(savedNotes), ...Object.keys(doneDays)])]
    .filter((day) => day !== noteDay && (savedNotes[day] || doneDays[day]))
    .sort()

  const applyDayMark = async (done) => {
    if (saving) return
    setSaving(true)
    try {
      const saved = await markWorkDay({
        sourceType: task.source_type,
        sourceId: task.source_id,
        workDate: noteDay,
        done,
      })
      setDoneDays((current) => {
        const next = { ...current }
        if (saved?.done) next[noteDay] = true
        else delete next[noteDay]
        return next
      })
      if (saved?.body !== undefined) {
        setSavedNotes((current) => ({ ...current, [noteDay]: saved.body || '' }))
      }
      if (saved?.task) {
        message.success('Đã xác nhận đã làm ngày này và hoàn thành phiếu')
        onChanged(saved.task)
      } else {
        message.success(done ? 'Đã xác nhận đã làm ngày này' : 'Đã bỏ đánh dấu ngày này')
        onChanged()
      }
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không đánh dấu được ngày này')
    } finally {
      setSaving(false)
    }
  }

  const toggleDayDone = (done) => {
    if (!canMarkDay || saving) return
    const closesTicket = done && !projectTask && lastWorkDay && noteDay === lastWorkDay
    if (!closesTicket) {
      applyDayMark(done)
      return
    }
    Modal.confirm({
      title: 'Hoàn thành phiếu',
      content: 'Đây là ngày làm cuối. Đánh dấu sẽ hoàn thành phiếu.',
      okText: 'Đã làm ngày này',
      cancelText: 'Để sau',
      onOk: () => applyDayMark(true),
    })
  }

  const saveNote = async () => {
    if (!canWriteNote || saving) return
    setSaving(true)
    try {
      const saved = await saveDailyNote({
        sourceType: task.source_type,
        sourceId: task.source_id,
        workDate: noteDay,
        body: note,
      })
      setSavedNotes((current) => ({ ...current, [noteDay]: saved?.body || '' }))
      setDrafts((current) => {
        const next = { ...current }
        delete next[noteDay]
        return next
      })
      message.success('Đã lưu ghi chú ngày này')
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không lưu được ghi chú')
    } finally {
      setSaving(false)
    }
  }

  const reloadPhotos = async () => {
    const rows = await fetchWorkPhotos(task.source_type, task.source_id)
    setPhotos(rows)
  }

  const changeStatus = async (next) => {
    if (!next || next === currentStatus || saving) return
    setSaving(true)
    setPendingStatus(next)
    try {
      await saveDailyNote({
        sourceType: task.source_type,
        sourceId: task.source_id,
        workDate: noteDay,
        body: note,
      })
      setSavedNotes((current) => ({ ...current, [noteDay]: note }))
      const updated = await updateStaffTaskStatus(task.id, { status: next, progress_note: note })
      const label = statusActions.find((item) => item.value === next)?.label || 'trạng thái mới'
      message.success(next === 'done' ? 'Đã xác nhận hoàn thành' : `Đã chuyển sang ${label}`)
      onChanged(updated)
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không cập nhật được trạng thái')
    } finally {
      setSaving(false)
      setPendingStatus('')
    }
  }

  const submitHandover = async () => {
    setSaving(true)
    try {
      await handoverStaffTask(task.id, {
        to_user_id: recipientId,
        reason,
        note: handoverNote,
      })
      message.success('Đã bàn giao việc')
      setHandoverOpen(false)
      onChanged()
      onClose()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không bàn giao được')
    } finally {
      setSaving(false)
    }
  }

  const beforeUpload = async (file) => {
    try {
      await uploadWorkPhoto({
        sourceType: task.source_type,
        sourceId: task.source_id,
        workDate: photoDate.format('YYYY-MM-DD'),
        phase,
        caption,
        file,
      })
      message.success('Đã tải ảnh hiện trường')
      setCaption('')
      await reloadPhotos()
      onChanged()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không tải được ảnh')
    }
    return false
  }

  const removePhoto = async (photo) => {
    try {
      await deleteWorkPhoto(photo.id)
      await reloadPhotos()
      onChanged()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không xóa được ảnh')
    }
  }

  const ensureViewerUrl = async (list, index, gen) => {
    const photo = list[index]
    if (!photo) return
    let url = ''
    try {
      url = await fetchWorkPhotoBlob(photo.id, 'full')
    } catch {
      if (viewerGen.current === gen && viewerRef.current?.index === index) {
        message.error('Không mở được ảnh')
      }
      return
    }
    if (viewerGen.current !== gen) {
      URL.revokeObjectURL(url)
      return
    }
    setViewer((current) => {
      if (!current || current.gen !== gen) {
        URL.revokeObjectURL(url)
        return current
      }
      if (current.urls[index]) {
        URL.revokeObjectURL(url)
        return current
      }
      const urls = current.urls.slice()
      urls[index] = url
      return { ...current, urls }
    })
  }

  const openFull = (photo) => {
    const index = Math.max(0, orderedPhotos.findIndex((item) => item.id === photo.id))
    const gen = viewerGen.current + 1
    viewerGen.current = gen
    setViewer({
      gen,
      index,
      urls: orderedPhotos.map(() => null),
    })
    orderedPhotos.forEach((_, itemIndex) => {
      ensureViewerUrl(orderedPhotos, itemIndex, gen)
    })
  }

  const downloadViewerPhoto = () => {
    const current = viewerRef.current
    if (!current) return
    const url = current.urls[current.index]
    const photo = orderedPhotos[current.index]
    if (!url || !photo) return
    const stamp = dayjs(photo.created_at || photo.taken_at)
    const link = document.createElement('a')
    link.href = url
    link.download = `anh-${stamp.isValid() ? stamp.format('YYYYMMDD-HHmmss') : photo.id}.jpg`
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  const canDelete = (photo) => {
    if (executorView) return false
    if (canEdit) return true
    if (photo.uploaded_by_id !== currentUserId) return false
    return dayjs(photo.created_at).isSame(dayjs(), 'day')
  }

  return (
    <>
      <Drawer
        title={task.title || source.label}
        open={open}
        onClose={onClose}
        width={isMobile ? '100%' : 520}
        destroyOnClose
        className="mnt-form-drawer"
      >
        <Space direction="vertical" size={14} style={{ width: '100%' }}>
          <div>
            <Tag color={source.color}>{source.label}</Tag>
            <Tag color={status.color}>{status.label}</Tag>
            {executorView ? <Tag color="orange">Thực hiện</Tag> : <Tag>{ROLE_LABELS[task.role] || 'Thực hiện'}</Tag>}
          </div>
          {executorView ? (
            <div className="source-task-strip__hint">
              Bạn là người thực hiện. Chỉ xem theo ngày, không đổi trạng thái hay thêm ảnh.
            </div>
          ) : null}
          <div className="task-drawer-meta">
            <div>
              <span>Công trình</span>
              <strong>{task.site_name || 'Chưa có công trình'}</strong>
            </div>
            {task.system_name ? (
              <div>
                <span>Hệ thống</span>
                <strong>{task.system_name}</strong>
              </div>
            ) : null}
            <div>
              <span>Lịch</span>
              <strong>{formatRange(task, dayKey)}</strong>
            </div>
            {task.assignee_name ? (
              <div>
                <span>Người phụ trách</span>
                <strong>{task.assignee_name}</strong>
              </div>
            ) : null}
            <ExecutorByDay task={task} dayKey={dayKey} />
            {task.status === 'handed_over' ? (
              <div>
                <span>Bàn giao</span>
                <strong>
                  {task.handed_over_to_name || '—'}
                  {task.handover_reason ? ` — ${task.handover_reason}` : ''}
                </strong>
              </div>
            ) : null}
          </div>
          {task.summary ? <div>{task.summary}</div> : null}
          {task.source_path ? (
            <Link className="task-drawer-link" to={task.source_path}>Mở phiếu {source.label}</Link>
          ) : null}
          {task.status === 'done' && task.source_type === 'incident' ? (
            <div className="source-task-strip__hint">
              Phiếu sự cố đã chuyển sang Hoàn thành.
            </div>
          ) : null}
          {task.status === 'done' && task.source_type !== 'incident' && task.source_open_count === 0 ? (
            <div className="source-task-strip__hint">
              Mọi phần việc trên phiếu đã xong. Cập nhật trạng thái phiếu ở trang nguồn.
            </div>
          ) : null}

          {projectTask ? (
            <div className="source-task-strip__hint">
              Dự án giữ trạng thái riêng. Nghiệm thu và đóng dự án làm trên trang dự án.
            </div>
          ) : null}
          <div>
            <div className="task-photo-day__label">Ghi chú tiến độ · {dayjs(noteDay).format('DD/MM/YYYY')}</div>
            <DatePicker
              value={photoDate}
              onChange={(value) => value && setPhotoDate(value)}
              format="DD/MM/YYYY"
              style={{ marginBottom: 8 }}
              disabledDate={(current) => {
                if (!current || !workDates.length) return false
                return !workDates.includes(current.format('YYYY-MM-DD'))
              }}
            />
            {canWriteNote ? (
              <Space direction="vertical" style={{ width: '100%' }}>
                <Input.TextArea
                  value={note}
                  onChange={(event) => {
                    const value = event.target.value
                    setDrafts((current) => ({ ...current, [noteDay]: value }))
                  }}
                  rows={3}
                  placeholder="Vui lòng cập nhật công việc theo ngày"
                />
                <Button loading={saving && !pendingStatus} onClick={saveNote}>Lưu ghi chú</Button>
              </Space>
            ) : (
              <div>{note || 'Chưa có ghi chú ngày này'}</div>
            )}
            {canMarkDay || dayDone ? (
              <Checkbox
                className="task-day-done"
                checked={dayDone}
                disabled={!canMarkDay || saving}
                onChange={(event) => toggleDayDone(event.target.checked)}
              >
                Đã làm ngày này
              </Checkbox>
            ) : null}
            {openTask && dayOnSchedule && noteDay > todayKey ? (
              <div className="task-day-done__hint">Chỉ đánh dấu được hôm nay và các ngày đã qua.</div>
            ) : null}
            {otherDays.map((day) => (
              <div key={day} style={{ color: 'rgba(0,0,0,0.55)', marginTop: 6 }}>
                {dayjs(day).format('DD/MM/YYYY')}
                {savedNotes[day] ? `: ${savedNotes[day]}` : ''}
                {doneDays[day] ? ' · Đã làm' : ''}
              </div>
            ))}
          </div>
          {canChangeStatus && canOperate ? (
            <>
              <Space wrap>
                {statusActions.map((item) => (
                  <Button
                    key={item.value}
                    type={currentStatus === item.value ? 'primary' : 'default'}
                    disabled={saving || currentStatus === item.value}
                    loading={pendingStatus === item.value}
                    onClick={() => changeStatus(item.value)}
                  >
                    {item.label}
                  </Button>
                ))}
                {openTask && !projectTask ? (
                  <Button icon={<SwapOutlined />} onClick={() => setHandoverOpen(true)}>Bàn giao</Button>
                ) : null}
              </Space>
            </>
          ) : null}

          <div>
            <div className="task-photo-day__label">Nhật ký ảnh theo ngày</div>
            {openTask && canOperate ? (
              <Space direction="vertical" style={{ width: '100%', marginBottom: 12 }}>
                <Select value={phase} onChange={setPhase} options={PHOTO_PHASES} style={{ width: 180 }} />
                <Input
                  value={caption}
                  onChange={(event) => setCaption(event.target.value)}
                  placeholder="Chú thích (không bắt buộc)"
                  maxLength={300}
                />
                <Upload accept="image/jpeg,image/png,image/webp" showUploadList={false} beforeUpload={beforeUpload}>
                  <Button icon={<CameraOutlined />}>Thêm ảnh ngày đã chọn</Button>
                </Upload>
              </Space>
            ) : null}
            {grouped.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có ảnh hiện trường" />
            ) : grouped.map(([day, items]) => (
              <section key={day} className="task-photo-day">
                <div className="task-photo-day__label">{dayjs(day).format('DD/MM/YYYY')}</div>
                <div className="task-photo-grid">
                  {items.map((photo) => (
                    <PhotoTile
                      key={photo.id}
                      photo={photo}
                      onOpen={openFull}
                      onDelete={canDelete(photo) ? removePhoto : null}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </Space>
      </Drawer>

      <Modal
        title="Bàn giao việc chưa xong"
        open={handoverOpen}
        onCancel={() => setHandoverOpen(false)}
        onOk={submitHandover}
        okText="Bàn giao"
        confirmLoading={saving}
        destroyOnClose
        width={640}
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Select
            showSearch
            placeholder="Người nhận"
            value={recipientId}
            onChange={setRecipientId}
            optionFilterProp="label"
            style={{ width: '100%' }}
            popupMatchSelectWidth
            listHeight={360}
            options={assignees
              .filter((user) => user.id !== task.assignee_id)
              .map((user) => {
                const code = user.employee_code ? ` [${user.employee_code}]` : ''
                const department = user.department ? ` · ${user.department}` : ''
                return {
                  value: user.id,
                  label: `${user.full_name || ''}${code}${department}`.trim(),
                }
              })}
          />
          <Input.TextArea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Lý do bàn giao" />
          <Input.TextArea rows={3} value={handoverNote} onChange={(event) => setHandoverNote(event.target.value)} placeholder="Phần đã làm" />
        </Space>
      </Modal>

      <Image.PreviewGroup
        items={(viewer?.urls || []).map((url, index) => ({
          src: url || PHOTO_BLANK,
          alt: orderedPhotos[index]?.caption || 'Ảnh hiện trường',
        }))}
        preview={{
          visible: Boolean(viewer),
          current: viewer?.index || 0,
          onChange: (index) => {
            setViewer((current) => (current ? { ...current, index } : current))
          },
          onVisibleChange: (visible) => {
            if (!visible) closeViewer()
          },
          countRender: (current, total) => {
            const photo = orderedPhotos[current - 1]
            const status = phaseLabel(photo)
            const stamp = photoStamp(photo)
            return (
              <span className="task-photo-preview__meta">
                {total > 1 ? <span>{current} / {total}</span> : null}
                {status ? <b>{status}</b> : null}
                {stamp ? <span>{stamp}</span> : null}
                <button
                  type="button"
                  className="task-photo-preview__download"
                  aria-label="Tải ảnh"
                  onClick={(event) => {
                    event.stopPropagation()
                    downloadViewerPhoto()
                  }}
                >
                  <DownloadOutlined />
                </button>
              </span>
            )
          },
        }}
      >
        <span style={{ display: 'none' }} />
      </Image.PreviewGroup>
    </>
  )
}
