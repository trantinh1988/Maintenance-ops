import { lazy, Suspense } from 'react'
import { LOGIN_THEME_PALETTE } from '../../../theme'
import { getApiBaseURL } from '../../../utils/api'
import './loginTheme.css'

/**
 * Lớp nền + hình trang trí của chủ đề ngày lễ. Mỗi hình là một chunk riêng — chỉ tải hình đang dùng.
 * Khóa khớp backend services/login_theme.py DECORS.
 */
const DECOR_LOADERS = {
  tet: lazy(() => import('./decor/TetDecor')),
  hung: lazy(() => import('./decor/HungDecor')),
  flowers: lazy(() => import('./decor/FlowersDecor')),
  reunify: lazy(() => import('./decor/ReunifyDecor')),
  national: lazy(() => import('./decor/NationalDecor')),
  midautumn: lazy(() => import('./decor/MidAutumnDecor')),
  aodai: lazy(() => import('./decor/AoDaiDecor')),
  halloween: lazy(() => import('./decor/HalloweenDecor')),
  culture: lazy(() => import('./decor/CultureDecor')),
  noel: lazy(() => import('./decor/NoelDecor')),
  festive: lazy(() => import('./decor/FestiveDecor')),
}

export const paletteFor = (decor) => LOGIN_THEME_PALETTE[decor] || LOGIN_THEME_PALETTE.festive

/** URL ảnh nền: backend trả `/api/public/…` — ghép với gốc API (dev chạy API ở cổng khác). */
export function themeImageUrl(path) {
  if (!path) return null
  if (path.startsWith('blob:') || path.startsWith('data:')) return path
  return `${getApiBaseURL()}${path.replace(/^\/api/, '')}`
}

export default function LoginThemeLayer({ theme, preview = false }) {
  if (!theme) return null
  const palette = paletteFor(theme.decor)
  const Decor = DECOR_LOADERS[theme.decor] || DECOR_LOADERS.festive
  const image = themeImageUrl(theme.image_url)
  return (
    <div
      className={`login-theme-layer${preview ? ' login-theme-layer--preview' : ''}`}
      style={{ background: palette.bg }}
      aria-hidden="true"
    >
      {image ? <div className="login-theme-layer__image" style={{ backgroundImage: `url("${image}")` }} /> : null}
      <Suspense fallback={null}>
        <div className="login-decor">
          <Decor palette={palette} />
        </div>
      </Suspense>
    </div>
  )
}

export function LoginThemeGreeting({ theme }) {
  if (!theme?.greeting) return null
  return (
    <div className={`login-theme-greeting${theme.notice ? ' has-notice' : ''}`} style={{ '--login-accent': paletteFor(theme.decor).accent }}>
      {theme.greeting}
      {theme.notice ? <div className="login-theme-notice">{theme.notice}</div> : null}
    </div>
  )
}
