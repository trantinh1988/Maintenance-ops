import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Checkbox, Empty, Input, InputNumber, message, Popconfirm, Select, Spin, Tooltip } from 'antd'
import { CameraOutlined, PlusOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import dayjs from 'dayjs'
import HintIcon from '../../../components/ui/HintIcon'
import { fetchProjectDayLog, fetchWorkPhotoBlob, saveProjectDayLog } from '../api'

const AUTOSAVE_MS = 1500
const THUMBS_SHOWN = 4
const QUICK_STEPS = [25, 50, 75, 100]

// Nút % nhanh: +10 đứng đầu, rồi các mốc lớn hơn số hiện tại (giảm % thì gõ vào ô)
const quickValues = (current) => {
  const now = Number(current) || 0
  const steps = QUICK_STEPS.filter((v) => v > now && v !== now + 10)
  return now + 10 <= 100 ? [now + 10, ...steps] : steps
}

// Chậm hơn kế hoạch tới ngày đang xem > 5 điểm (cùng ngưỡng ±5 của kết luận tiến độ dự án)
const behindPlan = (now, planned) => planned !== null && planned !== undefined && (Number(now) || 0) < planned - 5

function Thumb({ photo, onOpen }) {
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
    <button type="button" className="task-pdl__thumb" onClick={onOpen} aria-label="Xem ảnh">
      {src ? <img src={src} alt={photo.caption || 'Ảnh Công việc'} /> : null}
    </button>
  )
}

// Nút 📷: mở chọn ảnh (điện thoại cho chọn Chụp ảnh / Thư viện), ảnh gắn thẳng Công việc của thẻ
function PhotoButton({ busy, onFiles }) {
  const inputRef = useRef(null)
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files || [])
          e.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
      <Button size="small" icon={<CameraOutlined />} loading={busy} onClick={() => inputRef.current?.click()}>
        Ảnh
      </Button>
    </>
  )
}

// Người của Công việc trùng «Người làm» của ngày (đã hiện ở đầu khối) → không lặp lại tên trên thẻ
const sameAsCrew = (people, crew) => {
  if (!people?.length || !crew?.length) return false
  const a = new Set(people.filter((p) => !p.shift || p.shift === 'N').map((p) => p.name))
  if (a.size !== people.length) return false
  const b = new Set(crew)
  return a.size === b.size && [...a].every((n) => b.has(n))
}

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

// Lần cập nhật gần nhất của thẻ (%, Đã làm, ảnh, ghi chú) → một dòng «Cập nhật HH:MM · Tên» thay vì lặp tên ở từng dòng
const lastUpdate = (entry) => {
  const marks = []
  if (entry.progress?.at) marks.push({ at: entry.progress.at, by: entry.progress.by })
  if (entry.done && entry.done_at) marks.push({ at: entry.done_at, by: entry.done_by })
  ;(entry.photos || []).forEach((p) => { if (p.at) marks.push({ at: p.at, by: p.by }) })
  ;(entry.lines || []).forEach((l) => { if (l.at) marks.push({ at: l.at, by: l.by }) })
  if (entry.body && entry.updated_at) {
    const at = dayjs(entry.updated_at)
    if (at.isValid()) marks.push({ at: at.format('HH:mm'), by: entry.updated_by })
  }
  if (!marks.length) return null
  return marks.reduce((a, b) => (b.at > a.at ? b : a))
}

// Đường dẫn Giai đoạn › Hạng mục › việc cha, bỏ phần trùng tên Công việc / trùng nhau liền kề
const fold = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const pathCrumbs = (path, name) => {
  const parts = String(path || '').split(' › ').map((x) => x.trim()).filter(Boolean)
  const out = []
  parts.forEach((part) => {
    if (fold(part) === fold(name)) return
    if (out.length && fold(out[out.length - 1]) === fold(part)) return
    out.push(part)
  })
  return out.join(' › ')
}

// Ô % tự do (0–100) của một Công việc lá — lưu khi rời ô / Enter, chỉ khi số đổi
function ProgressInput({ value, busy, onCommit }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => { setDraft(value) }, [value])
  const commit = () => {
    const next = draft === null || draft === undefined || draft === '' ? value : Math.round(Number(draft))
    if (Number.isNaN(next) || next === value) { setDraft(value); return }
    onCommit(Math.min(100, Math.max(0, next))).then((ok) => { if (!ok) setDraft(value) })
  }
  return (
    <Tooltip title="Tiến độ Công việc — nhập số rồi bấm ra ngoài / Enter để lưu. 100% = hoàn thành">
      <InputNumber
        size="small"
        className="task-pdl__pct"
        min={0}
        max={100}
        precision={0}
        value={draft}
        disabled={busy}
        addonAfter="%"
        onChange={setDraft}
        onBlur={commit}
        onPressEnter={(e) => { e.target.blur() }}
      />
    </Tooltip>
  )
}

