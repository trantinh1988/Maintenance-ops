import { useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Empty, Skeleton, Tooltip } from 'antd'
import { RightOutlined } from '@ant-design/icons'
import { buildFromBuildingsNavState, parseBuildingsSearchParams } from '../utils/urlSelection'
import { CONTRACT_META, STATE_META, contractLine, formatDate, formatDays, toneColor } from '../utils/healthModel'
import { planStepText } from '../../../constants/maintenanceSteps'

function systemLine(s) {
  const dot = s.dot || s.current_dot
  const of = s.total_dots ? `/${s.total_dots}` : ''
  switch (s.state) {
    case 'overdue':
      return `Đợt ${dot}${of} đến hạn ${formatDate(s.due_date)} · ${formatDays(s.days).toLowerCase()}${
        s.scheduled ? ` · ${planStepText(s).toLowerCase()}` : ' · chưa điều phối'
      }`
    case 'due':
      return `Đợt ${dot}${of} đến hạn ${formatDate(s.due_date)} · ${formatDays(s.days).toLowerCase()}`
    case 'in_progress':
      return `Đợt ${dot}${of} đang làm`
    case 'complete':
      return `Đã làm đủ ${s.done_dots}/${s.total_dots} đợt`
    default:
      return s.next_start ? `Đợt ${s.next_dot}${of} bắt đầu ${formatDate(s.next_start)}` : `Đã xong ${s.done_dots}${of} đợt`
  }
}

/**
 * Bảo trì theo từng hệ thống của công trình (đọc từ /maintenance-overview/buildings/).
 * Bấm hệ thống → trang chi tiết hệ thống.
 */
const BuildingMaintenancePanel = ({ building, health, loading }) => {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  if (loading && !health) return <Skeleton active paragraph={{ rows: 4 }} />

  const systems = health?.systems || []
  const contract = health && CONTRACT_META[health.contract_state]
  const cline = contractLine(health)
  const year = new Date().getFullYear()

  const openSystem = (systemTypeId) => {
    const parsed = parseBuildingsSearchParams(searchParams)
    navigate(`/buildings/${building.id}/systems/${systemTypeId}`, {
      state: buildFromBuildingsNavState({
        filters: { ...parsed.filters, building: Number(building.id) || building.id },
        detailOpen: true,
      }),
    })
  }

  const stats = [
    { key: 'eq', label: 'Thiết bị', value: (health?.equipment_qty || 0).toLocaleString('vi-VN') },
    {
      key: 'inc',
      label: 'Sự cố đang mở',
      value: health?.open_incidents || 0,
      tone: health?.open_incidents ? 'danger' : null,
    },
    { key: 'rep', label: `Biên bản ${year}`, value: health?.reports_year || 0 },
    {
      key: 'hd',
      label: 'Hợp đồng',
      value: cline?.text || contract?.label || '—',
      tone: cline?.tone && cline.tone !== 'neutral' ? cline.tone : null,
      small: true,
    },
  ]

  return (
    <div className="buildings-mnt">
      <div className="buildings-mnt__stats">
        {stats.map((s) => (
          <div key={s.key} className="buildings-mnt__stat">
            <span>{s.label}</span>
            <strong className={s.small ? 'is-small' : undefined} style={s.tone ? { color: toneColor(s.tone) } : undefined}>
              {s.value}
            </strong>
          </div>
        ))}
      </div>

      {health?.uncovered_systems?.length > 0 && health.contracts > 0 && (
        <Alert
          type="warning"
          showIcon
          className="buildings-mnt__alert"
          message={`Chưa có hợp đồng bảo trì: ${health.uncovered_systems.join(', ')}`}
        />
      )}

      <div className="buildings-mnt__head">
        <span>Bảo trì theo hệ thống</span>
        {health?.last_done_date && <span className="buildings-muted">Làm gần nhất {formatDate(health.last_done_date)}</span>}
      </div>

      {systems.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={health?.contract_state === 'none' ? 'Công trình chưa có hợp đồng bảo trì' : 'Chưa có đợt bảo trì'}
        />
      ) : (
        <ul className="buildings-mnt__systems">
          {systems.map((s) => {
            const meta = STATE_META[s.state] || STATE_META.ok
            return (
              <li key={`${s.system_type_id}-${s.schedule_id}`}>
                <button type="button" onClick={() => openSystem(s.system_type_id)}>
                  <span className="buildings-mnt__sys-main">
                    <strong>{s.system_type_name}</strong>
                    <span className="buildings-master-row__sub">{systemLine(s)}</span>
                    <span className="buildings-master-row__sub">
                      Chu kỳ {s.cycle_months} tháng
                      {s.end_date_hd ? ` · HĐ đến ${formatDate(s.end_date_hd)}` : ''}
                      {s.dot_leader ? ` · ${s.dot_leader}` : ''}
                    </span>
                  </span>
                  <Tooltip title={meta.hint}>
                    <span className="buildings-state" style={{ '--tone': toneColor(meta.tone) }}>
                      {meta.label}
                    </span>
                  </Tooltip>
                  <RightOutlined className="buildings-mnt__go" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default BuildingMaintenancePanel
