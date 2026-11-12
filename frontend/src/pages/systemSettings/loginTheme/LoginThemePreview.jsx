import LoginThemeLayer, { LoginThemeGreeting } from '../../login/themes/LoginThemeLayer'
import { companyLogoUrl, DEFAULT_LOGO, useCompanyInfo } from '../../../utils/companyInfo'
import { buildLoginCardTheme } from '../../../theme'
import './loginThemeSettings.css'

/** Khung xem trước trang Đăng nhập (thu nhỏ) với một chủ đề; theme = null → giao diện thường. */
export default function LoginThemePreview({ theme }) {
  const company = useCompanyInfo()
  // Khung đăng nhập thu nhỏ cùng kiểu với trang thật (buildLoginCardTheme)
  const card = theme ? buildLoginCardTheme(theme.decor).card : null
  const cardStyle = card ? {
    background: card.bg,
    borderTop: `3px solid ${card.top}`,
    '--preview-bar': card.mode === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.08)',
    '--preview-title': card.title,
    '--preview-primary': card.primary,
  } : undefined
  return (
    <div className={`login-theme-preview${theme ? '' : ' login-theme-preview--plain'}`}>
      {theme ? <LoginThemeLayer key={`${theme.decor}-${theme.image_url || ''}`} theme={theme} preview /> : null}
      <div className="login-theme-preview__content">
        <img
          className="login-theme-preview__logo"
          src={companyLogoUrl(company)}
          alt=""
          onError={(event) => {
            if (!event.currentTarget.src.endsWith(DEFAULT_LOGO)) event.currentTarget.src = DEFAULT_LOGO
          }}
        />
        <LoginThemeGreeting theme={theme} />
        <div className="login-theme-preview__card" style={cardStyle}>
          <span className="login-theme-preview__bar login-theme-preview__bar--title" />
          <span className="login-theme-preview__bar" />
          <span className="login-theme-preview__bar" />
          <span className="login-theme-preview__bar login-theme-preview__bar--button" />
        </div>
      </div>
    </div>
  )
}
