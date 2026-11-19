import { useMemo, useState } from 'react'
import { Button, Card, Empty, Segmented } from 'antd'
import {
  AlertOutlined,
  CheckCircleOutlined,
  InboxOutlined,
  RightOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { StatusTag } from '../../../components/ui'
import {
  labelIncidentPriority,
  labelIncidentStatus,
  labelRepairStatus,
} from '../../../constants/incidentRepairLabels'
import { getRepairTitle } from '../../repairs/utils'
import { formatDeadline, toneColor } from '../../incidentsRepairsOverview/overviewModel'
import { sourcePagePath } from '../../../utils/workLinks'

/** Gộp danh sách rút gọn của backend (mỗi loại tối đa 8 phiếu) thành dòng cùng một khuôn */
function queueRows(incidents, repairs) {
  const inc = (incidents?.open_list || []).map((r) => ({
    key: `incident:${r.id}`,
    kind: 'incident',
    id: r.id,
    title: r.title || `Sự cố #${r.id}`,
    place: r.building_name || '—',
    meta: [r.system_type_name, labelIncidentPriority(r.priority)].filter(Boolean),
    person: r.leader_name || null,
    status: r.status,
    statusLabel: labelIncidentStatus(r.status),
    deadline: r.deadline,
    due: formatDeadline(r.deadline),
    overdue: Boolean(r.overdue),
    unassigned: !r.leader_name,
    assignPath: sourcePagePath({ kind: 'incident', id: r.id }, { action: 'assign' }),
  }))
  const rep = (repairs?.open_list || []).map((r) => ({
    key: `repair:${r.id}`,
    kind: 'repair',
    id: r.id,
    title: getRepairTitle(r),
    place: r.building_name || '—',
    meta: [
      r.repair_location === 'at_company' ? 'Tại công ty' : r.repair_location === 'at_site' ? 'Tại công trình' : null,
      r.receive_date ? `Bắt đầu ${dayjs(r.receive_date).format('DD/MM')}` : null,
    ].filter(Boolean),
    person: null,
    status: r.status,
    statusLabel: labelRepairStatus(r.status),
    deadline: r.expected_return_date,
    due: formatDeadline(r.expected_return_date),
    overdue: Boolean(r.overdue),
    unassigned: Boolean(r.unassigned),
    assignPath: sourcePagePath({ kind: 'repair', id: r.id }, { action: 'assign' }),
  }))
  return [...inc, ...rep]
}

/** Nhóm theo việc cần làm — cùng thứ tự với Hàng đợi của trang Sự cố / Sửa chữa */
const GROUPS = [
  { key: 'overdue', label: 'Quá hạn', tone: 'danger', test: (r) => r.overdue },
  { key: 'unassigned', label: 'Chưa giao người', tone: 'warning', test: (r) => r.unassigned },
  { key: 'doing', label: 'Đang làm', tone: 'processing', test: (r) => r.status === 'in_progress' },
  { key: 'waiting', label: 'Chờ thực hiện', tone: 'neutral', test: () => true },
]

/** Mỗi phiếu vào nhóm đầu tiên khớp; trong nhóm: hạn sớm nhất trước (quá lâu nhất lên đầu), chưa hẹn cuối */
function groupRows(rows) {
  const t = (row) => (row.deadline ? dayjs(row.deadline).valueOf() : Number.MAX_SAFE_INTEGER)
  const buckets = GROUPS.map((g) => ({ key: g.key, label: g.label, tone: g.tone, test: g.test, rows: [] }))
  rows.forEach((r) => buckets.find((g) => g.test(r)).rows.push(r))
  return buckets
    .filter((g) => g.rows.length)
    .map((g) => ({ ...g, rows: [...g.rows].sort((a, b) => t(a) - t(b)) }))
}

const KIND = {
  incident: { label: 'Sự cố', icon: <AlertOutlined /> },
  repair: { label: 'Sửa chữa', icon: <ToolOutlined /> },
}

const QueueRow = ({ row, onOpen, onAssign }) => (
  <div
    role="button"
    tabIndex={0}
    className="dash-queue-row"
    onClick={() => onOpen(row)}
    onKeyDown={(e) => {
      if (e.target !== e.currentTarget) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onOpen(row)
      }
    }}
  >
    <span className={`dash-queue-icon is-${row.kind}`} title={KIND[row.kind].label} aria-label={KIND[row.kind].label}>
      {KIND[row.kind].icon}
    </span>
    <span className="dash-queue-title">{row.title}</span>
    <span className="dash-queue-due" style={{ color: toneColor(row.due.tone) }}>{row.due.text}</span>
    <span className="dash-queue-place">{row.place}</span>
    <span className="dash-queue-status">
      <StatusTag status={row.status}>{row.statusLabel}</StatusTag>
    </span>
    <span className="dash-queue-meta">
      <span>{KIND[row.kind].label}</span>
      {row.meta.map((m) => <span key={m}>{m}</span>)}
      {row.unassigned ? (
        <b className="dash-queue-unassigned">Chưa giao người</b>
      ) : row.person ? (
        <span><UserOutlined /> {row.person}</span>
      ) : null}
    </span>
    <span className="dash-queue-action">
      {row.unassigned && (
        <Button
          size="small"
          onClick={(e) => {
            e.stopPropagation()
            onAssign(row)
          }}
        >
          Giao
        </Button>
      )}
    </span>
  </div>
)

