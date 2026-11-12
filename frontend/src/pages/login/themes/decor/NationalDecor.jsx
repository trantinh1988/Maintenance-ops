import { Corner, Flag, Particles } from './parts'

function Burst({ cx, cy, r, color }) {
  return (
    <g className="login-twinkle">
      {Array.from({ length: 12 }, (_, i) => {
        const t = (i * 30 * Math.PI) / 180
        const c = Math.cos(t)
        const s = Math.sin(t)
        return (
          <g key={i}>
            <line
              x1={cx + c * r * 0.3}
              y1={cy + s * r * 0.3}
              x2={cx + c * r}
              y2={cy + s * r}
              stroke={color}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx={cx + c * r * 1.14} cy={cy + s * r * 1.14} r="3" fill={color} />
          </g>
        )
      })}
    </g>
  )
}

/** Quốc khánh 2/9: cờ góc trái, pháo hoa góc phải trên nền đêm. */
export default function NationalDecor({ palette }) {
  const a = palette.art
  return (
    <>
      <Corner side="tl"><Flag x={28} y={24} w={130} palette={a} /></Corner>
      <Corner side="tr">
        <Burst cx={120} cy={70} r={44} color={a.burst1} />
        <Burst cx={60} cy={140} r={28} color={a.burst2} />
        <Burst cx={170} cy={160} r={22} color={a.burst3} />
      </Corner>
      <Particles shape="confetti" colors={palette.particles} count={10} />
    </>
  )
}
