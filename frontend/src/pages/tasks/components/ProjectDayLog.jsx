import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Checkbox, Empty, Input, message, Select, Spin, Tag, Tooltip, Upload } from 'antd'
import { CameraOutlined, PlusOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { fetchProjectDayLog, saveProjectDayLog, uploadWorkPhoto } from '../api'

// Người của Công việc trùng «Người làm» của ngày (đã hiện ở đầu khối) → không lặp lại tên trên thẻ
const sameAsCrew = (people, crew) => {
  if (!people?.length || !crew?.length) return false
  const a = new Set(people.filter((p) => !p.shift || p.shift === 'N').map((p) => p.name))
  if (a.size !== people.length) return false
  const b = new Set(crew)
  return a.size === b.size && [...a].every((n) => b.has(n))
}

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

/**
 * Nhật ký công trình trên Bảng công việc (GĐ2): Công việc của dự án có người trên lưới ngày đang chọn.
 * Người phụ trách: ghi chú (một ô / Công việc), «Đã làm», ảnh gắn thẳng vào Công việc. Không đổi % ở đây
 * (chỉ trên Bảng tiến độ). Người thực hiện: chỉ xem Công việc có tên mình.
 */
export default function ProjectDayLog({ projectId, day, today, crew = [], canUpload, phase = 'during', onPhotosChanged, onDayDone }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [drafts, setDrafts] = useState({})
  const [saving, setSaving] = useState('')
  const [extra, setExtra] = useState([])
  const [picking, setPicking] = useState(false)
  const uploads = useRef(0)
  const [uploading, setUploading] = useState(0)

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

  useEffect(() => {
    setDrafts({})
    setExtra([])
    setPicking(false)
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, day])

  const canWrite = Boolean(data?.can_write)
  const future = day > today
  const entries = useMemo(() => {
    const list = data?.entries || []
    const have = new Set(list.map((e) => e.task_id))
    const added = extra
      .filter((id) => !have.has(id))
      .map((id) => {
        const t = (data?.tasks || []).find((x) => x.id === id)
        return t ? { task_id: t.id, task_name: t.name, path: t.path, people: [], body: '', lines: [], photos: [], done: false, progress_now: null } : null
      })
      .filter(Boolean)
    return [...list, ...added]
  }, [data, extra])

  const otherTasks = useMemo(() => {
    const have = new Set(entries.map((e) => e.task_id))
    return (data?.tasks || []).filter((t) => !have.has(t.id))
  }, [data, entries])

  const save = async (entry, patch) => {
    setSaving(`${entry.task_id}`)
    try {
      const next = await saveProjectDayLog({ projectId, taskId: entry.task_id, workDate: day, ...patch })
      setData(next)
      if (patch.body !== undefined) setDrafts((cur) => {
        const copy = { ...cur }
        delete copy[entry.task_id]
        return copy
      })
      if (patch.done !== undefined) {
        const anyDone = (next.entries || []).some((e) => e.done)
        onDayDone?.(day, anyDone)
      }
      return true
    } catch (err) {
      message.error(errorText(err, 'Không lưu được nhật ký'))
      return false
    } finally {
      setSaving('')
    }
  }

  const beforeUpload = (entry) => (file) => {
    uploads.current += 1
    setUploading(uploads.current)
    uploadWorkPhoto({
      sourceType: 'project', sourceId: projectId, workDate: day, phase, file,
      projectTaskId: entry.task_id,
    })
      .then(() => message.success(`Đã gắn ảnh vào «${entry.task_name}»`))
      .catch((err) => message.error(errorText(err, `Không tải được ảnh ${file.name}`)))
      .finally(() => {
        uploads.current -= 1
        setUploading(uploads.current)
        if (uploads.current === 0) {
          load()
          onPhotosChanged?.()
        }
      })
    return false
  }

  if (!projectId) return null

  return (
    <div className="task-pdl">
      <Spin spinning={loading || uploading > 0}>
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
          return (
            <div key={key} className={`task-pdl__item${entry.missing ? ' is-missing' : ''}`}>
              <div className="task-pdl__title">
                <div>
                  <div className="task-pdl__name">{entry.task_name}</div>
                  {entry.path ? <div className="task-muted">{entry.path}</div> : null}
                </div>
                <Tooltip title="Tiến độ hiện tại — đổi trên Bảng tiến độ">
                  <Tag>{entry.progress_now ?? 0}%</Tag>
                </Tooltip>
              </div>
              {sameAsCrew(entry.people, crew) ? null : (
              <div className="task-pdl__people">
                {entry.people?.length
                  ? entry.people.map((p) => `${p.name}${p.shift && p.shift !== 'N' ? ` (${p.shift})` : ''}`).join(', ')
                  : <span className="task-muted">Không có trên lưới ngày này</span>}
              </div>
              )}
              {entry.progress ? (
                <div className="task-muted">
                  Tiến độ {entry.progress.before ?? 0}% → {entry.progress.after}%
                  {entry.progress.by ? ` · ${entry.progress.by}` : ''}{entry.progress.at ? ` ${entry.progress.at}` : ''}
                </div>
              ) : null}
              {(entry.lines || []).map((line, idx) => (
                <div key={idx} className="task-pdl__line">
                  {line.at ? <span className="task-muted">{line.at} </span> : null}{line.text}
                </div>
              ))}
              {canWrite && !future ? (
                <>
                  <Input.TextArea
                    value={value}
                    autoSize={{ minRows: 2, maxRows: 6 }}
                    maxLength={2000}
                    placeholder="Làm được gì, còn vướng gì…"
                    onChange={(e) => setDrafts((cur) => ({ ...cur, [key]: e.target.value }))}
                    onBlur={() => { if (dirty) save(entry, { body: value }) }}
                  />
                  <div className="task-pdl__actions">
                    <Checkbox
                      checked={Boolean(entry.done)}
                      disabled={busy}
                      onChange={(e) => save(entry, { done: e.target.checked })}
                    >
                      Đã làm
                    </Checkbox>
                    {canUpload ? (
                      <Upload accept="image/*" multiple showUploadList={false} beforeUpload={beforeUpload(entry)}>
                        <Button size="small" icon={<CameraOutlined />}>
                          Ảnh{entry.photos?.length ? ` · ${entry.photos.length}` : ''}
                        </Button>
                      </Upload>
                    ) : null}
                    {dirty ? (
                      <Button size="small" type="primary" loading={busy} onClick={() => save(entry, { body: value })}>
                        Lưu
                      </Button>
                    ) : null}
                    {entry.done && entry.done_by ? <span className="task-muted">✓ {entry.done_by} {entry.done_at}</span> : null}
                  </div>
                </>
              ) : (
                <>
                  <div className="task-pdl__body">
                    {entry.body || (!entry.lines?.length ? <span className="task-muted">Chưa có nhật ký</span> : null)}
                  </div>
                  <div className="task-muted">
                    {entry.done ? `✓ Đã làm${entry.done_by ? ` · ${entry.done_by}` : ''}` : ''}
                    {entry.photos?.length ? `${entry.done ? ' · ' : ''}📷 ${entry.photos.length}` : ''}
                  </div>
                </>
              )}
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
