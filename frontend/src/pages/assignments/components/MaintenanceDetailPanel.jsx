import { Button, Popconfirm } from 'antd'
import { EyeOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import DetailPanel from '../../../components/workQueue/DetailPanel'
import StepProgress from '../../../components/workQueue/StepProgress'
import { StatusTag } from '../../../components/ui'

/**
 * Khung chi tiết việc bảo trì cạnh hàng đợi (≥ 1200px). Chỉ hiển thị dữ liệu dòng hàng đợi
 * (`item` = toMaintenanceStepItem) — không gọi API; xem đủ / nghiệm thu qua "Mở chi tiết" (modal sẵn có).
 * Nút chính = đúng nút trên dòng hàng đợi (`item.actions`).
 */
const fmt = (v) => (v && dayjs(v).isValid() ? dayjs(v).format('DD/MM/YYYY') : '—')

const Field = ({ label, children }) => (
  <div className="wqp-dfield">
    <div className="wqp-muted">{label}</div>
    <div className="wqp-dvalue">{children || '—'}</div>
  </div>
)

const MaintenanceDetailPanel = ({ item, onClose, onOpenFull }) => {
  const r = item?.record
  if (!r) return null
  const staff = (r.assignments || []).map((a) => a.user_name).filter(Boolean)
  const action = item.actions?.[0]

  const footer = (
    <>
      {action && (action.confirm ? (
        <Popconfirm title={action.confirm} okText="Xác nhận" cancelText="Hủy" onConfirm={action.onClick}>
          <Button type="primary">{action.label}</Button>
        </Popconfirm>
      ) : (
        <Button type="primary" onClick={action.onClick}>{action.label}</Button>
      ))}
      <Button icon={<EyeOutlined />} onClick={() => onOpenFull(r)}>Mở chi tiết</Button>
    </>
  )

  return (
    <DetailPanel inline open title={r.building_name || 'Việc bảo trì'} onClose={onClose} footer={footer}>
      <div>
        <div className="wqp-dtitle">{r.system_type_name || 'Bảo trì'}</div>
        <div className="wqp-muted">
          {[r.category_name, r.so_thu_tu_dot ? `Đợt ${r.so_thu_tu_dot}` : null].filter(Boolean).join(' · ') || '—'}
        </div>
      </div>

      <div className="wqp-dtags">
        {item.due && <StatusTag tone={item.due.tone} title={item.due.title}>{item.due.text}</StatusTag>}
        {!r.leader_name && item.group !== 'done' && <StatusTag tone="warning">Chưa có phụ trách</StatusTag>}
      </div>

      <StepProgress steps={item.steps} current={item.step} showLabels />

      <div className="wqp-dgrid">
        <Field label="Người phụ trách">{r.leader_name}</Field>
        <Field label="Nhân viên">{staff.join(', ')}</Field>
        <Field label="Ngày bắt đầu">{fmt(r.execution_date)}</Field>
        <Field label="Ngày kết thúc">{fmt(r.end_date)}</Field>
      </div>
    </DetailPanel>
  )
}

export default MaintenanceDetailPanel
