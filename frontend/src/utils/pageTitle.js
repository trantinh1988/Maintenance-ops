export const APP_TITLE = 'Bảo trì & Dự án - GBC'
export const APP_BRAND_SHORT = 'GBC'
export const HOME_PAGE_HEADING = 'Dashboard'
export const LOGIN_FORM_TITLE = 'Hệ thống Quản lý Bảo trì & Dự án'
export const LOGIN_FORM_SUBTITLE = 'Vui lòng đăng nhập vào hệ thống'

/**
 * Text hiển thị trên header app (không có dấu |).
 * @param {string} pathname
 * @param {string} [search]
 * @returns {string}
 */
export function resolvePageHeading(pathname, search = '') {
  if (!pathname || pathname === '/') return HOME_PAGE_HEADING
  if (pathname === '/repairs' || pathname.startsWith('/repairs/')) {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
    if (params.get('tab') === 'revenue') return 'Doanh thu'
  }
  return resolvePageTitle(pathname) ?? APP_TITLE
}

/**
 * @param {string | null | undefined} pageName
 * @returns {string}
 */
export function formatPageTitle(pageName) {
  if (!pageName) return APP_TITLE
  return `${pageName} | ${APP_TITLE}`
}

/**
 * Map URL → label menu (match path dài trước).
 * Trả về null cho trang chủ → chỉ hiển thị APP_TITLE.
 *
 * @param {string} pathname
 * @returns {string | null}
 */
export function resolvePageTitle(pathname) {
  if (!pathname || pathname === '/') return null

  if (/^\/buildings\/[^/]+\/systems\/[^/]+/.test(pathname)) {
    return 'Chi tiết Hệ thống'
  }
  if (/^\/buildings\/[^/]+\/dashboard/.test(pathname)) {
    return 'Dashboard công trình'
  }

  for (const { path, title } of ROUTE_ENTRIES) {
    if (pathname === path || pathname.startsWith(`${path}/`)) {
      return title
    }
  }

  return null
}

/** Sắp xếp theo độ dài path giảm dần khi khởi tạo. */
const ROUTE_ENTRIES = [
  { path: '/maintenance/warranty-projects', title: 'Công Trình Bảo Hành' },
  { path: '/maintenance/history', title: 'Lịch Sử Bảo Trì' },
  { path: '/maintenance/reports', title: 'Biên bản bảo trì' },
  { path: '/maintenance/overview', title: 'Tổng quan bảo trì' },
  { path: '/maintenance/projects', title: 'Kế hoạch bảo trì' },
  { path: '/maintenance', title: 'Quản Lý Bảo Trì' },
  { path: '/incidents-repairs/overview', title: 'Tổng quan Bảo trì & Sửa chữa' },
  { path: '/incidents-repairs', title: 'Tổng quan Bảo trì & Sửa chữa' },
  { path: '/incidents/list', title: 'Sự cố' },
  { path: '/incidents', title: 'Sự cố' },
  { path: '/repairs/revenue', title: 'Doanh thu' },
  { path: '/repairs', title: 'Sửa chữa' },
  { path: '/construction-mgmt/overview', title: 'Tổng quan công trình' },
  { path: '/construction-mgmt', title: 'Tổng quan công trình' },
  { path: '/tasks', title: 'Bảng công việc' },
  { path: '/assignments/construction', title: 'Hạng mục nhỏ' },
  { path: '/assignments/add', title: 'Bảo trì' },
  { path: '/assignments', title: 'Bảo trì' },
  { path: '/reports/maintenance-completed', title: 'Lịch công tác' },
  { path: '/reports/maintenance-pending', title: 'Lịch công tác' },
  { path: '/reports/equipment', title: 'Lịch công tác' },
  { path: '/reports/employee', title: 'Lịch công tác' },
  { path: '/reports', title: 'Báo Cáo' },
  { path: '/hr/overview', title: 'Tổng quan Nhân sự' },
  { path: '/hr/attendance', title: 'Chấm Công' },
  // Tạm ẩn KPI — chờ phát triển sau
  // { path: '/hr/kpi', title: 'KPI Nhân viên' },
  { path: '/hr', title: 'Nhân viên' },
  { path: '/materials', title: 'Quản lý vật tư' },
  { path: '/resources/system-config', title: 'Quản lý cấu hình hệ thống' },
  { path: '/resources/tools', title: 'Công cụ' },
  { path: '/resources/operation', title: 'Hướng dẫn vận hành' },
  { path: '/resources/system-info', title: 'Tài liệu hệ thống' },
  { path: '/resources/technical', title: 'Tài liệu theo công trình' },
  { path: '/users/employee', title: 'Quản trị viên' },
  { path: '/users/admin', title: 'Quản trị viên' },
  { path: '/users', title: 'Quản trị viên' },
  { path: '/buildings/maintenance-planning', title: 'Công Trình Bảo Trì' },
  { path: '/buildings/monitoring', title: 'Công Trình Bảo Trì' },
  { path: '/buildings/dashboard', title: 'Công Trình Bảo Trì' },
  { path: '/buildings/category', title: 'Công Trình Bảo Trì' },
  { path: '/buildings/list', title: 'Công Trình Bảo Trì' },
  { path: '/buildings', title: 'Công Trình Bảo Trì' },
  { path: '/projects', title: 'Dự án' },
  { path: '/equipment', title: 'Thiết bị bảo trì' },
  { path: '/system/telegram', title: 'Telegram' },
  { path: '/system/host', title: 'Cấu hình máy chủ' },
  { path: '/backup', title: 'Backup' },
  { path: '/log', title: 'Log' },
].sort((a, b) => b.path.length - a.path.length)
