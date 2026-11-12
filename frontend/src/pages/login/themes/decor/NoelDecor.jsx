import { Corner, Particles, starPoints } from './parts'

/** Giáng sinh: cây thông góc phải, quả châu treo góc trái, tuyết rơi. */
export default function NoelDecor({ palette }) {
  const a = palette.art
  const balls = [[118, 100, a.ball1], [160, 96, a.ball3], [100, 140, a.ball2], [150, 132, a.ball1], [178, 160, a.ball2], [120, 165, a.ball3]]
  const hanging = [[40, 60, a.ball1], [90, 100, a.ball2], [140, 50, a.ball3]]
  return (
    <>
      <Corner side="br">
        <g transform="translate(-24 0)">
        <rect x="128" y="168" width="22" height="32" fill={a.trunk} />
        <polygon points="139,40 84,110 194,110" fill={a.treeLight} />
        <polygon points="139,70 70,145 208,145" fill={a.tree} />
        <polygon points="139,100 58,178 220,178" fill={a.treeLight} />
        <polygon points={starPoints(139, 36, 16)} fill={a.star} />
        {balls.map(([x, y, c]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="6" fill={c} />)}
        </g>
      </Corner>
      <Corner side="tl">
        {hanging.map(([x, len, c]) => (
          <g key={x}>
            <line x1={x} y1="0" x2={x} y2={len} stroke={a.string} strokeWidth="1.5" />
            <rect x={x - 6} y={len - 2} width="12" height="8" rx="2" fill={a.star} />
            <circle cx={x} cy={len + 22} r="18" fill={c} />
          </g>
        ))}
      </Corner>
      <Particles shape="snow" colors={palette.particles} count={14} />
    </>
  )
}
