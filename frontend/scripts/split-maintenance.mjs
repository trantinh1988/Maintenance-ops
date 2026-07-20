/**
 * Split Maintenance.jsx → MaintenancePage + tab/drawer components via context.
 * Rebuilds page from original lines (no shifting line-number bugs).
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const srcPath = path.join(root, 'src/pages/Maintenance.jsx')
const outDir = path.join(root, 'src/pages/Maintenance')
const componentsDir = path.join(outDir, 'components')

// Restore original monolith if a previous run turned it into a re-export
let raw = fs.readFileSync(srcPath, 'utf8')
if (raw.includes("export { default } from './Maintenance/MaintenancePage'")) {
  const backup = path.join(outDir, '_Maintenance.jsx.backup')
  if (fs.existsSync(backup)) {
    raw = fs.readFileSync(backup, 'utf8')
    console.log('Restored from backup')
  } else {
    throw new Error('Maintenance.jsx already split and no backup found')
  }
}

// Keep backup of original monolith
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, '_Maintenance.jsx.backup'), raw.replace(/\r\n/g, '\n'))

const text = raw.replace(/\r\n/g, '\n')
const lines = text.split('\n') // 0-based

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

const SKIP_IDS = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for',
  'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null',
  'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof',
  'var', 'void', 'while', 'with', 'yield', 'await', 'async', 'of', 'from',
  'as', 'undefined', 'NaN', 'Infinity',
  'React', 'Math', 'Object', 'Array', 'String', 'Number', 'Boolean', 'JSON',
  'Date', 'console', 'window', 'document', 'localStorage', 'Promise', 'Map',
  'Set', 'Error', 'parseInt', 'parseFloat', 'isNaN', 'isFinite',
  'encodeURIComponent', 'decodeURIComponent', 'setTimeout', 'clearTimeout',
  'setInterval', 'clearInterval', 'URL', 'Blob', 'FormData', 'dayjs',
  'TAB_KEYS', 'OPERATING_YEAR_ALL', 'API_ENDPOINTS', 'EXPORT_FILENAMES',
  'DUE_DAYS_THRESHOLD', 'getCategories', 'getZones', 'getZonesByCategory',
  'getBuildingsByZone', 'getBuildingsByCategory', 'findZoneForBuilding',
  'findCategoryForBuilding', 'filterSchedules', 'filterBatchesExcludingStopped',
  'isMaintenanceContractExpired', 'getMaintenanceScheduleStatus',
  'sortOverdueItemsByExpectedDate', 'formatMaintenanceContractPeriod',
  'computeRenewalContractDates', 'calculatePhases', 'processPlanItemsUtil',
  'loadLogoHTML', 'getHeaderCSS', 'generateHeaderHTML', 'fetchFromSchedules',
  'setVisibleInterval', 'getResponseData', 'api', 'message',
  'Tabs', 'Tag', 'Space', 'Card', 'Row', 'Col', 'Badge', 'Button', 'Empty',
  'Modal', 'Drawer', 'Form', 'DatePicker', 'Popconfirm', 'Table', 'Select',
  'Input', 'InputNumber', 'Tooltip', 'Alert', 'Statistic', 'TextArea',
  'ToolOutlined', 'ClockCircleOutlined', 'CheckCircleOutlined', 'WarningOutlined',
  'CalendarOutlined', 'FilterOutlined', 'ReloadOutlined', 'SyncOutlined',
  'HomeOutlined', 'EditOutlined', 'DeleteOutlined', 'PlusOutlined',
  'FileExcelOutlined', 'FilePdfOutlined', 'PrinterOutlined', 'SearchOutlined',
  'EnvironmentOutlined', 'ExclamationCircleOutlined', 'EyeOutlined',
  'AppstoreOutlined', 'RedoOutlined', 'Option',
])

function extractIds(chunk) {
  const ids = new Set()
  const cleaned = chunk
    .replace(/`(?:\\.|[^`])*`/g, ' ')
    .replace(/'(?:\\.|[^'])*'/g, ' ')
    .replace(/"(?:\\.|[^"])*"/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/.*$/gm, ' ')
  const re = /\b([A-Za-z_][A-Za-z0-9_]*)\b/g
  let m
  while ((m = re.exec(cleaned))) {
    const id = m[1]
    if (SKIP_IDS.has(id)) continue
    if (cleaned[m.index - 1] === '.') continue
    ids.add(id)
  }
  return [...ids].sort()
}

function sliceLines(start1, end1) {
  return lines.slice(start1 - 1, end1).join('\n')
}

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
  formatMaintenanceContractPeriod,
} from '../utils'
import { useMaintenancePage } from '../MaintenancePageContext'

const { TextArea } = Input
`

fs.mkdirSync(componentsDir, { recursive: true })

fs.writeFileSync(
  path.join(outDir, 'MaintenancePageContext.jsx'),
  `import { createContext, useContext } from 'react'

export const MaintenancePageContext = createContext(null)

export function useMaintenancePage() {
  const ctx = useContext(MaintenancePageContext)
  if (!ctx) {
    throw new Error('useMaintenancePage must be used within MaintenancePageContext.Provider')
  }
  return ctx
}
`
)

for (const part of [...TABS, ...DRAWERS]) {
  const start = part.fragStart || part.start
  const end = part.fragEnd || part.end
  const chunk = sliceLines(start, end)
  const ids = extractIds(chunk)
  const file = `${COMMON_IMPORTS}
export default function ${part.name}() {
  const {
    ${ids.join(',\n    ')}
  } = useMaintenancePage()

  return (
${chunk}
  )
}
`
  fs.writeFileSync(path.join(componentsDir, `${part.name}.jsx`), file)
  console.log('OK', part.name, 'vars', ids.length)
}

/** Find line index (0-based) of `children:` just above fragStart */
function findChildrenLine(fragStart1) {
  let i = fragStart1 - 2 // line before <>
  while (i >= 0 && !lines[i].includes('children:')) i--
  if (i < 0) throw new Error('children not found near ' + fragStart1)
  return i
}

