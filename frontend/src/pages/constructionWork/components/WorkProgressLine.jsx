import { Tooltip } from 'antd'
import dayjs from 'dayjs'

/**
 * % tiến độ do người phụ trách cập nhật ở Bảng công việc (`record.progress`,
 * backend `services/construction_progress.summary`). Chưa ai cập nhật = không hiện.
 */
export default function WorkProgressLine({ progress, compact = false }) {
  if (!progress || progress.percent == null) return null
  const { percent, planned, behind, updated_at: updatedAt, updated_by_name: by } = progress
  const tip = [
    planned != null ? `Kế hoạch tới hôm nay: ${planned}%` : null,
    behind && planned != null ? `Chậm ${planned - percent} điểm` : null,
    updatedAt ? `Cập nhật ${dayjs(updatedAt).format('HH:mm DD/MM')}${by ? ` · ${by}` : ''}` : null,
  ].filter(Boolean).join(' · ')
  return (
    <Tooltip title={tip || null}>
      <div className={`cw-progress${compact ? ' is-compact' : ''}`}>
        <div className="cw-progress__head">
          <strong className={behind ? 'is-late' : ''}>{percent}%</strong>
          {planned != null ? (
            <span className={behind ? 'is-late' : ''}>
              KH {planned}%{behind ? ` · chậm ${planned - percent}` : ''}
            </span>
          ) : null}
        </div>
        <div className="cw-progress__bar">
          <i className={behind ? 'is-late' : ''} style={{ width: `${percent}%` }} />
          {planned != null ? <b style={{ left: `${planned}%` }} /> : null}
        </div>
      </div>
    </Tooltip>
  )
}
