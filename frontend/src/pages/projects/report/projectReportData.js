import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { SCHEDULE_STATUS_OPTIONS } from '../constants'
import { fetchWbsTree } from '../api/projectApi'
import { mapWbsTreeResponse } from '../workspace/mapWbsTreeResponse'
import { flattenAllRows, buildWbsNumberMap } from '../workspace/buildWbsTree'

export const REPORT_MAX_TIMELINE_DAYS = 365

const fmtPct = (v) => (v == null || v === '' ? '—' : `${v}%`)
const fmtNum = (v, digits = 2) => {
  if (v == null || v === '') return '—'
  const n = Number(v)
  if (Number.isNaN(n)) return String(v)
  return Number.isInteger(n) ? String(n) : n.toFixed(digits)
}

const scheduleStatusLabel = (code) => {
  const opt = SCHEDULE_STATUS_OPTIONS.find((o) => o.value === code)
  return opt?.label || code || '—'
}

/** KPI dùng chung PDF / Excel — khớp tab Tổng quan. */
export const buildProjectReportKpis = (stats = {}) => {
  const rows = [
    { label: 'Tiến độ', value: fmtPct(stats.overall_progress ?? 0) },
    { label: '% KH', value: fmtPct(stats.planned_progress ?? 0) },
    { label: 'CTP', value: fmtNum(stats.spi) },
    { label: 'Trạng thái lịch', value: scheduleStatusLabel(stats.schedule_status) },
    {
      label: 'Công việc',
      value: `${stats.tasks_completed ?? 0}/${stats.tasks_total ?? 0}`,
    },
    { label: 'Đường găng', value: String(stats.critical_count ?? 0) },
    { label: 'Chậm tiến độ', value: String(stats.delayed_count ?? 0) },
    { label: 'Cột mốc', value: String(stats.milestone_count ?? 0) },
  ]

  if (stats.bac != null || stats.pv != null || stats.ev != null || stats.ac != null) {
    rows.push(
      { label: 'Ngân sách HT (BAC)', value: fmtNum(stats.bac, 1) },
      { label: 'Giá trị KH (PV)', value: fmtNum(stats.pv, 1) },
      { label: 'Giá trị TH (EV)', value: fmtNum(stats.ev, 1) },
      { label: 'Chi phí TT (AC)', value: fmtNum(stats.ac, 1) },
      { label: 'CTP EVM', value: fmtNum(stats.evm_spi) },
      { label: 'CPI', value: fmtNum(stats.cpi) },
    )
  }

  return rows
}

/** Single source: wbs-tree + dashboard meta (Sprint 5). */
export const loadProjectReportData = async (projectId, { asOf } = {}) => {
  const asOfIso = asOf
    ? (dayjs.isDayjs(asOf) ? asOf : dayjs(asOf)).format('YYYY-MM-DD')
    : undefined

  const [wbsData, dashRes] = await Promise.all([
    fetchWbsTree(projectId, { asOf: asOfIso, includeCritical: true }),
    api.get(`/projects/${projectId}/dashboard/`),
  ])
  const dash = getResponseObject(dashRes)
  const tree = mapWbsTreeResponse(wbsData, {
    project: dash?.project,
    phases: [],
    tasks: [],
  })
  const wbsNumberMap = buildWbsNumberMap(tree)
  const rows = flattenAllRows(tree)

  return {
    project: {
      ...(dash?.project || {}),
      manager_name:
        dash?.project?.project_manager_name ||
        wbsData?.tree?.assignees ||
        '',
    },
    stats: dash?.stats || {},
    wbsData,
    tree,
    wbsNumberMap,
    rows,
    generatedAt: dayjs(),
    reportDate: asOfIso ? dayjs(asOfIso) : dayjs(),
    asOf: wbsData?.as_of || asOfIso,
    version: wbsData?.version,
  }
}

export const buildReportDateRange = (
  project,
  rows,
  reportDate = dayjs(),
  { dateFrom, dateTo } = {},
) => {
  let min
  let max
  let isCustomRange = false

  if (dateFrom && dateTo) {
    min = dayjs(dateFrom).startOf('day')
    max = dayjs(dateTo).startOf('day')
    if (max.isBefore(min, 'day')) {
      const swap = min
      min = max
      max = swap
    }
    isCustomRange = true
  } else {
    min = project?.start_date ? dayjs(project.start_date) : null
    max = project?.planned_end_date ? dayjs(project.planned_end_date) : null

    rows.forEach((node) => {
      if (node.startDate) {
        const s = dayjs(node.startDate)
        if (!min || s.isBefore(min)) min = s
      }
      if (node.finishDate) {
        const e = dayjs(node.finishDate)
        if (!max || e.isAfter(max)) max = e
      }
    })

    if (!min) min = reportDate.startOf('month')
    if (!max) max = min.add(30, 'day')

    min = min.startOf('day')
    max = max.endOf('month').startOf('day')
  }

  if (max.diff(min, 'day') > REPORT_MAX_TIMELINE_DAYS) {
    max = min.add(REPORT_MAX_TIMELINE_DAYS, 'day')
  }

  return { min, max, isCustomRange }
}

export const buildTimelineDays = (min, max) => {
  const days = []
  let cur = min
  while (!cur.isAfter(max, 'day')) {
    days.push(cur)
    cur = cur.add(1, 'day')
  }
  return days
}

const buildFullMonthDays = (monthKey) => {
  const start = dayjs(`${monthKey}-01`).startOf('month')
  const end = start.endOf('month').startOf('day')
  return buildTimelineDays(start, end)
}

const buildFullQuarterDays = (quarterKey) => {
  const [y, qStr] = quarterKey.split('-Q')
  const quarter = parseInt(qStr, 10)
  const start = dayjs(`${y}-01-01`)
    .month((quarter - 1) * 3)
    .startOf('month')
  const end = start.add(2, 'month').endOf('month').startOf('day')
  return buildTimelineDays(start, end)
}

/** Split timeline for multi-page PDF/Excel. mode: 'month' | 'quarter' | 'none' */
export const splitTimelinePages = (days, mode = 'month') => {
  if (!days.length || mode === 'none') {
    return [{ label: 'full', days }]
  }

  const pages = []
  let bucket = []
  let key = null

  const pageKey = (d) => {
    if (mode === 'quarter') {
      const q = Math.floor(d.month() / 3) + 1
      return `${d.year()}-Q${q}`
    }
    return d.format('YYYY-MM')
  }

  const pageLabel = (k, modeType) => {
    if (modeType === 'quarter') {
      const [y, q] = k.split('-Q')
      return `Quý ${q}/${y}`
    }
    return dayjs(`${k}-01`).format('MM/YYYY')
  }

  const pageDays = (k, modeType) => {
    if (modeType === 'month') return buildFullMonthDays(k)
    if (modeType === 'quarter') return buildFullQuarterDays(k)
    return bucket
  }

  const pushPage = (k) => {
    pages.push({ label: pageLabel(k, mode), days: pageDays(k, mode), key: k })
  }

  days.forEach((d) => {
    const k = pageKey(d)
    if (key !== null && k !== key && bucket.length) {
      pushPage(key)
      bucket = []
    }
    key = k
    bucket.push(d)
  })
  if (bucket.length) {
    pushPage(key)
  }
  return pages
}
