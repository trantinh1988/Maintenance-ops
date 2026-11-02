import { useMemo, useState } from 'react'
import { Button, Card, Empty, Segmented, Tag } from 'antd'
import { AlertOutlined, CheckCircleOutlined, InboxOutlined, RightOutlined, ToolOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { StatusTag } from '../../../components/ui'
import {
  labelIncidentPriority,
  labelIncidentStatus,
  labelRepairStatus,
} from '../../../constants/incidentRepairLabels'
import { getRepairTitle } from '../../repairs/utils'
import { formatDeadline, toneColor } from '../../incidentsRepairsOverview/overviewModel'

/** Gộp danh sách rút gọn của backend (mỗi loại tối đa 8 phiếu, quá hạn lên đầu) thành một hàng đợi */
function queueRows(incidents, repairs) {
  const inc = (incidents?.open_list || []).map((r) => ({
    key: `incident:${r.id}`,
    kind: 'incident',
    id: r.id,
    title: `${r.title} · ${r.building_name}`,
    sub: [
      r.system_type_name,
      labelIncidentPriority(r.priority),
      r.leader_name || null,
      r.reported_at ? `báo ${dayjs(r.reported_at).format('DD/MM HH:mm')}` : null,
    ].filter(Boolean).join(' · '),
    status: r.status,
    statusLabel: labelIncidentStatus(r.status),
    deadline: r.deadline,
    due: formatDeadline(r.deadline),
    overdue: Boolean(r.overdue),
    unassigned: !r.leader_name,
    assignPath: `/incidents?id=${r.id}`,
  }))
  const rep = (repairs?.open_list || []).map((r) => ({
    key: `repair:${r.id}`,
    kind: 'repair',
    id: r.id,
    title: getRepairTitle(r),
    sub: [
      r.building_name,
      r.repair_location === 'at_company' ? 'Tại công ty' : r.repair_location === 'at_site' ? 'Tại công trình' : null,
      r.receive_date ? `nhận ${dayjs(r.receive_date).format('DD/MM')}` : null,
    ].filter(Boolean).join(' · '),
    status: r.status,
    statusLabel: labelRepairStatus(r.status),
    deadline: r.expected_return_date,
    due: formatDeadline(r.expected_return_date),
    overdue: Boolean(r.overdue),
    unassigned: Boolean(r.unassigned),
    assignPath: `/repairs?id=${r.id}`,
  }))
  // Quá hạn trước (quá lâu nhất lên đầu) → hạn gần nhất → chưa hẹn
  const t = (row) => (row.deadline ? dayjs(row.deadline).valueOf() : Number.MAX_SAFE_INTEGER)
  return [...inc, ...rep].sort((a, b) => (Number(b.overdue) - Number(a.overdue)) || t(a) - t(b))
}

const KIND = {
  incident: { label: 'Sự cố', icon: <AlertOutlined /> },
  repair: { label: 'Sửa chữa', icon: <ToolOutlined /> },
}

/**
 * Hàng đợi sự cố & sửa chữa đang mở: lọc Tất cả / Sự cố / Sửa chữa. Bấm dòng mở chi tiết ngay trên trang;
 * phiếu chưa có người có nút "Giao" mở phiếu ở trang nguồn (`?id=`) để phân công.
 * Số tổng lấy từ `attention.open` (cùng số thẻ của trang nguồn); danh sách là phần rút gọn.
 */
const WorkQueueCard = ({ incidents, repairs, loading, onOpenIncident, onOpenRepair, onGo }) => {
  const [kind, setKind] = useState('all')
  const rows = useMemo(() => queueRows(incidents, repairs), [incidents, repairs])
  const incOpen = incidents?.attention?.open || 0
  const repOpen = repairs?.attention?.open || 0
  const hasInc = Boolean(incidents)
  const hasRep = Boolean(repairs)
  const visible = kind === 'all' ? rows : rows.filter((r) => r.kind === kind)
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
        <Segmented size="small" options={options} value={kind} onChange={setKind} className="dash-queue-filter" />
      )}
      {visible.length === 0 ? (
        <Empty
          image={<CheckCircleOutlined style={{ fontSize: 30, color: toneColor('success') }} />}
          styles={{ image: { height: 34 } }}
          description="Không có phiếu đang mở"
        />
      ) : (
        <>
          <ul className="dash-queue-list">
            {visible.map((r) => (
              <li key={r.key} className={r.overdue ? 'is-danger' : undefined}>
                <button
                  type="button"
                  className="dash-queue-row"
                  onClick={() => (r.kind === 'incident' ? onOpenIncident(r.id) : onOpenRepair(r.id))}
                >
                  <Tag bordered={false} icon={KIND[r.kind].icon} className="dash-type-tag">{KIND[r.kind].label}</Tag>
                  <span className="dash-queue-body">
                    <span className="dash-queue-title">{r.title}</span>
                    <span className="dash-queue-sub">
                      {r.unassigned && <b className="dash-queue-unassigned">Chưa giao người</b>}
                      {r.unassigned && r.sub ? ' · ' : ''}
                      {r.sub}
                    </span>
                  </span>
                  <span className="dash-queue-right">
                    <span className="dash-queue-due" style={{ color: toneColor(r.due.tone) }}>{r.due.text}</span>
                    <StatusTag status={r.status}>{r.statusLabel}</StatusTag>
                  </span>
                </button>
                {r.unassigned && (
                  <Button size="small" className="dash-queue-assign" onClick={() => onGo(r.assignPath)}>
                    Giao
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {total > visible.length && (
            <div className="dash-queue-foot">
              <span className="cov-muted">Đang hiện {visible.length}/{total} — quá hạn lên đầu</span>
            </div>
          )}
        </>
      )}
    </Card>
  )
}

export default WorkQueueCard
