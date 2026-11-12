import { Corner, Particles } from './parts'

const RIBS = [40, 65, 90, 110, 130, 155, 180]
const STALKS = [[30, 10], [62, 6], [92, 12]]
const LEAVES = [[46, 50, -40], [80, 100, 30], [100, 60, -20], [40, 130, 40], [110, 150, -30]]
const LEAF = 'M0 0 C 14 -6 30 -6 44 0 C 30 6 14 6 0 0 Z'

/** 24/11 Văn hóa Việt Nam: nón lá góc phải, khóm tre góc trái, lá tre rơi. */
export default function CultureDecor({ palette }) {
  const a = palette.art
  return (
    <>
      <Corner side="br">
        <path d="M20 160 L 110 70 L 200 160 Q 110 182 20 160 Z" fill={a.hat} />
        {RIBS.map((x) => (
          <line key={x} x1="110" y1="72" x2={x} y2={162 + Math.abs(x - 110) * 0.05} stroke={a.hatLine} strokeWidth="1.2" />
        ))}
        <path d="M35 150 Q 110 168 185 150" stroke={a.hatLine} strokeWidth="1.5" fill="none" />
      </Corner>
      <Corner side="tl">
        {STALKS.map(([x, w]) => (
          <g key={x}>
            <rect x={x} y="-10" width={w} height="190" fill={a.bamboo} />
            {[40, 90, 140].map((y) => <rect key={y} x={x - 1} y={y} width={w + 2} height="3" fill={a.bambooDark} />)}
          </g>
        ))}
        {LEAVES.map(([x, y, rot]) => (
          <path key={`${x}-${y}`} d={LEAF} fill={a.leaf} transform={`translate(${x} ${y}) rotate(${rot})`} />
        ))}
      </Corner>
      <Particles shape="leaf" colors={palette.particles} count={9} />
    </>
  )
}
