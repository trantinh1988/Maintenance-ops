// Xuất Excel / In phiếu công tác tuần (mẫu giấy «Phiếu công tác tuần»)
import dayjs from 'dayjs'
import { buildDataTableHtml, exportStyledSheetsExcel, openStyledListReportPrint } from '../../../utils/listReportKit'
import { SHEET_ROWS, cellText, dayLabel, fmtKm, fmtMoney } from './travelModel'

const SUMMARY_COLUMNS = [
  { key: 'name', label: 'Nhân viên', width: 26 },
  { key: 'code', label: 'Mã NV', width: 10 },
  { key: 'km', label: 'Km', width: 10, align: 'right' },
  { key: 'fuel', label: 'Tiền xăng', width: 14, align: 'right' },
  { key: 'site_pc', label: 'PC công trình', width: 14, align: 'right' },
  { key: 'lunch', label: 'PC cơm trưa', width: 14, align: 'right' },
  { key: 'night_pc', label: 'PC tăng ca đêm', width: 14, align: 'right' },
  { key: 'night_meal', label: 'Cơm tối', width: 12, align: 'right' },
  { key: 'province', label: 'CT tỉnh', width: 14, align: 'right' },
  { key: 'amount', label: 'Tổng tiền', width: 14, align: 'right' },
  { key: 'missing', label: 'Ngày thiếu km', width: 12, align: 'right' },
]

function summaryRows(people) {
  return people.map((p) => ({
    name: p.full_name,
    code: p.employee_code || '',
    km: fmtKm(p.totals.km),
    fuel: fmtMoney(p.totals.fuel),
    site_pc: fmtMoney(p.totals.site_pc),
    lunch: fmtMoney(p.totals.lunch),
    night_pc: fmtMoney(p.totals.night_pc),
    night_meal: fmtMoney(p.totals.night_meal),
    province: fmtMoney(p.totals.province),
    amount: fmtMoney(p.totals.amount),
    missing: p.totals.missing_days || '',
  }))
}

function sheetTable(person) {
  const columns = [
    { key: 'item', label: '', width: 14 },
    ...person.days.map((d) => ({ key: d.date, label: dayLabel(d.date), width: 18 })),
    { key: 'total', label: 'Tổng cộng', width: 14, align: 'right' },
  ]
  const rows = SHEET_ROWS.map((r) => ({
    item: r.label,
    ...Object.fromEntries(person.days.map((d) => [d.date, cellText(r.key, d)])),
    total: r.total ? r.total(person.totals) : '',
  }))
  return { title: `${person.full_name}${person.employee_code ? ` · ${person.employee_code}` : ''}`, columns, rows }
}

const periodText = (data) => `${dayjs(data.date_from).format('DD/MM/YYYY')} – ${dayjs(data.date_to).format('DD/MM/YYYY')}`

export async function exportTravelExcel(data) {
  return exportStyledSheetsExcel({
    title: 'Phiếu công tác phí',
    filenamePrefix: 'CongTacPhi',
    metaItems: [{ label: 'Kỳ', value: periodText(data) }],
    sheets: [
      { name: 'Tổng hợp', tables: [{ title: 'Tổng hợp theo nhân viên', columns: SUMMARY_COLUMNS, rows: summaryRows(data.people) }] },
      ...data.people.map((p) => ({ name: p.full_name, tables: [sheetTable(p)] })),
    ],
  })
}

export async function printTravel(data, mode = 'print') {
  const extraHtml = data.people.map((p) => {
    const t = sheetTable(p)
    return `<div style="page-break-before:always">${buildDataTableHtml({ title: `Phiếu công tác · ${t.title}`, columns: t.columns, rows: t.rows })}</div>`
  }).join('')
  return openStyledListReportPrint({
    title: 'Phiếu công tác phí',
    metaItems: [{ label: 'Kỳ', value: periodText(data) }],
    columns: SUMMARY_COLUMNS,
    rows: summaryRows(data.people),
    extraHtml,
    mode,
    landscape: true,
  })
}
