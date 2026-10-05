import { useState } from 'react'
import { Tabs, Typography } from 'antd'
import { ApartmentOutlined, KeyOutlined, PercentageOutlined, ThunderboltOutlined, WifiOutlined } from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { readToolDraft } from '../../utils/toolDraft'
import BandwidthTool from './BandwidthTool'
import PasswordTool from './PasswordTool'
import SubnetTool from './SubnetTool'
import TaxTool from './TaxTool'
import UpsTool from './UpsTool'
import { useSaveToolDraft } from './useToolDraft'
import './tools.css'

function readTab() {
  const saved = readToolDraft(useAuthStore.getState().user?.id, 'tab')
  return saved === 'ups' || saved === 'tax' || saved === 'password' || saved === 'bandwidth' ? saved : 'subnet'
}

export default function ToolsPage() {
  const [tab, setTab] = useState(readTab)
  useSaveToolDraft('tab', tab)

  return (
    <div className="tools-page">
      <div className="tools-header">
        <Typography.Title level={4}>Công cụ</Typography.Title>
        <Typography.Text type="secondary">
          Tính subnet, băng thông, công suất UPS, thuế VAT và tạo mật khẩu. Mỗi kết quả xuất được báo cáo PDF.
        </Typography.Text>
      </div>
      <Tabs
        className="tools-tabs"
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: 'subnet',
            label: (
              <span>
                <ApartmentOutlined /> Chia subnet IP
              </span>
            ),
            children: <SubnetTool />,
          },
          {
            key: 'ups',
            label: (
              <span>
                <ThunderboltOutlined /> Công suất UPS
              </span>
            ),
            children: <UpsTool />,
          },
          {
            key: 'tax',
            label: (
              <span>
                <PercentageOutlined /> Tính thuế ngược
              </span>
            ),
            children: <TaxTool />,
          },
          {
            key: 'bandwidth',
            label: (
              <span>
                <WifiOutlined /> Tính băng thông
              </span>
            ),
            children: <BandwidthTool />,
          },
          {
            key: 'password',
            label: (
              <span>
                <KeyOutlined /> Tạo Password
              </span>
            ),
            children: <PasswordTool />,
          },
        ]}
      />
    </div>
  )
}
