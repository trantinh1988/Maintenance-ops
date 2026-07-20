/**
 * Regenerate tab/drawer components: destructure ALL page context keys
 * (avoids false positives from Vietnamese JSX text).
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const outDir = path.join(root, 'src/pages/Maintenance')
const componentsDir = path.join(outDir, 'components')
const backupPath = path.join(outDir, '_Maintenance.jsx.backup')
const pagePath = path.join(outDir, 'MaintenancePage.jsx')

const backup = fs.readFileSync(backupPath, 'utf8').replace(/\r\n/g, '\n')
const lines = backup.split('\n')

const TABS = [
  { name: 'BuildingsTab', fragStart: 3570, fragEnd: 3948 },
  { name: 'PlanBatchesTab', fragStart: 3961, fragEnd: 4392 },
  { name: 'DueTab', fragStart: 4405, fragEnd: 4850 },
  { name: 'OverdueTab', fragStart: 4863, fragEnd: 5316 },
  { name: 'CyclesTab', fragStart: 5329, fragEnd: 5544 },
]

const DRAWERS = [
  { name: 'ScheduleDrawer', start: 5551, end: 5758 },
  { name: 'EditBatchDrawer', start: 5760, end: 5863 },
  { name: 'CycleDrawer', start: 5865, end: 5957 },
]

function sliceLines(start1, end1) {
  return lines.slice(start1 - 1, end1).join('\n')
}

// Read context keys from MaintenancePage.jsx
const page = fs.readFileSync(pagePath, 'utf8')
const ctxMatch = page.match(/const maintenancePageCtx = \{\n([\s\S]*?)\n  \}/)
if (!ctxMatch) throw new Error('maintenancePageCtx not found')
const ctxKeys = ctxMatch[1]
  .split('\n')
  .map((l) => l.trim().replace(/,$/, ''))
  .filter(Boolean)

console.log('Context keys:', ctxKeys.length)

const COMMON_IMPORTS = `import {
  Tag,
  Space,
  Card,
  Row,
  Col,
  Badge,
  Button,
  Empty,
  Drawer,
  Form,
  DatePicker,
  Popconfirm,
  Table,
  Select,
  Input,
  InputNumber,
  Tooltip,
  Alert,
  Statistic,
  Tabs,
} from 'antd'
import {
  ToolOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  WarningOutlined,
  CalendarOutlined,
  FilterOutlined,
  ReloadOutlined,
  SyncOutlined,
  HomeOutlined,
  EditOutlined,
  DeleteOutlined,
  PlusOutlined,
  SearchOutlined,
  EnvironmentOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  AppstoreOutlined,
  RedoOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { OPERATING_YEAR_ALL, TAB_KEYS } from '../constants'
import {
  getCategories,
  getZonesByCategory,
  getZones,
  getBuildingsByCategory,
  formatMaintenanceContractPeriod,
  getMaintenanceScheduleStatus,
  isMaintenanceContractExpired,
} from '../utils'
import { useMaintenancePage } from '../MaintenancePageContext'

const { TextArea } = Input
`

for (const part of [...TABS, ...DRAWERS]) {
  const start = part.fragStart || part.start
  const end = part.fragEnd || part.end
  const chunk = sliceLines(start, end)
  const file = `${COMMON_IMPORTS}
export default function ${part.name}() {
  const {
    ${ctxKeys.join(',\n    ')}
  } = useMaintenancePage()

  return (
${chunk}
  )
}
`
  fs.writeFileSync(path.join(componentsDir, `${part.name}.jsx`), file)
  console.log('Fixed', part.name)
}

console.log('Done')
