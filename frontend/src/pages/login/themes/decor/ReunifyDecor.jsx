import { Corner, Flag, Particles } from './parts'

/** 30/4 – 1/5: cờ đỏ sao vàng góc trái, bồ câu hòa bình góc phải, kim tuyến rơi. */
export default function ReunifyDecor({ palette }) {
  const a = palette.art
  return (
    <>
      <Corner side="tl"><Flag x={28} y={24} w={130} palette={a} /></Corner>
      <Corner side="br">
        <g transform="translate(45 95)">
          <path d="M0 40 L -25 30 L -18 48 L -28 60 L 10 55 Z" fill={a.dove} />
          <path d="M0 40 Q 40 10 90 30 Q 110 38 120 30 Q 112 50 90 52 Q 60 70 20 60 Z" fill={a.dove} />
          <path d="M40 35 Q 50 -20 110 -12 Q 80 10 70 40 Z" fill={a.doveShade} />
          <circle cx="112" cy="30" r="9" fill={a.dove} />
          <path d="M120 28 l11 4 -11 4 z" fill={a.star} />
        </g>
      </Corner>
      <Particles shape="confetti" colors={palette.particles} count={12} />
    </>
  )
}
