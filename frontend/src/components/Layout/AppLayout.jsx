import { useState, useEffect, useMemo, useCallback } from 'react'
import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import {
  Layout,
  Menu,
  Avatar,
  Dropdown,
  Space,
  Drawer,
  Button,
  Tooltip,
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
  SearchOutlined,
  FolderOpenOutlined,
  FileTextOutlined,
  ProfileOutlined,
  CloudServerOutlined,
  SendOutlined,
  CalculatorOutlined,
  KeyOutlined,
  CheckSquareOutlined,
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
import QuickActionFAB from '../../features/quickActionFab'
import BellNotifications from './BellNotifications'
import './appLayoutMobile.css'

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
  FolderOpenOutlined: <FolderOpenOutlined />,
  FileTextOutlined: <FileTextOutlined />,
  ProfileOutlined: <ProfileOutlined />,
  CloudServerOutlined: <CloudServerOutlined />,
  SendOutlined: <SendOutlined />,
  CalculatorOutlined: <CalculatorOutlined />,
  KeyOutlined: <KeyOutlined />,
  CheckSquareOutlined: <CheckSquareOutlined />,
}

const resolveMenuIcon = (iconName) => MENU_ICON_MAP[iconName] || <AppstoreOutlined />

/** Shortcut ưu tiên trên mobile — lọc theo quyền menu thực tế */
const MOBILE_SHORTCUT_CANDIDATES = [
  { path: '/assignments/add', label: 'Bảo trì', iconName: 'CalendarOutlined' },
  { path: '/incidents', label: 'Sự cố', iconName: 'AlertOutlined' },
  { path: '/repairs', label: 'Sửa chữa', iconName: 'ToolOutlined' },
  { path: '/assignments/construction', label: 'Hạng mục nhỏ', iconName: 'ApartmentOutlined' },
  { path: '/projects', label: 'Dự án', iconName: 'ProjectOutlined' },
  { path: '/', label: 'Dashboard', iconName: 'DashboardOutlined' },
  { path: '/buildings/list', label: 'Công trình', iconName: 'HomeOutlined' },
  { path: '/reports/employee', label: 'Lịch CT', iconName: 'ScheduleOutlined' },
  { path: '/equipment', label: 'Thiết bị', iconName: 'ToolOutlined' },
]

function getOpenMenuGroups(pathname) {
  const groups = []
  if (pathname.startsWith('/maintenance') || pathname.startsWith('/buildings') || pathname.startsWith('/equipment')) {
    groups.push('/maintenance')
  }
  if (
    pathname.startsWith('/construction-mgmt') ||
    pathname.startsWith('/projects') ||
    pathname.startsWith('/assignments/construction')
  ) {
    groups.push('/construction-mgmt')
  }
  if (
    pathname.startsWith('/incidents') ||
    pathname.startsWith('/repairs') ||
    pathname.startsWith('/incidents-repairs') ||
    (pathname.startsWith('/assignments') && !pathname.startsWith('/assignments/construction'))
  ) {
    groups.push('/incidents-repairs')
  }
  if (
    pathname.startsWith('/users')
    || pathname.startsWith('/backup')
    || pathname.startsWith('/log')
    || pathname.startsWith('/system/host')
    || pathname.startsWith('/system/telegram')
  ) {
    groups.push('/users-menu')
  }
  if (pathname.startsWith('/hr') || pathname.startsWith('/reports')) {
    groups.push('/hr-menu')
  }
  if (pathname.startsWith('/materials')) {
    // leaf item — no group
  }
  if (pathname.startsWith('/resources')) {
    groups.push('/resources')
  }
  return groups
}

