import { useMemo, useState } from 'react'
import { Drawer } from 'antd'
import {
  AppstoreOutlined,
  HomeOutlined,
  MenuOutlined,
  PlusOutlined,
  RightOutlined,
  ScheduleOutlined,
  SearchOutlined,
  CheckSquareOutlined,
} from '@ant-design/icons'
import { useLocation, useNavigate } from 'react-router-dom'
import { TONE } from '../../theme'
import { TASKS_JUMP_TODAY } from '../../pages/tasks/taskModel'
import { allowedQuickCreate } from './quickActions'

/** Nhóm việc hằng ngày trong bảng "Việc" — cùng thứ tự mục Hằng ngày của menu */
const WORK_LINKS = [
  { path: '/tasks', label: 'Bảng công việc', iconName: 'CheckSquareOutlined' },
  { path: '/incidents', label: 'Sự cố', iconName: 'AlertOutlined' },
  { path: '/repairs', label: 'Sửa chữa', iconName: 'ToolOutlined' },
  { path: '/assignments/add', label: 'Điều phối bảo trì', iconName: 'CalendarOutlined' },
  { path: '/assignments/construction', label: 'Hạng mục nhỏ', iconName: 'ApartmentOutlined' },
  { path: '/projects', label: 'Dự án', iconName: 'ProjectOutlined' },
]

