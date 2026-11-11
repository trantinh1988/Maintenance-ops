import dayjs from 'dayjs'
import { message } from 'antd'
import { loadLogoHTML, generateHeaderHTML } from '../../../utils/reportLogo'
import {
  getEmployeeNamesText,
  getConstructionStatusLabel,
  getConstructionTimelineProgress,
} from '../../../utils/constructionWorkDisplayUtils'
import {
  COMPANY_NAME,
  COMPANY_HOTLINE,
  getLaborExportValues,
  summarizeLaborExports,
  buildReportCsv,
  downloadCsvFile,
  buildListReportHtml,
  buildDetailReportHtml,
  openPrintHtml,
  escapeHtml,
  appendDailyDetailCsvLines,
  buildDailyDetailListHtml,
  getDailyStaffingDetailRows,
} from '../../assignments/exportReportUtils'
import { formatPersonDaysNumber } from '../../assignments/staffingUtils'
import { exportAssignmentDetailExcel } from '../../assignments/assignmentDetailReportExcel'

const DATE_FMT = 'DD/MM/YYYY HH:mm'

function formatDateLines(startDate, endDate, separator = '\n') {
  const start = startDate && dayjs(startDate).isValid() ? dayjs(startDate).format(DATE_FMT) : null
  const end = endDate && dayjs(endDate).isValid() ? dayjs(endDate).format(DATE_FMT) : null
  if (start && end) return `${start}${separator}${end}`
  if (start) return start
  if (end) return end
  return '-'
}

function formatTimelineLabel(item) {
  if (item.status === 'completed') return '100%'
  const percent = getConstructionTimelineProgress(
    item.start_date,
    item.end_date,
    item.status,
    item.excluded_dates,
    item.daily_staffing
  )
  if (!item.start_date || !item.end_date) {
    return percent > 0 ? `${percent}%` : '-'
  }
  return `${percent}%`
}

function laborForWork(item) {
  return getLaborExportValues(item, {
    startDate: item.start_date,
    endDate: item.end_date,
  })
}

function getWorkDailyTitle(item, index) {
  const name = item.name || '—'
  const building = item.building_name ? ` — ${item.building_name}` : ''
  return `#${index + 1} ${name}${building}`
}

function buildExportRows(constructionWorks, users, dateSeparator = '\n') {
  return constructionWorks.map((item, index) => {
    const labor = laborForWork(item)
    return [
      index + 1,
      item.name || '-',
      item.building_name || '-',
      item.system || '-',
      formatDateLines(item.start_date, item.end_date, dateSeparator),
      formatTimelineLabel(item),
      item.leader_name || '-',
      getEmployeeNamesText(item, users),
      labor.personDaysCell,
      labor.headcountCell,
      getConstructionStatusLabel(item.status),
    ]
  })
}

const EXPORT_HEADERS = [
  'STT',
  'Mã Công Trình',
  'Công trình',
  'Hệ thống',
  'Thời gian',
  'Timeline',
  'Người phụ trách',
  'Nhân viên',
  'Tổng ngày công',
  'Nhân sự/ngày',
  'Trạng thái',
]

const EXPORT_FOOTNOTE =
  'Tổng ngày công = Σ (số NV × hệ số ca). Sáng (≤13:00) hoặc Chiều (≥13:00) = 0.5; qua 13:00 = 1. Dấu * = ước tính (chưa lập lịch theo ngày).'

