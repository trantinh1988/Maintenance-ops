import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Drawer, Dropdown, Empty, Image, Spin, message } from 'antd'
import {
  AlertOutlined,
  AppstoreOutlined,
  CalendarOutlined,
  CameraOutlined,
  CheckOutlined,
  ExportOutlined,
  HomeOutlined,
  MoreOutlined,
  ProjectOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import api from '../../../../utils/api'
import { useAuthStore } from '../../../../store/authStore'
import { hasPermission } from '../../../../utils/permissions'
import { useIsMobile } from '../../../../hooks/useIsMobile'
import { useMobilePhotoPreview } from '../../../../components/photoPreview/MobilePhotoPreview'
import { StatusTag } from '../../../../components/ui'
import StepProgress from '../../../../components/workQueue/StepProgress'
import { PersonAvatar } from '../../../../components/people/PeopleCell'
import useCompleteWork from '../../../../components/workCompletion/useCompleteWork'
import { fetchWorkPhotoBlob, fetchWorkPhotos } from '../../../tasks/api'
import {
  WORK_KIND_LABELS,
  WORK_KIND_MODULES,
  buildingActivityPath,
  recordTargets,
  sourcePageLabel,
  sourcePagePath,
  tasksBoardPath,
} from '../../../../utils/workLinks'
import { toneColor } from '../../../incidentsRepairsOverview/overviewModel'
import {
  NEXT_LABELS,
  PEEK_ENDPOINTS,
  buildPeek,
  completeRequest,
  isLeaderOf,
  statusRequest,
} from './workPeekModel'
import './workPeek.css'

const KIND_ICON = {
  incident: <AlertOutlined />,
  repair: <ToolOutlined />,
  maintenance: <CalendarOutlined />,
  construction: <AppstoreOutlined />,
  project: <ProjectOutlined />,
}

const SHIFT_BADGE = { full: 'N', am: 'S', pm: 'C' }
const PHOTO_LIMIT = 4

const timeOf = (v) => (v && dayjs(v).isValid() ? dayjs(v).format('HH:mm') : null)

/**
 * Ảnh hiện trường gần nhất (tối đa 4) — ảnh cần JWT nên tải blob.
 * Bấm ảnh = xem ảnh lớn ngay tại chỗ (tải bản đầy đủ khi mở, chuyển qua lại giữa 4 ảnh);
 * ô «+N» = mở Bảng công việc để xem mọi ảnh.
 */
function RecentPhotos({ kind, id, onOpenAll }) {
  const [state, setState] = useState({ loading: true, items: [], total: 0 })
  const [viewer, setViewer] = useState(null) // { index, urls: [full | thumb] }
  const mobilePreview = useMobilePhotoPreview()
  const fullUrlsRef = useRef({})

  useEffect(() => {
    let cancelled = false
    const urls = []
    setState({ loading: true, items: [], total: 0 })
    ;(async () => {
      try {
        const list = await fetchWorkPhotos(kind, id)
        const sorted = [...list].sort((a, b) => String(b.taken_at || b.created_at).localeCompare(String(a.taken_at || a.created_at)))
        const top = sorted.slice(0, PHOTO_LIMIT)
        const items = await Promise.all(top.map(async (p) => {
          try {
            const url = await fetchWorkPhotoBlob(p.id, 'thumb')
            urls.push(url)
            return { ...p, url }
          } catch {
            return { ...p, url: null }
          }
        }))
        if (!cancelled) setState({ loading: false, items, total: list.length })
      } catch {
        if (!cancelled) setState({ loading: false, items: [], total: 0 })
      }
    })()
    return () => {
      cancelled = true
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [kind, id])

  // Bản đầy đủ giữ tới khi Drawer đóng (mở lại ảnh không tải lại)
  useEffect(() => () => {
    Object.values(fullUrlsRef.current).forEach((u) => URL.revokeObjectURL(u))
    fullUrlsRef.current = {}
  }, [])

  const openViewer = (index) => {
    const items = state.items
    setViewer({ index, urls: items.map((p) => fullUrlsRef.current[p.id] || p.url) })
    items.forEach((p, i) => {
      if (fullUrlsRef.current[p.id]) return
      fetchWorkPhotoBlob(p.id, 'full')
        .then((url) => {
          fullUrlsRef.current[p.id] = url
          setViewer((cur) => (cur ? { ...cur, urls: cur.urls.map((u, j) => (j === i ? url : u)) } : cur))
        })
        .catch(() => {})
    })
  }

  if (state.loading) return <div className="wpk-photos is-loading"><Spin size="small" /></div>
  if (!state.items.length) return <div className="wpk-muted">Chưa có ảnh hiện trường</div>
  return (
    <>
      <div className="wpk-photos">
        {state.items.map((p, i) => (
          <button
            type="button"
            key={p.id}
            className="wpk-photo"
            onClick={() => openViewer(i)}
            aria-label="Xem ảnh"
            title={[p.uploaded_by_name, p.taken_at ? dayjs(p.taken_at).format('DD/MM HH:mm') : null, p.caption].filter(Boolean).join(' · ')}
          >
            {p.url ? <img src={p.url} alt={p.caption || 'Ảnh hiện trường'} /> : <CameraOutlined />}
            <span>{dayjs(p.work_date).format('DD/MM')}</span>
          </button>
        ))}
        {state.total > state.items.length && onOpenAll && (
          <button type="button" className="wpk-photo is-more" onClick={onOpenAll} title="Xem mọi ảnh ở Bảng công việc">
            +{state.total - state.items.length}
          </button>
        )}
      </div>
      <Image.PreviewGroup
        items={(viewer?.urls || []).map((url, i) => ({ src: url || '', alt: state.items[i]?.caption || 'Ảnh hiện trường' }))}
        preview={{
          visible: Boolean(viewer),
          current: viewer?.index || 0,
          onChange: (index) => setViewer((cur) => (cur ? { ...cur, index } : cur)),
          onVisibleChange: (visible) => { if (!visible) setViewer(null) },
          ...mobilePreview,
          countRender: (current, total) => {
            const p = state.items[current - 1]
            const stamp = [
              p?.uploaded_by_name,
              p?.taken_at ? dayjs(p.taken_at).format('DD/MM/YYYY HH:mm') : (p?.work_date ? dayjs(p.work_date).format('DD/MM/YYYY') : null),
              p?.caption,
            ].filter(Boolean).join(' · ')
            return <span>{total > 1 ? `${current} / ${total}` : ''}{stamp ? `${total > 1 ? ' · ' : ''}${stamp}` : ''}</span>
          },
        }}
      >
        <span style={{ display: 'none' }} />
      </Image.PreviewGroup>
    </>
  )
}

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
const OT_TONE = { running: 'is-running', pending: 'is-pending', review: 'is-pending', confirm: 'is-pending', planned: 'is-planned', approved: 'is-approved' }

/**
 * Khối ngày của dòng lịch (Hôm nay / Lịch công tác): giờ, người theo ca (PT, nhãn OT), dấu hiện trường.
 * Ngày tương lai không hiện ảnh / «đã làm».
 */
function DayBlock({ record }) {
  const start = timeOf(record.incident_execution_datetime)
  const end = timeOf(record.incident_end_datetime)
  const people = (record.user_names || []).filter((u) => u && typeof u === 'object' && u.user_name)
  const field = record.field || {}
  const day = record.execution_date ? dayjs(record.execution_date) : dayjs()
  const isToday = day.isSame(dayjs(), 'day')
  const isFuture = day.isAfter(dayjs(), 'day')
  const title = isToday ? 'Hôm nay' : `${WEEKDAY[day.day()]} ${day.format('DD/MM/YYYY')}`
  return (
    <section className="wpk-section">
      <div className="wpk-section-title">{title}</div>
      <div className="wpk-today-line">
        {start
          ? <span className="wpk-strong">{end && end !== start ? `${start}–${end}` : start}</span>
          : record.time_label ? <span className="wpk-strong">{record.time_label}</span> : null}
        {!isFuture && (field.photos > 0 ? (
          <span title={field.first_photo_at ? `Ảnh đầu lúc ${field.first_photo_at}` : undefined}>
            <CameraOutlined /> {field.photos} ảnh
          </span>
        ) : <span className="wpk-muted"><CameraOutlined /> Chưa có ảnh</span>)}
        {!isFuture && (field.day_done
          ? <span className="wpk-ok"><CheckOutlined /> Đã làm {isToday ? 'hôm nay' : 'ngày này'}</span>
          : <span className="wpk-muted">Chưa đánh dấu đã làm</span>)}
        {isFuture && <span className="wpk-muted">Lịch sắp tới</span>}
      </div>
      {people.length > 0 ? (
        <div className="wpk-people">
          {people.map((u) => (
            <span
              key={u.user_id || u.user_name}
              className={`wpk-person${u.lead_only ? ' is-lead-only' : ''}`}
              title={u.lead_only ? 'Phụ trách — không có tên trên lưới ngày này' : undefined}
            >
              <PersonAvatar userId={u.user_id} name={u.user_name} size={22} />
              <span>{u.user_name}</span>
              {SHIFT_BADGE[u.shift] && <b className="wpk-shift">{SHIFT_BADGE[u.shift]}</b>}
              {u.lead && <b className="wpk-shift is-lead">PT</b>}
              {u.ot_label && <b className={`wpk-ot ${OT_TONE[u.ot_state] || ''}`}>{u.ot_label}</b>}
            </span>
          ))}
        </div>
      ) : <div className="wpk-warn">Chưa có người trên lưới ngày này</div>}
    </section>
  )
}

/**
 * Xem nhanh một việc từ trang Hôm nay (thay 3 modal cũ: phân công / sự cố / sửa chữa).
 *   target = { record }  — dòng «Việc hôm nay» / việc trên Lịch công tác (`jobPeekRecord`; có thể gom nhiều phiếu)
 *          | { kind, id } — một phiếu (Hàng đợi sự cố & sửa chữa)
 * fromSchedule = mở từ Lịch công tác (bỏ lối tắt «Lịch công tác hôm nay»).
 * Nút chính theo bước: Phân công (mở trang nguồn `&assign=1`) · Bắt đầu / Đã trả khách (gọi API ngay)
 * · Xác nhận hoàn thành (hộp «Hoàn thành lúc» ngay trên Dashboard). Nút phụ: Mở phiếu · Bảng công việc · Công trình.
 */
export default function WorkPeekDrawer({ open, target, onClose, onChanged, fromSchedule = false }) {
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const user = useAuthStore((s) => s.user)
  const { openComplete, completeModal } = useCompleteWork()

  const record = target?.record || null
  const targets = useMemo(() => {
    if (record) return recordTargets(record)
    return target?.kind && target?.id ? [{ kind: target.kind, id: target.id }] : []
  }, [record, target])
  const day = record?.execution_date || dayjs().format('YYYY-MM-DD')

  const [index, setIndex] = useState(0)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => { setIndex(0) }, [targets])

  const current = targets[index] || null

  useEffect(() => {
    if (!open || !current) {
      setData(null)
      return undefined
    }
    let cancelled = false
    setLoading(true)
    setFailed(false)
    api.get(PEEK_ENDPOINTS[current.kind](current.id))
      .then((res) => { if (!cancelled) setData(res.data) })
      .catch(() => { if (!cancelled) { setData(null); setFailed(true) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [open, current, reloadKey])

  const peek = useMemo(() => {
    if (!current || !data) return null
    return buildPeek(current.kind, data, { taskNames: record?.task_names })
  }, [current, data, record])

  const modules = current ? WORK_KIND_MODULES[current.kind] || [] : []
  const canEditSource = modules.some((m) => hasPermission(user, m, 'edit'))
  const canSeeTasks = hasPermission(user, 'tasks', 'view')
  const canSeeBuildings = hasPermission(user, 'buildings', 'view')
  const isLeader = isLeaderOf(user, peek)

  const go = useCallback((path) => {
    if (!path) return
    onClose?.()
    navigate(path)
  }, [navigate, onClose])

  const afterChange = useCallback(() => {
    setReloadKey((k) => k + 1)
    onChanged?.()
  }, [onChanged])

  const runNext = async () => {
    if (!peek?.next) return
    if (peek.next === 'assign') {
      go(sourcePagePath(current, { action: 'assign' }))
      return
    }
    if (peek.next === 'complete') {
      const req = completeRequest(peek, data)
      if (!req) return
      openComplete({
        kind: peek.kind,
        id: peek.id,
        title: req.title,
        submit: (completedAt) => req.submit(api, completedAt),
        onDone: afterChange,
      })
      return
    }
    const req = statusRequest(peek)
    if (!req) return
    setBusy(true)
    try {
      await api.patch(req.path, req.body)
      message.success(req.ok)
      afterChange()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không cập nhật được trạng thái')
    } finally {
      setBusy(false)
    }
  }

  // Phân công / Bắt đầu / Đã trả khách cần quyền Sửa module nguồn;
  // Xác nhận hoàn thành: người phụ trách (việc của mình) hoặc quyền Sửa (xác nhận thay) — backend kiểm lại
  const showNext = Boolean(peek?.next) && (canEditSource || (peek.next === 'complete' && isLeader))
  const sourcePath = current ? sourcePagePath(current) : null
  const tasksPath = current && canSeeTasks ? tasksBoardPath(current, day) : null
  const buildingPath = canSeeBuildings ? buildingActivityPath(peek?.buildingId || record?.building_id) : null

  const moreItems = [
    tasksPath && isMobile ? { key: 'tasks', label: 'Bảng công việc', onClick: () => go(tasksPath) } : null,
    buildingPath ? { key: 'building', icon: <HomeOutlined />, label: 'Mọi việc của công trình', onClick: () => go(buildingPath) } : null,
    record && !fromSchedule && hasPermission(user, 'hr_schedule', 'view')
      ? { key: 'schedule', icon: <CalendarOutlined />, label: 'Lịch công tác hôm nay', onClick: () => go(`/reports/employee?date=${day}`) }
      : null,
  ].filter(Boolean)

  const footer = peek ? (
    <div className="wpk-footer">
      {showNext && (
        <Button type="primary" loading={busy} onClick={runNext} className="wpk-next">
          {NEXT_LABELS[peek.next]}
        </Button>
      )}
      <div className="wpk-footer-links">
        {sourcePath && (
          // Tiêu đề Drawer đã ghi loại việc → nhãn ngắn «Mở phiếu» để cả hàng nút vừa một dòng
          <Button icon={<ExportOutlined />} title={sourcePageLabel(peek.kind)} onClick={() => go(sourcePath)}>
            {peek.kind === 'project' ? 'Mở dự án' : 'Mở phiếu'}
          </Button>
        )}
        {tasksPath && !isMobile && <Button onClick={() => go(tasksPath)}>Bảng công việc</Button>}
        {moreItems.length > 0 && (
          <Dropdown menu={{ items: moreItems }} trigger={['click']} placement="topRight">
            <Button icon={<MoreOutlined />} aria-label="Thêm" />
          </Dropdown>
        )}
      </div>
    </div>
  ) : null

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        placement={isMobile ? 'bottom' : 'right'}
        width={isMobile ? undefined : 520}
        height={isMobile ? '88%' : undefined}
        destroyOnClose
        className="wpk-drawer"
        title={peek ? (
          <div className="wpk-head">
            <div className="wpk-kind">
              {KIND_ICON[peek.kind]} {WORK_KIND_LABELS[peek.kind]} · <span>{peek.code}</span>
            </div>
            <div className="wpk-title">{peek.title}</div>
            {peek.place && <div className="wpk-place">{peek.place}</div>}
          </div>
        ) : (current ? WORK_KIND_LABELS[current.kind] : 'Chi tiết việc')}
        footer={footer}
      >
        {targets.length > 1 && (
          <div className="wpk-refs" role="tablist" aria-label="Phiếu trong dòng">
            <div className="wpk-section-title">{targets.length} phiếu cùng công trình hôm nay</div>
            {targets.map((t, i) => (
              <button
                type="button"
                role="tab"
                aria-selected={i === index}
                key={`${t.kind}:${t.id}:${t.projectTaskId || ''}`}
                className={`wpk-ref${i === index ? ' is-active' : ''}`}
                onClick={() => setIndex(i)}
              >
                {t.label || `${WORK_KIND_LABELS[t.kind]} #${t.id}`}
              </button>
            ))}
          </div>
        )}

        {loading && !peek ? (
          <div className="wpk-loading"><Spin /> <span>Đang tải…</span></div>
        ) : !peek ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={failed ? 'Không tải được phiếu (đã xóa hoặc không có quyền xem)' : 'Không có dữ liệu'} />
        ) : (
          <>
            <div className="wpk-state">
              <StatusTag tone={peek.status.tone}>{peek.status.label}</StatusTag>
              {peek.due && (
                <span className="wpk-due" style={{ color: toneColor(peek.due.tone) }} title={peek.due.title}>
                  {peek.due.text}
                </span>
              )}
            </div>
            {peek.steps.length > 0 && (
              <StepProgress steps={peek.steps} current={peek.step} caption={peek.stepCaption} />
            )}

            {record && <DayBlock record={record} />}

            <section className="wpk-section">
              <div className="wpk-section-title">Phụ trách · nhân sự</div>
              {peek.leader ? (
                <div className="wpk-person is-lead">
                  <PersonAvatar userId={peek.leader.id} name={peek.leader.name} size={26} />
                  <span className="wpk-strong">{peek.leader.name}</span>
                  <span className="wpk-muted">phụ trách</span>
                </div>
              ) : <div className="wpk-warn">Chưa có người phụ trách</div>}
              {peek.staff.length > 0 && <div className="wpk-staff">NV: {peek.staff.join(', ')}</div>}
            </section>

            {peek.facts.length > 0 && (
              <dl className="wpk-facts">
                {peek.facts.map((f) => (
                  <div key={f.key} className={`wpk-fact${String(f.value).length > 40 ? ' is-full' : ''}`}>
                    <dt>{f.label}</dt>
                    <dd>{f.value}</dd>
                  </div>
                ))}
              </dl>
            )}

            {peek.description && (
              <section className="wpk-section">
                <div className="wpk-section-title">{peek.kind === 'incident' ? 'Mô tả lỗi' : peek.kind === 'project' ? 'Phạm vi' : 'Mô tả'}</div>
                <div className="wpk-desc">{peek.description}</div>
              </section>
            )}

            {canSeeTasks && (
              <section className="wpk-section">
                <div className="wpk-section-title">Ảnh hiện trường gần nhất</div>
                <RecentPhotos kind={peek.kind} id={peek.id} onOpenAll={tasksPath ? () => go(tasksPath) : null} />
              </section>
            )}
          </>
        )}
      </Drawer>
      {completeModal}
    </>
  )
}
