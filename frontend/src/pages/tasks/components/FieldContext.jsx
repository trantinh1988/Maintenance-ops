import { useEffect, useState } from 'react'
import { Button, Empty, Skeleton } from 'antd'
import { Link } from 'react-router-dom'
import {
  CameraOutlined,
  DownOutlined,
  HistoryOutlined,
  PhoneOutlined,
  ReloadOutlined,
  RightOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import StatusTag from '../../../components/ui/StatusTag'
import { EQUIPMENT_STATUS_LABELS, getEquipmentStatusTone } from '../../equipment/equipmentReportData'
import { EquipmentPhotoViewer, EquipmentThumb } from '../../equipment/components/EquipmentPhotoParts'
import { sourcePagePath } from '../../../utils/workLinks'
import { sourceMeta } from '../constants'
import { fetchTaskContext } from '../api'

/**
 * Bối cảnh hiện trường trong chi tiết việc (chỉ đọc) — API `staff-tasks/context/`.
 * Quyền theo Bảng công việc: người phụ trách không cần quyền Xem module nguồn.
 */

export const EQUIPMENT_SOURCES = new Set(['maintenance', 'incident', 'repair'])

const sameText = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase()

const errorText = (error) => error?.response?.data?.detail || 'Không tải được thông tin.'

function useContextPart(task, part, enabled = true) {
  const sourceType = task?.source_type
  const sourceId = task?.source_id
  const [state, setState] = useState({ data: null, loading: false, error: '' })
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (!enabled || !sourceType || !sourceId) return undefined
    let alive = true
    setState({ data: null, loading: true, error: '' })
    fetchTaskContext(sourceType, sourceId, part)
      .then((data) => { if (alive) setState({ data, loading: false, error: '' }) })
      .catch((error) => { if (alive) setState({ data: null, loading: false, error: errorText(error) }) })
    return () => { alive = false }
  }, [enabled, sourceType, sourceId, part, nonce])

  return { ...state, reload: () => setNonce((n) => n + 1) }
}

// Dòng thông tin phiếu (API overview) → nhóm hiển thị. Khóa không có ở đây = «Chi tiết phiếu».
const FACT_GROUP = {
  address: 'place',
  reported: 'time',
  received: 'time',
  deadline: 'time',
  actual: 'time',
  creator: 'time',
}