function getSelectedMenuKeys(pathname, search = '') {
  const keys = [pathname]
  if (pathname === '/hr' && search) {
    keys.push(`/hr${search.startsWith('?') ? search : `?${search}`}`)
  }
  if (pathname.startsWith('/buildings')) keys.push('/buildings/list', '/buildings')
  if (pathname.startsWith('/projects')) keys.push('/projects')
  if (pathname.startsWith('/construction-mgmt')) keys.push('/construction-mgmt/overview')
  if (
    pathname.startsWith('/users')
    || pathname.startsWith('/backup')
    || pathname.startsWith('/log')
    || pathname.startsWith('/system/host')
    || pathname.startsWith('/system/telegram')
  ) {
    keys.push('/users-menu')
  }
  if (
    pathname.startsWith('/incidents') ||
    pathname.startsWith('/repairs') ||
    pathname.startsWith('/incidents-repairs') ||
    (pathname.startsWith('/assignments') && !pathname.startsWith('/assignments/construction'))
  ) {
    keys.push('/incidents-repairs')
  }
  if (pathname.startsWith('/repairs')) keys.push('/repairs')
  if (pathname.startsWith('/hr')) keys.push('/hr-menu')
  if (pathname.startsWith('/resources')) keys.push('/resources')
  return keys
}

function collectLeafPaths(items, set = new Set()) {
  items.forEach((item) => {
    if (item.children?.length) collectLeafPaths(item.children, set)
    else if (item.key) set.add(item.key.split('?')[0])
  })
  return set
}

const { Header, Sider, Content } = Layout

const WELCOME_GREETING_KEY = 'mo:welcome-greeting'

