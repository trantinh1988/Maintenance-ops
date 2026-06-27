import { useState } from 'react'
import { Modal, Radio, Space, message } from 'antd'
import { loadLogoHTML } from '../../../utils/reportLogo'
import { loadProjectReportData } from './projectReportData'
import { buildReportHtml, openReportPrintWindow } from './projectReportHtml'
import { downloadProjectReportExcel } from './projectReportExcel'

const ProjectReportExportModal = ({ open, projectId, projectName, onClose }) => {
  const [format, setFormat] = useState('pdf')
  const [pageBreak, setPageBreak] = useState('month')
  const [loading, setLoading] = useState(false)

  const handleExport = async () => {
    if (!projectId) return
    setLoading(true)
    const hide = message.loading('Đang tải dữ liệu báo cáo (wbs-tree)...', 0)
    try {
      const data = await loadProjectReportData(projectId)
      hide()

      if (format === 'excel') {
        await downloadProjectReportExcel(data, projectName || data.project?.code, {
          pageBreak: pageBreak === 'none' ? 'none' : pageBreak,
        })
        message.success('Đã tải file Excel')
        onClose?.()
        return
      }

      const logoHtml = await loadLogoHTML()
      const html = buildReportHtml(data, {
        pageBreak: pageBreak === 'none' ? 'none' : pageBreak,
        logoHtml,
      })
      openReportPrintWindow(html)
      message.success('Đang mở báo cáo PDF...')
      onClose?.()
    } catch (err) {
      hide()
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
        {format === 'pdf' && (
          <div>
            <div style={{ marginBottom: 8, fontWeight: 600 }}>Chia trang timeline</div>
            <Radio.Group value={pageBreak} onChange={(e) => setPageBreak(e.target.value)}>
              <Radio value="month">Theo tháng (khuyên dùng)</Radio>
              <Radio value="quarter">Theo quý</Radio>
              <Radio value="none">Một trang</Radio>
            </Radio.Group>
          </div>
        )}
        {format === 'excel' && (
          <div>
            <div style={{ marginBottom: 8, fontWeight: 600 }}>Sheet timeline</div>
            <Radio.Group value={pageBreak} onChange={(e) => setPageBreak(e.target.value)}>
              <Radio value="month">Một sheet / tháng (giống PDF)</Radio>
              <Radio value="quarter">Một sheet / quý</Radio>
              <Radio value="none">Một sheet toàn bộ</Radio>
            </Radio.Group>
          </div>
        )}
        <div style={{ fontSize: 12, color: '#666' }}>
          Dữ liệu WBS lấy từ <strong>wbs-tree API</strong> — khớp Workspace sau khi cập nhật tiến độ/lịch.
        </div>
      </Space>
    </Modal>
  )
}

export default ProjectReportExportModal
