import { Corner, Particles } from './parts'

function Rose({ x, y, r, a }) {
  const d = [
    `M${-r * 0.15} 0`,
    `a ${r * 0.15} ${r * 0.15} 0 1 1 ${r * 0.3} 0`,
    `a ${r * 0.35} ${r * 0.35} 0 1 1 ${-r * 0.6} 0`,
    `a ${r * 0.55} ${r * 0.55} 0 1 1 ${r * 0.95} 0`,
  ].join(' ')
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={r} fill={a.rose} />
      <path d={d} fill="none" stroke={a.roseLight} strokeWidth="2" strokeLinecap="round" />
    </g>
  )
}

const STEMS = [[90, 40], [120, 75], [60, 100], [140, 30]]
const LEAVES = [[60, 20, -30], [100, 60, 20], [40, 70, 60], [130, 50, -10]]

function Bouquet({ a }) {
  return (
    <>
      {STEMS.map(([x, y]) => <line key={`${x}-${y}`} x1="0" y1="0" x2={x} y2={y} stroke={a.stem} strokeWidth="3" />)}
      {LEAVES.map(([x, y, rot]) => (
        <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="16" ry="6" fill={a.leaf} transform={`rotate(${rot} ${x} ${y})`} />
      ))}
      <Rose x={90} y={40} r={20} a={a} />
      <Rose x={120} y={75} r={17} a={a} />
      <Rose x={60} y={100} r={18} a={a} />
      <Rose x={140} y={30} r={14} a={a} />
    </>
  )
}

/** 8/3: bó hoa hồng hai góc, cánh hồng rơi. */
export default function FlowersDecor({ palette }) {
  return (
    <>
      <Corner side="tl"><Bouquet a={palette.art} /></Corner>
      <Corner side="br"><g transform="rotate(180 100 100)"><Bouquet a={palette.art} /></g></Corner>
      <Particles shape="petal" colors={palette.particles} count={12} />
    </>
  )
}
