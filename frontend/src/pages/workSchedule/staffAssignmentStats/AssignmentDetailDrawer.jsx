import { useEffect, useMemo, useState } from 'react'
import { Drawer, Empty, Spin, Tag, Typography, Button } from 'antd'
import { LinkOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import useIsMobile from '../../../hooks/useIsMobile'
import { buildStatsQueryParams, fetchStaffAssignmentDetails } from './api'
import { STAFF_STATS_SOURCE_LABELS } from './constants'

const { Text } = Typography

function formatDateRange(row) {
  const from = row.date_from ? dayjs(row.date_from).format('DD/MM/YYYY') : '—'
  if (row.date_to && row.date_to !== row.date_from) {
    return `${from} → ${dayjs(row.date_to).format('DD/MM/YYYY')}`
  }
  return from
}

function roleShortLabel(row) {
  const roles = Array.isArray(row.roles) && row.roles.length
    ? row.roles
    : [row.role].filter(Boolean)
  const hasLead = roles.includes('lead') || row.role === 'lead' || row.role === 'both'
  const hasWorker = roles.includes('worker') || row.role === 'worker' || row.role === 'both'
  if (hasLead && hasWorker) return 'Phụ trách + Thực hiện'
  if (hasLead) return 'Phụ trách'
  if (hasWorker) return 'Thực hiện'
  return '—'
}

function roleTone(row) {
  const label = roleShortLabel(row)
  if (label.includes('+')) return 'both'
  if (label === 'Phụ trách') return 'lead'
  return 'worker'
}

/**
 * Drawer danh sách công việc drill-down (theo role / user).
 * Layout thẻ — đồng bộ với Nhật ký phân công.
 */
export default function AssignmentDetailDrawer({
  open,
  onClose,
  title,
  dateFrom,
  dateTo,
  userId,
  userIds,
  role = 'all',
  sources,
  departmentGroup,
}) {
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [items, setItems] = useState([])

  const scopedToOneUser = Boolean(
    userId != null
    || (Array.isArray(userIds) && userIds.length > 0),
  )

  useEffect(() => {
    if (!open || !dateFrom || !dateTo) return undefined
    let cancelled = false
    const load = async () => {
      setLoading(true)
      try {
        const params = buildStatsQueryParams({
          dateFrom,
          dateTo,
          userIds,
          userId,
          role,
          sources,
          departmentGroup,
        })
        const data = await fetchStaffAssignmentDetails(params)
        if (!cancelled) {
          const list = Array.isArray(data?.items) ? data.items : []
          list.sort((a, b) => String(b.date_from || '').localeCompare(String(a.date_from || '')))
          setItems(list)
        }
      } catch {
        if (!cancelled) setItems([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [open, dateFrom, dateTo, userId, userIds, role, sources, departmentGroup])

  const summary = useMemo(() => {
    let inProgress = 0
    let completed = 0
    let points = 0
    let due = 0
    let dueDone = 0
    items.forEach((row) => {
      if (row.status_bucket === 'completed') completed += 1
      else inProgress += 1
      points += Number(row.kpi_points) || 0
      due += Number(row.due_total) || 0
      dueDone += Number(row.due_done) || 0
    })
    return { total: items.length, inProgress, completed, points: Math.round(points * 100) / 100, due, dueDone }
  }, [items])

  const openDetail = (path) => {
    if (!path) return
    onClose?.()
    navigate(path)
  }

  return (
    <Drawer
      title={title || 'Chi tiết phân công'}
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 'min(720px, 94vw)'}
      destroyOnClose
      className="mnt-form-drawer sas-timeline-drawer"
    >
      <Spin spinning={loading}>
        {!items.length && !loading ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <Text type="secondary">Không có công việc phù hợp bộ lọc</Text>
            }
          />
        ) : (
          <>
            <div className="sas-log-summary" aria-label="Tóm tắt">
              <span className="sas-log-summary__item">
                <strong>{summary.total}</strong> công việc
              </span>
              <span className="sas-log-summary__sep" aria-hidden>·</span>
              <span className="sas-log-summary__item is-progress">
                <strong>{summary.inProgress}</strong> đang làm
              </span>
              <span className="sas-log-summary__sep" aria-hidden>·</span>
              <span className="sas-log-summary__item is-done">
                <strong>{summary.completed}</strong> hoàn thành
              </span>
              <span className="sas-log-summary__sep" aria-hidden>·</span>
              <span className="sas-log-summary__item" title="Tổng công quy đổi tới hôm nay — khớp cột Công quy đổi trên bảng">
                <strong>{summary.points}</strong> công quy đổi
              </span>
              {summary.due > 0 && (
                <>
                  <span className="sas-log-summary__sep" aria-hidden>·</span>
                  <span className="sas-log-summary__item" title="Việc có ngày kết thúc trong kỳ (tới hôm nay)">
                    đến hạn <strong>{summary.dueDone}/{summary.due}</strong> xong
                  </span>
                </>
              )}
            </div>

            <div className="sas-log-list">
              {items.map((row, index) => {
                const done = row.status_bucket === 'completed'
                const sourceLabel = row.source_label || STAFF_STATS_SOURCE_LABELS[row.source] || row.source
                const roleLabel = roleShortLabel(row)
                const tone = roleTone(row)
                const empLabel = [row.employee_code, row.full_name].filter(Boolean).join(' · ')
                const key = `${row.source}-${row.source_id}-${row.user_id}-${row.role}-${index}`

                return (
                  <article
                    key={key}
                    className={`sas-log-card ${done ? 'is-done' : 'is-progress'}`}
                  >
                    <div className="sas-log-card__rail" aria-hidden>
                      <span className="sas-log-card__dot" />
                    </div>

                    <div className="sas-log-card__body">
                      <div className="sas-log-card__top">
                        <time className="sas-log-card__date">{formatDateRange(row)}</time>
                        <div className="sas-log-card__top-right">
                          <Tag className="sas-log-card__source">{sourceLabel}</Tag>
                          <Tag
                            className="sas-log-card__status"
                            color={done ? 'success' : 'processing'}
                          >
                            {row.status_label || (done ? 'Hoàn thành' : 'Đang làm')}
                          </Tag>
                        </div>
                      </div>

                      <h4 className="sas-log-card__title" title={row.title || ''}>
                        {row.title || '—'}
                      </h4>

                      <div className="sas-log-card__meta">
                        {!scopedToOneUser && empLabel ? (
                          <>
                            <span className="sas-log-card__emp" title={empLabel}>{empLabel}</span>
                            <span className="sas-log-card__dot-sep" aria-hidden>·</span>
                          </>
                        ) : null}
                        <span className="sas-log-card__site" title={row.site_name || ''}>
                          {row.site_name || '—'}
                        </span>
                        <span className="sas-log-card__dot-sep" aria-hidden>·</span>
                        <span className={`sas-log-card__role is-${tone}`}>{roleLabel}</span>
                        {row.kpi_points != null && (
                          <>
                            <span className="sas-log-card__dot-sep" aria-hidden>·</span>
                            <span className="sas-log-card__kpi" title="Ngày làm tới hôm nay · công quy đổi tính vào KPI (tối thiểu 1 ca = 0,5 ngày × hệ số)">
                              {Number(row.work_days || 0)} ngày · <b>{row.kpi_points_worker}</b> công TH
                              {row.kpi_points_lead > 0 ? <> · <b>{row.kpi_points_lead}</b> công PT</> : null}
                              {row.solo && row.role === 'both' ? ' (làm một mình — không cộng điểm phụ trách)' : ''}
                            </span>
                          </>
                        )}
                        {row.due_total > 0 && (
                          <Tag
                            className="sas-log-card__due"
                            color={row.due_done === row.due_total ? 'success' : 'error'}
                            title="Phiếu / Công việc có hạn trong kỳ (tới hôm nay)"
                          >
                            {row.source === 'project'
                              ? `Đến hạn ${row.due_done}/${row.due_total} công việc xong`
                              : (row.due_done === row.due_total ? 'Đến hạn · xong' : 'Đến hạn · chưa xong')}
                          </Tag>
                        )}
                        {row.detail_path ? (
                          <Button
                            type="link"
                            size="small"
                            icon={<LinkOutlined />}
                            className="sas-log-card__link"
                            onClick={() => openDetail(row.detail_path)}
                          >
                            Chi tiết
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          </>
        )}
      </Spin>
    </Drawer>
  )
}
