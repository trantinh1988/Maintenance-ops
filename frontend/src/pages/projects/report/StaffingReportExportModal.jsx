import { useEffect, useMemo, useState } from 'react'
import { Modal, Radio, Space, DatePicker, Select, message } from 'antd'
import dayjs from 'dayjs'
import { loadLogoHTML } from '../../../utils/reportLogo'
import {
  loadStaffingReportData,
  STAFFING_REPORT_MAX_DAYS,
  validateStaffingReportRange,
} from './staffingReportData'
import { buildStaffingReportHtml, openStaffingReportPrintWindow } from './staffingReportHtml'
import { downloadStaffingReportExcel } from './staffingReportExcel'

const { RangePicker } = DatePicker

const StaffingReportExportModal = ({
  open,
  projectId,
  projectName,
  projectStartDate,
  projectPlannedEndDate,
  phases = [],
  users = [],
  contextTaskId = null,
  contextTaskName = null,
  initialFormat = 'pdf',
  onClose,
}) => {
  const [format, setFormat] = useState(initialFormat)
  const [dateRange, setDateRange] = useState(null)
  const [phaseId, setPhaseId] = useState(null)
  const [userId, setUserId] = useState(null)
  const [scope, setScope] = useState('project')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setFormat(initialFormat)
    setDateRange(null)
    setPhaseId(null)
    setUserId(null)
    setScope('project')
  }, [open, projectId, initialFormat])

  const phaseOptions = useMemo(
    () => phases.map((p) => ({ value: p.id, label: p.name })),
    [phases],
  )

  const userOptions = useMemo(
    () =>
      users.map((u) => ({
        value: u.id,
        label: u.full_name || u.username,
      })),
    [users],
  )

  const buildParams = () => {
    const params = {}
    if (dateRange?.[0] && dateRange?.[1]) {
      params.from = dateRange[0].format('YYYY-MM-DD')
      params.to = dateRange[1].format('YYYY-MM-DD')
    }
    if (phaseId != null) params.phaseId = phaseId
    if (userId != null) params.userId = userId
    if (scope === 'task' && contextTaskId != null) params.taskId = contextTaskId
    return params
  }

  const validateExport = () => {
    if (dateRange && (!dateRange[0] || !dateRange[1])) {
      message.warning('Vui lòng chọn đủ từ ngày và đến ngày')
      return false
    }
    if (dateRange?.[0] && dateRange?.[1]) {
      const check = validateStaffingReportRange(
        dateRange[0].format('YYYY-MM-DD'),
        dateRange[1].format('YYYY-MM-DD'),
      )
      if (!check.ok) {
        message.warning(check.message)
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
        + '<p style="font-size:20px;margin-bottom:8px">⏳ Đang tải dữ liệu phân công...</p>'
        + '<p style="font-size:14px">Vui lòng chờ trong giây lát</p>'
        + '</body></html>'
      )
    }

    setLoading(true)
    const hide = message.loading('Đang tải dữ liệu phân công...', 0)
    const params = buildParams()

    try {
      const data = await loadStaffingReportData(projectId, params)
      hide()

      if (!data.aggregates?.tasks_with_daily_staffing) {
        if (printWindow) printWindow.close()
        message.warning('Chưa có công việc nào được lập lịch phân công theo ngày')
        return
      }

      if (format === 'excel') {
        await downloadStaffingReportExcel(data, projectName || data.project?.code)
        message.success('Đã tải file Excel')
        onClose?.()
        return
      }

      const logoHtml = await loadLogoHTML()
      const html = buildStaffingReportHtml(data, { logoHtml })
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
      const status = err?.response?.status
      const detail = err?.response?.data?.detail
      if (status === 404) {
        message.warning(detail || 'Không tìm thấy dữ liệu phân công cho phạm vi đã chọn')
      } else {
        message.error(detail || 'Lỗi khi xuất báo cáo nhân công')
      }
      console.error('[StaffingReportExport]', err)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal
      title="Xuất báo cáo nhân công"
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
          <div style={{ marginBottom: 8, fontWeight: 600 }}>Khoảng ngày (tùy chọn)</div>
          <RangePicker
            style={{ width: '100%' }}
            format="DD/MM/YYYY"
            placeholder={['Từ ngày', 'Đến ngày']}
            value={dateRange}
            onChange={setDateRange}
            allowEmpty={[true, true]}
          />
          <div style={{ marginTop: 4, fontSize: 12, color: '#666' }}>
            Để trống = toàn bộ lịch phân công (tối đa {STAFFING_REPORT_MAX_DAYS} ngày khi chọn khoảng).
            {projectStartDate || projectPlannedEndDate ? (
              <>
                {' '}
                Dự án: {projectStartDate ? dayjs(projectStartDate).format('DD/MM/YYYY') : '—'} →{' '}
                {projectPlannedEndDate ? dayjs(projectPlannedEndDate).format('DD/MM/YYYY') : '—'}
              </>
            ) : null}
          </div>
        </div>

        <div>
          <div style={{ marginBottom: 8, fontWeight: 600 }}>Phạm vi xuất</div>
          <Radio.Group value={scope} onChange={(e) => setScope(e.target.value)}>
            <Space direction="vertical">
              <Radio value="project">Toàn bộ dự án (tất cả công việc có lịch NS)</Radio>
              <Radio value="task" disabled={contextTaskId == null}>
                Chỉ công việc đang chọn
                {contextTaskName ? `: ${contextTaskName}` : contextTaskId ? ` (#${contextTaskId})` : ''}
              </Radio>
            </Space>
          </Radio.Group>
        </div>

        {phaseOptions.length > 0 && (
          <div>
            <div style={{ marginBottom: 8, fontWeight: 600 }}>Giai đoạn</div>
            <Select
              allowClear
              placeholder="Tất cả giai đoạn"
              style={{ width: '100%' }}
              options={phaseOptions}
              value={phaseId}
              onChange={setPhaseId}
            />
          </div>
        )}

        {userOptions.length > 0 && (
          <div>
            <div style={{ marginBottom: 8, fontWeight: 600 }}>Nhân sự</div>
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Tất cả nhân sự"
              style={{ width: '100%' }}
              options={userOptions}
              value={userId}
              onChange={setUserId}
            />
          </div>
        )}

        <div style={{ fontSize: 12, color: '#666' }}>
          Dữ liệu lấy từ <strong>API kế hoạch phân công</strong> — chỉ gồm công việc đã lập lịch phân công theo ngày.
        </div>
      </Space>
    </Modal>
  )
}

export default StaffingReportExportModal