/** Find closing `),` after fragment end */
function findChildrenClose(fragEnd1) {
  let i = fragEnd1 // 0-based: fragEnd is 1-based inclusive, so next line is fragEnd
  while (i < lines.length && !/^\s*\),?\s*$/.test(lines[i])) i++
  if (i >= lines.length) throw new Error('children close not found after ' + fragEnd1)
  return i
}

// Mark lines to omit / replace
const omit = new Array(lines.length).fill(false)
const injectAt = new Map() // lineIndex -> replacement string (replaces that line; omit range after)

for (const tab of TABS) {
  const cStart = findChildrenLine(tab.fragStart)
  const cEnd = findChildrenClose(tab.fragEnd)
  const indent = lines[cStart].match(/^(\s*)/)[1]
  injectAt.set(cStart, `${indent}children: <${tab.name} />,`)
  for (let i = cStart + 1; i <= cEnd; i++) omit[i] = true
  console.log(`Tab ${tab.name}: replace lines ${cStart + 1}-${cEnd + 1}`)
}

for (const d of DRAWERS) {
  const s = d.start - 1
  const e = d.end - 1
  const indent = lines[s].match(/^(\s*)/)[1]
  injectAt.set(s, `${indent}<${d.name} />`)
  for (let i = s + 1; i <= e; i++) omit[i] = true
  console.log(`Drawer ${d.name}: replace lines ${d.start}-${d.end}`)
}

const outLines = []
for (let i = 0; i < lines.length; i++) {
  if (injectAt.has(i)) {
    outLines.push(injectAt.get(i))
    continue
  }
  if (omit[i]) continue
  outLines.push(lines[i])
}

let page = outLines.join('\n')

// Fix imports for new location
page = page
  .replaceAll("from '../utils/api'", "from '../../utils/api'")
  .replaceAll("from '../utils/apiCache'", "from '../../utils/apiCache'")
  .replaceAll("from '../utils/visibilityPoll'", "from '../../utils/visibilityPoll'")
  .replaceAll("from '../utils/reportLogo'", "from '../../utils/reportLogo'")
  .replaceAll("from '../hooks/useModulePermission'", "from '../../hooks/useModulePermission'")
  .replaceAll("from './Maintenance/constants'", "from './constants'")
  .replaceAll("from './Maintenance/utils'", "from './utils'")
  .replaceAll("from './Maintenance/hooks'", "from './hooks'")

