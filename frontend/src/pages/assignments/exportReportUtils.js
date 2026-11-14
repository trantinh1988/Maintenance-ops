import dayjs from 'dayjs'
import {
  formatStaffingLaborStats,
  formatPersonDaysNumber,
  weightFromShift,
  SHIFT_LABEL_FULL,
  SHIFT_LABEL_SHORT,
  formatNameWithShift,
  normalizeShift,
  assignmentsFromStaffingDays,
} from './staffingUtils'

// Tên / hotline / địa chỉ theo Cài đặt → Liên hệ (live binding — luôn là giá trị hiện tại)
import { COMPANY_NAME, COMPANY_HOTLINE, companyContactLine } from '../../utils/companyInfo'

export { COMPANY_NAME, COMPANY_HOTLINE, COMPANY_ADDRESS, companyContactLine } from '../../utils/companyInfo'

export const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/** Thống kê ngày công dùng chung cho Excel / PDF. */
export const getLaborExportValues = (record, opts = {}) => {
  const poolSize =
    opts.poolSize ??
    record?.assignments?.length ??
    (Array.isArray(record?.employee_ids) ? record.employee_ids.filter(Boolean).length : 0) ??
    (record?.employee ? 1 : 0)

  const labor = formatStaffingLaborStats(record?.daily_staffing, {
    startDate: opts.startDate ?? record?.execution_date ?? record?.start_date,
    endDate: opts.endDate ?? record?.end_date,
    poolSize: Number(poolSize) || 0,
  })

  return {
    totalPersonDays: labor.totalPersonDays,
    personDaysCell: labor.isEstimate
      ? `${formatPersonDaysNumber(labor.totalPersonDays)}*`
      : formatPersonDaysNumber(labor.totalPersonDays),
    personDaysDisplay: labor.note ? `${labor.totalLabel} — ${labor.note}` : labor.totalLabel,
    headcountCell: labor.headcountDisplay === '—' ? '-' : labor.headcountDisplay,
    headcountDisplay: labor.headcountDisplay === '—' ? '-' : labor.headcountDisplay,
    isEstimate: labor.isEstimate,
    note: labor.note,
  }
}

export const summarizeLaborExports = (records, mapRecord) => {
  let totalPersonDays = 0
  let estimatedCount = 0
  ;(records || []).forEach((record) => {
    const labor = mapRecord ? mapRecord(record) : getLaborExportValues(record)
    totalPersonDays += Number(labor.totalPersonDays) || 0
    if (labor.isEstimate) estimatedCount += 1
  })
  return {
    totalPersonDays: Math.round(totalPersonDays * 100) / 100,
    estimatedCount,
    recordCount: (records || []).length,
  }
}

