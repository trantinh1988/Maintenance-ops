import { useState } from 'react'
import { Card, Tabs } from 'antd'
import {
  ApartmentOutlined,
  BulbOutlined,
  DashboardOutlined,
  KeyOutlined,
  PercentageOutlined,
  ThunderboltOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { readToolDraft } from '../../utils/toolDraft'
import BandwidthTool from './BandwidthTool'
import ElectricityTool from './ElectricityTool'
import PasswordTool from './PasswordTool'
import SubnetTool from './SubnetTool'
import TaxTool from './TaxTool'
import UpsTool from './UpsTool'
import VoltageDropTool from './VoltageDropTool'
import { useSaveToolDraft } from './useToolDraft'
import './tools.css'

/**
 * Công cụ tính trên trình duyệt (thông số nhập giữ trong phiên đăng nhập).
 * Chuyển PDF / dịch tài liệu là trang riêng: Chuyển đổi tài liệu (`PdfConvertPage.jsx`).
 */
const TOOLS = [
  { key: 'subnet', icon: <ApartmentOutlined />, label: 'Mạng IP', Component: SubnetTool },
  { key: 'ups', icon: <ThunderboltOutlined />, label: 'UPS & ắc quy', Component: UpsTool },
  { key: 'vdrop', icon: <DashboardOutlined />, label: 'Tính sụt áp', Component: VoltageDropTool },
  { key: 'electricity', icon: <BulbOutlined />, label: 'Điện năng & tiền điện', Component: ElectricityTool },
  { key: 'bandwidth', icon: <VideoCameraOutlined />, label: 'Băng thông & lưu trữ', Component: BandwidthTool },
  { key: 'tax', icon: <PercentageOutlined />, label: 'Tính VAT', Component: TaxTool },
  { key: 'password', icon: <KeyOutlined />, label: 'Tạo mật khẩu', Component: PasswordTool },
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
