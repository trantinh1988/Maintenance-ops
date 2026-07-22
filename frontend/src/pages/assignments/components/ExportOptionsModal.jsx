import { useState, useEffect } from 'react'
import { Modal, Checkbox, Space, Typography, Button } from 'antd'
import { FileExcelOutlined, FilePdfOutlined, PrinterOutlined } from '@ant-design/icons'

const { Text } = Typography

/**
 * Modal tùy chọn trước khi Xuất / In.
 * mode: 'excel' | 'pdf' | 'print'
 */
const ExportOptionsModal = ({
  open,
  mode = 'pdf',
  onCancel,
  onConfirm,
  confirmLoading = false,
}) => {
  const [includeDailyDetail, setIncludeDailyDetail] = useState(false)

  useEffect(() => {
    if (open) setIncludeDailyDetail(false)
  }, [open, mode])

  const titleMap = {
    excel: 'Xuất Excel',
    pdf: 'Xuất PDF',
    print: 'In báo cáo',
  }
  const okTextMap = {
    excel: 'Xuất Excel',
    pdf: 'Xuất PDF',
    print: 'In',
  }
  const iconMap = {
    excel: <FileExcelOutlined />,
    pdf: <FilePdfOutlined />,
    print: <PrinterOutlined />,
  }

  return (
    <Modal
      title={titleMap[mode] || 'Xuất báo cáo'}
      open={open}
      onCancel={onCancel}
      destroyOnClose
      footer={
        <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onCancel}>Hủy</Button>
          <Button
            type="primary"
            icon={iconMap[mode]}
            loading={confirmLoading}
            onClick={() => onConfirm?.({ includeDailyDetail })}
          >
            {okTextMap[mode] || 'Xuất'}
          </Button>
        </Space>
      }
    >
      <Checkbox
        checked={includeDailyDetail}
        onChange={(e) => setIncludeDailyDetail(e.target.checked)}
      >
        Xuất chi tiết ngày công
      </Checkbox>
      <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 13 }}>
        Khi bật, báo cáo bổ sung nhân sự theo từng ngày — ví dụ:
        <br />
        Ngày 20/07: Nguyễn A, Trần B
        <br />
        Ngày 21/07: Lê C
      </Text>
    </Modal>
  )
}

export default ExportOptionsModal
