import { Tooltip } from 'antd'
import { FileDoneOutlined, FileExclamationOutlined } from '@ant-design/icons'
import { ROUND_META, formatDate, toneColor } from './drilldownModel'

function roundTip(r) {
  const meta = ROUND_META[r.status] || ROUND_META.planned
  return (
    <div className="dd-tip">
      <strong>
        Đợt {r.dot} · {meta.label}
      </strong>
      <div>Đến hạn {formatDate(r.due_date)}</div>
      {r.status === 'owed' && <div>HĐ đã hết hạn — đợt còn nợ, cần làm bù hoặc duyệt bỏ / gộp</div>}
      {r.owed && r.status !== 'owed' && <div>Làm bù sau khi HĐ hết hạn</div>}
      {r.status === 'done' && <div>Làm xong {formatDate(r.done_date || r.start)}</div>}
      {['scheduled', 'scheduled_late', 'in_progress'].includes(r.status) && <div>Lịch làm {formatDate(r.start)}</div>}
      {['scheduled', 'scheduled_late'].includes(r.status) && r.has_staff != null && (
        <div>{r.has_staff ? 'Có người làm — chưa tới ngày bắt đầu' : 'Lên lịch — lưới chưa có người'}</div>
      )}
      {r.waiver && (
        <div>
          {r.waiver.kind_label}: {r.waiver.reason}
          {r.waiver.by ? ` (duyệt: ${r.waiver.by})` : ''}
        </div>
      )}
      {r.leader && <div>Phụ trách: {r.leader}</div>}
      {r.status === 'done' && <div>{r.has_report ? 'Đã có biên bản' : 'Chưa có biên bản'}</div>}
    </div>
  )
}

/**
 * Dải tiến độ các đợt của hợp đồng: mỗi ô một đợt, màu theo trạng thái.
 * onSelect(round) — bấm ô (mở việc trên Điều phối / biên bản…), do trang quyết định.
 */
const RoundTrack = ({ rounds = [], onSelect, size = 'small' }) => {
  if (!rounds.length) return <span className="buildings-muted">Chưa có đợt</span>
  return (
    <div className={`dd-track dd-track--${size}`} role="list" aria-label="Tiến độ các đợt">
      {rounds.map((r) => {
        const meta = ROUND_META[r.status] || ROUND_META.planned
        const tone = toneColor(meta.tone)
        const filled = ['done', 'overdue', 'in_progress', 'scheduled_late', 'owed'].includes(r.status)
        return (
          <Tooltip key={r.dot} title={roundTip(r)}>
            <button
              type="button"
              role="listitem"
              className={`dd-round${filled ? ' is-filled' : ''}`}
              style={{ '--tone': tone }}
              onClick={onSelect ? () => onSelect(r) : undefined}
              aria-label={`Đợt ${r.dot}: ${meta.label}`}
            >
              <span className="dd-round-num">{r.dot}</span>
              {size === 'large' && <span className="dd-round-date">{formatDate(r.status === 'done' ? r.done_date || r.start : r.due_date).slice(0, 5)}</span>}
              {r.status === 'done' && r.has_report === false && (
                <FileExclamationOutlined className="dd-round-flag" />
              )}
              {r.status === 'done' && r.has_report && size === 'large' && <FileDoneOutlined className="dd-round-ok" />}
            </button>
          </Tooltip>
        )
      })}
    </div>
  )
}

export default RoundTrack
