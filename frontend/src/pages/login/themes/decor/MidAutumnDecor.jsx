import { Corner, Particles, starPoints } from './parts'

/** Trung thu: trăng rằm góc phải, đèn ông sao + đèn lồng góc trái dưới. */
export default function MidAutumnDecor({ palette }) {
  const a = palette.art
  return (
    <>
      <Corner side="tr">
        <circle cx="120" cy="80" r="78" fill={a.halo} opacity="0.12" />
        <circle cx="120" cy="80" r="56" fill={a.moon} />
        <circle cx="100" cy="66" r="9" fill={a.halo} opacity="0.5" />
        <circle cx="138" cy="96" r="12" fill={a.halo} opacity="0.4" />
        <circle cx="132" cy="58" r="5" fill={a.halo} opacity="0.5" />
      </Corner>
      <Corner side="bl">
        <line x1="20" y1="200" x2="95" y2="95" stroke={a.string} strokeWidth="3" strokeLinecap="round" />
        <polygon points={starPoints(95, 80, 46)} fill={a.lantern} />
        <polygon points={starPoints(95, 80, 24)} fill={a.lanternLight} opacity="0.8" />
        <path d="M80 118 l-6 26 M95 122 v28 M110 118 l6 26" stroke={a.lantern} strokeWidth="3" strokeLinecap="round" />
        <line x1="160" y1="200" x2="160" y2="150" stroke={a.string} strokeWidth="2" />
        <ellipse cx="160" cy="130" rx="22" ry="20" fill={a.lantern} />
        <ellipse cx="160" cy="130" rx="10" ry="18" fill={a.lanternLight} opacity="0.6" />
      </Corner>
      <Particles shape="star" colors={palette.particles} count={8} />
    </>
  )
}
