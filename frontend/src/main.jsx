import React from 'react'
import ReactDOM from 'react-dom/client'
import { ConfigProvider } from 'antd'
import viVN from 'antd/locale/vi_VN'
import dayjs from 'dayjs'
import 'dayjs/locale/vi'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import { appTheme } from './theme'
import './index.css'
import { setAppFavicon } from './utils/reportLogo'
import { registerServiceWorker } from './utils/webPush'

// Lịch, tên tháng/thứ, "Hôm nay"… của DatePicker theo tiếng Việt
dayjs.locale('vi')

setAppFavicon()
// Service worker chỉ phục vụ thông báo đẩy (public/sw.js), không cache trang.
registerServiceWorker()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ConfigProvider locale={viVN} theme={appTheme}>
        <App />
      </ConfigProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
