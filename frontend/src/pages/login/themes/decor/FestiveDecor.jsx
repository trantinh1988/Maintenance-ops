import { Corner, Particles } from './parts'

const FLAGS = Array.from({ length: 16 }, (_, i) => i)

/** Lễ hội (mặc định cho chủ đề riêng): dây cờ đuôi nheo trên đầu trang, hộp quà góc phải, kim tuyến. */
export default function FestiveDecor({ palette }) {
  const a = palette.art
  return (
    <>
      <svg className="login-decor__top" viewBox="0 0 400 50" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 6 Q 200 30 400 6" stroke={a.string} strokeWidth="1.2" fill="none" />
        {FLAGS.map((i) => {
          const x = 12 + i * 24.5
          const y = 6 + Math.sin((x / 400) * Math.PI) * 12
          return <polygon key={i} points={`${x - 9},${y} ${x + 9},${y} ${x},${y + 20}`} fill={a.flags[i % a.flags.length]} />
        })}
      </svg>
      <Corner side="br">
        <rect x="90" y="110" width="90" height="70" fill={a.gift} />
        <rect x="82" y="96" width="106" height="20" fill={a.gift} />
        <rect x="128" y="96" width="14" height="84" fill={a.ribbon} />
        <path d="M135 96 C 110 70 95 86 135 96 C 175 86 160 70 135 96 Z" fill={a.ribbon} />
      </Corner>
      <Particles shape="confetti" colors={palette.particles} count={12} />
    </>
  )
}
