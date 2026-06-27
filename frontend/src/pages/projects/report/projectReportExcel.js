/** Excel export from wbs-tree rows (SheetJS). */
export const downloadProjectReportExcel = async (data, filenameBase) => {
  const XLSX = await import('xlsx')

  const wbsRows = data.rows.map((node) => ({
    Cấp: node.depth ?? 0,
    'Tên WBS': node.name,
    'Phụ trách': node.assignees || '',
    'Bắt đầu': node.startDate || '',
    'Kết thúc': node.finishDate || '',
    'Tiến độ %': node.progressPercent ?? 0,
    'KH %': node.plannedProgress ?? 0,
    'Lệch %': node.variancePercent ?? '',
    'Số ngày': node.durationDays ?? '',
    'Còn lại': node.remainingDays ?? '',
    'Trạng thái': node.status || '',
    'Loại nút': node.nodeType || '',
  }))

  const p = data.project || {}
  const s = data.stats || {}
  const kpiRows = [
    {
      'Mã dự án': p.code,
      'Tên dự án': p.name,
      'Tiến độ TH': s.overall_progress ?? p.overall_progress ?? 0,
      'Tiến độ KH': s.planned_progress ?? p.planned_progress ?? 0,
      SPI: s.spi ?? '',
      'Task hoàn thành': s.tasks_completed ?? '',
      'Tổng task': s.tasks_total ?? '',
      'Ngày báo cáo': data.generatedAt?.format?.('YYYY-MM-DD HH:mm') || '',
      'Nguồn dữ liệu': 'GET /projects/{id}/wbs-tree/',
      'Phiên bản WBS': data.version ?? '',
    },
  ]

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(wbsRows), 'WBS')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kpiRows), 'KPI')

  const safeName = (filenameBase || p.code || 'project').replace(/[^\w\-]+/g, '_')
  XLSX.writeFile(wb, `${safeName}_WBS_${data.generatedAt?.format?.('YYYYMMDD') || 'report'}.xlsx`)
}
