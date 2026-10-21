/**
 * ============================================================
 * NAVIGATION CONFIG — SINGLE SOURCE OF TRUTH
 * ============================================================
 *
 * Cây menu sidebar = cây "Phân quyền chi tiết".
 * Mỗi trang/menu leaf có `module` RIÊNG — không dùng chung.
 *
 * Thêm Menu / Trang mới:
 *   1. Thêm 1 node vào NAVIGATION_TREE (đúng cấp cha).
 *   2. Gán `module` duy nhất + `actions` + `routes`.
 *   3. Thêm route trong App.jsx (nếu chưa có).
 *   4. Đồng bộ MODULE_ACTIONS trong backend/app/services/role_permissions.py
 *
 * Tự cập nhật:
 *   - Sidebar (AppLayout)
 *   - Ma trận "Phân quyền chi tiết" (RoleFormModal)
 *   - MODULE_DEFINITIONS / MODULE_ACTIONS / MODULE_MENU_MAP
 * ============================================================
 */

/** Actions CRUD chuẩn */
export const CRUD_ACTIONS = ['view', 'create', 'edit', 'delete']

/**
 * Cây điều hướng — khớp sidebar hiện tại.
 * Mỗi leaf = 1 module quyền độc lập.
 */
export const NAVIGATION_TREE = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    path: '/',
    iconName: 'DashboardOutlined',
    module: 'dashboard',
    actions: ['view'],
    routes: ['/'],
  },
  {
    key: 'tasks',
    label: 'Bảng công việc',
    path: '/tasks',
    iconName: 'CheckSquareOutlined',
    module: 'tasks',
    actions: ['view', 'edit'],
    routes: ['/tasks'],
  },
  {
    key: 'construction-mgmt-group',
    label: 'Quản lý công trình',
    iconName: 'BuildOutlined',
    menuKey: '/construction-mgmt',
    children: [
      {
        key: 'construction_overview',
        label: 'Tổng quan',
        path: '/construction-mgmt/overview',
        iconName: 'BarChartOutlined',
        module: 'construction_overview',
        actions: ['view'],
        routes: ['/construction-mgmt', '/construction-mgmt/overview'],
      },
      {
        key: 'projects',
        label: 'Dự án',
        path: '/projects',
        iconName: 'ProjectOutlined',
        module: 'projects',
        actions: CRUD_ACTIONS,
        routes: ['/projects'],
      },
      {
        key: 'assignments_construction',
        label: 'Hạng mục nhỏ',
        path: '/assignments/construction',
        iconName: 'ApartmentOutlined',
        module: 'assignments_construction',
        actions: CRUD_ACTIONS,
        routes: ['/assignments/construction'],
      },
    ],
  },
  {
    key: 'maintenance-group',
    label: 'Quản lý bảo trì',
    iconName: 'SettingOutlined',
    menuKey: '/maintenance',
    children: [
      {
        key: 'maintenance_overview',
        label: 'Tổng quan',
        path: '/maintenance/overview',
        iconName: 'BarChartOutlined',
        module: 'maintenance_overview',
        actions: ['view'],
        routes: ['/maintenance/overview'],
      },
      {
        key: 'buildings',
        label: 'Công Trình Bảo Trì',
        path: '/buildings/list',
        iconName: 'HomeOutlined',
        module: 'buildings',
        actions: CRUD_ACTIONS,
        routes: ['/buildings', '/buildings/list'],
      },
      {
        key: 'equipment',
        label: 'Thiết bị bảo trì',
        path: '/equipment',
        iconName: 'ToolOutlined',
        module: 'equipment',
        actions: CRUD_ACTIONS,
        routes: ['/equipment'],
      },
      {
        key: 'maintenance_plans',
        label: 'Kế hoạch bảo trì',
        path: '/maintenance/projects',
        iconName: 'SettingOutlined',
        module: 'maintenance_plans',
        actions: CRUD_ACTIONS,
        routes: ['/maintenance', '/maintenance/projects'],
      },
      {
        key: 'maintenance_reports',
        label: 'Biên bản bảo trì',
        path: '/maintenance/reports',
        iconName: 'FileOutlined',
        module: 'maintenance_reports',
        actions: CRUD_ACTIONS,
        routes: ['/maintenance/reports'],
      },
      {
        key: 'maintenance_history',
        label: 'Lịch Sử Bảo Trì',
        path: '/maintenance/history',
        iconName: 'HistoryOutlined',
        module: 'maintenance_history',
        actions: CRUD_ACTIONS,
        routes: ['/maintenance/history'],
      },
    ],
  },
  {
    key: 'warranty',
    label: 'Công Trình Bảo Hành',
    path: '/maintenance/warranty-projects',
    iconName: 'SafetyOutlined',
    module: 'maintenance_warranty',
    actions: CRUD_ACTIONS,
    routes: ['/maintenance/warranty-projects'],
  },
  {
    key: 'incidents-group',
    label: 'Bảo trì & Sửa chữa',
    iconName: 'AlertOutlined',
    menuKey: '/incidents-repairs',
    children: [
      {
        key: 'incidents_repairs_overview',
        label: 'Tổng quan',
        path: '/incidents-repairs/overview',
        iconName: 'BarChartOutlined',
        module: 'incidents_repairs_overview',
        actions: ['view'],
        routes: ['/incidents-repairs', '/incidents-repairs/overview'],
      },
      {
        key: 'assignments_maintenance',
        label: 'Bảo trì',
        path: '/assignments/add',
        iconName: 'CalendarOutlined',
        module: 'assignments_maintenance',
        actions: CRUD_ACTIONS,
        routes: ['/assignments', '/assignments/add'],
      },
      {
        key: 'incidents',
        label: 'Sự cố',
        path: '/incidents',
        iconName: 'AlertOutlined',
        module: 'incidents',
        actions: CRUD_ACTIONS,
        routes: ['/incidents', '/incidents/list', '/assignments/list'],
      },
      {
        key: 'repairs',
        label: 'Sửa chữa',
        path: '/repairs',
        iconName: 'ToolOutlined',
        module: 'repairs',
        actions: CRUD_ACTIONS,
        routes: ['/repairs'],
      },
      // Tab "Doanh thu" trong trang Sửa chữa — giữ module quyền, ẩn khỏi sidebar
      {
        key: 'repairs_revenue',
        label: 'Doanh thu',
        path: '/repairs?tab=revenue',
        iconName: 'BarChartOutlined',
        module: 'repairs_revenue',
        actions: CRUD_ACTIONS,
        routes: ['/repairs/revenue'],
        menuHidden: true,
      },
    ],
  },
  {
    key: 'hr-group',
    label: 'Quản lý Nhân sự',
    iconName: 'SolutionOutlined',
    menuKey: '/hr-menu',
    adminOnly: true,
    children: [
      {
        key: 'hr_overview',
        label: 'Tổng quan',
        path: '/hr/overview',
        iconName: 'FundProjectionScreenOutlined',
        module: 'hr_overview',
        actions: ['view'],
        routes: ['/hr/overview'],
        adminOnly: true,
      },
      {
        key: 'hr_employees',
        label: 'Nhân viên',
        path: '/hr?tab=employees',
        iconName: 'IdcardOutlined',
        module: 'hr_employees',
        actions: CRUD_ACTIONS,
        routes: ['/hr', '/hr/employees', '/hr/departments'],
        adminOnly: true,
      },
      {
        key: 'hr_attendance',
        label: 'Chấm Công',
        path: '/hr/attendance',
        iconName: 'CalendarOutlined',
        module: 'hr_attendance',
        actions: CRUD_ACTIONS,
        routes: ['/hr/attendance'],
        adminOnly: true,
      },
      {
        key: 'hr_schedule',
        label: 'Lịch Công Tác',
        path: '/reports/employee',
        iconName: 'ScheduleOutlined',
        module: 'hr_schedule',
        actions: ['view'],
        routes: [
          '/reports',
          '/reports/employee',
          '/reports/maintenance-completed',
          '/reports/maintenance-pending',
          '/reports/equipment',
        ],
        adminOnly: true,
      },
      // Tạm ẩn — chờ phát triển sau (bỏ hidden để hiện lại)
      {
        key: 'hr_kpi',
        label: 'KPI',
        path: '/hr/kpi',
        iconName: 'TrophyOutlined',
        module: 'hr_kpi',
        actions: CRUD_ACTIONS,
        routes: ['/hr/kpi'],
        adminOnly: true,
        hidden: true,
      },
    ],
  },
  {
    key: 'materials',
    label: 'Quản lý vật tư',
    path: '/materials',
    iconName: 'InboxOutlined',
    module: 'materials',
    actions: CRUD_ACTIONS,
    routes: ['/materials'],
    // Vai trò Thủ kho (warehouse_keeper): dashboard + materials CRUD
  },
  {
    key: 'resources-group',
    label: 'Tài Nguyên',
    iconName: 'FolderOpenOutlined',
    menuKey: '/resources',
    children: [
      {
        key: 'resources_operation',
        label: 'Hướng dẫn vận hành',
        path: '/resources/operation',
        iconName: 'FileTextOutlined',
        module: 'resources_operation',
        actions: CRUD_ACTIONS,
        routes: ['/resources/operation'],
      },
      {
        key: 'resources_system',
        label: 'Tài liệu hệ thống',
        path: '/resources/system-info',
        iconName: 'ProfileOutlined',
        module: 'resources_system',
        actions: CRUD_ACTIONS,
        routes: ['/resources/system-info'],
      },
      {
        key: 'resources_technical',
        label: 'Tài liệu theo công trình',
        path: '/resources/technical',
        iconName: 'FileOutlined',
        module: 'resources_technical',
        actions: CRUD_ACTIONS,
        routes: ['/resources/technical'],
      },
      {
        key: 'resources_system_config',
        label: 'Quản lý cấu hình hệ thống',
        path: '/resources/system-config',
        iconName: 'KeyOutlined',
        module: 'resources_system_config',
        actions: CRUD_ACTIONS,
        routes: ['/resources/system-config'],
      },
      {
        key: 'resources_tools',
        label: 'Công cụ',
        path: '/resources/tools',
        iconName: 'CalculatorOutlined',
        // Tiện ích tính trên trình duyệt, không lưu dữ liệu.
        // Hiện với ai đã xem được ít nhất một mục Tài nguyên — không tạo module quyền mới.
        accessAny: ['resources_operation', 'resources_technical', 'resources_system'],
        routes: ['/resources/tools'],
      },
    ],
  },
  {
    key: 'system-group',
    label: 'Hệ thống',
    iconName: 'SettingOutlined',
    menuKey: '/users-menu',
    adminOnly: true,
    children: [
      {
        key: 'users_admin',
        label: 'Quản trị viên',
        path: '/users',
        iconName: 'UserOutlined',
        module: 'users_admin',
        actions: CRUD_ACTIONS,
        routes: ['/users'],
        adminOnly: true,
      },
      {
        key: 'system_backup',
        label: 'Backup',
        path: '/backup',
        iconName: 'DatabaseOutlined',
        module: 'system_backup',
        actions: CRUD_ACTIONS,
        routes: ['/backup'],
        adminOnly: true,
      },
      {
        key: 'system_log',
        label: 'Log',
        path: '/log',
        iconName: 'HistoryOutlined',
        module: 'system_log',
        actions: ['view'],
        routes: ['/log'],
        adminOnly: true,
      },
      {
        key: 'system_host',
        label: 'Cấu hình máy chủ',
        path: '/system/host',
        iconName: 'CloudServerOutlined',
        module: 'system_host',
        actions: ['view'],
        routes: ['/system/host'],
        adminOnly: true,
      },
      {
        key: 'system_telegram',
        label: 'Telegram',
        path: '/system/telegram',
        iconName: 'SendOutlined',
        module: 'system_telegram',
        actions: ['view', 'edit'],
        routes: ['/system/telegram'],
        adminOnly: true,
      },
    ],
  },
]

