import { useState, useEffect, useMemo, useCallback, Suspense, lazy } from 'react'
import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import {
  Layout,
  Menu,
  Dropdown,
  Space,
  Drawer,
  Button,
  Tooltip,
  Spin,
} from 'antd'
import {
  DashboardOutlined,
  HomeOutlined,
  ToolOutlined,
  SettingOutlined,
  AlertOutlined,
  UserOutlined,
  LogoutOutlined,
  BgColorsOutlined,
  CheckOutlined,
  DesktopOutlined,
  MoonOutlined,
  SunOutlined,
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
  ProjectOutlined,
  SolutionOutlined,
  ApartmentOutlined,
  BuildOutlined,
  IdcardOutlined,
  TrophyOutlined,
  ScheduleOutlined,
  InboxOutlined,
  FundProjectionScreenOutlined,
  FolderOpenOutlined,
  FileTextOutlined,
  ProfileOutlined,
  CloudServerOutlined,
  SendOutlined,
  CalculatorOutlined,
  FileSyncOutlined,
  KeyOutlined,
  CheckSquareOutlined,
  RobotOutlined,
  SearchOutlined,
  FieldTimeOutlined,
  CarOutlined,
  AuditOutlined,
  TableOutlined,
  GiftOutlined,
  NotificationOutlined,
  ContactsOutlined,
} from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { filterMenuItems, hasPermission } from '../../utils/permissions'
import { buildSidebarMenuItems } from '../../utils/navigationConfig'
import useAutoLogout from '../../hooks/useAutoLogout'
import useDocumentTitle from '../../hooks/useDocumentTitle'
import { resolvePageHeading } from '../../utils/pageTitle'
import { useCompanyInfo, websiteLabel } from '../../utils/companyInfo'
import ProfileModal from '../ProfileModal'
import UserAvatar from '../UserAvatar'
import { setThemeMode, useThemeMode } from '../../utils/themeMode'
import BellNotifications from './BellNotifications'
import AssistantIcon from '../../features/dataAssistant/AssistantIcon'
import QuickCreateButton from './QuickCreateButton'
import MobileBottomNav from './MobileBottomNav'
import CommandPalette from './CommandPalette'
import useNavBadges from '../../hooks/useNavBadges'
import './appLayoutMobile.css'
import { disablePush, listenPushOpen, resyncPush } from '../../utils/webPush'
import { listenInAppNavigate } from '../../utils/inAppWindow'

// Tải khi mở lần đầu; giữ mount sau đó để câu hỏi đang chạy vẫn nhận kết quả khi đóng drawer.
const AssistantDrawer = lazy(() => import('../../features/dataAssistant/AssistantDrawer'))

// Component (không phải element) — mỗi lần resolve tạo <Icon /> mới.
// Cùng một React element dùng cho cả nhóm + mục con (vd. SettingOutlined) sẽ
// bị React chỉ gắn một chỗ → mục «Cài đặt» có thể biến mất khỏi menu.
const MENU_ICON_MAP = {
  DashboardOutlined,
  ProjectOutlined,
  BuildOutlined,
  HomeOutlined,
  ToolOutlined,
  SettingOutlined,
  AlertOutlined,
  TeamOutlined,
  SafetyOutlined,
  BarChartOutlined,
  SolutionOutlined,
  IdcardOutlined,
  CalendarOutlined,
  TrophyOutlined,
  ScheduleOutlined,
  UserOutlined,
  DatabaseOutlined,
  HistoryOutlined,
  UsergroupAddOutlined,
  AppstoreOutlined,
  FileOutlined,
  UnorderedListOutlined,
  ApartmentOutlined,
  InboxOutlined,
  FundProjectionScreenOutlined,
  FolderOpenOutlined,
  FileTextOutlined,
  ProfileOutlined,
  CloudServerOutlined,
  SendOutlined,
  CalculatorOutlined,
  FileSyncOutlined,
  KeyOutlined,
  CheckSquareOutlined,
  RobotOutlined,
  FieldTimeOutlined,
  CarOutlined,
  AuditOutlined,
  TableOutlined,
  GiftOutlined,
  NotificationOutlined,
  ContactsOutlined,
}

const resolveMenuIcon = (iconName) => {
  const Icon = MENU_ICON_MAP[iconName] || AppstoreOutlined
  return <Icon />
}

