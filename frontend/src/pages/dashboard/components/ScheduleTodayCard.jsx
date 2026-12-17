import { useMemo, useState } from 'react'
import { Alert, Button, Card, Empty, Segmented, Skeleton, Tag } from 'antd'
import {
  AlertOutlined,
  BuildOutlined,
  CalendarOutlined,
  CameraOutlined,
  CheckOutlined,
  ProjectOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import { StatusTag } from '../../../components/ui'
import { getScheduleTaskStatusDisplay, WORK_TYPE_LABELS } from '../utils/statusLabels'
import { formatNameWithShift } from '../../assignments/staffingUtils'
import { dotsLabel, systemsLabel } from '../../workSchedule/utils/scheduleDisplayHelpers'

/** Dòng phụ dưới công trình: Dự án = «mã · Công việc: …» (cùng Lịch công tác), loại khác = đợt · hệ thống. */
function scheduleSubLine(item) {
  if (item.work_type === 'project') {
    const names = (item.task_names || []).filter(Boolean)
    return [item.project_code, names.length ? `Công việc: ${names.join('; ')}` : null].filter(Boolean).join(' · ')
  }
  return [dotsLabel(item), systemsLabel(item)].filter(Boolean).join(' · ')
}
import {
  STATUS_BUCKETS,
  scheduleConflicts,
  schedulePeopleCount,
  scheduleStatusTone,
  scheduleTimeRange,
  scheduleTypeCounts,
  sortByBucket,
  statusBucket,
} from '../dashboardModel'

/** Loại việc = phân loại, không phải trạng thái: nhãn trung tính + icon (màu dành cho trạng thái) */
const WORK_TYPE_ICON = {
  incident: <AlertOutlined />,
  maintenance: <SafetyCertificateOutlined />,
  repair: <ToolOutlined />,
  construction: <BuildOutlined />,
  project: <ProjectOutlined />,
}

/** Người chỉ làm Tăng ca (ô Tăng ca, không có ca trên lưới) ghi «Tên (OT 18:00–21:00)». */
const otOnlyName = (u) => {
  const { start, end } = u.ot_plan || {}
  const range = start ? `${start}${end ? `–${end}` : ''}` : '?'
  return `${u.user_name || ''} (OT ${range})`
}

const peopleText = (item) =>
  (item.user_names || [])
    .map((u) => {
      if (typeof u === 'string') return u
      if (u?.ot_only) return otOnlyName(u)
      return formatNameWithShift(u?.user_name ?? u, u?.shift)
    })
    .filter(Boolean)
    .join(', ')

/**
 * Việc hôm nay của toàn đội (lưới phân công theo ngày của 5 nguồn, `/dashboard/schedule-today/`).
 * Lọc theo trạng thái (Chưa bắt đầu · Đang làm · Xong) và loại việc; chưa bắt đầu lên đầu, xong làm mờ.
 * Cảnh báo người có ≥ 2 việc trùng ca (cả ngày trùng mọi ca, sáng – chiều không trùng) — bấm để lọc.
 * Desktop: bảng 5 cột (Giờ · Loại · Công trình · Nhân sự · Trạng thái); thẻ hẹp / mobile: xếp chồng.
 */
const ScheduleTodayCard = ({ items = [], loading, onItemClick, onSeeAll }) => {
  const [type, setType] = useState(null)
  const [bucket, setBucket] = useState('all')
  const [conflictOnly, setConflictOnly] = useState(false)

  const types = useMemo(() => scheduleTypeCounts(items), [items])
  const people = useMemo(() => schedulePeopleCount(items), [items])
  const conflicts = useMemo(() => scheduleConflicts(items), [items])
  const conflictIds = useMemo(() => new Set(conflicts.flatMap((c) => c.itemIds)), [conflicts])
  const bucketCounts = useMemo(() => {
    const c = { todo: 0, doing: 0, done: 0 }
    items.forEach((it) => { c[statusBucket(it)] += 1 })
    return c
  }, [items])

  const visible = useMemo(() => sortByBucket(items.filter((it) => (
    (!type || it.work_type === type)
    && (bucket === 'all' || statusBucket(it) === bucket)
    && (!conflictOnly || conflictIds.has(it.id))
  ))), [items, type, bucket, conflictOnly, conflictIds])

  const bucketOptions = [
    { value: 'all', label: `Tất cả ${items.length}` },
    ...STATUS_BUCKETS.map((b) => ({ value: b.key, label: `${b.label} ${bucketCounts[b.key]}` })),
  ]

  const conflictNames = conflicts.map((c) => c.name).filter(Boolean)

  return (
    <Card
      size="small"
      className="cov-card dash-schedule"
      title={(
        <span className="cov-card-title">
          <CalendarOutlined /> Việc hôm nay
          {items.length > 0 && <span className="cov-card-count">{items.length}</span>}
        </span>
      )}
      extra={(
        <Button type="link" size="small" onClick={onSeeAll}>
          Mở lịch <RightOutlined />
        </Button>
      )}
    >
      {loading ? (
        <Skeleton active paragraph={{ rows: 5 }} title={false} />
      ) : items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Hôm nay chưa có phân công nào" />
      ) : (
        <>
          <div className="dash-schedule-bar">
            <Segmented size="small" options={bucketOptions} value={bucket} onChange={setBucket} />
            <span className="dash-schedule-people">
              <TeamOutlined /> {people} người
            </span>
          </div>
          {types.length > 1 && (
            <div className="dash-schedule-filters">
              <Tag.CheckableTag checked={!type} onChange={() => setType(null)}>
                Mọi loại
              </Tag.CheckableTag>
              {types.map((t) => (
                <Tag.CheckableTag
                  key={t.key}
                  checked={type === t.key}
                  onChange={(on) => setType(on ? t.key : null)}
                >
                  {WORK_TYPE_ICON[t.key]} {t.label} {t.count}
                </Tag.CheckableTag>
              ))}
            </div>
          )}
          {conflicts.length > 0 && (
            <Alert
              type="warning"
              showIcon
              className="dash-schedule-conflict"
              message={(
                <span>
                  <b>{conflicts.length} người</b> có từ 2 việc trùng ca hôm nay
                  {conflictNames.length > 0 && `: ${conflictNames.slice(0, 3).join(', ')}${conflictNames.length > 3 ? '…' : ''}`}
                </span>
              )}
              action={(
                <Button size="small" type="link" onClick={() => setConflictOnly((v) => !v)}>
                  {conflictOnly ? 'Bỏ lọc' : 'Xem các việc'}
                </Button>
              )}
            />
          )}
          <div className="dash-schedule-table">
            <div className="dash-schedule-head" aria-hidden="true">
              <span>Giờ</span>
              <span>Loại</span>
              <span>Công trình · hạng mục</span>
              <span>Nhân sự</span>
              <span>Trạng thái</span>
            </div>
            {visible.length === 0 ? (
              <div className="dash-schedule-empty">Không có việc nào khớp bộ lọc</div>
            ) : (
              <ul className="dash-schedule-list">
                {visible.map((item) => {
                  const status = getScheduleTaskStatusDisplay(item.work_type, item.status)
                  const time = scheduleTimeRange(item)
                  const sub = scheduleSubLine(item)
                  const names = peopleText(item)
                  const b = statusBucket(item)
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={`dash-schedule-row is-${b}${conflictIds.has(item.id) ? ' is-conflict' : ''}`}
                        onClick={() => onItemClick(item)}
                      >
                        <span className="dash-schedule-time">{time || item.time_label || 'Cả ngày'}</span>
                        <span className="dash-schedule-type">
                          <Tag bordered={false} icon={WORK_TYPE_ICON[item.work_type]} className="dash-type-tag">
                            {WORK_TYPE_LABELS[item.work_type] || item.work_type}
                          </Tag>
                        </span>
                        <span className="dash-schedule-place">
                          <span className="dash-schedule-title dash-ellipsis">{item.building_name || '—'}</span>
                          {sub && <span className="dash-schedule-sub" title={sub}>{sub}</span>}
                        </span>
                        <span className={`dash-schedule-people-cell${names ? '' : ' is-empty'}`} title={names || undefined}>
                          <TeamOutlined /> <span>{names || 'Chưa có nhân sự'}</span>
                        </span>
                        <span className="dash-schedule-state">
                          <StatusTag tone={scheduleStatusTone(item)}>{status.label}</StatusTag>
                          {item.ot_only && (
                            <span title="Hôm nay không ai có ca giờ hành chính — chỉ làm Tăng ca (ô Tăng ca trên lưới)">
                              <Tag color="purple" bordered={false}>Chỉ OT</Tag>
                            </span>
                          )}
                          {item.overrun && (
                            <span title={`Đã qua giờ kết thúc ${item.overrun_minutes || 0} phút mà chưa xác nhận hoàn thành`}>
                              <StatusTag tone="danger">Quá giờ chưa đóng</StatusTag>
                            </span>
                          )}
                          {(item.field?.photos > 0 || item.field?.day_done) && (
                            <span className="dash-schedule-field">
                              {item.field.photos > 0 && (
                                <span title={`${item.field.photos} ảnh hiện trường hôm nay${item.field.first_photo_at ? `, ảnh đầu lúc ${item.field.first_photo_at}` : ''}`}>
                                  <CameraOutlined /> {item.field.photos}
                                </span>
                              )}
                              {item.field.day_done && <span title="Đã bấm «Đã làm hôm nay»"><CheckOutlined /></span>}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </Card>
  )
}

export default ScheduleTodayCard
