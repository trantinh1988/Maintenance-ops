import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Empty, Spin, Table, Tooltip, message } from 'antd'
import { ReloadOutlined, WarningOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { fetchProjectResourceUtilization } from './api/projectApi'
import './resourceUtilization.css'

const utilClass = (percent, isOverloaded) => {
  if (!percent) return 'util-none'
  if (isOverloaded || percent > 100) return 'util-over'
  if (percent >= 85) return 'util-high'
  if (percent >= 60) return 'util-mid'
  return 'util-low'
}

const formatWeek = (iso) => (iso ? dayjs(iso).format('DD/MM') : '—')

const ResourceUtilizationPanel = ({ projectId, weeks = 12 }) => {
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState(null)
  const [showSuggestions, setShowSuggestions] = useState(false)

  const load = useCallback(async ({ withLeveling = false } = {}) => {
    if (!projectId) return
    setLoading(true)
    try {
      const payload = await fetchProjectResourceUtilization(projectId, {
        weeks,
        includeLeveling: withLeveling,
      })
      setData(payload)
      if (withLeveling) setShowSuggestions(true)
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không tải được mức sử dụng nhân sự')
    } finally {
      setLoading(false)
    }
  }, [projectId, weeks])

  useEffect(() => {
    load({ withLeveling: false })
  }, [load])

  const overloadSummary = useMemo(() => {
    const count = data?.overload_count ?? 0
    if (!count) return null
    const names = [...new Set((data.overloads || []).map((o) => o.name))]
    return { count, names }
  }, [data])

  const suggestionColumns = useMemo(
    () => [
      { title: 'Nhân sự', dataIndex: 'user_name', key: 'user_name', width: 120 },
      { title: 'Tuần', dataIndex: 'week_start', key: 'week_start', width: 80, render: formatWeek },
      { title: 'Công việc', dataIndex: 'task_name', key: 'task_name', ellipsis: true },
      {
        title: 'Dời (ngày)',
        dataIndex: 'suggested_delay_days',
        key: 'suggested_delay_days',
        width: 80,
        align: 'center',
      },
      {
        title: 'Giảm (giờ)',
        dataIndex: 'relieved_hours',
        key: 'relieved_hours',
        width: 80,
        align: 'center',
      },
      {
        title: 'Gợi ý',
        dataIndex: 'reason',
        key: 'reason',
        ellipsis: true,
      },
    ],
    [],
  )

  if (!projectId) return null

  return (
    <div className="resource-util-panel">
      <div className="project-overview-section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span>Mức sử dụng nhân sự (theo tuần)</span>
        <span className="resource-util-meta">
          Định mức {data?.weekly_capacity_hours ?? 40} giờ/tuần
          {data?.allocation_source === 'daily_staffing'
            ? ' · nguồn: lịch phân công ngày'
            : data?.allocation_source === 'mixed'
              ? ' · nguồn: hỗn hợp (ngày + khối lượng KH)'
              : ' · nguồn: khối lượng kế hoạch'}
          {data?.range_start && data?.range_end
            ? ` · ${dayjs(data.range_start).format('DD/MM')} → ${dayjs(data.range_end).format('DD/MM')}`
            : ''}
        </span>
        <Button
          size="small"
          type="text"
          icon={<ReloadOutlined />}
          loading={loading}
          onClick={() => load({ withLeveling: showSuggestions })}
          style={{ marginLeft: 'auto' }}
        >
          Làm mới
        </Button>
      </div>

      {overloadSummary && (
        <Alert
          type="warning"
          showIcon
          icon={<WarningOutlined />}
          style={{ marginBottom: 8 }}
          message={`${overloadSummary.count} ô quá tải (>${data.weekly_capacity_hours}h)`}
          description={
            <div>
              <div>
                {overloadSummary.names.slice(0, 5).join(', ')}
                {overloadSummary.names.length > 5 ? '…' : ''}
              </div>
              <Button
                size="small"
                type="link"
                style={{ paddingLeft: 0 }}
                loading={loading}
                onClick={() => load({ withLeveling: true })}
              >
                Xem gợi ý san tải
              </Button>
            </div>
          }
        />
      )}

      {(data?.conflict_count ?? 0) > 0 && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 8 }}
          message={`${data.conflict_count} xung đột cùng ngày (ngày công > 1.0)`}
          description={
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {(data.conflicts || []).slice(0, 5).map((c) => (
                <li key={`${c.user_id}-${c.work_date}`}>
                  {c.name} · {dayjs(c.work_date).format('DD/MM')} · hệ số ngày công {c.person_day_weight}
                  {c.task_ids?.length ? ` · ${c.task_ids.length} công việc` : ''}
                </li>
              ))}
              {data.conflict_count > 5 ? <li>…</li> : null}
            </ul>
          }
        />
      )}

      <Spin spinning={loading}>
        {!data?.users?.length ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Chưa có phân công công việc có lịch để tính mức sử dụng"
          />
        ) : (
          <div className="resource-util-scroll">
            <table className="resource-util-table">
              <thead>
                <tr>
                  <th className="resource-util-name-col">Nhân sự</th>
                  {(data.weeks || []).map((w) => (
                    <th key={w} className="resource-util-week-col">
                      {formatWeek(w)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.users.map((row) => (
                  <tr key={row.user_id}>
                    <td className="resource-util-name-col" title={row.name}>
                      {row.name}
                      {row.has_overload ? (
                        <WarningOutlined style={{ color: '#cf1322', marginLeft: 4, fontSize: 11 }} />
                      ) : null}
                    </td>
                    {(row.cells || []).map((cell) => {
                      const cls = utilClass(cell.utilization_percent, cell.is_overloaded)
                      const tip = cell.allocated_hours
                        ? `${cell.allocated_hours} giờ · ${cell.utilization_percent}% · ${cell.task_count} công việc`
                        : 'Không phân bổ'
                      return (
                        <td key={cell.week_start}>
                          <Tooltip title={tip}>
                            <div className={`resource-util-cell ${cls}`}>
                              {cell.allocated_hours ? Math.round(cell.utilization_percent) : ''}
                            </div>
                          </Tooltip>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Spin>

      <div className="resource-util-legend">
        <span className="resource-util-cell util-low">≤60%</span>
        <span className="resource-util-cell util-mid">60–85%</span>
        <span className="resource-util-cell util-high">85–100%</span>
        <span className="resource-util-cell util-over">&gt;100%</span>
      </div>

      {showSuggestions && (
        <div style={{ marginTop: 12 }}>
          <div className="project-overview-section-title">Gợi ý san tải (không tự áp dụng)</div>
          {(data?.leveling_suggestions || []).length === 0 ? (
            <Alert
              type="info"
              showIcon
              message="Không có gợi ý — các công việc quá tải có thể đang nằm trên đường găng (float tổng = 0)."
            />
          ) : (
            <Table
              size="small"
              rowKey={(r) => `${r.user_id}-${r.task_id}-${r.week_start}`}
              columns={suggestionColumns}
              dataSource={data.leveling_suggestions}
              pagination={false}
              scroll={{ x: true }}
            />
          )}
        </div>
      )}
    </div>
  )
}

export default ResourceUtilizationPanel
