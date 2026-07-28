import { useEffect, useMemo, useState } from 'react'
import { Drawer, Empty, Spin, Tag, Typography, Button, message } from 'antd'
import { LinkOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import useIsMobile from '../../../hooks/useIsMobile'
import ExportMenuButton from '../../Maintenance/components/ExportMenuButton'
import { buildStatsQueryParams, fetchStaffAssignmentDetails } from './api'
import { STAFF_STATS_SOURCE_LABELS } from './constants'
import {
  printStaffTimelineReport,
  exportStaffTimelineExcel,
  exportStaffTimelinePdf,
} from './timelineExport'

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
 * Timeline nhật ký làm việc của 1 nhân viên.
 */
export default function StaffWorkTimelineDrawer({
  open,
  onClose,
  employee,
  dateFrom,
  dateTo,
  sources,
  departmentGroup,
}) {
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [items, setItems] = useState([])

  useEffect(() => {
    if (!open || !employee?.user_id || !dateFrom || !dateTo) return undefined
    let cancelled = false
    const load = async () => {
      setLoading(true)
      try {
        const params = buildStatsQueryParams({
          dateFrom,
          dateTo,
          userIds: Array.isArray(employee.linked_user_ids) && employee.linked_user_ids.length
            ? employee.linked_user_ids
            : [employee.user_id],
          role: 'all',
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
  }, [open, employee, dateFrom, dateTo, sources, departmentGroup])

  const summary = useMemo(() => {
    let inProgress = 0
    let completed = 0
    items.forEach((row) => {
      if (row.status_bucket === 'completed') completed += 1
      else inProgress += 1
    })
    return { total: items.length, inProgress, completed }
  }, [items])

  const exportOptions = { employee, dateFrom, dateTo }
  const canExport = !loading && items.length > 0

  const runExport = async (fn) => {
    if (!canExport) {
      message.warning('Không có dữ liệu để xuất')
      return
    }
    setExporting(true)
    try {
      await fn(items, exportOptions)
    } finally {
      setExporting(false)
    }
  }

  const openDetail = (path) => {
    if (!path) return
    onClose?.()
    navigate(path)
  }

  return (
    <Drawer
      title={
        <div>
          <div>Nhật ký phân công</div>
          <Text type="secondary" style={{ fontSize: 13, fontWeight: 400 }}>
            {employee?.employee_code ? `${employee.employee_code} · ` : ''}
            {employee?.full_name || ''}
            {employee?.department ? ` · ${employee.department}` : ''}
          </Text>
        </div>
      }
      extra={(
        <ExportMenuButton
          size="small"
          iconOnly={isMobile}
          loading={exporting}
          disabled={!canExport}
          onPrint={() => runExport(printStaffTimelineReport)}
          onExcel={() => runExport(exportStaffTimelineExcel)}
          onPdf={() => runExport(exportStaffTimelinePdf)}
        />
      )}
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
            description="Chưa có nhật ký trong khoảng đã chọn"
          />
        ) : (
          <>
            <div className="sas-log-summary" aria-label="Tóm tắt nhật ký">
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
            </div>

            <div className="sas-log-list">
              {items.map((row, index) => {
                const done = row.status_bucket === 'completed'
                const sourceLabel = row.source_label || STAFF_STATS_SOURCE_LABELS[row.source] || row.source
                const roleLabel = roleShortLabel(row)
                const tone = roleTone(row)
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
                        <span className="sas-log-card__site" title={row.site_name || ''}>
                          {row.site_name || '—'}
                        </span>
                        <span className="sas-log-card__dot-sep" aria-hidden>·</span>
                        <span className={`sas-log-card__role is-${tone}`}>{roleLabel}</span>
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
