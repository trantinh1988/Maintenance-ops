import { lazy, Suspense, useState, useEffect } from 'react'
import { Form, Input, Button, Card, Checkbox, ConfigProvider, message } from 'antd'
import { UserOutlined, LockOutlined } from '@ant-design/icons'
import { useAuthStore } from '../store/authStore'
import { getDefaultRoute, isNoUiRole } from '../utils/permissions'
import { useLocation, useNavigate } from 'react-router-dom'
import { safeReturnPath } from '../utils/returnPath'
import api, { cancelAllPendingRequests } from '../utils/api'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { LOGIN_FORM_TITLE, LOGIN_FORM_SUBTITLE } from '../utils/pageTitle'
import { DEFAULT_LOGO, companyLogoUrl, useCompanyInfo } from '../utils/companyInfo'
import ForgotPasswordModal from '../components/auth/ForgotPasswordModal'
import FirstAdminSetup from '../components/auth/FirstAdminSetup'
import { primeCurrentPassword } from '../components/auth/ForcePasswordChangeModal'
import useLoginTheme from './login/themes/useLoginTheme'
import { buildLoginCardTheme } from '../theme'

// Chủ đề ngày lễ (Cài đặt → Đăng nhập): chỉ tải khi có chủ đề đang chạy — ngày thường không tốn thêm gì.
const LoginThemeLayer = lazy(() => import('./login/themes/LoginThemeLayer'))
const LoginThemeGreeting = lazy(() => import('./login/themes/LoginThemeLayer').then((m) => ({ default: m.LoginThemeGreeting })))

// Lần sau mở trang đăng nhập: giữ lựa chọn «Duy trì đăng nhập» của máy này.
const REMEMBER_PREF_KEY = 'mo_login_remember'
const readRememberPref = () => {
  try {
    return localStorage.getItem(REMEMBER_PREF_KEY) === '1'
  } catch {
    return false
  }
}

