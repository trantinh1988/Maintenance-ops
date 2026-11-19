import { Button, Popconfirm } from 'antd'
import { EditOutlined, FormOutlined, PhoneOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import DetailPanel from '../../../components/workQueue/DetailPanel'
import { StatusTag } from '../../../components/ui'
import { formatVndCompact } from '../../repairRevenue/utils'
import { isChargeableRepair } from '../utils'
import {
  REPAIR_STEPS,
  repairEquipmentText,
  repairLocationText,
  repairStep,
  repairStepCaption,
} from '../repairQueueModel'

/**
 * Khung chi tiết phiếu sửa chữa nằm cạnh hàng đợi (≥ 1200px). Chỉ hiển thị dữ liệu của dòng hàng đợi
 * (`item` = toRepairStepItem) — không gọi API; sửa / nhập kết quả qua "Mở phiếu đầy đủ" (RepairDrawer).
 * Nút chính = đúng nút trên dòng hàng đợi (`item.actions`).
 * `inline={false}` (mobile, 2026-11-19) = Drawer cùng kiểu chi tiết Sự cố: «Sửa» ở góc trên, chân chỉ một nút chính
 * lớn (Phân công / Bắt đầu sửa / Xác nhận hoàn thành / Đã trả khách); gọi khách bằng số điện thoại trong phần Liên hệ.
 */
const fmtDate = (v) => (v && dayjs(v).isValid() ? dayjs(v).format('DD/MM/YYYY') : '—')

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

const RepairDetailPanel = ({ item, onClose, onOpenFull, inline = true, open = true }) => {
  const r = item?.record
  if (!r) return null
  const step = repairStep(r)
  const names = Array.isArray(r.assigned_to_names) ? r.assigned_to_names.filter(Boolean) : []
  const action = item.actions?.[0]

  const bigButton = { type: 'primary', block: true, size: 'large' }
  const footer = !inline ? (action ? (action.confirm ? (
    <Popconfirm title={action.confirm} okText="Xác nhận" cancelText="Hủy" onConfirm={action.onClick}>
      <Button {...bigButton}>{action.label}</Button>
    </Popconfirm>
  ) : (
    <Button {...bigButton} onClick={action.onClick}>{action.label}</Button>
  )) : null) : (
    <>
      {action && (action.confirm ? (
        <Popconfirm title={action.confirm} okText="Xác nhận" cancelText="Hủy" onConfirm={action.onClick}>
          <Button type="primary">{action.label}</Button>
        </Popconfirm>
      ) : (
        <Button type="primary" onClick={action.onClick}>{action.label}</Button>
      ))}
      {r.phone && <Button icon={<PhoneOutlined />} href={`tel:${r.phone}`}>Gọi khách</Button>}
      <Button icon={<FormOutlined />} onClick={() => onOpenFull(r)}>Mở phiếu đầy đủ</Button>
    </>
  )

  return (
    <DetailPanel
      inline={inline}
      open={open}
      title={`Phiếu #${r.id}`}
      onClose={onClose}
      footer={footer}
      extra={inline ? null : (
        <Button size="small" icon={<EditOutlined />} onClick={() => onOpenFull(r)}>Sửa</Button>
      )}
    >
      <div>
        <div className="repair-detail-title">{item.title}</div>
        <div className="wqp-muted">{[r.building_name, r.system_type_name].filter(Boolean).join(' · ') || '—'}</div>
      </div>

      <div className="repair-detail-tags">
        {item.due && <StatusTag tone={item.due.tone} title={item.due.title}>{item.due.text}</StatusTag>}
        <StatusTag tone={step < 0 ? 'neutral' : 'info'}>{repairStepCaption(r)}</StatusTag>
        {(item.tags || []).map((t) => <StatusTag key={t.text} tone={t.tone}>{t.text}</StatusTag>)}
      </div>

      <div className="repair-detail-grid">
        <Field label="Kỹ thuật viên">
          {r.leader_name || names[0]}
          {names.filter((n) => n !== (r.leader_name || names[0])).length > 0 && (
            <div className="wqp-muted">
              Cùng làm: {names.filter((n) => n !== (r.leader_name || names[0])).join(', ')}
            </div>
          )}
        </Field>
        <Field label="Nơi sửa">{repairLocationText(r)}</Field>
        <Field label="Ngày nhận">{fmtDate(r.receive_date)}</Field>
        <Field label="Chi phí">{costLabel(r)}</Field>
        <Field label="Hẹn xong">{fmtDate(r.expected_return_date)}</Field>
        <Field label="Ngày trả / xong">{fmtDate(r.actual_return_date)}</Field>
      </div>

      <Field label="Thiết bị">{repairEquipmentText(r)}</Field>
      {(r.phone || r.address) && (
        <Field label="Liên hệ">
          {r.phone && <a href={`tel:${r.phone}`}><PhoneOutlined /> {r.phone}</a>}
          {r.phone && r.address ? ' · ' : null}
          {r.address}
        </Field>
      )}

      {step >= 0 && (
        <div className="repair-detail-progress">
          <div className="wqp-section-title">Tiến trình</div>
          <ol className="wqp-timeline">
            {REPAIR_STEPS.map((label, i) => {
              const state = i < step || step === REPAIR_STEPS.length - 1 ? 'done' : i === step ? 'current' : ''
              return (
                <li key={label} className={`wqp-timeline-item${state ? ` is-${state}` : ''}`}>
                  <span className="wqp-timeline-dot" />
                  <div>
                    <div className="wqp-timeline-label">{label}</div>
                    <div className="wqp-muted">
                      {state === 'done' ? 'Đã xong' : state === 'current' ? 'Bước hiện tại' : 'Chưa tới'}
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </DetailPanel>
  )
}

export default RepairDetailPanel