// ---------------------------------------------------------------------------
// Helpers — duyệt cây
// ---------------------------------------------------------------------------

/** Duyệt mọi node (group + leaf), depth-first. */
export function walkNavigation(nodes = NAVIGATION_TREE, visit) {
  nodes.forEach((node) => {
    visit(node)
    if (node.children?.length) walkNavigation(node.children, visit)
  })
}

/** Chỉ các leaf (có path). */
export function flattenNavigationLeaves(nodes = NAVIGATION_TREE) {
  const leaves = []
  walkNavigation(nodes, (node) => {
    if (node.path) leaves.push(node)
  })
  return leaves
}

/**
 * Module definitions — 1 leaf = 1 module (không gộp).
 */
export function deriveModuleDefinitions(nodes = NAVIGATION_TREE) {
  const defs = []
  flattenNavigationLeaves(nodes).forEach((leaf) => {
    if (!leaf.module || leaf.hidden) return
    const routes = (leaf.routes?.length
      ? leaf.routes
      : leaf.path
        ? [leaf.path.split('?')[0]]
        : []
    ).map((r) => r.split('?')[0])
    defs.push({
      key: leaf.module,
      label: leaf.label,
      iconName: leaf.iconName || null,
      actions: leaf.actions || ['view'],
      routes,
      adminOnly: Boolean(leaf.adminOnly),
    })
  })
  return defs
}