const Login = () => {
  const [loading, setLoading] = useState(false)
  const [forgotOpen, setForgotOpen] = useState(false)
  // Hệ thống chưa có admin → màn «Khởi tạo quản trị» (backend services/first_setup.py)
  const [setup, setSetup] = useState(null)
  const company = useCompanyInfo()
  const holiday = useLoginTheme()
  // Khung đăng nhập theo chủ đề ngày lễ (nền, viền trên, tiêu đề, màu nút); ngày thường theo Sáng / Tối của người dùng
  const cardTheme = holiday ? buildLoginCardTheme(holiday.decor) : null
  const { login } = useAuthStore()
  const navigate = useNavigate()
  const location = useLocation()

  useDocumentTitle('Đăng nhập')

  useEffect(() => {
    cancelAllPendingRequests()
    let alive = true
    api.get('/auth/setup/', { skipConcurrencyQueue: true })
      .then((res) => { if (alive && res?.data?.needed) setSetup(res.data) })
      .catch(() => {}) // lỗi = hiện form đăng nhập như thường
    return () => { alive = false }
  }, [])

  const onFinish = async (values) => {
    setLoading(true)
    console.log('[Login] Attempting login with username:', values.username)
    
    try {
      const remember = Boolean(values.remember)
      try {
        localStorage.setItem(REMEMBER_PREF_KEY, remember ? '1' : '0')
      } catch {
        // trình duyệt chặn lưu trữ: bỏ qua
      }
      const result = await login(values.username, values.password, remember)
      console.log('[Login] Login result:', result)
      
      if (result.success) {
        const loggedInUser = useAuthStore.getState().user
        if (isNoUiRole(loggedInUser)) {
          useAuthStore.getState().logout()
          message.error('Tài khoản này chỉ dành cho ứng dụng di động. Vui lòng sử dụng Mobile App.', 5)
          return
        }
        if (useAuthStore.getState().mustChangePassword) {
          // Mật khẩu được cấp: ProtectedRoute mở modal đặt mật khẩu mới.
          primeCurrentPassword(values.password)
        } else {
          message.success('Đăng nhập thành công!')
        }
        sessionStorage.setItem('mo:welcome-greeting', '1')
        navigate(safeReturnPath(location.state?.from) || getDefaultRoute(loggedInUser))
      } else {
        const errorMsg = result.message || 'Đăng nhập thất bại'
        console.error('[Login] Login failed:', errorMsg)
        message.error(errorMsg)
      }
    } catch (error) {
      console.error('[Login] Unexpected error:', error)
      message.error('Đã xảy ra lỗi không mong muốn. Vui lòng thử lại.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className="login-page-wrapper"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #0a1630 0%, #0f1e3c 45%, #1659c7 100%)',
        position: 'relative',
        overflow: 'hidden',
        padding: 16,
        boxSizing: 'border-box',
      }}
    >
      {/* Lưới chấm tĩnh — không animation/blur để trang đăng nhập tải nhẹ */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: 'radial-gradient(circle, rgba(255,255,255,0.08) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
          pointerEvents: 'none',
        }}
      />
      {holiday ? <Suspense fallback={null}><LoginThemeLayer theme={holiday} /></Suspense> : null}

      <div className="login-page-content" style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          position: 'relative',
          zIndex: 1,
          width: '100%',
          maxWidth: 'min(900px, calc(100vw - 32px))',
        }}
      >
        <div className="login-page-logo-wrap" style={{ '--login-logo-h': `${company.loginLogoSize}px` }}>
          <img
            className="login-page-logo"
            src={companyLogoUrl(company)}
            alt={company.name}
            onError={(event) => {
              if (!event.currentTarget.src.endsWith(DEFAULT_LOGO)) event.currentTarget.src = DEFAULT_LOGO
            }}
          />
        </div>
        {holiday ? <Suspense fallback={null}><LoginThemeGreeting theme={holiday} /></Suspense> : null}

      <ConfigProvider theme={cardTheme?.theme}>
      <Card
        className="fade-in login-page-card"
        style={{
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.25)',
          borderRadius: 12,
          border: 'none',
          position: 'relative',
          zIndex: 1,
          ...(cardTheme?.style || {}),
        }}
      >
        {setup ? (
          <FirstAdminSetup
            blockedReason={setup.blocked_reason}
            iconColor={cardTheme?.card.primary || '#1677ff'}
            onCreated={async (username, password) => {
              setSetup(null)
              if (username) {
                message.success('Đã tạo quản trị viên.')
                await onFinish({ username, password, remember: false })
              }
            }}
          />
        ) : (<>
        <div className="login-form-header">
          <h1 className="login-form-title">{LOGIN_FORM_TITLE}</h1>
          <p className="login-form-subtitle">{LOGIN_FORM_SUBTITLE}</p>
        </div>
        <Form
          name="login"
          onFinish={onFinish}
          autoComplete="off"
          size="large"
          initialValues={{ remember: readRememberPref() }}
        >
          <Form.Item
            name="username"
            rules={[{ required: true, message: 'Vui lòng nhập tên đăng nhập!' }]}
          >
            <Input
              prefix={<UserOutlined style={{ color: cardTheme?.card.primary || '#1677ff' }} />}
              placeholder="Tên đăng nhập"
              style={{ height: 48 }}
            />
          </Form.Item>
          <Form.Item
            name="password"
            rules={[{ required: true, message: 'Vui lòng nhập mật khẩu!' }]}
          >
            <Input.Password
              prefix={<LockOutlined style={{ color: cardTheme?.card.primary || '#1677ff' }} />}
              placeholder="Mật khẩu"
              style={{ height: 48 }}
            />
          </Form.Item>
          <div className="login-form-options">
            <Form.Item name="remember" valuePropName="checked" noStyle>
              <Checkbox>Duy trì đăng nhập</Checkbox>
            </Form.Item>
            <Button type="link" onClick={() => setForgotOpen(true)} style={{ padding: 0, height: 'auto' }}>
              Quên mật khẩu?
            </Button>
          </div>
          <Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={loading}
              style={{ height: 48, fontSize: 16, fontWeight: 600 }}
            >
              Đăng nhập
            </Button>
          </Form.Item>
        </Form>
        </>)}
      </Card>
      </ConfigProvider>
      <ForgotPasswordModal open={forgotOpen} onClose={() => setForgotOpen(false)} />
      </div>
      
      {/* Footer với phiên bản và thông tin triển khai */}
      <div
        style={{
          position: 'absolute',
          bottom: 20,
          left: 0,
          right: 0,
          textAlign: 'center',
          color: 'rgba(255, 255, 255, 0.8)',
          fontSize: 12,
          zIndex: 1,
        }}
      >
        <div style={{ marginBottom: 4 }}>
          Phiên bản: <strong>3.1.1</strong>
        </div>
        <div>
          Bộ phận IT Công Ty Gia Bảo triển khai hệ thống
        </div>
      </div>
    </div>
  )
}

export default Login
