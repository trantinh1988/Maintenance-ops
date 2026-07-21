import { useState, useEffect, useMemo } from 'react'
import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import {
  Layout,
  Menu,
  Avatar,
  Dropdown,
  Space,
  Drawer,
  Button,
} from 'antd'
import {
  DashboardOutlined,
  HomeOutlined,
  ToolOutlined,
  SettingOutlined,
  AlertOutlined,
  UserOutlined,
  LogoutOutlined,
  CalendarOutlined,
  FileOutlined,
  HistoryOutlined,
  TeamOutlined,
  UnorderedListOutlined,
  AppstoreOutlined,
  SafetyOutlined,
  BarChartOutlined,
  UsergroupAddOutlined,
  DatabaseOutlined,
  MenuOutlined,
  ProjectOutlined,
  SolutionOutlined,
  ApartmentOutlined,
  BuildOutlined,
  IdcardOutlined,
  TrophyOutlined,
  ScheduleOutlined,
  InboxOutlined,
  FundProjectionScreenOutlined,
} from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { filterMenuItems } from '../../utils/permissions'
import { buildSidebarMenuItems } from '../../utils/navigationConfig'
import useAutoLogout from '../../hooks/useAutoLogout'
import useDocumentTitle from '../../hooks/useDocumentTitle'
import useAdminActivityFeed from '../../hooks/useAdminActivityFeed'
import { APP_TITLE, APP_BRAND_SHORT, resolvePageHeading } from '../../utils/pageTitle'
import ProfileModal from '../ProfileModal'
import BotSearchWidget from '../../features/botSearch/BotSearchWidget'
import BellNotifications from './BellNotifications'

const MENU_ICON_MAP = {
  DashboardOutlined: <DashboardOutlined />,
  ProjectOutlined: <ProjectOutlined />,
  BuildOutlined: <BuildOutlined />,
  HomeOutlined: <HomeOutlined />,
  ToolOutlined: <ToolOutlined />,
  SettingOutlined: <SettingOutlined />,
  AlertOutlined: <AlertOutlined />,
  TeamOutlined: <TeamOutlined />,
  SafetyOutlined: <SafetyOutlined />,
  BarChartOutlined: <BarChartOutlined />,
  SolutionOutlined: <SolutionOutlined />,
  IdcardOutlined: <IdcardOutlined />,
  CalendarOutlined: <CalendarOutlined />,
  TrophyOutlined: <TrophyOutlined />,
  ScheduleOutlined: <ScheduleOutlined />,
  UserOutlined: <UserOutlined />,
  DatabaseOutlined: <DatabaseOutlined />,
  HistoryOutlined: <HistoryOutlined />,
  UsergroupAddOutlined: <UsergroupAddOutlined />,
  AppstoreOutlined: <AppstoreOutlined />,
  FileOutlined: <FileOutlined />,
  UnorderedListOutlined: <UnorderedListOutlined />,
  ApartmentOutlined: <ApartmentOutlined />,
  InboxOutlined: <InboxOutlined />,
  FundProjectionScreenOutlined: <FundProjectionScreenOutlined />,
}

const resolveMenuIcon = (iconName) => MENU_ICON_MAP[iconName] || <AppstoreOutlined />

const { Header, Sider, Content } = Layout

