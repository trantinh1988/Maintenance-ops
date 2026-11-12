import { Corner, Particles } from './parts'

const PETAL = 'M0 0 C -14 -20 -10 -50 0 -64 C 10 -50 14 -20 0 0 Z'

function Lotus({ x, y, s = 1, a }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      {[-56, -28, 28, 56].map((rot) => <path key={rot} d={PETAL} fill={a.lotus} transform={`rotate(${rot})`} />)}
      <path d={PETAL} fill={a.lotusDark} />
      <circle cy="-6" r="6" fill={a.core} />
    </g>
  )
}

/** 20/10: sen hồng, lá sen hai góc, cánh sen rơi. */
export default function AoDaiDecor({ palette }) {
  const a = palette.art
  return (
    <>
      <Corner side="br">
        <ellipse cx="150" cy="185" rx="90" ry="34" fill={a.leaf} />
        <path d="M150 185 L 90 175 M150 185 L 200 165 M150 185 L 120 210" stroke={a.leafDark} strokeWidth="2" />
        <line x1="110" y1="190" x2="105" y2="140" stroke={a.leafDark} strokeWidth="3" />
        <Lotus x={105} y={140} s={1.1} a={a} />
        <line x1="170" y1="180" x2="172" y2="120" stroke={a.leafDark} strokeWidth="3" />
        <Lotus x={172} y={120} s={0.75} a={a} />
      </Corner>
      <Corner side="tl">
        <ellipse cx="30" cy="20" rx="80" ry="30" fill={a.leaf} opacity="0.8" />
        <path d="M30 20 L -20 10 M30 20 L 100 10 M30 20 L 60 45" stroke={a.leafDark} strokeWidth="2" />
        <path d="M120 0 V 60" stroke={a.leafDark} strokeWidth="3" />
        <path d="M120 60 C 108 70 108 92 120 100 C 132 92 132 70 120 60 Z" fill={a.lotus} />
      </Corner>
      <Particles shape="petal" colors={palette.particles} count={10} />
    </>
  )
}
