import {
  FolderOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  CheckOutlined,
} from '@ant-design/icons'
import { isCatalogBuilding } from '../utils/treeHelpers'
import StatsChips from './StatsChips'

/**
 * Thống kê Công trình bảo trì.
 * Chỉ đếm công trình nằm dưới Danh mục → Khu vực, cùng quy tắc với badge cột trái.
 */
const StatsSummary = ({ buildings = [] }) => {
  const buildingsList = Array.isArray(buildings) ? buildings : []
  const byId = new Map(
    buildingsList.filter((b) => b && b.id != null).map((b) => [String(b.id), b])
  )
  const catalogBuildings = buildingsList.filter((b) => isCatalogBuilding(b, byId))

  const categories = buildingsList.filter((b) => b && b.building_type === 'category').length
  const zones = buildingsList.filter((b) => b && b.building_type === 'zone').length
  const buildingCount = catalogBuildings.length
  const activeCount = catalogBuildings.filter((b) => b.status === 'active').length

  const items = [
    { key: 'categories', value: categories, label: 'Danh mục', color: '#1890ff', icon: <FolderOutlined /> },
    { key: 'zones', value: zones, label: 'Khu vực', color: '#52c41a', icon: <EnvironmentOutlined /> },
    { key: 'buildings', value: buildingCount, label: 'Công trình', color: '#722ed1', icon: <HomeOutlined /> },
    { key: 'active', value: activeCount, label: 'Đang hoạt động', color: '#13c2c2', icon: <CheckOutlined /> },
  ]

  return <StatsChips items={items} aria-label="Thống kê công trình" />
}

export default StatsSummary