const isActive = (pathname, path) => (path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`))

/** Một dòng trong bảng trượt từ đáy (Tạo nhanh / Việc) */
const SheetItem = ({ icon, tone, label, hint, badge, onClick }) => {
  const t = TONE[tone] || TONE.info
  return (
    <button type="button" className="app-sheet-item" onClick={onClick}>
      <span className="app-sheet-icon" style={{ color: t.color, background: t.bg }}>{icon}</span>
      <span className="app-sheet-text">
        <span className="app-sheet-label">{label}</span>
        {hint && <span className="app-sheet-hint">{hint}</span>}
      </span>
      {badge && <span className={`app-menu-badge is-${badge.tone}`}>{badge.count > 99 ? '99+' : badge.count}</span>}
      <RightOutlined className="app-sheet-go" />
    </button>
  )
}

/**
 * Thanh điều hướng dưới màn hình (mobile): Hôm nay · Lịch · [+] · Việc · Menu.
 *   [+]  = Tạo nhanh (form có sẵn qua `?create=1`, theo quyền create). Không có quyền tạo (vd. kỹ thuật phụ trách)
 *          → "Hôm nay": Bảng công việc chế độ Hôm nay, kéo nhóm việc hôm nay lên đầu; không có cả Bảng công việc → Tìm.
 *   Việc = bảng các nhóm việc hằng ngày kèm số (badge của menu, `useNavBadges`).
 *   Menu = menu đầy đủ (drawer của AppLayout).
 * Mục chỉ hiện khi người dùng mở được trang (`allowedPaths` = leaf menu đã lọc quyền).
 */
const MobileBottomNav = ({ user, allowedPaths, badges = {}, resolveIcon, onOpenMenu, onOpenSearch }) => {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [sheet, setSheet] = useState(null) // 'create' | 'work' | null

  const creates = useMemo(() => allowedQuickCreate(user), [user])
  const works = useMemo(() => WORK_LINKS.filter((w) => allowedPaths.has(w.path)), [allowedPaths])
  const workBadge = works.reduce((acc, w) => {
    const b = badges[w.path]
    if (!b) return acc
    return { count: acc.count + b.count, tone: acc.tone === 'danger' || b.tone === 'danger' ? 'danger' : 'warning' }
  }, { count: 0, tone: 'warning' })

  const go = (path) => {
    setSheet(null)
    navigate(path)
  }

  const workActive = works.some((w) => isActive(pathname, w.path))
  const items = [
    allowedPaths.has('/') && { key: 'home', label: 'Hôm nay', icon: <HomeOutlined />, active: pathname === '/', onClick: () => go('/') },
    allowedPaths.has('/reports/employee') && { key: 'schedule', label: 'Lịch', icon: <ScheduleOutlined />, active: pathname.startsWith('/reports'), onClick: () => go('/reports/employee') },
    { key: 'center', center: true },
    works.length > 0 && { key: 'work', label: 'Việc', icon: <AppstoreOutlined />, active: workActive, badge: workBadge.count ? workBadge : null, onClick: () => setSheet('work') },
    { key: 'menu', label: 'Menu', icon: <MenuOutlined />, onClick: onOpenMenu },
  ].filter(Boolean)

  const canCreate = creates.length > 0
  const canTasks = allowedPaths.has('/tasks')
  const jumpToday = () => {
    if (pathname === '/tasks') window.dispatchEvent(new Event(TASKS_JUMP_TODAY))
    else navigate('/tasks?view=today&jump=today')
  }
  // Nút giữa: Tạo nhanh → Việc hôm nay → Tìm
  const center = canCreate
    ? { label: 'Tạo', aria: 'Tạo nhanh', icon: <PlusOutlined />, onClick: () => setSheet('create') }
    : canTasks
      ? {
        // Đã có mục "Hôm nay" (Dashboard) bên trái thì ghi rõ là việc
        label: allowedPaths.has('/') ? 'Việc HN' : 'Hôm nay',
        aria: 'Việc hôm nay',
        icon: <CheckSquareOutlined />,
        onClick: jumpToday,
      }
      : { label: 'Tìm', aria: 'Tìm nhanh', icon: <SearchOutlined />, onClick: onOpenSearch }

  return (
    <>
      <nav className="app-bottom-nav" aria-label="Điều hướng chính">
        {items.map((it) => (it.center ? (
          <button
            key="center"
            type="button"
            className="app-bottom-nav-center"
            onClick={center.onClick}
            aria-label={center.aria}
          >
            <span className="app-bottom-nav-fab">{center.icon}</span>
            <span className="app-bottom-nav-label">{center.label}</span>
          </button>
        ) : (
          <button
            key={it.key}
            type="button"
            className={`app-bottom-nav-item${it.active ? ' is-active' : ''}`}
            onClick={it.onClick}
            aria-current={it.active ? 'page' : undefined}
          >
            <span className="app-bottom-nav-icon">
              {it.icon}
              {it.badge && <span className={`app-bottom-nav-dot is-${it.badge.tone}`}>{it.badge.count > 99 ? '99+' : it.badge.count}</span>}
            </span>
            <span className="app-bottom-nav-label">{it.label}</span>
          </button>
        )))}
      </nav>

      <Drawer
        open={sheet === 'create'}
        onClose={() => setSheet(null)}
        placement="bottom"
        height="auto"
        title="Tạo nhanh"
        rootClassName="app-sheet"
      >
        {creates.map((a) => (
          <SheetItem
            key={a.key}
            icon={resolveIcon(a.iconName)}
            tone={a.tone}
            label={a.label}
            hint={a.hint}
            onClick={() => go(a.path)}
          />
        ))}
        <SheetItem
          icon={<SearchOutlined />}
          tone="neutral"
          label="Tìm trang, thao tác…"
          onClick={() => { setSheet(null); onOpenSearch() }}
        />
      </Drawer>

      <Drawer
        open={sheet === 'work'}
        onClose={() => setSheet(null)}
        placement="bottom"
        height="auto"
        title="Việc hằng ngày"
        rootClassName="app-sheet"
      >
        {works.map((w) => (
          <SheetItem
            key={w.path}
            icon={resolveIcon(w.iconName)}
            tone="info"
            label={w.label}
            hint={badges[w.path]?.title}
            badge={badges[w.path]}
            onClick={() => go(w.path)}
          />
        ))}
      </Drawer>
    </>
  )
}

export default MobileBottomNav
