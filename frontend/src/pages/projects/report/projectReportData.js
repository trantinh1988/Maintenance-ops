import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { fetchWbsTree } from '../api/projectApi'
import { mapWbsTreeResponse } from '../workspace/mapWbsTreeResponse'
import { flattenAllRows } from '../workspace/buildWbsTree'

export const REPORT_MAX_TIMELINE_DAYS = 365

/** Single source: wbs-tree + dashboard meta (Sprint 5). */
export const loadProjectReportData = async (projectId, { asOf } = {}) => {
  const asOfIso = asOf
    ? (dayjs.isDayjs(asOf) ? asOf : dayjs(asOf)).format('YYYY-MM-DD')
    : undefined

  const [wbsData, dashRes] = await Promise.all([
    fetchWbsTree(projectId, { asOf: asOfIso }),
    api.get(`/projects/${projectId}/dashboard/`),
  ])
  const dash = getResponseObject(dashRes)
  const tree = mapWbsTreeResponse(wbsData, {
    project: dash?.project,
    phases: [],
    tasks: [],
  })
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

/** Split timeline for multi-page PDF. mode: 'month' | 'quarter' | 'none' */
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

  days.forEach((d) => {
    const k = pageKey(d)
    if (key !== null && k !== key && bucket.length) {
      pages.push({ label: pageLabel(key, mode), days: bucket, key })
      bucket = []
    }
    key = k
    bucket.push(d)
  })
  if (bucket.length) {
    pages.push({ label: pageLabel(key, mode), days: bucket, key })
  }
  return pages
}
