import { Tooltip } from 'antd'
import { ExportMenu } from '../../../components/ui'

/**
 * Nút "Xuất" gộp In / Excel / PDF — giữ API cũ cho các trang đang dùng,
 * hiển thị bằng components/ui/ExportMenu để mọi trang cùng một kiểu.
 * Không đổi logic xuất — chỉ gọi lại đúng các handler được truyền vào.
 *
 * @param {Function} onPrint  Handler In
 * @param {Function} onExcel  Handler Xuất Excel
 * @param {Function} onPdf    Handler Xuất PDF
 * @param {boolean}  loading  Trạng thái đang xuất
 * @param {boolean}  disabled Vô hiệu hóa nút
 * @param {boolean}  iconOnly Chỉ hiện icon (mobile toolbar)
 */
export default function ExportMenuButton({ onPrint, onExcel, onPdf, loading, disabled = false, iconOnly = false }) {
  const menu = (
    <ExportMenu
      loading={loading}
      disabled={disabled}
      iconOnly={iconOnly}
      buttonClassName={iconOnly ? 'mnt-m-btn-icon mnt-m-btn-export' : undefined}
      items={[
        onExcel && { key: 'excel', label: 'Xuất Excel', onClick: onExcel },
        onPdf && { key: 'pdf', label: 'Xuất PDF', onClick: onPdf },
        onPrint && { key: 'print', label: 'In', onClick: onPrint },
      ]}
    />
  )
  return iconOnly ? <Tooltip title="Xuất">{menu}</Tooltip> : menu
}
