import { Button, Dropdown } from 'antd'
import {
  DownOutlined,
  ExportOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
} from '@ant-design/icons'

/**
 * Nút "Xuất" gộp 3 hành động In / Excel / PDF vào 1 dropdown cho gọn.
 * Không đổi logic xuất — chỉ gọi lại đúng các handler được truyền vào.
 *
 * @param {Function} onPrint  Handler In
 * @param {Function} onExcel  Handler Xuất Excel
 * @param {Function} onPdf    Handler Xuất PDF
 * @param {boolean}  loading  Trạng thái đang xuất
 */
export default function ExportMenuButton({ onPrint, onExcel, onPdf, loading }) {
  const items = [
    { key: 'print', icon: <PrinterOutlined />, label: 'In' },
    { key: 'excel', icon: <FileExcelOutlined />, label: 'Xuất Excel' },
    { key: 'pdf', icon: <FilePdfOutlined />, label: 'Xuất PDF' },
  ]

  const handleClick = ({ key }) => {
    if (key === 'print') onPrint?.()
    else if (key === 'excel') onExcel?.()
    else if (key === 'pdf') onPdf?.()
  }

  return (
    <Dropdown menu={{ items, onClick: handleClick }} trigger={['click']}>
      <Button
        icon={<ExportOutlined />}
        loading={loading}
        className="page-pill-btn page-pill-btn-export btn-ripple"
      >
        Xuất <DownOutlined />
      </Button>
    </Dropdown>
  )
}