export function exportConstructionWorkExcel(constructionWorks, users, { includeDailyDetail = false } = {}) {
  if (constructionWorks.length === 0) {
    message.warning('Không có dữ liệu để xuất')
    return
  }

  try {
    const rows = buildExportRows(constructionWorks, users, ' | ')
    const summary = summarizeLaborExports(constructionWorks, laborForWork)
    const exportDate = dayjs().format('DD/MM/YYYY HH:mm')

    const extraLines = []
    if (includeDailyDetail) {
      appendDailyDetailCsvLines(extraLines, constructionWorks, {
        users,
        getTitle: getWorkDailyTitle,
      })
    }

    const csvContent = buildReportCsv({
      title: 'DANH SÁCH CÔNG VIỆC THI CÔNG (HẠNG MỤC NHỎ)',
      exportDate,
      summaryLines: [
        `Số bản ghi: ${summary.recordCount}`,
        `Tổng ngày công: ${summary.totalPersonDays}`,
        includeDailyDetail ? 'Có kèm chi tiết ngày công' : null,
      ].filter(Boolean),
      headers: EXPORT_HEADERS,
      rows,
      extraLines,
      footnote: EXPORT_FOOTNOTE,
    })

    downloadCsvFile(
      `DanhSachCongViecThiCong_${dayjs().format('YYYYMMDD_HHmmss')}.csv`,
      csvContent,
    )
    message.success('Xuất file Excel thành công!')
  } catch (error) {
    message.error('Lỗi khi xuất file Excel')
    console.error(error)
  }
}

export async function exportConstructionWorkPDF(constructionWorks, users, { includeDailyDetail = false } = {}) {
  if (constructionWorks.length === 0) {
    message.warning('Không có dữ liệu để xuất')
    return
  }

  try {
    const title = 'DANH SÁCH CÔNG VIỆC THI CÔNG (HẠNG MỤC NHỎ)'
    const exportDate = dayjs().format('DD/MM/YYYY HH:mm')
    const summary = summarizeLaborExports(constructionWorks, laborForWork)

    await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName: COMPANY_NAME,
      hotline: COMPANY_HOTLINE,
      title,
      exportDate,
    })

    const rowsHtml = constructionWorks
      .map((item, index) => {
        const labor = laborForWork(item)
        const timeHtml = escapeHtml(formatDateLines(item.start_date, item.end_date, ' | '))
        return `
          <tr>
            <td class="stt num">${index + 1}</td>
            <td>${escapeHtml(item.name || '-')}</td>
            <td>${escapeHtml(item.building_name || '-')}</td>
            <td>${escapeHtml(item.system || '-')}</td>
            <td class="num">${timeHtml}</td>
            <td class="num">${escapeHtml(formatTimelineLabel(item))}</td>
            <td>${escapeHtml(item.leader_name || '-')}</td>
            <td>${escapeHtml(getEmployeeNamesText(item, users))}</td>
            <td class="num">${escapeHtml(labor.personDaysCell)}</td>
            <td class="num">${escapeHtml(labor.headcountCell)}</td>
            <td>${escapeHtml(getConstructionStatusLabel(item.status))}</td>
          </tr>
        `
      })
      .join('')

    const extraHtml = includeDailyDetail
      ? buildDailyDetailListHtml(constructionWorks, { users, getTitle: getWorkDailyTitle })
      : ''

    const html = buildListReportHtml({
      title,
      headerHtml,
      metaItems: [
        { label: 'Loại báo cáo', value: 'Hạng mục nhỏ' },
        { label: 'Ngày xuất', value: exportDate },
        ...(includeDailyDetail ? [{ label: 'Tùy chọn', value: 'Kèm chi tiết ngày công' }] : []),
      ],
      kpis: [
        { label: 'Số bản ghi', value: String(summary.recordCount) },
        { label: 'Tổng ngày công', value: formatPersonDaysNumber(summary.totalPersonDays) },
      ],
      tableHeaders: EXPORT_HEADERS,
      tableRowsHtml: rowsHtml,
      extraHtml,
      footnote: EXPORT_FOOTNOTE,
      landscape: true,
    })

    openPrintHtml(html)
    message.success('Đang mở cửa sổ in PDF...')
  } catch (error) {
    message.error('Lỗi khi xuất file PDF')
    console.error(error)
  }
}

