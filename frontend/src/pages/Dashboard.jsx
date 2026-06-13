import { useEffect, useRef, useState } from 'react'
import { Row, Col, Card, Statistic, Tag, Spin, Progress, Badge, Empty, Button, Space, List, Divider, Modal, Descriptions, Avatar, Checkbox, Timeline } from 'antd'
import {
  HomeOutlined,
  ToolOutlined,
  WarningOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  AlertOutlined,
  RightOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  EnvironmentOutlined,
  UserOutlined,
  DownloadOutlined,
  CalendarOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { fetchFromSchedules } from '../utils/apiCache'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import { OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'
import { filterBatchesExcludingStopped, countUniqueBuildingsWithBatchStatus } from './Maintenance/utils'

// Cùng key với trang Lịch công tác (Reports) để cột Nhân viên đồng bộ
const WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY = 'work_schedule_employee_overrides_v1'

const Dashboard = () => {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState({
    total_buildings: 0,
    in_progress_by_batch: 0,
    upcoming_maintenance: 0,
    open_incidents: 0,
    active_buildings: 0,
    inactive_buildings: 0,
    maintenance_pending: 0,
    maintenance_overdue: 0,
    maintenance_total: 0,
  })
  const [maintenanceDue, setMaintenanceDue] = useState([])
  const maintenanceDueAllRef = useRef([])
  const [maintenanceDueTotal, setMaintenanceDueTotal] = useState(0)
  const [maintenanceDuePagination, setMaintenanceDuePagination] = useState({ current: 1, pageSize: 5 })
  const [maintenanceOverdue, setMaintenanceOverdue] = useState([])
  const maintenanceOverdueAllRef = useRef([])
  const [maintenanceOverdueTotal, setMaintenanceOverdueTotal] = useState(0)
  const [maintenanceOverduePagination, setMaintenanceOverduePagination] = useState({ current: 1, pageSize: 5 })
  const [recentRepairs, setRecentRepairs] = useState([])
  const [scheduleTasks, setScheduleTasks] = useState([])
  const scheduleTasksAllRef = useRef([])
  const [scheduleTasksTotal, setScheduleTasksTotal] = useState(0)
  const [scheduleTasksPagination, setScheduleTasksPagination] = useState({ current: 1, pageSize: 5 })
  // Trạng thái loading riêng cho card "Bảo trì tới hạn / quá hạn" (phụ thuộc from_schedules nặng)
  const [maintenanceBatchesLoading, setMaintenanceBatchesLoading] = useState(true)
  const [historyStats, setHistoryStats] = useState({
    total: 0,
    on_time: 0,
    late: 0,
    early: 0,
  })
  const [historyDetailModalOpen, setHistoryDetailModalOpen] = useState(false)
  const [historyDetailData, setHistoryDetailData] = useState(null)
  const [historyDetailLoading, setHistoryDetailLoading] = useState(false)
  const [repairDetailModalOpen, setRepairDetailModalOpen] = useState(false)
  const [repairDetailData, setRepairDetailData] = useState(null)
  const [repairDetailLoading, setRepairDetailLoading] = useState(false)
  const [incidentDetailModalOpen, setIncidentDetailModalOpen] = useState(false)
  const [incidentDetailData, setIncidentDetailData] = useState(null)
  const [incidentDetailLoading, setIncidentDetailLoading] = useState(false)
  const [scheduleDetailModalOpen, setScheduleDetailModalOpen] = useState(false)
  const [scheduleDetailRecord, setScheduleDetailRecord] = useState(null)

  // Cache endpoint nặng /maintenance/plans/from_schedules/ để tránh gọi mỗi 30s
  const maintenanceBatchesCacheRef = useRef([])
  const maintenanceBatchesFetchedAtRef = useRef(0)
  const maintenanceSchedulesCacheRef = useRef([])
  const maintenanceSchedulesFetchedAtRef = useRef(0)

  // Helper: sort by các field ngày theo thứ tự ưu tiên, mới nhất trước
  const sortByFieldsDesc = (fields) => (a, b) => {
    const getTime = (obj) => {
      if (!obj) return 0
      for (const field of fields) {
        const value = obj[field]
        if (value) {
          const t = dayjs(value)
          if (t.isValid()) return t.valueOf()
        }
      }
      return 0
    }
    return getTime(b) - getTime(a)
  }

  // Helper functions for repair status
  const getRepairStatusColor = (status) => {
    const colors = {
      received: 'blue',
      in_progress: 'processing',
      completed: 'success',
      returned: 'default',
      cancelled: 'error',
    }
    return colors[status] || 'default'
  }

  const getRepairStatusLabel = (status) => {
    const labels = {
      received: 'Đã tiếp nhận',
      in_progress: 'Đang sửa chữa',
      completed: 'Hoàn thành',
      returned: 'Đã trả',
      cancelled: 'Đã hủy',
    }
    return labels[status] || status
  }

  const getWarrantyStatusLabel = (status) => {
    const labels = {
      in_warranty: 'Còn bảo hành',
      out_of_warranty: 'Hết bảo hành',
      unknown: 'Không xác định',
    }
    return labels[status] || status || 'Không xác định'
  }

  const dashboardFetchingRef = useRef(false)
  const scheduleTasksFetchingRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      await fetchDashboardData(true)
      // Trì hoãn để ưu tiên API nặng của Dashboard, tránh tranh worker với from_schedules
      await new Promise((r) => setTimeout(r, 5000))
      if (!cancelled) await fetchScheduleTasks()
    }
    load()

    // Auto-refresh every 2 minutes — tuần tự để tránh dồn request làm 504
    const interval = setInterval(async () => {
      await fetchDashboardData(false)
      if (!cancelled) await fetchScheduleTasks()
    }, 120000)

    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  // Phân trang in-memory cho card "Lịch công tác hôm nay"
  useEffect(() => {
    const all = Array.isArray(scheduleTasksAllRef.current) ? scheduleTasksAllRef.current : []
    const { current, pageSize } = scheduleTasksPagination
    const start = (current - 1) * pageSize
    const end = start + pageSize
    setScheduleTasks(all.slice(start, end))
  }, [scheduleTasksPagination.current, scheduleTasksPagination.pageSize, scheduleTasksTotal])

  // Phân trang in-memory cho card "Bảo trì tới hạn" (mặc định 5 items/trang)
  useEffect(() => {
    const all = Array.isArray(maintenanceDueAllRef.current) ? maintenanceDueAllRef.current : []
    const { current, pageSize } = maintenanceDuePagination
    const start = (current - 1) * pageSize
    const end = start + pageSize
    setMaintenanceDue(all.slice(start, end))
  }, [maintenanceDuePagination.current, maintenanceDuePagination.pageSize, maintenanceDueTotal])

  // Phân trang in-memory cho card "Bảo trì quá hạn" (mặc định 5 items/trang)
  useEffect(() => {
    const all = Array.isArray(maintenanceOverdueAllRef.current) ? maintenanceOverdueAllRef.current : []
    const { current, pageSize } = maintenanceOverduePagination
    const start = (current - 1) * pageSize
    const end = start + pageSize
    setMaintenanceOverdue(all.slice(start, end))
  }, [maintenanceOverduePagination.current, maintenanceOverduePagination.pageSize, maintenanceOverdueTotal])

  const fetchDashboardData = async (showLoading = true) => {
    if (dashboardFetchingRef.current) return
    dashboardFetchingRef.current = true
    try {
      if (showLoading) {
        setLoading(true)
      }

      // Gọi theo 2 đợt (tối đa 3 song song/đợt) — tránh dồn request làm 504 trên VPS
      const operatingYearParam = (() => {
        try {
          const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
          if (Number.isFinite(v)) return v
        } catch (_) {}
        return dayjs().year()
      })()

      const [buildingsTotalRes, buildingsActiveRes, incidentsRes] = await Promise.all([
        api.get('/buildings/', { params: { building_type: 'building', page: 1, page_size: 1 } }).catch(() => ({ data: { count: 0 } })),
        api.get('/buildings/', { params: { building_type: 'building', status: 'active', page: 1, page_size: 1 } }).catch(() => ({ data: { count: 0 } })),
        api.get('/incidents/', {
          params: { status: 'open', slim: 1, page_size: 500, cache_ttl: 60 },
        }).catch(() => ({ data: [] })),
      ])

      const [repairsRes, historyStatsRes] = await Promise.all([
        api.get('/repairs/', { params: { page_size: 10 } }).catch(() => ({ data: [] })),
        api.get('/maintenance/history/statistics/', {
          params: { operating_year: operatingYearParam },
        }).catch(() => ({ data: {} })),
      ])

      // Lấy số lượng công trình từ pagination (count) — không cần fetch toàn bộ danh sách
      const getBuildingCount = (res) => {
        const d = res?.data
        if (typeof d?.count === 'number') return d.count
        if (Array.isArray(d)) return d.length
        if (Array.isArray(d?.results)) return d.count ?? d.results.length
        return 0
      }
      const totalBuildings = getBuildingCount(buildingsTotalRes)
      const activeBuildings = getBuildingCount(buildingsActiveRes)
      const inactiveBuildings = Math.max(0, totalBuildings - activeBuildings)

      let incidents = getResponseData(incidentsRes) || []
      if (!Array.isArray(incidents)) incidents = []
      incidents = incidents.sort(sortByFieldsDesc(['created_at', 'reported_at']))
      // Sự cố gần đây: không hiển thị sự cố trạng thái "Hoàn thành" (resolved, closed, hoặc công việc đột xuất completed)
      const completedStatuses = ['resolved', 'closed']
      incidents = incidents.filter(
        (i) => i && !completedStatuses.includes(i.status) && i.urgent_work_status !== 'completed'
      )

      let repairsList = getResponseData(repairsRes) || []
      repairsList = repairsList.sort((a, b) => {
        const aReceived = (a?.status === 'received') ? 1 : 0
        const bReceived = (b?.status === 'received') ? 1 : 0
        if (bReceived !== aReceived) return bReceived - aReceived
        return sortByFieldsDesc(['created_at', 'receive_date', 'updated_at'])(a, b)
      })
      setRecentRepairs(repairsList.slice(0, 5))

      const historyStatsData = historyStatsRes?.data
      const historyStatsPayload = Array.isArray(historyStatsData) ? {} : (historyStatsData || {})
      setHistoryStats({
        total: historyStatsPayload?.total ?? historyStatsPayload?.total_count ?? 0,
        on_time: historyStatsPayload?.on_time ?? 0,
        late: historyStatsPayload?.late ?? 0,
        early: historyStatsPayload?.early ?? 0,
      })

      // ── Cập nhật ngay các thống kê "nhanh" (không cần from_schedules) ──────
      // Dashboard hiển thị ngay lập tức, không chờ endpoint nặng from_schedules
      setStats(prev => ({
        ...prev,
        total_buildings: totalBuildings,
        open_incidents: incidents.length,
        active_buildings: activeBuildings,
        inactive_buildings: inactiveBuildings,
      }))
      // Ẩn loading spinner ngay sau khi có số liệu cơ bản — không chờ from_schedules
      if (showLoading) setLoading(false)
      // Bật trạng thái loading riêng cho 2 card bảo trì (dữ liệu từ from_schedules)
      setMaintenanceBatchesLoading(true)

      // Tính toán "Bảo trì tới hạn" (Dashboard khớp tab "Bảo trì tới hạn"):
      // Dedupe theo (building_id + system_type_id), loại trừ công trình "Ngừng"
      let maintenanceDueList = []
      let maintenancePending = 0

      // "Bảo trì quá hạn" (Dashboard tuân thủ logic danh sách tab "Bảo trì quá hạn"):
      // - Nếu đã có DONE: ngày đến hạn = ngày thực hiện gần nhất + chu kỳ, quá hạn nếu ngày đến hạn < hôm nay
      // - Nếu chưa có DONE: quá hạn nếu có đợt planned/in_progress có ngày dự kiến < hôm nay
      // - Dedupe theo (building + system) và giữ item quá hạn nhiều nhất
      let maintenanceOverdueList = []
      let maintenanceOverdueCount = 0

      const today = dayjs().startOf('day')
      const DUE_DAYS_THRESHOLD = 20
      const operatingYear = (() => {
        try {
          const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
          if (Number.isFinite(v)) return v
        } catch (_) {}
        return dayjs().year()
      })()

      // 1) Dashboard bảo trì: batches + schedules (để loại công trình "Ngừng")
      const nowMs = Date.now()
      const CACHE_TTL_MS = 2 * 60 * 1000 // 2 phút
      const needsBatchesRefresh =
        showLoading ||
        !Array.isArray(maintenanceBatchesCacheRef.current) ||
        maintenanceBatchesCacheRef.current.length === 0 ||
        nowMs - (maintenanceBatchesFetchedAtRef.current || 0) > CACHE_TTL_MS
      const needsSchedulesRefresh =
        showLoading ||
        !Array.isArray(maintenanceSchedulesCacheRef.current) ||
        maintenanceSchedulesCacheRef.current.length === 0 ||
        nowMs - (maintenanceSchedulesFetchedAtRef.current || 0) > CACHE_TTL_MS

      const fetchMaintenanceSchedules = async () => {
        if (!needsSchedulesRefresh) {
          return maintenanceSchedulesCacheRef.current
        }
        try {
          let allSchedules = []
          let page = 1
          let hasMore = true
          while (hasMore && page <= 100) {
            const res = await api.get('/maintenance/schedules/', {
              timeout: 60000,
              params: { operating_year: operatingYear, page, page_size: 1000, cache_ttl: 120 },
            })
            const responseData = res?.data
            let pageSchedules = []
            if (Array.isArray(responseData)) {
              pageSchedules = responseData
              hasMore = false
            } else if (Array.isArray(responseData?.results)) {
              pageSchedules = responseData.results
              hasMore = !!responseData.next
              if (hasMore) page += 1
            } else {
              const data = getResponseData(res)
              pageSchedules = Array.isArray(data) ? data : []
              hasMore = false
            }
            if (pageSchedules.length > 0) {
              allSchedules = allSchedules.concat(pageSchedules)
            }
            if (pageSchedules.length === 0) hasMore = false
          }
          maintenanceSchedulesCacheRef.current = allSchedules
          maintenanceSchedulesFetchedAtRef.current = nowMs
          return allSchedules
        } catch (e) {
          console.warn('[Dashboard] Failed to fetch maintenance schedules, using cache fallback:', e?.message || e)
          return Array.isArray(maintenanceSchedulesCacheRef.current) ? maintenanceSchedulesCacheRef.current : []
        }
      }

      const fetchMaintenanceBatches = async () => {
        if (!needsBatchesRefresh) {
          return maintenanceBatchesCacheRef.current
        }
        try {
          const res = await fetchFromSchedules(api, {
            operating_year: operatingYear,
            timeout: 90000,
          })
          const data = getResponseData(res) || []
          const batches = Array.isArray(data) ? data : []
          maintenanceBatchesCacheRef.current = batches
          maintenanceBatchesFetchedAtRef.current = nowMs
          return batches
        } catch (e) {
          console.warn('[Dashboard] Failed to fetch maintenance batches (from_schedules), using cache fallback:', e?.message || e)
          return Array.isArray(maintenanceBatchesCacheRef.current) ? maintenanceBatchesCacheRef.current : []
        }
      }

      // Endpoint nặng: gọi tuần tự để không tranh worker Gunicorn
      const maintenanceBatches = await fetchMaintenanceBatches()
      const rawSchedules = await fetchMaintenanceSchedules()

      const parseToStartOfDay = (v) => {
        if (!v) return null
        const d = dayjs(v).startOf('day')
        return d.isValid() ? d : null
      }

      // Loại trừ công trình trạng thái "Ngừng" (giống tab Bảo trì tới hạn / quá hạn)
      const activeMaintenanceBatches = filterBatchesExcludingStopped(maintenanceBatches, rawSchedules)

      // "Bảo trì đang làm": UNIQUE công trình có đợt trạng thái in_progress (khớp tab Đợt bảo trì)
      const maintenanceInProgress = countUniqueBuildingsWithBatchStatus(activeMaintenanceBatches, 'in_progress')

      // Group theo schedule để tính "ngày đến hạn" duy nhất cho mỗi schedule
      const bySchedule = new Map()
      activeMaintenanceBatches.forEach((b) => {
        const scheduleKey = `${b.schedule_id || 'no-schedule'}-${b.building_id}-${b.system_type_id}`
        if (!bySchedule.has(scheduleKey)) bySchedule.set(scheduleKey, [])
        bySchedule.get(scheduleKey).push(b)
      })

      const dueCandidates = []
      const overdueCandidates = []

      bySchedule.forEach((items) => {
        if (!items || items.length === 0) return

        const cycleMonthsRaw =
          items.find((x) => Number(x?.chu_ky_thang) > 0)?.chu_ky_thang ??
          items.find((x) => Number(x?.cycle_months) > 0)?.cycle_months ??
          3
        const cycleMonths = Number(cycleMonthsRaw) > 0 ? Number(cycleMonthsRaw) : 3

        // lastDone: DONE + (ngay_thuc_hien || ngay_du_kien || ngay_bat_dau)
        const doneItems = items
          .filter((x) => String(x?.trang_thai || '').toLowerCase() === 'done')
          .map((x) => {
            const baseStr = x.ngay_thuc_hien || x.ngay_du_kien || x.ngay_bat_dau
            const baseDay = parseToStartOfDay(baseStr)
            return { x, baseStr, baseDay }
          })
          .filter((r) => !!r.baseDay)
          .sort((a, b) => b.baseDay.valueOf() - a.baseDay.valueOf())

        const lastDone = doneItems[0] || null

        // =========================
        // A) Bảo trì tới hạn (Dashboard rule): chỉ tính khi có DONE
        // =========================
        if (lastDone?.baseDay) {
          const dueDate = lastDone.baseDay.add(cycleMonths, 'month').startOf('day')
          const dotNum = Number(lastDone?.x?.so_thu_tu_dot || 0) + 1
          const nextDotItem = items.find((x) => Number(x?.so_thu_tu_dot) === dotNum) || null
          const representative = nextDotItem || lastDone.x || items[0]

          const positiveDots = items
            .map((x) => Number(x?.so_thu_tu_dot))
            .filter((n) => Number.isFinite(n) && n > 0)
          const maxContractDot = positiveDots.length ? Math.max(...positiveDots) : 0
          const endHd = parseToStartOfDay(items.find((x) => x?.end_date_hd)?.end_date_hd)
          const nextOutOfContract =
            (maxContractDot > 0 && dotNum > maxContractDot) || (endHd && dueDate.isAfter(endHd))

          if (dueDate && dueDate.isValid() && !nextOutOfContract) {
            const daysUntil = dueDate.diff(today, 'days')
            if (daysUntil >= 0 && daysUntil <= DUE_DAYS_THRESHOLD) {
              dueCandidates.push({
                building_name: representative?.building_name || null,
                building_id: representative?.building_id ?? null,
                system_type_name: representative?.system_type_name || null,
                system_type_id: representative?.system_type_id ?? null,
                dueDate: dueDate.format('YYYY-MM-DD'),
                daysUntil,
                so_thu_tu_dot: dotNum,
              })
            }
          }
        }

        // =========================
        // B) Bảo trì quá hạn (Dashboard rule): giống tab "Bảo trì quá hạn"
        // - Có DONE: ngày đến hạn = ngày thực hiện gần nhất + chu kỳ
        // - Chưa có DONE: quá hạn nếu có non-done với ngày dự kiến < hôm nay
        // =========================
        let overdueDueDate = null
        let overdueRepresentative = items[0]
        let overdueDotNum = Number(overdueRepresentative?.so_thu_tu_dot || 1)

        if (lastDone?.baseDay) {
          overdueDueDate = lastDone.baseDay.add(cycleMonths, 'month').startOf('day')
          overdueDotNum = Number(lastDone?.x?.so_thu_tu_dot || 0) + 1
          const nextDotItem = items.find((x) => Number(x?.so_thu_tu_dot) === overdueDotNum) || null
          overdueRepresentative = nextDotItem || lastDone.x || overdueRepresentative

          const positiveDots = items
            .map((x) => Number(x?.so_thu_tu_dot))
            .filter((n) => Number.isFinite(n) && n > 0)
          const maxContractDot = positiveDots.length ? Math.max(...positiveDots) : 0
          const endHd = parseToStartOfDay(items.find((x) => x?.end_date_hd)?.end_date_hd)
          if (maxContractDot > 0 && overdueDotNum > maxContractDot) {
            return
          }
          if (endHd && overdueDueDate.isAfter(endHd)) {
            return
          }
        } else {
          const candidatesPast = items
            .filter((x) => String(x?.trang_thai || '').toLowerCase() !== 'done')
            .map((x) => {
              const dStr = x.ngay_du_kien || x.ngay_bat_dau
              const d = parseToStartOfDay(dStr)
              return { x, dStr, d }
            })
            .filter((r) => !!r.d)
            .filter((r) => r.d.diff(today, 'days') < 0)
            .sort((a, b) => a.d.valueOf() - b.d.valueOf())

          const overdueCandidate = candidatesPast[0] || null
          if (!overdueCandidate?.d) {
            return
          }
          overdueDueDate = overdueCandidate.d
          overdueRepresentative = overdueCandidate.x
          overdueDotNum = Number(overdueCandidate?.x?.so_thu_tu_dot || 1)
        }

        if (!overdueDueDate || !overdueDueDate.isValid()) return

        const overdueDaysUntil = overdueDueDate.diff(today, 'days')
        if (overdueDaysUntil < 0) {
          const cutoffDate = dayjs('2025-12-31').startOf('day')
          if (
            overdueDueDate.isBefore(cutoffDate.add(1, 'day')) &&
            String(overdueRepresentative?.trang_thai || '').toLowerCase() === 'done'
          ) {
            return
          }
          overdueCandidates.push({
            building_name: overdueRepresentative?.building_name || null,
            building_id: overdueRepresentative?.building_id ?? null,
            system_type_name: overdueRepresentative?.system_type_name || null,
            system_type_id: overdueRepresentative?.system_type_id ?? null,
            dueDate: overdueDueDate.format('YYYY-MM-DD'),
            ngay_du_kien:
              overdueRepresentative?.ngay_du_kien ||
              overdueRepresentative?.ngay_bat_dau ||
              overdueDueDate.format('YYYY-MM-DD'),
            daysOverdue: Math.abs(overdueDaysUntil),
            so_thu_tu_dot: overdueDotNum,
            cycle_months: overdueRepresentative?.cycle_months || overdueRepresentative?.chu_ky_thang || cycleMonths,
          })
        }
      })

      // Dedupe theo (building_id + system_type_id) — khớp tab "Bảo trì tới hạn"
      const uniqueDueMap = new Map()
      dueCandidates.forEach((x) => {
        const buildingId = String(x?.building_id ?? '').trim()
        const systemTypeId = String(x?.system_type_id ?? '').trim()
        if (!buildingId || !systemTypeId) return
        const uniqueKey = `${buildingId}-${systemTypeId}`
        if (!uniqueDueMap.has(uniqueKey)) {
          uniqueDueMap.set(uniqueKey, {
            building_id: x.building_id ?? null,
            building_name: x.building_name,
            system_type_name: x.system_type_name || '-',
            dueDate: x.dueDate || '',
            daysUntil: x.daysUntil ?? 0,
            so_thu_tu_dot: x.so_thu_tu_dot ?? null,
          })
        } else {
          const existing = uniqueDueMap.get(uniqueKey)
          if ((x.daysUntil ?? 0) < (existing?.daysUntil ?? 0)) {
            uniqueDueMap.set(uniqueKey, {
              building_id: x.building_id ?? null,
              building_name: x.building_name,
              system_type_name: x.system_type_name || '-',
              dueDate: x.dueDate || '',
              daysUntil: x.daysUntil ?? 0,
              so_thu_tu_dot: x.so_thu_tu_dot ?? null,
            })
          } else if (
            (x.daysUntil ?? 0) === (existing?.daysUntil ?? 0) &&
            Number(x?.so_thu_tu_dot || 0) < Number(existing?.so_thu_tu_dot || 0)
          ) {
            uniqueDueMap.set(uniqueKey, {
              building_id: x.building_id ?? null,
              building_name: x.building_name,
              system_type_name: x.system_type_name || '-',
              dueDate: x.dueDate || '',
              daysUntil: x.daysUntil ?? 0,
              so_thu_tu_dot: x.so_thu_tu_dot ?? null,
            })
          }
        }
      })

      const maintenanceDueSorted = Array.from(uniqueDueMap.values()).sort((a, b) => {
        const daysDiff = (a.daysUntil ?? 0) - (b.daysUntil ?? 0)
        if (daysDiff !== 0) return daysDiff
        return (a.building_name || '').localeCompare(b.building_name || '', 'vi', { sensitivity: 'base' })
      })

      // Thống kê card: cùng công trình + cùng ngày đến hạn = 1 (danh sách vẫn theo từng hệ thống)
      const dueStatsGroupedMap = new Map()
      maintenanceDueSorted.forEach((x) => {
        const buildingId = String(x?.building_id ?? '').trim()
        const buildingName = String(x?.building_name ?? '').trim()
        const dueDateKey = String(x?.dueDate ?? '').trim()
        if ((!buildingId && !buildingName) || !dueDateKey) return
        const groupKey = buildingId ? `${buildingId}|${dueDateKey}` : `${buildingName}|${dueDateKey}`
        if (!dueStatsGroupedMap.has(groupKey)) {
          dueStatsGroupedMap.set(groupKey, { daysUntil: x?.daysUntil ?? 0 })
          return
        }
        const existing = dueStatsGroupedMap.get(groupKey)
        if ((x?.daysUntil ?? 0) < (existing?.daysUntil ?? 0)) {
          dueStatsGroupedMap.set(groupKey, { daysUntil: x?.daysUntil ?? 0 })
        }
      })
      maintenancePending = dueStatsGroupedMap.size
      maintenanceDueAllRef.current = maintenanceDueSorted
      setMaintenanceDueTotal(maintenanceDueSorted.length)
      // Clamp current page nếu vượt maxPage sau khi dữ liệu thay đổi
      const maxPage = Math.max(1, Math.ceil((maintenanceDueSorted.length || 0) / maintenanceDuePagination.pageSize))
      if (maintenanceDuePagination.current > maxPage) {
        setMaintenanceDuePagination((p) => ({ ...p, current: maxPage }))
      }

      // 2) Dashboard "Bảo trì quá hạn": dedupe theo (building + system), giữ item quá hạn nhiều nhất
      const overdueMap = new Map()
      overdueCandidates.forEach((x) => {
        const bid = String(x?.building_id ?? x?.building_name ?? '').trim()
        const sid = String(x?.system_type_id ?? x?.system_type_name ?? '').trim()
        if (!bid || !sid) return
        const key = `${bid}|${sid}`
        if (!overdueMap.has(key)) {
          overdueMap.set(key, x)
        } else {
          const existing = overdueMap.get(key)
          if ((x.daysOverdue || 0) > (existing?.daysOverdue || 0)) {
            overdueMap.set(key, x)
          } else if ((x.daysOverdue || 0) === (existing?.daysOverdue || 0)) {
            const xDot = Number(x?.so_thu_tu_dot || 0)
            const eDot = Number(existing?.so_thu_tu_dot || 0)
            if (xDot > 0 && eDot > 0 && xDot < eDot) overdueMap.set(key, x)
          }
        }
      })

      maintenanceOverdueList = Array.from(overdueMap.values()).sort((a, b) => {
        const daysDiff = (b.daysOverdue || 0) - (a.daysOverdue || 0)
        if (daysDiff !== 0) return daysDiff
        return (a.building_name || '').localeCompare(b.building_name || '', 'vi', { sensitivity: 'base' })
      })

      // Thống kê card: cùng công trình + cùng ngày đến hạn = 1 (danh sách vẫn theo từng hệ thống)
      const overdueStatsGroupedMap = new Map()
      maintenanceOverdueList.forEach((x) => {
        const buildingId = String(x?.building_id ?? '').trim()
        const buildingName = String(x?.building_name ?? '').trim()
        const dueDateKey = String(x?.dueDate ?? x?.ngay_du_kien ?? x?.ngay_bat_dau ?? '').trim()
        if ((!buildingId && !buildingName) || !dueDateKey) return
        const groupKey = buildingId ? `${buildingId}|${dueDateKey}` : `${buildingName}|${dueDateKey}`
        if (!overdueStatsGroupedMap.has(groupKey)) {
          overdueStatsGroupedMap.set(groupKey, { daysOverdue: x?.daysOverdue ?? 0 })
          return
        }
        const existing = overdueStatsGroupedMap.get(groupKey)
        if ((x?.daysOverdue ?? 0) > (existing?.daysOverdue ?? 0)) {
          overdueStatsGroupedMap.set(groupKey, { daysOverdue: x?.daysOverdue ?? 0 })
        }
      })
      maintenanceOverdueCount = overdueStatsGroupedMap.size

      const maintenanceTotal = maintenancePending + maintenanceOverdueCount

      // Debug (opt-in): bật bằng localStorage.setItem('debug_dashboard','1')
      try {
        if (localStorage.getItem('debug_dashboard') === '1') {
          console.log('[Dashboard][MaintenanceCounts]', {
            operatingYear,
            maintenancePending,
            maintenanceOverdueCount,
            dueCandidates: dueCandidates.length,
            overdueCandidates: overdueCandidates.length,
            overdueUniqueCount: maintenanceOverdueCount,
          })
        }
      } catch (_) {}

      // Cập nhật số liệu bảo trì (đang làm / tới hạn / quá hạn) sau khi from_schedules trả về
      setStats(prev => ({
        ...prev,
        in_progress_by_batch: maintenanceInProgress,
        upcoming_maintenance: maintenancePending,
        maintenance_pending: maintenancePending,
        maintenance_overdue: maintenanceOverdueCount,
        maintenance_total: maintenanceTotal,
      }))

      maintenanceOverdueAllRef.current = maintenanceOverdueList
      setMaintenanceOverdueTotal(maintenanceOverdueList.length)
      const maxOverduePage = Math.max(1, Math.ceil((maintenanceOverdueList.length || 0) / maintenanceOverduePagination.pageSize))
      if (maintenanceOverduePagination.current > maxOverduePage) {
        setMaintenanceOverduePagination((p) => ({ ...p, current: maxOverduePage }))
      }
      setMaintenanceBatchesLoading(false)
      
    } catch (error) {
      console.error('Error fetching dashboard:', error)
    } finally {
      // Đảm bảo cả 2 loading state luôn được tắt dù có lỗi
      if (showLoading) setLoading(false)
      setMaintenanceBatchesLoading(false)
      dashboardFetchingRef.current = false
    }
  }

  const handleViewMaintenanceInProgressDetail = () => {
    navigate('/maintenance?tab=plan&trang_thai=in_progress&all_dots=1')
  }

  const handleViewMaintenanceDetail = () => {
    navigate('/maintenance?tab=due')
  }

  const handleViewMaintenanceOverdueDetail = () => {
    navigate('/maintenance?tab=overdue')
  }

  const handleViewIncidentDetail = () => {
    navigate('/incidents/list?status=open')
  }

  const handleViewRepairsDetail = () => {
    navigate('/repairs')
  }

  // Fetch Lịch công tác cho ngày hiện tại (theo thời gian thực)
  const fetchScheduleTasks = async () => {
    if (scheduleTasksFetchingRef.current) return
    scheduleTasksFetchingRef.current = true
    try {
      const today = dayjs().startOf('day')
      const todayStr = today.format('YYYY-MM-DD')
      
      // =========================
      // 1. Lấy dữ liệu gốc (giống Reports.jsx)
      // =========================
      let rawData = []

      // 1.1. PersonnelTask: Bảo trì + Sự cố (exclude_from_execution_plan)
      try {
      const endpoint = '/personnel/tasks/'
      const params = {
        exclude_from_execution_plan: 1,
        page: 1,
        page_size: 500,
        cache_ttl: 60,
        // Lọc theo ngày hiển thị (bao gồm multi-day tasks) để không mất danh sách theo ngày
        active_on: todayStr,
      }

        const allTasks = []
        let page = 1
        let hasMore = true

        while (hasMore) {
          const response = await api.get(endpoint, {
            params: { ...params, page },
            timeout: 90000,
          })
          if (!response || !response.data) break

          const respData = response.data
          const pageResults =
            respData?.results ?? respData?.data ?? (Array.isArray(respData) ? respData : [])
          const items = Array.isArray(pageResults) ? pageResults : []
          allTasks.push(...items)

          const totalCount = typeof respData?.count === 'number' ? respData.count : null
          if (items.length === 0) {
            hasMore = false
          } else if (totalCount != null) {
            hasMore = allTasks.length < totalCount
          } else {
            hasMore = !!respData?.next
          }
          page += 1
          if (page > 20) break
        }
        
        // Chỉ lấy maintenance + incident, loại bỏ từ execution plan
        const personnelData = allTasks.filter((task) => {
          if (!task) return false
          if (task.from_execution_plan) return false
          return task.work_type === 'maintenance' || task.work_type === 'incident'
        })
        

        rawData.push(...personnelData)
      } catch (err) {
        console.error('Error fetching personnel tasks:', err)
      }
      
      // 1.2. ConstructionWork
      try {
        const constructionResponse = await api
          .get('/construction-works/', { params: {} })
          .catch(() => ({ data: [] }))
        const constructionData = getResponseData(constructionResponse) || []
        
        const transformedConstructionData = (Array.isArray(constructionData)
          ? constructionData
          : []
        ).map((cw) => {
          const assignments = []
          if (cw.assignments && Array.isArray(cw.assignments) && cw.assignments.length > 0) {
            cw.assignments.forEach((a) => {
              if (a.user_id && a.user_name) {
                assignments.push({
                  user_id: a.user_id,
                  user_name: a.user_name,
                })
              }
            })
          }
          
          return {
            id: `construction_${cw.id}`,
            execution_date: cw.start_date,
            end_date: cw.end_date,
            incident_execution_datetime: cw.start_date,
            incident_end_datetime: cw.end_date,
            building_name: cw.building_name,
            system_type_name: cw.system || null,
            so_thu_tu_dot: null,
            assignments,
            status: cw.status,
            work_type: 'construction',
            building: null,
            system_type_id: null,
            source: 'construction_work',
            leader_id: cw.leader_id || cw.leader,
            leader_name: cw.leader_name || null,
            construction_description: cw.description || null,
          }
        })
        
        rawData.push(...transformedConstructionData)
      } catch (error) {
        console.error('Error fetching construction works:', error)
      }
      
      // 1.3. Repairs "Sửa tại công trình"
      try {
        const repairParams = { repair_location: 'at_site' }
        const repairsResponse = await api
          .get('/repairs/', { params: repairParams })
          .catch(() => ({ data: [] }))
        const repairsList = getResponseData(repairsResponse) || []
        
        const transformedRepairs = (Array.isArray(repairsList) ? repairsList : []).map((r) => {
          const ids = r.assigned_to_ids || []
          const names = r.assigned_to_names || []
          const assignments = ids.map((userId, i) => ({
            user_id: userId,
            user_name: names[i] || null,
          }))
          const buildingName =
            r.building_name ||
            r.equipment?.building_name ||
            r.equipment?.building?.name ||
            null
          return {
            id: `repair_${r.id}`,
            execution_date: r.actual_return_date || r.receive_date,
            incident_execution_datetime: r.receive_date,
            incident_end_datetime: r.actual_return_date,
            building_name: buildingName,
            system_type_name:
              r.system_type_name ||
              r.equipment?.system_type_name ||
              r.equipment?.system_type?.name ||
              null,
            so_thu_tu_dot: null,
            repair_description: r.description || null,
            assignments,
            status: r.status,
            work_type: 'repair',
            building: null,
            building_id: r.equipment?.building || null,
            system_type_id: r.equipment?.system_type || null,
            source: 'repair',
            leader_name: null,
            leader_id: null,
          }
        })

        rawData.push(...transformedRepairs)
      } catch (error) {
        console.error('Error fetching repairs:', error)
      }
      
      if (!Array.isArray(rawData)) {
        rawData = []
      }
      

      // =========================
      // 2. Chuẩn hóa giờ bắt đầu/kết thúc & expand theo ngày (giống Reports.jsx)
      // =========================

      // 2.1. Bổ sung incident_execution_datetime / incident_end_datetime cho maintenance + incident
      let data = rawData.map((task) => {
        if (
          (task.work_type === 'incident' || task.work_type === 'maintenance') &&
          (task.execution_date || task.end_date)
        ) {
          return {
            ...task,
            incident_execution_datetime: task.execution_date,
            incident_end_datetime: task.end_date,
          }
        }
        return task
      })

      // 2.2. Expand multi-day thành từng ngày (calendar day)
      // Quy ước: Chủ nhật là ngày nghỉ -> KHÔNG hiển thị task BẢO TRÌ (maintenance) vào Chủ nhật
      // Ngày tạm ngưng (excluded_dates): không đưa vào Lịch công tác (Card cũng ẩn)
      const expandedData = []
      let expandCount = 0
      let singleDayCount = 0
      let invalidDateCount = 0
      
      data.forEach((task) => {
        const rawExcluded = Array.isArray(task.excluded_dates) ? task.excluded_dates : []
        const excludedSet = new Set(rawExcluded.map((d) => (dayjs(d).isValid() ? dayjs(d).format('YYYY-MM-DD') : String(d).slice(0, 10))))
        const startDt = task.execution_date ? dayjs(task.execution_date) : null
        const endDt = task.end_date ? dayjs(task.end_date) : null

        if (!startDt || !startDt.isValid()) {
          invalidDateCount++
          expandedData.push(task)
          return
        }

        const startDay = startDt.startOf('day')
        const endDay = endDt && endDt.isValid() ? endDt.startOf('day') : startDay
        const calendarDays = endDay.diff(startDay, 'day') + 1

        if (calendarDays <= 1) {
          singleDayCount++
          // Single-day: nếu là maintenance và rơi vào Chủ nhật thì bỏ qua
          if (task.work_type === 'maintenance' && startDay.day() === 0) return
          if (excludedSet.has(startDay.format('YYYY-MM-DD'))) return
          expandedData.push({
            ...task,
            original_task_id: task.original_task_id || task.id,
            execution_date: startDay.format('YYYY-MM-DD'),
          })
          return
        }
        
        // Multi-day: expand thành từng ngày
        expandCount++
        for (let i = 0; i < calendarDays; i += 1) {
          const dayDate = startDay.add(i, 'day')
          const dayStr = dayDate.format('YYYY-MM-DD')
          if (excludedSet.has(dayStr)) continue
          // Multi-day: nếu là maintenance và ngày hiện tại rơi vào Chủ nhật thì bỏ qua
          if (task.work_type === 'maintenance' && dayDate.day() === 0) continue
          const isFirst = i === 0
          const isLast = i === calendarDays - 1

          let rowStart = task.incident_execution_datetime || task.execution_date
          let rowEnd = task.incident_end_datetime || task.end_date

          if (isFirst && isLast) {
            rowStart = task.incident_execution_datetime || task.execution_date
            rowEnd = task.incident_end_datetime || task.end_date
          } else if (isFirst) {
            rowStart = task.incident_execution_datetime || task.execution_date
            rowEnd = dayDate
              .hour(17)
              .minute(0)
              .second(0)
              .format('YYYY-MM-DDTHH:mm:ss')
          } else if (isLast) {
            rowStart = dayDate
              .hour(8)
              .minute(0)
              .second(0)
              .format('YYYY-MM-DDTHH:mm:ss')
            rowEnd = task.incident_end_datetime || task.end_date
          } else {
            rowStart = dayDate
              .hour(8)
              .minute(0)
              .second(0)
              .format('YYYY-MM-DDTHH:mm:ss')
            rowEnd = dayDate
              .hour(17)
              .minute(0)
              .second(0)
              .format('YYYY-MM-DDTHH:mm:ss')
          }

          expandedData.push({
            ...task,
            id: `${task.id}_day_${dayDate.format('YYYY-MM-DD')}`,
            original_task_id: task.original_task_id || task.id,
            execution_date: dayDate.format('YYYY-MM-DD'),
            incident_execution_datetime: rowStart,
            incident_end_datetime: rowEnd,
          })
        }
      })
      

      // =========================
      // 3. Lọc theo NGÀY HIỆN TẠI (calendar day)
      // =========================
      const todayData = expandedData.filter((task) => {
        // Ưu tiên execution_date (đã được set khi expand)
        const src = task.execution_date || task.incident_execution_datetime || task.start_date || null
        if (!src) return false
        
        const d = dayjs(src)
        if (!d.isValid()) return false
        
        // So sánh theo ngày (calendar day) - dùng startOf('day') và isSame để tránh timezone issues
        const taskDateOnly = d.startOf('day')
        const todayDateOnly = dayjs(todayStr).startOf('day')
        const matches = taskDateOnly.isSame(todayDateOnly, 'day')
        
        return matches
      })


      // =========================
      // 4. Group theo Ngày + Nhân viên + Công trình + Đợt + Loại thực hiện
      // =========================
      const groupedMap = new Map()

      todayData.forEach((task) => {
        const workType =
          task.work_type ||
          (task.source === 'construction_work'
            ? 'construction'
            : task.source === 'repair'
            ? 'repair'
            : null)
        if (!workType) return

        let assignments = task.assignments || []
        if (assignments.length === 0 && task.employee && task.source === 'construction_work') {
          assignments = [
            {
              user_id: task.employee_id || task.employee,
              user_name: task.employee_name || null,
            },
          ]
        }

        const datePart = task.execution_date
          ? dayjs(task.execution_date).format('YYYY-MM-DD')
          : todayStr
        
        const buildingName = (task.building_name || '').trim()
        const dotKey =
          task.so_thu_tu_dot != null ? String(task.so_thu_tu_dot).trim() : ''
        
        const employeeIds = assignments
          .map((a) => {
            const userId = a.user_id || a.user
            return userId != null ? String(userId) : null
          })
          .filter((id) => id !== null && id !== '')
          .sort()
        const employeeKey = employeeIds.join('|')
        
        const groupKey = `${datePart}|${employeeKey}|${buildingName}|${dotKey}|${
          workType || ''
        }`
        
        const leaderName = task?.leader_name || null
        const leaderId = task?.leader_id || task?.leader || null
        
        const taskStart = task.incident_execution_datetime || task.execution_date
        const taskEnd = task.incident_end_datetime || task.end_date

        // Build task ref for detail popup (từng task trong nhóm)
        const source =
          task.source === 'construction_work'
            ? 'construction_work'
            : task.source === 'repair'
              ? 'repair'
              : 'personnel_task'
        const parsePrefixedId = (val, prefix) => {
          if (typeof val !== 'string') return null
          if (!val.startsWith(prefix)) return null
          const v = val.slice(prefix.length)
          return /^\d+$/.test(v) ? parseInt(v, 10) : null
        }
        const baseIdVal = task.original_task_id || task.id
        const sourceId =
          source === 'construction_work'
            ? parsePrefixedId(baseIdVal, 'construction_')
            : source === 'repair'
              ? parsePrefixedId(baseIdVal, 'repair_')
              : null
        const personnelTaskId =
          source === 'personnel_task'
            ? (() => {
                const v = baseIdVal
                if (typeof v === 'number') return v
                if (typeof v === 'string' && /^\d+$/.test(v)) return parseInt(v, 10)
                return null
              })()
            : null

        const taskRef = {
          source,
          source_id: sourceId,
          task_id: personnelTaskId,
          execution_date: datePart,
          building_name: buildingName,
          work_type: workType,
          status: task.status,
          system_type_name: task.system_type_name || null,
          assignments,
          incident_execution_datetime: taskStart,
          incident_end_datetime: taskEnd,
        }
        
        if (!groupedMap.has(groupKey)) {
          const userNames =
            assignments.length > 0
              ? assignments.map((a) => ({
                  user_id: a.user_id,
                  user_name: a.user_name,
                }))
            : []
          
          groupedMap.set(groupKey, {
            id: groupKey,
            execution_date: datePart,
            end_date: task.end_date,
            incident_execution_datetime: taskStart,
            incident_end_datetime: taskEnd,
            building_name: buildingName,
            system_type_names: task.system_type_name ? [task.system_type_name] : [],
            so_thu_tu_dot: task.so_thu_tu_dot,
            incident_error_description:
              workType === 'incident' ? (task.incident_error_description || null) : null,
            repair_description:
              workType === 'repair' ? (task.repair_description || null) : null,
            construction_description:
              workType === 'construction' ? (task.construction_description || null) : null,
            user_names: userNames,
            status: task.status,
            work_type: workType,
            building_id: task.building || task.building_id,
            system_type_id: task.system_type_id || task.system_type,
            leader_name: leaderName,
            leader_id: leaderId,
            task_refs: [taskRef],
          })
        } else {
          const existing = groupedMap.get(groupKey)
          if (!Array.isArray(existing.task_refs)) existing.task_refs = []
          existing.task_refs.push(taskRef)
          
          assignments.forEach((a) => {
            const userId = a.user_id || a.user
            if (!userId) return
            const exists = existing.user_names.some((u) => u.user_id === userId)
            if (!exists) {
              existing.user_names.push({
                user_id: userId,
                user_name: a.user_name,
              })
            }
          })
          
          if (task.system_type_name) {
            const sysName = String(task.system_type_name).trim()
            if (sysName && !existing.system_type_names.includes(sysName)) {
              existing.system_type_names.push(sysName)
            }
          }
          
          if (leaderName && !existing.leader_name) {
            existing.leader_name = leaderName
            existing.leader_id = leaderId
          }

          if (
            workType === 'incident' &&
            !existing.incident_error_description &&
            task.incident_error_description
          ) {
            existing.incident_error_description = task.incident_error_description
          }

          if (
            workType === 'repair' &&
            !existing.repair_description &&
            task.repair_description
          ) {
            existing.repair_description = task.repair_description
          }

          if (
            workType === 'construction' &&
            !existing.construction_description &&
            task.construction_description
          ) {
            existing.construction_description = task.construction_description
          }
          
          if (
            taskStart &&
            (!existing.incident_execution_datetime ||
              dayjs(taskStart).isBefore(existing.incident_execution_datetime))
          ) {
            existing.incident_execution_datetime = taskStart
          }
          if (
            taskEnd &&
            (!existing.incident_end_datetime ||
              dayjs(taskEnd).isAfter(existing.incident_end_datetime))
          ) {
            existing.incident_end_datetime = taskEnd
          }
        }
      })
      
      // =========================
      // 5. Chuẩn hóa, sắp xếp, phân trang
      // =========================
      // Loại trừ các task có trạng thái "Đang tạm ngừng" (paused) khỏi thống kê
      let scheduleData = Array.from(groupedMap.values())
        .filter((item) => item && item.status !== 'paused') // Loại trừ paused
        .map((item) => ({
          ...item,
          user_name:
            item.user_names.length > 0
              ? item.user_names.map((u) => u.user_name).join(', ')
            : null,
          user_names: item.user_names,
          user_ids: item.user_names.map((u) => u.user_id),
        }))

      // Áp dụng override nhân viên từ trang Lịch công tác (cùng key: ngày|công trình|loại)
      try {
        const raw = localStorage.getItem(WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY)
        const overrides = raw ? (() => { try { return JSON.parse(raw) } catch (_) { return {} } })() : {}
        if (overrides && typeof overrides === 'object' && Object.keys(overrides).length > 0) {
          const normalizeKeyText = (v) => {
            try {
              return String(v || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
            } catch (_) {
              return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase()
            }
          }
          scheduleData = scheduleData.map((item) => {
            const datePart = item.execution_date || ''
            const buildingName = String(item.building_name || '').trim()
            const buildingKey = item.building_id != null && item.building_id !== ''
              ? `id:${String(item.building_id)}`
              : `name:${normalizeKeyText(buildingName)}`
            const workType = item.work_type || ''
            const reportsStyleKey = `${datePart}|${buildingKey}|${workType}`
            const ov = overrides[reportsStyleKey]
            if (!ov) return item
            const user_names = Array.isArray(ov.user_names) ? ov.user_names : []
            const user_name = user_names.length > 0 ? user_names.map((u) => u.user_name).filter(Boolean).join(', ') : null
            return {
              ...item,
              user_names,
              user_ids: user_names.map((u) => u.user_id),
              user_name,
            }
          })
        }
      } catch (_) {}
      
      // Sắp xếp theo thời gian bắt đầu (mới nhất trước)
      scheduleData = scheduleData.sort((a, b) => {
        const dateA = a.incident_execution_datetime || a.execution_date
        const dateB = b.incident_execution_datetime || b.execution_date
        const timeA = dateA ? dayjs(dateA).valueOf() : 0
        const timeB = dateB ? dayjs(dateB).valueOf() : 0
        return timeB - timeA
      })
      
      // Lưu full list để phân trang in-memory (tránh refetch khi đổi trang)
      scheduleTasksAllRef.current = scheduleData
      setScheduleTasksTotal(scheduleData.length)
      
      // Nếu current vượt số trang mới, reset về 1 (giữ UX ổn định)
      setScheduleTasksPagination((prev) => {
        const maxPage = Math.max(1, Math.ceil((scheduleData.length || 0) / (prev.pageSize || 5)))
        return prev.current > maxPage ? { ...prev, current: 1 } : prev
      })
    } catch (error) {
      console.error('Error fetching schedule tasks:', error)
      setScheduleTasks([])
      setScheduleTasksTotal(0)
      scheduleTasksAllRef.current = []
    } finally {
      scheduleTasksFetchingRef.current = false
    }
  }

  const formatDate = (dateStr) => (dateStr ? dayjs(dateStr).format('DD/MM/YYYY') : '-')
  const formatDateTime = (dateStr) => (dateStr ? dayjs(dateStr).format('DD/MM/YYYY HH:mm') : '-')
  const getWorkStatusLabel = (status) => {
    const labels = { active: 'Đang bảo trì', in_progress: 'Đang bảo trì', pending: 'Chờ thực hiện', completed: 'Hoàn thành', done: 'Hoàn thành', cancelled: 'Đã hủy' }
    return labels[status] || status || '-'
  }
  const getWorkStatusColor = (status) => {
    const colors = { active: 'processing', in_progress: 'processing', pending: 'default', completed: 'success', done: 'success', cancelled: 'error' }
    return colors[status] || 'default'
  }

  // Lịch công tác: Sửa chữa + received → hiển thị "Đang thực hiện"
  const getScheduleTaskStatusDisplay = (workType, status) => {
    if (workType === 'repair' && status === 'received') {
      return { label: 'Đang thực hiện', tagColor: 'processing', borderColor: '#1890ff' }
    }
    const label =
      status === 'completed' || status === 'done' ? 'Hoàn thành' :
      status === 'in_progress' || status === 'active' ? 'Đang thực hiện' :
      status === 'pending' ? 'Chờ xử lý' :
      status === 'received' ? 'Đã tiếp nhận' :
      status === 'returned' ? 'Đã trả' :
      status === 'cancelled' ? 'Đã hủy' :
      status || '-'
    const tagColor = ['completed', 'done'].includes(status) ? 'success'
      : ['in_progress', 'active'].includes(status) ? 'processing'
      : 'warning'
    const borderColors = {
      completed: '#52c41a',
      done: '#52c41a',
      in_progress: '#1890ff',
      active: '#1890ff',
      pending: '#faad14',
      cancelled: '#ff4d4f',
    }
    return { label, tagColor, borderColor: borderColors[status] || '#666' }
  }

  const openHistoryDetailModal = async (historyId) => {
    setHistoryDetailModalOpen(true)
    setHistoryDetailData(null)
    setHistoryDetailLoading(true)
    try {
      const res = await api.get(`/maintenance/history/${historyId}/`)
      setHistoryDetailData(res.data)
    } catch (err) {
      console.error('Error fetching history detail:', err)
      setHistoryDetailData(null)
    } finally {
      setHistoryDetailLoading(false)
    }
  }

  const closeHistoryDetailModal = () => {
    setHistoryDetailModalOpen(false)
    setHistoryDetailData(null)
  }

  const openRepairDetailModal = async (repairId) => {
    setRepairDetailModalOpen(true)
    setRepairDetailData(null)
    setRepairDetailLoading(true)
    try {
      const res = await api.get(`/repairs/${repairId}/`)
      setRepairDetailData(res.data)
    } catch (err) {
      console.error('Error fetching repair detail:', err)
      setRepairDetailData(null)
    } finally {
      setRepairDetailLoading(false)
    }
  }

  const closeRepairDetailModal = () => {
    setRepairDetailModalOpen(false)
    setRepairDetailData(null)
  }

  const openIncidentDetailModal = async (incidentId) => {
    setIncidentDetailModalOpen(true)
    setIncidentDetailData(null)
    setIncidentDetailLoading(true)
    try {
      const res = await api.get(`/incidents/${incidentId}/`)
      setIncidentDetailData(res.data)
    } catch (err) {
      console.error('Error fetching incident detail:', err)
      setIncidentDetailData(null)
    } finally {
      setIncidentDetailLoading(false)
    }
  }

  const closeIncidentDetailModal = () => {
    setIncidentDetailModalOpen(false)
    setIncidentDetailData(null)
  }

  const openScheduleDetailModal = (record) => {
    setScheduleDetailRecord(record || null)
    setScheduleDetailModalOpen(true)
  }

  const closeScheduleDetailModal = () => {
    setScheduleDetailModalOpen(false)
    setScheduleDetailRecord(null)
  }

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 100 }}>
        <Spin size="large" />
        <div style={{ marginTop: 16, color: '#666' }}>Đang tải dữ liệu...</div>
      </div>
    )
  }

  // Stat Card Component
  const StatCard = ({ title, value, icon, color, onClick, loading: cardLoading }) => {
    const IconComponent = icon
    return (
      <Card
        className="card-hover fade-in"
        onClick={onClick}
        style={{
          background: `linear-gradient(135deg, ${color}15 0%, #fff 100%)`,
          borderTop: `4px solid ${color}`,
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
          cursor: onClick ? 'pointer' : 'default',
          transition: 'all 0.3s ease',
          height: '100%',
        }}
        onMouseEnter={(e) => {
          if (onClick) {
            e.currentTarget.style.transform = 'translateY(-4px)'
            e.currentTarget.style.boxShadow = `0 8px 24px ${color}40`
          }
        }}
        onMouseLeave={(e) => {
          if (onClick) {
            e.currentTarget.style.transform = 'translateY(0)'
            e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
          }
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ flex: 1 }}>
            <div style={{ 
              fontSize: 13, 
              color: '#666', 
              marginBottom: 12,
              fontWeight: 500,
              textTransform: 'uppercase',
              letterSpacing: '0.5px',
            }}>
              {title}
            </div>
            <div style={{ 
              fontSize: 36, 
              fontWeight: 'bold', 
              color: color,
              lineHeight: 1,
            }}>
              {cardLoading ? <Spin size="small" /> : value}
            </div>
          </div>
          <div style={{
            width: 64,
            height: 64,
            borderRadius: 16,
            background: `linear-gradient(135deg, ${color} 0%, ${color}dd 100%)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 28,
            color: '#fff',
            boxShadow: `0 4px 12px ${color}40`,
          }}
          className="pulse"
          >
            {IconComponent && <IconComponent />}
          </div>
        </div>
      </Card>
    )
  }

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      {/* Main Statistics Cards */}
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }} className="stats-row">
        <Col 
          xs={24} 
          sm={12} 
          md={8}
          className="stat-col-equal"
        >
          <StatCard
            title="Công trình"
            value={stats.total_buildings}
            icon={HomeOutlined}
            color="#52c41a"
            onClick={() => navigate('/buildings/list')}
          />
        </Col>
        <Col 
          xs={24} 
          sm={12} 
          md={8}
          className="stat-col-equal"
        >
          <StatCard
            title="Bảo trì đang làm"
            value={stats.in_progress_by_batch}
            icon={ClockCircleOutlined}
            color="#1890ff"
            onClick={handleViewMaintenanceInProgressDetail}
            loading={maintenanceBatchesLoading}
          />
        </Col>
        <Col 
          xs={24} 
          sm={12} 
          md={8}
          className="stat-col-equal"
        >
          <StatCard
            title="Bảo trì tới hạn"
            value={stats.upcoming_maintenance}
            icon={ClockCircleOutlined}
            color="#faad14"
            onClick={handleViewMaintenanceDetail}
            loading={maintenanceBatchesLoading}
          />
        </Col>
        <Col 
          xs={24} 
          sm={12} 
          md={8}
          className="stat-col-equal"
        >
          <StatCard
            title="Bảo trì quá hạn"
            value={stats.maintenance_overdue}
            icon={ExclamationCircleOutlined}
            color="#ff7875"
            onClick={() => navigate('/maintenance?tab=overdue')}
            loading={maintenanceBatchesLoading}
          />
        </Col>
        <Col 
          xs={24} 
          sm={12} 
          md={8}
          className="stat-col-equal"
        >
          <StatCard
            title="Sự cố đang mở"
            value={stats.open_incidents}
            icon={AlertOutlined}
            color="#ff4d4f"
            onClick={handleViewIncidentDetail}
          />
        </Col>
      </Row>

      {/* Bảo trì tới hạn, Bảo trì quá hạn, Lịch công tác và Danh sách sửa chữa */}
      <Row gutter={[16, 16]}>
        {/* Bảo trì tới hạn */}
        <Col xs={24} md={12} lg={6}>
          <Card
            className="fade-in glass"
            title={
              <Space>
                <ClockCircleOutlined style={{ color: '#faad14' }} />
                <span>Bảo trì tới hạn</span>
                <Badge count={stats.upcoming_maintenance} style={{ backgroundColor: '#faad14' }} />
              </Space>
            }
            extra={
              <Button type="link" onClick={handleViewMaintenanceDetail}>
                Xem tất cả <RightOutlined />
              </Button>
            }
            style={{
              borderRadius: 16,
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              height: '100%',
            }}
          >
            {maintenanceBatchesLoading ? (
              <div style={{ textAlign: 'center', padding: '24px 0' }}>
                <Spin tip="Đang tải lịch bảo trì..." />
              </div>
            ) : maintenanceDue.length > 0 ? (
              <>
              <List
                dataSource={maintenanceDue}
                renderItem={(item) => {
                  // Lấy số ngày còn lại từ daysUntil hoặc days_until (tương thích với cả 2 format)
                  const days = item.daysUntil !== undefined ? item.daysUntil : (item.days_until !== undefined ? item.days_until : 0)
                  const isUrgent = days <= 7
                  const color = isUrgent ? '#ff4d4f' : '#faad14'
                  
                  // Lấy ngày tới hạn từ dueDate hoặc next_maintenance_date
                  const dueDateStr = item.dueDate || item.next_maintenance_date
                  
                  return (
                    <List.Item
                      style={{
                        borderLeft: `4px solid ${color}`,
                        marginBottom: 8,
                        borderRadius: 8,
                        padding: '12px',
                        background: `linear-gradient(90deg, ${color}08 0%, #fff 100%)`,
                        cursor: 'pointer',
                      }}
                      onClick={handleViewMaintenanceDetail}
                    >
                      <List.Item.Meta
                        title={
                          <div style={{ fontWeight: 600, marginBottom: 4 }}>
                            {item.building_name || '-'}
                          </div>
                        }
                        description={
                          <div>
                            <div style={{ fontSize: 13, color: '#666', marginBottom: 4 }}>
                              {item.system_type_name || '-'}
                              {/* Hiển thị đợt tới hạn (đã là đợt kế tiếp nếu tính từ lastDone) */}
                              {item.so_thu_tu_dot ? ` • Đợt ${item.so_thu_tu_dot}` : ''}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <Tag color={isUrgent ? 'error' : 'warning'}>
                                Còn {days} ngày tới hạn
                              </Tag>
                              {dueDateStr && (
                                <span style={{ fontSize: 12, color: '#999' }}>
                                  Ngày tới hạn: {dayjs(dueDateStr).format('DD/MM/YYYY')}
                                </span>
                              )}
                            </div>
                          </div>
                        }
                      />
                    </List.Item>
                  )
                }}
              />
                {/* Phân trang (giống card Lịch công tác) */}
                {maintenanceDueTotal > maintenanceDuePagination.pageSize && (
                  <div style={{ 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center', 
                    marginTop: 12,
                    paddingTop: 12,
                    borderTop: '1px solid #f0f0f0'
                  }}>
                    <span style={{ fontSize: 12, color: '#666' }}>
                      {(maintenanceDuePagination.current - 1) * maintenanceDuePagination.pageSize + 1}-
                      {Math.min(maintenanceDuePagination.current * maintenanceDuePagination.pageSize, maintenanceDueTotal)} / {maintenanceDueTotal}
                    </span>
                    <Space size="small">
                      <Button
                        size="small"
                        disabled={maintenanceDuePagination.current <= 1}
                        onClick={() => {
                          setMaintenanceDuePagination(prev => ({ ...prev, current: prev.current - 1 }))
                        }}
                      >
                        Trước
                      </Button>
                      <Button
                        size="small"
                        disabled={maintenanceDuePagination.current >= Math.ceil(maintenanceDueTotal / maintenanceDuePagination.pageSize)}
                        onClick={() => {
                          setMaintenanceDuePagination(prev => ({ ...prev, current: prev.current + 1 }))
                        }}
                      >
                        Sau
                      </Button>
                    </Space>
                  </div>
                )}
              </>
            ) : (
              <Empty description="Không có bảo trì tới hạn" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>
        </Col>

        {/* Bảo trì quá hạn */}
        <Col xs={24} md={12} lg={6}>
          <Card
            className="fade-in glass"
            title={
              <Space>
                <ExclamationCircleOutlined style={{ color: '#ff7875' }} />
                <span>Bảo trì quá hạn</span>
                <Badge count={stats.maintenance_overdue} style={{ backgroundColor: '#ff7875' }} />
              </Space>
            }
            extra={
              <Button type="link" onClick={handleViewMaintenanceOverdueDetail}>
                Xem tất cả <RightOutlined />
              </Button>
            }
            style={{
              borderRadius: 16,
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              height: '100%',
            }}
          >
            {maintenanceBatchesLoading ? (
              <div style={{ textAlign: 'center', padding: '24px 0' }}>
                <Spin tip="Đang tải lịch bảo trì..." />
              </div>
            ) : maintenanceOverdue.length > 0 ? (
              <>
              <List
                dataSource={maintenanceOverdue}
                renderItem={(item) => {
                  const days = item.daysOverdue ?? 0
                  const isCritical = days >= 30
                  const color = isCritical ? '#ff4d4f' : '#ff7875'
                  const dueDateStr = item.dueDate || item.ngay_du_kien

                  return (
                    <List.Item
                      style={{
                        borderLeft: `4px solid ${color}`,
                        marginBottom: 8,
                        borderRadius: 8,
                        padding: '12px',
                        background: `linear-gradient(90deg, ${color}08 0%, #fff 100%)`,
                        cursor: 'pointer',
                      }}
                      onClick={handleViewMaintenanceOverdueDetail}
                    >
                      <List.Item.Meta
                        title={
                          <div style={{ fontWeight: 600, marginBottom: 4 }}>
                            {item.building_name || '-'}
                          </div>
                        }
                        description={
                          <div>
                            <div style={{ fontSize: 13, color: '#666', marginBottom: 4 }}>
                              {item.system_type_name || '-'}
                              {item.so_thu_tu_dot ? ` • Đợt ${item.so_thu_tu_dot}` : ''}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <Tag color={isCritical ? 'error' : 'warning'}>
                                Quá hạn {days} ngày
                              </Tag>
                              {dueDateStr && (
                                <span style={{ fontSize: 12, color: '#999' }}>
                                  Ngày đến hạn: {dayjs(dueDateStr).format('DD/MM/YYYY')}
                                </span>
                              )}
                            </div>
                          </div>
                        }
                      />
                    </List.Item>
                  )
                }}
              />
                {maintenanceOverdueTotal > maintenanceOverduePagination.pageSize && (
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginTop: 12,
                    paddingTop: 12,
                    borderTop: '1px solid #f0f0f0'
                  }}>
                    <span style={{ fontSize: 12, color: '#666' }}>
                      {(maintenanceOverduePagination.current - 1) * maintenanceOverduePagination.pageSize + 1}-
                      {Math.min(maintenanceOverduePagination.current * maintenanceOverduePagination.pageSize, maintenanceOverdueTotal)} / {maintenanceOverdueTotal}
                    </span>
                    <Space size="small">
                      <Button
                        size="small"
                        disabled={maintenanceOverduePagination.current <= 1}
                        onClick={() => {
                          setMaintenanceOverduePagination(prev => ({ ...prev, current: prev.current - 1 }))
                        }}
                      >
                        Trước
                      </Button>
                      <Button
                        size="small"
                        disabled={maintenanceOverduePagination.current >= Math.ceil(maintenanceOverdueTotal / maintenanceOverduePagination.pageSize)}
                        onClick={() => {
                          setMaintenanceOverduePagination(prev => ({ ...prev, current: prev.current + 1 }))
                        }}
                      >
                        Sau
                      </Button>
                    </Space>
                  </div>
                )}
              </>
            ) : (
              <Empty description="Không có bảo trì quá hạn" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>
        </Col>

        {/* Lịch công tác */}
        <Col xs={24} md={12} lg={6}>
          <Card
            className="fade-in glass"
            title={
              <Space>
                <CalendarOutlined style={{ color: '#1890ff' }} />
                <span>Lịch công tác</span>
                <Badge count={scheduleTasksTotal} style={{ backgroundColor: '#1890ff' }} />
              </Space>
            }
            extra={
              <Button type="link" onClick={() => navigate('/reports/employee')}>
                Xem tất cả <RightOutlined />
              </Button>
            }
            style={{
              borderRadius: 16,
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              height: '100%',
            }}
          >
            {scheduleTasks.length > 0 ? (
              <>
                <List
                  dataSource={scheduleTasks}
                  renderItem={(item) => {
                    const { label: statusLabel, tagColor: statusTagColor, borderColor: color } =
                      getScheduleTaskStatusDisplay(item.work_type, item.status)

                    const workTypeColors = {
                      maintenance: 'blue',
                      incident: 'red',
                      construction: 'orange',
                      repair: 'purple',
                    }
                    const workTypeLabels = {
                      maintenance: 'Bảo trì',
                      incident: 'Sự cố',
                      construction: 'Thi công',
                      repair: 'Sửa chữa',
                    }
                    
                    // Format ngày với giờ nếu có
                    const startDt = item.incident_execution_datetime || item.execution_date
                    const endDt = item.incident_end_datetime || item.end_date
                    const hasTime = startDt && String(startDt).includes('T')
                    const dateDisplay = hasTime && startDt
                      ? `${dayjs(startDt).format('DD/MM/YYYY')} | ${dayjs(startDt).format('HH:mm')}${endDt ? `-${dayjs(endDt).format('HH:mm')}` : ''}`
                      : (item.execution_date ? dayjs(item.execution_date).format('DD/MM/YYYY') : '-')
                    
                    return (
                      <List.Item
                        style={{
                          borderLeft: `4px solid ${color}`,
                          marginBottom: 8,
                          borderRadius: 8,
                          padding: '12px',
                          background: `linear-gradient(90deg, ${color}08 0%, #fff 100%)`,
                          cursor: 'pointer',
                        }}
                        onClick={() => openScheduleDetailModal(item)}
                      >
                        <List.Item.Meta
                          title={
                            <div style={{ fontWeight: 600, marginBottom: 4 }}>
                              {item.building_name || '-'}
                            </div>
                          }
                          description={
                            <div>
                              <div style={{ fontSize: 13, color: '#666', marginBottom: 4 }}>
                                {Array.isArray(item.system_type_names) && item.system_type_names.length > 0
                                  ? item.system_type_names.map((name, idx) => (
                                      <Tag key={idx} color="geekblue" style={{ marginRight: 4 }}>
                                        {name}
                                      </Tag>
                                    ))
                                  : '-'}
                                {item.so_thu_tu_dot ? ` • Đợt ${item.so_thu_tu_dot}` : ''}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                                <Tag color={workTypeColors[item.work_type] || 'default'}>
                                  {workTypeLabels[item.work_type] || item.work_type}
                                </Tag>
                                <Tag color={statusTagColor}>
                                  {statusLabel}
                                </Tag>
                              </div>
                              <div style={{ fontSize: 12, color: '#999', marginBottom: 4 }}>
                                {dateDisplay}
                              </div>
                              {item.user_names && item.user_names.length > 0 && (
                                <div style={{ fontSize: 12, color: '#666', fontWeight: 500 }}>
                                  Nhân viên: {item.user_names.map(u => u.user_name || u).filter(Boolean).join(', ')}
                                </div>
                              )}
                            </div>
                          }
                        />
                      </List.Item>
                    )
                  }}
                />
                {/* Phân trang */}
                {scheduleTasksTotal > scheduleTasksPagination.pageSize && (
                  <div style={{ 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center', 
                    marginTop: 12,
                    paddingTop: 12,
                    borderTop: '1px solid #f0f0f0'
                  }}>
                    <span style={{ fontSize: 12, color: '#666' }}>
                      {(scheduleTasksPagination.current - 1) * scheduleTasksPagination.pageSize + 1}-
                      {Math.min(scheduleTasksPagination.current * scheduleTasksPagination.pageSize, scheduleTasksTotal)} / {scheduleTasksTotal}
                    </span>
                    <Space size="small">
                      <Button
                        size="small"
                        disabled={scheduleTasksPagination.current <= 1}
                        onClick={() => {
                          setScheduleTasksPagination(prev => ({ ...prev, current: prev.current - 1 }))
                        }}
                      >
                        Trước
                      </Button>
                      <Button
                        size="small"
                        disabled={scheduleTasksPagination.current >= Math.ceil(scheduleTasksTotal / scheduleTasksPagination.pageSize)}
                        onClick={() => {
                          setScheduleTasksPagination(prev => ({ ...prev, current: prev.current + 1 }))
                        }}
                      >
                        Sau
                      </Button>
                    </Space>
                  </div>
                )}
              </>
            ) : (
              <Empty 
                description={
                  <div>
                    <div>Không có lịch công tác</div>
                    <div style={{ fontSize: 12, color: '#999', marginTop: 8 }}>
                      {dayjs().format('DD/MM/YYYY')}
                    </div>
                    <div style={{ fontSize: 11, color: '#999', marginTop: 4 }}>
                      (Đang tìm trong tuần này...)
                    </div>
                  </div>
                } 
                image={Empty.PRESENTED_IMAGE_SIMPLE} 
              />
            )}
          </Card>
        </Col>

        {/* Danh sách sửa chữa */}
        <Col xs={24} md={12} lg={6}>
          <Card
            className="fade-in glass"
            title={
              <Space>
                <ToolOutlined style={{ color: '#1890ff' }} />
                <span>Danh sách sửa chữa</span>
                <Badge count={recentRepairs.length} style={{ backgroundColor: '#1890ff' }} />
              </Space>
            }
            extra={
              <Button type="link" onClick={handleViewRepairsDetail}>
                Xem tất cả <RightOutlined />
              </Button>
            }
            style={{
              borderRadius: 16,
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              height: '100%',
            }}
          >
            {recentRepairs.length > 0 ? (
              <List
                dataSource={recentRepairs}
                renderItem={(item) => {
                  const title =
                    item?.description
                      ? String(item.description).split('\n')[0] || 'Sửa chữa'
                      : `${item?.equipment_name || item?.equipment?.name || 'Sửa chữa'}${item?.model ? ` - ${item.model}` : ''}`

                  const buildingName = item?.equipment_building_name_display || item?.building_name || item?.equipment?.building_name || '-'
                  const systemTypeName = item?.equipment_system_type_name_display || item?.system_type_name || item?.equipment?.system_type_name || '-'
                  const createdAt = item?.created_at || item?.receive_date || null

                  return (
                    <List.Item
                      style={{
                        borderLeft: '4px solid #1890ff',
                        marginBottom: 8,
                        borderRadius: 8,
                        padding: '12px',
                        background: 'linear-gradient(90deg, #1890ff08 0%, #fff 100%)',
                        cursor: 'pointer',
                      }}
                      onClick={() => openRepairDetailModal(item.id)}
                    >
                      <List.Item.Meta
                        title={<div style={{ fontWeight: 600, marginBottom: 4 }}>{title}</div>}
                        description={
                          <div>
                            <div style={{ fontSize: 13, color: '#666', marginBottom: 4 }}>
                              {buildingName} • {systemTypeName}
                            </div>
                            {(item?.assigned_to_names?.length > 0) && (
                              <div style={{ fontSize: 12, color: '#555', marginBottom: 4 }}>
                                Người xử lý: {Array.isArray(item.assigned_to_names) ? item.assigned_to_names.join(', ') : item.assigned_to_names}
                              </div>
                            )}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              {item.status && (
                                <Tag color={getRepairStatusColor(item.status)}>
                                  {getRepairStatusLabel(item.status)}
                                </Tag>
                              )}
                              {item.warranty_status && (
                                <Tag color={item.warranty_status === 'in_warranty' ? 'green' : item.warranty_status === 'out_of_warranty' ? 'red' : 'default'}>
                                  {getWarrantyStatusLabel(item.warranty_status)}
                                </Tag>
                              )}
                              <span style={{ fontSize: 12, color: '#999' }}>
                                {createdAt ? dayjs(createdAt).format('DD/MM/YYYY HH:mm') : '-'}
                              </span>
                            </div>
                          </div>
                        }
                      />
                    </List.Item>
                  )
                }}
              />
            ) : (
              <Empty description="Không có sửa chữa" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>
        </Col>
      </Row>

      {/* Modal Chi tiết Lịch Sử Bảo Trì */}
      <Modal
        title="Chi tiết Lịch Sử Bảo Trì"
        open={historyDetailModalOpen}
        onCancel={closeHistoryDetailModal}
        footer={null}
        width={700}
        destroyOnClose
      >
        {historyDetailLoading && !historyDetailData ? (
          <div style={{ textAlign: 'center', padding: 40 }}>
            <Spin size="large" />
            <div style={{ marginTop: 16 }}>Đang tải dữ liệu...</div>
          </div>
        ) : historyDetailData ? (
          <div>
            <Descriptions bordered column={1} size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Ngày phân công">{formatDateTime(historyDetailData.created_at) || '-'}</Descriptions.Item>
              <Descriptions.Item label="Khu vực">
                <Space><EnvironmentOutlined />{historyDetailData.zone_name || '-'}</Space>
              </Descriptions.Item>
              <Descriptions.Item label="Công trình">
                <Space><HomeOutlined />{historyDetailData.building_name || '-'}</Space>
              </Descriptions.Item>
              <Descriptions.Item label="Hệ thống">
                <Space><ToolOutlined />{historyDetailData.system_type_name || '-'}</Space>
              </Descriptions.Item>
              <Descriptions.Item label="Đợt">
                {historyDetailData.so_thu_tu_dot ? <Tag color="blue">Đợt {historyDetailData.so_thu_tu_dot}</Tag> : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày thực hiện">{formatDate(historyDetailData.ngay_thuc_hien) || '-'}</Descriptions.Item>
              <Descriptions.Item label="Ngày kết thúc">{formatDate(historyDetailData.ngay_ket_thuc) || '-'}</Descriptions.Item>
              <Descriptions.Item label="Người phụ trách">
                {historyDetailData.leader_name ? (
                  <Space><Avatar size="small" icon={<UserOutlined />} /><span>{historyDetailData.leader_name}</span></Space>
                ) : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Trạng thái">
                <Tag color={getWorkStatusColor(historyDetailData.status)}>{getWorkStatusLabel(historyDetailData.status)}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Nhân viên">
                {historyDetailData.personnel_list?.length > 0
                  ? <Space wrap>{historyDetailData.personnel_list.map((p, i) => <Tag key={i}>{p.user_name || p.name}</Tag>)}</Space>
                  : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Mô tả">
                {historyDetailData.work_description ? (
                  <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', padding: 8, background: '#f5f5f5', borderRadius: 4, maxHeight: 120, overflowY: 'auto' }}>
                    {historyDetailData.work_description}
                  </div>
                ) : <span style={{ color: '#999' }}>Chưa có mô tả</span>}
              </Descriptions.Item>
            </Descriptions>
            {historyDetailData.phuong_an_khac_phuc && (
              <div style={{ marginTop: 16 }}>
                <div style={{ marginBottom: 8, fontWeight: 600 }}>Đề xuất</div>
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', padding: 8, background: '#fafafa', borderRadius: 4 }}>{historyDetailData.phuong_an_khac_phuc}</div>
              </div>
            )}
            {historyDetailData.checklist?.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div style={{ marginBottom: 8, fontWeight: 600 }}>Checklist</div>
                <div style={{ padding: 8, background: '#fafafa', borderRadius: 4 }}>
                  {historyDetailData.checklist.map((it, i) => (
                    <div key={i} style={{ marginBottom: 4 }}><Checkbox checked={it.checked} disabled /> {it.item}</div>
                  ))}
                </div>
              </div>
            )}
            {historyDetailData.files?.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div style={{ marginBottom: 8, fontWeight: 600 }}>File đính kèm</div>
                <Space direction="vertical" style={{ width: '100%' }}>
                  {historyDetailData.files.map((f, i) => (
                    <Space key={i}><DownloadOutlined /><a href={f.url} target="_blank" rel="noopener noreferrer">{f.name}</a></Space>
                  ))}
                </Space>
              </div>
            )}
            {historyDetailData.ghi_chu && (
              <div style={{ marginTop: 16 }}>
                <div style={{ marginBottom: 8, fontWeight: 600 }}>Ghi chú</div>
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', padding: 8, background: '#fafafa', borderRadius: 4 }}>{historyDetailData.ghi_chu}</div>
              </div>
            )}
            {historyDetailData.work_logs?.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div style={{ marginBottom: 8, fontWeight: 600 }}>Nhật ký công việc</div>
                <Space direction="vertical" style={{ width: '100%' }} size="small">
                  {historyDetailData.work_logs.map((log, i) => (
                    <div key={i} style={{ padding: 8, background: '#fafafa', borderRadius: 4, fontSize: 13 }}>
                      <Space><Avatar size="small" icon={<UserOutlined />} /><span>{log.user_name || '-'}</span><span style={{ color: '#999' }}>{formatDateTime(log.created_at)}</span></Space>
                      <div style={{ marginLeft: 24, marginTop: 4, whiteSpace: 'pre-wrap' }}>{log.content}</div>
                    </div>
                  ))}
                </Space>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Modal Chi tiết sửa chữa */}
      <Modal
        title="Chi tiết sửa chữa"
        open={repairDetailModalOpen}
        onCancel={closeRepairDetailModal}
        footer={null}
        width={700}
        destroyOnClose
      >
        {repairDetailLoading && !repairDetailData ? (
          <div style={{ textAlign: 'center', padding: 40 }}>
            <Spin size="large" />
            <div style={{ marginTop: 16 }}>Đang tải dữ liệu...</div>
          </div>
        ) : repairDetailData ? (
          <Descriptions bordered column={1} size="small" style={{ marginBottom: 0 }}>
            <Descriptions.Item label="Tiêu đề/Mô tả">
              {repairDetailData.description || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Công trình">
              {repairDetailData.building_name || repairDetailData.equipment?.building_name || repairDetailData.equipment_building_name_display || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Hệ thống">
              {repairDetailData.system_type_name || repairDetailData.equipment?.system_type_name || repairDetailData.equipment_system_type_name_display || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Thiết bị">
              {repairDetailData.equipment_name || repairDetailData.equipment?.name || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Model">{repairDetailData.model || '-'}</Descriptions.Item>
            <Descriptions.Item label="Serial Number">{repairDetailData.serial_number || '-'}</Descriptions.Item>
            <Descriptions.Item label="Địa chỉ">{repairDetailData.address || '-'}</Descriptions.Item>
            <Descriptions.Item label="Số điện thoại">{repairDetailData.phone || '-'}</Descriptions.Item>
            <Descriptions.Item label="Nơi sửa chữa">
              {repairDetailData.repair_location === 'at_company' ? 'Sửa tại công ty' : repairDetailData.repair_location === 'at_site' ? 'Sửa tại công trình' : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Ngày nhận">{formatDate(repairDetailData.receive_date) || '-'}</Descriptions.Item>
            <Descriptions.Item label="Ngày dự kiến trả">{formatDate(repairDetailData.expected_return_date) || '-'}</Descriptions.Item>
            <Descriptions.Item label="Ngày hoàn thành">{formatDate(repairDetailData.actual_return_date) || '-'}</Descriptions.Item>
            <Descriptions.Item label="Trạng thái">
              <Tag color={getRepairStatusColor(repairDetailData.status)}>{getRepairStatusLabel(repairDetailData.status)}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái bảo hành">
              <Tag color={repairDetailData.warranty_status === 'in_warranty' ? 'green' : repairDetailData.warranty_status === 'out_of_warranty' ? 'red' : 'default'}>
                {getWarrantyStatusLabel(repairDetailData.warranty_status)}
              </Tag>
            </Descriptions.Item>
            {(repairDetailData.assigned_to_names?.length > 0 || repairDetailData.assigned_to_names) && (
              <Descriptions.Item label="Người xử lý">
                {Array.isArray(repairDetailData.assigned_to_names)
                  ? repairDetailData.assigned_to_names.join(', ')
                  : repairDetailData.assigned_to_names}
              </Descriptions.Item>
            )}
            {repairDetailData.is_chargeable && repairDetailData.estimated_cost != null && (
              <Descriptions.Item label="Chi phí dự kiến">
                {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(repairDetailData.estimated_cost)}
              </Descriptions.Item>
            )}
            {repairDetailData.is_chargeable && repairDetailData.actual_cost != null && (
              <Descriptions.Item label="Chi phí thực tế">
                {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(repairDetailData.actual_cost)}
              </Descriptions.Item>
            )}
            <Descriptions.Item label="Ngày tạo">{formatDateTime(repairDetailData.created_at) || '-'}</Descriptions.Item>
          </Descriptions>
        ) : null}
      </Modal>

      {/* Modal Chi tiết sự cố */}
      <Modal
        title="Chi tiết sự cố"
        open={incidentDetailModalOpen}
        onCancel={closeIncidentDetailModal}
        footer={null}
        width={700}
        destroyOnClose
      >
        {incidentDetailLoading && !incidentDetailData ? (
          <div style={{ textAlign: 'center', padding: 40 }}>
            <Spin size="large" />
            <div style={{ marginTop: 16 }}>Đang tải dữ liệu...</div>
          </div>
        ) : incidentDetailData ? (
          <div>
            <Descriptions bordered column={1} size="small" style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Tiêu đề">{incidentDetailData.title || '-'}</Descriptions.Item>
              <Descriptions.Item label="Công trình">{incidentDetailData.building_name || '-'}</Descriptions.Item>
              <Descriptions.Item label="Hệ thống">{incidentDetailData.system_type_name || '-'}</Descriptions.Item>
              <Descriptions.Item label="Mức độ">
                {(() => {
                  const priorityColors = { low: 'blue', medium: 'orange', high: 'red', urgent: 'red' }
                  const priorityLabels = { low: 'Thấp', medium: 'Trung bình', high: 'Cao', urgent: 'Khẩn cấp' }
                  return (
                    <Tag color={priorityColors[incidentDetailData.priority] || 'default'}>
                      {priorityLabels[incidentDetailData.priority] || incidentDetailData.priority}
                    </Tag>
                  )
                })()}
              </Descriptions.Item>
              <Descriptions.Item label="Trạng thái">
                {(() => {
                  const statusColors = { open: 'red', in_progress: 'blue', resolved: 'green', closed: 'default', transferred: 'orange' }
                  const statusLabels = { open: 'Mở', in_progress: 'Đang xử lý', resolved: 'Đã xử lý', closed: 'Đã đóng', transferred: 'Đã chuyển' }
                  return (
                    <Tag color={statusColors[incidentDetailData.status] || 'default'}>
                      {statusLabels[incidentDetailData.status] || incidentDetailData.status}
                    </Tag>
                  )
                })()}
              </Descriptions.Item>
              <Descriptions.Item label="Thời gian báo">{formatDateTime(incidentDetailData.reported_at) || '-'}</Descriptions.Item>
              <Descriptions.Item label="Mô tả lỗi">
                {incidentDetailData.error_description ? (
                  <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', padding: 8, background: '#f5f5f5', borderRadius: 4, maxHeight: 120, overflowY: 'auto' }}>
                    {incidentDetailData.error_description}
                  </div>
                ) : '-'}
              </Descriptions.Item>
            </Descriptions>
            {incidentDetailData.assignments?.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div style={{ marginBottom: 8, fontWeight: 600 }}>Lịch sử phân công</div>
                <Timeline
                  items={incidentDetailData.assignments.map((a) => ({
                    color: a.status === 'completed' ? 'green' : a.status === 'in_progress' ? 'blue' : 'gray',
                    children: (
                      <div>
                        <strong>{a.user_name || 'N/A'}</strong>
                        <Tag color={a.status === 'completed' ? 'green' : 'blue'} style={{ marginLeft: 8 }}>
                          {a.status === 'completed' ? 'Hoàn thành' : a.status === 'in_progress' ? 'Đang xử lý' : 'Đã phân công'}
                        </Tag>
                        <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>
                          Phân công: {formatDateTime(a.assigned_at)}
                          {a.started_at && ` | Bắt đầu: ${formatDateTime(a.started_at)}`}
                          {a.completed_at && ` | Hoàn thành: ${formatDateTime(a.completed_at)}`}
                        </div>
                      </div>
                    ),
                  }))}
                />
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Modal Bảng chi tiết phân công (Lịch công tác) */}
      <Modal
        title="Bảng chi tiết phân công"
        open={scheduleDetailModalOpen}
        onCancel={closeScheduleDetailModal}
        footer={null}
        width={720}
        destroyOnClose
      >
        {scheduleDetailRecord ? (
          <div>
            {(() => {
              const r = scheduleDetailRecord
              const startDt = r.incident_execution_datetime || r.execution_date
              const endDt = r.incident_end_datetime || r.end_date
              const hasTime = startDt && String(startDt).includes('T')
              const dateDisplay = hasTime && startDt
                ? `${dayjs(startDt).format('DD/MM/YYYY')} | ${dayjs(startDt).format('HH:mm')}${endDt ? `-${dayjs(endDt).format('HH:mm')}` : ''}`
                : (r.execution_date ? dayjs(r.execution_date).format('DD/MM/YYYY') : '-')

              const workTypeLabels = {
                maintenance: 'Bảo trì',
                incident: 'Sự cố',
                construction: 'Thi công',
                repair: 'Sửa chữa',
              }
              const { label: scheduleStatusLabel, tagColor: scheduleStatusTagColor } =
                getScheduleTaskStatusDisplay(r.work_type, r.status)

              const systems = Array.isArray(r.system_type_names) ? r.system_type_names : []
              const employees = Array.isArray(r.user_names) ? r.user_names : []

              return (
                <>
                  <Descriptions bordered column={1} size="small" style={{ marginBottom: 12 }}>
                    <Descriptions.Item label="Ngày">{dateDisplay}</Descriptions.Item>
                    <Descriptions.Item label="Công trình">
                      <Space><HomeOutlined />{r.building_name || '-'}</Space>
                    </Descriptions.Item>
                    <Descriptions.Item label="Loại thực hiện">
                      <Tag color="blue">{workTypeLabels[r.work_type] || r.work_type || '-'}</Tag>
                    </Descriptions.Item>
                    <Descriptions.Item label="Trạng thái">
                      <Tag color={scheduleStatusTagColor}>{scheduleStatusLabel}</Tag>
                    </Descriptions.Item>
                    {r.work_type === 'incident' ? (
                      <Descriptions.Item label="Mô tả lỗi">
                        {r.incident_error_description ? (
                          <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', padding: 8, background: '#f5f5f5', borderRadius: 4, maxHeight: 120, overflowY: 'auto' }}>
                            {r.incident_error_description}
                          </div>
                        ) : '-'}
                      </Descriptions.Item>
                    ) : r.work_type === 'repair' ? (
                      <Descriptions.Item label="Mô tả">
                        {r.repair_description ? (
                          <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', padding: 8, background: '#f5f5f5', borderRadius: 4, maxHeight: 120, overflowY: 'auto' }}>
                            {r.repair_description}
                          </div>
                        ) : '-'}
                      </Descriptions.Item>
                    ) : r.work_type === 'construction' ? (
                      <Descriptions.Item label="Mô tả">
                        {r.construction_description ? (
                          <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', padding: 8, background: '#f5f5f5', borderRadius: 4, maxHeight: 120, overflowY: 'auto' }}>
                            {r.construction_description}
                          </div>
                        ) : '-'}
                      </Descriptions.Item>
                    ) : (
                      <Descriptions.Item label="Đợt">
                        {r.so_thu_tu_dot ? <Tag color="geekblue">Đợt {r.so_thu_tu_dot}</Tag> : '-'}
                      </Descriptions.Item>
                    )}
                    <Descriptions.Item label="Hệ thống">
                      {systems.length > 0 ? (
                        <Space size={[4, 4]} wrap>
                          {systems.map((name) => (
                            <Tag key={`${r.id}-${name}`} color="geekblue" icon={<ToolOutlined />}>
                              {name}
                            </Tag>
                          ))}
                        </Space>
                      ) : '-'}
                    </Descriptions.Item>
                    <Descriptions.Item label="Nhân viên">
                      {employees.length > 0 ? (
                        <Space size={[4, 4]} wrap>
                          {employees.map((u, idx) => (
                            <Tag key={`${r.id}-emp-${idx}`} color="green" icon={<UserOutlined />}>
                              {u.user_name || u}
                            </Tag>
                          ))}
                        </Space>
                      ) : <span style={{ color: '#999' }}>Chưa phân công</span>}
                    </Descriptions.Item>
                    <Descriptions.Item label="Người phụ trách">
                      {r.leader_name ? (
                        <Space><Avatar size="small" icon={<UserOutlined />} /><span>{r.leader_name}</span></Space>
                      ) : '-'}
                    </Descriptions.Item>
                  </Descriptions>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                    <Button type="primary" onClick={() => navigate('/reports/employee')}>
                      Mở Lịch công tác
                    </Button>
                  </div>
                </>
              )
            })()}
          </div>
        ) : null}
      </Modal>
    </div>
  )
}

export default Dashboard
