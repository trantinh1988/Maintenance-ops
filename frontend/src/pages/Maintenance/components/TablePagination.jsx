import { Button, Select, Space } from 'antd'

const PAGE_SIZE_OPTIONS = [
  { value: 10, label: '10 / trang' },
  { value: 20, label: '20 / trang' },
  { value: 50, label: '50 / trang' },
  { value: 100, label: '100 / trang' },
]

/**
 * Thanh phân trang tùy chỉnh dùng chung cho các bảng của trang Kế hoạch bảo trì.
 * Gộp block markup lặp lại ở nhiều tab về 1 nơi (không đổi hành vi).
 *
 * @param {number}   total        Tổng số dòng dùng để tính số trang & mốc cuối
 * @param {number}   [displayTotal] Tổng hiển thị sau chữ "của" (mặc định = total)
 * @param {number}   current      Trang hiện tại
 * @param {number}   pageSize     Số dòng/trang
 * @param {Function} onChange     ({ current, pageSize }) => void
 * @param {string}   unitLabel    Đơn vị hiển thị (vd. "công trình", "đợt tới hạn")
 */
export default function TablePagination({
  total,
  displayTotal,
  current,
  pageSize,
  onChange,
  unitLabel,
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const start = (current - 1) * pageSize + 1
  const end = Math.min(current * pageSize, total)
  const shownTotal = displayTotal ?? total

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 16,
        marginTop: 16,
        flexWrap: 'wrap',
      }}
    >
      <span style={{ color: 'var(--app-text-65)' }}>
        {start}-{end} của {shownTotal} {unitLabel}
      </span>
      <Space>
        <span style={{ color: 'var(--app-text-45)', fontSize: 14 }}>Hiển thị:</span>
        <Select
          value={pageSize}
          onChange={(size) => onChange({ current: 1, pageSize: Number(size) })}
          getPopupContainer={(node) => node?.parentElement || document.body}
          options={PAGE_SIZE_OPTIONS}
          style={{ width: 120 }}
        />
      </Space>
      <Space>
        <Button
          size="small"
          disabled={current <= 1}
          onClick={() => onChange({ current: current - 1, pageSize })}
        >
          Trước
        </Button>
        <span style={{ fontSize: 14 }}>
          Trang {current} / {totalPages}
        </span>
        <Button
          size="small"
          disabled={current >= totalPages}
          onClick={() => onChange({ current: current + 1, pageSize })}
        >
          Sau
        </Button>
      </Space>
    </div>
  )
}
