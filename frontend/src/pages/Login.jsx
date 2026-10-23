import { useState, useEffect } from 'react'
import { Form, Input, Button, Card, message } from 'antd'
import { UserOutlined, LockOutlined } from '@ant-design/icons'
import { useAuthStore } from '../store/authStore'
import { getDefaultRoute, isNoUiRole } from '../utils/permissions'
import { useLocation, useNavigate } from 'react-router-dom'
import { safeReturnPath } from '../utils/returnPath'
import { cancelAllPendingRequests } from '../utils/api'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { LOGIN_FORM_TITLE, LOGIN_FORM_SUBTITLE } from '../utils/pageTitle'
import { LOGO_CONFIG } from '../utils/reportLogo'

const Login = () => {
  const [loading, setLoading] = useState(false)
  const { login } = useAuthStore()
  const navigate = useNavigate()
  const location = useLocation()

  useDocumentTitle('Đăng nhập')

  useEffect(() => {
    cancelAllPendingRequests()
  }, [])

  const onFinish = async (values) => {
    setLoading(true)
    console.log('[Login] Attempting login with username:', values.username)
    
    try {
      const result = await login(values.username, values.password)
      console.log('[Login] Login result:', result)
      
      if (result.success) {
        const loggedInUser = useAuthStore.getState().user
        if (isNoUiRole(loggedInUser)) {
          useAuthStore.getState().logout()
          message.error('Tài khoản này chỉ dành cho ứng dụng di động. Vui lòng sử dụng Mobile App.', 5)
          return
        }
        message.success('Đăng nhập thành công!')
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
        <div className="login-page-logo-wrap">
          <img
            className="login-page-logo"
            src={LOGO_CONFIG.path}
            alt="Công ty Gia Bảo"
          />
        </div>

      <Card
        className="fade-in login-page-card"
        style={{
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.25)',
          borderRadius: 12,
          border: 'none',
          position: 'relative',
          zIndex: 1,
        }}
      >
        <div className="login-form-header">
          <h1 className="login-form-title">{LOGIN_FORM_TITLE}</h1>
          <p className="login-form-subtitle">{LOGIN_FORM_SUBTITLE}</p>
        </div>
        <Form
          name="login"
          onFinish={onFinish}
          autoComplete="off"
          size="large"
        >
          <Form.Item
            name="username"
            rules={[{ required: true, message: 'Vui lòng nhập tên đăng nhập!' }]}
          >
            <Input
              prefix={<UserOutlined style={{ color: '#1677ff' }} />}
              placeholder="Tên đăng nhập"
              style={{ height: 48 }}
            />
          </Form.Item>
          <Form.Item
            name="password"
            rules={[{ required: true, message: 'Vui lòng nhập mật khẩu!' }]}
          >
            <Input.Password
              prefix={<LockOutlined style={{ color: '#1677ff' }} />}
              placeholder="Mật khẩu"
              style={{ height: 48 }}
            />
          </Form.Item>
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
      </Card>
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
