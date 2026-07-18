import {
  FolderOutlined,
  EnvironmentOutlined,
  HomeOutlined,
} from '@ant-design/icons'

export const getTypeIcon = (type) => {
  switch (type) {
    case 'category':
      return <FolderOutlined style={{ color: '#1890ff', fontSize: 18 }} />
    case 'zone':
      return <EnvironmentOutlined style={{ color: '#52c41a', fontSize: 18 }} />
    case 'building':
      return <HomeOutlined style={{ color: '#722ed1', fontSize: 18 }} />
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
      return '#1890ff'
    case 'zone':
      return '#52c41a'
    case 'building':
      return '#722ed1'
    default:
      return '#666'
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
