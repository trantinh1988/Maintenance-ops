import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { message } from 'antd'
import dayjs from 'dayjs'
import api, { getResponseData } from '../../../../utils/api'

const INITIAL_FILTERS = {
  lifecycle_status: undefined,
  lifecycle_group: undefined,
  search: '',
  category_id: undefined,
}

/** Lịch sử mặc định 3 tháng gần nhất — server trả đủ mọi dòng trong khoảng (không cắt 50 dòng). */
export const defaultHistoryRange = () => [dayjs().subtract(3, 'month').startOf('day'), dayjs().endOf('day')]

export const INITIAL_HISTORY_FILTERS = {
  search: '',
  status: undefined,
  destination_type: undefined,
  borrower: undefined,
  category_id: undefined,
  checkout_range: null,
  overdue_only: false,
}

// Danh mục form xuất / chuyển: tải lại nếu đã cũ hơn chừng này (ms)
const OPTIONS_TTL = 60 * 1000

const asList = (res) => {
  const data = getResponseData(res)
  return Array.isArray(data) ? data : data?.results || []
}

/**
 * Toàn bộ state + loaders của trang Vật tư.
 * - refreshInventory: sau CRUD loại / thiết bị (stats + cây + loại)
 * - refreshAfterMovement: sau xuất / trả / chuyển / xử lý / xóa phiếu (stats + cây + đang mượn [+ lịch sử nếu đã mở])
 * - refreshAll: nút "Làm mới"
 */
export default function useMaterialsData() {
  const [stats, setStats] = useState(null)
  const [treeData, setTreeData] = useState([])
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(false)

  const [loans, setLoans] = useState([])
  const [loansLoading, setLoansLoading] = useState(false)

  const [options, setOptions] = useState({
    borrowers: [],
    buildings: [],
    projects: [],
    construction_works: [],
    repairs: [],
    incidents: [],
  })
  const optionsLoadedAt = useRef(0)

  const [filters, setFilters] = useState(INITIAL_FILTERS)

  const [movementHistory, setMovementHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyFilters, setHistoryFilters] = useState(() => ({
    ...INITIAL_HISTORY_FILTERS,
    checkout_range: defaultHistoryRange(),
  }))
  const [historyLoaded, setHistoryLoaded] = useState(false)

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
      if (filters.lifecycle_group) params.lifecycle_group = filters.lifecycle_group
      else if (filters.lifecycle_status) params.lifecycle_status = filters.lifecycle_status
      if (filters.search) params.search = filters.search
      if (filters.category_id != null && filters.category_id !== '') {
        params.category_id = filters.category_id
      }
      const res = await api.get('/equipment-asset-categories/tree/', { params })
      setTreeData(Array.isArray(res.data) ? res.data : [])
    } catch {
      message.error('Không tải được danh sách vật tư')
      setTreeData([])
    } finally {
      setLoading(false)
    }
  }, [filters])

  /**
   * Bấm thẻ loại thiết bị. stockScope: 'all' | 'in_stock' | 'exported'.
   * Bấm lại cùng phạm vi đang chọn → bỏ lọc.
   */
  const applyCategoryStatFilter = useCallback((categoryId, stockScope = 'all') => {
    setFilters((f) => {
      const sameCategory = f.category_id === categoryId
      const currentScope = f.lifecycle_group === 'exported'
        ? 'exported'
        : f.lifecycle_status === 'in_stock'
          ? 'in_stock'
          : !f.lifecycle_status && !f.lifecycle_group
            ? 'all'
            : null
      if (sameCategory && currentScope === stockScope) {
        return { ...f, category_id: undefined, lifecycle_status: undefined, lifecycle_group: undefined }
      }
      return {
        ...f,
        category_id: categoryId,
        lifecycle_status: stockScope === 'in_stock' ? 'in_stock' : undefined,
        lifecycle_group: stockScope === 'exported' ? 'exported' : undefined,
      }
    })
  }, [])

  const loadCategories = useCallback(async () => {
    try {
      const res = await api.get('/equipment-asset-categories/', { params: { status: 'active' } })
      setCategories(asList(res))
    } catch {
      setCategories([])
    }
  }, [])

  /** Mọi phiếu đang mở (đang cho mượn) — gồm cả quá hạn. */
  const loadLoans = useCallback(async () => {
    setLoansLoading(true)
    try {
      // with_schedule: kèm "Theo lịch hôm nay" khi người giữ đang làm ở nơi khác phiếu
      const res = await api.get('/equipment-movements/', { params: { status: 'open', with_schedule: 1 } })
      setLoans(asList(res))
    } catch {
      setLoans([])
    } finally {
      setLoansLoading(false)
    }
  }, [])

  const loadMovementHistory = useCallback(async () => {
    setHistoryLoading(true)
    try {
      const params = {}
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
      setMovementHistory(asList(res))
    } catch {
      setMovementHistory([])
    } finally {
      setHistoryLoading(false)
      setHistoryLoaded(true)
    }
  }, [historyFilters])

  /** Danh mục cho form xuất / chuyển (theo quyền vật tư, không phụ thuộc quyền module nguồn). */
  const ensureLookups = useCallback(async () => {
    if (Date.now() - optionsLoadedAt.current < OPTIONS_TTL) return
    optionsLoadedAt.current = Date.now()
    try {
      const res = await api.get('/equipment-movements/form-options/')
      setOptions({
        borrowers: res.data?.borrowers || [],
        buildings: res.data?.buildings || [],
        projects: res.data?.projects || [],
        construction_works: res.data?.construction_works || [],
        repairs: res.data?.repairs || [],
        incidents: res.data?.incidents || [],
      })
    } catch {
      optionsLoadedAt.current = 0
      message.error('Không tải được danh sách người mượn / công trình')
    }
  }, [])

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
    loadCategories()
    loadLoans()
    if (historyLoaded) loadMovementHistory()
  }, [loadStats, loadTree, loadCategories, loadLoans, historyLoaded, loadMovementHistory])

  const refreshAll = useCallback(() => {
    optionsLoadedAt.current = 0
    refreshAfterMovement()
  }, [refreshAfterMovement])

  useEffect(() => {
    loadStats()
    loadCategories()
    loadLoans()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    loadTree()
  }, [loadTree])

  // Lịch sử: tự tải lại khi đổi bộ lọc, nhưng chỉ khi tab lịch sử đã từng mở.
  useEffect(() => {
    if (historyLoaded) loadMovementHistory()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyFilters])

  const overdueLoans = useMemo(() => loans.filter((m) => m.is_overdue), [loans])

  return {
    stats,
    treeData,
    categories,
    loading,
    filters,
    setFilters,
    applyCategoryStatFilter,
    loans,
    loansLoading,
    overdueLoans,
    movementHistory,
    historyLoading,
    historyFilters,
    setHistoryFilters,
    ensureLookups,
    ensureHistoryLoaded,
    refreshInventory,
    refreshAfterMovement,
    refreshAll,
    borrowerUsers: options.borrowers,
    buildings: options.buildings,
    projects: options.projects,
    constructionWorks: options.construction_works,
    repairs: options.repairs,
    incidents: options.incidents,
  }
}