function InfoRow({ label, children, wide = false }) {
  return (
    <div className={`task-info__row${wide ? ' is-wide' : ''}`}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function InfoGroup({ title, children }) {
  const rows = (Array.isArray(children) ? children : [children]).flat().filter(Boolean)
  if (!rows.length) return null
  return (
    <div className="task-info__group">
      <div className="task-info__title">{title}</div>
      <dl className="task-info__rows">{rows}</dl>
    </div>
  )
}

/**
 * Khối thông tin của việc trong chi tiết — một khung, thứ tự cố định:
 * Nội dung → Địa điểm → Thời gian & phụ trách → Chi tiết phiếu → Liên hệ.
 * Dòng có sẵn trên việc hiện ngay; dòng của phiếu nguồn (API overview) bổ sung khi tải xong.
 */
export function TaskInfoPanel({ task, timeText }) {
  const { data, loading, error, reload } = useContextPart(task, 'overview')
  // Dòng phiếu trùng «Nội dung» (vd. Mô tả lỗi của sự cố = nội dung việc) thì bỏ — mỗi thông tin một chỗ.
  const summaryKey = sameText(task.summary)
  const facts = (data?.facts || []).filter((fact) => !summaryKey || sameText(fact.value) !== summaryKey)
  const factsOf = (group) => facts
    .filter((fact) => (FACT_GROUP[fact.key] || 'detail') === group)
    .map((fact) => (
      <InfoRow key={fact.key} label={fact.label} wide={fact.value.length > 40}>{fact.value}</InfoRow>
    ))
  const contact = data?.contact
  const handedOver = task.status === 'handed_over'
  // Mặc định thu gọn (người dùng chốt 2026-12-05): việc hằng ngày không cần đọc lại thông tin phiếu.
  // Dòng tóm tắt = công trình · thời gian; nút gọi khách vẫn hiện khi thu gọn.
  const [open, setOpen] = useState(false)
  const brief = [task.site_name, timeText].filter(Boolean).join(' · ')
  const callButton = contact?.phone ? (
    <Button size="small" icon={<PhoneOutlined />} href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}>
      {contact.phone}
    </Button>
  ) : null

  if (!open) {
    return (
      <div className="task-info is-collapsed">
        <button type="button" className="task-info__toggle" onClick={() => setOpen(true)} aria-expanded="false">
          <RightOutlined className="task-info__chevron" />
          <span className="task-info__toggle-title">Thông tin việc</span>
          <span className="task-info__brief">{brief}</span>
        </button>
        {callButton ? <div className="task-info__call">{contact.name ? <span className="task-muted">{contact.name}</span> : null}{callButton}</div> : null}
      </div>
    )
  }

  return (
    <div className="task-info">
      <button type="button" className="task-info__toggle" onClick={() => setOpen(false)} aria-expanded="true">
        <DownOutlined className="task-info__chevron" />
        <span className="task-info__toggle-title">Thông tin việc</span>
        <span className="task-info__brief">Thu gọn</span>
      </button>
      {task.summary ? (
        <div className="task-info__group">
          <div className="task-info__title">Nội dung</div>
          <p className="task-info__desc">{task.summary}</p>
        </div>
      ) : null}

      <InfoGroup title="Địa điểm">
        <InfoRow key="site" label="Công trình">
          {task.site_name || 'Chưa có công trình'}
          {task.zone_name ? <small>{task.zone_name}</small> : null}
        </InfoRow>
        {task.system_name ? <InfoRow key="system" label="Hệ thống">{task.system_name}</InfoRow> : null}
        {factsOf('place')}
      </InfoGroup>

      <InfoGroup title="Thời gian & phụ trách">
        <InfoRow key="time" label="Thời gian">{timeText}</InfoRow>
        {factsOf('time')}
        {task.assignee_name ? <InfoRow key="lead" label="Phụ trách">{task.assignee_name}</InfoRow> : null}
        {handedOver ? (
          <InfoRow key="handover" label="Chuyển giao cho">
            {task.handed_over_to_name || '—'}
            {task.handover_reason ? ` — ${task.handover_reason}` : ''}
            {task.handover_note ? <small>Đã làm: {task.handover_note}</small> : null}
          </InfoRow>
        ) : null}
      </InfoGroup>

      <InfoGroup title="Chi tiết phiếu">{factsOf('detail')}</InfoGroup>

      {contact ? (
        <InfoGroup title="Liên hệ">
          <InfoRow key="contact" label={contact.name || 'Khách'}>
            {contact.phone ? (
              <Button size="small" icon={<PhoneOutlined />} href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}>
                {contact.phone}
              </Button>
            ) : <span className="task-muted">Chưa có số điện thoại</span>}
          </InfoRow>
        </InfoGroup>
      ) : null}

      {loading ? <Skeleton active paragraph={{ rows: 2 }} title={false} className="task-info__loading" /> : null}
      {error ? (
        <div className="task-context__error">
          {error}
          <Button size="small" type="link" icon={<ReloadOutlined />} onClick={reload}>Thử lại</Button>
        </div>
      ) : null}
    </div>
  )
}

/** Ảnh thiết bị (tối đa 5) — bấm mở ảnh lớn, vuốt qua các ảnh. */
function EquipmentPhotoStrip({ equipmentId, photos }) {
  const [viewer, setViewer] = useState(null)
  return (
    <div className="task-context__equip-photos">
      {photos.map((p, i) => (
        <EquipmentThumb
          key={p.id}
          equipmentId={equipmentId}
          photoId={p.id}
          size={56}
          title={p.kind_label}
          onClick={() => setViewer(i)}
        />
      ))}
      {viewer !== null && (
        <EquipmentPhotoViewer equipmentId={equipmentId} photos={photos} index={viewer} onClose={() => setViewer(null)} />
      )}
    </div>
  )
}

function EquipmentList({ data }) {
  const items = data.items || []
  if (!items.length) {
    const reason = data.missing === 'system'
      ? 'Phiếu chưa chọn hệ thống nên chưa biết thiết bị liên quan.'
      : data.missing === 'building'
        ? 'Phiếu chưa gắn công trình trong danh mục.'
        : data.scope === 'system'
          ? `Chưa khai báo thiết bị ${data.system_name || ''} tại ${data.building_name || 'công trình này'}.`
          : 'Phiếu chưa ghi thiết bị.'
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={reason} />
  }
  return (
    <>
      {data.scope === 'system' ? (
        <div className="task-muted task-context__equip-head">
          {data.system_name} tại {data.building_name}: {data.total_rows} dòng · {data.total_quantity} thiết bị
          {data.truncated ? ` (hiện ${items.length} dòng đầu)` : ''}
        </div>
      ) : null}
      <ul className="task-context__equip">
        {items.map((item, index) => {
          const detail = [item.model && `Model ${item.model}`, item.serial_number && `SN ${item.serial_number}`, item.spec]
            .filter(Boolean).join(' · ')
          return (
          <li key={item.id || `row-${index}`}>
            <div className="task-context__equip-name">
              <strong>{item.name}</strong>
              {item.quantity > 1 ? <span className="task-context__qty">×{item.quantity}</span> : null}
              {item.status && item.status !== 'active' ? (
                <StatusTag tone={getEquipmentStatusTone(item.status)}>
                  {EQUIPMENT_STATUS_LABELS[item.status] || item.status}
                </StatusTag>
              ) : null}
            </div>
            {detail ? <div className="task-muted">{detail}</div> : null}
            {item.id && item.photos?.length ? (
              <EquipmentPhotoStrip equipmentId={item.id} photos={item.photos} />
            ) : null}
          </li>
          )
        })}
      </ul>
    </>
  )
}

