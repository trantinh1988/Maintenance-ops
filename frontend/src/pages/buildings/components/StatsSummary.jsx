import {
  FolderOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  CheckOutlined,
} from '@ant-design/icons'
import StatsChips from './StatsChips'

/**
 * Compact inline stats aligned with the "Công trình" tab header.
 * Counts derived from flat buildings list — same logic as before.
 */
const StatsSummary = ({ buildings = [] }) => {
  const buildingsList = Array.isArray(buildings) ? buildings : []

  const categories = buildingsList.filter((b) => b && b.building_type === 'category').length
  const zones = buildingsList.filter((b) => b && b.building_type === 'zone').length
  const buildingCount = buildingsList.filter((b) => b && b.building_type === 'building').length
  const activeCount = buildingsList.filter(
    (b) => b && b.building_type === 'building' && b.status === 'active'
  ).length

  const items = [
    { key: 'categories', value: categories, label: 'Danh mục', color: '#1890ff', icon: <FolderOutlined /> },
    { key: 'zones', value: zones, label: 'Khu vực', color: '#52c41a', icon: <EnvironmentOutlined /> },
    { key: 'buildings', value: buildingCount, label: 'Công trình', color: '#722ed1', icon: <HomeOutlined /> },
    { key: 'active', value: activeCount, label: 'Đang hoạt động', color: '#13c2c2', icon: <CheckOutlined /> },
  ]

  return <StatsChips items={items} aria-label="Thống kê công trình" />
}

export default StatsSummary
