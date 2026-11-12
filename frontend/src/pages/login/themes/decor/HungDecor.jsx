import { Corner, starPoints } from './parts'

function Drum({ cx, cy, r, a }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={a.bronzeDark} opacity="0.55" />
      {[1, 0.82, 0.66, 0.5, 0.34].map((k) => (
        <circle key={k} cx={cx} cy={cy} r={r * k} fill="none" stroke={a.bronze} strokeWidth={k === 1 ? 4 : 2} />
      ))}
      {Array.from({ length: 36 }, (_, i) => {
        const t = (i * 10 * Math.PI) / 180
        return (
          <line
            key={i}
            x1={cx + Math.cos(t) * r * 0.69}
            y1={cy + Math.sin(t) * r * 0.69}
            x2={cx + Math.cos(t) * r * 0.79}
            y2={cy + Math.sin(t) * r * 0.79}
            stroke={a.light}
            strokeWidth="1.5"
            opacity="0.7"
          />
        )
      })}
      <polygon points={starPoints(cx, cy, r * 0.3, 0.45, 14)} fill={a.light} />
    </g>
  )
}

/** Giỗ Tổ Hùng Vương: mặt trống đồng ở hai góc, không hạt rơi (trang trọng). */
export default function HungDecor({ palette }) {
  return (
    <>
      <Corner side="br"><Drum cx={200} cy={200} r={185} a={palette.art} /></Corner>
      <Corner side="tl" className="login-decor__corner--faint"><Drum cx={0} cy={0} r={120} a={palette.art} /></Corner>
    </>
  )
}