function buildSingleWorkSections(work, users, { includeDailyDetail = false } = {}) {
  const labor = laborForWork(work)
  const sections = [
    {
      title: 'Thông tin công việc',
      fields: [
        ['Mã Công Trình', work.name || '-'],
        ['Công trình', work.building_name || '-'],
        ['Hệ thống', work.system || '-'],
        ['Địa chỉ', work.address || '-'],
        ['Người liên hệ', work.contact_person || '-'],
        ['Số điện thoại', work.contact_phone || '-'],
        ['Thời gian', formatDateLines(work.start_date, work.end_date, ' → ')],
        ['Người phụ trách', work.leader_name || '-'],
        ['Trạng thái', getConstructionStatusLabel(work.status)],
        ['Người tạo', work.created_by_name || '-'],
      ],
    },
    {
      title: 'Nhân sự & ngày công',
      fields: [
        ['Nhân viên', getEmployeeNamesText(work, users)],
        ['Tổng ngày công', labor.personDaysDisplay],
        ['Nhân sự/ngày', labor.headcountDisplay],
      ],
    },
    {
      title: 'Nội dung',
      fields: [['Mô tả', work.description || '-']],
    },
  ]

  if (includeDailyDetail) {
    const dailyRows = getDailyStaffingDetailRows(work, { users })
    sections.push({
      title: 'Chi tiết ngày công',
      fields: dailyRows.length
        ? dailyRows.map((r) => [
            `Ngày ${r.shortLabel}`,
            `${r.names} · hệ số ${formatPersonDaysNumber(r.weight)} → ${formatPersonDaysNumber(r.personDays)} NC`,
          ])
        : [['Chi tiết', 'Chưa có lịch phân công theo ngày']],
    })
  }

  return { sections, labor }
}

export async function exportConstructionWorkDetailExcel(work, users, { includeDailyDetail = false } = {}) {
  if (!work) {
    message.warning('Không có dữ liệu để xuất')
    return
  }
  try {
    const { sections, labor } = buildSingleWorkSections(work, users, { includeDailyDetail: false })
    const dailyRows = includeDailyDetail ? getDailyStaffingDetailRows(work, { users }) : null

    await exportAssignmentDetailExcel({
      title: 'CHI TIẾT CÔNG VIỆC THI CÔNG (HẠNG MỤC NHỎ)',
      filenamePrefix: 'ChiTietCongViecThiCong',
      sections,
      footnote: labor.isEstimate
        ? 'Tổng ngày công đang ở dạng ước tính (chưa lập lịch theo ngày).'
        : 'Tổng ngày công chỉ tính các ngày đã được phân công nhân viên.',
      dailyRows,
    })
    message.success('Xuất file Excel thành công!')
  } catch (error) {
    message.error('Lỗi khi xuất file Excel')
    console.error(error)
  }
}

export async function exportConstructionWorkDetailPDF(work, users, { includeDailyDetail = false } = {}) {
  if (!work) {
    message.warning('Không có dữ liệu để xuất')
    return
  }
  try {
    const title = 'CHI TIẾT CÔNG VIỆC THI CÔNG (HẠNG MỤC NHỎ)'
    const exportDate = dayjs().format('DD/MM/YYYY HH:mm')
    const { sections, labor } = buildSingleWorkSections(work, users, { includeDailyDetail })

    await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName: COMPANY_NAME,
      hotline: COMPANY_HOTLINE,
      title,
      exportDate,
    })

    const html = buildDetailReportHtml({
      title,
      headerHtml,
      metaItems: [
        { label: 'Mã Công Trình', value: work.name || '-' },
        { label: 'Công trình', value: work.building_name || '-' },
        { label: 'Ngày xuất', value: exportDate },
      ],
      kpis: [
        { label: 'Tổng ngày công', value: formatPersonDaysNumber(labor.totalPersonDays) },
        { label: 'Nhân sự/ngày', value: labor.headcountDisplay },
      ],
      sections,
      footnote: labor.isEstimate
        ? 'Tổng ngày công đang ở dạng ước tính (chưa lập lịch theo ngày).'
        : 'Tổng ngày công chỉ tính các ngày đã được phân công nhân viên.',
    })

    openPrintHtml(html)
    message.success('Đang mở cửa sổ in PDF...')
  } catch (error) {
    message.error('Lỗi khi xuất file PDF')
    console.error(error)
  }
}