const AppLayout = () => {
  const [collapsed, setCollapsed] = useState(false)
  const [openMenuKeys, setOpenMenuKeys] = useState([])
  const [mobileMenuVisible, setMobileMenuVisible] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const [profileModalOpen, setProfileModalOpen] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)  
  // Auto logout after 20 minutes of inactivity
  useAutoLogout()
  useDocumentTitle()
  useAdminActivityFeed(user)
  const pageHeading = resolvePageHeading(location.pathname)

  // Breakpoint: sider width theo độ phân giải (1366 / 1920 / 2K / 4K)
  const [siderWidth, setSiderWidth] = useState(250)
  const [siderCollapsedWidth, setSiderCollapsedWidth] = useState(80)

  // Detect mobile & resolution breakpoints
  useEffect(() => {
    const checkViewport = () => {
      const w = window.innerWidth
      setIsMobile(w < 768)
      if (w < 768) {
        setCollapsed(true)
        return
      }
      if (w >= 3840) {
        setSiderWidth(280)
        setSiderCollapsedWidth(88)
      } else if (w >= 2560) {
        setSiderWidth(250)
        setSiderCollapsedWidth(80)
      } else if (w <= 1400) {
        setSiderWidth(220)
        setSiderCollapsedWidth(72)
      } else {
        setSiderWidth(250)
        setSiderCollapsedWidth(80)
      }
    }
    checkViewport()
    window.addEventListener('resize', checkViewport)
    return () => window.removeEventListener('resize', checkViewport)
  }, [])

  // Auto-expand menu group matching current path on mount
  useEffect(() => {
    const path = location.pathname
    const groups = []
    if (path.startsWith('/maintenance')) groups.push('/maintenance')
    if (path.startsWith('/construction-mgmt') || path.startsWith('/projects') || path.startsWith('/assignments/construction')) {
      groups.push('/construction-mgmt')
    } else if (path.startsWith('/assignments')) {
      groups.push('/assignments')
    }
    if (
      path.startsWith('/incidents') ||
      path.startsWith('/repairs') ||
      path.startsWith('/incidents-repairs')
    ) {
      groups.push('/incidents-repairs')
    }
    if (path.startsWith('/users') || path.startsWith('/backup') || path.startsWith('/log')) groups.push('/users-menu')
    if (path.startsWith('/hr')) groups.push('/hr-menu')
    if (groups.length) setOpenMenuKeys(groups)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Menu sidebar: luôn build đủ cây (kể cả HR/Hệ thống), rồi lọc theo ma trận quyền
  const menuItems = useMemo(
    () =>
      filterMenuItems(
        buildSidebarMenuItems(undefined, {
          includeAdminOnly: true,
          resolveIcon: resolveMenuIcon,
        }),
        user
      ),
    [user]
  )

  const userMenuItems = [
    {
      key: 'profile',
      icon: <UserOutlined />,
      label: 'Thông tin cá nhân',
    },
    {
      type: 'divider',
    },
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: 'Đăng xuất',
      danger: true,
    },
  ]

  const handleMenuClick = ({ key }) => {
    if (key === 'logout') {
      logout()
      navigate('/login')
    } else if (key === 'profile') {
      setProfileModalOpen(true)
    } else if (key.startsWith('/hr?')) {
      const [path, query] = key.split('?')
      navigate(`${path}?${query}`)
    } else {
      navigate(key)
    }
  }

  const contentMarginLeft = isMobile ? 0 : (collapsed ? siderCollapsedWidth : siderWidth)

  return (
    <Layout style={{ minHeight: '100vh', background: 'transparent' }}>
      {/* Desktop Sider */}
      {!isMobile && (
        <Sider
          collapsible
          collapsed={collapsed}
          onCollapse={setCollapsed}
          theme="dark"
          width={siderWidth}
          collapsedWidth={siderCollapsedWidth}
          breakpoint="lg"
          style={{
            background: 'linear-gradient(180deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)',
            boxShadow: '4px 0 20px rgba(0,0,0,0.1)',
            position: 'fixed',
            left: 0,
            top: 0,
            bottom: 0,
            height: '100vh',
            overflowY: 'auto',
            overflowX: 'hidden',
            zIndex: 1000,
          }}
        >
        <div
          style={{
            minHeight: 64,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'white',
            fontSize: 18,
            fontWeight: 'bold',
            background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
            marginBottom: 8,
            padding: '12px 8px',
            transition: 'all 0.3s ease',
          }}
          className="fade-in"
        >
          {collapsed ? (
            <span className="pulse">{APP_BRAND_SHORT}</span>
          ) : (
            <>
              <span>{APP_TITLE}</span>
              <span 
                style={{ 
                  fontSize: 12, 
                  fontWeight: 400, 
                  marginTop: 4, 
                  opacity: 0.9,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  transition: 'all 0.3s ease',
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  window.open('https://giabaosecurity.vn', '_blank', 'noopener,noreferrer')
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.opacity = '1'
                  e.currentTarget.style.transform = 'scale(1.05)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.opacity = '0.9'
                  e.currentTarget.style.transform = 'scale(1)'
                }}
              >
                Giabaocompany
              </span>
            </>
          )}
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[
            location.pathname,
            ...(location.pathname.startsWith('/buildings') ? ['/buildings'] : []),
            ...(location.pathname.startsWith('/projects') ? ['/projects'] : []),
            ...(location.pathname.startsWith('/construction-mgmt') ? ['/construction-mgmt/overview'] : []),
            ...(location.pathname.startsWith('/users') || location.pathname.startsWith('/backup') || location.pathname.startsWith('/log') ? ['/users-menu'] : []),
            ...(
              location.pathname.startsWith('/incidents') ||
              location.pathname.startsWith('/repairs') ||
              location.pathname.startsWith('/incidents-repairs')
                ? ['/incidents-repairs']
                : []
            ),
            ...(location.pathname.startsWith('/hr') ? ['/hr-menu'] : []),
          ]}
          openKeys={openMenuKeys}
          onOpenChange={setOpenMenuKeys}
          items={menuItems}
          onClick={handleMenuClick}
          style={{
            background: 'transparent',
            border: 'none',
          }}
        />
      </Sider>
      )}

      {/* Mobile Drawer */}
      {isMobile && (
        <Drawer
          title={
            <div style={{ color: 'white', fontWeight: 'bold' }}>
              {APP_TITLE}
            </div>
          }
          placement="left"
          onClose={() => setMobileMenuVisible(false)}
          open={mobileMenuVisible}
          bodyStyle={{ padding: 0, background: 'linear-gradient(180deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)' }}
          width={280}
        >
          <Menu
            theme="dark"
            mode="inline"
            selectedKeys={[
              location.pathname,
              ...(location.pathname.startsWith('/buildings') ? ['/buildings'] : []),
              ...(location.pathname.startsWith('/projects') ? ['/projects'] : []),
              ...(location.pathname.startsWith('/construction-mgmt') ? ['/construction-mgmt/overview'] : []),
              ...(location.pathname.startsWith('/users') || location.pathname.startsWith('/backup') || location.pathname.startsWith('/log') ? ['/users-menu'] : []),
              ...(
              location.pathname.startsWith('/incidents') ||
              location.pathname.startsWith('/repairs') ||
              location.pathname.startsWith('/incidents-repairs')
                ? ['/incidents-repairs']
                : []
            ),
              ...(location.pathname.startsWith('/hr') ? ['/hr-menu'] : []),
            ]}
            openKeys={openMenuKeys}
            onOpenChange={setOpenMenuKeys}
            items={menuItems}
            onClick={({ key }) => {
              handleMenuClick({ key })
              setMobileMenuVisible(false)
            }}
            style={{
              background: 'transparent',
              border: 'none',
            }}
          />
        </Drawer>
      )}

      <Layout
        className="app-main-layout"
        style={{
          marginLeft: contentMarginLeft,
          transition: 'margin-left 0.2s',
          minHeight: '100vh',
          width: isMobile ? '100%' : `calc(100vw - ${contentMarginLeft}px)`,
          maxWidth: '100vw',
          boxSizing: 'border-box',
        }}
      >
        <Header
          style={{
            background: 'rgba(255, 255, 255, 0.95)',
            backdropFilter: 'blur(10px)',
            padding: isMobile ? '0 12px' : 'var(--layout-header-padding, 0 24px)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: isMobile ? 8 : 16,
            boxShadow: '0 4px 20px rgba(0,0,0,0.08)',
            borderBottom: '1px solid rgba(0,0,0,0.06)',
            position: 'sticky',
            top: 0,
            zIndex: 100,
            overflow: 'hidden',
          }}
          className="slide-in-right"
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: isMobile ? 8 : 16,
              flex: 1,
              minWidth: 0,
            }}
          >
            {isMobile && (
              <Button
                type="text"
                icon={<MenuOutlined />}
                onClick={() => setMobileMenuVisible(true)}
                style={{ fontSize: 18, flexShrink: 0 }}
              />
            )}
            <div 
              style={{ 
                fontSize: isMobile ? 14 : 20, 
                fontWeight: 'bold',
                background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text',
                flexShrink: 0,
              }}
            >
              {isMobile ? APP_BRAND_SHORT : pageHeading}
            </div>
            {isMobile && (
              <div 
                style={{ 
                  fontSize: 14, 
                  fontWeight: 600,
                  color: '#666',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  minWidth: 0,
                }}
              >
                {pageHeading}
              </div>
            )}
          </div>
          <Space size={isMobile ? 'small' : 'large'} style={{ flexShrink: 0 }}>
            <BellNotifications user={user} isMobile={isMobile} />
            <Dropdown
              menu={{
                items: userMenuItems,
                onClick: handleMenuClick,
              }}
              placement="bottomRight"
            >
              <Space 
                style={{ 
                  cursor: 'pointer',
                  padding: isMobile ? '2px 8px' : '4px 12px',
                  borderRadius: '20px',
                  transition: 'all 0.3s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(102, 126, 234, 0.1)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                }}
              >
                <Avatar 
                  icon={<UserOutlined />}
                  size={isMobile ? 'small' : 'default'}
                  style={{
                    background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                    transition: 'all 0.3s ease',
                  }}
                />
                {!isMobile && (
                  <span style={{ fontWeight: 500 }}>{user?.full_name || 'User'}</span>
                )}
              </Space>
            </Dropdown>
          </Space>
        </Header>
        <Content
          style={{
            background: 'rgba(255, 255, 255, 0.7)',
            backdropFilter: 'blur(10px)',
            minHeight: 'var(--layout-content-min-height, calc(100vh - 112px))',
            boxShadow: '0 8px 32px rgba(0,0,0,0.1)',
            border: '1px solid rgba(255,255,255,0.18)',
          }}
          className="app-layout-content"
        >
          <div className="responsive-content-inner">
            <Outlet />
          </div>
        </Content>
      </Layout>
      <ProfileModal open={profileModalOpen} onClose={() => setProfileModalOpen(false)} />
      <BotSearchWidget />
    </Layout>
  )
}

export default AppLayout
