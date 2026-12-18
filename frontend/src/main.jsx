import React from 'react'
import ReactDOM from 'react-dom/client'
import { ConfigProvider } from 'antd'
import viVN from 'antd/locale/vi_VN'
import dayjs from 'dayjs'
import 'dayjs/locale/vi'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import { buildAppTheme } from './theme'
import { initThemeMode, useThemeMode } from './utils/themeMode'
import './index.css'
import './theme/colorTwins.css'
import { setAppFavicon } from './utils/reportLogo'
import { loadCompanyInfo } from './utils/companyInfo'
import { registerServiceWorker } from './utils/webPush'
import { installInAppWindow } from './utils/inAppWindow'
import { installMobileScrollLock } from './utils/mobileScrollLock'
import { installVisualViewportFix } from './utils/visualViewportFix'
import { cleanupPersistedCache } from './utils/apiCache'
import { SCROLL_TO_ERROR } from './utils/formErrors'

// Lịch, tên tháng/thứ, "Hôm nay"… của DatePicker theo tiếng Việt
dayjs.locale('vi')

initThemeMode()
setAppFavicon()
// Tên / logo / hotline công ty (Cài đặt → Liên hệ) — đổi logo thì favicon + báo cáo tự cập nhật
loadCompanyInfo()
// Service worker chỉ phục vụ thông báo đẩy (public/sw.js), không cache trang.
registerServiceWorker()
// Điện thoại / app trên Màn hình chính: In / PDF mở màn phủ trong app có nút Quay lại
// (window.open của mọi báo cáo) — không bị kẹt ở cửa sổ mới không có nút về.
installInAppWindow()
installMobileScrollLock()
installVisualViewportFix()
cleanupPersistedCache() // H3: bỏ cache cũ / quá lớn trong localStorage

// Sáng / Tối / Hệ thống theo lựa chọn của người dùng (menu tài khoản)
function ThemedApp() {
  const { resolved } = useThemeMode()
  return (
    <ConfigProvider locale={viVN} theme={buildAppTheme(resolved)} form={{ scrollToFirstError: SCROLL_TO_ERROR }}>
      <App />
    </ConfigProvider>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ThemedApp />
    </ErrorBoundary>
  </React.StrictMode>,
)
