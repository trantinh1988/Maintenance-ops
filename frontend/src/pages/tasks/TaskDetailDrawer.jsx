import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  DatePicker,
  Drawer,
  Empty,
  Image,
  Input,
  Modal,
  Segmented,
  Select,
  Tag,
  Tooltip,
  Upload,
  message,
} from 'antd'
import { Link } from 'react-router-dom'
import {
  CameraOutlined,
  CheckCircleFilled,
  DeleteOutlined,
  DownOutlined,
  DownloadOutlined,
  ExportOutlined,
  RightOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import useIsMobile from '../../hooks/useIsMobile'
import { useMobilePhotoPreview } from '../../components/photoPreview/MobilePhotoPreview'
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
import OvertimePanel, { SessionCard } from './components/OvertimePanel'
import DayCalendar from './components/DayCalendar'
import TaskStatusSection from './components/TaskStatusSection'
import ProjectDayLog from './components/ProjectDayLog'
import ConstructionProgress from './components/ConstructionProgress'
import HintIcon from '../../components/ui/HintIcon'
import useCompleteWork from '../../components/workCompletion/useCompleteWork'
import CompletionInfo from '../../components/workCompletion/CompletionInfo'
import PlanBaselineInfo from '../../components/workCompletion/PlanBaselineInfo'
import { EquipmentSection, PreviousJobsSection, TaskInfoPanel } from './components/FieldContext'
import { colorIncidentPriority, labelIncidentPriority } from '../../constants/incidentRepairLabels'
import {
  OT_PHOTO_PHASES,
  PHOTO_PHASES,
  PROJECT_STATUS_ACTIONS,
  ROLE_LABELS,
  STATUS_ACTIONS,
  displayStatus,
  sourceMeta,
} from './constants'
import {
  WEEKDAYS,
  executorsOn,
  isIsoDay,
  isOpenTask,
  lastWorkDay,
  needsDayCalendar,
  scheduleInfo,
  todayKey,
  workDates,
} from './taskModel'

const NOTE_PAGE = 5
const NOTE_AUTOSAVE_MS = 1500
const PHOTO_BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const errorText = (err, fallback) => err?.response?.data?.detail || fallback

/** Ngày mở sẵn khi vào chi tiết: ngày bấm trên lịch, hôm nay, ngày làm kế tiếp hoặc ngày cuối. */
function initialDay(task, dayKey) {
  const today = todayKey()
  if (isIsoDay(dayKey)) return dayKey
  const dates = workDates(task)
  if (dayKey === 'overdue') return [...dates].reverse().find((day) => day < today) || dates[0] || today
  if (dates.includes(today)) return today
  return dates.find((day) => day >= today) || dates[dates.length - 1] || today
}

function photoStamp(photo) {
  const at = dayjs(photo?.created_at || photo?.taken_at)
  return at.isValid() ? at.format('DD/MM/YYYY HH:mm:ss') : ''
}

const phaseLabel = (photo) => [...PHOTO_PHASES, ...OT_PHOTO_PHASES].find((item) => item.value === photo?.phase)?.label || photo?.phase || ''

function rangeText(task) {
  const start = task.start_at ? dayjs(task.start_at) : null
  const due = task.due_at ? dayjs(task.due_at) : null
  if (start && due) return `${start.format('DD/MM/YYYY')} → ${due.format('DD/MM/YYYY')}`
  if (start) return `Từ ${start.format('DD/MM/YYYY')}`
  if (due) return `Hạn ${due.format('DD/MM/YYYY')}`
  return 'Chưa có thời gian'
}

const PHASE_ORDER = [...PHOTO_PHASES, ...OT_PHOTO_PHASES]
const PHASE_SHOWN = 6

const photoTime = (photo) => `${photo.work_date || ''} ${photo.created_at || photo.taken_at || ''}`

/** Ảnh gom theo giai đoạn (Trước → Đang làm → Sau → … → OT), trong nhóm cũ trước mới sau. */
function groupPhotosByPhase(photos) {
  const groups = [...PHASE_ORDER, { value: '', label: 'Khác' }].map((phase) => ({ ...phase, photos: [] }))
  const other = groups[groups.length - 1]
  photos.forEach((photo) => (groups.find((group) => group.value === photo.phase) || other).photos.push(photo))
  groups.forEach((group) => group.photos.sort((a, b) => photoTime(a).localeCompare(photoTime(b))))
  return groups.filter((group) => group.photos.length)
}

function PhotoTile({ photo, onOpen, onDelete, showDate = false }) {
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
    <figure className="task-photo">
      <button type="button" className="task-photo__img" onClick={() => onOpen(photo)} aria-label="Xem ảnh">
        {src ? <img src={src} alt={photo.caption || 'Ảnh hiện trường'} /> : null}
      </button>
      <figcaption>
        <b>{phaseLabel(photo)}</b>
        <span>
          {dayjs(photo.created_at || photo.taken_at).format(showDate ? 'DD/MM HH:mm' : 'HH:mm')}
          {' · '}{photo.uploaded_by_name || '—'}
        </span>
        {photo.caption ? <span className="task-photo__caption">{photo.caption}</span> : null}
      </figcaption>
      {onDelete ? (
        <Button
          className="task-photo__delete"
          size="small"
          type="text"
          danger
          icon={<DeleteOutlined />}
          aria-label="Xóa ảnh"
          onClick={() => Modal.confirm({
            title: 'Xóa ảnh này?',
            okText: 'Xóa',
            okButtonProps: { danger: true },
            cancelText: 'Hủy',
            onOk: () => onDelete(photo),
          })}
        />
      ) : null}
    </figure>
  )
}

// Nhãn trạng thái dự án trên đầu chi tiết việc Dự án (thay dải 3 bước chỉ xem)
const PROJECT_STATUS_LABELS = {
  planning: 'Lập kế hoạch',
  in_progress: 'Đang thực hiện',
  pending_acceptance: 'Chờ nghiệm thu',
  accepted: 'Đã nghiệm thu',
  closed: 'Đã đóng',
  cancelled: 'Đã hủy',
}