/**
 * Hàng đợi sự cố & sửa chữa đang mở: lọc Tất cả / Sự cố / Sửa chữa, gom nhóm
 * Quá hạn → Chưa giao người → Đang làm → Chờ thực hiện. Mỗi dòng cùng một khuôn 3 dòng:
 *   [icon] Mã / tên phiếu ............... Hạn
 *          Công trình ................... Trạng thái
 *          Loại · hệ thống · mức độ · người  [Giao]
 * Bấm dòng mở «Xem nhanh việc» (WorkPeekDrawer); "Giao" mở thẳng bước Phân công ở trang nguồn (`?id=&assign=1`).
 * Số tổng lấy từ `attention.open` (cùng số thẻ của trang nguồn); danh sách là phần rút gọn.
 */
const WorkQueueCard = ({ incidents, repairs, loading, onOpenIncident, onOpenRepair, onGo }) => {
  const [kind, setKind] = useState('all')
  const rows = useMemo(() => queueRows(incidents, repairs), [incidents, repairs])
  const incOpen = incidents?.attention?.open || 0
  const repOpen = repairs?.attention?.open || 0
  const hasInc = Boolean(incidents)
  const hasRep = Boolean(repairs)
  const groups = useMemo(
    () => groupRows(kind === 'all' ? rows : rows.filter((r) => r.kind === kind)),
    [rows, kind],
  )
  const shown = groups.reduce((n, g) => n + g.rows.length, 0)
  const total = kind === 'incident' ? incOpen : kind === 'repair' ? repOpen : incOpen + repOpen

  const options = [
    { value: 'all', label: `Tất cả ${incOpen + repOpen}` },
    hasInc && { value: 'incident', label: `Sự cố ${incOpen}` },
    hasRep && { value: 'repair', label: `Sửa chữa ${repOpen}` },
  ].filter(Boolean)

  const seeAll = () => {
    if (kind === 'repair' || !hasInc) onGo('/repairs?attention=open')
    else onGo('/incidents?attention=open')
  }

  const openRow = (r) => (r.kind === 'incident' ? onOpenIncident(r.id) : onOpenRepair(r.id))
  const assignRow = (r) => onGo(r.assignPath)

  return (
    <Card
      size="small"
      className="cov-card dash-queue"
      loading={loading}
      title={<span className="cov-card-title"><InboxOutlined /> Hàng đợi sự cố & sửa chữa</span>}
      extra={(
        <Button type="link" size="small" onClick={seeAll}>
          Xem tất cả <RightOutlined />
        </Button>
      )}
    >
      {options.length > 2 && (
        <Segmented size="small" block options={options} value={kind} onChange={setKind} className="dash-queue-filter" />
      )}
      {shown === 0 ? (
        <Empty
          image={<CheckCircleOutlined style={{ fontSize: 30, color: toneColor('success') }} />}
          styles={{ image: { height: 34 } }}
          description="Không có phiếu đang mở"
        />
      ) : (
        <>
          <div className="dash-queue-list">
            {groups.map((g) => (
              <section key={g.key} className={`dash-queue-group is-${g.tone}`}>
                <div className="dash-queue-group-head">
                  <span>{g.label}</span>
                  <span className="dash-queue-group-count">{g.rows.length}</span>
                </div>
                <ul>
                  {g.rows.map((r) => (
                    <li key={r.key}>
                      <QueueRow row={r} onOpen={openRow} onAssign={assignRow} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          {total > shown && (
            <div className="dash-queue-foot">
              <span className="cov-muted">Đang hiện {shown}/{total} phiếu</span>
            </div>
          )}
        </>
      )}
    </Card>
  )
}

export default WorkQueueCard
