import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Segmented, Spin, message } from 'antd'
import dayjs from 'dayjs'
import StaffAssignFilterBar from './StaffAssignFilterBar'
import StaffAssignMetricCards from './StaffAssignMetricCards'
import StaffAssignSummaryTable from './StaffAssignSummaryTable'
import AssignmentDetailDrawer from './AssignmentDetailDrawer'
import StaffWorkTimelineDrawer from './StaffWorkTimelineDrawer'
import KpiMethodPopover from './KpiMethodPopover'
import KpiGroupsModal from './KpiGroupsModal'
import {
  buildStatsQueryParams,
  defaultStatsPreset,
  fetchStaffAssignmentStats,
  resolveStatsDateRange,
} from './api'
import {
  DEFAULT_STAFF_STATS_DEPT,
  STAFF_STATS_DEPT_TABS,
  STAFF_STATS_SOURCES,
  STAFF_STATS_SOURCE_LABELS,
  matchStaffStatsDepartment,
} from './constants'
import {
  printStaffStatsSummary,
  exportStaffStatsSummaryExcel,
  exportStaffStatsSummaryPdf,
} from './summaryExport'
import './staffAssignmentStats.css'

const ALL_SOURCES = STAFF_STATS_SOURCES.map((s) => s.value)

/**
 * Tab Thống kê KPI của Lịch công tác — phân công theo Người phụ trách / Nhân sự thực hiện, điểm KPI.
 * Chọn nhóm Kỹ thuật / Đội ngoài bằng nút chọn (không lồng tab trong tab).
 */
