import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Collapse, Drawer, Empty, Progress, Spin, Table, Tag, Typography, message } from 'antd'
import { LinkOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import useIsMobile from '../../../hooks/useIsMobile'
import { StatusTag } from '../../../components/ui'
import ExportMenuButton from '../../Maintenance/components/ExportMenuButton'
import { buildStatsQueryParams, fetchStaffAssignmentDetails } from './api'
import { STAFF_STATS_SOURCE_LABELS } from './constants'
import { GRADE_LABEL, GRADE_TONE, fmtKpi, kpiPartRows, rateTone, summarizeBySource } from './kpiModel'
import { formatDays, planStatusLine } from '../../../components/workCompletion/planModel'
import {
  printStaffTimelineReport,
  exportStaffTimelineExcel,
  exportStaffTimelinePdf,
} from './timelineExport'

const { Text } = Typography

const fmtNum = (v) => String(Math.round((Number(v) || 0) * 100) / 100).replace('.', ',')

/** Kế hoạch gốc trên thẻ việc: "KH 10 ngày · thực tế 8 · xong sớm 2 ngày · ×1,25" hoặc "3 công việc: 2 sớm · 1 trễ" */
function planCardLine(plan) {
  if (!plan) return ''
  if (plan.count > 1) {
    const c = plan.counts || {}
    const names = { early: 'vượt tiến độ', on_time: 'đúng số ngày', late: 'chậm', overdue: 'quá số ngày', excused: 'chậm khách quan', open: 'đang làm' }
    return `Kế hoạch: ${plan.count} phần · ${Object.entries(c).map(([k, n]) => `${n} ${names[k] || k}`).join(' · ')}`
  }
  const bits = [`Dự kiến ${formatDays(plan.planned_days)} ngày`]
  if (plan.actual_days) bits.push(`thực tế ${formatDays(plan.actual_days)}`)
  const status = planStatusLine(plan)
  if (status) bits.push(status)
  if (plan.extended) bits.push(`gia hạn ${plan.extended} lần`)
  return bits.join(' · ')
}

function formatDateRange(row) {
  const from = row.date_from ? dayjs(row.date_from).format('DD/MM') : '—'
  if (row.date_to && row.date_to !== row.date_from) {
    return `${from} → ${dayjs(row.date_to).format('DD/MM')}`
  }
  return from
}

const hasRole = (row, role) => {
  const roles = Array.isArray(row.roles) && row.roles.length ? row.roles : [row.role]
  return roles.includes(role) || row.role === 'both'
}

function roleShortLabel(row) {
  const lead = hasRole(row, 'lead')
  const worker = hasRole(row, 'worker')
  if (lead && worker) return 'Phụ trách + Làm'
  if (lead) return 'Phụ trách'
  if (worker) return 'Làm'
  return '—'
}

function KpiScoreBlock({ detail, grade, score }) {
  if (!detail) return null
  if (detail.manager) {
    // Quản lý: chỉ số liệu, không điểm
    return (
      <section className="sas-tl-block">
        <div className="sas-tl-score">
          <StatusTag tone="neutral">Quản lý — không chấm KPI</StatusTag>
          <Text type="secondary">Số liệu để tham khảo, không xếp loại và không tính vào KPI trung bình.</Text>
        </div>
        <Table
          size="small"
          pagination={false}
          rowKey="key"
          className="sas-tl-table"
          dataSource={kpiPartRows(detail)}
          columns={[
            {
              title: 'Phần',
              key: 'label',
              width: 130,
              render: (_, r) => <b>{r.label}</b>,
            },
            { title: 'Số liệu', dataIndex: 'figure', key: 'figure' },
          ]}
        />
      </section>
    )
  }
  if (detail.too_short || score == null) {
    return (
      <Alert
        type="info"
        showIcon
        className="sas-tl-block"
        message={detail.too_short
          ? `Kỳ chỉ có ${detail.available_days} ngày công — chọn Tháng này / Tháng trước để chấm KPI.`
          : 'Kỳ chưa có ngày công để chấm KPI.'}
      />
    )
  }
  const rows = kpiPartRows(detail)
  return (
    <section className="sas-tl-block">
      <div className="sas-tl-score">
        <div className="sas-tl-score__num">
          <span>{fmtKpi(score)}</span><small>/100</small>
        </div>
        {grade ? <StatusTag tone={GRADE_TONE[grade]}>{grade} · {GRADE_LABEL[grade]}</StatusTag> : null}
        {detail.raw_score > score ? <Text type="secondary">(tổng {detail.raw_score}, giới hạn 100)</Text> : null}
      </div>
      <Table
        size="small"
        pagination={false}
        rowKey="key"
        className="sas-tl-table"
        dataSource={rows}
        columns={[
          {
            title: 'Phần',
            key: 'label',
            width: 130,
            render: (_, r) => (
              <div>
                <b>{r.label}</b>
                <div className="sas-tl-muted">{r.short}</div>
              </div>
            ),
          },
          { title: 'Số liệu', dataIndex: 'figure', key: 'figure' },
          {
            title: 'Điểm',
            key: 'score',
            width: 150,
            render: (_, r) => (
              <div className="sas-tl-bar">
                <Progress
                  percent={r.max ? Math.round(((r.score || 0) / r.max) * 100) : 0}
                  showInfo={false}
                  size="small"
                  status={rateTone(r.max ? ((r.score || 0) / r.max) * 100 : null) === 'low' && !r.bonus ? 'exception' : 'normal'}
                />
                <span className="sas-tl-bar__num">{r.bonus ? '+' : ''}{r.score ?? 0}/{r.max}</span>
              </div>
            ),
          },
        ]}
        summary={() => {
          const main = rows.filter((r) => !r.bonus)
          const bonus = rows.filter((r) => r.bonus)
          const mainScore = main.reduce((t, r) => t + (Number(r.score) || 0), 0)
          const bonusScore = bonus.reduce((t, r) => t + (Number(r.score) || 0), 0)
          const fmt = (v) => String(Math.round(v * 10) / 10).replace('.', ',')
          return (
            <Table.Summary.Row className="sas-tl-total">
              <Table.Summary.Cell index={0}><b>Tổng</b></Table.Summary.Cell>
              <Table.Summary.Cell index={1}>
                4 phần chính {fmt(mainScore)}/100
                {bonus.length ? ` + tăng ca ${fmt(bonusScore)}` : ''}
                {mainScore + bonusScore > 100 ? ` = ${fmt(mainScore + bonusScore)} → giới hạn 100` : ''}
              </Table.Summary.Cell>
              <Table.Summary.Cell index={2}>
                <span className="sas-tl-bar__num" style={{ display: 'block', textAlign: 'right' }}>
                  {fmtKpi(score)}/100
                </span>
              </Table.Summary.Cell>
            </Table.Summary.Row>
          )
        }}
      />
    </section>
  )
}

/**
 * Chi tiết KPI của 1 nhân viên: điểm KPI từng phần, tóm tắt theo loại việc,
 * danh sách việc (thu gọn mặc định). Xuất PDF / Excel / In chỉ gồm 2 bảng đầu.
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

  const sourceRows = useMemo(() => summarizeBySource(items), [items])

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

  const sourceColumns = [
    { title: 'Loại việc', dataIndex: 'label', key: 'label', fixed: isMobile ? 'left' : undefined, width: 110, render: (v, r) => (r.isTotal ? <b>{v}</b> : v) },
    { title: 'Số việc', dataIndex: 'jobs', key: 'jobs', align: 'center', width: 70 },
    { title: 'Phụ trách', dataIndex: 'lead', key: 'lead', align: 'center', width: 80 },
    { title: 'Làm', dataIndex: 'worker', key: 'worker', align: 'center', width: 60 },
    { title: 'Ngày làm', dataIndex: 'days', key: 'days', align: 'center', width: 80, render: (v) => fmtNum(v) },
    { title: 'Công làm', dataIndex: 'workerPts', key: 'workerPts', align: 'center', width: 85, render: (v) => fmtNum(v) },
    { title: 'Công PT', dataIndex: 'leadPts', key: 'leadPts', align: 'center', width: 80, render: (v) => (v ? fmtNum(v) : '—') },
    {
      title: 'Tiến độ',
      key: 'due',
      align: 'center',
      width: 85,
      render: (_, r) => (r.due ? (
        <span className={`sas-rate is-${rateTone((r.dueDone / r.due) * 100)}`}>{r.dueDone}/{r.due}</span>
      ) : '—'),
    },
    { title: 'Đã xong', dataIndex: 'done', key: 'done', align: 'center', width: 75 },
  ]

  const jobColumns = [
    { title: 'Ngày', key: 'date', width: 100, render: (_, r) => <span className="sas-tl-date">{formatDateRange(r)}</span> },
    {
      title: 'Công việc',
      key: 'title',
      render: (_, r) => (
        <div className="sas-tl-job">
          <div className="sas-tl-job__title">
            <Tag className="sas-log-card__source">{r.source_label || STAFF_STATS_SOURCE_LABELS[r.source] || r.source}</Tag>
            <span title={r.title || ''}>{r.title || '—'}</span>
          </div>
          <div className="sas-tl-muted">
            {r.site_name || '—'}
            {r.system_type_name ? ` · ${r.system_type_name}` : ''}
          </div>
        </div>
      ),
    },
    {
      title: 'Vai trò',
      key: 'role',
      width: 120,
      render: (_, r) => (
        <div>
          <span className={`sas-log-card__role is-${hasRole(r, 'lead') && hasRole(r, 'worker') ? 'both' : hasRole(r, 'lead') ? 'lead' : 'worker'}`}>
            {roleShortLabel(r)}
          </span>
          {r.team_size > 1 ? <div className="sas-tl-muted">Đội {r.team_size} người</div> : null}
          {r.solo && hasRole(r, 'lead') && hasRole(r, 'worker') ? <div className="sas-tl-muted">Làm một mình</div> : null}
        </div>
      ),
    },
    {
      title: 'Ngày · Công',
      key: 'points',
      width: 130,
      render: (_, r) => (r.kpi_points == null ? '—' : (
        <div className="sas-tl-points">
          {hasRole(r, 'worker') ? <div>{fmtNum(r.worker_days ?? r.work_days)} ngày · <b>{fmtNum(r.kpi_points_worker)}</b> công</div> : null}
          {r.kpi_points_lead > 0 ? <div className="sas-cong-lead">PT {fmtNum(r.lead_days)} ngày đội · +{fmtNum(r.kpi_points_lead)}</div> : null}
          {r.plan ? <div className="sas-tl-muted">{planCardLine(r.plan)}</div> : null}
        </div>
      )),
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 120,
      render: (_, r) => {
        const done = r.status_bucket === 'completed'
        return (
          <div>
            <Tag color={done ? 'success' : 'processing'}>{r.status_label || (done ? 'Hoàn thành' : 'Đang làm')}</Tag>
            {r.due_total > 0 ? (
              <div className={`sas-tl-due ${r.due_done === r.due_total ? 'is-ok' : 'is-late'}`}>
                {r.source === 'project'
                  ? `Đến hạn ${r.due_done}/${r.due_total} xong`
                  : (r.due_done === r.due_total ? 'Đến hạn · xong' : 'Đến hạn · chưa xong')}
              </div>
            ) : null}
          </div>
        )
      },
    },
    {
      title: '',
      key: 'link',
      width: 44,
      render: (_, r) => (r.detail_path ? (
        <Button type="text" size="small" icon={<LinkOutlined />} title="Mở phiếu" onClick={() => openDetail(r.detail_path)} />
      ) : null),
    },
  ]

  return (
    <Drawer
      title={
        <div>
          <div>Chi tiết KPI</div>
          <Text type="secondary" style={{ fontSize: 13, fontWeight: 400 }}>
            {employee?.employee_code ? `${employee.employee_code} · ` : ''}
            {employee?.full_name || ''}
            {employee?.department ? ` · ${employee.department}` : ''}
            {dateFrom && dateTo ? ` · ${dayjs(dateFrom).format('DD/MM')} – ${dayjs(dateTo).format('DD/MM/YYYY')}` : ''}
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
      width={isMobile ? '100%' : 'min(980px, 96vw)'}
      destroyOnClose
      className="mnt-form-drawer sas-timeline-drawer"
    >
      <Spin spinning={loading}>
        <h4 className="sas-tl-heading">Điểm KPI</h4>
        <KpiScoreBlock detail={employee?.kpi_detail} grade={employee?.kpi_grade} score={employee?.kpi_score} />

        {!items.length && !loading ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Chưa có việc trong khoảng đã chọn"
          />
        ) : (
          <>
            <h4 className="sas-tl-heading">Tóm tắt theo loại việc</h4>
            <section className="sas-tl-block">
              <Table
                size="small"
                pagination={false}
                rowKey="key"
                className="sas-tl-table"
                dataSource={sourceRows}
                columns={sourceColumns}
                rowClassName={(r) => (r.isTotal ? 'sas-tl-total' : '')}
                scroll={{ x: 730 }}
              />
            </section>

            <Collapse
              className="sas-tl-collapse"
              ghost
              items={[{
                key: 'jobs',
                label: <span className="sas-tl-heading">Danh sách việc ({items.length}) — bấm để xem chi tiết</span>,
                children: (
                  <section className="sas-tl-block">
                    <Table
                      size="small"
                      rowKey={(r, i) => `${r.source}-${r.source_id}-${r.role}-${i}`}
                      className="sas-tl-table"
                      dataSource={items}
                      columns={jobColumns}
                      pagination={items.length > 30 ? { pageSize: 30, size: 'small', showSizeChanger: false } : false}
                      scroll={{ x: 760 }}
                    />
                  </section>
                ),
              }]}
            />
          </>
        )}
      </Spin>
    </Drawer>
  )
}
