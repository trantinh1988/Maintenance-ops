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
 *
 * Node `section: true` = tiêu đề mục trên sidebar (không thu gọn), sắp theo tần suất dùng:
 * Hằng ngày → Tổng quan → Công trình & tài sản → Quản lý → Hệ thống.
 * Đổi vị trí / nhóm không đổi quyền: quyền lưu theo `module` của leaf.
 */
export const NAVIGATION_TREE = [
  {
    key: 'section:daily',
    label: 'Hằng ngày',
    // Icon chỉ dùng cho ma trận phân quyền (sidebar hiện tiêu đề chữ)
    iconName: 'ScheduleOutlined',
    section: true,
    children: [
      {
        key: 'dashboard',
        label: 'Hôm nay',
        path: '/',
        iconName: 'HomeOutlined',
        module: 'dashboard',
        actions: ['view'],
        routes: ['/'],
      },
      {
        key: 'hr_schedule',
        label: 'Lịch công tác',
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
      {
        key: 'tasks',
        label: 'Bảng công việc',
        path: '/tasks',
        iconName: 'CheckSquareOutlined',
        module: 'tasks',
        // view_all = thấy việc của mọi người; không tích thì chỉ thấy việc của mình
        // delete = xóa ảnh hiện trường (mặc định chỉ admin)
        actions: ['view', 'view_all', 'edit', 'delete'],
        routes: ['/tasks'],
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
      {
        key: 'assignments_maintenance',
        label: 'Điều phối bảo trì',
        path: '/assignments/add',
        iconName: 'CalendarOutlined',
        module: 'assignments_maintenance',
        actions: CRUD_ACTIONS,
        routes: ['/assignments', '/assignments/add'],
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
      {
        key: 'projects',
        label: 'Dự án',
        path: '/projects',
        iconName: 'ProjectOutlined',
        module: 'projects',
        actions: CRUD_ACTIONS,
        routes: ['/projects'],
      },
      // Trợ lý tra cứu — drawer mở từ nút trên header (không có trang, ẩn khỏi sidebar).
      // /assistant mở drawer trên trang mặc định. Chỉ có Xem: trợ lý không bao giờ ghi dữ liệu.
      {
        key: 'data_assistant',
        label: 'Trợ lý tra cứu',
        path: '/assistant',
        iconName: 'RobotOutlined',
        module: 'data_assistant',
        actions: ['view'],
        routes: ['/assistant'],
        menuHidden: true,
        // Không phải trang đích: getDefaultRoute bỏ qua (tránh /assistant → trang mặc định → /assistant)
        noPage: true,
      },
      // Thông báo đẩy của chuông (điện thoại / máy tính) — không có trang, chỉ là ô trên ma trận Vai trò.
      // Xem = được bật và nhận trên thiết bị của mình. Cài đặt chung: Hệ thống → Cài đặt.
      {
        key: 'web_push',
        label: 'Thông báo đẩy',
        iconName: 'BellOutlined',
        module: 'web_push',
        actions: ['view'],
        menuHidden: true,
        noPage: true,
      },
      // Hỏi bot Telegram / Zalo về tài liệu ở Tài nguyên (Hướng dẫn vận hành, Tài liệu kỹ thuật) — không có trang,
      // không phải quyền vào web (kỹ thuật viên vẫn không vào web). Xem = được hỏi bot.
      {
        key: 'bot_doc_search',
        label: 'Tra cứu tài liệu qua bot',
        iconName: 'FileSearchOutlined',
        module: 'bot_doc_search',
        actions: ['view'],
        menuHidden: true,
        noPage: true,
      },
    ],
  },
  {
    key: 'section:overview',
    label: 'Tổng quan',
    // Icon chỉ dùng cho ma trận phân quyền (sidebar hiện tiêu đề chữ)
    iconName: 'BarChartOutlined',
    section: true,
    children: [
      {
        key: 'construction_overview',
        label: 'Dự án & Hạng mục nhỏ',
        path: '/construction-mgmt/overview',
        iconName: 'FundProjectionScreenOutlined',
        module: 'construction_overview',
        actions: ['view'],
        routes: ['/construction-mgmt', '/construction-mgmt/overview'],
      },
      {
        key: 'maintenance_overview',
        label: 'Bảo trì',
        path: '/maintenance/overview',
        iconName: 'BarChartOutlined',
        module: 'maintenance_overview',
        actions: ['view'],
        routes: ['/maintenance/overview'],
      },
      {
        key: 'incidents_repairs_overview',
        label: 'Sự cố & Sửa chữa',
        path: '/incidents-repairs/overview',
        iconName: 'BarChartOutlined',
        module: 'incidents_repairs_overview',
        actions: ['view'],
        routes: ['/incidents-repairs', '/incidents-repairs/overview'],
      },
      {
        key: 'hr_overview',
        label: 'Nhân sự',
        path: '/hr/overview',
        iconName: 'TeamOutlined',
        module: 'hr_overview',
        actions: ['view'],
        routes: ['/hr/overview'],
        adminOnly: true,
      },
      {
        key: 'work_report',
        label: 'Báo cáo tổng hợp',
        path: '/work-report',
        iconName: 'FileTextOutlined',
        module: 'work_report',
        actions: ['view', 'edit'],
        routes: ['/work-report'],
        adminOnly: true,
      },
    ],
  },
  {
    key: 'section:assets',
    label: 'Công trình & tài sản',
    // Icon chỉ dùng cho ma trận phân quyền (sidebar hiện tiêu đề chữ)
    iconName: 'BuildOutlined',
    section: true,
    children: [
      {
        key: 'customers',
        label: 'Khách hàng',
        path: '/customers',
        iconName: 'ContactsOutlined',
        module: 'customers',
        actions: CRUD_ACTIONS,
        routes: ['/customers'],
      },
      {
        key: 'buildings',
        label: 'Công trình bảo trì',
        path: '/buildings/list',
        iconName: 'BuildOutlined',
        module: 'buildings',
        actions: CRUD_ACTIONS,
        routes: ['/buildings', '/buildings/list'],
      },
      {
        key: 'equipment',
        label: 'Thiết bị bảo trì',
        path: '/equipment',
        iconName: 'DatabaseOutlined',
        module: 'equipment',
        actions: CRUD_ACTIONS,
        routes: ['/equipment'],
      },
      {
        key: 'warranty',
        label: 'Công trình bảo hành',
        path: '/maintenance/warranty-projects',
        iconName: 'SafetyOutlined',
        module: 'maintenance_warranty',
        actions: CRUD_ACTIONS,
        routes: ['/maintenance/warranty-projects'],
      },
      {
        key: 'maintenance-group',
        label: 'Hồ sơ bảo trì',
        iconName: 'FileTextOutlined',
        menuKey: '/maintenance',
        children: [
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
            label: 'Lịch sử bảo trì',
            path: '/maintenance/history',
            iconName: 'HistoryOutlined',
            module: 'maintenance_history',
            actions: CRUD_ACTIONS,
            routes: ['/maintenance/history'],
          },
        ],
      },
    ],
  },
  {
    key: 'section:manage',
    label: 'Quản lý',
    // Icon chỉ dùng cho ma trận phân quyền (sidebar hiện tiêu đề chữ)
    iconName: 'SolutionOutlined',
    section: true,
    children: [
      {
        key: 'hr-group',
        label: 'Nhân sự',
        iconName: 'SolutionOutlined',
        menuKey: '/hr-menu',
        adminOnly: true,
        children: [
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
            label: 'Chấm công',
            path: '/hr/attendance',
            iconName: 'CalendarOutlined',
            module: 'hr_attendance',
            actions: CRUD_ACTIONS,
            routes: ['/hr/attendance'],
            adminOnly: true,
          },
          {
            key: 'ot_review',
            label: 'Duyệt OT',
            path: '/hr/ot-review',
            iconName: 'AuditOutlined',
            module: 'ot_review',
            // edit = duyệt / từ chối / chỉnh giờ phiếu OT
            actions: ['view', 'edit'],
            routes: ['/hr/ot-review'],
            adminOnly: true,
          },
          {
            key: 'ot_board',
            label: 'Bảng OT',
            path: '/hr/ot-board',
            iconName: 'TableOutlined',
            module: 'ot_board',
            // edit = chỉnh tay dòng OT / bỏ khóa (xem, xuất, đồng bộ = view)
            actions: ['view', 'edit'],
            routes: ['/hr/ot-board'],
            adminOnly: true,
          },
          {
            key: 'ot_settings',
            label: 'Cài đặt OT',
            path: '/hr/ot-settings',
            iconName: 'FieldTimeOutlined',
            module: 'ot_settings',
            // edit = thông số vận hành; edit_pay = hệ số lương (Nhân sự / Kế toán)
            actions: ['view', 'edit', 'edit_pay'],
            routes: ['/hr/ot-settings'],
            adminOnly: true,
          },
          {
            key: 'travel_allowance',
            label: 'Công tác phí',
            path: '/hr/travel-allowance',
            iconName: 'CarOutlined',
            module: 'travel_allowance',
            // edit = km công trình / cặp công trình / sửa km một ngày; edit_rate = Cài đặt công tác phí
            actions: ['view', 'edit', 'edit_rate'],
            routes: ['/hr/travel-allowance'],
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
        label: 'Công cụ - Dụng cụ',
        path: '/materials',
        iconName: 'InboxOutlined',
        module: 'materials',
        actions: CRUD_ACTIONS,
        routes: ['/materials'],
        // Vai trò Thủ kho (warehouse_keeper): dashboard + materials CRUD
      },
      {
        key: 'events',
        label: 'Sự kiện',
        path: '/events',
        iconName: 'GiftOutlined',
        module: 'events',
        // Sửa = sửa thiệp, thêm khách, check-in; mặc định admin, manager, hr (backend EVENTS_DEFAULT_ROLES)
        actions: CRUD_ACTIONS,
        routes: ['/events'],
        adminOnly: true,
      },
      {
        key: 'announcements',
        label: 'Thông báo',
        path: '/announcements',
        iconName: 'NotificationOutlined',
        module: 'announcements',
        // Thông báo nghỉ lễ / sự kiện cho nhân viên + khách hàng; mặc định admin, manager, hr như Sự kiện
        actions: CRUD_ACTIONS,
        routes: ['/announcements'],
        adminOnly: true,
      },
      {
        key: 'resources-group',
        label: 'Tài nguyên',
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
            label: 'Tài liệu kỹ thuật',
            path: '/resources/system-info',
            iconName: 'ProfileOutlined',
            module: 'resources_system',
            actions: CRUD_ACTIONS,
            routes: ['/resources/system-info'],
          },
          {
            key: 'resources_technical',
            label: 'Hồ sơ công trình',
            path: '/resources/technical',
            iconName: 'FileOutlined',
            module: 'resources_technical',
            actions: CRUD_ACTIONS,
            routes: ['/resources/technical'],
          },
          {
            key: 'resources_system_config',
            label: 'Tài khoản thiết bị',
            path: '/resources/system-config',
            iconName: 'KeyOutlined',
            module: 'resources_system_config',
            actions: CRUD_ACTIONS,
            routes: ['/resources/system-config'],
          },
          {
            key: 'resources_tools',
            label: 'Công cụ kỹ thuật',
            path: '/resources/tools',
            iconName: 'CalculatorOutlined',
            // Tiện ích tính trên trình duyệt, không lưu dữ liệu.
            // Hiện với ai đã xem được ít nhất một mục Tài nguyên — không tạo module quyền mới.
            accessAny: ['resources_operation', 'resources_technical', 'resources_system'],
            routes: ['/resources/tools'],
          },
          {
            key: 'resources_pdf',
            label: 'Chuyển đổi tài liệu',
            path: '/resources/pdf-convert',
            iconName: 'FileSyncOutlined',
            // PDF sang Word / Excel, OCR, dịch (trước là tab của Công cụ kỹ thuật).
            // Cùng luật hiện với Công cụ kỹ thuật — API tools/pdf-convert/ kiểm quyền như cũ.
            accessAny: ['resources_operation', 'resources_technical', 'resources_system'],
            routes: ['/resources/pdf-convert'],
          },
        ],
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
        label: 'Bot nhắn tin',
        path: '/system/telegram',
        iconName: 'SendOutlined',
        module: 'system_telegram',
        actions: ['view', 'edit'],
        routes: ['/system/telegram'],
        adminOnly: true,
      },
      {
        key: 'system_settings',
        label: 'Cài đặt',
        path: '/system/settings',
        // KeyOutlined — khác SettingOutlined của nhóm Hệ thống (tránh trùng icon / share element)
        iconName: 'KeyOutlined',
        module: 'system_settings',
        actions: ['view', 'edit'],
        routes: ['/system/settings'],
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
        // Mục (section) = tiêu đề nhóm của antd, không thu gọn
        if (node.section) {
          return { type: 'group', key: node.key, label: node.label, children }
        }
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
