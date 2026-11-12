import {
  FolderOutlined,
  EnvironmentOutlined,
  HomeOutlined,
} from '@ant-design/icons'
import { NODE_TYPE_COLOR } from '../../../theme'

export const getTypeIcon = (type) => {
  switch (type) {
    case 'category':
      return <FolderOutlined style={{ color: NODE_TYPE_COLOR.category, fontSize: 18 }} />
    case 'zone':
      return <EnvironmentOutlined style={{ color: NODE_TYPE_COLOR.zone, fontSize: 18 }} />
    case 'building':
      return <HomeOutlined style={{ color: NODE_TYPE_COLOR.building, fontSize: 18 }} />
    default:
      return <FolderOutlined />
  }
}

export const getTypeLabel = (type) => {
  switch (type) {
    case 'category':
      return 'Danh mục'
    case 'zone':
      return 'Khu vực'
    case 'building':
      return 'Công trình'
    default:
      return type
  }
}

export const getTypeColor = (type) => {
  switch (type) {
    case 'category':
    case 'zone':
    case 'building':
      return NODE_TYPE_COLOR[type]
    default:
      return 'var(--app-gray-666)'
  }
}

export const getNextType = (currentType) => {
  switch (currentType) {
    case 'category':
      return 'zone'
    case 'zone':
      return 'building'
    default:
      return null
  }
}