function DayStrip({ days, selected, scheduled, doneDays, noteDays, photoDays, onSelect }) {
  const ref = useRef(null)
  useEffect(() => {
    const node = ref.current?.querySelector('.is-selected')
    node?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
  }, [selected])
  const today = todayKey()
  return (
    <>
    <div className="task-daystrip" ref={ref} role="listbox" aria-label="Chọn ngày">
      {days.map((day) => {
        const date = dayjs(day)
        return (
          <button
            key={day}
            type="button"
            role="option"
            aria-selected={day === selected}
            className={[
              'task-daystrip__day',
              day === selected && 'is-selected',
              day === today && 'is-today',
              doneDays[day] && 'is-done',
              !scheduled.has(day) && 'is-off',
            ].filter(Boolean).join(' ')}
            onClick={() => onSelect(day)}
          >
            <span>{day === today ? 'Hôm nay' : WEEKDAYS[date.day()]}</span>
            <strong>{date.format('DD/MM')}</strong>
            <span className="task-daystrip__marks">
              {doneDays[day] ? <CheckCircleFilled className="is-done" /> : null}
              {noteDays[day] ? <i className="is-note" /> : null}
              {photoDays[day] ? <i className="is-photo" /> : null}
            </span>
          </button>
        )
      })}
    </div>
    </>
  )
}

