import dayjs from 'dayjs'
import { message } from 'antd'
import { DEST_TYPE_LABELS, LIFECYCLE_LABELS, MOVEMENT_STATUS_LABELS } from '../constants'

/** Xuất danh sách dòng mượn/trả (lịch sử hoặc quá hạn) ra Excel. */
export async function exportMovementsExcel(rows, filenamePrefix) {
  if (!rows?.length) {
    message.warning('Không có dữ liệu để xuất')
    return
  }
  try {
    const XLSX = (await import('xlsx-js-style')).default
    const sheetRows = rows.map((r) => ({
      'Phiếu mượn': r.slip_code || r.code,
      'Phiếu trả': r.return_slip_code || '',
      'Dòng': r.code,
      'Mã TB': r.asset_code,
      'Tên TB': r.asset_name,
      'Loại VT': r.category_name || '',
      'Loại xuất': DEST_TYPE_LABELS[r.destination_type] || r.destination_type || '',
      'Người mượn': r.borrower_name || '',
      'Công trình': r.building_name || '',
      'Dự án': r.project_name || '',
      'Mục đích': r.purpose_label || '',
      'Ngày mượn': r.checkout_at ? dayjs(r.checkout_at).format('DD/MM/YYYY HH:mm') : '',
      'Hạn trả': r.expected_return_at ? dayjs(r.expected_return_at).format('DD/MM/YYYY HH:mm') : '',
      'Ngày trả': r.actual_return_at ? dayjs(r.actual_return_at).format('DD/MM/YYYY HH:mm') : '',
      'Trạng thái': MOVEMENT_STATUS_LABELS[r.status] || r.status || '',
      'Quá hạn': r.is_overdue ? 'Có' : '',
    }))
    const ws = XLSX.utils.json_to_sheet(sheetRows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'VatTu')
    XLSX.writeFile(wb, `${filenamePrefix}_${dayjs().format('YYYYMMDD_HHmm')}.xlsx`)
    message.success('Đã xuất Excel')
  } catch {
    message.error('Xuất Excel thất bại')
  }
}

