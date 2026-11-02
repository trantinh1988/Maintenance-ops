import { message } from 'antd'
import dayjs from 'dayjs'
import { getAllPaginatedData } from '../../utils/api'
import {
  buildFilterMetaFromLabels,
  buildSummaryTablesHtml,
  exportStyledListExcel,
  groupRowsBy,
  openStyledListReportPrint,
} from '../../utils/listReportKit'

const TITLE = 'Tài khoản thiết bị'

const EXPORT_COLUMNS = [
  { key: 'building_name', label: 'Công trình', width: 28 },
  { key: 'system_type_name', label: 'Hệ thống', width: 22 },
  { key: 'device_name', label: 'Thiết bị', width: 24 },
  { key: 'host', label: 'IP / Tên miền', width: 26 },
  { key: 'portLabel', label: 'Port', width: 10, align: 'center' },
  { key: 'username', label: 'Tên đăng nhập', width: 20 },
  { key: 'password', label: 'Mật khẩu', width: 22 },
  { key: 'note', label: 'Ghi chú', width: 36 },
]

/** Mặc định không xuất mật khẩu; chỉ bản "kèm mật khẩu" (API kiểm quyền sửa) mới có cột này. */
function exportColumns(withSecrets) {
  return withSecrets ? EXPORT_COLUMNS : EXPORT_COLUMNS.filter((column) => column.key !== 'password')
}

function toExportRows(items) {
  return (items || []).map((item) => ({
    ...item,
    building_name: item.building_name || item.site_name || '',
    portLabel: item.port == null || item.port === '' ? '' : item.port,
  }))
}

async function loadExportRows(params, withSecrets) {
  return getAllPaginatedData(
    '/system-device-configs/',
    withSecrets ? { ...params, with_secrets: 1 } : params,
    { pageSize: 100 },
  )
}

function reportMeta(filterLabels) {
  return buildFilterMetaFromLabels(
    { ...filterLabels, generatedAt: dayjs() },
    [
      { key: 'site', label: 'Công trình' },
      { key: 'system', label: 'Hệ thống' },
      { key: 'search', label: 'Từ khóa' },
    ],
  )
}

export async function exportSystemConfigPdf(params, filterLabels = {}, { withSecrets = false } = {}) {
  const items = toExportRows(await loadExportRows(params, withSecrets))
  if (!items.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  const result = await openStyledListReportPrint({
    title: TITLE,
    metaItems: reportMeta(filterLabels),
    columns: exportColumns(withSecrets),
    rows: items,
    extraHtml: buildSummaryTablesHtml([
      { title: 'Theo công trình', groups: groupRowsBy(items, (row) => row.building_name || '—') },
      { title: 'Theo hệ thống', groups: groupRowsBy(items, (row) => row.system_type_name || '—') },
    ]),
    mode: 'pdf',
    landscape: true,
  })
  if (!result.ok && result.reason === 'popup_blocked') {
    message.error('Trình duyệt đang chặn cửa sổ in. Hãy cho phép pop-up.')
    return result
  }
  if (result.ok) {
    message.success('Đã mở hộp thoại in — chọn “Lưu dưới dạng PDF” để xuất file PDF')
  }
  return result
}

export async function exportSystemConfigExcel(params, filterLabels = {}, { withSecrets = false } = {}) {
  const items = toExportRows(await loadExportRows(params, withSecrets))
  if (!items.length) {
    message.warning('Không có dữ liệu để xuất')
    return { ok: false }
  }
  const result = await exportStyledListExcel({
    title: TITLE,
    filenamePrefix: withSecrets ? 'TaiKhoanThietBi_MatKhau' : 'TaiKhoanThietBi',
    metaItems: reportMeta(filterLabels),
    columns: exportColumns(withSecrets),
    rows: items,
    summarySheets: [
      { title: 'Theo công trình', sheetName: 'Theo cong trinh', groups: groupRowsBy(items, (row) => row.building_name || '—') },
      { title: 'Theo hệ thống', sheetName: 'Theo he thong', groups: groupRowsBy(items, (row) => row.system_type_name || '—') },
    ],
    boldKeys: ['device_name'],
    sumLabel: `Tổng cộng (${items.length} dòng)`,
  })
  if (result.ok) message.success(`Đã xuất Excel ${result.count} dòng`)
  return result
}
