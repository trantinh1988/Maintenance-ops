import { Card, Statistic } from 'antd'

/**
 * Thẻ thống kê dùng chung cho các tab của trang Kế hoạch bảo trì.
 * Gom style/gradient/hover vào 1 nơi thay vì lặp inline ở từng thẻ.
 *
 * @param {string}      color      Màu nhấn (viền trên + nền gradient + biến hover)
 * @param {string}      [valueColor] Màu số (mặc định = color)
 * @param {string}      title      Tiêu đề thẻ
 * @param {number}      value      Giá trị hiển thị
 * @param {React.Node}  [prefix]   Icon đứng trước số
 * @param {Function}    [onClick]  Bấm thẻ (dùng để lọc nhanh)
 */
export default function MaintenanceStatCard({
  color,
  valueColor,
  title,
  value,
  prefix,
  onClick,
}) {
  return (
    <Card
      className="fade-in card-hover mnt-stat-card"
      size="small"
      onClick={onClick}
      style={{
        '--mnt-stat-accent': color,
        borderTop: `3px solid ${color}`,
        background: `linear-gradient(135deg, color-mix(in srgb, ${color} 7%, transparent) 0%, var(--app-surface) 100%)`,
      }}
      styles={{ body: { padding: '6px 8px' } }}
    >
      <Statistic
        title={title}
        value={value}
        prefix={prefix}
        valueStyle={{ color: valueColor || color, fontSize: 18, lineHeight: 1.2 }}
      />
    </Card>
  )
}
