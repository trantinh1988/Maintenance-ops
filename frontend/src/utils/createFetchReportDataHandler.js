/**
 * New optimized fetchReportData function for Reports.jsx
 * GIAI ĐOẠN 1+2 implementation
 */

export function createFetchReportDataHandler({
  activeTab,
  activeOperatingYear,
  selectedCategory,
  selectedZone,
  selectedBuilding,
  selectedUser,
  selectedSystem,
  selectedWorkType,
  selectedOvertimeFilter,
  dateRange,
  buildingsTree,
  buildings,
  users,
  systemTypes,
  employeeOverridesRef,
  abortControllerRef,
  groupingWorkerRef,
  // State setters
  setLoading,
  setReportData,
  setReportSummary,
  setQuickDateStats,
  setSelectedRowKeys,
  setExportLoading,
  setAvailableYearsFromData,
  // Helper function
  getStatistics,
}) {
  return async function fetchReportData() {
    try {
      setLoading(true)
      const { fetchReportDataOptimized } = await import('../utils/fetchReportDataOptimized.js')

      // Define progress callback - update UI incrementally
      const handleProgress = (stage, data) => {
        console.debug(`[FetchReportData] ${stage}`, data)
        switch (stage) {
          case 'lazy_fetch_progress':
            // Streaming updates as data loads
            if (data?.stage === 'personnel_tasks_loaded' && data.count > 0) {
              console.debug(`[FetchReportData] Personnel tasks loaded: ${data.count} items`)
            }
            break
          case 'data_ready':
            // Final data ready - update all state at once
            if (data?.count > 0) {
              // GIAI ĐOẠN 2: Render immediately with partial data
              setReportData(data.count ? [] : []) // Will be updated below
            }
            break
          default:
            break
        }
      }

      // Error callback
      const handleError = (error) => {
        console.error('[FetchReportData] Error:', error)
        setReportData([])
        setReportSummary({})
      }

      // Call optimized fetch
      const rows = await fetchReportDataOptimized({
        activeTab,
        filters: {
          dateRange,
          selectedCategory,
          selectedZone,
          selectedBuilding,
          selectedUser,
          selectedSystem,
          selectedWorkType,
          selectedOvertimeFilter,
          activeOperatingYear,
        },
        buildingsTree,
        buildings,
        users,
        systemTypes,
        employeeOverridesRef,
        abortControllerRef,
        groupingWorkerRef,
        onProgress: handleProgress,
        onError: handleError,
      })

      if (!rows) {
        // Aborted
        setLoading(false)
        return
      }

      // Update report data
      setReportData(rows)

      // Calculate statistics
      const stats = getStatistics(rows)
      setReportSummary(stats)

      // Calculate quick date stats
      const now = dayjs()
      const today = now.startOf('day')
      const last3 = now.subtract(3, 'day').startOf('day')
      const last7 = now.subtract(7, 'day').startOf('day')
      const last30 = now.subtract(30, 'day').startOf('day')

      const quickStats = {
        today: 0,
        last3: 0,
        last7: 0,
        last30: 0,
      }

      rows.forEach((item) => {
        const dateSource = item.incident_execution_datetime || item.execution_date
        if (!dateSource) return

        const itemDate = dayjs(dateSource).startOf('day')
        if (itemDate.isSame(today, 'day')) {
          quickStats.today++
          quickStats.last3++
          quickStats.last7++
          quickStats.last30++
        } else if (itemDate.isAfter(last3)) {
          quickStats.last3++
          quickStats.last7++
          quickStats.last30++
        } else if (itemDate.isAfter(last7)) {
          quickStats.last7++
          quickStats.last30++
        } else if (itemDate.isAfter(last30)) {
          quickStats.last30++
        }
      })

      setQuickDateStats(quickStats)

      // Extract available years
      const years = new Set()
      rows.forEach((item) => {
        const dateSource = item.incident_execution_datetime || item.execution_date
        if (dateSource) {
          const year = dayjs(dateSource).year()
          years.add(year)
        }
      })
      setAvailableYearsFromData(Array.from(years).sort((a, b) => b - a))

      // Clear selection
      setSelectedRowKeys([])
      setExportLoading(false)
    } catch (error) {
      console.error('[FetchReportData] Fatal error:', error)
      setReportData([])
      setReportSummary({})
      // Don't throw - let UI recover
    } finally {
      setLoading(false)
    }
  }
}

// Export const dayjs
export { dayjs }
