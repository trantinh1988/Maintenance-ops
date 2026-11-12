import { Typography } from 'antd'
import dayjs from 'dayjs'

/**
 * Ô hai dòng dùng chung cho bảng Kế hoạch bảo trì / Biên bản:
 * dòng chính (đậm tùy chọn) + dòng phụ nhỏ màu xám. Thay cho các cột Danh mục / Khu vực riêng.
 */
export function StackCell({ main, sub, strong = false, extra = null }) {
  return (
    <div className="mnt-cell-stack">
      <span className="mnt-cell-main">
        <Typography.Text strong={strong} ellipsis={{ tooltip: main }}>
          {main || '-'}
        </Typography.Text>
        {extra}
      </span>
      {sub ? (
        <Typography.Text type="secondary" ellipsis={{ tooltip: sub }} className="mnt-cell-sub">
          {sub}
        </Typography.Text>
      ) : null}
    </div>
  )
}

/** Dòng phụ "Khu vực · Danh mục" */
export function siteSubline(zone, category) {
  return [zone, category].filter(Boolean).join(' · ')
}

/** "01/01/2026 → 31/12/2026"; thiếu một đầu thì hiện "…" */
export function formatRange(from, to) {
  const f = from ? dayjs(from).format('DD/MM/YYYY') : '…'
  const t = to ? dayjs(to).format('DD/MM/YYYY') : '…'
  if (!from && !to) return '-'
  return `${f} → ${t}`
}
