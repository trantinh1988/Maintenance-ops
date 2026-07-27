import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Tabs } from 'antd'
import { DollarOutlined, ToolOutlined } from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { canViewModule } from '../../utils/permissions'
import RepairsPage from './RepairsPage'
import RepairRevenuePage from '../repairRevenue/RepairRevenuePage'
import './repairs.css'
import '../Maintenance/maintenance.css'

const LIST_TAB = 'list'
const REVENUE_TAB = 'revenue'

function resolveActiveTab(searchParams, canRepairs, canRevenue) {
  const requested = searchParams.get('tab') === REVENUE_TAB ? REVENUE_TAB : LIST_TAB
  if (requested === REVENUE_TAB && canRevenue) return REVENUE_TAB
  if (requested === LIST_TAB && canRepairs) return LIST_TAB
  if (canRepairs) return LIST_TAB
  if (canRevenue) return REVENUE_TAB
  return LIST_TAB
}

/**
 * Trang Sửa chữa: tab danh sách + tab Doanh thu (module repairs_revenue).
 */
const RepairsHub = () => {
  const user = useAuthStore((s) => s.user)
  const [searchParams, setSearchParams] = useSearchParams()
  const canRepairs = canViewModule(user, 'repairs')
  const canRevenue = canViewModule(user, 'repairs_revenue')
  const showTabs = canRepairs && canRevenue

  const activeTab = useMemo(
    () => resolveActiveTab(searchParams, canRepairs, canRevenue),
    [searchParams, canRepairs, canRevenue],
  )

  const onTabChange = (key) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (key === REVENUE_TAB) {
        next.set('tab', REVENUE_TAB)
        ;['status', 'start_date', 'end_date', 'search', 'id', 'repair_location'].forEach((k) => {
          next.delete(k)
        })
      } else {
        next.delete('tab')
        next.delete('building_name')
      }
      return next
    }, { replace: true })
  }

  const tabBarItems = [
    canRepairs && {
      key: LIST_TAB,
      label: (
        <div className="equipment-tab-btn equipment-tab-btn-category btn-ripple">
          <ToolOutlined />
          <span>Sửa chữa</span>
        </div>
      ),
    },
    canRevenue && {
      key: REVENUE_TAB,
      label: (
        <div className="equipment-tab-btn equipment-tab-btn-system btn-ripple">
          <DollarOutlined />
          <span>Doanh thu</span>
        </div>
      ),
    },
  ].filter(Boolean)

  return (
    <div className="repairs-hub" style={{ background: 'transparent', minHeight: '100%' }}>
      {showTabs && (
        <Tabs
          className="equipment-page-tabs repairs-page-tabs repairs-hub-tabs"
          activeKey={activeTab}
          onChange={onTabChange}
          items={tabBarItems}
        />
      )}
      {activeTab === REVENUE_TAB ? <RepairRevenuePage /> : <RepairsPage />}
    </div>
  )
}

export default RepairsHub
