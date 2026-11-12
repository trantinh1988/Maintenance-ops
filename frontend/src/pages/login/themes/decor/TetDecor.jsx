import { Blossom, Corner, Particles } from './parts'

const BLOSSOMS = [[30, 33], [60, 36], [95, 30], [122, 46], [150, 56], [182, 70], [86, 62], [100, 94], [110, 120], [160, 22], [46, 20]]

/** Tết: cành mai góc trái, đèn lồng góc phải, cánh mai rơi. */
export default function TetDecor({ palette }) {
  const a = palette.art
  return (
    <>
      <Corner side="tl">
        <path d="M-5 30 C 50 40, 90 20, 190 70" stroke={a.branch} strokeWidth="5" fill="none" strokeLinecap="round" />
        <path d="M72 33 C 85 60, 95 80, 110 122" stroke={a.branch} strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M130 50 C 140 32, 152 22, 172 14" stroke={a.branch} strokeWidth="2.5" fill="none" strokeLinecap="round" />
        {BLOSSOMS.map(([x, y], i) => (
          <Blossom key={i} x={x} y={y} r={i % 3 === 0 ? 9 : 7} color={a.flower} core={a.flowerCore} />
        ))}
      </Corner>
      <Corner side="tr" viewBox="0 0 200 240">
        {[[62, 70], [140, 116]].map(([x, len]) => (
          <g key={x}>
            <line x1={x} y1="0" x2={x} y2={len} stroke={a.gold} strokeWidth="2" />
            <rect x={x - 12} y={len} width="24" height="8" rx="2" fill={a.gold} />
            <ellipse cx={x} cy={len + 38} rx="34" ry="30" fill={a.lantern} />
            <path
              d={`M${x} ${len + 8} Q ${x - 22} ${len + 38} ${x} ${len + 68} M${x} ${len + 8} Q ${x + 22} ${len + 38} ${x} ${len + 68}`}
              stroke={a.gold}
              strokeWidth="1.5"
              fill="none"
              opacity="0.7"
            />
            <rect x={x - 12} y={len + 66} width="24" height="8" rx="2" fill={a.gold} />
            <line x1={x} y1={len + 74} x2={x} y2={len + 104} stroke={a.gold} strokeWidth="3" strokeLinecap="round" />
          </g>
        ))}
      </Corner>
      <Particles shape="petal" colors={palette.particles} count={12} />
    </>
  )
}
