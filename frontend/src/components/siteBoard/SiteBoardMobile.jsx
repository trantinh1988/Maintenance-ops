import { Button, Drawer } from 'antd'
import { LeftOutlined } from '@ant-design/icons'
import './siteBoardMobile.css'

/**
 * Phần mobile dùng chung của 3 bảng "Theo công trình" (Điều phối bảo trì, Sự cố, Lịch sử bảo trì).
 * Desktop giữ danh sách trái + ma trận phải; mobile (< 768px) chia 2 màn:
 *   1. Danh sách công trình (toàn chiều rộng, cuộn theo trang).
 *   2. Chi tiết: thanh "‹ Công trình" dính dưới header, mỗi hệ thống một thẻ, các mốc (đợt / tháng)
 *      xếp thành nút xuống dòng — không cuộn ngang. Bấm mốc = bảng trượt từ đáy (thay Popover).
 * Dữ liệu ma trận giữ nguyên dạng `{ columns: [{key, label}], rows: [{key, systemName, cells}] }`.
 */

/** Phần tử đang cuộn chứa `el` (khung nội dung hoặc cả trang) */
const scrollParentOf = (el) => {
  let node = el?.parentElement
  while (node && node !== document.body) {
    const { overflowY } = window.getComputedStyle(node)
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node
    node = node.parentElement
  }
  return document.scrollingElement || document.documentElement
}

/** Vị trí cuộn hiện tại quanh `el` — lưu trước khi mở chi tiết để quay lại đúng chỗ */
export const readScroll = (el) => scrollParentOf(el)?.scrollTop || 0

/** Cuộn về `top` (quay lại danh sách) */
export const restoreScroll = (el, top) => {
  const parent = scrollParentOf(el)
  if (parent) parent.scrollTop = top
}

/** Thanh tiêu đề màn chi tiết: nút quay lại danh sách + tên công trình */
export const MobileDetailBar = ({ title, subtitle, onBack, backLabel = 'Công trình', extra }) => (
  <div className="sbm-bar">
    <Button type="text" className="sbm-back" icon={<LeftOutlined />} onClick={onBack}>
      {backLabel}
    </Button>
    <div className="sbm-bar-title">
      <strong>{title}</strong>
      {subtitle && <span className="wqp-muted">{subtitle}</span>}
    </div>
    {extra && <div className="sbm-bar-extra">{extra}</div>}
  </div>
)

/**
 * Ma trận dạng thẻ: mỗi hàng (hệ thống) một thẻ, mỗi ô có việc thành các nút `renderChip(record, column)`.
 * `showEmpty` = hiện cả cột trống ("Đợt 3 · chưa có") — hợp với đợt; sự cố theo tháng thì tắt.
 */
export const MobileSystemCards = ({
  matrix,
  renderChip,
  rowMeta,
  rowTone,
  showEmpty = false,
  emptyText = 'chưa có',
}) => (
  <ul className="sbm-systems">
    {matrix.rows.map((row) => {
      const meta = rowMeta?.(row)
      const tone = rowTone?.(row)
      return (
        <li key={row.key} className={`sbm-system${tone ? ` is-${tone}` : ''}`}>
          <div className="sbm-system-head">
            <strong>{row.systemName}</strong>
            {meta && <span className="wqp-muted">{meta}</span>}
          </div>
          <div className="sbm-chips">
            {matrix.columns.map((col) => {
              const cell = row.cells[col.key] || []
              if (!cell.length) {
                return showEmpty ? (
                  <span key={col.key} className="sbm-chip is-empty">
                    <span className="sbm-chip-label">{col.label}</span>
                    <span>{emptyText}</span>
                  </span>
                ) : null
              }
              return cell.map((record) => (
                <span key={`${col.key}:${record.id}`} className="sbm-chip-slot">{renderChip(record, col)}</span>
              ))
            })}
          </div>
        </li>
      )
    })}
  </ul>
)

/** Bảng trượt từ đáy thay Popover của ô ma trận */
export const MobileSheet = ({ open, onClose, children }) => (
  <Drawer
    open={open}
    onClose={onClose}
    placement="bottom"
    height="auto"
    closable={false}
    rootClassName="sbm-sheet"
    destroyOnClose
  >
    <div className="sbm-sheet-grip" aria-hidden="true" />
    {children}
  </Drawer>
)