export default function TaskDetailDrawer({
  task,
  open,
  dayKey,
  onClose,
  assignees,
  currentUserId,
  canAct = false,
  canManage = false,
  canDeletePhotos = false,
  autoComplete = false,
  autoTravel = '',
  onChanged,
}) {
  const isMobile = useIsMobile()
  const mobilePreview = useMobilePhotoPreview()
  const { openComplete, completeModal } = useCompleteWork()
  const completedRef = useRef(null)
  const autoCompleteRef = useRef(null)
  const autoCompleteFnRef = useRef(null)
  const [saving, setSaving] = useState('')
  const [savedNotes, setSavedNotes] = useState({})
  const [doneDays, setDoneDays] = useState({})
  const [drafts, setDrafts] = useState({})
  const [photos, setPhotos] = useState([])
  const [selectedDay, setSelectedDay] = useState(todayKey())
  const [phase, setPhase] = useState('during')
  const [caption, setCaption] = useState('')
  const [uploading, setUploading] = useState(0)
  const [handoverOpen, setHandoverOpen] = useState(false)
  const [recipientId, setRecipientId] = useState(null)
  const [reason, setReason] = useState('')
  const [handoverNote, setHandoverNote] = useState('')
  const [viewer, setViewer] = useState(null)
  // Phiên OT đã xong / đã hủy của phiếu (OvertimePanel tải) — hiện theo ngày đang chọn ở «Theo ngày»
  const [otRecent, setOtRecent] = useState([])
  // Việc dài (lịch tháng): danh sách ghi chú các ngày khác hiện dần
  const [noteLimit, setNoteLimit] = useState(NOTE_PAGE)
  // Ảnh hiện trường: 'day' = ảnh ngày đang chọn · 'all' = mọi ngày theo giai đoạn
  // (ảnh thu nhỏ của chế độ Tất cả chỉ tải khi chọn), mỗi nhóm hiện dần
  const [photoView, setPhotoView] = useState('day')
  const [phaseMore, setPhaseMore] = useState({})
  const [dayTasks, setDayTasks] = useState([])
  const [dayLogReload, setDayLogReload] = useState(0)
  // Ghi chú ngày tự lưu (như thẻ Công việc dự án): {ngày: 'saving' | 'saved HH:mm' | 'error'}
  const [noteState, setNoteState] = useState({})
  // Nhật ký các ngày khác: thu gọn mặc định như Thông tin việc / OT
  const [historyOpen, setHistoryOpen] = useState(false)
  const noteTimers = useRef({})
  const draftsRef = useRef({})
  const savedNotesRef = useRef({})
  const notesTouched = useRef(false)
  const viewerGen = useRef(0)
  const viewerRef = useRef(null)
  const uploadChain = useRef(Promise.resolve())
  const pendingUploads = useRef(0)
  viewerRef.current = viewer
  draftsRef.current = drafts
  savedNotesRef.current = savedNotes

  const taskId = task?.id
  const sourceType = task?.source_type
  const sourceId = task?.source_id
  const startDay = task ? initialDay(task, dayKey) : ''

  useEffect(() => {
    setDrafts({})
    setCaption('')
    setHandoverOpen(false)
    setRecipientId(null)
    setReason('')
    setHandoverNote('')
    setNoteLimit(NOTE_PAGE)
    setNoteState({})
    setHistoryOpen(false)
    Object.values(noteTimers.current).forEach(clearTimeout)
    noteTimers.current = {}
  }, [taskId])

  useEffect(() => () => Object.values(noteTimers.current).forEach(clearTimeout), [])

  useEffect(() => {
    if (startDay) setSelectedDay(startDay)
  }, [startDay, taskId])

  useEffect(() => {
    if (!open || !sourceType || !sourceId) return undefined
    let alive = true
    fetchWorkPhotos(sourceType, sourceId)
      .then((rows) => alive && setPhotos(rows))
      .catch(() => alive && setPhotos([]))
    fetchDailyNotes(sourceType, sourceId)
      .then((rows) => {
        if (!alive) return
        const notes = {}
        const marked = {}
        rows.forEach((row) => {
          const day = String(row.work_date || '').slice(0, 10)
          if (!day) return
          notes[day] = row.body || ''
          if (row.done) marked[day] = true
        })
        setSavedNotes(notes)
        setDoneDays(marked)
      })
      .catch(() => {
        if (!alive) return
        setSavedNotes({})
        setDoneDays({})
      })
    return () => {
      alive = false
    }
  }, [open, sourceType, sourceId])

  const photosByDay = useMemo(() => {
    const map = {}
    photos.forEach((photo) => {
      const day = String(photo.work_date || '').slice(0, 10)
      if (!day) return
      if (!map[day]) map[day] = []
      map[day].push(photo)
    })
    return map
  }, [photos])

  const photoPhases = useMemo(() => groupPhotosByPhase(photos), [photos])
  const phaseOrdered = useMemo(() => photoPhases.flatMap((group) => group.photos), [photoPhases])

  useEffect(() => {
    setPhotoView('day')
    setPhaseMore({})
  }, [taskId])

  // Chọn ngày khác (dải ngày / lịch / nhật ký) = xem ảnh ngày đó
  useEffect(() => {
    setPhotoView('day')
  }, [selectedDay])

  const orderedPhotos = useMemo(
    () => Object.keys(photosByDay).sort().flatMap((day) => photosByDay[day]),
    [photosByDay],
  )

  const closeViewer = () => {
    viewerGen.current += 1
    setViewer((current) => {
      current?.urls.forEach((url) => url && URL.revokeObjectURL(url))
      return null
    })
  }

  useEffect(() => {
    if (!open) closeViewer()
  }, [open])

  useEffect(() => () => {
    viewerGen.current += 1
    viewerRef.current?.urls.forEach((url) => url && URL.revokeObjectURL(url))
  }, [])

  useEffect(() => {
    // Telegram «Xong muộn hơn → mở web»: /tasks?…&complete=1 mở sẵn hộp Xác nhận hoàn thành
    if (!open || !autoComplete || !taskId || autoCompleteRef.current === taskId) return
    autoCompleteRef.current = taskId
    autoCompleteFnRef.current?.()
  }, [open, autoComplete, taskId])

  if (!task) return null

  const today = todayKey()
  const source = sourceMeta(task.source_type, task.source_label)
  const status = displayStatus(task)
  const dates = workDates(task)
  const scheduled = new Set(dates)
  const projectTask = task.source_type === 'project'
  const openTask = isOpenTask(task)
  const executorView = task.viewer_role === 'executor'
  const statusActions = projectTask ? PROJECT_STATUS_ACTIONS : STATUS_ACTIONS
  const currentStatus = projectTask ? task.source_status : task.status
  // Dự án: trạng thái của CẢ dự án chỉ xem ở đây — đổi trên trang dự án (tránh bấm nhầm từ bảng việc hằng ngày)
  const canChangeStatus = canAct && !projectTask && (openTask || task.status === 'done')
  const canWriteNote = canAct && (openTask || canManage)
  const canUpload = canAct && (openTask || canManage)
  const dayOtSessions = otRecent.filter((session) => String(session.work_date || '').slice(0, 10) === selectedDay)
  const canMarkDay = canAct && openTask && selectedDay <= today && (!dates.length || scheduled.has(selectedDay))
  const info = scheduleInfo(task, today)

  const noteDays = Object.fromEntries(Object.entries(savedNotes).filter(([, body]) => body))
  const photoDays = Object.fromEntries(Object.keys(photosByDay).map((day) => [day, true]))
  const stripDays = [...new Set([...dates, ...Object.keys(noteDays), ...Object.keys(doneDays), ...Object.keys(photoDays)])].sort()
  const hasDraft = Object.prototype.hasOwnProperty.call(drafts, selectedDay)
  const note = hasDraft ? drafts[selectedDay] : (savedNotes[selectedDay] || '')
  const noteDirty = hasDraft && drafts[selectedDay] !== (savedNotes[selectedDay] || '')
  const dirtyDays = Object.keys(drafts).filter((day) => drafts[day] !== (savedNotes[day] || ''))
  const dayPhotosAll = photosByDay[selectedDay] || []
  // Dự án có thẻ Công việc: ảnh của từng Công việc đã hiện trong thẻ → khối dưới chỉ còn ảnh chung công trình
  const projectCards = projectTask && dayTasks.length > 0
  const cardPhotoIds = new Set(dayTasks.flatMap((t) => t.photos || []))
  const dayPhotos = projectCards ? dayPhotosAll.filter((p) => !cardPhotoIds.has(p.id)) : dayPhotosAll
  // Còn ảnh ở ngày khác thì mới có công tắc Ngày / Tất cả (không thì hai chế độ trùng nhau)
  const hasOtherDayPhotos = photos.length > dayPhotosAll.length
  const showAllPhotos = hasOtherDayPhotos && photoView === 'all'
  const crew = executorsOn(task, selectedDay)
  const photoCounts = Object.fromEntries(Object.entries(photosByDay).map(([day, list]) => [day, list.length]))
  const longJob = needsDayCalendar(stripDays)
  // Việc ngắn: mọi ngày có hoạt động; việc dài: lịch tháng đã thể hiện đã làm / ảnh → chỉ còn ghi chú cần đọc chữ
  const history = stripDays
    .filter((day) => day !== selectedDay && (longJob ? noteDays[day] : (noteDays[day] || doneDays[day] || photoDays[day])))
    .reverse()
  const historyShown = longJob ? history.slice(0, noteLimit) : history

  // Đóng: lưu nốt ghi chú đang gõ dở; lưu không được mới hỏi bỏ thay đổi
  const finishClose = () => {
    if (notesTouched.current) {
      notesTouched.current = false
      onChanged()
    }
    onClose()
  }

  const requestClose = async () => {
    Object.values(noteTimers.current).forEach(clearTimeout)
    noteTimers.current = {}
    const failed = []
    for (const day of dirtyDays) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await persistNote(day, drafts[day]))) failed.push(day)
    }
    if (!failed.length) {
      finishClose()
      return
    }
    Modal.confirm({
      title: 'Ghi chú chưa lưu được',
      content: `Không lưu được ghi chú ngày ${failed.map((day) => dayjs(day).format('DD/MM')).join(', ')}. Đóng sẽ bỏ các thay đổi này.`,
      okText: 'Bỏ thay đổi',
      okButtonProps: { danger: true },
      cancelText: 'Ở lại',
      onOk: finishClose,
    })
  }

  const reloadPhotos = async () => {
    setPhotos(await fetchWorkPhotos(task.source_type, task.source_id))
  }

  // Lưu ghi chú một ngày. Trả true / false (không ném lỗi). Gõ tiếp trong lúc lưu thì giữ bản đang gõ.
  const persistNote = async (day, body) => {
    setNoteState((cur) => ({ ...cur, [day]: 'saving' }))
    try {
      const saved = await saveDailyNote({ sourceType: task.source_type, sourceId: task.source_id, workDate: day, body })
      const kept = saved?.body ?? body ?? ''
      setSavedNotes((current) => ({ ...current, [day]: kept }))
      setDrafts((current) => {
        if (current[day] !== body) return current
        const next = { ...current }
        delete next[day]
        return next
      })
      setNoteState((cur) => ({ ...cur, [day]: `saved ${dayjs().format('HH:mm')}` }))
      notesTouched.current = true
      return true
    } catch (err) {
      setNoteState((cur) => ({ ...cur, [day]: 'error' }))
      message.error(errorText(err, 'Không lưu được ghi chú'))
      return false
    }
  }

  // Ghi chú tự lưu sau NOTE_AUTOSAVE_MS ngừng gõ; rời ô = lưu ngay (cùng cách thẻ Công việc dự án)
  const flushNote = (day) => {
    clearTimeout(noteTimers.current[day])
    delete noteTimers.current[day]
    const cur = draftsRef.current
    if (!Object.prototype.hasOwnProperty.call(cur, day)) return
    if (cur[day] === (savedNotesRef.current[day] || '')) return
    persistNote(day, cur[day])
  }

  const typeNote = (day, value) => {
    setDrafts((current) => ({ ...current, [day]: value }))
    draftsRef.current = { ...draftsRef.current, [day]: value }
    clearTimeout(noteTimers.current[day])
    noteTimers.current[day] = setTimeout(() => flushNote(day), NOTE_AUTOSAVE_MS)
  }

  const noteHint = () => {
    const state = noteState[selectedDay]
    if (state === 'saving') return 'Đang lưu…'
    if (state === 'error') return 'Chưa lưu được — bấm ra ngoài để thử lại'
    if (noteDirty) return 'Đang gõ…'
    if (state?.startsWith('saved')) return `Đã lưu ${state.slice(6)}`
    return ''
  }

  const applyDayMark = async (done) => {
    setSaving('day')
    try {
      if (noteDirty) {
        clearTimeout(noteTimers.current[selectedDay])
        await persistNote(selectedDay, note)
      }
      const saved = await markWorkDay({
        sourceType: task.source_type,
        sourceId: task.source_id,
        workDate: selectedDay,
        done,
      })
      setDoneDays((current) => {
        const next = { ...current }
        if (saved?.done) next[selectedDay] = true
        else delete next[selectedDay]
        return next
      })
      if (saved?.body !== undefined) setSavedNotes((current) => ({ ...current, [selectedDay]: saved.body || '' }))
      if (saved?.task) {
        message.success('Đã làm ngày cuối, phiếu đã hoàn thành')
        onChanged(saved.task)
      } else {
        message.success(done ? 'Đã xác nhận đã làm ngày này' : 'Đã bỏ đánh dấu ngày này')
        onChanged()
      }
    } catch (err) {
      message.error(errorText(err, 'Không đánh dấu được ngày này'))
    } finally {
      setSaving('')
    }
  }

  const toggleDayDone = (done) => {
    if (!canMarkDay || saving) return
    if (done && !projectTask && selectedDay === lastWorkDay(task)) {
      Modal.confirm({
        title: 'Ngày làm cuối của phiếu',
        content: 'Xác nhận đã làm ngày này sẽ hoàn thành phiếu ở trang nguồn.',
        okText: 'Xác nhận hoàn thành',
        cancelText: 'Để sau',
        onOk: () => applyDayMark(true),
      })
      return
    }
    applyDayMark(done)
  }

  // extra: { reason } khi mở lại việc đã hoàn thành. Trả true nếu lưu được (hộp Mở lại đóng theo).
  const applyStatus = async (next, extra = {}) => {
    setSaving(`status:${next}`)
    try {
      if (noteDirty && canWriteNote) await persistNote(selectedDay, note)
      const progressNote = (note || '').trim()
      const updated = await updateStaffTaskStatus(task.id, {
        status: next,
        ...(progressNote ? { progress_note: progressNote } : {}),
        ...extra,
      })
      const label = statusActions.find((item) => item.value === next)?.label || 'trạng thái mới'
      message.success(next === 'done' ? 'Đã xác nhận hoàn thành' : extra.reason ? 'Đã mở lại việc' : `Đã chuyển sang ${label}`)
      onChanged(updated)
      return true
    } catch (err) {
      message.error(errorText(err, 'Không cập nhật được trạng thái'))
      return false
    } finally {
      setSaving('')
    }
  }

  const changeStatus = (next) => {
    if (!next || next === currentStatus || saving) return
    if (next !== 'done' || projectTask) {
      applyStatus(next)
      return
    }
    // Hộp chung «Xác nhận hoàn thành»: giờ hoàn thành thực tế tách khỏi lúc bấm (services/work_completion.py)
    openComplete({
      kind: task.source_type,
      id: task.source_id,
      title: task.title || source.label,
      submit: async (completedAt) => {
        const progressNote = (note || '').trim()
        if (noteDirty && canWriteNote) await persistNote(selectedDay, note)
        completedRef.current = await updateStaffTaskStatus(task.id, {
          status: 'done',
          ...(progressNote ? { progress_note: progressNote } : {}),
          ...(completedAt ? { completed_at: completedAt } : {}),
        })
      },
      onDone: () => onChanged(completedRef.current),
    })
  }

  autoCompleteFnRef.current = () => {
    if (canChangeStatus && !projectTask && task.status === 'in_progress') changeStatus('done')
  }

  const submitHandover = async () => {
    if (!recipientId) {
      message.warning('Chọn người nhận chuyển giao')
      return
    }
    if (!reason.trim()) {
      message.warning('Nhập lý do chuyển giao')
      return
    }
    setSaving('handover')
    try {
      await handoverStaffTask(task.id, { to_user_id: recipientId, reason, note: handoverNote })
      message.success('Đã chuyển giao việc')
      setHandoverOpen(false)
      onChanged()
      onClose()
    } catch (err) {
      message.error(errorText(err, 'Không chuyển giao được'))
    } finally {
      setSaving('')
    }
  }

  // Tải ảnh nối tiếp (một hàng đợi cho cả ô tải ảnh lẫn nút 📷 trên thẻ Công việc dự án)
  const queueUpload = (file, { projectTaskId, photoPhase, photoCaption, quiet = false }) => {
    const day = selectedDay
    pendingUploads.current += 1
    setUploading(pendingUploads.current)
    const job = uploadChain.current.then(async () => {
      try {
        await uploadWorkPhoto({
          sourceType: task.source_type,
          sourceId: task.source_id,
          workDate: day,
          phase: photoPhase,
          caption: photoCaption,
          file,
          projectTaskId: task.source_type === 'project' ? projectTaskId : undefined,
        })
        if (!quiet) message.success(`Đã tải ảnh ${file.name}`)
        return true
      } catch (err) {
        message.error(errorText(err, `Không tải được ảnh ${file.name}`))
        return false
      } finally {
        pendingUploads.current -= 1
        setUploading(pendingUploads.current)
        if (pendingUploads.current === 0) {
          setCaption('')
          if (task.source_type === 'project') setDayLogReload((n) => n + 1)
          reloadPhotos().catch(() => {})
          onChanged()
        }
      }
    })
    uploadChain.current = job
    return job
  }

  const beforeUpload = (file) => {
    queueUpload(file, { projectTaskId: null, photoPhase: phase, photoCaption: caption })
    return false
  }

  // Nút 📷 trên thẻ Công việc: ảnh gắn thẳng Công việc đó, giai đoạn «Đang làm»
  const uploadForProjectTask = async (files, projectTaskId) => {
    const results = await Promise.all(
      files.map((file) => queueUpload(file, { projectTaskId, photoPhase: 'during', photoCaption: '', quiet: true })),
    )
    const ok = results.filter(Boolean).length
    if (ok) message.success(ok > 1 ? `Đã tải ${ok} ảnh` : 'Đã tải ảnh')
    return ok
  }

  const removePhoto = async (photo) => {
    try {
      await deleteWorkPhoto(photo.id)
      await reloadPhotos()
      onChanged()
    } catch (err) {
      message.error(errorText(err, 'Không xóa được ảnh'))
    }
  }

  // Xóa ảnh hiện trường: chỉ vai trò có ô «Xóa ảnh» của Bảng công việc (mặc định admin) — người tải lên
  // (người phụ trách) không tự xóa được, để ảnh làm bằng chứng hiện trường / OT.
  const canDeletePhoto = () => canDeletePhotos

  const ensureViewerUrl = async (index, gen, list) => {
    const photo = list[index]
    if (!photo) return
    let url = ''
    try {
      url = await fetchWorkPhotoBlob(photo.id, 'full')
    } catch {
      if (viewerGen.current === gen && viewerRef.current?.index === index) message.error('Không mở được ảnh')
      return
    }
    setViewer((current) => {
      if (!current || current.gen !== gen || current.urls[index]) {
        URL.revokeObjectURL(url)
        return current
      }
      const urls = current.urls.slice()
      urls[index] = url
      return { ...current, urls }
    })
  }

  // list = thứ tự vuốt trong trình xem: theo ngày (mặc định) hoặc theo giai đoạn
  const openFull = (photo, list = orderedPhotos) => {
    const index = Math.max(0, list.findIndex((item) => item.id === photo.id))
    const gen = viewerGen.current + 1
    viewerGen.current = gen
    setViewer({ gen, index, list, urls: list.map(() => null) })
    list.forEach((_, itemIndex) => ensureViewerUrl(itemIndex, gen, list))
  }
  const viewerPhotos = viewer?.list || orderedPhotos

  const downloadViewerPhoto = () => {
    const current = viewerRef.current
    const url = current?.urls[current.index]
    const photo = current?.list?.[current.index]
    if (!url || !photo) return
    const stamp = dayjs(photo.created_at || photo.taken_at)
    const link = document.createElement('a')
    link.href = url
    link.download = `anh-${stamp.isValid() ? stamp.format('YYYYMMDD-HHmmss') : photo.id}.jpg`
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  const selectedLabel = dayjs(selectedDay).format('DD/MM/YYYY')

  // Nhật ký các ngày khác: đứng ngay dưới «Ngoài giờ (OT)», cùng khung thu gọn (5 loại việc, 2026-12-10)
  const historyFold = history.length ? (
    <section className={`task-fold${historyOpen ? '' : ' is-collapsed'}`}>
      <button
        type="button"
        className="task-info__toggle"
        aria-expanded={historyOpen}
        onClick={() => setHistoryOpen((value) => !value)}
      >
        <span className="task-info__chevron">{historyOpen ? <DownOutlined /> : <RightOutlined />}</span>
        <span className="task-info__toggle-title">{longJob ? 'Ghi chú các ngày khác' : 'Nhật ký các ngày khác'}</span>
        <span className="task-info__brief">
          {historyOpen ? 'Thu gọn' : `${history.length} ngày${history[0] ? ` · gần nhất ${dayjs(history[0]).format('DD/MM')}` : ''}`}
        </span>
      </button>
      {historyOpen ? (
        <div className="task-fold__body">
          <ol className="task-history">
            {historyShown.map((day) => (
              <li key={day}>
                <button type="button" onClick={() => setSelectedDay(day)}>
                  <span className="task-history__day">
                    {WEEKDAYS[dayjs(day).day()]} {dayjs(day).format('DD/MM/YYYY')}
                    {doneDays[day] ? <Tag color="success">Đã làm</Tag> : null}
                    {photoDays[day] ? <Tag icon={<CameraOutlined />}>{photosByDay[day].length}</Tag> : null}
                  </span>
                  {noteDays[day] ? <span className="task-history__note">{noteDays[day]}</span> : null}
                </button>
              </li>
            ))}
          </ol>
          {history.length > historyShown.length ? (
            <Button type="link" size="small" onClick={() => setNoteLimit((n) => n + NOTE_PAGE * 2)}>
              Xem thêm {Math.min(NOTE_PAGE * 2, history.length - historyShown.length)} ghi chú
              {' '}(còn {history.length - historyShown.length})
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  ) : null

  // Việc Dự án: phần nhập theo ngày (Công việc, ảnh) lên đầu; thông tin việc / OT dồn xuống cuối (2026-12-05 tối)
  const detailInfo = (
    <>
            {executorView ? (
              <Alert type="info" showIcon message="Bạn là người thực hiện ngày này. Người phụ trách cập nhật trạng thái, ghi chú và ảnh." />
            ) : null}
            {task.status === 'done' && task.source_type !== 'incident' && task.source_open_count === 0 ? (
              <Alert type="success" showIcon message="Mọi phần việc trên phiếu đã xong." />
            ) : null}
            {!projectTask ? <PlanBaselineInfo kind={task.source_type} id={task.source_id} /> : null}
            {task.status === 'done' && !projectTask ? (
              <CompletionInfo kind={task.source_type} id={task.source_id} />
            ) : null}
    </>
  )
  // Các khối thu gọn xếp thẳng một cột, cùng khung: Thông tin việc · OT · Nhật ký · Thiết bị · Lần làm trước
  const detailMore = (
    <div className="task-folds">
          <TaskInfoPanel task={task} timeText={rangeText(task)} />
          <OvertimePanel
            task={task}
            open={open}
            canAct={canAct && !executorView}
            autoTravel={autoTravel}
            onPhotosChanged={() => reloadPhotos().catch(() => {})}
            onRecentChange={setOtRecent}
          />

          {historyFold}

          <EquipmentSection task={task} />
          <PreviousJobsSection task={task} />
    </div>
  )

  return (
    <>
      <Drawer
        title={(
          <div className="task-drawer__title">
            <span className="task-card__source" style={{ '--task-accent': source.color }}><i />{source.label}</span>
            <strong>{task.title || source.label}</strong>
          </div>
        )}
        open={open}
        onClose={requestClose}
        width={isMobile ? '100%' : 560}
        destroyOnClose
        className="task-drawer"
        extra={task.source_path ? (
          <Link to={task.source_path}>
            <Button size="small" icon={<ExportOutlined />}>{isMobile ? 'Phiếu' : 'Mở phiếu'}</Button>
          </Link>
        ) : null}
      >
        <div className="task-drawer__body">
          <section className="task-drawer__summary">
            <div className="task-drawer__tags">
              {projectTask ? (
                <Tooltip title="Trạng thái dự án — đổi, nghiệm thu, đóng trên trang dự án">
                  <Link to={`/projects/${task.source_id}`}>
                    <Tag color={status.color}>Dự án: {PROJECT_STATUS_LABELS[task.source_status] || status.label}</Tag>
                  </Link>
                </Tooltip>
              ) : <Tag color={status.color}>{status.label}</Tag>}
              {executorView ? <Tag color="orange">Bạn thực hiện</Tag> : <Tag>{ROLE_LABELS[task.role] || 'Phụ trách'}</Tag>}
              {task.priority === 'urgent' || task.priority === 'high' ? (
                <Tag color={colorIncidentPriority(task.priority)}>{labelIncidentPriority(task.priority)}</Tag>
              ) : null}
              <span className={`task-card__when is-${info.tone}`}>{info.label}</span>
            </div>
            {!projectTask ? detailInfo : null}
          </section>

          {!projectTask ? detailMore : null}

          {canChangeStatus ? (
            <TaskStatusSection
              task={task}
              saving={saving}
              openTask={openTask}
              onApply={applyStatus}
              onComplete={() => changeStatus('done')}
              onHandover={() => setHandoverOpen(true)}
            />
          ) : null}

          {task.source_type === 'construction' ? (
            <ConstructionProgress key={task.source_id} workId={task.source_id} onChanged={() => onChanged()} />
          ) : null}

          <section className="task-drawer__section">
            <div className="task-drawer__label">
              Theo ngày{' '}
              <HintIcon
                title="Dấu trên từng ngày"
                text={(
                  <div className="task-daystrip__legend">
                    <span><CheckCircleFilled className="is-done" /> Đã làm</span>
                    <span><i className="is-note" /> Có ghi chú</span>
                    <span><i className="is-photo" /> Có ảnh</span>
                    {longJob ? (
                      <>
                        <span className="task-cal-legend"><i className="is-done" /> Ô xanh: đã làm (đã đánh dấu hoặc có ảnh)</span>
                        <span className="task-cal-legend"><i className="is-missed" /> Ô cam: có lịch, đã qua mà chưa cập nhật</span>
                        <span className="task-cal-legend"><i className="is-upcoming" /> Ô viền: có lịch sắp tới</span>
                        <span>Chip tháng: thanh xanh = phần ngày đã làm, chấm cam = có ngày chưa cập nhật. «Tuần» / «Tháng» đổi cách xem.</span>
                      </>
                    ) : null}
                    {canAct && openTask ? <span>Chỉ đánh dấu «Đã làm» được hôm nay và các ngày đã qua.</span> : null}
                  </div>
                )}
              />
            </div>
            {longJob ? (
              <DayCalendar
                days={stripDays}
                selected={selectedDay}
                scheduled={scheduled}
                doneDays={doneDays}
                noteDays={noteDays}
                photoCounts={photoCounts}
                onSelect={setSelectedDay}
              />
            ) : stripDays.length ? (
              <DayStrip
                days={stripDays}
                selected={selectedDay}
                scheduled={scheduled}
                doneDays={doneDays}
                noteDays={noteDays}
                photoDays={photoDays}
                onSelect={setSelectedDay}
              />
            ) : (
              <DatePicker
                value={dayjs(selectedDay)}
                onChange={(value) => value && setSelectedDay(value.format('YYYY-MM-DD'))}
                format="DD/MM/YYYY"
                allowClear={false}
                inputReadOnly
              />
            )}

            <div className="task-day">
              <div className="task-day__head">
                <strong>{selectedDay === today ? `Hôm nay · ${selectedLabel}` : selectedLabel}</strong>
                {!scheduled.has(selectedDay) && dates.length ? <Tag>Ngoài lịch phân công</Tag> : null}
              </div>
              <div className="task-day__crew">
                Người làm: {crew.length ? crew.join(', ') : <span className="task-muted">Chưa phân công theo ngày</span>}
              </div>

              {/* Phiên OT của đúng ngày đang chọn (2026-11-19: trước đây mọi phiên gần đây dồn chung một chỗ) */}
              {dayOtSessions.length ? (
                <div className="task-ot__recent task-day__ot">
                  <div className="task-muted">Phiên OT ngày {dayjs(selectedDay).format('DD/MM')}</div>
                  {dayOtSessions.map((session) => (
                    <SessionCard key={session.id} session={session} canAct={false} busy="" />
                  ))}
                </div>
              ) : null}

              {projectTask ? (
                <ProjectDayLog
                  projectId={task.source_id}
                  day={selectedDay}
                  today={today}
                  crew={crew}
                  reloadKey={dayLogReload}
                  canUpload={canUpload}
                  onUploadPhotos={uploadForProjectTask}
                  onOpenPhoto={(list, photo) => {
                    // Dùng bản ghi ảnh đầy đủ của khối Ảnh hiện trường (giờ chụp, giai đoạn) khi có
                    const full = list.map((item) => photos.find((p) => p.id === item.id) || item)
                    openFull(full.find((item) => item.id === photo.id) || photo, full)
                  }}
                  onEntries={(list) => { setDayTasks(list) }}
                  onDayDone={(day, done) => {
                    setDoneDays((current) => {
                      const next = { ...current }
                      if (done) next[day] = true
                      else delete next[day]
                      return next
                    })
                    onChanged()
                  }}
                />
              ) : null}

              {/* Dự án: ghi chú nằm ở từng Công việc (người dùng chốt 2026-12-05 — hai ô ghi chú trùng nhau);
                  ghi chú chung cũ (vd. 📝 Telegram không gắn việc) chỉ còn hiện để đọc */}
              {projectTask ? (
                note ? (
                  <div className="task-day__note-text">
                    <div className="task-muted">Ghi chú chung công trình</div>
                    {note}
                  </div>
                ) : null
              ) : canWriteNote ? (
                <div className="task-day__note">
                  {/* Cùng cỡ + tự lưu như ô ghi chú của thẻ Công việc dự án (5 loại việc giống nhau, 2026-12-10) */}
                  <Input.TextArea
                    value={note}
                    autoSize={{ minRows: 1, maxRows: 6 }}
                    maxLength={2000}
                    placeholder="Ghi chú: làm được gì, còn vướng gì… (tự lưu)"
                    onChange={(event) => typeNote(selectedDay, event.target.value)}
                    onBlur={() => flushNote(selectedDay)}
                  />
                  {noteHint() ? (
                    <div className="task-day__note-actions">
                      <span className={`task-muted task-pdl__saved${noteState[selectedDay] === 'error' ? ' is-error' : ''}`}>
                        {noteHint()}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="task-day__note-text">
                  {projectTask ? <div className="task-muted">Ghi chú chung công trình</div> : null}
                  {note || <span className="task-muted">Chưa có ghi chú ngày này</span>}
                </div>
              )}


              {/* Dự án: «Đã làm» tick theo từng Công việc ở khối trên (nhật ký công trình) */}
              {!projectTask && (canMarkDay || doneDays[selectedDay]) ? (
                <Checkbox
                  className="task-day__done"
                  checked={Boolean(doneDays[selectedDay])}
                  disabled={!canMarkDay || Boolean(saving)}
                  onChange={(event) => toggleDayDone(event.target.checked)}
                >
                  Đã làm ngày này
                </Checkbox>
              ) : null}

              <div className="task-day__photos">
                <div className="task-day__photos-head">
                  <span>
                    {projectCards ? 'Ảnh chung công trình' : 'Ảnh hiện trường'}{' '}
                    <HintIcon
                      text={[
                        projectCards ? 'Ảnh không gắn Công việc nào (vd. gửi qua Telegram). Thêm ảnh bằng nút «Ảnh» trên thẻ Công việc ở trên.' : null,
                        canUpload && !projectCards ? `Ảnh thêm mới được ghi vào ngày ${dayjs(selectedDay).format('DD/MM/YYYY')}.` : null,
                      ].filter(Boolean).join(' ') || 'Ảnh hiện trường của việc theo từng ngày.'}
                    />
                  </span>
                  {hasOtherDayPhotos ? (
                    <Segmented
                      size="small"
                      value={showAllPhotos ? 'all' : 'day'}
                      onChange={setPhotoView}
                      options={[
                        { value: 'day', label: `Ngày ${dayjs(selectedDay).format('DD/MM')} · ${dayPhotos.length}` },
                        { value: 'all', label: `Tất cả · ${photos.length}` },
                      ]}
                    />
                  ) : (
                    <span className="task-muted">{dayPhotos.length}</span>
                  )}
                </div>
                {/* Dự án có thẻ Công việc: ảnh thêm bằng nút «Ảnh» trên từng thẻ (bỏ nút «Thêm ảnh chung» trùng, 2026-12-10) */}
                {canUpload && !projectCards ? (
                  <div className="task-day__upload">
                    <Select value={phase} onChange={setPhase} options={PHOTO_PHASES} className="task-day__phase" />
                    <Input
                      value={caption}
                      onChange={(event) => setCaption(event.target.value)}
                      placeholder="Chú thích (không bắt buộc)"
                      maxLength={300}
                    />
                    <Upload
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      showUploadList={false}
                      beforeUpload={beforeUpload}
                    >
                      <Button type="primary" ghost icon={<CameraOutlined />} loading={uploading > 0}>
                        {uploading > 0 ? `Đang tải ${uploading} ảnh` : 'Thêm ảnh'}
                      </Button>
                    </Upload>
                  </div>
                ) : null}
                {showAllPhotos ? (
                  <>
                    <div className="task-phase__chips">
                      {photoPhases.map((group) => (
                        <span key={group.value || 'other'} className="task-phase__chip">
                          {group.label} <b>{group.photos.length}</b>
                        </span>
                      ))}
                    </div>
                    {photoPhases.map((group) => {
                      const key = group.value || 'other'
                      const shown = phaseMore[key] ? group.photos : group.photos.slice(0, PHASE_SHOWN)
                      return (
                        <div key={key} className="task-phase">
                          <div className="task-phase__title">{group.label} · {group.photos.length}</div>
                          <div className="task-photo-grid">
                            {shown.map((photo) => (
                              <PhotoTile
                                key={photo.id}
                                photo={photo}
                                showDate
                                onOpen={(item) => openFull(item, phaseOrdered)}
                                onDelete={canDeletePhoto(photo) ? removePhoto : null}
                              />
                            ))}
                          </div>
                          {group.photos.length > shown.length ? (
                            <Button size="small" type="link" onClick={() => setPhaseMore((more) => ({ ...more, [key]: true }))}>
                              Xem thêm {group.photos.length - shown.length} ảnh
                            </Button>
                          ) : null}
                        </div>
                      )
                    })}
                  </>
                ) : dayPhotos.length ? (
                  <div className="task-photo-grid">
                    {dayPhotos.map((photo) => (
                      <PhotoTile
                        key={photo.id}
                        photo={photo}
                        onOpen={(item) => openFull(item, dayPhotos)}
                        onDelete={canDeletePhoto(photo) ? removePhoto : null}
                      />
                    ))}
                  </div>
                ) : (
                  projectCards ? (
                    <div className="task-muted">Không có ảnh chung ngày này.</div>
                  ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có ảnh ngày này" />
                )}
              </div>
            </div>
          </section>

          {projectTask ? (
            <div className="task-drawer__more">
              {detailInfo}
              {detailMore}
            </div>
          ) : null}

        </div>
      </Drawer>
      {completeModal}

      <Modal
        title="Chuyển giao việc chưa xong"
        open={handoverOpen}
        onCancel={() => setHandoverOpen(false)}
        onOk={submitHandover}
        okText="Chuyển giao"
        cancelText="Hủy"
        confirmLoading={saving === 'handover'}
        destroyOnClose
        width={isMobile ? '100%' : 560}
      >
        <div className="task-handover">
          <p className="task-muted">
            Người nhận trở thành người phụ trách phiếu. Lịch phân công theo ngày và ảnh, ghi chú đã có được giữ nguyên.
          </p>
          <label>Người nhận</label>
          <Select
            showSearch
            placeholder="Chọn nhân viên"
            value={recipientId}
            onChange={setRecipientId}
            optionFilterProp="label"
            style={{ width: '100%' }}
            listHeight={320}
            options={assignees
              .filter((person) => person.id !== task.assignee_id)
              .map((person) => ({
                value: person.id,
                label: [
                  person.full_name,
                  person.employee_code ? `[${person.employee_code}]` : '',
                  person.department ? `· ${person.department}` : '',
                ].filter(Boolean).join(' '),
              }))}
          />
          <label>Lý do chuyển giao</label>
          <Input.TextArea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={2000} />
          <label>Phần đã làm</label>
          <Input.TextArea rows={3} value={handoverNote} onChange={(event) => setHandoverNote(event.target.value)} maxLength={2000} />
        </div>
      </Modal>

      <Image.PreviewGroup
        items={(viewer?.urls || []).map((url, index) => ({
          src: url || PHOTO_BLANK,
          alt: viewerPhotos[index]?.caption || 'Ảnh hiện trường',
        }))}
        preview={{
          visible: Boolean(viewer),
          current: viewer?.index || 0,
          onChange: (index) => setViewer((current) => (current ? { ...current, index } : current)),
          onVisibleChange: (visible) => {
            if (!visible) closeViewer()
          },
          // Mobile: × đỏ trên góc ảnh (đi theo khi phóng to) + vuốt đổi ảnh
          ...mobilePreview,
          countRender: (current, total) => {
            const photo = viewerPhotos[current - 1]
            return (
              <span className="task-photo-preview__meta">
                {total > 1 ? <span>{current} / {total}</span> : null}
                {phaseLabel(photo) ? <b>{phaseLabel(photo)}</b> : null}
                {photoStamp(photo) ? <span>{photoStamp(photo)}</span> : null}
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
