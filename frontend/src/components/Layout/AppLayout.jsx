import { useState, useEffect, useRef, useMemo } from 'react'
import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import {
  Layout,
  Menu,
  Avatar,
  Dropdown,
  Badge,
  Space,
  List,
  Divider,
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
  BellOutlined,
  CalendarOutlined,
  FileOutlined,
  HistoryOutlined,
  TeamOutlined,
  PlusOutlined,
  UnorderedListOutlined,
  AppstoreOutlined,
  MonitorOutlined,
  SafetyOutlined,
  BarChartOutlined,
  ClockCircleOutlined,
  UsergroupAddOutlined,
  DatabaseOutlined,
  ExclamationCircleOutlined,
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
import {
  filterMenuItems,
  isProjectManagerRole,
  isWarehouseKeeperRole,
} from '../../utils/permissions'
import { buildSidebarMenuItems } from '../../utils/navigationConfig'
import api, { getResponseData } from '../../utils/api'
import { fetchDashboardSummary, getStoredOperatingYear, peekDashboardSummaryCache } from '../../utils/apiCache'
import { setVisibleInterval } from '../../utils/visibilityPoll'
import {
  NOTIFICATION_INCIDENT_PARAMS,
  NOTIFICATION_REPAIR_PARAMS,
  computeBackoffUntilMs,
  shouldSkipFetchDueToBackoff,
  parsePaginatedList,
} from '../../utils/incidentRepairQuery'
import dayjs from 'dayjs'
import useAutoLogout from '../../hooks/useAutoLogout'
import useDocumentTitle from '../../hooks/useDocumentTitle'
import useAdminActivityFeed from '../../hooks/useAdminActivityFeed'
import { APP_TITLE, APP_BRAND_SHORT, resolvePageHeading } from '../../utils/pageTitle'
import ProfileModal from '../ProfileModal'
import BotSearchWidget from '../../features/botSearch/BotSearchWidget'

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
  const [overdueCount, setOverdueCount] = useState(0)
  const [overdueItems, setOverdueItems] = useState([])
  const [materialsOverdueCount, setMaterialsOverdueCount] = useState(0)
  const [materialsOverdueItems, setMaterialsOverdueItems] = useState([])
  const [openIncidents, setOpenIncidents] = useState([])
  const [recentRepairs, setRecentRepairs] = useState([])
  const [newAssignedProjects, setNewAssignedProjects] = useState([])
  const [newAssignedConstructionWorks, setNewAssignedConstructionWorks] = useState([])
  const [notificationLoading, setNotificationLoading] = useState(false)
  const [unreadIncidentsCount, setUnreadIncidentsCount] = useState(0)
  const [unreadRepairsCount, setUnreadRepairsCount] = useState(0)
  const [unreadProjectsCount, setUnreadProjectsCount] = useState(0)
  const [unreadConstructionWorksCount, setUnreadConstructionWorksCount] = useState(0)
  const soundArmedRef = useRef(false)
  const notificationsFetchingRef = useRef(false)
  const notificationsBackoffUntilRef = useRef(0)
  // Ref để tránh ghi đè overdue count khi fetch mới đang chạy
  const overdueLoadedRef = useRef(false)
  const isWarehouseKeeper = isWarehouseKeeperRole(user)
  const isProjectManager = isProjectManagerRole(user)

  const LAST_SEEN_INCIDENT_TS_KEY = 'mo_last_seen_incident_ts'
  const LAST_SEEN_REPAIR_TS_KEY = 'mo_last_seen_repair_ts'
  const LAST_SEEN_PROJECT_TS_KEY = 'mo_last_seen_project_ts'
  const LAST_SEEN_CONSTRUCTION_TS_KEY = 'mo_last_seen_construction_ts'

  const itemCreatedTs = (obj) => {
    const created = obj?.created_at ? dayjs(obj.created_at) : null
    if (created && created.isValid()) return created.valueOf()
    return 0
  }

  const safeReadLastSeen = (key) => {
    try {
      const v = Number(localStorage.getItem(key))
      return Number.isFinite(v) ? v : 0
    } catch {
      return 0
    }
  }

  const safeWriteLastSeen = (key, value) => {
    try {
      localStorage.setItem(key, String(value || 0))
    } catch {
      // ignore
    }
  }

  const tryBeep = () => {
    // Trình duyệt thường chặn âm thanh trước khi có tương tác người dùng
    if (!soundArmedRef.current) return
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext
      if (!AudioContext) return
      const ctx = new AudioContext()
      const oscillator = ctx.createOscillator()
      const gain = ctx.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.value = 880
      // Âm lượng lớn hơn khi có sự cố / thông báo mới (0.25 thay vì 0.06)
      gain.gain.value = 0.25
      oscillator.connect(gain)
      gain.connect(ctx.destination)
      oscillator.start()
      oscillator.stop(ctx.currentTime + 0.22)
      oscillator.onended = () => {
        try {
          ctx.close()
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }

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

  // Arm sound after first user interaction
  useEffect(() => {
    const arm = () => {
      soundArmedRef.current = true
    }
    window.addEventListener('pointerdown', arm, { once: true })
    return () => window.removeEventListener('pointerdown', arm)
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

  // Fetch notification — trì hoãn lần đầu; PM poll 60s, còn lại 5 phút (chỉ khi tab hiển thị)
  useEffect(() => {
    if (!user) return undefined
    const isPm = isProjectManagerRole(user)
    const initialDelay = setTimeout(() => {
      fetchNotifications()
    }, isWarehouseKeeperRole(user) ? 800 : isPm ? 1500 : 4000)
    const clearPoll = setVisibleInterval(() => {
      if (!notificationsFetchingRef.current) fetchNotifications()
    }, isPm ? 60 * 1000 : 5 * 60 * 1000)

    const onVisible = () => {
      if (document.visibilityState === 'visible' && !notificationsFetchingRef.current) {
        fetchNotifications()
      }
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      clearTimeout(initialDelay)
      clearPoll()
      document.removeEventListener('visibilitychange', onVisible)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poll theo user.role; fetchNotifications đọc user mới nhất mỗi lần gọi từ interval sau remount effect
  }, [user?.role, user?.id])

  const fetchAssignmentNotifications = async () => {
    let lastSeenProjectTs = safeReadLastSeen(LAST_SEEN_PROJECT_TS_KEY)
    let lastSeenConstructionTs = safeReadLastSeen(LAST_SEEN_CONSTRUCTION_TS_KEY)

    // Lần đầu: mốc "đã xem" = hiện tại để không đổ toàn bộ dữ liệu cũ vào chuông
    if (!lastSeenProjectTs && !lastSeenConstructionTs) {
      const now = Date.now()
      safeWriteLastSeen(LAST_SEEN_PROJECT_TS_KEY, now)
      safeWriteLastSeen(LAST_SEEN_CONSTRUCTION_TS_KEY, now)
      setUnreadProjectsCount(0)
      setUnreadConstructionWorksCount(0)
      setNewAssignedProjects([])
      setNewAssignedConstructionWorks([])
      return
    }

    // Trừ 3s buffer tránh lệch giờ client/server làm miss bản ghi vừa tạo
    const projectAfter = new Date(Math.max(0, (lastSeenProjectTs || 0) - 3000)).toISOString()
    const workAfter = new Date(Math.max(0, (lastSeenConstructionTs || 0) - 3000)).toISOString()
    let projects = []
    let works = []

    try {
      const projectsRes = await api.get('/projects/', {
        params: { page_size: 20, created_after: projectAfter },
        timeout: 20000,
      })
      projects = parsePaginatedList(projectsRes).results
    } catch (err) {
      const backoff = computeBackoffUntilMs(err)
      if (backoff) notificationsBackoffUntilRef.current = backoff
    }

    try {
      const worksRes = await api.get('/construction-works/', {
        params: {
          page_size: 20,
          leader: user.id,
          created_after: workAfter,
        },
        timeout: 20000,
      })
      works = parsePaginatedList(worksRes).results
    } catch (err) {
      const backoff = computeBackoffUntilMs(err)
      if (backoff) {
        notificationsBackoffUntilRef.current = Math.max(
          notificationsBackoffUntilRef.current,
          backoff,
        )
      }
    }

    // Backend đã scope theo phụ trách; chỉ hiện mục mới hơn mốc đã xem.
    // Dự án: bỏ qua bản ghi tự mình tạo (chỉ báo khi vai trò khác giao).
    const unreadProjects = projects.filter((p) => {
      const ts = itemCreatedTs(p)
      if (!ts || ts <= lastSeenProjectTs) return false
      const createdBy = p.created_by_id ?? p.created_by
      if (createdBy != null && Number(createdBy) === Number(user.id)) return false
      return true
    })
    const unreadWorks = works.filter((w) => {
      const ts = itemCreatedTs(w)
      return Boolean(ts && ts > lastSeenConstructionTs)
    })

    const prevUnreadTotal = unreadProjectsCount + unreadConstructionWorksCount
    const nextUnreadTotal = unreadProjects.length + unreadWorks.length
    if (nextUnreadTotal > prevUnreadTotal) tryBeep()

    setUnreadProjectsCount(unreadProjects.length)
    setUnreadConstructionWorksCount(unreadWorks.length)
    setNewAssignedProjects(unreadProjects.slice(0, 5))
    setNewAssignedConstructionWorks(unreadWorks.slice(0, 5))
  }

  const fetchNotifications = async () => {
    if (notificationsFetchingRef.current) return
    if (shouldSkipFetchDueToBackoff(notificationsBackoffUntilRef.current)) return
    notificationsFetchingRef.current = true

    // Quản lý dự án: chỉ thông báo dự án / hạng mục nhỏ mới được giao phụ trách
    if (isProjectManagerRole(user)) {
      try {
        setNotificationLoading(true)
        await fetchAssignmentNotifications()
        setUnreadIncidentsCount(0)
        setUnreadRepairsCount(0)
        setOpenIncidents([])
        setRecentRepairs([])
        setOverdueCount(0)
        setOverdueItems([])
        setMaterialsOverdueCount(0)
        setMaterialsOverdueItems([])
      } catch (error) {
        const backoff = computeBackoffUntilMs(error)
        if (backoff) notificationsBackoffUntilRef.current = backoff
        setUnreadProjectsCount(0)
        setUnreadConstructionWorksCount(0)
        setNewAssignedProjects([])
        setNewAssignedConstructionWorks([])
      } finally {
        setNotificationLoading(false)
        notificationsFetchingRef.current = false
      }
      return
    }

    // Thủ kho: chỉ thông báo vật tư quá hạn (không gọi incidents/repairs/dashboard)
    if (isWarehouseKeeperRole(user)) {
      try {
        setNotificationLoading(true)
        const res = await api.get('/equipment-movements/overdue/', {
          params: { page_size: 20 },
          timeout: 20000,
        })
        const data = getResponseData(res)
        const rows = Array.isArray(data) ? data : data?.results || []
        const count = typeof res.data?.count === 'number' ? res.data.count : rows.length
        setMaterialsOverdueItems(rows.slice(0, 5))
        setMaterialsOverdueCount(count)
        setUnreadIncidentsCount(0)
        setUnreadRepairsCount(0)
        setOpenIncidents([])
        setRecentRepairs([])
        setOverdueCount(0)
        setOverdueItems([])
      } catch (error) {
        const backoff = computeBackoffUntilMs(error)
        if (backoff) notificationsBackoffUntilRef.current = backoff
        setMaterialsOverdueItems([])
        setMaterialsOverdueCount(0)
      } finally {
        setNotificationLoading(false)
        notificationsFetchingRef.current = false
      }
      return
    }

    // ─── Phần 1: Incidents + Repairs (chỉ 20 bản ghi/trang — badge/thông báo) ─
    try {
      setNotificationLoading(true)
      const lastSeenIncidentTs = safeReadLastSeen(LAST_SEEN_INCIDENT_TS_KEY)
      const lastSeenRepairTs = safeReadLastSeen(LAST_SEEN_REPAIR_TS_KEY)

      // Tuần tự thay vì Promise.all — giảm tải worker Gunicorn
      let incidents = []
      let repairs = []
      try {
        const incidentsRes = await api.get('/incidents', {
          params: NOTIFICATION_INCIDENT_PARAMS,
          timeout: 20000,
        })
        incidents = parsePaginatedList(incidentsRes).results
      } catch (err) {
        const backoff = computeBackoffUntilMs(err)
        if (backoff) notificationsBackoffUntilRef.current = backoff
      }
      try {
        const repairsRes = await api.get('/repairs', {
          params: NOTIFICATION_REPAIR_PARAMS,
          timeout: 20000,
        })
        repairs = parsePaginatedList(repairsRes).results
      } catch (err) {
        const backoff = computeBackoffUntilMs(err)
        if (backoff) notificationsBackoffUntilRef.current = Math.max(
          notificationsBackoffUntilRef.current,
          backoff,
        )
      }

      const incidentTs = (obj) => {
        const created = obj?.created_at ? dayjs(obj.created_at) : null
        if (created && created.isValid()) return created.valueOf()
        const reported = obj?.reported_at ? dayjs(obj.reported_at) : null
        if (reported && reported.isValid()) return reported.valueOf()
        return 0
      }
      const repairTs = (obj) => {
        const created = obj?.created_at ? dayjs(obj.created_at) : null
        if (created && created.isValid()) return created.valueOf()
        const receive = obj?.receive_date ? dayjs(obj.receive_date) : null
        if (receive && receive.isValid()) return receive.valueOf()
        return 0
      }
      const unreadIncidents = incidents.filter((it) => incidentTs(it) > lastSeenIncidentTs)
      const unreadRepairs = repairs.filter((it) => repairTs(it) > lastSeenRepairTs)
      const newUnreadIncidents = unreadIncidents.length
      const newUnreadRepairs = unreadRepairs.length
      const prevUnreadTotal = unreadIncidentsCount + unreadRepairsCount
      const nextUnreadTotal = newUnreadIncidents + newUnreadRepairs
      if (nextUnreadTotal > prevUnreadTotal) tryBeep()
      setUnreadIncidentsCount(newUnreadIncidents)
      setUnreadRepairsCount(newUnreadRepairs)
      setOpenIncidents(unreadIncidents.slice(0, 5))
      setRecentRepairs(unreadRepairs.slice(0, 5))
    } catch (error) {
      const status = error?.response?.status
      const isTimeoutOrServerError = status === 504 || status === 502 || status === 503 || error?.code === 'ECONNABORTED'
      if (isTimeoutOrServerError) {
        if (process.env.NODE_ENV === 'development') {
          console.warn('Notifications: request timeout or server error (', status || error?.code, ')')
        }
      } else {
        console.error('Error fetching notifications:', error?.response?.data || error?.message || error)
      }
      setOpenIncidents([])
      setRecentRepairs([])
      setUnreadIncidentsCount(0)
      setUnreadRepairsCount(0)
    } finally {
      // Tắt loading spinner ngay sau khi incidents/repairs xong
      // Lock (notificationsFetchingRef) vẫn giữ đến khi Phase 2 xong
      setNotificationLoading(false)
    }

    // ─── Phần 2: Bảo trì quá hạn — dùng dashboard-summary (vài KB) thay vì full from_schedules (~1.4MB)
    try {
      const operatingYear = getStoredOperatingYear(false)

      // SWR: hiển thị stale data ngay nếu cache còn hiệu lực
      const cachedSummary = peekDashboardSummaryCache({ operating_year: operatingYear })
      if (cachedSummary) {
        setOverdueCount(cachedSummary.notification_overdue_count ?? 0)
        setOverdueItems(Array.isArray(cachedSummary.notification_overdue_items) ? cachedSummary.notification_overdue_items : [])
        overdueLoadedRef.current = true
      }

      // Fetch mới ngầm để cập nhật (nếu cache cũ hoặc chưa có)
      const summaryRes = await fetchDashboardSummary(api, {
        operating_year: operatingYear,
        timeout: 60000,
      })
      const summary = summaryRes?.data || {}
      setOverdueCount(summary.notification_overdue_count ?? 0)
      setOverdueItems(Array.isArray(summary.notification_overdue_items) ? summary.notification_overdue_items : [])
      overdueLoadedRef.current = true
    } catch (e) {
      // Giữ nguyên giá trị overdue cũ khi API tạm lỗi (không reset về 0)
      if (process.env.NODE_ENV === 'development') {
        const status = e?.response?.status
        if (status === 504 || status === 502 || e?.code === 'ECONNABORTED') {
          console.warn('Notifications: dashboard-summary tạm không tải được (timeout/504)')
        }
      }
    } finally {
      notificationsFetchingRef.current = false
    }
  }

  // Badge trên chuông:
  // - Thủ kho = vật tư quá hạn
  // - Quản lý dự án = dự án / hạng mục nhỏ mới được giao phụ trách
  // - Còn lại = Sự cố + Sửa chữa mới
  const totalNotifications = isWarehouseKeeper
    ? materialsOverdueCount
    : isProjectManager
      ? unreadProjectsCount + unreadConstructionWorksCount
      : unreadIncidentsCount + unreadRepairsCount

  // Luôn hiện chuông (badge chỉ hiện khi có số > 0)
  const showNotificationBell = true

  const assignmentMenuCount = newAssignedProjects.length + newAssignedConstructionWorks.length
  const menuNotificationCount = isProjectManager
    ? Math.max(totalNotifications, assignmentMenuCount)
    : totalNotifications

  const notificationMenuItems = [
    {
      key: 'header',
      label: (
        <div style={{ fontWeight: 'bold', padding: '8px 0' }}>
          Thông báo ({menuNotificationCount})
        </div>
      ),
      disabled: true,
    },
    {
      type: 'divider',
    },
    ...(isProjectManager
      ? [
          // Dùng độ dài mảng (không dùng count) — count bị reset khi mở chuông để tắt badge
          ...(newAssignedProjects.length > 0
            ? [
                {
                  key: 'projects-header',
                  label: (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 600, color: '#1677ff' }}>
                        <ProjectOutlined style={{ marginRight: 8 }} />
                        Dự án mới
                      </span>
                      <Badge count={newAssignedProjects.length} style={{ backgroundColor: '#1677ff' }} />
                    </div>
                  ),
                  disabled: true,
                },
              ]
            : []),
          ...newAssignedProjects.map((project, index) => ({
            key: `project-${project.id || index}`,
            label: (
              <div style={{ padding: '4px 0' }}>
                <div style={{ fontSize: 13, fontWeight: 500 }}>
                  {project.name || project.code || 'Dự án'}
                </div>
                <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>
                  {project.code ? `${project.code} • ` : ''}
                  {project.created_at ? dayjs(project.created_at).format('DD/MM/YY HH:mm') : 'Mới giao phụ trách'}
                </div>
              </div>
            ),
            onClick: () => navigate(project.id ? `/projects/${project.id}` : '/projects'),
          })),
          ...(newAssignedProjects.length >= 5 && unreadProjectsCount > 5
            ? [
                {
                  key: 'view-all-projects',
                  label: (
                    <div style={{ textAlign: 'center', color: '#1890ff', cursor: 'pointer' }}>
                      Xem tất cả
                    </div>
                  ),
                  onClick: () => navigate('/projects'),
                },
              ]
            : []),
          ...(newAssignedConstructionWorks.length > 0
            ? [
                ...(newAssignedProjects.length > 0 ? [{ type: 'divider' }] : []),
                {
                  key: 'construction-header',
                  label: (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 600, color: '#722ed1' }}>
                        <BuildOutlined style={{ marginRight: 8 }} />
                        Hạng mục nhỏ mới
                      </span>
                      <Badge
                        count={newAssignedConstructionWorks.length}
                        style={{ backgroundColor: '#722ed1' }}
                      />
                    </div>
                  ),
                  disabled: true,
                },
              ]
            : []),
          ...newAssignedConstructionWorks.map((work, index) => ({
            key: `construction-${work.id || index}`,
            label: (
              <div style={{ padding: '4px 0' }}>
                <div style={{ fontSize: 13, fontWeight: 500 }}>
                  {work.name || work.building_name || 'Hạng mục nhỏ'}
                </div>
                <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>
                  {work.building_name || '—'}
                  {work.system ? ` • ${work.system}` : ''}
                  {work.created_at ? ` • ${dayjs(work.created_at).format('DD/MM/YY HH:mm')}` : ''}
                </div>
              </div>
            ),
            onClick: () => navigate('/assignments/construction'),
          })),
          ...(newAssignedConstructionWorks.length >= 5 && unreadConstructionWorksCount > 5
            ? [
                {
                  key: 'view-all-construction',
                  label: (
                    <div style={{ textAlign: 'center', color: '#1890ff', cursor: 'pointer' }}>
                      Xem tất cả
                    </div>
                  ),
                  onClick: () => navigate('/assignments/construction'),
                },
              ]
            : []),
          ...(newAssignedProjects.length === 0 && newAssignedConstructionWorks.length === 0
            ? [
                {
                  key: 'no-notifications',
                  label: (
                    <div style={{ textAlign: 'center', color: '#999', padding: '20px 0' }}>
                      Không có thông báo
                    </div>
                  ),
                  disabled: true,
                },
              ]
            : []),
        ]
      : isWarehouseKeeper
      ? [
          ...(materialsOverdueCount > 0
            ? [
                {
                  key: 'materials-overdue-header',
                  label: (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 600, color: '#ff4d4f' }}>
                        <InboxOutlined style={{ marginRight: 8 }} />
                        Vật tư quá hạn trả
                      </span>
                      <Badge count={materialsOverdueCount} style={{ backgroundColor: '#ff4d4f' }} />
                    </div>
                  ),
                  disabled: true,
                },
              ]
            : []),
          ...materialsOverdueItems.map((item, index) => ({
            key: `materials-overdue-${item.id || index}`,
            label: (
              <div style={{ padding: '4px 0' }}>
                <div style={{ fontSize: 13, fontWeight: 500 }}>
                  {item.asset_name || item.asset_code || 'Thiết bị'}
                  {item.asset_code ? ` · ${item.asset_code}` : ''}
                </div>
                <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>
                  {item.borrower_name || '—'}
                  {item.expected_return_at
                    ? ` • Hạn ${dayjs(item.expected_return_at).format('DD/MM/YY HH:mm')}`
                    : ''}
                </div>
              </div>
            ),
            onClick: () => navigate('/materials?tab=overdue'),
          })),
          ...(materialsOverdueCount > 5
            ? [
                {
                  key: 'view-all-materials-overdue',
                  label: (
                    <div style={{ textAlign: 'center', color: '#1890ff', cursor: 'pointer' }}>
                      Xem tất cả ({materialsOverdueCount})
                    </div>
                  ),
                  onClick: () => navigate('/materials?tab=overdue'),
                },
              ]
            : []),
          ...(materialsOverdueCount === 0
            ? [
                {
                  key: 'no-notifications',
                  label: (
                    <div style={{ textAlign: 'center', color: '#999', padding: '20px 0' }}>
                      Không có thông báo
                    </div>
                  ),
                  disabled: true,
                },
              ]
            : []),
        ]
      : [
    ...(overdueCount > 0 ? [{
      key: 'overdue-header',
      label: (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 600, color: '#ff4d4f' }}>
            <ExclamationCircleOutlined style={{ marginRight: 8 }} />
            Bảo trì quá hạn
          </span>
          <Badge count={overdueCount} style={{ backgroundColor: '#ff4d4f' }} />
        </div>
      ),
      disabled: true,
    }] : []),
    ...overdueItems.map((item, index) => ({
      key: `overdue-${item.id || index}`,
      label: (
        <div style={{ padding: '4px 0' }}>
          <div style={{ fontSize: 13, fontWeight: 500 }}>
            {item.building_name || '-'} - {item.system_type_name || '-'}
          </div>
          <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>
            Đợt {item.so_thu_tu_dot} • Quá hạn {item.daysOverdue} ngày
          </div>
        </div>
      ),
      onClick: () => {
        navigate('/maintenance/projects?tab=overdue')
      },
    })),
    ...(overdueCount > 5 ? [{
      key: 'view-all-overdue',
      label: (
        <div style={{ textAlign: 'center', color: '#1890ff', cursor: 'pointer' }}>
          Xem tất cả ({overdueCount})
        </div>
      ),
      onClick: () => {
        navigate('/maintenance/projects?tab=overdue')
      },
    }] : []),
    ...(unreadIncidentsCount > 0 ? [
      {
        type: 'divider',
      },
      {
        key: 'incidents-header',
        label: (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 600, color: '#ff4d4f' }}>
              <AlertOutlined style={{ marginRight: 8 }} />
              Sự cố mới
            </span>
            <Badge count={unreadIncidentsCount} style={{ backgroundColor: '#ff4d4f' }} />
          </div>
        ),
        disabled: true,
      },
    ] : []),
    ...openIncidents.map((incident, index) => ({
      key: `incident-${incident.id || index}`,
      label: (
        <div style={{ padding: '4px 0' }}>
          <div style={{ fontSize: 13, fontWeight: 500 }}>
            {incident.title || '-'}
          </div>
          <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>
            {incident.building_name || '-'} • {incident.priority === 'urgent' ? 'Khẩn cấp' : 
              incident.priority === 'high' ? 'Cao' : 
              incident.priority === 'medium' ? 'Trung bình' : 'Thấp'}
          </div>
        </div>
      ),
      onClick: () => {
        navigate('/incidents')
      },
    })),
    ...(unreadIncidentsCount > 5 ? [{
      key: 'view-all-incidents',
      label: (
        <div style={{ textAlign: 'center', color: '#1890ff', cursor: 'pointer' }}>
          Xem tất cả ({unreadIncidentsCount})
        </div>
      ),
      onClick: () => {
        navigate('/incidents')
      },
    }] : []),

    ...(unreadRepairsCount > 0 ? [
      {
        type: 'divider',
      },
      {
        key: 'repairs-header',
        label: (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 600, color: '#1890ff' }}>
              <ToolOutlined style={{ marginRight: 8 }} />
              Sửa chữa mới
            </span>
            <Badge count={unreadRepairsCount} style={{ backgroundColor: '#1890ff' }} />
          </div>
        ),
        disabled: true,
      },
    ] : []),
    ...recentRepairs.map((repair, index) => ({
      key: `repair-${repair.id || index}`,
      label: (
        <div style={{ padding: '4px 0' }}>
          <div style={{ fontSize: 13, fontWeight: 500 }}>
            {repair?.description ? String(repair.description).split('\n')[0] : (repair?.equipment_name || repair?.equipment?.name || 'Sửa chữa')}
          </div>
          <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>
            {(repair?.building_name || repair?.equipment?.building_name || '-')}{' '}
            • {(repair?.system_type_name || repair?.equipment?.system_type_name || '-')}
          </div>
        </div>
      ),
      onClick: () => {
        navigate('/repairs')
      },
    })),
    ...(unreadRepairsCount > 5 ? [{
      key: 'view-all-repairs',
      label: (
        <div style={{ textAlign: 'center', color: '#1890ff', cursor: 'pointer' }}>
          Xem tất cả ({unreadRepairsCount})
        </div>
      ),
      onClick: () => {
        navigate('/repairs')
      },
    }] : []),
    ...(totalNotifications === 0 && overdueCount === 0 ? [{
      key: 'no-notifications',
      label: (
        <div style={{ textAlign: 'center', color: '#999', padding: '20px 0' }}>
          Không có thông báo
        </div>
      ),
      disabled: true,
    }] : []),
      ]),
  ]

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
            {showNotificationBell && (
            <Dropdown
              menu={{
                items: notificationMenuItems,
                style: { maxHeight: '400px', overflowY: 'auto', width: isMobile ? '280px' : '320px' },
              }}
              placement="bottomRight"
              trigger={['click']}
              onOpenChange={(open) => {
                if (open) {
                  // Mở chuông: tắt badge (count) nhưng GIỮ danh sách để dropdown còn hiển thị
                  const now = Date.now()
                  if (isProjectManager) {
                    const latestProjectTs = Math.max(
                      now,
                      ...newAssignedProjects.map((p) => itemCreatedTs(p) || 0),
                    )
                    const latestWorkTs = Math.max(
                      now,
                      ...newAssignedConstructionWorks.map((w) => itemCreatedTs(w) || 0),
                    )
                    safeWriteLastSeen(LAST_SEEN_PROJECT_TS_KEY, latestProjectTs)
                    safeWriteLastSeen(LAST_SEEN_CONSTRUCTION_TS_KEY, latestWorkTs)
                    setUnreadProjectsCount(0)
                    setUnreadConstructionWorksCount(0)
                  } else {
                    safeWriteLastSeen(LAST_SEEN_INCIDENT_TS_KEY, now)
                    safeWriteLastSeen(LAST_SEEN_REPAIR_TS_KEY, now)
                    setUnreadIncidentsCount(0)
                    setUnreadRepairsCount(0)
                  }
                  soundArmedRef.current = true
                } else if (isProjectManager) {
                  // Đóng chuông: xóa danh sách đã xem
                  setNewAssignedProjects([])
                  setNewAssignedConstructionWorks([])
                }
              }}
            >
              <Badge 
                count={totalNotifications} 
                showZero={false}
                style={{
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    padding: isMobile ? '6px' : '8px',
                    borderRadius: '50%',
                    transition: 'all 0.3s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'rgba(102, 126, 234, 0.1)'
                    e.currentTarget.style.transform = 'scale(1.1)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent'
                    e.currentTarget.style.transform = 'scale(1)'
                  }}
                >
                  <BellOutlined style={{ fontSize: isMobile ? 18 : 20 }} />
                </div>
              </Badge>
            </Dropdown>
            )}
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