export const csvEscape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`

/**
 * Chi tiết nhân sự theo từng ngày từ daily_staffing (kèm ca N/S/C từng NV).
 */
export const getDailyStaffingDetailRows = (record, { users = [] } = {}) => {
  const days = record?.daily_staffing?.days || []
  if (!Array.isArray(days) || !days.length) return []

  const rangeStart = record?.execution_date || record?.start_date
  const rangeEnd = record?.end_date || rangeStart

  const usersById = new Map()
  ;(users || []).forEach((u) => {
    if (u?.id != null) usersById.set(Number(u.id), u.full_name || u.username || `User ${u.id}`)
  })
  ;(record?.assignments || []).forEach((a) => {
    const id = a?.user_id ?? a?.user
    if (id != null && a?.user_name) usersById.set(Number(id), a.user_name)
  })

  const labor = formatStaffingLaborStats(record?.daily_staffing, {
    startDate: rangeStart,
    endDate: rangeEnd,
  })

  if (labor.dayRows?.length) {
    return labor.dayRows.map((day) => {
      const workDate = day.workDate
      const shortLabel = dayjs(workDate).format('DD/MM')
      const dateLabel = dayjs(workDate).format('DD/MM/YYYY')
      const people = (day.assignments || []).map((a) => {
        const name =
          a.name ||
          usersById.get(Number(a.userId)) ||
          `User ${a.userId}`
        const shift = normalizeShift(a.shift)
        return {
          userId: a.userId,
          name,
          shift,
          shiftLabel: SHIFT_LABEL_FULL[shift] || 'Full',
          shiftShort: SHIFT_LABEL_SHORT[shift] || 'N',
          weight: weightFromShift(shift),
          displayName: formatNameWithShift(name, shift),
        }
      })
      const namesText = people.map((p) => p.displayName).join(', ')
      return {
        workDate,
        shortLabel,
        dateLabel,
        names: namesText,
        people,
        headcount: day.headcount,
        weight: day.weight,
        personDays: day.personDays,
        line: `Ngày ${shortLabel}: ${namesText} → ${formatPersonDaysNumber(day.personDays)} NC`,
      }
    })
  }

  // Fallback nếu chưa có dayRows (legacy)
  const assignmentRows = assignmentsFromStaffingDays(days)
  if (!assignmentRows.length) return []

  const byDate = new Map()
  assignmentRows.forEach((row) => {
    if (!byDate.has(row.workDate)) {
      byDate.set(row.workDate, [])
    }
    byDate.get(row.workDate).push(row)
  })

  return [...byDate.entries()]
    .map(([workDate, rows]) => {
      if (!workDate || !dayjs(workDate).isValid()) return null
      const shortLabel = dayjs(workDate).format('DD/MM')
      const dateLabel = dayjs(workDate).format('DD/MM/YYYY')
      const people = rows.map((a) => {
        const name = a.name || usersById.get(Number(a.userId)) || `User ${a.userId}`
        const shift = normalizeShift(a.shift)
        return {
          userId: a.userId,
          name,
          shift,
          shiftLabel: SHIFT_LABEL_FULL[shift] || 'Full',
          shiftShort: SHIFT_LABEL_SHORT[shift] || 'N',
          weight: weightFromShift(shift),
          displayName: formatNameWithShift(name, shift),
        }
      })
      const personDays =
        Math.round(people.reduce((sum, p) => sum + p.weight, 0) * 100) / 100
      const namesText = people.map((p) => p.displayName).join(', ')
      return {
        workDate,
        shortLabel,
        dateLabel,
        names: namesText,
        people,
        headcount: people.length,
        weight:
          people.length > 0
            ? Math.round((personDays / people.length) * 100) / 100
            : 0,
        personDays,
        line: `Ngày ${shortLabel}: ${namesText} → ${formatPersonDaysNumber(personDays)} NC`,
      }
    })
    .filter(Boolean)
    .sort((a, b) => String(a.workDate).localeCompare(String(b.workDate)))
}

export const formatDailyStaffingDetailText = (record, opts = {}) => {
  const rows = getDailyStaffingDetailRows(record, opts)
  if (!rows.length) return ''
  return rows.map((r) => r.line).join('\n')
}

/** HTML khối chi tiết ngày công cho 1 bản ghi. */
export const buildDailyDetailBlockHtml = (record, { users = [], title } = {}) => {
  const rows = getDailyStaffingDetailRows(record, { users })
  if (!rows.length) return ''
  const heading = title || 'Chi tiết ngày công'
  const body = rows
    .map(
      (r) =>
        `<tr><td class="num" style="width:16%">${escapeHtml(r.dateLabel)}</td><td>${escapeHtml(r.names)}</td><td class="num" style="width:10%">${r.headcount}</td><td class="num" style="width:10%">${escapeHtml(
          (r.people || []).map((p) => p.shiftShort).join('·') || '—',
        )}</td><td class="num" style="width:12%">${escapeHtml(formatPersonDaysNumber(r.personDays))}</td></tr>`,
    )
    .join('')
  return `<div class="block-title">${escapeHtml(heading)}</div>
    <table class="daily-table">
      <thead><tr><th>Ngày</th><th>Nhân sự</th><th>Số NS</th><th>Ca</th><th>Ngày công</th></tr></thead>
      <tbody>${body}</tbody>
    </table>`
}

/** HTML chi tiết ngày công cho danh sách bản ghi. */
export const buildDailyDetailListHtml = (records, { users = [], getTitle } = {}) => {
  const blocks = (records || [])
    .map((record, index) => {
      const title =
        typeof getTitle === 'function'
          ? getTitle(record, index)
          : `#${index + 1} — ${record.building_name || record.name || `Bản ghi ${record.id || index + 1}`}`
      return buildDailyDetailBlockHtml(record, { users, title })
    })
    .filter(Boolean)
  if (!blocks.length) return ''
  return `<div class="section-title">Chi tiết ngày công</div>${blocks.join('')}`
}