function getOpenMenuGroups(pathname) {
  const groups = []
  // Hồ sơ bảo trì: Kế hoạch · Biên bản · Lịch sử (Tổng quan / Bảo hành nằm ngoài nhóm)
  if (
    pathname === '/maintenance'
    || pathname.startsWith('/maintenance/projects')
    || pathname.startsWith('/maintenance/reports')
    || pathname.startsWith('/maintenance/history')
  ) {
    groups.push('/maintenance')
  }
  if (
    pathname.startsWith('/users')
    || pathname.startsWith('/backup')
    || pathname.startsWith('/log')
    || pathname.startsWith('/system/host')
    || pathname.startsWith('/system/telegram')
    || pathname.startsWith('/system/settings')
  ) {
    groups.push('/users-menu')
  }
  if (pathname.startsWith('/hr') && !pathname.startsWith('/hr/overview')) {
    groups.push('/hr-menu')
  }
  if (pathname.startsWith('/resources')) {
    groups.push('/resources')
  }
  return groups
}

/** Gắn số (badge) vào nhãn menu — số lấy từ trang Hôm nay, xem hooks/useNavBadges */
function withMenuBadges(items, badges) {
  if (!badges || Object.keys(badges).length === 0) return items
  return items.map((item) => {
    if (item.children?.length) return { ...item, children: withMenuBadges(item.children, badges) }
    const badge = badges[item.key]
    if (!badge) return item
    return {
      ...item,
      label: (
        <span className="app-menu-label" title={badge.title}>
          <span className="app-menu-label-text">{item.label}</span>
          <span className={`app-menu-badge is-${badge.tone}`}>{badge.count > 99 ? '99+' : badge.count}</span>
        </span>
      ),
    }
  })
}

