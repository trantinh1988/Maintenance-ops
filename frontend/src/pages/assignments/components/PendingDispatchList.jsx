import { Button, Empty, Skeleton } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { StatusTag } from '../../../components/ui'
import './dispatchCalendar.css'

/**
 * Cột "Chưa điều phối" cạnh lịch tuần: đợt Quá hạn chưa có việc, lấy từ cùng dữ liệu bảng "Cần điều phối"
 * (`/maintenance-overview/dispatch/` → rows, backend đã xếp quá hạn lâu nhất trước).
 * "Điều phối" = mở form điền sẵn (handler sẵn có); "Xem tất cả" = mở bảng Cần điều phối.
 */
const SHOWN = 8

const PendingDispatchList = ({ rows = [], loading, canCreate, onDispatch, onShowAll }) => {
  const pending = rows.filter((r) => r.state === 'overdue' && !r.scheduled)
  const shown = pending.slice(0, SHOWN)
  const buildings = new Set(pending.map((r) => r.building_id)).size

  return (
    <section className="dcal-pending" aria-label="Chưa điều phối">
      <div className="dcal-pending-head">
        <strong>Chưa điều phối</strong>
        <span className="wqp-muted">{buildings} CT · quá hạn lâu nhất trước</span>
      </div>
      {loading && !rows.length ? (
        <Skeleton active paragraph={{ rows: 4 }} />
      ) : !shown.length ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có đợt quá hạn chưa điều phối" />
      ) : (
        <ul className="dcal-pending-list">
          {shown.map((r) => (
            <li key={`${r.building_id}-${r.system_type_id}-${r.dot}`} className="dcal-pending-item">
              <div className="dcal-pending-top">
                <strong>{r.building_name}</strong>
                {r.days != null && r.days < 0 && <StatusTag tone="danger">Quá {Math.abs(r.days)} ngày</StatusTag>}
              </div>
              <div className="wqp-muted">
                {[r.system_type_name, r.dot ? `Đợt ${r.dot}` : null, r.zone_name].filter(Boolean).join(' · ')}
              </div>
              {canCreate && (
                <Button size="small" type="primary" ghost icon={<PlusOutlined />} onClick={() => onDispatch(r)}>
                  Điều phối
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {pending.length > 0 && (
        <Button type="link" className="dcal-pending-more" onClick={onShowAll}>
          {pending.length > SHOWN ? `Xem tất cả ${pending.length} đợt →` : 'Mở bảng Cần điều phối →'}
        </Button>
      )}
    </section>
  )
}

export default PendingDispatchList