/** Khu thu gọn trong chi tiết việc: chỉ tải dữ liệu khi người dùng bấm «Xem». */
function LazySection({ task, part, icon, title, children }) {
  const [open, setOpen] = useState(false)
  const taskKey = `${task?.source_type}:${task?.source_id}`
  useEffect(() => { setOpen(false) }, [taskKey])
  const { data, loading, error, reload } = useContextPart(task, part, open)
  return (
    // Cùng khung thu gọn với Thông tin việc / OT / Nhật ký (2026-12-10)
    <section className={`task-fold${open ? '' : ' is-collapsed'}`}>
      <button
        type="button"
        className="task-info__toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="task-info__chevron">{open ? <DownOutlined /> : <RightOutlined />}</span>
        <span className="task-info__toggle-title">{icon} {title}</span>
        <span className="task-info__brief">{open ? 'Thu gọn' : 'Bấm để xem'}</span>
      </button>
      {open ? (
        loading ? <Skeleton active paragraph={{ rows: 3 }} title={false} />
          : error ? (
            <div className="task-context__error">
              {error}
              <Button size="small" type="link" icon={<ReloadOutlined />} onClick={reload}>Thử lại</Button>
            </div>
          )
            : data ? children(data) : null
      ) : null}
    </section>
  )
}

/** Thiết bị của công trình + hệ thống (Bảo trì, Sự cố) hoặc của phiếu (Sửa chữa) — tải khi bấm mở. */
export function EquipmentSection({ task }) {
  if (!EQUIPMENT_SOURCES.has(task?.source_type)) return null
  const title = task.source_type === 'repair' ? 'Thiết bị cần sửa' : 'Thiết bị của hệ thống'
  return (
    <LazySection task={task} part="equipment" icon={<ToolOutlined />} title={title}>
      {(data) => <EquipmentList data={data} />}
    </LazySection>
  )
}

function PreviousList({ data }) {
  const items = data.items || []
  if (!items.length) {
    const reason = data.missing === 'building'
      ? 'Phiếu chưa gắn công trình trong danh mục nên chưa tra được lịch sử.'
      : `Chưa có việc nào đã xong ${data.system_name ? `của hệ thống ${data.system_name} ` : ''}tại công trình này.`
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={reason} />
  }
  return (
    <ul className="task-prev">
      {items.map((item) => {
        const source = sourceMeta(item.kind)
        const path = item.link === 'source' ? sourcePagePath({ kind: item.kind, id: item.id }) : null
        return (
          <li key={`${item.kind}:${item.id}`} className="task-prev__item" style={{ '--task-accent': source.color }}>
            <div className="task-prev__head">
              <span className="task-card__source"><i />{source.label}</span>
              <span className="task-muted">{item.date || '—'}</span>
            </div>
            <div className="task-prev__title">{item.title}</div>
            <div className="task-muted task-prev__meta">
              {item.leader_name ? <span><UserOutlined /> {item.leader_name}</span> : null}
              {item.photo_count ? <span><CameraOutlined /> {item.photo_count} ảnh</span> : null}
              {path ? <Link to={path}>Mở phiếu</Link> : null}
            </div>
            {item.result ? <p className="task-prev__result">{item.result}</p> : null}
          </li>
        )
      })}
    </ul>
  )
}

/** 3 lần làm gần nhất (đã xong) ở cùng công trình + hệ thống — Bảo trì, Sự cố, Sửa chữa. */
export function PreviousJobsSection({ task }) {
  if (!EQUIPMENT_SOURCES.has(task?.source_type)) return null
  return (
    <LazySection task={task} part="previous" icon={<HistoryOutlined />} title="Lần làm trước">
      {(data) => <PreviousList data={data} />}
    </LazySection>
  )
}
