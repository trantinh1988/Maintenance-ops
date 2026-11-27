import { message } from 'antd'
import dayjs from 'dayjs'
import api from '../../utils/api'
import { fetchRepairPhotos, photoUrl } from './hooks/useRepairPhotos'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../../utils/reportLogo'
import {
  labelRepairStatus,
  labelRepairWarranty,
} from '../../constants/incidentRepairLabels'
import { getRepairTitle, labelRepairLocation } from './utils'
import { REPAIR_PRINT_BASE_CSS, escapeHtml } from './printStyles'
import {
  openStyledListReportPrint,
  exportStyledListExcel,
  buildSummaryTablesHtml,
} from '../../utils/listReportKit'
import {
  buildRepairReportPayload,
  resolveRepairFilterLabels,
} from './repairReportData'
import { COMPANY_NAME, COMPANY_HOTLINE } from '../../utils/companyInfo'

export { resolveRepairFilterLabels }

function formatVnd(value) {
  if (value == null || value === '') return '-'
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(value))
}

async function runRepairsListPrint(repairs = [], { filterLabels = {}, mode = 'print' } = {}) {
  const payload = buildRepairReportPayload({ items: repairs, filterLabels })
  if (!payload.rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  const result = await openStyledListReportPrint({
    title: payload.title,
    metaItems: payload.metaItems,
    kpis: payload.kpis,
    columns: payload.printColumns,
    rows: payload.rows,
    extraHtml: buildSummaryTablesHtml(payload.summarySections),
    mode,
  })
  if (!result.ok) {
    if (result.reason === 'popup_blocked') {
      message.error('Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép pop-up.')
    } else {
      message.warning('Không có dữ liệu để xuất')
    }
    return result
  }
  if (mode === 'pdf') {
    message.success('Đã mở hộp thoại in — chọn “Lưu dưới dạng PDF” để xuất file PDF')
  } else {
    message.success(`Đang in ${result.count} phiếu sửa chữa`)
  }
  return result
}

/** Xuất Excel thật (.xlsx) từ danh sách phiếu đã tải (full filter). */
export async function exportRepairsListExcel(repairsOrFilters = {}, options = {}) {
  // Backward compatible: cũ truyền filters object; mới truyền mảng repairs
  if (!Array.isArray(repairsOrFilters)) {
    // Legacy server CSV path — vẫn hỗ trợ nếu gọi với object filters
    try {
      const filters = { ...repairsOrFilters }
      if (filters.title && !filters.search) {
        filters.search = filters.title
        delete filters.title
      }
      const response = await api.get('/repairs/export/', {
        params: filters,
        responseType: 'blob',
      })
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `Danh_sach_sua_chua_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
      return { ok: true, legacy: true }
    } catch (error) {
      message.error('Lỗi khi xuất Excel')
      throw error
    }
  }

  const payload = buildRepairReportPayload({
    items: repairsOrFilters,
    filterLabels: options.filterLabels || {},
  })
  if (!payload.rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  const result = await exportStyledListExcel({
    title: payload.title,
    filenamePrefix: payload.filenamePrefix,
    metaItems: payload.metaItems,
    columns: payload.excelColumns,
    rows: payload.rows,
    summarySheets: payload.summarySheets,
    boldKeys: ['title'],
    getCellFill: (row, col) => {
      if (col.key !== 'statusLabel') return null
      if (row.status === 'in_progress') return 'FFE6F4FF'
      if (row.status === 'completed' || row.status === 'returned') return 'FFF6FFED'
      if (row.status === 'cancelled') return 'FFFFF1F0'
      return null
    },
    sumLabel: `Tổng cộng (${payload.rows.length} phiếu)`,
  })
  message.success(`Đã xuất Excel ${result.count} phiếu sửa chữa`)
  return result
}

export async function printRepairsList(repairs = [], options = {}) {
  return runRepairsListPrint(repairs, { ...options, mode: options.mode || 'print' })
}

export async function exportRepairsListPdf(repairs = [], options = {}) {
  return runRepairsListPrint(repairs, { ...options, mode: 'pdf' })
}

async function photoDataUrl(repairId, photo) {
  try {
    const res = await api.get(photoUrl(repairId, photo, 'full'), { responseType: 'blob', skipConcurrencyQueue: true })
    return await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsDataURL(res.data)
    })
  } catch {
    return null
  }
}

export async function printRepairDetail(selectedRepair) {
  if (!selectedRepair) return
  message.loading({ content: 'Đang tải ảnh...', key: 'printDetail' })
  // Ảnh = WorkPhoto chung Bảng công việc; in tối đa 6 ảnh mỗi nhóm (Trước · Đang sửa + Sau)
  const photos = await fetchRepairPhotos(selectedRepair.id).catch(() => [])
  const toDataUrls = (rows) => Promise.all(rows.slice(0, 6).map((p) => photoDataUrl(selectedRepair.id, p)))
  const [beforeUrls, afterUrls] = await Promise.all([
    toDataUrls(photos.filter((p) => p.group === 'before')),
    toDataUrls(photos.filter((p) => p.group !== 'before')),
  ])
  message.destroy('printDetail')
  const beforeLoaded = beforeUrls.filter(Boolean)
  const afterLoaded = afterUrls.filter(Boolean)
  const printWindow = window.open('', '_blank')

  const buildingName =
    selectedRepair.equipment_building_name_display || selectedRepair.building_name || '-'
  const systemTypeName =
    selectedRepair.equipment_system_type_name_display || selectedRepair.system_type_name || '-'
  const equipmentName =
    selectedRepair.equipment_name_display || selectedRepair.equipment_name || '-'
  const title = getRepairTitle(selectedRepair)
  const logoHtml = await loadLogoHTML()
  const headerHtml = await generateHeaderHTML({
    companyName: COMPANY_NAME,
    hotline: COMPANY_HOTLINE,
    title: 'PHIẾU SỬA CHỮA',
    subtitle: `Mã phiếu #${selectedRepair.id}`,
    exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
  })

  const photoBlock = (urls, labelPrefix) =>
    urls.length
      ? urls
          .map(
            (url, i) => `
          <div class="photo-card">
            <img src="${url}" alt="${labelPrefix} ${i + 1}" />
            <span>${labelPrefix} ${i + 1}</span>
          </div>`,
          )
          .join('')
      : ''

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Phiếu sửa chữa #${selectedRepair.id}</title>
        <meta charset="UTF-8">
        <style>
          ${getHeaderCSS(!!logoHtml)}
          ${REPAIR_PRINT_BASE_CSS}
        </style>
      </head>
      <body>
        <div class="sheet">
          ${headerHtml}
          <div class="meta-bar">
            <div class="meta-chip"><strong>Mã:</strong> #${selectedRepair.id}</div>
            <div class="meta-chip"><strong>Trạng thái:</strong>
              <span class="status-pill">${escapeHtml(labelRepairStatus(selectedRepair.status))}</span>
            </div>
            <div class="meta-chip"><strong>Ngày nhận:</strong>
              ${selectedRepair.created_at ? dayjs(selectedRepair.created_at).format('DD/MM/YYYY HH:mm') : '-'}
            </div>
            <div class="meta-chip"><strong>Bắt đầu:</strong>
              ${selectedRepair.receive_date ? dayjs(selectedRepair.receive_date).format('DD/MM/YYYY HH:mm') : '-'}
            </div>
            <div class="meta-chip"><strong>Hoàn thành:</strong>
              ${selectedRepair.actual_return_date ? dayjs(selectedRepair.actual_return_date).format('DD/MM/YYYY HH:mm') : '-'}
            </div>
          </div>

          <div class="section">
            <div class="section-head">Thông tin phiếu</div>
            <div class="section-body">
              <div style="margin-bottom:10px">
                <span class="field-label">Tiêu đề</span>
                <div class="field-value">${escapeHtml(title)}</div>
              </div>
              <div class="grid-2">
                <div>
                  <span class="field-label">Công trình</span>
                  <div class="field-value">${escapeHtml(buildingName)}</div>
                </div>
                <div>
                  <span class="field-label">Hệ thống</span>
                  <div class="field-value">${escapeHtml(systemTypeName)}</div>
                </div>
                <div>
                  <span class="field-label">Thiết bị</span>
                  <div class="field-value">${escapeHtml(equipmentName)}</div>
                </div>
                <div>
                  <span class="field-label">Model / Serial</span>
                  <div class="field-value">${escapeHtml([selectedRepair.model, selectedRepair.serial_number].filter(Boolean).join(' · ') || '-')}</div>
                </div>
                <div>
                  <span class="field-label">Nơi sửa chữa</span>
                  <div class="field-value">${escapeHtml(labelRepairLocation(selectedRepair.repair_location))}</div>
                </div>
                <div>
                  <span class="field-label">Bảo hành</span>
                  <div class="field-value">${escapeHtml(labelRepairWarranty(selectedRepair.warranty_status))}</div>
                </div>
                <div>
                  <span class="field-label">Địa chỉ</span>
                  <div class="field-value muted">${escapeHtml(selectedRepair.address || '-')}</div>
                </div>
                <div>
                  <span class="field-label">Điện thoại</span>
                  <div class="field-value">${escapeHtml(selectedRepair.phone || '-')}</div>
                </div>
              </div>
            </div>
          </div>

          <div class="section">
            <div class="section-head">Chi phí & xử lý</div>
            <div class="section-body">
              <table class="kv-table">
                <tr>
                  <th>Chi phí dự kiến</th>
                  <td class="money">${formatVnd(selectedRepair.estimated_cost)}</td>
                </tr>
                <tr>
                  <th>Chi phí thực tế</th>
                  <td class="money">${formatVnd(selectedRepair.actual_cost)}</td>
                </tr>
                <tr>
                  <th>Người xử lý</th>
                  <td>${escapeHtml((selectedRepair.assigned_to_names || []).join(', ') || '-')}</td>
                </tr>
                <tr>
                  <th>Kết thúc dự kiến</th>
                  <td>${selectedRepair.expected_return_date ? dayjs(selectedRepair.expected_return_date).format('DD/MM/YYYY HH:mm') : '-'}</td>
                </tr>
              </table>
            </div>
          </div>

          <div class="section">
            <div class="section-head">Mô tả & báo cáo kỹ thuật</div>
            <div class="section-body">
              <span class="field-label">Mô tả chi tiết</span>
              <div class="field-value muted" style="margin-bottom:10px">${escapeHtml(selectedRepair.description || '-')}</div>
              <span class="field-label">Báo cáo kỹ thuật</span>
              <div class="field-value muted">${escapeHtml(selectedRepair.technical_report || '-')}</div>
            </div>
          </div>

          ${(beforeLoaded.length || afterLoaded.length)
            ? `<div class="section">
                <div class="section-head">Hình ảnh hiện trường</div>
                <div class="section-body">
                  ${beforeLoaded.length ? `<div style="margin-bottom:8px;font-weight:600">Trước sửa chữa</div><div class="photo-grid">${photoBlock(beforeLoaded, 'Trước')}</div>` : ''}
                  ${afterLoaded.length ? `<div style="margin:12px 0 8px;font-weight:600">Đang sửa / sau sửa chữa</div><div class="photo-grid">${photoBlock(afterLoaded, 'Sau')}</div>` : ''}
                </div>
              </div>`
            : ''}

          <div class="sign-row">
            <div class="sign-box">
              <div class="role">Người giao</div>
              <div class="line">Ký, họ tên</div>
            </div>
            <div class="sign-box">
              <div class="role">Kỹ thuật viên</div>
              <div class="line">Ký, họ tên</div>
            </div>
            <div class="sign-box">
              <div class="role">Khách hàng xác nhận</div>
              <div class="line">Ký, họ tên</div>
            </div>
          </div>
          <div class="footnote">Phiếu in từ hệ thống — không thay thế biên bản bàn giao pháp lý khi có yêu cầu riêng.</div>
        </div>
      </body>
    </html>`)
  printWindow.document.close()
  printWindow.print()
  message.success('Đang mở cửa sổ in')
}

export async function exportRepairDetailExcel(selectedRepair) {
  if (!selectedRepair) return
  const buildingName =
    selectedRepair.equipment_building_name_display || selectedRepair.building_name || ''
  const systemTypeName =
    selectedRepair.equipment_system_type_name_display || selectedRepair.system_type_name || ''
  const equipmentName =
    selectedRepair.equipment_name_display || selectedRepair.equipment_name || ''
  const photos = await fetchRepairPhotos(selectedRepair.id).catch(() => [])
  const countOf = (pred) => {
    const n = photos.filter(pred).length
    return n ? `${n} ảnh` : ''
  }
  const beforeImageUrl = countOf((p) => p.group === 'before')
  const afterImageUrl = countOf((p) => p.group !== 'before')
  const headers = [
    'Mã', 'Mô tả', 'Công trình', 'Hệ thống', 'Thiết bị', 'Nơi SC', 'Trạng thái',
    'Bảo hành', 'Chi phí thực tế', 'Ngày nhận', 'Bắt đầu', 'Ngày hoàn thành', 'Người xử lý',
    'Báo cáo KT', 'Ảnh trước', 'Ảnh sau',
  ]
  const row = [
    selectedRepair.id || '',
    selectedRepair.description || '',
    buildingName,
    systemTypeName,
    equipmentName,
    labelRepairLocation(selectedRepair.repair_location),
    labelRepairStatus(selectedRepair.status),
    labelRepairWarranty(selectedRepair.warranty_status),
    selectedRepair.actual_cost ?? '',
    selectedRepair.created_at ? dayjs(selectedRepair.created_at).format('DD/MM/YYYY HH:mm') : '',
    selectedRepair.receive_date ? dayjs(selectedRepair.receive_date).format('DD/MM/YYYY HH:mm') : '',
    selectedRepair.actual_return_date
      ? dayjs(selectedRepair.actual_return_date).format('DD/MM/YYYY HH:mm')
      : '',
    (selectedRepair.assigned_to_names || []).join(', '),
    selectedRepair.technical_report || '',
    beforeImageUrl,
    afterImageUrl,
  ]
  const csvContent = [
    '"CHI TIẾT SỬA CHỮA"',
    headers.join(','),
    row.map((cell) => `"${String(cell).replace(/"/g, '""').replace(/\n/g, ' ')}"`).join(','),
  ].join('\n')
  const blob = new Blob([`\ufeff${csvContent}`], { type: 'text/csv;charset=utf-8;' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.setAttribute('href', url)
  link.setAttribute(
    'download',
    `Chi_tiet_sua_chua_${selectedRepair.id}_${dayjs().format('YYYYMMDD_HHmmss')}.csv`,
  )
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  message.success('Xuất file Excel thành công!')
}
