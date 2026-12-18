import { getCompanyInfo } from './companyInfo'

/** Mặc định — tên thật lấy từ Cài đặt → Liên hệ (`appTitle()` / `appBrandShort()`). */
export const APP_TITLE = 'Bảo trì & Dự án - GBC'
export const APP_BRAND_SHORT = 'GBC'
export const appTitle = () => getCompanyInfo().appTitle || APP_TITLE
export const appBrandShort = () => getCompanyInfo().appShort || APP_BRAND_SHORT
export const HOME_PAGE_HEADING = 'Hôm nay'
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
  return resolvePageTitle(pathname) ?? appTitle()
}

/**
 * @param {string | null | undefined} pageName
 * @returns {string}
 */
export function formatPageTitle(pageName) {
  if (!pageName) return appTitle()
  return `${pageName} | ${appTitle()}`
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
  if (/^\/buildings\/[^/]+\/activity/.test(pathname)) {
    return 'Tổng hợp công trình'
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
  { path: '/maintenance/warranty-projects', title: 'Công trình bảo hành' },
  { path: '/maintenance/history', title: 'Lịch sử bảo trì' },
  { path: '/maintenance/reports', title: 'Biên bản bảo trì' },
  { path: '/maintenance/overview', title: 'Tổng quan bảo trì' },
  { path: '/maintenance/projects', title: 'Kế hoạch bảo trì' },
  { path: '/maintenance', title: 'Quản Lý Bảo Trì' },
  { path: '/incidents-repairs/overview', title: 'Tổng quan Sự cố & Sửa chữa' },
  { path: '/work-report', title: 'Báo cáo tổng hợp' },
  { path: '/incidents-repairs', title: 'Tổng quan Sự cố & Sửa chữa' },
  { path: '/incidents/list', title: 'Sự cố' },
  { path: '/incidents', title: 'Sự cố' },
  { path: '/repairs/revenue', title: 'Doanh thu' },
  { path: '/repairs', title: 'Sửa chữa' },
  { path: '/construction-mgmt/overview', title: 'Tổng quan công trình' },
  { path: '/construction-mgmt', title: 'Tổng quan công trình' },
  { path: '/tasks', title: 'Bảng công việc' },
  { path: '/assistant', title: 'Trợ lý tra cứu' },
  { path: '/assignments/construction', title: 'Hạng mục nhỏ' },
  { path: '/assignments/add', title: 'Điều phối bảo trì' },
  { path: '/assignments', title: 'Điều phối bảo trì' },
  { path: '/reports/maintenance-completed', title: 'Lịch công tác' },
  { path: '/reports/maintenance-pending', title: 'Lịch công tác' },
  { path: '/reports/equipment', title: 'Lịch công tác' },
  { path: '/reports/employee', title: 'Lịch công tác' },
  { path: '/reports', title: 'Báo Cáo' },
  { path: '/hr/overview', title: 'Tổng quan Nhân sự' },
  { path: '/hr/attendance', title: 'Chấm công' },
  { path: '/hr/ot-settings', title: 'Cài đặt OT' },
  { path: '/hr/ot-review', title: 'Duyệt OT' },
  { path: '/hr/ot-board', title: 'Bảng OT' },
  { path: '/hr/travel-allowance', title: 'Công tác phí' },
  // Tạm ẩn KPI — chờ phát triển sau
  // { path: '/hr/kpi', title: 'KPI Nhân viên' },
  { path: '/hr', title: 'Nhân viên' },
  { path: '/materials', title: 'Công cụ - Dụng cụ' },
  { path: '/events', title: 'Sự kiện & Thiệp mời' },
  { path: '/announcements', title: 'Thông báo nghỉ lễ & sự kiện' },
  { path: '/customers', title: 'Khách hàng' },
  { path: '/resources/system-config', title: 'Tài khoản thiết bị' },
  { path: '/resources/tools', title: 'Công cụ kỹ thuật' },
  { path: '/resources/pdf-convert', title: 'Chuyển đổi tài liệu' },
  { path: '/resources/operation', title: 'Hướng dẫn vận hành' },
  { path: '/resources/system-info', title: 'Tài liệu kỹ thuật' },
  { path: '/resources/technical', title: 'Hồ sơ công trình' },
  { path: '/users/employee', title: 'Quản trị viên' },
  { path: '/users/admin', title: 'Quản trị viên' },
  { path: '/users', title: 'Quản trị viên' },
  { path: '/buildings/maintenance-planning', title: 'Công trình bảo trì' },
  { path: '/buildings/monitoring', title: 'Công trình bảo trì' },
  { path: '/buildings/dashboard', title: 'Công trình bảo trì' },
  { path: '/buildings/category', title: 'Công trình bảo trì' },
  { path: '/buildings/list', title: 'Công trình bảo trì' },
  { path: '/buildings', title: 'Công trình bảo trì' },
  { path: '/projects', title: 'Dự án' },
  { path: '/equipment', title: 'Thiết bị bảo trì' },
  { path: '/system/telegram', title: 'Bot nhắn tin' },
  { path: '/system/settings', title: 'Cài đặt' },
  { path: '/system/host', title: 'Cấu hình máy chủ' },
  { path: '/backup', title: 'Backup' },
  { path: '/log', title: 'Log' },
].sort((a, b) => b.path.length - a.path.length)