const AppLayout = () => {
  const [collapsed, setCollapsed] = useState(false)
  const [openMenuKeys, setOpenMenuKeys] = useState([])
  const [mobileMenuVisible, setMobileMenuVisible] = useState(false)
  const [botSearchOpen, setBotSearchOpen] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const [profileModalOpen, setProfileModalOpen] = useState(false)
  const [showWelcomeGreeting, setShowWelcomeGreeting] = useState(
    () => sessionStorage.getItem(WELCOME_GREETING_KEY) === '1'
  )
  const navigate = useNavigate()
  const location = useLocation()
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)
  const welcomeDisplayName = user?.full_name || user?.username || 'User'
  useAutoLogout()
  useDocumentTitle()
  useAdminActivityFeed(user)
  const pageHeading = resolvePageHeading(location.pathname, location.search)

  const openIncidentModal = useCallback(() => {
    navigate('/incidents?create=1')
  }, [navigate])
  const openRepairModal = useCallback(() => {
    navigate('/repairs?create=1')
  }, [navigate])
  const openMaintenanceModal = useCallback(() => {
    navigate('/assignments/add?create=1')
  }, [navigate])

  const [siderWidth, setSiderWidth] = useState(250)
  const [siderCollapsedWidth, setSiderCollapsedWidth] = useState(80)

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

  // Auto-expand menu group theo route hiện tại (desktop + mobile)
  useEffect(() => {
    setOpenMenuKeys(getOpenMenuGroups(location.pathname))
  }, [location.pathname])

  // Ẩn dòng chào nếu animation không chạy (reduced-motion) hoặc bị gián đoạn
  useEffect(() => {
    if (!showWelcomeGreeting) return undefined
    const timer = window.setTimeout(() => {
      setShowWelcomeGreeting(false)
      sessionStorage.removeItem(WELCOME_GREETING_KEY)
    }, 12000)
    return () => window.clearTimeout(timer)
  }, [showWelcomeGreeting])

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

  const allowedLeafPaths = useMemo(() => collectLeafPaths(menuItems), [menuItems])

  const mobileShortcuts = useMemo(
    () =>
      MOBILE_SHORTCUT_CANDIDATES.filter((item) => allowedLeafPaths.has(item.path)).slice(0, 8),
    [allowedLeafPaths]
  )

  const selectedKeys = useMemo(
    () => getSelectedMenuKeys(location.pathname, location.search),
    [location.pathname, location.search]
  )

  const drawerWidth = useMemo(() => {
    if (typeof window === 'undefined') return 320
    return Math.min(320, Math.round(window.innerWidth * 0.86))
  }, [isMobile, mobileMenuVisible])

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
      sessionStorage.removeItem(WELCOME_GREETING_KEY)
      setShowWelcomeGreeting(false)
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
            selectedKeys={selectedKeys}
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

      {isMobile && (
        <Drawer
          className="app-mobile-nav-drawer"
          title={
            <div style={{ color: '#fff' }}>
              <div style={{ fontWeight: 700, fontSize: 16, lineHeight: 1.3 }}>{APP_TITLE}</div>
              <div style={{ fontSize: 12, opacity: 0.85, marginTop: 2 }}>{APP_BRAND_SHORT}</div>
            </div>
          }
          placement="left"
          onClose={() => {
            setMobileMenuVisible(false)
          }}
          open={mobileMenuVisible}
          width={drawerWidth}
          styles={{
            body: { padding: 0 },
          }}
        >
          <div className="app-mobile-nav-drawer-user">
            <Avatar
              icon={<UserOutlined />}
              style={{ background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', flexShrink: 0 }}
            />
            <div className="app-mobile-nav-drawer-user-meta">
              <div className="app-mobile-nav-drawer-user-name">
                {user?.full_name || user?.username || 'User'}
              </div>
              <div className="app-mobile-nav-drawer-user-role">
                {user?.role_name || user?.role || '—'}
              </div>
            </div>
          </div>

          <Menu
            className="app-mobile-nav-menu"
            theme="dark"
            mode="inline"
            selectedKeys={selectedKeys}
            openKeys={openMenuKeys}
            onOpenChange={setOpenMenuKeys}
            items={menuItems}
            onClick={({ key }) => {
              handleMenuClick({ key })
              setMobileMenuVisible(false)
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
                aria-label="Mở menu"
                className="app-mobile-menu-btn"
                style={{
                  fontSize: 20,
                  flexShrink: 0,
                  width: 44,
                  height: 44,
                  minWidth: 44,
                  padding: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              />
            )}
            <div
              style={{
                fontSize: isMobile ? 16 : 20,
                fontWeight: 'bold',
                background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                backgroundClip: 'text',
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {pageHeading}
            </div>
          </div>
          {showWelcomeGreeting && (
            <div
              className="app-header-welcome"
              aria-live="polite"
              aria-label={`Chào ${welcomeDisplayName} đã quay lại!`}
            >
              <span
                className="app-header-welcome-text"
                onAnimationEnd={() => {
                  setShowWelcomeGreeting(false)
                  sessionStorage.removeItem(WELCOME_GREETING_KEY)
                }}
              >
                Chào {welcomeDisplayName} đã quay lại!
              </span>
            </div>
          )}
          <Space
            size={isMobile ? 8 : 16}
            style={{
              flex: showWelcomeGreeting ? 1 : undefined,
              flexShrink: 0,
              justifyContent: 'flex-end',
              minWidth: 0,
            }}
          >
            <Space size={2} className="app-header-quick-actions" align="center">
              <Tooltip title="Tìm kiếm nhanh (Ctrl+K)" placement="bottom">
                <Button
                  type="text"
                  icon={<SearchOutlined style={{ fontSize: isMobile ? 18 : 20 }} />}
                  className="app-header-search-btn"
                  aria-label="Tìm kiếm nhanh"
                  onClick={() => setBotSearchOpen(true)}
                />
              </Tooltip>
              <BellNotifications user={user} isMobile={isMobile} />
            </Space>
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

        {isMobile && mobileShortcuts.length > 0 && (
          <div className="app-mobile-shortcuts" role="navigation" aria-label="Lối tắt nhanh">
            {mobileShortcuts.map((item) => {
              const active =
                location.pathname === item.path ||
                (item.path !== '/' && location.pathname.startsWith(item.path))
              return (
                <button
                  key={item.path}
                  type="button"
                  className={`app-mobile-shortcut-chip${active ? ' is-active' : ''}`}
                  onClick={() => navigate(item.path)}
                >
                  {resolveMenuIcon(item.iconName)}
                  <span>{item.label}</span>
                </button>
              )
            })}
          </div>
        )}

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
      <BotSearchWidget
        open={botSearchOpen}
        onOpenChange={setBotSearchOpen}
        showFab={false}
      />
      <QuickActionFAB
        openIncidentModal={openIncidentModal}
        openRepairModal={openRepairModal}
        openMaintenanceModal={openMaintenanceModal}
        visible={!botSearchOpen && !isMobile}
      />
    </Layout>
  )
}

export default AppLayout
