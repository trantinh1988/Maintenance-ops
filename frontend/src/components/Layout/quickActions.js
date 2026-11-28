/**
 * Thao tác nhanh trên header — dùng chung cho nút "Tạo nhanh" và ô tìm Ctrl+K.
 * Chỉ là đường dẫn tới form / danh sách đã có (quy ước `?create=1`, `?attention=`, `?tab=`…),
 * không có luật nghiệp vụ riêng. Mỗi mục chỉ hiện khi người dùng có quyền tương ứng.
 */
import { hasPermission } from '../../utils/permissions'
import { NAVIGATION_TREE } from '../../utils/navigationConfig'

/** Tạo mới — mở form có sẵn của module qua `?create=1` (cần quyền create) */
export const QUICK_CREATE = [
  {
    key: 'incident',
    label: 'Ghi nhận sự cố',
    hint: 'Khách báo hỏng, cần xử lý',
    module: 'incidents',
    path: '/incidents?create=1',
    iconName: 'AlertOutlined',
    tone: 'danger',
  },
  {
    key: 'repair',
    label: 'Nhận sửa chữa',
    hint: 'Tại công ty hoặc tại công trình',
    module: 'repairs',
    path: '/repairs?create=1',
    iconName: 'ToolOutlined',
    tone: 'warning',
  },
  {
    key: 'maintenance',
    label: 'Phân công bảo trì',
    hint: 'Lên lịch đợt bảo trì cho công trình',
    module: 'assignments_maintenance',
    path: '/assignments/add?create=1',
    iconName: 'CalendarOutlined',
    tone: 'info',
  },
  {
    key: 'construction',
    label: 'Thêm hạng mục nhỏ',
    hint: 'Việc thi công nhỏ tại công trình',
    module: 'assignments_construction',
    path: '/assignments/construction?create=1',
    iconName: 'ApartmentOutlined',
    tone: 'success',
  },
  {
    key: 'project',
    label: 'Tạo dự án',
    hint: 'Dự án có giai đoạn, công việc, tiến độ',
    module: 'projects',
    path: '/projects?create=1',
    iconName: 'ProjectOutlined',
    tone: 'accent',
  },
  {
    key: 'customer',
    label: 'Thêm khách hàng',
    hint: 'Công ty, siêu thị, khách lẻ',
    module: 'customers',
    path: '/customers?create=1',
    iconName: 'ContactsOutlined',
    tone: 'info',
  },
]

/**
 * Lối tắt tới danh sách đã lọc — cùng deep link các trang / Dashboard đang dùng.
 * `keywords` = từ người vận hành hay gõ (không dấu cũng khớp).
 */