export default function StaffAssignmentStatsPage({
  userOptions = [],
  isMobile = false,
}) {
  const [deptTab, setDeptTab] = useState(DEFAULT_STAFF_STATS_DEPT)
  const [presetKey, setPresetKey] = useState(defaultStatsPreset)
  const [customRange, setCustomRange] = useState(() => [
    dayjs().startOf('month'),
    dayjs().endOf('month'),
  ])
  const [userIds, setUserIds] = useState([])
  const [role, setRole] = useState('all')
  const [sources, setSources] = useState(ALL_SOURCES)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [metrics, setMetrics] = useState({})
  const [employees, setEmployees] = useState([])

  const [detailOpen, setDetailOpen] = useState(false)
  const [detailTitle, setDetailTitle] = useState('')
  const [detailRole, setDetailRole] = useState('all')
  const [detailUserId, setDetailUserId] = useState(null)
  const [detailUserIds, setDetailUserIds] = useState(null)
  const [detailSources, setDetailSources] = useState(null)

  const [timelineOpen, setTimelineOpen] = useState(false)
  const [timelineEmployee, setTimelineEmployee] = useState(null)
  const [exporting, setExporting] = useState(false)

  const fetchSeqRef = useRef(0)
  const debounceRef = useRef(null)

  const dateRange = useMemo(
    () => resolveStatsDateRange(presetKey, customRange),
    [presetKey, customRange],
  )
  const dateFromStr = dateRange[0]?.format?.('YYYY-MM-DD') || ''
  const dateToStr = dateRange[1]?.format?.('YYYY-MM-DD') || ''
  const userIdsKey = useMemo(
    () => (Array.isArray(userIds) ? userIds.join(',') : ''),
    [userIds],
  )
  const sourcesKey = useMemo(
    () => (Array.isArray(sources) ? [...sources].sort().join(',') : ''),
    [sources],
  )

  const filteredUserOptions = useMemo(
    () => (userOptions || []).filter((opt) => matchStaffStatsDepartment(opt.department, deptTab)),
    [userOptions, deptTab],
  )

  const handleDeptTabChange = (key) => {
    setDeptTab(key)
    setUserIds([])
    setDetailOpen(false)
    setTimelineOpen(false)
  }

  const handleSourcesChange = useCallback((vals) => {
    setSources(vals?.length ? vals : ALL_SOURCES)
  }, [])

  const handleCustomRangeChange = useCallback((v) => {
    if (v?.[0] && v?.[1]) setCustomRange(v)
  }, [])

  const loadData = useCallback(async () => {
    if (!dateFromStr || !dateToStr) return
    const seq = ++fetchSeqRef.current
    setLoading(true)
    setError(null)
    try {
      const params = buildStatsQueryParams({
        dateFrom: dateFromStr,
        dateTo: dateToStr,
        userIds: userIdsKey ? userIdsKey.split(',').map(Number) : [],
        role,
        sources: sourcesKey ? sourcesKey.split(',') : ALL_SOURCES,
        departmentGroup: deptTab,
      })
      const data = await fetchStaffAssignmentStats(params)
      if (seq !== fetchSeqRef.current) return
      setMetrics(data?.metrics || {})
      setEmployees(Array.isArray(data?.employees) ? data.employees : [])
    } catch (err) {
      if (seq !== fetchSeqRef.current) return
      const detail = err?.response?.data?.detail || 'Không tải được thống kê phân công'
      setError(detail)
      setMetrics({})
      setEmployees([])
      message.error(detail)
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false)
    }
  }, [dateFromStr, dateToStr, userIdsKey, role, sourcesKey, deptTab])

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      loadData()
    }, 250)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [loadData])

  const openRoleDetail = (roleKey, employee = null) => {
    const roleLabel = roleKey === 'lead' ? 'Người phụ trách' : 'Nhân sự thực hiện'
    setDetailRole(roleKey)
    setDetailSources(null)
    if (employee) {
      const linked = Array.isArray(employee.linked_user_ids) && employee.linked_user_ids.length
        ? employee.linked_user_ids
        : [employee.user_id]
      setDetailUserId(null)
      setDetailUserIds(linked)
      setDetailTitle(`${roleLabel} — ${employee.full_name}`)
    } else {
      setDetailUserId(null)
      setDetailUserIds(null)
      setDetailTitle(`Tất cả — ${roleLabel}`)
    }
    setDetailOpen(true)
  }

  const openSourceDetail = (employee, sourceKey) => {
    const sourceLabel = STAFF_STATS_SOURCE_LABELS[sourceKey] || sourceKey
    const linked = Array.isArray(employee.linked_user_ids) && employee.linked_user_ids.length
      ? employee.linked_user_ids
      : [employee.user_id]
    setDetailRole('all')
    setDetailSources([sourceKey])
    setDetailUserId(null)
    setDetailUserIds(linked)
    setDetailTitle(`${sourceLabel} — ${employee.full_name}`)
    setDetailOpen(true)
  }

  const exportOptions = useMemo(() => ({
    dateFrom: dateFromStr,
    dateTo: dateToStr,
    departmentGroup: deptTab,
    role,
    sources,
    metrics,
  }), [dateFromStr, dateToStr, deptTab, role, sources, metrics])

  const runExport = async (fn) => {
    if (!employees.length) {
      message.warning('Không có dữ liệu để xuất')
      return
    }
    setExporting(true)
    try {
      await fn(employees, exportOptions)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="sas-page">
      <div className="sas-head">
        <Segmented
          className="sas-dept-tabs"
          value={deptTab}
          onChange={handleDeptTabChange}
          options={STAFF_STATS_DEPT_TABS.map((t) => ({ value: t.key, label: t.label }))}
        />
        <span className="sas-head-actions">
          <KpiGroupsModal employees={employees} userOptions={filteredUserOptions} onSaved={loadData} />
          <KpiMethodPopover />
        </span>
      </div>

      <StaffAssignFilterBar
        presetKey={presetKey}
        onPresetChange={setPresetKey}
        customRange={customRange}
        onCustomRangeChange={handleCustomRangeChange}
        userIds={userIds}
        onUserIdsChange={setUserIds}
        userOptions={filteredUserOptions}
        role={role}
        onRoleChange={setRole}
        sources={sources}
        onSourcesChange={handleSourcesChange}
        onRefresh={loadData}
        loading={loading}
        exporting={exporting}
        canExport={employees.length > 0}
        onPrint={() => runExport(printStaffStatsSummary)}
        onExcel={() => runExport(exportStaffStatsSummaryExcel)}
        onPdf={() => runExport(exportStaffStatsSummaryPdf)}
        isMobile={isMobile}
      />

      {error ? (
        <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />
      ) : null}
      {!error && employees.length > 0 && employees.every((e) => e.kpi_detail?.too_short) ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message="Kỳ đang chọn dưới 5 ngày công nên chưa chấm KPI — chọn Tháng này / Tháng trước để xem điểm và xếp loại. Số việc và công làm vẫn hiển thị."
        />
      ) : null}
      {!error && (metrics.kpi_partial || (metrics.kpi_until && metrics.kpi_until < dateToStr)) ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message={[
            metrics.kpi_until && metrics.kpi_until < dateToStr
              ? `KPI tính tới hôm nay (${dayjs(metrics.kpi_until).format('DD/MM')}); số việc gồm cả lịch đã lên tới ${dayjs(dateToStr).format('DD/MM')}.`
              : null,
            metrics.kpi_partial
              ? 'Đang lọc loại việc / vai trò: số việc theo bộ lọc, KPI vẫn tính trên toàn bộ việc của mỗi người.'
              : null,
          ].filter(Boolean).join(' ')}
        />
      ) : null}

      <Spin spinning={loading}>
        <StaffAssignMetricCards
          metrics={metrics}
          loading={false}
          isMobile={isMobile}
          onMetricClick={(roleKey) => openRoleDetail(roleKey)}
        />

        <StaffAssignSummaryTable
          employees={employees}
          loading={false}
          isMobile={isMobile}
          onOpenLead={(row) => openRoleDetail('lead', row)}
          onOpenWorker={(row) => openRoleDetail('worker', row)}
          onOpenSource={openSourceDetail}
          onOpenTimeline={(row) => {
            setTimelineEmployee(row)
            setTimelineOpen(true)
          }}
        />
      </Spin>

      <AssignmentDetailDrawer
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={detailTitle}
        dateFrom={dateFromStr}
        dateTo={dateToStr}
        userId={detailUserId}
        userIds={detailUserIds}
        role={detailRole}
        sources={detailSources || sources}
        departmentGroup={deptTab}
      />

      <StaffWorkTimelineDrawer
        open={timelineOpen}
        onClose={() => setTimelineOpen(false)}
        employee={timelineEmployee}
        dateFrom={dateFromStr}
        dateTo={dateToStr}
        sources={sources}
        departmentGroup={deptTab}
      />
    </div>
  )
}
