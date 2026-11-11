import { useEffect, useMemo, useState } from 'react'
import { Button, Empty } from 'antd'
import { DownOutlined, UpOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { getDailyStaffingDetailRows } from '../exportReportUtils'
import { formatPersonDaysNumber } from '../staffingUtils'
import './dailyLaborDetail.css'

const SHIFT_TEXT = { N: 'Cả ngày', S: 'Sáng', C: 'Chiều' }

/** Khóa đội của một ngày: cùng người + cùng ca thì gom chung khối. */
const crewKey = (row) =>
  (row.people || [])
    .map((p) => `${p.userId}:${p.shiftShort}`)
    .sort()
    .join('|')

/**
 * Gom các ngày liền nhau (theo thứ tự danh sách) có cùng đội thành một khối.
 * `missing` = ngày nằm giữa khoảng mà không có lịch (vd. Chủ nhật, ngày tạm ngưng).
 */
export const groupLaborRows = (rows = []) => {
  const groups = []
  rows.forEach((row) => {
    const key = crewKey(row)
    const last = groups[groups.length - 1]
    if (last && last.key === key) {
      last.days.push(row)
    } else {
      groups.push({ key, days: [row], people: row.people || [], names: row.names })
    }
  })
  return groups.map((g) => {
    const first = dayjs(g.days[0].workDate)
    const end = dayjs(g.days[g.days.length - 1].workDate)
    const have = new Set(g.days.map((d) => d.workDate))
    const missing = []
    for (let d = first.add(1, 'day'); d.isBefore(end); d = d.add(1, 'day')) {
      const iso = d.format('YYYY-MM-DD')
      if (!have.has(iso)) missing.push(d)
    }
    return {
      ...g,
      first,
      end,
      missing,
      personDays: g.days.reduce((sum, d) => sum + (Number(d.personDays) || 0), 0),
    }
  })
}

const dayText = (d) => `${d.format('dd')} ${d.format('DD/MM')}`

const rangeTitle = (g) =>
  g.days.length === 1 ? dayText(g.first) : `${dayText(g.first)} → ${dayText(g.end)}`

const missingText = (g) => {
  if (!g.missing.length) return null
  if (g.missing.length <= 3) return `trừ ${g.missing.map((d) => d.format('DD/MM')).join(', ')}`
  return `trừ ${g.missing.length} ngày không có lịch`
}

/**
 * Danh sách ngày công trong chi tiết phân công: ngày liền nhau cùng đội gom một khối
 * (khoảng ngày · số ngày · ngày công, rồi từng người với ca).
 */
const DailyLaborDetailPanel = ({ record, users = [], defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen)
  const rows = useMemo(() => getDailyStaffingDetailRows(record, { users }), [record, users])
  const groups = useMemo(() => groupLaborRows(rows), [rows])
  const totalPersonDays = rows.reduce((sum, r) => sum + (Number(r.personDays) || 0), 0)

  useEffect(() => {
    setOpen(defaultOpen)
  }, [record?.id, defaultOpen])

  if (!record) return null

  return (
    <div className="dld">
      <Button
        type="link"
        size="small"
        icon={open ? <UpOutlined /> : <DownOutlined />}
        onClick={() => setOpen((v) => !v)}
        className="dld-toggle"
      >
        {open ? 'Ẩn lịch ngày công' : 'Xem lịch ngày công'}
        {rows.length > 0 ? ` · ${rows.length} ngày · ${formatPersonDaysNumber(totalPersonDays)} NC` : ''}
      </Button>

      {open && (
        rows.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Chưa có lịch phân công theo ngày"
            style={{ margin: '8px 0' }}
          />
        ) : (
          <div className="dld-list">
            {groups.map((g) => (
              <div key={g.days[0].workDate} className="dld-group">
                <div className="dld-head">
                  <span className="dld-range">{rangeTitle(g)}</span>
                  <span className="dld-stats">
                    {g.days.length > 1 && <span>{g.days.length} ngày</span>}
                    <span>{g.people.length} người</span>
                    <strong>{formatPersonDaysNumber(g.personDays)} NC</strong>
                  </span>
                </div>
                {missingText(g) && <div className="dld-missing">{missingText(g)}</div>}
                {g.people.length > 0 ? (
                  <ul className="dld-people">
                    {g.people.map((p) => (
                      <li key={p.userId} className="dld-person">
                        <span className="dld-name">{p.name}</span>
                        <span className={`dld-shift dld-shift-${p.shiftShort}`}>
                          {SHIFT_TEXT[p.shiftShort] || p.shiftLabel}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="dld-missing">{g.names || 'Chưa có người'}</div>
                )}
              </div>
            ))}
          </div>
        )
      )}
    </div>
  )
}

export default DailyLaborDetailPanel
