import { useEffect, useState } from 'react'
import { Button, Card, Empty, Tag, Tooltip } from 'antd'
import { AlertOutlined, CheckCircleOutlined, RightOutlined } from '@ant-design/icons'
import { daysTone, formatDate, formatDays, toneColor } from '../overviewModel'
import { planStepText } from '../../../constants/maintenanceSteps'

const VIEWS = [
  { key: 'overdue', label: 'Quá hạn', tone: 'danger', empty: 'Không có đợt nào quá hạn' },
  { key: 'due', label: 'Tới hạn', tone: 'warning', empty: 'Không có đợt đến hạn trong 20 ngày tới' },
  // HĐ đã hết hạn còn đợt chưa làm (nhóm riêng, không cộng vào Quá hạn) — chỉ hiện khi có
  { key: 'owed', label: 'Nợ đợt', tone: 'danger', empty: 'Không có HĐ hết hạn còn nợ đợt', optional: true },
  { key: 'upcoming', label: '30 ngày tới', tone: 'neutral', empty: 'Không có đợt bắt đầu trong 30 ngày tới' },
]

function dateLabel(view, row) {
  if (view === 'upcoming') return { text: `Bắt đầu ${formatDays(row.days, { futureLabel: 'sau' })}`, tone: 'neutral' }
  if (view === 'overdue') return { text: `${formatDays(row.days)} (hạn ${formatDate(row.due_date)})`, tone: 'danger' }
  if (view === 'owed') return { text: `Nợ đợt ${row.dot} · HĐ hết ${formatDate(row.end_date_hd)}`, tone: 'danger' }
  return { text: `Đến hạn ${formatDate(row.due_date)} · ${formatDays(row.days).toLowerCase()}`, tone: daysTone(row.days) }
}

/**
 * Công trình cần xử lý, gom theo công trình (nhiều hệ thống một dòng).
 * Bấm dòng → mở công trình; nút góc phải → mở tab tương ứng của trang Kế hoạch.
 */
const AttentionBoard = ({ lists, counts, loading, onOpenRow, onOpenList }) => {
  const firstNonEmpty = VIEWS.find((v) => (counts?.[v.key] || 0) > 0)?.key || 'overdue'
  const [view, setView] = useState(firstNonEmpty)
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    if (!touched) setView(firstNonEmpty)
  }, [firstNonEmpty, touched])

  const rows = lists?.[view] || []
  const meta = VIEWS.find((v) => v.key === view)
  const total = counts?.[view] ?? rows.length

  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !lists}
      title={
        <span className="cov-card-title">
          <AlertOutlined /> Công trình cần xử lý
        </span>
      }
      extra={
        view !== 'upcoming' && onOpenList ? (
          <Button type="link" size="small" onClick={() => onOpenList(view)}>
            Mở danh sách <RightOutlined />
          </Button>
        ) : null
      }
    >
      <div className="cov-chips" role="tablist" aria-label="Nhóm công trình cần xử lý">
        {VIEWS.filter((v) => !v.optional || (counts?.[v.key] || 0) > 0 || view === v.key).map((v) => (
          <button
            key={v.key}
            type="button"
            role="tab"
            aria-selected={view === v.key}
            className={`cov-chip${view === v.key ? ' is-active' : ''}`}
            onClick={() => {
              setTouched(true)
              setView(v.key)
            }}
          >
            <span className="cov-dot" style={{ background: toneColor(v.tone) }} />
            {v.label}
            <strong>{counts?.[v.key] ?? 0}</strong>
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <Empty
          image={<CheckCircleOutlined style={{ fontSize: 32, color: toneColor('success') }} />}
          imageStyle={{ height: 36 }}
          description={meta.empty}
        />
      ) : (
        <>
          <div className="mo-rows" role="list">
            {rows.map((row) => {
              const date = dateLabel(view, row)
              return (
                <button
                  key={row.building_id}
                  type="button"
                  role="listitem"
                  className="mo-row mo-row--attention"
                  onClick={() => onOpenRow(row)}
                >
                  <span className="mo-row-main">
                    <strong>{row.building_name}</strong>
                    <span className="mo-row-sub">
                      {[row.zone_name, row.dot ? `Đợt ${row.dot}` : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="mo-row-tags">
                    {(row.systems || []).slice(0, 3).map((s) => (
                      <Tag key={s} bordered={false}>{s}</Tag>
                    ))}
                    {(row.systems || []).length > 3 && (
                      <Tooltip title={row.systems.slice(3).join(', ')}>
                        <Tag bordered={false}>+{row.systems.length - 3}</Tag>
                      </Tooltip>
                    )}
                  </span>
                  <span className="mo-row-side">
                    <span style={{ color: toneColor(date.tone) }}>{date.text}</span>
                    <span className="mo-row-sub">
                      {view === 'upcoming'
                        ? row.dot_leader || formatDate(row.due_date)
                        : row.scheduled
                          ? (
                            <>
                              {`${planStepText(row)}${row.dot_leader ? ` · ${row.dot_leader}` : ''}`}
                              {(row.unplanned_systems || []).length > 0 && (
                                <Tooltip title={`Chưa điều phối: ${row.unplanned_systems.join(', ')}`}>
                                  <span style={{ color: toneColor('warning') }}>
                                    {' · '}{row.unplanned_systems.length} hệ thống chưa điều phối
                                  </span>
                                </Tooltip>
                              )}
                            </>
                          )
                          : <span style={{ color: toneColor('danger') }}>Chưa điều phối</span>}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
          {total > rows.length && (
            <div className="mo-more">Đang hiện {rows.length}/{total} công trình — mở danh sách để xem hết</div>
          )}
        </>
      )}
    </Card>
  )
}

export default AttentionBoard
