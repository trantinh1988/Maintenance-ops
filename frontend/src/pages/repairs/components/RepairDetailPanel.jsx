import { useEffect, useState } from 'react'
import { Button, Popconfirm, Spin } from 'antd'
import { EditOutlined, FormOutlined, PhoneOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import DetailPanel from '../../../components/workQueue/DetailPanel'
import { StatusTag } from '../../../components/ui'
import CompletionInfo from '../../../components/workCompletion/CompletionInfo'
import PlanBaselineInfo from '../../../components/workCompletion/PlanBaselineInfo'
import api from '../../../utils/api'
import { formatVndCompact } from '../../repairRevenue/utils'
import { getRepairPlainTitle, isChargeableRepair } from '../utils'
import { useRepairPhotos } from '../hooks/useRepairPhotos'
import RepairPhotos from './RepairPhotos'
import {
  REPAIR_STEPS,
  repairEquipmentText,
  repairFlow,
  repairLocationText,
  repairPeopleDays,
} from '../repairQueueModel'

/**
 * Khung «Chi tiết sửa chữa» (chỉ xem): nằm cạnh hàng đợi (≥ 1200px) hoặc Drawer trên mobile (`inline={false}`).
 * Hiện ngay dữ liệu dòng hàng đợi (`item` = toRepairStepItem), rồi tải chi tiết phiếu để thêm: việc tiếp theo,
 * người × ngày trên lưới, báo cáo kỹ thuật, kế hoạch gốc / xác nhận hoàn thành, ảnh (WorkPhoto chung Bảng công việc).
 * Nút chính = đúng nút trên dòng hàng đợi (`item.actions`, theo `repairFlow`); sửa qua «Mở phiếu đầy đủ» / «Sửa».
 */
const fmtDate = (v) => (v && dayjs(v).isValid() ? dayjs(v).format('DD/MM/YYYY') : '—')
const fmtDay = (iso) => dayjs(iso).format('DD/MM')

function costLabel(record) {
  if (!isChargeableRepair(record)) return 'Không thu phí'
  const actual = Number(record.actual_cost) || 0
  const estimated = Number(record.estimated_cost) || 0
  if (actual > 0) return formatVndCompact(actual)
  if (estimated > 0) return `~${formatVndCompact(estimated)} (dự kiến)`
  return 'Thu phí · chưa nhập giá'
}

const Field = ({ label, children }) => (
  <div className="repair-detail-field">
    <div className="wqp-muted">{label}</div>
    <div className="repair-detail-value">{children || '—'}</div>
  </div>
)

function useRepairDetail(id) {
  const [detail, setDetail] = useState(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (!id) return undefined
    let alive = true
    setLoading(true)
    api.get(`/repairs/${id}/`)
      .then((res) => { if (alive) setDetail(res.data) })
      .catch(() => { if (alive) setDetail(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [id])
  return { detail, loading }
}

const RepairDetailPanel = ({ item, onClose, onOpenFull, inline = true, open = true }) => {
  const base = item?.record
  const { detail, loading } = useRepairDetail(base?.id)
  const photos = useRepairPhotos(base?.id || null)
  if (!base) return null
  // Dòng hàng đợi mới hơn (vừa bấm nút) thì giữ trạng thái của dòng; chi tiết bổ sung phần còn lại
  const r = detail && detail.id === base.id ? { ...detail, status: base.status, leader_name: base.leader_name } : base
  const flow = repairFlow(r)
  const step = flow.step
  const action = item.actions?.[0]
  const people = repairPeopleDays(detail)
  const leaderName = r.leader_name || null
  const done = ['completed', 'returned'].includes(r.status)

  const bigButton = { type: 'primary', block: true, size: 'large' }
  const renderAction = (props) => (action.confirm ? (
    <Popconfirm title={action.confirm} okText="Xác nhận" cancelText="Hủy" onConfirm={action.onClick}>
      <Button {...props}>{action.label}</Button>
    </Popconfirm>
  ) : (
    <Button {...props} onClick={action.onClick}>{action.label}</Button>
  ))
  const footer = !inline ? (action ? renderAction(bigButton) : null) : (
    <>
      {action && renderAction({ type: 'primary' })}
      {r.phone && <Button icon={<PhoneOutlined />} href={`tel:${r.phone}`}>Gọi khách</Button>}
      <Button icon={<FormOutlined />} onClick={() => onOpenFull(r)}>Mở phiếu đầy đủ</Button>
    </>
  )

  return (
    <DetailPanel
      inline={inline}
      open={open}
      title={r.code || `Phiếu #${r.id}`}
      onClose={onClose}
      footer={footer}
      extra={inline ? null : (
        <Button size="small" icon={<EditOutlined />} onClick={() => onOpenFull(r)}>Sửa</Button>
      )}
    >
      <div>
        <div className="repair-detail-title">{r.code ? getRepairPlainTitle(r) : item.title}</div>
        <div className="wqp-muted">{[r.building_name, r.system_type_name].filter(Boolean).join(' · ') || '—'}</div>
      </div>

      <div className="repair-detail-tags">
        {item.due && <StatusTag tone={item.due.tone} title={item.due.title}>{item.due.text}</StatusTag>}
        <StatusTag tone={step < 0 ? 'neutral' : 'info'}>{flow.caption}</StatusTag>
        {(item.tags || []).map((t) => <StatusTag key={t.text} tone={t.tone}>{t.text}</StatusTag>)}
      </div>

      {step >= 0 && step < REPAIR_STEPS.length - 1 && (
        <div className="repair-flow-banner"><b>Tiếp theo:</b><span className="repair-flow-next">{flow.hint}</span></div>
      )}

      <div className="repair-detail-grid">
        <Field label="Thiết bị">{repairEquipmentText(r)}</Field>
        <Field label="Nơi sửa">{repairLocationText(r)}</Field>
        <Field label="Ngày nhận">{fmtDate(r.created_at)}</Field>
        <Field label="Bắt đầu">{fmtDate(r.receive_date)}</Field>
        <Field label="Kết thúc dự kiến">{fmtDate(r.expected_return_date)}</Field>
        <Field label={done ? 'Hoàn thành' : 'Chi phí'}>{done ? fmtDate(r.actual_return_date) : costLabel(r)}</Field>
        {done && <Field label="Chi phí">{costLabel(r)}</Field>}
      </div>

      {(r.phone || r.address) && (
        <Field label="Liên hệ">
          {r.phone && <a href={`tel:${r.phone}`}><PhoneOutlined /> {r.phone}</a>}
          {r.phone && r.address ? ' · ' : null}
          {r.address}
        </Field>
      )}

      <Spin spinning={loading}>
        <div className="repair-detail-progress">
          <div className="wqp-section-title">Người làm</div>
          {leaderName && <div><b>Phụ trách:</b> {leaderName}</div>}
          {people.length ? (
            <ul className="repair-people">
              {people.map((p) => (
                <li key={p.id}>
                  <span className="repair-people-name">{p.name}</span>
                  <span className="wqp-muted">
                    {p.days.map((d) => `${fmtDay(d.date)}${d.code !== 'N' ? ` ${d.code}` : ''}`).join(', ')}
                    {` · ${String(p.total).replace('.', ',')} công`}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="wqp-muted">{detail ? 'Chưa xếp người trên lưới' : '—'}</div>
          )}
        </div>

        {r.technical_report && (
          <div className="repair-detail-progress">
            <div className="wqp-section-title">Báo cáo kỹ thuật</div>
            <div className="repair-detail-report">{r.technical_report}</div>
          </div>
        )}

        <div className="repair-detail-progress">
          <PlanBaselineInfo kind="repair" id={r.id} />
          {done && <CompletionInfo kind="repair" id={r.id} />}
        </div>

        <div className="repair-detail-progress">
          <div className="wqp-section-title">Ảnh</div>
          {photos.rows.length ? (
            <RepairPhotos repairId={r.id} photos={photos} groups={['before', 'during', 'after']} canUpload={false} compact />
          ) : (
            <div className="wqp-muted">{photos.loading ? 'Đang tải…' : 'Chưa có ảnh'}</div>
          )}
        </div>
      </Spin>
    </DetailPanel>
  )
}

export default RepairDetailPanel