export const QUICK_LINKS = [
  { key: 'inc-overdue', label: 'Sự cố quá hạn', module: 'incidents', path: '/incidents?attention=overdue', iconName: 'AlertOutlined', keywords: 'tre han' },
  { key: 'inc-unassigned', label: 'Sự cố chưa phân công', module: 'incidents', path: '/incidents?attention=unassigned', iconName: 'AlertOutlined', keywords: 'chua giao' },
  { key: 'inc-urgent', label: 'Sự cố khẩn cấp', module: 'incidents', path: '/incidents?attention=urgent', iconName: 'AlertOutlined' },
  { key: 'inc-repeat', label: 'Sự cố lặp lại', module: 'incidents', path: '/incidents?attention=repeat', iconName: 'AlertOutlined' },
  { key: 'rep-overdue', label: 'Sửa chữa quá ngày hẹn', module: 'repairs', path: '/repairs?attention=overdue', iconName: 'ToolOutlined', keywords: 'qua han tre' },
  { key: 'rep-unassigned', label: 'Sửa chữa chưa giao người', module: 'repairs', path: '/repairs?attention=unassigned', iconName: 'ToolOutlined', keywords: 'chua phan cong' },
  { key: 'rep-not-returned', label: 'Sửa chữa chờ trả khách', module: 'repairs', path: '/repairs?attention=not_returned', iconName: 'ToolOutlined' },
  { key: 'rep-no-cost', label: 'Sửa chữa thu phí chưa nhập giá', module: 'repairs', path: '/repairs?attention=no_cost', iconName: 'ToolOutlined', keywords: 'chi phi' },
  { key: 'rep-revenue', label: 'Doanh thu sửa chữa', module: 'repairs_revenue', path: '/repairs?tab=revenue', iconName: 'BarChartOutlined' },
  { key: 'mt-overdue', label: 'Bảo trì quá hạn', module: 'maintenance_plans', path: '/maintenance/projects?tab=overdue', iconName: 'SafetyOutlined', keywords: 'dot bao tri' },
  { key: 'mt-due', label: 'Bảo trì tới hạn', module: 'maintenance_plans', path: '/maintenance/projects?tab=due', iconName: 'SafetyOutlined', keywords: 'den han dot bao tri' },
  { key: 'mt-need', label: 'Đợt bảo trì cần điều phối', module: 'assignments_maintenance', path: '/assignments/add?need=all', iconName: 'CalendarOutlined', keywords: 'chua dieu phoi' },
  { key: 'mt-late', label: 'Việc bảo trì trễ hạn', module: 'assignments_maintenance', path: '/assignments/add?attention=late', iconName: 'CalendarOutlined' },
  { key: 'mt-missing-report', label: 'Đợt xong thiếu biên bản', module: 'maintenance_reports', path: '/maintenance/reports?missing=1', iconName: 'FileOutlined' },
  { key: 'cw-overdue', label: 'Hạng mục nhỏ quá hạn', module: 'assignments_construction', path: '/assignments/construction?due=overdue', iconName: 'ApartmentOutlined' },
  { key: 'pj-overdue', label: 'Dự án quá hạn', module: 'projects', path: '/projects?due=overdue', iconName: 'ProjectOutlined' },
  { key: 'sch-external', label: 'Lịch công tác Đội ngoài', module: 'hr_schedule', path: '/reports/employee?team=external', iconName: 'ScheduleOutlined', keywords: 'doi ngoai' },
  { key: 'sch-kpi', label: 'Thống kê KPI nhân sự', module: 'hr_schedule', path: '/reports/employee?view=stats', iconName: 'ScheduleOutlined', keywords: 'kpi diem' },
  { key: 'hr-leave', label: 'Đơn nghỉ phép', module: 'hr_attendance', path: '/hr/attendance?tab=leave', iconName: 'CalendarOutlined', keywords: 'nghi phep' },
  { key: 'hr-ot', label: 'Bảng OT', module: 'ot_board', path: '/hr/ot-board', iconName: 'TableOutlined', keywords: 'ot tang ca ngoai gio bang ot' },
]

export function allowedQuickCreate(user) {
  return QUICK_CREATE.filter((a) => hasPermission(user, a.module, 'create'))
}

export function allowedQuickLinks(user) {
  return QUICK_LINKS.filter((a) => hasPermission(user, a.module, 'view'))
}

/**
 * Trang trong menu kèm đường dẫn nhóm ("Hồ sơ bảo trì › Biên bản…"), chỉ trang người dùng mở được
 * (`allowedPaths` = leaf của menu đã lọc quyền).
 */
export function navigablePages(allowedPaths) {
  const pages = []
  const walk = (nodes, trail) => {
    nodes.forEach((node) => {
      if (node.hidden || node.menuHidden) return
      if (node.children?.length) {
        walk(node.children, node.section ? trail : [...trail, node.label])
        return
      }
      if (!node.path || !allowedPaths.has(node.path.split('?')[0])) return
      pages.push({
        key: `page:${node.path}`,
        label: node.label,
        group: trail.join(' › '),
        path: node.path,
        iconName: node.iconName,
      })
    })
  }
  walk(NAVIGATION_TREE, [])
  return pages
}

/** Bỏ dấu tiếng Việt để gõ không dấu vẫn khớp */
export function foldText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

/** Mọi từ trong câu gõ đều phải có; khớp đầu tên xếp trước */
export function matchScore(query, ...fields) {
  const q = foldText(query)
  if (!q) return 1
  const hay = foldText(fields.filter(Boolean).join(' '))
  const words = q.split(/\s+/)
  if (!words.every((w) => hay.includes(w))) return 0
  const name = foldText(fields[0])
  if (name.startsWith(q)) return 3
  if (name.includes(q)) return 2
  return 1
}