/** Xuất danh sách dòng mượn/trả (lịch sử hoặc quá hạn) ra PDF (in). */
export function exportMovementsPdf(rows, title) {
  if (!rows?.length) {
    message.warning('Không có dữ liệu để xuất')
    return
  }
  const w = window.open('', '_blank')
  if (!w) {
    message.error('Trình duyệt chặn cửa sổ in — hãy cho phép popup')
    return
  }
  const bodyRows = rows
    .map(
      (r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${
        r.status === 'closed' && r.return_slip_code
          ? r.return_slip_code
          : r.slip_code || r.code || ''
      }</td>
      <td>${r.asset_code || ''} – ${r.asset_name || ''}</td>
      <td>${DEST_TYPE_LABELS[r.destination_type] || r.destination_type || ''}</td>
      <td>${r.borrower_name || ''}</td>
      <td>${r.building_name || r.project_name || r.purpose_label || ''}</td>
      <td>${r.checkout_at ? dayjs(r.checkout_at).format('DD/MM/YYYY HH:mm') : ''}</td>
      <td>${
        r.actual_return_at
          ? dayjs(r.actual_return_at).format('DD/MM/YYYY HH:mm')
          : r.expected_return_at
            ? dayjs(r.expected_return_at).format('DD/MM/YYYY HH:mm')
            : ''
      }</td>
      <td>${MOVEMENT_STATUS_LABELS[r.status] || r.status || ''}${r.is_overdue ? ' (Quá hạn)' : ''}</td>
    </tr>`
    )
    .join('')
  w.document.write(`<!DOCTYPE html><html><head><title>${title}</title>
    <style>
      body{font-family:Arial,sans-serif;font-size:11px;padding:16px}
      h2{margin:0 0 8px} .meta{color:#666;margin-bottom:12px}
      table{width:100%;border-collapse:collapse}
      th,td{border:1px solid #ccc;padding:5px;text-align:left}
      th{background:#1677ff;color:#fff}
      tr:nth-child(even){background:#f7f7f7}
    </style></head><body>
    <h2>${title}</h2>
    <div class="meta">Xuất lúc: ${dayjs().format('DD/MM/YYYY HH:mm')}</div>
    <table><thead><tr>
      <th>STT</th><th>Phiếu</th><th>Công cụ - Dụng cụ</th><th>Loại</th><th>Người mượn</th>
      <th>Nơi / Dự án</th><th>Ngày mượn</th><th>Trả / Hạn</th><th>Trạng thái</th>
    </tr></thead><tbody>${bodyRows}</tbody></table>
    </body></html>`)
  w.document.close()
  setTimeout(() => w.print(), 250)
}

/** Xuất phiếu mượn / phiếu trả (1 slip) ra Excel. */
export async function exportSlipExcel(slip) {
  const rows = slip?.items || []
  if (!rows.length) {
    message.warning('Phiếu không có thiết bị')
    return
  }
  const isReturn = slip.slip_type === 'return'
  try {
    const XLSX = (await import('xlsx-js-style')).default
    const meta = isReturn
      ? [
          ['PHIẾU TRẢ VẬT TƯ'],
          ['Số phiếu trả', slip.slip_code],
          ['Phiếu mượn gốc', slip.borrow_slip_code || ''],
          ['Người trả', slip.borrower_name || ''],
          ['Người nhận kho', slip.received_by_name || ''],
          ['Loại xuất', DEST_TYPE_LABELS[slip.destination_type] || slip.destination_type || ''],
          ['Ngày trả', slip.return_date ? dayjs(slip.return_date).format('DD/MM/YYYY') : ''],
          ['Nơi / Dự án', slip.building_name || slip.project_name || slip.purpose_label || ''],
          ['Số lượng TB', slip.item_count],
          [],
        ]
      : [
          ['PHIẾU MƯỢN VẬT TƯ'],
          ['Số phiếu mượn', slip.slip_code],
          ['Người mượn', slip.borrower_name || ''],
          ['Người xuất kho', slip.issued_by_name || ''],
          ['Loại xuất', DEST_TYPE_LABELS[slip.destination_type] || slip.destination_type || ''],
          ['Ngày mượn', slip.checkout_date ? dayjs(slip.checkout_date).format('DD/MM/YYYY') : ''],
          ['Nơi / Dự án', slip.building_name || slip.project_name || slip.purpose_label || ''],
          ['Số lượng TB', slip.item_count],
          [],
        ]
    const sheetRows = isReturn
      ? rows.map((r, i) => ({
          STT: i + 1,
          'Mã TB': r.asset_code || '',
          'Tên thiết bị': r.asset_name || '',
          'Loại VT': r.category_name || '',
          'Ghi chú': r.handover_notes_in || r.asset_notes || '',
          'Tình trạng trả': r.condition_in || '',
          'Ngày trả': r.actual_return_at
            ? dayjs(r.actual_return_at).format('DD/MM/YYYY HH:mm')
            : '',
          'Hư hỏng': r.damage_flag ? 'Có' : '',
          'Cần thay': r.replace_flag ? 'Có' : '',
        }))
      : rows.map((r, i) => ({
          STT: i + 1,
          'Mã TB': r.asset_code || '',
          'Tên thiết bị': r.asset_name || '',
          'Loại VT': r.category_name || '',
          'Ghi chú': r.handover_notes_out || r.asset_notes || '',
          TT: r.status === 'closed' ? 'Đã trả' : 'Đang mượn',
          'Hạn trả': r.expected_return_at
            ? dayjs(r.expected_return_at).format('DD/MM/YYYY HH:mm')
            : '',
        }))
    const ws = XLSX.utils.aoa_to_sheet(meta)
    XLSX.utils.sheet_add_json(ws, sheetRows, { origin: -1 })
    const wb = XLSX.utils.book_new()
    const sheetName = isReturn ? 'PhieuTra' : 'PhieuMuon'
    XLSX.utils.book_append_sheet(wb, ws, sheetName)
    const prefix = isReturn ? 'PhieuTra' : 'PhieuMuon'
    XLSX.writeFile(wb, `${prefix}_${slip.slip_code}_${dayjs().format('YYYYMMDD')}.xlsx`)
    message.success(isReturn ? 'Đã xuất Excel phiếu trả' : 'Đã xuất Excel phiếu mượn')
  } catch {
    message.error('Xuất Excel thất bại')
  }
}

/** Xuất phiếu mượn / phiếu trả (1 slip) ra PDF (in). */
export function exportSlipPdf(slip) {
  const rows = slip?.items || []
  if (!rows.length) {
    message.warning('Phiếu không có thiết bị')
    return
  }
  const isReturn = slip.slip_type === 'return'
  const w = window.open('', '_blank')
  if (!w) {
    message.error('Trình duyệt chặn cửa sổ in — hãy cho phép popup')
    return
  }
  const bodyRows = isReturn
    ? rows
        .map(
          (r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${r.asset_code || ''}</td>
      <td>${r.asset_name || ''}</td>
      <td>${r.category_name || ''}</td>
      <td>${r.handover_notes_in || r.asset_notes || '—'}</td>
      <td>${r.condition_in || '—'}</td>
      <td>${r.actual_return_at ? dayjs(r.actual_return_at).format('DD/MM/YYYY HH:mm') : '—'}</td>
      <td>${r.damage_flag ? 'Hư' : r.replace_flag ? 'Thay' : 'OK'}</td>
    </tr>`
        )
        .join('')
    : rows
        .map(
          (r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${r.asset_code || ''}</td>
      <td>${r.asset_name || ''}</td>
      <td>${r.category_name || ''}</td>
      <td>${r.handover_notes_out || r.asset_notes || '—'}</td>
      <td>${r.status === 'closed' ? 'Đã trả' : 'Đang mượn'}</td>
      <td>${r.expected_return_at ? dayjs(r.expected_return_at).format('DD/MM/YYYY HH:mm') : '—'}</td>
    </tr>`
        )
        .join('')
  const title = isReturn ? `Phiếu trả ${slip.slip_code}` : `Phiếu mượn ${slip.slip_code}`
  const heading = isReturn ? 'PHIẾU TRẢ VẬT TƯ' : 'PHIẾU MƯỢN VẬT TƯ'
  const metaHtml = isReturn
    ? `
      <div><b>Số phiếu trả:</b> ${slip.slip_code || ''}</div>
      <div><b>Phiếu mượn gốc:</b> ${slip.borrow_slip_code || '—'}</div>
      <div><b>Người trả:</b> ${slip.borrower_name || '—'}</div>
      <div><b>Người nhận kho:</b> ${slip.received_by_name || '—'}</div>
      <div><b>Loại xuất:</b> ${DEST_TYPE_LABELS[slip.destination_type] || slip.destination_type || '—'}</div>
      <div><b>Ngày trả:</b> ${slip.return_date ? dayjs(slip.return_date).format('DD/MM/YYYY') : '—'}</div>
      <div><b>Nơi / Dự án:</b> ${slip.building_name || slip.project_name || slip.purpose_label || '—'}</div>
      <div><b>Số lượng:</b> ${slip.item_count || rows.length} thiết bị</div>`
    : `
      <div><b>Số phiếu mượn:</b> ${slip.slip_code || ''}</div>
      <div><b>Người mượn:</b> ${slip.borrower_name || '—'}</div>
      <div><b>Người xuất kho:</b> ${slip.issued_by_name || '—'}</div>
      <div><b>Loại xuất:</b> ${DEST_TYPE_LABELS[slip.destination_type] || slip.destination_type || '—'}</div>
      <div><b>Ngày mượn:</b> ${slip.checkout_date ? dayjs(slip.checkout_date).format('DD/MM/YYYY') : '—'}</div>
      <div><b>Nơi / Dự án:</b> ${slip.building_name || slip.project_name || slip.purpose_label || '—'}</div>
      <div><b>Số lượng:</b> ${slip.item_count || rows.length} thiết bị</div>`
  const tableHead = isReturn
    ? `<th>STT</th><th>Mã TB</th><th>Tên thiết bị</th><th>Loại VT</th>
       <th>Ghi chú</th><th>TT trả</th><th>Ngày trả</th><th>Tình trạng</th>`
    : `<th>STT</th><th>Mã TB</th><th>Tên thiết bị</th><th>Loại VT</th>
       <th>Ghi chú</th><th>TT</th><th>Hạn trả</th>`
  const signHtml = isReturn
    ? `<div><p>Người trả</p><br/><br/><p>(Ký, ghi rõ họ tên)</p></div>
       <div><p>Thủ kho / Người nhận</p><br/><br/><p>(Ký, ghi rõ họ tên)</p></div>`
    : `<div><p>Người mượn</p><br/><br/><p>(Ký, ghi rõ họ tên)</p></div>
       <div><p>Thủ kho / Người giao</p><br/><br/><p>(Ký, ghi rõ họ tên)</p></div>`
  const headColor = isReturn ? '#389e0d' : '#1677ff'
  w.document.write(`<!DOCTYPE html><html><head><title>${title}</title>
    <style>
      body{font-family:Arial,sans-serif;font-size:12px;padding:20px;color:#222}
      h2{margin:0 0 4px;font-size:18px}
      .meta{margin:12px 0 16px;line-height:1.6}
      .meta b{display:inline-block;min-width:130px}
      table{width:100%;border-collapse:collapse;margin-top:8px}
      th,td{border:1px solid #999;padding:6px 8px;text-align:left}
      th{background:${headColor};color:#fff}
      .sign{display:flex;justify-content:space-between;margin-top:36px}
      .sign div{width:40%;text-align:center}
      .muted{color:#666;font-size:11px}
    </style></head><body>
    <h2>${heading}</h2>
    <div class="muted">Xuất lúc: ${dayjs().format('DD/MM/YYYY HH:mm')}</div>
    <div class="meta">${metaHtml}</div>
    <table><thead><tr>${tableHead}</tr></thead><tbody>${bodyRows}</tbody></table>
    <div class="sign">${signHtml}</div>
    </body></html>`)
  w.document.close()
  setTimeout(() => w.print(), 250)
}

/** Làm phẳng cây loại/thiết bị thành danh sách phẳng để xuất báo cáo. */
export function flattenAssetsForExport(tableRows) {
  const rows = []
  tableRows.forEach((cat) => {
    ;(cat.children || []).forEach((a) => {
      rows.push({
        Loại: cat.name,
        'Mã kho': a.asset_code,
        'Tên thiết bị': a.name,
        'Ghi chú': a.notes || '',
        'Trạng thái': LIFECYCLE_LABELS[a.lifecycle_status]?.text || a.lifecycle_status || '',
        'Đang tại': a.live_location_display || a.current_building_name || a.current_project_name || '',
        'Người giữ': a.current_holder_name || '',
      })
    })
  })
  return rows
}

/** Xuất toàn bộ danh sách công cụ - dụng cụ (từ cây loại/thiết bị) ra Excel. */
export async function exportAssetListExcel(tableRows) {
  const rows = flattenAssetsForExport(tableRows)
  if (!rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return
  }
  try {
    const XLSX = (await import('xlsx-js-style')).default
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'DanhSachVatTu')
    XLSX.writeFile(wb, `VatTu_DanhSach_${dayjs().format('YYYYMMDD_HHmm')}.xlsx`)
    message.success('Đã xuất Excel danh sách công cụ - dụng cụ')
  } catch {
    message.error('Xuất Excel thất bại')
  }
}

/** Xuất toàn bộ danh sách công cụ - dụng cụ (từ cây loại/thiết bị) ra PDF (in). */
export function exportAssetListPdf(tableRows) {
  const rows = flattenAssetsForExport(tableRows)
  if (!rows.length) {
    message.warning('Không có dữ liệu để xuất')
    return
  }
  const w = window.open('', '_blank')
  if (!w) {
    message.error('Trình duyệt chặn cửa sổ in — hãy cho phép popup')
    return
  }
  const bodyRows = rows
    .map(
      (r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${r['Loại'] || ''}</td>
      <td>${r['Mã kho'] || ''}</td>
      <td>${r['Tên thiết bị'] || ''}</td>
      <td>${r['Ghi chú'] || ''}</td>
      <td>${r['Trạng thái'] || ''}</td>
      <td>${r['Đang tại'] || ''}</td>
      <td>${r['Người giữ'] || ''}</td>
    </tr>`
    )
    .join('')
  w.document.write(`<!DOCTYPE html><html><head><title>Danh sách công cụ - dụng cụ</title>
    <style>
      body{font-family:Arial,sans-serif;font-size:11px;padding:16px}
      h2{margin:0 0 8px} .meta{color:#666;margin-bottom:12px}
      table{width:100%;border-collapse:collapse}
      th,td{border:1px solid #ccc;padding:5px;text-align:left}
      th{background:#1677ff;color:#fff}
      tr:nth-child(even){background:#f7f7f7}
    </style></head><body>
    <h2>DANH SÁCH VẬT TƯ KHO</h2>
    <div class="meta">Xuất lúc: ${dayjs().format('DD/MM/YYYY HH:mm')}</div>
    <table><thead><tr>
      <th>STT</th><th>Loại</th><th>Mã</th><th>Tên</th><th>Ghi chú</th>
      <th>Trạng thái</th><th>Đang tại</th><th>Người giữ</th>
    </tr></thead><tbody>${bodyRows}</tbody></table>
    </body></html>`)
  w.document.close()
  setTimeout(() => w.print(), 250)
}
