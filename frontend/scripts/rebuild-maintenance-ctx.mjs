/**
 * Rebuild maintenancePageCtx using 2-space indent = top-level in component body.
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const outDir = path.join(root, 'src/pages/Maintenance')
const pagePath = path.join(outDir, 'MaintenancePage.jsx')
const backupPath = path.join(outDir, '_Maintenance.jsx.backup')
const componentsDir = path.join(outDir, 'components')

let page = fs.readFileSync(pagePath, 'utf8').replace(/\r\n/g, '\n')
const backup = fs.readFileSync(backupPath, 'utf8').replace(/\r\n/g, '\n')
const backupLines = backup.split('\n')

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

function sliceBackup(start1, end1) {
  return backupLines.slice(start1 - 1, end1).join('\n')
}

function extractTopLevelBindings(source) {
  const lines = source.split('\n')
  const bindings = new Set()
  let inComponent = false

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]
    if (line.includes('const MaintenancePage = () => {')) {
      inComponent = true
      continue
    }
    if (!inComponent) continue
    if (line.startsWith('  const maintenancePageCtx')) break
    if (line.startsWith('  return (')) break

    // Only top-level statements inside component (exactly 2 spaces)
    if (!line.startsWith('  ') || line.startsWith('   ')) continue

    let m = line.match(/^  const \[([^\]]+)\]\s*=/)
    if (m) {
      m[1].split(',').forEach((p) => {
        const name = p.trim().replace(/^\.\.\./, '').split('=')[0].trim()
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) bindings.add(name)
      })
      continue
    }

    m = line.match(/^  const \{/)
    if (m) {
      // Collect until closing } = 
      let buf = line.slice(line.indexOf('{') + 1)
      let d = 1
      let j = idx
      // count braces on first line
      for (const c of buf) {
        if (c === '{') d++
        if (c === '}') d--
      }
      while (d > 0 && j + 1 < lines.length) {
        j++
        const l2 = lines[j]
        for (const c of l2) {
          if (c === '{') d++
          if (c === '}') d--
        }
        buf += '\n' + l2
      }
      // trim trailing } = ...
      const close = buf.lastIndexOf('}')
      const inner = close >= 0 ? buf.slice(0, close) : buf
      const flat = inner.replace(/\{[^}]*\}/g, '')
      flat.split(',').forEach((part) => {
        const t = part.trim()
        if (!t) return
        if (t.startsWith('...')) {
          const rest = t.slice(3).trim()
          if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(rest)) bindings.add(rest)
          return
        }
        const bits = t.split(':')
        const name = (bits.length > 1 ? bits[bits.length - 1] : bits[0]).trim().split('=')[0].trim()
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) bindings.add(name)
      })
      idx = j
      continue
    }

    m = line.match(/^  const ([A-Za-z_][A-Za-z0-9_]*)\s*=/)
    if (m) {
      bindings.add(m[1])
      continue
    }

    m = line.match(/^  function ([A-Za-z_][A-Za-z0-9_]*)\s*\(/)
    if (m) {
      bindings.add(m[1])
      continue
    }
  }

  bindings.delete('maintenancePageCtx')
  bindings.delete('MaintenancePage')
  bindings.delete('null')
  bindings.delete('undefined')
  bindings.delete('true')
  bindings.delete('false')
  // form instances from Form.useForm at 2-space indent: const [form] = Form.useForm()
  return [...bindings].sort()
}

const ctxKeys = extractTopLevelBindings(page)
console.log('Top-level bindings:', ctxKeys.length)
console.log(ctxKeys.join(', '))

const newCtx = `  const maintenancePageCtx = {
    ${ctxKeys.join(',\n    ')},
  }`

const ctxRe = /  const maintenancePageCtx = \{[\s\S]*?\n  \}/
if (!ctxRe.test(page)) throw new Error('ctx block not found')
page = page.replace(ctxRe, newCtx)
fs.writeFileSync(pagePath, page)
console.log('Updated MaintenancePage.jsx context')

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
  let chunk = sliceBackup(start, end)
  const isDrawer = Boolean(part.start)
  // Drawer extracts may start with a comment + <Drawer> (two roots) — wrap in fragment
  if (isDrawer) {
    chunk = chunk
      .split('\n')
      .filter((l) => !/^\s*\{\/\*.*\*\/\}\s*$/.test(l))
      .join('\n')
  }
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
  console.log('Wrote', part.name)
}

console.log('Done')
