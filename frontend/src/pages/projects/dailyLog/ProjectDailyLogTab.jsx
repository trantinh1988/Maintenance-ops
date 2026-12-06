/**
 * Tab Nhật ký công trình của dự án.
 * Một dòng = một Công việc × một ngày: người + ca từ lưới Phân công, ghi chú, ảnh hiện trường.
 * Ghi chú / ảnh do người phụ trách gửi từ Bảng công việc hoặc Telegram / Zalo; người phụ trách / người có
 * quyền Sửa dự án sửa, bổ sung ngay tại đây (GĐ2, `can_write` của API). % chỉ đổi trên Bảng tiến độ.
 * Khoảng ngày (2026-12-06): tối đa 186 ngày, lịch chấm ngày có nhật ký (xanh) / chỉ có người trên lưới (xám),
 * mốc chọn nhanh + «Toàn bộ nhật ký»; khoảng ngày có nhật ký của dự án nằm trong dấu «?» cạnh ô (`calendar`).
 * Xuất (GĐ4): Excel / PDF (các ngày liền nhau) theo đúng khoảng ngày + bộ lọc đang hiện (`dailyLogExport.js`).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Checkbox, DatePicker, Empty, Image, Input, message, Select, Spin, Tag, Tooltip } from 'antd'
import { CameraOutlined, CheckCircleFilled, EditOutlined } from '@ant-design/icons'
import { ExportMenu, ReloadButton, StatusTag } from '../../../components/ui'
import HintIcon from '../../../components/ui/HintIcon'
import { useMobilePhotoPreview } from '../../../components/photoPreview/MobilePhotoPreview'
import { fetchWorkPhotoBlob } from '../../tasks/api'
import { fetchProjectDailyLog, saveProjectDailyLogEntry } from '../api/projectApi'
import {
  MAX_DAYS,
  calendarMarks,
  dayTitle,
  defaultRange,
  entryNotes,
  filterDays,
  logSpanText,
  progressText,
  rangePresets,
  shiftLabel,
  tooLong,
} from './dailyLogModel'
import { exportDailyLogExcel, printDailyLog } from './dailyLogExport'
import dayjs from 'dayjs'
import './dailyLog.css'

const HINT = 'Mỗi dòng là một Công việc trong một ngày. Người làm và ca lấy từ lưới Phân công; ghi chú và ảnh do người phụ trách gửi từ Bảng công việc hoặc Telegram / Zalo, người phụ trách / người có quyền Sửa dự án sửa, bổ sung được ngay tại đây (nút bút). % tiến độ đổi trên Bảng tiến độ, mỗi lần đổi ghi % trước → sau vào nhật ký ngày đó. «Chưa có nhật ký» = ngày đã qua có người trên lưới mà chưa có ghi chú, ảnh hay xác nhận đã làm (không bắt buộc).'

function PhotoThumb({ photo }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let url = null
    let alive = true
    fetchWorkPhotoBlob(photo.id, 'thumb')
      .then((u) => {
        url = u
        if (alive) setSrc(u)
        else URL.revokeObjectURL(u)
      })
      .catch(() => {})
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [photo.id])
  const [full, setFull] = useState(null)
  const loadFull = () => {
    if (full) return
    fetchWorkPhotoBlob(photo.id, 'full').then(setFull).catch(() => {})
  }
  const title = [photo.at, photo.by, photo.caption].filter(Boolean).join(' · ')
  if (!src) return <div className="dl-thumb is-loading" title={title} />
  return (
    <Image
      className="dl-thumb"
      width={64}
      height={64}
      src={src}
      alt={photo.caption || 'Ảnh hiện trường'}
      title={title}
      preview={{ src: full || src, onVisibleChange: (v) => v && loadFull() }}
    />
  )
}

function Photos({ photos }) {
  const mobilePreview = useMobilePhotoPreview()
  if (!photos?.length) return null
  return (
    <Image.PreviewGroup preview={{ ...mobilePreview }}>
      <div className="dl-photos">
        {photos.map((p) => <PhotoThumb key={p.id} photo={p} />)}
      </div>
    </Image.PreviewGroup>
  )
}

function Notes({ notes }) {
  if (!notes.length) return null
  return (
    <ul className="dl-notes">
      {notes.map((n, i) => (
        <li key={i}>
          {n.at && <span className="dl-note-at">{n.at}</span>}
          <span className="dl-note-text">{n.text}</span>
        </li>
      ))}
    </ul>
  )
}

function EntryEditor({ entry, onSave, onCancel }) {
  const [body, setBody] = useState(entry.body || '')
  const [done, setDone] = useState(Boolean(entry.done))
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    const ok = await onSave({ body, done })
    setBusy(false)
    if (ok) onCancel()
  }
  return (
    <div className="dl-editor">
      <Input.TextArea
        value={body}
        autoFocus
        autoSize={{ minRows: 2, maxRows: 8 }}
        maxLength={2000}
        placeholder="Làm được gì, còn vướng gì…"
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="dl-editor-actions">
        <Checkbox checked={done} onChange={(e) => setDone(e.target.checked)}>Đã làm</Checkbox>
        <span className="dl-editor-spacer" />
        <Button size="small" onClick={onCancel} disabled={busy}>Hủy</Button>
        <Button size="small" type="primary" loading={busy} onClick={submit}>Lưu</Button>
      </div>
    </div>
  )
}

function EntryRow({ entry, editable, onSave }) {
  const notes = entryNotes(entry)
  const progress = progressText(entry.progress)
  const [editing, setEditing] = useState(false)
  return (
    <div className={`dl-entry${entry.missing ? ' is-missing' : ''}`}>
      <div className="dl-entry-head">
        <div className="dl-entry-title">
          <span className="dl-task">{entry.task_name}</span>
          {entry.path && <span className="dl-path">{entry.path}</span>}
        </div>
        <div className="dl-entry-tags">
          {entry.done && (
            <Tooltip title={[entry.done_by, entry.done_at].filter(Boolean).join(' · ')}>
              <StatusTag tone="success"><CheckCircleFilled /> Đã làm</StatusTag>
            </Tooltip>
          )}
          {progress && (
            <Tooltip title={[entry.progress.by, entry.progress.at].filter(Boolean).join(' · ')}>
              <Tag className="dl-chip">{progress}</Tag>
            </Tooltip>
          )}
          {entry.photos.length > 0 && (
            <span className="dl-count"><CameraOutlined /> {entry.photos.length}</span>
          )}
          {entry.missing && <StatusTag tone="warning">Chưa có nhật ký</StatusTag>}
          {editable && !editing && (
            <Tooltip title={entry.body ? 'Sửa ghi chú / Đã làm' : 'Ghi nhật ký'}>
              <Button size="small" type="text" icon={<EditOutlined />} onClick={() => setEditing(true)} />
            </Tooltip>
          )}
        </div>
      </div>
      {entry.people.length > 0 && (
        <div className="dl-people">
          {entry.people.map((p) => (
            <Tooltip key={p.id} title={shiftLabel(p.shift) ? `Ca ${shiftLabel(p.shift)}` : ''}>
              <span className="dl-person">
                {p.name}
                {p.shift && p.shift !== 'N' && <span className="dl-shift">{p.shift}</span>}
              </span>
            </Tooltip>
          ))}
        </div>
      )}
      {editing ? (
        <EntryEditor entry={entry} onSave={(payload) => onSave(entry, payload)} onCancel={() => setEditing(false)} />
      ) : (
        <Notes notes={notes} />
      )}
      <Photos photos={entry.photos} />
    </div>
  )
}

function DayBlock({ day, editable, onSave }) {
  const g = day.general
  return (
    <section className="dl-day">
      <header className="dl-day-head">
        <span className="dl-day-title">{dayTitle(day.date)}</span>
        <span className="dl-day-meta">
          {day.entries.length} công việc · {day.people_count} người
          {day.missing > 0 && <span className="dl-day-missing"> · {day.missing} chưa có nhật ký</span>}
        </span>
      </header>
      {g && (
        <div className="dl-general">
          <div className="dl-general-label">
            Ghi chú chung công trình
            {g.done && <StatusTag tone="success"><CheckCircleFilled /> Đã làm{g.done_by ? ` · ${g.done_by}` : ''}</StatusTag>}
          </div>
          <Notes notes={g.lines} />
          <Photos photos={g.photos} />
        </div>
      )}
      {day.entries.map((e) => (
        <EntryRow key={e.task_id} entry={e} editable={editable} onSave={(entry, payload) => onSave(day.date, entry, payload)} />
      ))}
    </section>
  )
}

export default function ProjectDailyLogTab({ projectId, project, refreshToken }) {
  const [range, setRange] = useState(defaultRange)
  const [taskId, setTaskId] = useState()
  const [userId, setUserId] = useState()
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!projectId || !range?.[0] || !range?.[1]) return
    setLoading(true)
    setError('')
    try {
      const res = await fetchProjectDailyLog(projectId, {
        from: range[0].format('YYYY-MM-DD'),
        to: range[1].format('YYYY-MM-DD'),
        ...(taskId ? { task: taskId } : {}),
        ...(userId ? { user: userId } : {}),
      })
      setData(res)
    } catch (err) {
      setError(err?.response?.data?.detail || 'Không tải được nhật ký.')
    } finally {
      setLoading(false)
    }
  }, [projectId, range, taskId, userId])

  useEffect(() => { load() }, [load, refreshToken])

  const days = useMemo(() => filterDays(data?.days, { onlyMissing }), [data, onlyMissing])
  const today = dayjs().format('YYYY-MM-DD')
  const calendar = data?.calendar
  const marks = useMemo(() => calendarMarks(calendar), [calendar])
  const presets = useMemo(() => rangePresets(calendar), [calendar])
  const rangeHint = (
    <>
      <div>{logSpanText(calendar)}</div>
      <div className="dl-hint-legend">
        <span><i className="dl-dot is-log" /> có nhật ký</span>
        <span><i className="dl-dot is-work" /> có người làm, chưa có nhật ký</span>
      </div>
      <div>Chọn nhanh ở cột trái của lịch («Toàn bộ nhật ký» = từ ngày đầu tới ngày gần nhất). Tối đa {MAX_DAYS} ngày mỗi lần xem.</div>
    </>
  )
  const cellRender = (current, info) => {
    if (info.type !== 'date') return info.originNode
    const mark = marks.get(current.format('YYYY-MM-DD'))
    return (
      <div className="ant-picker-cell-inner dl-cell">
        {current.date()}
        {mark && <i className={`dl-dot is-${mark}`} />}
      </div>
    )
  }

  const saveEntry = async (day, entry, payload) => {
    try {
      await saveProjectDailyLogEntry(projectId, entry.task_id, day, payload)
      message.success('Đã lưu nhật ký')
      load()
      return true
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không lưu được nhật ký')
      return false
    }
  }
  const summary = data?.summary

  const [exporting, setExporting] = useState(false)
  const runExport = async (kind) => {
    if (!data || !days.length) {
      message.info('Không có nhật ký để xuất trong khoảng này')
      return
    }
    setExporting(true)
    try {
      const res = kind === 'excel'
        ? await exportDailyLogExcel({ project, data, days })
        : await printDailyLog({ project, data, days })
      if (res?.reason === 'popup_blocked') message.warning('Trình duyệt chặn cửa sổ in — cho phép cửa sổ bật lên rồi thử lại')
      else if (res?.ok && kind === 'excel') message.success('Đã xuất Excel')
    } catch {
      message.error('Không xuất được nhật ký')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="dl">
      <div className="dl-toolbar">
        <div className="dl-filters">
          <span className="dl-range">
            <DatePicker.RangePicker
              value={range}
              format="DD/MM/YYYY"
              allowClear={false}
              inputReadOnly
              presets={presets}
              cellRender={cellRender}
              disabledDate={(current, { from } = {}) => tooLong(current, from)}
              onChange={(v) => v && setRange(v)}
            />
            <HintIcon title="Khoảng ngày có nhật ký" text={rangeHint} />
          </span>
          <Select
            allowClear
            showSearch
            placeholder="Công việc"
            className="dl-select"
            value={taskId}
            onChange={setTaskId}
            optionFilterProp="label"
            options={(data?.tasks || []).map((t) => ({ value: t.id, label: t.path ? `${t.name} · ${t.path}` : t.name }))}
          />
          <Select
            allowClear
            showSearch
            placeholder="Nhân sự"
            className="dl-select dl-select-person"
            value={userId}
            onChange={setUserId}
            optionFilterProp="label"
            options={(data?.people || []).map((p) => ({ value: p.id, label: p.name }))}
          />
          <Checkbox checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)}>
            Chỉ dòng chưa có nhật ký
          </Checkbox>
        </div>
        <div className="dl-filters">
          <HintIcon title="Nhật ký công trình" text={HINT} />
          <ExportMenu
            loading={exporting}
            disabled={!days.length}
            items={[
              { key: 'excel', label: 'Excel (mỗi dòng một Công việc × ngày)', onClick: () => runExport('excel') },
              { key: 'pdf', label: 'PDF / In', onClick: () => runExport('pdf') },
            ]}
          />
          <ReloadButton onClick={load} loading={loading} />
        </div>
      </div>
      {summary && (
        <div className="dl-summary">
          <span><strong>{summary.entries}</strong> lượt công việc</span>
          <span><strong>{summary.logged}</strong> đã có nhật ký</span>
          <span><strong>{summary.photos}</strong> ảnh</span>
          {summary.missing > 0 && <span className="dl-summary-warn"><strong>{summary.missing}</strong> chưa có nhật ký</span>}
        </div>
      )}
      {error && <Alert type="error" showIcon message={error} />}
      <Spin spinning={loading && !!data}>
        {!data && loading ? (
          <div className="dl-loading"><Spin /></div>
        ) : days.length ? (
          days.map((d) => (
            <DayBlock key={d.date} day={d} editable={Boolean(data?.can_write) && d.date <= today} onSave={saveEntry} />
          ))
        ) : (
          <Empty description={onlyMissing ? 'Không có dòng nào thiếu nhật ký' : 'Chưa có lịch hay nhật ký trong khoảng này'} />
        )}
      </Spin>
    </div>
  )
}
