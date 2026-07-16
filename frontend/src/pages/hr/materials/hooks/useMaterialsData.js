import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { message } from 'antd'
import api, { getResponseData } from '../../../../utils/api'
import { filterTechDepartmentUsers } from '../../../../utils/rolePermissions'

const INITIAL_FILTERS = {
  lifecycle_status: undefined,
  search: '',
  category_id: undefined,
}

const INITIAL_HISTORY_FILTERS = {
  search: '',
  status: undefined,
  destination_type: undefined,
  borrower: undefined,
  category_id: undefined,
  checkout_range: null,
  overdue_only: false,
}

/**
 * Toàn bộ state + loaders của trang Vật tư.
 * Refresh có chọn lọc theo nhóm hành động để tránh gọi lại toàn bộ API mỗi lần:
 * - refreshInventory: sau CRUD loại / thiết bị (stats + tree + categories)
 * - refreshAfterMovement: sau xuất/trả/chuyển/xử lý/xóa phiếu (stats + tree + overdue [+ history nếu đã mở])
 * - refreshAll: nút "Làm mới" — refresh mọi dữ liệu đang cần dùng
 */
export default function useMaterialsData() {
  const [stats, setStats] = useState(null)
  const [treeData, setTreeData] = useState([])
  const [categories, setCategories] = useState([])
  const [overdue, setOverdue] = useState([])
  const [overdueTotal, setOverdueTotal] = useState(0)
  const [loading, setLoading] = useState(false)

  const [users, setUsers] = useState([])
  const [projects, setProjects] = useState([])
  const [constructionWorks, setConstructionWorks] = useState([])
  const [repairs, setRepairs] = useState([])
  const lookupsLoadedRef = useRef(false)

  const [filters, setFilters] = useState(INITIAL_FILTERS)

  const [movementHistory, setMovementHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyFilters, setHistoryFilters] = useState(INITIAL_HISTORY_FILTERS)
  const [historyLoaded, setHistoryLoaded] = useState(false)
  const [overdueLoaded, setOverdueLoaded] = useState(false)

  const borrowerUsers = useMemo(() => filterTechDepartmentUsers(users), [users])

  const loadStats = useCallback(async () => {
    try {
      const res = await api.get('/equipment-assets/stats/')
      setStats(res.data)
    } catch {
      setStats(null)
    }
  }, [])

  const loadTree = useCallback(async () => {
    setLoading(true)
    try {
      const params = {}
      if (filters.lifecycle_status) params.lifecycle_status = filters.lifecycle_status
      if (filters.search) params.search = filters.search
      if (filters.category_id) params.category_id = filters.category_id
      const res = await api.get('/equipment-asset-categories/tree/', { params })
      setTreeData(Array.isArray(res.data) ? res.data : [])
    } catch {
      message.error('Không tải được danh sách vật tư')
      setTreeData([])
    } finally {
      setLoading(false)
    }
  }, [filters])

  const loadCategories = useCallback(async () => {
    try {
      const res = await api.get('/equipment-asset-categories/', { params: { page_size: 200 } })
      const data = getResponseData(res)
      setCategories(Array.isArray(data) ? data : data?.results || [])
    } catch {
      setCategories([])
    }
  }, [])

  const loadOverdue = useCallback(async () => {
    try {
      const res = await api.get('/equipment-movements/overdue/', { params: { page_size: 200 } })
      const data = getResponseData(res)
      const rows = Array.isArray(data) ? data : data?.results || []
      setOverdue(rows)
      const count = typeof res.data?.count === 'number' ? res.data.count : rows.length
      setOverdueTotal(count)
    } catch {
      setOverdue([])
      setOverdueTotal(0)
    } finally {
      setOverdueLoaded(true)
    }
  }, [])

  const loadMovementHistory = useCallback(async () => {
    setHistoryLoading(true)
    try {
      const params = { page_size: 300 }
      if (historyFilters.search) params.search = historyFilters.search
      if (historyFilters.status) params.status = historyFilters.status
      if (historyFilters.destination_type) params.destination_type = historyFilters.destination_type
      if (historyFilters.borrower) params.borrower = historyFilters.borrower
      if (historyFilters.category_id) params.category_id = historyFilters.category_id
      if (historyFilters.overdue_only) params.overdue_only = '1'
      if (historyFilters.checkout_range?.[0]) {
        params.checkout_from = historyFilters.checkout_range[0].format('YYYY-MM-DD')
      }
      if (historyFilters.checkout_range?.[1]) {
        params.checkout_to = historyFilters.checkout_range[1].format('YYYY-MM-DD')
      }
      const res = await api.get('/equipment-movements/', { params })
      const data = getResponseData(res)
      setMovementHistory(Array.isArray(data) ? data : data?.results || [])
    } catch {
      setMovementHistory([])
    } finally {
      setHistoryLoading(false)
      setHistoryLoaded(true)
    }
  }, [historyFilters])

  const loadLookups = useCallback(async () => {
    try {
      const [uRes, pRes, cRes, rRes] = await Promise.all([
        api.get('/users/', { params: { page_size: 200 } }),
        api.get('/projects/', { params: { page_size: 100, status: 'in_progress' } }),
        api.get('/construction-works/', { params: { page_size: 100, status: 'in_progress' } }),
        api.get('/repairs/', { params: { page_size: 100, status: 'in_progress' } }),
      ])
      const usersData = getResponseData(uRes)
      let projectsData = getResponseData(pRes)
      projectsData = Array.isArray(projectsData) ? projectsData : projectsData?.results || []
      // Chỉ dự án Đang thực hiện (Xuất kho / Chuyển tới Dự án).
      projectsData = projectsData.filter((p) => p.status === 'in_progress')
      if (!projectsData.length) {
        const allP = await api.get('/projects/', { params: { page_size: 100 } })
        const allData = getResponseData(allP)
        projectsData = (Array.isArray(allData) ? allData : allData?.results || []).filter(
          (p) => p.status === 'in_progress',
        )
      }
      let cwData = getResponseData(cRes)
      cwData = Array.isArray(cwData) ? cwData : cwData?.results || []
      if (!cwData.length) {
        const allC = await api.get('/construction-works/', { params: { page_size: 100 } })
        const allCd = getResponseData(allC)
        cwData = (Array.isArray(allCd) ? allCd : allCd?.results || []).filter((w) =>
          ['in_progress', 'pending', 'active'].includes(w.status)
        )
      }
      let repairData = getResponseData(rRes)
      repairData = Array.isArray(repairData) ? repairData : repairData?.results || []
      if (!repairData.length) {
        const allR = await api.get('/repairs/', { params: { page_size: 50 } })
        const allRd = getResponseData(allR)
        repairData = (Array.isArray(allRd) ? allRd : allRd?.results || []).filter((r) =>
          ['received', 'in_progress'].includes(r.status)
        )
      }
      setUsers(Array.isArray(usersData) ? usersData : usersData?.results || [])
      setProjects(projectsData)
      setConstructionWorks(cwData)
      setRepairs(repairData)
    } catch {
      /* ignore */
    }
  }, [])

  /** Chỉ tải users/projects/constructionWorks/repairs lần đầu (khi mở modal Xuất kho / Chuyển). */
  const ensureLookups = useCallback(() => {
    if (lookupsLoadedRef.current) return
    lookupsLoadedRef.current = true
    loadLookups()
  }, [loadLookups])

  /** Chỉ tải quá hạn lần đầu (khi mở tab Cảnh báo quá hạn). */
  const ensureOverdueLoaded = useCallback(() => {
    if (!overdueLoaded) loadOverdue()
  }, [overdueLoaded, loadOverdue])

  /** Chỉ tải lịch sử lần đầu (khi mở tab Lịch sử mượn / trả). */
  const ensureHistoryLoaded = useCallback(() => {
    if (!historyLoaded) loadMovementHistory()
  }, [historyLoaded, loadMovementHistory])

  const refreshInventory = useCallback(() => {
    loadStats()
    loadTree()
    loadCategories()
  }, [loadStats, loadTree, loadCategories])

  const refreshAfterMovement = useCallback(() => {
    loadStats()
    loadTree()
    loadOverdue()
    if (historyLoaded) loadMovementHistory()
  }, [loadStats, loadTree, loadOverdue, historyLoaded, loadMovementHistory])

  const refreshAll = useCallback(() => {
    loadStats()
    loadTree()
    loadCategories()
    loadOverdue()
    if (historyLoaded) loadMovementHistory()
  }, [loadStats, loadTree, loadCategories, loadOverdue, historyLoaded, loadMovementHistory])

  // Mount: chỉ tải thống kê + cây + loại vật tư. Quá hạn/lịch sử tải lười khi mở tab tương ứng.
  useEffect(() => {
    loadStats()
    loadCategories()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    loadTree()
  }, [loadTree])

  // Lịch sử: tự tải lại khi đổi bộ lọc, nhưng chỉ nếu tab lịch sử đã từng được mở.
  useEffect(() => {
    if (historyLoaded) loadMovementHistory()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyFilters])

  return {
    stats,
    treeData,
    categories,
    overdue,
    overdueTotal,
    loading,
    filters,
    setFilters,
    movementHistory,
    historyLoading,
    historyFilters,
    setHistoryFilters,
    historyLoaded,
    overdueLoaded,
    loadStats,
    loadTree,
    loadCategories,
    loadOverdue,
    loadMovementHistory,
    ensureLookups,
    ensureOverdueLoaded,
    ensureHistoryLoaded,
    refreshInventory,
    refreshAfterMovement,
    refreshAll,
    users,
    projects,
    constructionWorks,
    repairs,
    borrowerUsers,
  }
}