/** Thêm block CSV chi tiết ngày công. */
export const appendDailyDetailCsvLines = (lines, records, { users = [], getTitle } = {}) => {
  const items = Array.isArray(records) ? records : [records]
  let hasAny = false
  items.forEach((record, index) => {
    const rows = getDailyStaffingDetailRows(record, { users })
    if (!rows.length) return
    if (!hasAny) {
      lines.push('')
      lines.push(csvEscape('CHI TIẾT NGÀY CÔNG'))
      hasAny = true
    }
    const title =
      typeof getTitle === 'function'
        ? getTitle(record, index)
        : `#${index + 1} — ${record.building_name || record.name || `Bản ghi ${record.id || index + 1}`}`
    lines.push(csvEscape(title))
    lines.push([csvEscape('Ngày'), csvEscape('Nhân sự'), csvEscape('Số NS'), csvEscape('Ca'), csvEscape('Ngày công')].join(','))
    rows.forEach((r) => {
      lines.push([
        csvEscape(r.dateLabel),
        csvEscape(r.names),
        csvEscape(r.headcount),
        csvEscape((r.people || []).map((p) => p.shiftShort).join('·') || '—'),
        csvEscape(formatPersonDaysNumber(r.personDays)),
      ].join(','))
    })
    lines.push('')
  })
  return hasAny
}

/** CSV dạng báo cáo: meta + tóm tắt + bảng. */
export const buildReportCsv = ({
  title,
  exportDate = dayjs().format('DD/MM/YYYY HH:mm'),
  metaLines = [],
  summaryLines = [],
  headers = [],
  rows = [],
  footnote = null,
  extraLines = [],
}) => {
  const lines = [
    csvEscape(COMPANY_NAME),
    csvEscape(companyContactLine()),
    csvEscape(title),
    csvEscape(`Ngày xuất: ${exportDate}`),
    ...metaLines.map((line) => csvEscape(line)),
    '',
  ]

  if (summaryLines.length) {
    lines.push(csvEscape('TÓM TẮT'))
    summaryLines.forEach((line) => lines.push(csvEscape(line)))
    lines.push('')
  }

  lines.push(headers.map(csvEscape).join(','))
  rows.forEach((row) => {
    lines.push(row.map(csvEscape).join(','))
  })

  if (extraLines.length) {
    lines.push(...extraLines)
  }

  if (footnote) {
    lines.push('')
    lines.push(csvEscape(footnote))
  }

  return `\ufeff${lines.join('\n')}`
}

/** CSV chi tiết dạng nhãn / giá trị (2 cột). */
export const buildDetailCsv = ({
  title,
  exportDate = dayjs().format('DD/MM/YYYY HH:mm'),
  sections = [],
  footnote = null,
}) => {
  const lines = [
    csvEscape(COMPANY_NAME),
    csvEscape(companyContactLine()),
    csvEscape(title),
    csvEscape(`Ngày xuất: ${exportDate}`),
    '',
  ]

  sections.forEach((section, idx) => {
    if (idx > 0) lines.push('')
    lines.push(csvEscape(section.title))
    lines.push([csvEscape('Hạng mục'), csvEscape('Nội dung')].join(','))
    ;(section.fields || []).forEach(([label, value]) => {
      lines.push([csvEscape(label), csvEscape(value)].join(','))
    })
  })

  if (footnote) {
    lines.push('')
    lines.push(csvEscape(footnote))
  }

  return `\ufeff${lines.join('\n')}`
}

