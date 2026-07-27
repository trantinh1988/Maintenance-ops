import {
  AlertOutlined,
  ToolOutlined,
  CalendarOutlined,
} from '@ant-design/icons'

/** Deep-link paths mở form tạo mới (page đọc ?create=1). */
export const QUICK_ACTION_PATHS = {
  incident: '/incidents?create=1',
  repair: '/repairs?create=1',
  maintenance: '/assignments/add?create=1',
}

/**
 * Satellite actions — thứ tự từ dưới lên (fan góc trên-trái).
 * module: ma trận phân quyền (create).
 */
export const QUICK_ACTIONS = [
  {
    key: 'incident',
    label: 'Sự cố mới',
    color: '#F5222D',
    shadow: 'rgba(245, 34, 45, 0.45)',
    Icon: AlertOutlined,
    module: 'incidents',
    path: QUICK_ACTION_PATHS.incident,
    callbackProp: 'openIncidentModal',
  },
  {
    key: 'repair',
    label: 'Sửa chữa',
    color: '#1677FF',
    shadow: 'rgba(22, 119, 255, 0.45)',
    Icon: ToolOutlined,
    module: 'repairs',
    path: QUICK_ACTION_PATHS.repair,
    callbackProp: 'openRepairModal',
  },
  {
    key: 'maintenance',
    label: 'Bảo trì',
    color: '#FAAD14',
    shadow: 'rgba(250, 173, 20, 0.45)',
    Icon: CalendarOutlined,
    module: 'assignments_maintenance',
    path: QUICK_ACTION_PATHS.maintenance,
    callbackProp: 'openMaintenanceModal',
  },
]

/** Main FAB */
export const MAIN_FAB = {
  color: '#531DAB',
  hoverColor: '#391085',
  shadow: 'rgba(83, 29, 171, 0.48)',
}