function getSelectedMenuKeys(pathname, search = '') {
  const keys = [pathname]
  if (pathname === '/hr' && search) {
    keys.push(`/hr${search.startsWith('?') ? search : `?${search}`}`)
  }
  if (pathname.startsWith('/buildings')) keys.push('/buildings/list', '/buildings')
  if (pathname.startsWith('/projects')) keys.push('/projects')
  if (pathname.startsWith('/construction-mgmt')) keys.push('/construction-mgmt/overview')
  // Chỉ chọn leaf — key nhóm (/users-menu, …) để ở openKeys, không đưa vào selectedKeys
  // (Ant Design coi selectedKeys là mục đang chọn; nhét key submenu dễ lệch highlight).
  if (pathname.startsWith('/repairs')) keys.push('/repairs')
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

/** menuKey của nhóm Hệ thống trong NAVIGATION_TREE — ghim ở đáy sidebar desktop */
const SYSTEM_MENU_KEY = '/users-menu'

const WELCOME_GREETING_KEY = 'mo:welcome-greeting'

const AppLayout = () => {
  const [collapsed, setCollapsed] = useState(false)
  const [openMenuKeys, setOpenMenuKeys] = useState([])
  const [mobileMenuVisible, setMobileMenuVisible] = useState(false)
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
  useEffect(() => {
    if (user?.id) resyncPush()
  }, [user?.id])
  useEffect(() => listenPushOpen(navigate), [navigate])
  useEffect(() => listenInAppNavigate(navigate), [navigate])
  const pageHeading = resolvePageHeading(location.pathname, location.search)
  const canUseAssistant = hasPermission(user, 'data_assistant', 'view')
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [assistantMounted, setAssistantMounted] = useState(false)
  const openAssistant = useCallback(() => {
    setAssistantMounted(true)
    setAssistantOpen(true)
  }, [])

  // Bot Search (kính lúp) đã gỡ: xóa chỉ mục cũ còn lưu trong IndexedDB của trình duyệt
  useEffect(() => {
    try {
      window.indexedDB?.deleteDatabase('mo_bot_search')
    } catch {
      // trình duyệt chặn IndexedDB — bỏ qua
    }
  }, [])

  // ?assistant=1 (từ /assistant) → mở drawer rồi bỏ tham số khỏi URL
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (params.get('assistant') !== '1') return
    params.delete('assistant')
    if (canUseAssistant) openAssistant()
    const rest = params.toString()
    navigate(`${location.pathname}${rest ? `?${rest}` : ''}`, { replace: true })
  }, [location.pathname, location.search, canUseAssistant, openAssistant, navigate])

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
  const navBadges = useNavBadges(user)
  const menuItemsWithBadges = useMemo(() => withMenuBadges(menuItems, navBadges), [menuItems, navBadges])
  // Desktop: "Hệ thống" ghim ở đáy sidebar (mở sang phải), phần còn lại cuộn trong vùng riêng
  const siderMainItems = useMemo(
    () => menuItemsWithBadges.filter((item) => item.key !== SYSTEM_MENU_KEY),
    [menuItemsWithBadges]
  )
  const siderPinnedItems = useMemo(
    () => menuItemsWithBadges.filter((item) => item.key === SYSTEM_MENU_KEY),
    [menuItemsWithBadges]
  )

  // Ô tìm nhanh: Ctrl+K / ⌘K ở mọi trang
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [assistantSeed, setAssistantSeed] = useState(null)
  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const askAssistant = useCallback((text) => {
    setAssistantSeed({ text, at: Date.now() })
    openAssistant()
  }, [openAssistant])

  const selectedKeys = useMemo(
    () => getSelectedMenuKeys(location.pathname, location.search),
    [location.pathname, location.search]
  )

  const drawerWidth = useMemo(() => {
    if (typeof window === 'undefined') return 320
    return Math.min(320, Math.round(window.innerWidth * 0.86))
  }, [isMobile, mobileMenuVisible])

  const { mode: themeMode } = useThemeMode()
  // Đầu menu: tên ứng dụng, tên viết tắt, website — Cài đặt → Liên hệ
  const company = useCompanyInfo()
  const siteLabel = websiteLabel(company)
  const themeItem = (mode, icon, text) => ({
    key: `theme:${mode}`,
    icon,
    label: (
      <span className="app-theme-option">
        {text}
        {themeMode === mode ? <CheckOutlined className="app-theme-option__check" /> : null}
      </span>
    ),
  })

  const userMenuItems = [
    {
      key: 'profile',
      icon: <UserOutlined />,
      label: 'Thông tin cá nhân',
    },
    {
      key: 'theme',
      icon: <BgColorsOutlined />,
      label: 'Giao diện',
      children: [
        themeItem('light', <SunOutlined />, 'Sáng'),
        themeItem('dark', <MoonOutlined />, 'Tối'),
        themeItem('system', <DesktopOutlined />, 'Theo hệ thống'),
      ],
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
    if (key.startsWith('theme:')) {
      setThemeMode(key.slice('theme:'.length))
    } else if (key === 'logout') {
      sessionStorage.removeItem(WELCOME_GREETING_KEY)
      setShowWelcomeGreeting(false)
      // Đăng xuất tay = thiết bị này thôi nhận thông báo đẩy của người này (tự đăng xuất do
      // không thao tác thì vẫn nhận — đó là lúc thông báo có ích nhất).
      const pushOff = Promise.race([disablePush(), new Promise((resolve) => setTimeout(resolve, 3000))])
      pushOff.catch(() => {}).finally(() => {
        logout()
        navigate('/login')
      })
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
    <Layout
      style={{ minHeight: '100vh', background: 'transparent' }}
      className={isMobile ? 'app-has-bottom-nav' : undefined}
    >
      {!isMobile && (
        <Sider
          collapsible
          collapsed={collapsed}
          onCollapse={setCollapsed}
          theme="dark"
          width={siderWidth}
          collapsedWidth={siderCollapsedWidth}
          breakpoint="lg"
          className="app-sider"
          style={{
            position: 'fixed',
            left: 0,
            top: 0,
            bottom: 0,
            height: '100vh',
            overflow: 'hidden',
            zIndex: 1000,
          }}
        >
          <div className="app-sider-brand">
            {collapsed ? (
              <span className="app-sider-brand-short">{company.appShort}</span>
            ) : (
              <>
                <span className="app-sider-brand-title">{company.appTitle}</span>
                {siteLabel ? (
                  <a
                    className="app-sider-brand-link"
                    href={company.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {siteLabel}
                  </a>
                ) : null}
              </>
            )}
          </div>
          {/* Menu cuộn trong vùng riêng: trước đây cả sidebar cuộn và mục cuối nằm dưới nút thu gọn (bị che) */}
          <div className="app-sider-scroll">
            <Menu
              theme="dark"
              mode="inline"
              selectedKeys={selectedKeys}
              openKeys={openMenuKeys}
              onOpenChange={setOpenMenuKeys}
              items={siderMainItems}
              onClick={handleMenuClick}
              className="app-sider-menu"
            />
          </div>
          {siderPinnedItems.length > 0 && (
            <div className="app-sider-pinned">
              <Menu
                theme="dark"
                mode="vertical"
                selectedKeys={selectedKeys}
                items={siderPinnedItems}
                onClick={handleMenuClick}
                className="app-sider-menu"
                triggerSubMenuAction="click"
              />
            </div>
          )}
        </Sider>
      )}

      {isMobile && (
        <Drawer
          className="app-mobile-nav-drawer"
          title={
            <div style={{ color: '#fff' }}>
              <div style={{ fontWeight: 700, fontSize: 16, lineHeight: 1.3 }}>{company.appTitle}</div>
              <div style={{ fontSize: 12, opacity: 0.85, marginTop: 2 }}>{siteLabel || company.appShort}</div>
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
            <UserAvatar
              user={user}
              className="app-user-avatar"
              style={{ flexShrink: 0 }}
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
            items={menuItemsWithBadges}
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
            padding: isMobile ? '0 12px' : 'var(--layout-header-padding, 0 24px)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: isMobile ? 8 : 16,
            position: 'sticky',
            top: 0,
            zIndex: 100,
            overflow: 'hidden',
          }}
          className="app-header"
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
            <h1 className="app-header-title">{pageHeading}</h1>
            {!isMobile && (
              <button
                type="button"
                className="app-header-search"
                onClick={() => setPaletteOpen(true)}
                aria-label="Tìm nhanh (Ctrl+K)"
              >
                <SearchOutlined />
                <span className="app-header-search-text">Tìm mã phiếu, công trình, nhân viên…</span>
                <kbd>Ctrl K</kbd>
              </button>
            )}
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
            {!isMobile && <QuickCreateButton user={user} isMobile={false} resolveIcon={resolveMenuIcon} />}
            <Space size={2} className="app-header-quick-actions" align="center">
              {isMobile && (
                <Button
                  type="text"
                  icon={<SearchOutlined style={{ fontSize: 20 }} />}
                  aria-label="Tìm nhanh"
                  onClick={() => setPaletteOpen(true)}
                />
              )}
              {canUseAssistant && (
                <Tooltip title="Trợ lý tra cứu — hỏi số liệu bằng tiếng Việt" placement="bottom">
                  <Button
                    type="text"
                    icon={<AssistantIcon style={{ fontSize: isMobile ? 20 : 22 }} />}
                    className="app-header-assistant-btn"
                    aria-label="Trợ lý tra cứu"
                    onClick={openAssistant}
                  />
                </Tooltip>
              )}
              <BellNotifications user={user} isMobile={isMobile} />
            </Space>
            <Dropdown
              menu={{
                items: userMenuItems,
                onClick: handleMenuClick,
              }}
              placement="bottomRight"
            >
              <Space className="app-header-user">
                <UserAvatar
                  user={user}
                  size={isMobile ? 'small' : 'default'}
                  className="app-user-avatar"
                />
                {!isMobile && (
                  <span className="app-header-user-name">{user?.full_name || 'User'}</span>
                )}
              </Space>
            </Dropdown>
          </Space>
        </Header>

        <Content
          style={{ minHeight: 'var(--layout-content-min-height, calc(100vh - 112px))' }}
          className="app-layout-content"
        >
          <div className="responsive-content-inner">
            <Suspense
              fallback={
                <div className="app-page-loader">
                  <Spin size="large" />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </div>
        </Content>
      </Layout>
      {isMobile && (
        <MobileBottomNav
          user={user}
          allowedPaths={allowedLeafPaths}
          badges={navBadges}
          resolveIcon={resolveMenuIcon}
          onOpenMenu={() => setMobileMenuVisible(true)}
          onOpenSearch={() => setPaletteOpen(true)}
        />
      )}
      <ProfileModal open={profileModalOpen} onClose={() => setProfileModalOpen(false)} />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        user={user}
        allowedPaths={allowedLeafPaths}
        resolveIcon={resolveMenuIcon}
        onAskAssistant={canUseAssistant ? askAssistant : null}
      />
      {canUseAssistant && assistantMounted && (
        <Suspense fallback={null}>
          <AssistantDrawer
            open={assistantOpen}
            onClose={() => setAssistantOpen(false)}
            isMobile={isMobile}
            draftSeed={assistantSeed}
          />
        </Suspense>
      )}
    </Layout>
  )
}

export default AppLayout
