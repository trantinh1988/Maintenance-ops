// Xuất Excel / In phiếu công tác tuần (mẫu giấy «Phiếu công tác tuần»)
import dayjs from 'dayjs'
import { buildDataTableHtml, exportStyledSheetsExcel, openStyledListReportPrint } from '../../../utils/listReportKit'
import { escapeHtml } from '../../../pages/assignments/exportReportUtils'
import { cellText, dayLabel, fmtKm, fmtMoney, sheetRows } from './travelModel'

const BASE_SUMMARY_COLUMNS = [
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

function summaryColumns(labels) {
  return BASE_SUMMARY_COLUMNS.map((c) => (labels?.[c.key] ? { ...c, label: labels[c.key] } : c))
}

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

function sheetTable(person, labels) {
  const columns = [
    { key: 'item', label: '', width: 14 },
    ...person.days.map((d) => ({ key: d.date, label: dayLabel(d.date), width: 18 })),
    { key: 'total', label: 'Tổng cộng', width: 14, align: 'right' },
  ]
  const rows = sheetRows(labels).map((r) => ({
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
      { name: 'Tổng hợp', tables: [{ title: 'Tổng hợp theo nhân viên', columns: summaryColumns(data.labels), rows: summaryRows(data.people) }] },
      ...data.people.map((p) => ({ name: p.full_name, tables: [sheetTable(p, data.labels)] })),
    ],
  })
}

export async function printTravel(data, mode = 'print') {
  const extraHtml = data.people.map((p) => {
    const t = sheetTable(p, data.labels)
    return `<div style="page-break-before:always">${buildDataTableHtml({ title: `Phiếu công tác · ${t.title}`, columns: t.columns, rows: t.rows })}</div>`
  }).join('')
  return openStyledListReportPrint({
    title: 'Phiếu công tác phí',
    metaItems: [{ label: 'Kỳ', value: periodText(data) }],
    columns: summaryColumns(data.labels),
    rows: summaryRows(data.people),
    extraHtml,
    mode,
    landscape: true,
  })
}

// ---- Phiếu của một nhân viên, có ô ký xác nhận (Nhân viên · Trưởng bộ phận)

const SIGN_COLUMNS = [
  { key: 'staff', label: 'Nhân viên', width: 30, align: 'center' },
  { key: 'lead', label: 'Trưởng bộ phận', width: 30, align: 'center' },
]

function signHtml(person) {
  const cell = (title, name) => `<td style="width:50%;text-align:center;border:none;vertical-align:top">
    <strong>${title}</strong><br/><em>(Ký, ghi rõ họ tên)</em><br/><br/><br/><br/><br/>${escapeHtml(name || '')}</td>`
  return `<table style="width:100%;margin-top:24px;border:none;page-break-inside:avoid"><tr>
    ${cell('Nhân viên', person.full_name)}${cell('Trưởng bộ phận', '')}</tr></table>`
}

// Phiếu chỉ gồm công tác phí; tiền tăng ca / thi công ngoài giờ tính ở Bảng OT (người dùng chốt 2026-12-17).
const TOTAL_NOTE = '(Chưa bao gồm chi phí thi công ngoài giờ)'
const totalText = (person) => `${fmtMoney(person.totals.amount)} ${TOTAL_NOTE}`

const personFile = (person) => `PhieuCongTac_${(person.employee_code || person.full_name).replace(/\s+/g, '')}`

export async function exportPersonExcel(data, person) {
  const t = sheetTable(person, data.labels)
  return exportStyledSheetsExcel({
    title: `Phiếu công tác · ${t.title}`,
    filenamePrefix: personFile(person),
    metaItems: [{ label: 'Kỳ', value: periodText(data) }, { label: 'Tổng tiền', value: totalText(person) }],
    sheets: [{
      name: person.full_name,
      tables: [t, {
        title: 'Xác nhận',
        columns: SIGN_COLUMNS,
        rows: [{ staff: '(Ký, ghi rõ họ tên)', lead: '(Ký, ghi rõ họ tên)' }, { staff: '', lead: '' }, { staff: '', lead: '' },
          { staff: person.full_name, lead: '' }],
      }],
    }],
  })
}

export async function printPerson(data, person, mode = 'print') {
  const t = sheetTable(person, data.labels)
  return openStyledListReportPrint({
    title: 'Phiếu công tác phí',
    metaItems: [
      { label: 'Nhân viên', value: t.title },
      { label: 'Kỳ', value: periodText(data) },
      { label: 'Tổng tiền', value: totalText(person) },
    ],
    columns: t.columns,
    rows: t.rows,
    extraHtml: signHtml(person),
    mode,
    landscape: true,
  })
}
