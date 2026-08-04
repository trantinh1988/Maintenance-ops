import { useEffect, useState } from 'react'
import { Modal, Radio, Space, DatePicker, Checkbox, message } from 'antd'
import dayjs from 'dayjs'
import { loadLogoHTML } from '../../../utils/reportLogo'
import { loadProjectReportData, REPORT_MAX_TIMELINE_DAYS } from './projectReportData'
import { GANTT_BAR_LEVELS_NOTE, GANTT_REPORT_STAFFING_MIN_CELL_PX } from './projectReportLayout'
import { buildReportHtml, openReportPrintWindow } from './projectReportHtml'
import { downloadProjectReportExcel } from './projectReportExcel'

const { RangePicker } = DatePicker

const ProjectReportExportModal = ({
  open,
  projectId,
  projectName,
  projectStartDate,
  projectPlannedEndDate,
  onClose,
}) => {
  const [format, setFormat] = useState('pdf')
  const [pageBreak, setPageBreak] = useState('month')
  const [reportDate, setReportDate] = useState(() => dayjs())
  const [timelineRange, setTimelineRange] = useState(null)
  const [showStaffingOnGantt, setShowStaffingOnGantt] = useState(false)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setFormat('pdf')
    setPageBreak('month')
    setReportDate(dayjs())
    setTimelineRange(null)
    setShowStaffingOnGantt(false)
  }, [open, projectId])

  const buildExportOptions = () => {
    const pageBreakMode = pageBreak === 'none' ? 'none' : pageBreak
    const options = { pageBreak: pageBreakMode, showStaffingOnGantt }

    if (timelineRange?.[0] && timelineRange?.[1]) {
      options.dateFrom = timelineRange[0].format('YYYY-MM-DD')
      options.dateTo = timelineRange[1].format('YYYY-MM-DD')
    }

    return options
  }

  const validateExport = () => {
    if (timelineRange && (!timelineRange[0] || !timelineRange[1])) {
      message.warning('Vui lòng chọn đủ từ ngày và đến ngày cho khoảng dòng thời gian')
      return false
    }

    if (timelineRange?.[0] && timelineRange?.[1]) {
      const days = timelineRange[1].diff(timelineRange[0], 'day')
      if (days > REPORT_MAX_TIMELINE_DAYS) {
        message.warning(`Khoảng dòng thời gian tối đa ${REPORT_MAX_TIMELINE_DAYS} ngày`)
        return false
      }
    }

    return true
  }

  const handleExport = async () => {
    if (!projectId || !validateExport()) return

    // Mở cửa sổ ngay khi người dùng nhấn (đang trong ngữ cảnh gesture)
    // Mobile browser sẽ block window.open() nếu gọi sau await
    let printWindow = null
    if (format === 'pdf') {
      printWindow = window.open('', '_blank')
      if (!printWindow) {
        message.warning('Trình duyệt đã chặn popup. Cho phép popup cho trang này rồi thử lại.')
        return
      }
      printWindow.document.write(
        '<html><head><title>Đang tải báo cáo...</title></head>'
        + '<body style="font-family:sans-serif;text-align:center;padding:60px 20px;color:#555">'
        + '<p style="font-size:20px;margin-bottom:8px">⏳ Đang tải dữ liệu...</p>'
        + '<p style="font-size:14px">Vui lòng chờ trong giây lát</p>'
        + '</body></html>'
      )
    }

    setLoading(true)
    const hide = message.loading('Đang tải dữ liệu báo cáo (cây WBS)...', 0)
    const exportOptions = buildExportOptions()
    const asOf = reportDate.format('YYYY-MM-DD')

    try {
      const data = await loadProjectReportData(projectId, { asOf })
      hide()

      if (format === 'excel') {
        await downloadProjectReportExcel(data, projectName || data.project?.code, exportOptions)
        message.success('Đã tải file Excel')
        onClose?.()
        return
      }

      const logoHtml = await loadLogoHTML()
      const html = buildReportHtml(data, { ...exportOptions, logoHtml })
      if (printWindow) {
        printWindow.document.open()
        printWindow.document.write(html)
        printWindow.document.close()
        setTimeout(() => printWindow.print(), 400)
      }
      message.success('Đang mở báo cáo PDF...')
      onClose?.()
    } catch (err) {
      hide()
      if (printWindow) printWindow.close()
      message.error('Lỗi khi xuất báo cáo')
      console.error('[ProjectReportExport]', err)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal
      title="Xuất báo cáo dự án"
      open={open}
      onCancel={onClose}
      onOk={handleExport}
      okText="Xuất"
      cancelText="Hủy"
      confirmLoading={loading}
      destroyOnClose
    >
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <div>
          <div style={{ marginBottom: 8, fontWeight: 600 }}>Định dạng</div>
          <Radio.Group value={format} onChange={(e) => setFormat(e.target.value)}>
            <Radio value="pdf">PDF (in / lưu PDF)</Radio>
            <Radio value="excel">Excel (.xlsx)</Radio>
          </Radio.Group>
        </div>

        <div>
          <div style={{ marginBottom: 8, fontWeight: 600 }}>Ngày báo cáo</div>
          <DatePicker
            style={{ width: '100%' }}
            format="DD/MM/YYYY"
            value={reportDate}
            onChange={(value) => setReportDate(value || dayjs())}
            allowClear={false}
          />
          <div style={{ marginTop: 4, fontSize: 12, color: '#666' }}>
            Tiến độ và trạng thái quá hạn trên Gantt được tính tại ngày này.
          </div>
        </div>

        <div>
          <div style={{ marginBottom: 8, fontWeight: 600 }}>Khoảng dòng thời gian (tùy chọn)</div>
          <RangePicker
            style={{ width: '100%' }}
            format="DD/MM/YYYY"
            placeholder={['Từ ngày', 'Đến ngày']}
            value={timelineRange}
            onChange={setTimelineRange}
            allowEmpty={[true, true]}
          />
          <div style={{ marginTop: 4, fontSize: 12, color: '#666' }}>
            Để trống = tự động theo lịch dự án và WBS (tối đa {REPORT_MAX_TIMELINE_DAYS} ngày).
            {projectStartDate || projectPlannedEndDate ? (
              <>
                {' '}
                Dự án: {projectStartDate ? dayjs(projectStartDate).format('DD/MM/YYYY') : '—'} →{' '}
                {projectPlannedEndDate ? dayjs(projectPlannedEndDate).format('DD/MM/YYYY') : '—'}
              </>
            ) : null}
          </div>
        </div>

        {format === 'pdf' && (
          <div>
            <div style={{ marginBottom: 8, fontWeight: 600 }}>Chia trang dòng thời gian</div>
            <Radio.Group value={pageBreak} onChange={(e) => setPageBreak(e.target.value)}>
              <Radio value="month">Theo tháng (khuyên dùng)</Radio>
              <Radio value="quarter">Theo quý</Radio>
              <Radio value="none">Một trang</Radio>
            </Radio.Group>
          </div>
        )}
        {format === 'excel' && (
          <div>
            <div style={{ marginBottom: 8, fontWeight: 600 }}>Trang tính dòng thời gian</div>
            <Radio.Group value={pageBreak} onChange={(e) => setPageBreak(e.target.value)}>
              <Radio value="month">Một sheet / tháng (giống PDF)</Radio>
              <Radio value="quarter">Một sheet / quý</Radio>
              <Radio value="none">Một sheet toàn bộ</Radio>
            </Radio.Group>
          </div>
        )}
        <div>
          <Checkbox
            checked={showStaffingOnGantt}
            onChange={(e) => setShowStaffingOnGantt(e.target.checked)}
          >
            Hiện số NS trên Gantt
          </Checkbox>
          <div style={{ marginTop: 4, fontSize: 12, color: '#666', paddingLeft: 24 }}>
            In số nhân sự/ngày trên thanh công việc (phân công theo ngày). Chỉ hiện khi ô dòng thời gian
            đủ rộng (≥{GANTT_REPORT_STAFFING_MIN_CELL_PX}px — tương tự zoom Ngày trên bảng tiến độ).
          </div>
        </div>
        <div style={{ fontSize: 12, color: '#666' }}>
          Dữ liệu lấy từ <strong>cây WBS</strong> và bảng điều khiển — khớp bảng tiến độ (CTP, đường găng, EVM).
          <br />
          {GANTT_BAR_LEVELS_NOTE}
          <br />
          Công việc đường găng đánh dấu ★ và viền đỏ trên lịch Gantt.
        </div>
      </Space>
    </Modal>
  )
}

export default ProjectReportExportModal
