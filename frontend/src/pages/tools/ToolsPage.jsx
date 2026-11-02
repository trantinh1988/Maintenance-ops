import { useState } from 'react'
import { Card, Tabs } from 'antd'
import {
  ApartmentOutlined,
  FileSyncOutlined,
  KeyOutlined,
  PercentageOutlined,
  ThunderboltOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { readToolDraft } from '../../utils/toolDraft'
import BandwidthTool from './BandwidthTool'
import PasswordTool from './PasswordTool'
import PdfConvertTool from './pdfConvert'
import SubnetTool from './SubnetTool'
import TaxTool from './TaxTool'
import UpsTool from './UpsTool'
import { useSaveToolDraft } from './useToolDraft'
import './tools.css'

/**
 * Công cụ tính trên trình duyệt (thông số nhập giữ trong phiên đăng nhập).
 * Riêng chuyển PDF gửi file lên máy chủ (pdf2docx / pdfplumber), file xóa sau 1 giờ.
 */
const TOOLS = [
  { key: 'subnet', icon: <ApartmentOutlined />, label: 'Mạng IP', Component: SubnetTool },
  { key: 'ups', icon: <ThunderboltOutlined />, label: 'UPS & ắc quy', Component: UpsTool },
  { key: 'bandwidth', icon: <VideoCameraOutlined />, label: 'Băng thông & lưu trữ', Component: BandwidthTool },
  { key: 'tax', icon: <PercentageOutlined />, label: 'Tính VAT', Component: TaxTool },
  { key: 'password', icon: <KeyOutlined />, label: 'Tạo mật khẩu', Component: PasswordTool },
  { key: 'pdf', icon: <FileSyncOutlined />, label: 'PDF sang Word / Excel', Component: PdfConvertTool },
]

function readTab() {
  const saved = readToolDraft(useAuthStore.getState().user?.id, 'tab')
  return TOOLS.some((tool) => tool.key === saved) ? saved : 'subnet'
}

export default function ToolsPage() {
  const [tab, setTab] = useState(readTab)
  useSaveToolDraft('tab', tab)

  return (
    <Card className="tools-page">
      <Tabs
        className="tools-tabs"
        activeKey={tab}
        onChange={setTab}
        items={TOOLS.map(({ key, icon, label, Component }) => ({
          key,
          label: (
            <span>
              {icon} {label}
            </span>
          ),
          children: <Component />,
        }))}
      />
    </Card>
  )
}
