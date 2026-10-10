import dayjs from 'dayjs'
import * as XLSX from 'xlsx-js-style'

// ─── Shared helpers ────────────────────────────────────────────────────────────

const CONTRACT_LABELS = {
  FULL_TIME:  'Chính thức',
  PART_TIME:  'Bán thời gian',
  PROBATION:  'Thử việc',
  CONTRACTOR: 'Thời vụ',
}

const statusLabel = (u) => {
  if (u.is_terminated) return 'Đã nghỉ việc'
  return u.status === 'active' ? 'Đang làm' : 'Tạm ngưng'
}

// ─── Excel export ──────────────────────────────────────────────────────────────

const BORDER = {
  top:    { style: 'thin', color: { rgb: 'FFD9D9D9' } },
  bottom: { style: 'thin', color: { rgb: 'FFD9D9D9' } },
  left:   { style: 'thin', color: { rgb: 'FFD9D9D9' } },
  right:  { style: 'thin', color: { rgb: 'FFD9D9D9' } },
}

const cell = (value, opts = {}) => ({
  v: value ?? '',
  t: typeof value === 'number' ? 'n' : 's',
  s: {
    font:      { sz: 10, bold: opts.bold || false, color: opts.color ? { rgb: opts.color } : undefined },
    alignment: { horizontal: opts.align || 'left', vertical: 'center', wrapText: true },
    fill:      opts.fill ? { patternType: 'solid', fgColor: { rgb: opts.fill } } : undefined,
    border:    BORDER,
  },
})

const formatDayCount = (value) => {
  if (value == null || Number.isNaN(Number(value))) return '0'
  const n = Number(value)
  return n % 1 === 0 ? String(n) : n.toFixed(1)
}

const dayStats = (employee, yearAttendance) => {
  const stats = yearAttendance?.[String(employee.id)] || {}
  return {
    work: formatDayCount(stats.work_days ?? 0),
    leave: formatDayCount(stats.leave_days ?? 0),
  }
}

export const exportEmployeeExcel = (employees, tabLabel = 'Nhân viên', options = {}) => {
  const wb   = XLSX.utils.book_new()
  const data = []

  // Title row
  data.push([{
    v: `DANH SÁCH ${tabLabel.toUpperCase()} — Xuất ngày ${dayjs().format('DD/MM/YYYY HH:mm')}`,
    t: 's',
    s: {
      font:      { bold: true, sz: 13, color: { rgb: 'FF1677FF' } },
      alignment: { horizontal: 'left', vertical: 'center' },
    },
  }])
  data.push([]) // blank

  const withAttendance = options.yearAttendance != null
  // Header row — tab Nhân viên đổi Hợp đồng thành 2 cột ngày công
  const HEADERS = withAttendance
    ? ['STT', 'Mã NV', 'Họ và tên', 'Phòng ban', 'Ngày đi làm', 'Ngày nghỉ phép', 'SĐT', 'Ngày sinh', 'Địa chỉ', 'Trạng thái']
    : ['STT', 'Mã NV', 'Họ và tên', 'Phòng ban', 'Hợp đồng', 'SĐT', 'Ngày sinh', 'Địa chỉ', 'Trạng thái']
  data.push(HEADERS.map(h =>
    cell(h, { bold: true, fill: 'FF1677FF', align: 'center', color: 'FFFFFFFF' }),
  ))

  // Data rows
  employees.forEach((u, i) => {
    const isTerminated = u.is_terminated
    const rowFill = isTerminated ? 'FFFFF1F0' : (i % 2 === 0 ? 'FFFAFAFA' : 'FFFFFFFF')
    data.push([
      cell(i + 1,                                              { align: 'center', fill: rowFill }),
      cell(u.employee_code || '',                              { align: 'center', fill: rowFill }),
      cell(u.full_name || u.username || '',                    { bold: true,      fill: rowFill }),
      cell(u.department || '',                                 { fill: rowFill }),
      ...(withAttendance
        ? [
            cell(dayStats(u, options.yearAttendance).work,    { align: 'center', fill: rowFill }),
            cell(dayStats(u, options.yearAttendance).leave,   { align: 'center', fill: rowFill }),
          ]
        : [cell(CONTRACT_LABELS[u.contract_type] || u.contract_type || '', { fill: rowFill })]),
      cell(u.phone || '',                                      { fill: rowFill }),
      cell(u.date_of_birth ? dayjs(u.date_of_birth).format('DD/MM/YYYY') : '', { align: 'center', fill: rowFill }),
      cell(u.address || '',                                    { fill: rowFill }),
      cell(statusLabel(u),                                     { align: 'center', fill: rowFill,
        color: isTerminated ? 'FFFF4D4F' : (u.status === 'active' ? 'FF52C41A' : 'FFFAAD14') }),
    ])
  })

  // Build worksheet
  const ws = XLSX.utils.aoa_to_sheet(data)

  // Merge title across all columns
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: HEADERS.length - 1 } }]

  // Column widths
  ws['!cols'] = withAttendance
    ? [
        { wch: 5 },
        { wch: 12 },
        { wch: 26 },
        { wch: 22 },
        { wch: 14 },
        { wch: 16 },
        { wch: 14 },
        { wch: 14 },
        { wch: 32 },
        { wch: 14 },
      ]
    : [
        { wch: 5 },   // STT
        { wch: 12 },  // Mã NV
        { wch: 26 },  // Họ tên
        { wch: 22 },  // Phòng ban
        { wch: 16 },  // Hợp đồng
        { wch: 14 },  // SĐT
        { wch: 14 },  // Ngày sinh
        { wch: 32 },  // Địa chỉ
        { wch: 14 },  // Trạng thái
      ]

  // Row heights
  ws['!rows'] = [{ hpt: 28 }, { hpt: 6 }, { hpt: 22 }, ...employees.map(() => ({ hpt: 20 }))]

  XLSX.utils.book_append_sheet(wb, ws, tabLabel.substring(0, 31))
  XLSX.writeFile(wb, `DanhSach_${tabLabel}_${dayjs().format('YYYYMMDD_HHmm')}.xlsx`)
}

