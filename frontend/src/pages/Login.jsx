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
        background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
        position: 'relative',
        overflow: 'hidden',
        padding: 16,
        boxSizing: 'border-box',
      }}
    >
      {/* Animated background elements */}
      <div
        style={{
          position: 'absolute',
          top: '-50%',
          left: '-50%',
          width: '200%',
          height: '200%',
          background: 'radial-gradient(circle, rgba(255,255,255,0.1) 1px, transparent 1px)',
          backgroundSize: '50px 50px',
          animation: 'float 20s linear infinite',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: '20%',
          right: '10%',
          width: 300,
          height: 300,
          background: 'rgba(255, 255, 255, 0.1)',
          borderRadius: '50%',
          filter: 'blur(60px)',
          animation: 'float 8s ease-in-out infinite',
        }}
      />
      <div
        style={{
          position: 'absolute',
          bottom: '10%',
          left: '10%',
          width: 200,
          height: 200,
          background: 'rgba(255, 255, 255, 0.1)',
          borderRadius: '50%',
          filter: 'blur(40px)',
          animation: 'float 6s ease-in-out infinite',
          animationDelay: '1s',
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
        className="fade-in glass login-page-card"
        style={{
          boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
          borderRadius: 20,
          border: '1px solid rgba(255,255,255,0.18)',
          position: 'relative',
          zIndex: 1,
          transition: 'all 0.3s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.transform = 'translateY(-4px)'
          e.currentTarget.style.boxShadow = '0 24px 80px rgba(0,0,0,0.4)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'translateY(0)'
          e.currentTarget.style.boxShadow = '0 20px 60px rgba(0,0,0,0.3)'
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
              prefix={<UserOutlined style={{ color: '#667eea' }} />}
              placeholder="Tên đăng nhập"
              style={{
                height: 48,
                borderRadius: 8,
                transition: 'all 0.3s ease',
              }}
              onFocus={(e) => {
                e.target.style.borderColor = '#667eea'
                e.target.style.boxShadow = '0 0 0 2px rgba(102, 126, 234, 0.2)'
              }}
              onBlur={(e) => {
                e.target.style.borderColor = '#d9d9d9'
                e.target.style.boxShadow = 'none'
              }}
            />
          </Form.Item>
          <Form.Item
            name="password"
            rules={[{ required: true, message: 'Vui lòng nhập mật khẩu!' }]}
          >
            <Input.Password
              prefix={<LockOutlined style={{ color: '#667eea' }} />}
              placeholder="Mật khẩu"
              style={{
                height: 48,
                borderRadius: 8,
                transition: 'all 0.3s ease',
              }}
              onFocus={(e) => {
                e.target.style.borderColor = '#667eea'
                e.target.style.boxShadow = '0 0 0 2px rgba(102, 126, 234, 0.2)'
              }}
              onBlur={(e) => {
                e.target.style.borderColor = '#d9d9d9'
                e.target.style.boxShadow = 'none'
              }}
            />
          </Form.Item>
          <Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={loading}
              className="btn-ripple"
              style={{
                height: 48,
                background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                border: 'none',
                borderRadius: 8,
                fontSize: 16,
                fontWeight: 600,
                boxShadow: '0 4px 12px rgba(102, 126, 234, 0.4)',
                transition: 'all 0.3s ease',
              }}
              onMouseEnter={(e) => {
                if (!loading) {
                  e.currentTarget.style.transform = 'translateY(-2px)'
                  e.currentTarget.style.boxShadow = '0 6px 20px rgba(102, 126, 234, 0.6)'
                }
              }}
              onMouseLeave={(e) => {
                if (!loading) {
                  e.currentTarget.style.transform = 'translateY(0)'
                  e.currentTarget.style.boxShadow = '0 4px 12px rgba(102, 126, 234, 0.4)'
                }
              }}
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