export const downloadCsvFile = (filename, csvContent) => {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.setAttribute('href', url)
  link.setAttribute('download', filename)
  link.style.visibility = 'hidden'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/** CSS dùng chung cho PDF — tối ưu in trắng đen (chữ đen, viền đen, tránh xám mờ). */
export const getReportPrintCss = ({ landscape = false } = {}) => `
  @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 12mm; }
  * { box-sizing: border-box; }
  body {
    font-family: "Segoe UI", Calibri, Arial, sans-serif;
    margin: 0;
    padding: 0;
    font-size: 11px;
    color: #000;
    line-height: 1.4;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .header { margin-bottom: 12px !important; padding-bottom: 8px !important; border-bottom: 2px solid #000 !important; }
  .header h1 { color: #000 !important; font-size: 16px !important; font-weight: 700 !important; letter-spacing: 0.02em; }
  .header .company-name { color: #000 !important; font-weight: 700 !important; }
  .header .hotline,
  .header p { color: #000 !important; }
  .meta-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    margin: 0 0 10px;
    padding: 6px 8px;
    background: #fff;
    border: 1px solid #000;
    font-size: 10px;
    color: #000;
  }
  .meta-strip strong { color: #000; font-weight: 700; }
  .kpi-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0 0 12px;
  }
  .kpi {
    min-width: 120px;
    padding: 6px 8px;
    border: 1.5px solid #000;
    background: #fff;
  }
  .kpi .label { display: block; font-size: 9px; color: #000; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; }
  .kpi .value { display: block; margin-top: 2px; font-size: 14px; font-weight: 700; color: #000; }
  .section-title {
    margin: 14px 0 6px;
    padding-bottom: 3px;
    border-bottom: 2px solid #000;
    font-size: 12px;
    font-weight: 700;
    color: #000;
  }
  .block-title {
    margin: 10px 0 4px;
    font-size: 11px;
    font-weight: 700;
    color: #000;
  }
  table.data-table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    margin-top: 0;
  }
  table.data-table th,
  table.data-table td {
    border: 1px solid #000;
    padding: 5px 6px;
    vertical-align: top;
    font-size: 9px;
    color: #000;
    word-break: break-word;
  }
  table.data-table thead th {
    background: #fff;
    color: #000;
    font-weight: 700;
    text-align: center;
    border: 1.5px solid #000;
    white-space: nowrap;
  }
  table.data-table tbody tr:nth-child(even) { background: #fff; }
  table.data-table .num { text-align: center; font-variant-numeric: tabular-nums; white-space: nowrap; }
  table.data-table .stt { width: 36px; text-align: center; }
  table.info-table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 4px;
  }
  table.info-table td {
    border: 1px solid #000;
    padding: 7px 9px;
    vertical-align: top;
    font-size: 11px;
    color: #000;
  }
  table.info-table td.lbl {
    width: 28%;
    background: #fff;
    font-weight: 700;
    color: #000;
  }
  table.daily-table {
    width: 100%;
    border-collapse: collapse;
    margin: 0 0 8px;
  }
  table.daily-table th,
  table.daily-table td {
    border: 1px solid #000;
    padding: 4px 6px;
    font-size: 10px;
    color: #000;
    text-align: left;
  }
  table.daily-table th {
    font-weight: 700;
    background: #fff;
    border: 1.5px solid #000;
  }
  .daily-line {
    margin: 2px 0;
    font-size: 10px;
    color: #000;
  }
  .footnote {
    margin-top: 10px;
    font-size: 9px;
    color: #000;
  }
  .footer {
    margin-top: 14px;
    padding-top: 6px;
    border-top: 1px solid #000;
    font-size: 9px;
    color: #000;
    display: flex;
    justify-content: space-between;
    gap: 12px;
  }
  @media print {
    body { color: #000 !important; }
    * { color: #000 !important; }
    table.data-table thead th,
    table.daily-table th,
    table.info-table td.lbl { font-weight: 700 !important; }
  }
`

export const openPrintHtml = (html) => {
  const printWindow = window.open('', '_blank')
  if (!printWindow) return null
  printWindow.document.write(html)
  printWindow.document.close()
  setTimeout(() => printWindow.print(), 250)
  return printWindow
}

export const buildListReportHtml = ({
  title,
  headerHtml,
  metaItems = [],
  kpis = [],
  tableHeaders = [],
  tableRowsHtml = '',
  footnote = null,
  landscape = true,
  extraHtml = '',
  introHtml = '',
  tableTitle = 'Chi tiết dữ liệu',
}) => {
  const metaHtml = metaItems.length
    ? `<div class="meta-strip">${metaItems
        .map((item) => `<div><strong>${escapeHtml(item.label)}:</strong> ${escapeHtml(item.value)}</div>`)
        .join('')}</div>`
    : ''

  const kpiHtml = kpis.length
    ? `<div class="kpi-strip">${kpis
        .map(
          (kpi) =>
            `<div class="kpi"><span class="label">${escapeHtml(kpi.label)}</span><span class="value">${escapeHtml(
              kpi.value,
            )}</span></div>`,
        )
        .join('')}</div>`
    : ''

  const headCells = tableHeaders
    .map((h) => {
      const text = typeof h === 'string' ? h : (h?.label || h?.title || '')
      return `<th>${escapeHtml(text)}</th>`
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>${getReportPrintCss({ landscape })}</style>
</head>
<body>
  ${headerHtml}
  ${metaHtml}
  ${kpiHtml}
  ${introHtml || ''}
  <div class="section-title">${escapeHtml(tableTitle)}</div>
  <table class="data-table">
    <thead><tr>${headCells}</tr></thead>
    <tbody>${tableRowsHtml}</tbody>
  </table>
  ${extraHtml || ''}
  ${footnote ? `<div class="footnote">${escapeHtml(footnote)}</div>` : ''}
  <div class="footer">
    <span>${escapeHtml(COMPANY_NAME)}</span>
    <span>Xuất lúc ${dayjs().format('DD/MM/YYYY HH:mm')}</span>
  </div>
</body>
</html>`
}

export const buildDetailReportHtml = ({
  title,
  headerHtml,
  metaItems = [],
  kpis = [],
  sections = [],
  footnote = null,
  extraHtml = '',
}) => {
  const metaHtml = metaItems.length
    ? `<div class="meta-strip">${metaItems
        .map((item) => `<div><strong>${escapeHtml(item.label)}:</strong> ${escapeHtml(item.value)}</div>`)
        .join('')}</div>`
    : ''

  const kpiHtml = kpis.length
    ? `<div class="kpi-strip">${kpis
        .map(
          (kpi) =>
            `<div class="kpi"><span class="label">${escapeHtml(kpi.label)}</span><span class="value">${escapeHtml(
              kpi.value,
            )}</span></div>`,
        )
        .join('')}</div>`
    : ''

  const sectionsHtml = sections
    .map((section) => {
      const rows = (section.fields || [])
        .map(
          ([label, value]) =>
            `<tr><td class="lbl">${escapeHtml(label)}</td><td>${escapeHtml(value ?? '-')}</td></tr>`,
        )
        .join('')
      return `<div class="section-title">${escapeHtml(section.title)}</div>
        <table class="info-table">${rows}</table>`
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>${getReportPrintCss({ landscape: false })}</style>
</head>
<body>
  ${headerHtml}
  ${metaHtml}
  ${kpiHtml}
  ${sectionsHtml}
  ${extraHtml || ''}
  ${footnote ? `<div class="footnote">${escapeHtml(footnote)}</div>` : ''}
  <div class="footer">
    <span>${escapeHtml(COMPANY_NAME)}</span>
    <span>Xuất lúc ${dayjs().format('DD/MM/YYYY HH:mm')}</span>
  </div>
</body>
</html>`
}

/** Gộp daily_staffing từ endpoint vào bản ghi xuất. */
export const mergeDailyStaffingPayload = (record, staffingData) => {
  if (!record || !staffingData) return record
  return {
    ...record,
    daily_staffing: {
      staffing_summary: staffingData.staffing_summary,
      days: staffingData.days || [],
    },
  }
}
