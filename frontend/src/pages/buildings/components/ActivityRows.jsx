import { Tag } from 'antd'
import {
  AlertOutlined,
  ApartmentOutlined,
  CalendarOutlined,
  ProjectOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { StatusTag } from '../../../components/ui'

/**
 * Dòng việc dùng chung cho Tổng hợp công trình và trang chi tiết khách hàng (building_activity.py).
 * WorkRow = việc đang mở; JobSpanRow = dòng thời gian, MỖI VIỆC MỘT DÒNG bắt đầu → kết thúc (2026-12-03).
 */
export const KIND_ICON = {
  incident: <AlertOutlined />,
  repair: <ToolOutlined />,
  maintenance: <CalendarOutlined />,
  construction: <ApartmentOutlined />,
  project: <ProjectOutlined />,
}

const hasTime = (iso) => Boolean(iso) && iso.length > 10

export const fmtDate = (iso) => {
  if (!iso) return '—'
  return dayjs(iso).format(hasTime(iso) ? 'DD/MM/YYYY HH:mm' : 'DD/MM/YYYY')
}

/** Ngày gọn trong dòng thời gian: bỏ năm khi trùng năm đang xem, cùng ngày với mốc trước thì chỉ giờ */
const fmtShort = (iso, year, sameDayAs) => {
  if (!iso) return ''
  const d = dayjs(iso)
  if (sameDayAs && d.isSame(dayjs(sameDayAs), 'day') && hasTime(iso)) return d.format('HH:mm')
  const day = d.year() === year ? d.format('DD/MM') : d.format('DD/MM/YYYY')
  return hasTime(iso) ? `${day} ${d.format('HH:mm')}` : day
}

/** «Bắt đầu 03/11 08:00 → Xong 05/11 17:00» theo end_state của backend (job_span) */
export function spanText(row, year) {
  const start = row.start ? `${row.start_label} ${fmtShort(row.start, year)}` : 'Chưa có ngày bắt đầu'
  if (row.end_state === 'cancelled') return `${start} → đã hủy`
  if (row.end_state === 'open') return `${start} → chưa xong`
  const end = fmtShort(row.end, year, row.start)
  if (row.end_state === 'planned') return `${start} → dự kiến ${end}`
  return end ? `${start} → ${row.end_label} ${end}` : `${start} → ${row.end_label}`
}

export const WorkRow = ({ row, kindLabel, onGo, showSite }) => (
  <li>
    <button type="button" className="bact-row" onClick={() => onGo(row.path)}>
      <Tag bordered={false} icon={KIND_ICON[row.kind]} className="bact-type">{kindLabel}</Tag>
      <span className="bact-row-body">
        <span className="bact-row-title">{row.title}</span>
        {(row.sub || (showSite && row.site)) && (
          <span className="bact-row-sub">{[showSite ? row.site : null, row.sub].filter(Boolean).join(' · ')}</span>
        )}
      </span>
      <span className="bact-row-right">
        <StatusTag status={row.status}>{row.status_label}</StatusTag>
        <span className="bact-row-date">{fmtDate(row.date)}</span>
      </span>
    </button>
  </li>
)

export const JobSpanRow = ({ row, kindLabel, onGo, showSite, year }) => (
  <li>
    <button type="button" className="bact-row" onClick={() => onGo(row.path)}>
      <Tag bordered={false} icon={KIND_ICON[row.kind]} className="bact-type">{kindLabel}</Tag>
      <span className="bact-row-body">
        <span className="bact-row-title">{row.title}</span>
        {(row.sub || (showSite && row.site)) && (
          <span className="bact-row-sub">{[showSite ? row.site : null, row.sub].filter(Boolean).join(' · ')}</span>
        )}
        <span className={`bact-row-span${row.overdue ? ' is-overdue' : ''}`}>
          {spanText(row, year)}{row.overdue ? ' · quá hạn' : ''}
        </span>
      </span>
      <span className="bact-row-right">
        <StatusTag status={row.status}>{row.status_label}</StatusTag>
      </span>
    </button>
  </li>
)

/** Gom dòng thời gian theo tháng của `day` (ngày bắt đầu trong năm, không thì ngày kết thúc) */
export function groupByMonth(rows) {
  const groups = []
  rows.forEach((e) => {
    const key = String(e.day || '').slice(0, 7)
    let g = groups[groups.length - 1]
    if (!g || g.key !== key) {
      g = { key, label: dayjs(`${key}-01`).format('[Tháng] M/YYYY'), items: [] }
      groups.push(g)
    }
    g.items.push(e)
  })
  return groups
}
