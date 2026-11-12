import { Corner, Particles } from './parts'

const BAT = 'M0 0 Q 8 -10 16 -4 Q 20 -12 24 -4 Q 32 -10 40 0 Q 30 -2 26 6 Q 20 2 14 6 Q 10 -2 0 0 Z'
const BATS = [[40, 60, 1.4], [70, 110, 1], [150, 140, 1.2], [100, 30, 0.8]]

/** Halloween: bí ngô góc phải dưới, trăng + dơi góc phải trên, lá thu rơi. */
export default function HalloweenDecor({ palette }) {
  const a = palette.art
  return (
    <>
      <Corner side="tr">
        <circle cx="130" cy="70" r="50" fill={a.moon} />
        {BATS.map(([x, y, s]) => (
          <path key={`${x}-${y}`} d={BAT} fill={a.bat} transform={`translate(${x} ${y}) scale(${s})`} />
        ))}
      </Corner>
      <Corner side="br">
        <rect x="112" y="68" width="12" height="24" rx="4" fill={a.stem} />
        <ellipse cx="85" cy="140" rx="45" ry="52" fill={a.pumpkinDark} />
        <ellipse cx="155" cy="140" rx="45" ry="52" fill={a.pumpkinDark} />
        <ellipse cx="120" cy="140" rx="48" ry="56" fill={a.pumpkin} />
        <polygon points="92,120 108,120 100,104" fill={a.face} />
        <polygon points="132,120 148,120 140,104" fill={a.face} />
        <path d="M86 150 L 96 162 L 106 152 L 120 166 L 134 152 L 144 162 L 154 150 Q 120 186 86 150 Z" fill={a.face} />
      </Corner>
      <Particles shape="leaf" colors={palette.particles} count={10} />
    </>
  )
}
