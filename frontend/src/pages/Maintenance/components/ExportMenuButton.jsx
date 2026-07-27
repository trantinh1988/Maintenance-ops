import { Button, Dropdown, Tooltip } from 'antd'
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
 * @param {boolean}  disabled Vô hiệu hóa nút
 * @param {string}   size     Kích thước Button Ant Design
 * @param {boolean}  iconOnly Chỉ hiện icon (mobile toolbar)
 */
export default function ExportMenuButton({
  onPrint,
  onExcel,
  onPdf,
  loading,
  disabled = false,
  size,
  iconOnly = false,
}) {
  const items = [
    { key: 'print', icon: <PrinterOutlined />, label: 'In', disabled },
    { key: 'excel', icon: <FileExcelOutlined />, label: 'Xuất Excel', disabled },
    { key: 'pdf', icon: <FilePdfOutlined />, label: 'Xuất PDF', disabled },
  ]

  const handleClick = ({ key }) => {
    if (disabled) return
    if (key === 'print') onPrint?.()
    else if (key === 'excel') onExcel?.()
    else if (key === 'pdf') onPdf?.()
  }

  const button = (
    <Button
      icon={<ExportOutlined />}
      loading={loading}
      disabled={disabled}
      size={size}
      className={
        iconOnly
          ? 'mnt-m-btn-icon mnt-m-btn-export'
          : 'page-pill-btn page-pill-btn-export btn-ripple'
      }
      aria-label="Xuất"
    >
      {iconOnly ? null : (
        <>
          Xuất <DownOutlined />
        </>
      )}
    </Button>
  )

  const dropdown = (
    <Dropdown menu={{ items, onClick: handleClick }} trigger={['click']} disabled={disabled}>
      {button}
    </Dropdown>
  )

  return iconOnly ? <Tooltip title="Xuất">{dropdown}</Tooltip> : dropdown
}
