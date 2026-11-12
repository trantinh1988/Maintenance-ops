/**
 * Thành phần chung của hình trang trí trang Đăng nhập.
 * Nhẹ: SVG vẽ tay (không ảnh), tối đa 14 hạt rơi, rơi 3 lượt rồi dừng, tắt hẳn khi máy bật «giảm chuyển động».
 */

// Giả ngẫu nhiên cố định theo chỉ số — vị trí hạt không nhảy khi render lại
export const rand = (index, salt = 1) => {
  const x = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453
  return x - Math.floor(x)
}

export function Corner({ side = 'tl', viewBox = '0 0 200 200', children, className = '' }) {
  return (
    <svg
      className={`login-decor__corner login-decor__corner--${side} ${className}`}
      viewBox={viewBox}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

const SHAPES = {
  petal: (color) => <ellipse cx="8" cy="8" rx="7" ry="4" fill={color} />,
  snow: (color) => <circle cx="8" cy="8" r="4" fill={color} />,
  star: (color) => <path d="M8 1l2 5 5 .5-4 3.5 1.3 5L8 12.4 3.7 15 5 10 1 6.5 6 6z" fill={color} />,
  confetti: (color) => <rect x="4" y="2" width="8" height="12" rx="1.5" fill={color} />,
  leaf: (color) => <path d="M2 14C2 6 8 2 14 2c0 6-4 12-12 12z" fill={color} />,
}

export function Particles({ shape = 'petal', colors = [], count = 12 }) {
  if (!colors.length) return null
  const total = Math.min(count, 14)
  return Array.from({ length: total }, (_, index) => {
    const size = 10 + Math.round(rand(index, 3) * 10)
    const style = {
      left: `${Math.round(rand(index, 1) * 96)}%`,
      width: size,
      height: size,
      opacity: 0.55 + rand(index, 6) * 0.4,
      '--d': `${9 + Math.round(rand(index, 2) * 7)}s`,
      '--delay': `${(rand(index, 4) * 8).toFixed(1)}s`,
      '--sway': `${Math.round((rand(index, 5) - 0.5) * 120)}px`,
    }
    return (
      <svg key={index} className="login-particle" style={style} viewBox="0 0 16 16" aria-hidden="true">
        {SHAPES[shape](colors[index % colors.length])}
      </svg>
    )
  })
}

/** Hoa 5 cánh (mai, đào…) tại (x, y). */
export function Blossom({ x, y, r = 8, color, core }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {[0, 72, 144, 216, 288].map((angle) => (
        <circle key={angle} cx="0" cy={-r * 0.9} r={r * 0.62} fill={color} transform={`rotate(${angle})`} />
      ))}
      <circle r={r * 0.38} fill={core} />
    </g>
  )
}

/** Ngôi sao `n` cánh tâm (cx, cy), bán kính r. */
export function starPoints(cx, cy, r, inner = 0.4, n = 5) {
  const points = []
  for (let i = 0; i < n * 2; i += 1) {
    const radius = i % 2 === 0 ? r : r * inner
    const angle = (Math.PI / n) * i - Math.PI / 2
    points.push(`${(cx + radius * Math.cos(angle)).toFixed(1)},${(cy + radius * Math.sin(angle)).toFixed(1)}`)
  }
  return points.join(' ')
}

/** Cờ đỏ sao vàng (tung bay nhẹ). */
export function Flag({ x = 20, y = 20, w = 120, palette }) {
  const h = w * (2 / 3)
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-4" y="-6" width="4" height={h + 70} rx="2" fill={palette.pole} />
      <path
        d={`M0 0 Q ${w * 0.25} -8 ${w * 0.5} 0 T ${w} 0 L ${w} ${h} Q ${w * 0.75} ${h + 8} ${w * 0.5} ${h} T 0 ${h} Z`}
        fill={palette.flag}
      />
      <polygon points={starPoints(w / 2, h / 2, h * 0.3)} fill={palette.star} />
    </g>
  )
}