/**
 * Nhật ký công trình trên Bảng công việc: Công việc của dự án có người trên lưới ngày đang chọn, mỗi Công việc
 * một thẻ chứa mọi thao tác của người phụ trách (2026-12-05): % (ô tự do + nút nhanh, gợi ý «KH hôm nay» theo
 * calc_planned_progress), ghi chú tự lưu khi ngừng gõ, «Đã làm», nút 📷 tải ảnh gắn thẳng Công việc + ảnh nhỏ.
 * Đầu khối: «Đã cập nhật N/M Công việc» — thẻ chưa có ghi chú / ảnh / Đã làm / % có chấm cam.
 * Người thực hiện: chỉ xem Công việc có tên mình.
 */
export default function ProjectDayLog({
  projectId, day, today, crew = [], reloadKey = 0, canUpload = false, onUploadPhotos, onOpenPhoto, onEntries, onDayDone,
}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [drafts, setDrafts] = useState({})
  const [saving, setSaving] = useState('')
  const [noteState, setNoteState] = useState({})
  const [uploadingTask, setUploadingTask] = useState(null)
  const [extra, setExtra] = useState([])
  const [picking, setPicking] = useState(false)
  const timers = useRef({})
  const draftsRef = useRef({})
  draftsRef.current = drafts

  useEffect(() => () => { Object.values(timers.current).forEach(clearTimeout) }, [])

  const load = async () => {
    if (!projectId || !day) return
    setLoading(true)
    try {
      setData(await fetchProjectDayLog(projectId, day))
    } catch (err) {
      setData(null)
      message.error(errorText(err, 'Không tải được nhật ký Công việc'))
    } finally {
      setLoading(false)
    }
  }

  // Khối ảnh bên dưới cần biết ảnh nào đã nằm trong thẻ Công việc (chỉ hiện ảnh chung công trình)
  useEffect(() => {
    onEntries?.((data?.entries || []).map((e) => ({ id: e.task_id, name: e.task_name, photos: (e.photos || []).map((ph) => ph.id) })), Boolean(data?.can_write))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  useEffect(() => {
    Object.values(timers.current).forEach(clearTimeout)
    timers.current = {}
    setDrafts({})
    setNoteState({})
    setExtra([])
    setPicking(false)
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, day, reloadKey])

  const canWrite = Boolean(data?.can_write)
  const future = day > today
  const entries = useMemo(() => {
    const list = data?.entries || []
    const have = new Set(list.map((e) => e.task_id))
    const added = extra
      .filter((id) => !have.has(id))
      .map((id) => {
        const t = (data?.tasks || []).find((x) => x.id === id)
        return t ? {
          task_id: t.id, task_name: t.name, path: t.path, people: [], body: '', lines: [], photos: [], done: false,
          progress_now: t.progress ?? 0, progress_editable: Boolean(data?.can_progress), planned_today: null,
          has_log: false, added: true,
        } : null
      })
      .filter(Boolean)
    return [...list, ...added]
  }, [data, extra])

  const otherTasks = useMemo(() => {
    const have = new Set(entries.map((e) => e.task_id))
    return (data?.tasks || []).filter((t) => !have.has(t.id))
  }, [data, entries])

  const save = async (entry, patch) => {
    const key = entry.task_id
    if (patch.body !== undefined) setNoteState((cur) => ({ ...cur, [key]: 'saving' }))
    else setSaving(`${key}`)
    try {
      const next = await saveProjectDayLog({ projectId, taskId: key, workDate: day, ...patch })
      setData(next)
      if (patch.body !== undefined) {
        // Còn gõ tiếp trong lúc lưu → giữ bản nháp mới, lượt tự lưu sau sẽ ghi
        setDrafts((cur) => {
          if (cur[key] !== patch.body) return cur
          const copy = { ...cur }
          delete copy[key]
          return copy
        })
        setNoteState((cur) => ({ ...cur, [key]: `saved ${dayjs().format('HH:mm')}` }))
      }
      if (patch.done !== undefined) {
        const anyDone = (next.entries || []).some((e) => e.done)
        onDayDone?.(day, anyDone)
      }
      return true
    } catch (err) {
      if (patch.body !== undefined) setNoteState((cur) => ({ ...cur, [key]: 'error' }))
      message.error(errorText(err, 'Không lưu được nhật ký'))
      return false
    } finally {
      if (patch.body === undefined) setSaving('')
    }
  }

  // Ghi chú tự lưu sau khi ngừng gõ AUTOSAVE_MS; rời ô = lưu ngay
  const flushNote = (entry) => {
    const key = entry.task_id
    clearTimeout(timers.current[key])
    delete timers.current[key]
    const cur = draftsRef.current
    if (!Object.prototype.hasOwnProperty.call(cur, key)) return
    if (cur[key] === (entry.body || '')) return
    save(entry, { body: cur[key] })
  }
  const typeNote = (entry, value) => {
    const key = entry.task_id
    setDrafts((cur) => ({ ...cur, [key]: value }))
    setNoteState((cur) => ({ ...cur, [key]: 'typing' }))
    clearTimeout(timers.current[key])
    timers.current[key] = setTimeout(() => flushNote(entry), AUTOSAVE_MS)
  }

  const uploadPhotos = async (entry, files) => {
    if (!onUploadPhotos) return
    setUploadingTask(entry.task_id)
    try {
      const ok = await onUploadPhotos(files, entry.task_id)
      if (ok) await load()
    } finally {
      setUploadingTask(null)
    }
  }

  const noteHint = (key, dirty) => {
    const state = noteState[key]
    if (state === 'saving') return 'Đang lưu…'
    if (state === 'error') return 'Chưa lưu được — bấm ra ngoài để thử lại'
    if (dirty) return 'Đang gõ…'
    if (state?.startsWith('saved')) return `Đã lưu ${state.slice(6)}`
    return ''
  }

  const showStatus = canWrite && day <= today && entries.length > 0
  const updatedCount = entries.filter((e) => e.has_log).length

  if (!projectId) return null

  return (
    <div className="task-pdl">
      <Spin spinning={loading}>
        {showStatus ? (
          <div className={`task-pdl__status${updatedCount < entries.length ? ' is-todo' : ' is-done'}`}>
            Đã cập nhật <b>{updatedCount}/{entries.length}</b> Công việc {day === today ? 'hôm nay' : `ngày ${dayjs(day).format('DD/MM')}`}
            {' '}<HintIcon text="Công việc có chấm cam = ngày này chưa có ảnh, ghi chú hay cập nhật %. Không bắt buộc, chỉ để nhắc." />
          </div>
        ) : null}
        {!entries.length && !loading ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={canWrite ? 'Ngày này chưa có Công việc nào trên lưới phân công' : 'Ngày này bạn không có Công việc nào'}
          />
        ) : null}
        {entries.map((entry) => {
          const key = entry.task_id
          const hasDraft = Object.prototype.hasOwnProperty.call(drafts, key)
          const value = hasDraft ? drafts[key] : (entry.body || '')
          const dirty = hasDraft && drafts[key] !== (entry.body || '')
          const busy = saving === `${key}`
          const todo = showStatus && !entry.has_log && !dirty
          const now = entry.progress_now ?? 0
          const planned = entry.planned_today
          const late = behindPlan(now, planned)
          const photos = entry.photos || []
          const editable = canWrite && !future
          const meta = lastUpdate(entry)
          const changed = entry.progress && (entry.progress.before ?? 0) !== entry.progress.after
          const crumbs = pathCrumbs(entry.path, entry.task_name)
          return (
            <div key={key} className={`task-pdl__item${entry.missing ? ' is-missing' : ''}${todo ? ' is-todo' : ''}`}>
              <div className="task-pdl__title">
                <div className="task-pdl__titletext">
                  <div className="task-pdl__name">
                    {todo ? (
                      <Tooltip title="Chưa có ảnh / ghi chú / % / Đã làm cho ngày này">
                        <span className="task-pdl__dot" aria-label="Chưa cập nhật" />
                      </Tooltip>
                    ) : null}
                    {entry.task_name}
                  </div>
                  {crumbs ? <div className="task-muted task-pdl__crumbs">{crumbs}</div> : null}
                </div>
                <strong className="task-pdl__now">{now}%</strong>
              </div>
              <Tooltip title={planned !== null && planned !== undefined ? `Kế hoạch tới hôm nay ${planned}% (theo ngày bắt đầu – hạn, tính tới hết hôm qua)` : 'Tiến độ hiện tại'}>
                <div className="task-pdl__bar" aria-label={`Tiến độ ${now}%`}>
                  <i className={late ? 'is-late' : ''} style={{ width: `${Math.min(100, Math.max(0, now))}%` }} />
                  {planned !== null && planned !== undefined ? (
                    <b style={{ left: `${Math.min(100, Math.max(0, planned))}%` }} />
                  ) : null}
                </div>
              </Tooltip>
              {planned !== null && planned !== undefined ? (
                <div className={`task-pdl__plan${late ? ' is-late' : ''}`}>
                  KH hôm nay {planned}%{late ? ` · chậm ${planned - now} điểm` : ''}
                </div>
              ) : null}
              {sameAsCrew(entry.people, crew) ? null : (
                <div className="task-pdl__people">
                  {entry.people?.length
                    ? entry.people.map((p) => `${p.name}${p.shift && p.shift !== 'N' ? ` (${p.shift})` : ''}`).join(', ')
                    : <span className="task-muted">Không có trên lưới ngày này</span>}
                </div>
              )}
              {entry.progress_editable && !future ? (
                <div className="task-pdl__progress">
                  <ProgressInput value={now} busy={busy} onCommit={(progress) => save(entry, { progress })} />
                  {quickValues(now).map((v) => (v === 100 ? (
                    <Popconfirm
                      key={v}
                      title="Công việc đã xong?"
                      description="100% = Công việc hoàn thành"
                      okText="Hoàn thành"
                      cancelText="Chưa"
                      onConfirm={() => save(entry, { progress: 100 })}
                    >
                      <Button size="small" disabled={busy}>100%</Button>
                    </Popconfirm>
                  ) : (
                    <Button key={v} size="small" disabled={busy} onClick={() => save(entry, { progress: v })}>
                      {v === now + 10 ? '+10' : `${v}%`}
                    </Button>
                  )))}
                </div>
              ) : null}
              {(entry.lines || []).map((line, idx) => (
                <div key={idx} className="task-pdl__line">
                  {line.at ? <span className="task-muted">{line.at} </span> : null}{line.text}
                </div>
              ))}
              {editable ? (
                <Input.TextArea
                  value={value}
                  autoSize={{ minRows: 1, maxRows: 6 }}
                  maxLength={2000}
                  placeholder="Ghi chú: làm được gì, còn vướng gì… (tự lưu)"
                  onChange={(e) => typeNote(entry, e.target.value)}
                  onBlur={() => flushNote(entry)}
                />
              ) : entry.body || !entry.lines?.length ? (
                <div className="task-pdl__body">
                  {entry.body || <span className="task-muted">Chưa có nhật ký</span>}
                </div>
              ) : null}
              {photos.length ? (
                <div className="task-pdl__thumbs">
                  {photos.slice(0, THUMBS_SHOWN).map((photo) => (
                    <Thumb key={photo.id} photo={photo} onOpen={() => onOpenPhoto?.(photos, photo)} />
                  ))}
                  {photos.length > THUMBS_SHOWN ? (
                    <button
                      type="button"
                      className="task-pdl__thumb task-pdl__thumb--more"
                      onClick={() => onOpenPhoto?.(photos, photos[THUMBS_SHOWN])}
                    >
                      +{photos.length - THUMBS_SHOWN}
                    </button>
                  ) : null}
                </div>
              ) : null}
              <div className="task-pdl__actions">
                {editable ? (
                  <Checkbox
                    checked={Boolean(entry.done)}
                    disabled={busy}
                    onChange={(e) => save(entry, { done: e.target.checked })}
                  >
                    Đã làm
                  </Checkbox>
                ) : entry.done ? <span className="task-pdl__done">✓ Đã làm</span> : null}
                {editable && canUpload && onUploadPhotos ? (
                  <PhotoButton busy={uploadingTask === key} onFiles={(files) => uploadPhotos(entry, files)} />
                ) : null}
                <span className={`task-muted task-pdl__saved${noteState[key] === 'error' ? ' is-error' : ''}`}>
                  {noteHint(key, dirty) || [
                    changed ? `${entry.progress.before ?? 0}% → ${entry.progress.after}%` : '',
                    meta ? `Cập nhật ${meta.at}${meta.by ? ` · ${meta.by}` : ''}` : '',
                  ].filter(Boolean).join(' · ')}
                </span>
              </div>
            </div>
          )
        })}
        {canWrite && !future && otherTasks.length ? (
          picking ? (
            <Select
              showSearch
              autoFocus
              defaultOpen
              className="task-pdl__pick"
              placeholder="Chọn Công việc"
              optionFilterProp="label"
              options={otherTasks.map((t) => ({ value: t.id, label: t.path ? `${t.name} — ${t.path}` : t.name }))}
              onChange={(id) => { setExtra((cur) => [...cur, id]); setPicking(false) }}
              onBlur={() => setPicking(false)}
            />
          ) : (
            <Button type="dashed" size="small" icon={<PlusOutlined />} onClick={() => setPicking(true)}>
              Ghi cho Công việc khác
            </Button>
          )
        ) : null}
        {canWrite && future ? <div className="task-muted">Chỉ ghi nhật ký cho hôm nay hoặc ngày đã qua.</div> : null}
      </Spin>
      <Link to={`/projects/${projectId}?tab=log`} className="task-pdl__link">Xem nhật ký trên Bảng tiến độ</Link>
    </div>
  )
}