// ─── PDF export (browser print window) ────────────────────────────────────────

export const exportEmployeePDF = (employees, tabLabel = 'Nhân viên', options = {}) => {
  const now = dayjs().format('DD/MM/YYYY HH:mm')
  const withAttendance = options.yearAttendance != null

  const rows = employees.map((u, i) => {
    const statusColor = u.is_terminated ? '#ff4d4f' : (u.status === 'active' ? '#52c41a' : '#faad14')
    const middle = withAttendance
      ? `<td class="center">${dayStats(u, options.yearAttendance).work}</td><td class="center">${dayStats(u, options.yearAttendance).leave}</td>`
      : `<td class="center">${CONTRACT_LABELS[u.contract_type] || u.contract_type || '-'}</td>`
    return `
      <tr class="${u.is_terminated ? 'terminated' : (i % 2 === 0 ? 'even' : '')}">
        <td class="center">${i + 1}</td>
        <td class="center code">${u.employee_code || '-'}</td>
        <td class="name">${u.full_name || u.username || '-'}</td>
        <td>${u.department || '-'}</td>
        ${middle}
        <td class="center">${u.phone || '-'}</td>
        <td class="center" style="color:${statusColor};font-weight:600">${statusLabel(u)}</td>
      </tr>`
  }).join('')

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8"/>
  <title>Danh sách ${tabLabel}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm 10mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11px; color: #222; }
    .header { margin-bottom: 10px; }
    .header h2 { font-size: 16px; color: #1677ff; font-weight: 700; margin-bottom: 2px; }
    .header p  { font-size: 10px; color: #666; }
    table { width: 100%; border-collapse: collapse; }
    th {
      background: #1677ff; color: #fff; font-weight: 700;
      padding: 6px 8px; text-align: center;
      border: 1px solid #1677ff; font-size: 10.5px;
    }
    td { padding: 5px 8px; border: 1px solid #e0e0e0; vertical-align: middle; }
    tr.even td { background: #f5f8ff; }
    tr.terminated td { background: #fff1f0; color: #aaa; }
    td.center { text-align: center; }
    td.code { font-family: monospace; font-size: 10px; }
    td.name { font-weight: 600; }
    .footer { margin-top: 12px; font-size: 9.5px; color: #888; text-align: right; }
    .summary { margin-bottom: 8px; font-size: 10px; color: #444; }
    .summary span { font-weight: 700; color: #1677ff; }
  </style>
</head>
<body>
  <div class="header">
    <h2>DANH SÁCH ${tabLabel.toUpperCase()}</h2>
    <p>Xuất ngày: ${now}</p>
  </div>
  <div class="summary">
    Tổng cộng: <span>${employees.length}</span> nhân viên &nbsp;|&nbsp;
    Đang làm: <span>${employees.filter(u => u.status === 'active' && !u.is_terminated).length}</span> &nbsp;|&nbsp;
    Đã nghỉ: <span>${employees.filter(u => u.is_terminated).length}</span>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:38px">STT</th>
        <th style="width:90px">Mã NV</th>
        <th>Họ và tên</th>
        <th>Phòng ban</th>
        ${withAttendance
          ? '<th style="width:90px">Ngày đi làm</th><th style="width:100px">Ngày nghỉ phép</th>'
          : '<th style="width:100px">Hợp đồng</th>'}
        <th style="width:105px">SĐT</th>
        <th style="width:100px">Trạng thái</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="footer">Trang in tự động — ${now}</div>
</body>
</html>`

  const win = window.open('', '_blank', 'width=1100,height=800')
  win.document.write(html)
  win.document.close()
  win.onload = () => {
    win.focus()
    win.print()
  }
}