const importBlock = `import { MaintenancePageContext } from './MaintenancePageContext'
import BuildingsTab from './components/BuildingsTab'
import PlanBatchesTab from './components/PlanBatchesTab'
import DueTab from './components/DueTab'
import OverdueTab from './components/OverdueTab'
import CyclesTab from './components/CyclesTab'
import ScheduleDrawer from './components/ScheduleDrawer'
import EditBatchDrawer from './components/EditBatchDrawer'
import CycleDrawer from './components/CycleDrawer'
import './maintenance.css'
`

if (!page.includes("from './hooks'")) {
  throw new Error('hooks import not found after rewrite')
}
page = page.replace(/from '\.\/hooks'\n/, `from './hooks'\n${importBlock}`)

page = page.replace('const Maintenance = () => {', 'const MaintenancePage = () => {')
page = page.replace('export default Maintenance', 'export default MaintenancePage')

page = page.replace(
  `<Tabs
          className="maintenance-tabs maintenance-page-tabs"
          activeKey={activeTab}`,
  `<Tabs
          className="maintenance-tabs maintenance-page-tabs"
          destroyInactiveTabPane
          activeKey={activeTab}`
)

// Collect bindings for context
const pageLines = page.split('\n')
const bindings = new Set()
let inComponent = false
for (const line of pageLines) {
  if (line.includes('const MaintenancePage = () => {')) inComponent = true
  if (!inComponent) continue
  if (line.trim().startsWith('return (')) break

  let m = line.match(/^\s*const\s+\{([^}]+)\}\s*=/)
  if (m) {
    m[1].split(',').forEach((p) => {
      const name = p.trim().split(':')[0].trim().split('=')[0].trim()
      if (name && /^[A-Za-z_]/.test(name)) bindings.add(name)
    })
    continue
  }
  m = line.match(/^\s*const\s+\[([^\]]+)\]\s*=/)
  if (m) {
    m[1].split(',').forEach((p) => {
      const name = p.trim().replace(/^\.\.\./, '')
      if (name && /^[A-Za-z_]/.test(name)) bindings.add(name)
    })
    continue
  }
  m = line.match(/^\s*const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/)
  if (m) bindings.add(m[1])
  m = line.match(/^\s*function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/)
  if (m) bindings.add(m[1])
}

// Always include navigate/searchParams from hooks at top of component
;['navigate', 'searchParams', 'setSearchParams', 'canView', 'canCreate', 'canEdit', 'canDelete', 'form', 'batchForm', 'cycleForm'].forEach((k) =>
  bindings.add(k)
)

const ctxKeys = [...bindings].filter((k) => k !== 'maintenancePageCtx').sort()
console.log('Context keys:', ctxKeys.length)

const returnMarker = `  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>`

if (!page.includes(returnMarker)) {
  throw new Error('return marker not found')
}

const ctxObject = `  const maintenancePageCtx = {
    ${ctxKeys.join(',\n    ')},
  }

`

page = page.replace(
  returnMarker,
  `${ctxObject}  return (
    <MaintenancePageContext.Provider value={maintenancePageCtx}>
    <div className="maintenance-page" style={{ background: 'transparent', minHeight: '100%' }}>`
)

const closeNeedle = `    </div>
  )
}

export default MaintenancePage`
const closeRepl = `    </div>
    </MaintenancePageContext.Provider>
  )
}

export default MaintenancePage`

if (!page.includes(closeNeedle)) {
  throw new Error('close marker not found')
}
page = page.replace(closeNeedle, closeRepl)

fs.writeFileSync(path.join(outDir, 'MaintenancePage.jsx'), page)
fs.writeFileSync(
  path.join(root, 'src/pages/Maintenance.jsx'),
  `export { default } from './Maintenance/MaintenancePage'\n`
)

fs.writeFileSync(
  path.join(outDir, 'maintenance.css'),
  `/* Page-scoped styles for Kế hoạch bảo trì */
.maintenance-page {
  background: transparent;
  min-height: 100%;
}

.maintenance-page .maintenance-stat-card {
  border-radius: 12px;
}
`
)

console.log('Done. MaintenancePage.jsx + components written.')