/**
 * Cây hiển thị trong "Phân quyền chi tiết" — mỗi menu leaf = 1 dòng quyền riêng.
 */
export function derivePermissionMatrixTree(nodes = NAVIGATION_TREE) {
  const result = []
  nodes.forEach((node) => {
    if (node.hidden) return
    if (node.children?.length) {
      const children = derivePermissionMatrixTree(node.children)
      if (children.length === 0) return
      result.push({
        type: 'group',
        key: node.key,
        label: node.label,
        iconName: node.iconName || null,
        adminOnly: Boolean(node.adminOnly),
        children,
      })
      return
    }
    if (!node.module) return
    result.push({
      type: 'module',
      key: node.module,
      label: node.label,
      iconName: node.iconName || null,
      permissions: node.actions || ['view'],
      adminOnly: Boolean(node.adminOnly),
      path: node.path || null,
    })
  })
  return result
}

/** Danh sách flat module từ cây phân quyền. */
export function flattenPermissionModules(tree = derivePermissionMatrixTree()) {
  const list = []
  const walk = (nodes) => {
    nodes.forEach((n) => {
      if (n.type === 'group') walk(n.children || [])
      else if (n.type === 'module') list.push(n)
    })
  }
  walk(tree)
  return list
}

/**
 * Build Ant Design menu items từ NAVIGATION_TREE.
 */
export function buildSidebarMenuItems(nodes = NAVIGATION_TREE, opts = {}) {
  const { includeAdminOnly = true, resolveIcon } = opts
  return nodes
    .filter((node) => !node.hidden && !node.menuHidden)
    .filter((node) => includeAdminOnly || !node.adminOnly)
    .map((node) => {
      if (node.children?.length) {
        const children = buildSidebarMenuItems(node.children, { includeAdminOnly, resolveIcon })
        if (children.length === 0) return null
        return {
          key: node.menuKey || node.key,
          icon: node.iconName && resolveIcon ? resolveIcon(node.iconName) : undefined,
          label: node.label,
          children,
        }
      }
      if (!node.path) return null
      return {
        key: node.path,
        module: node.module,
        icon: node.iconName && resolveIcon ? resolveIcon(node.iconName) : undefined,
        label: node.label,
      }
    })
    .filter(Boolean)
}
