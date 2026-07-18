import { Button, Space } from 'antd'
import {
  FolderOutlined,
  EnvironmentOutlined,
  HomeOutlined,
} from '@ant-design/icons'

const QuickAddButtons = ({ canCreate, onShowModal }) => {
  if (!canCreate) return null

  return (
    <Space>
      <Button
        type="primary"
        icon={<FolderOutlined />}
        onClick={() => onShowModal('category')}
        className="btn-ripple"
        style={{
          background: 'linear-gradient(135deg, #1890ff 0%, #096dd9 100%)',
          border: 'none',
          boxShadow: '0 4px 12px rgba(24, 144, 255, 0.4)',
          fontWeight: 600,
          transition: 'all 0.3s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.transform = 'translateY(-2px)'
          e.currentTarget.style.boxShadow = '0 6px 16px rgba(24, 144, 255, 0.5)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'translateY(0)'
          e.currentTarget.style.boxShadow = '0 4px 12px rgba(24, 144, 255, 0.4)'
        }}
      >
        + Danh mục
      </Button>
      <Button
        icon={<EnvironmentOutlined />}
        onClick={() => onShowModal('zone')}
        className="btn-ripple"
        style={{
          color: '#52c41a',
          borderColor: '#52c41a',
          fontWeight: 600,
          transition: 'all 0.3s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = '#52c41a'
          e.currentTarget.style.color = '#fff'
          e.currentTarget.style.transform = 'translateY(-2px)'
          e.currentTarget.style.boxShadow = '0 4px 12px rgba(82, 196, 26, 0.4)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent'
          e.currentTarget.style.color = '#52c41a'
          e.currentTarget.style.transform = 'translateY(0)'
          e.currentTarget.style.boxShadow = 'none'
        }}
      >
        + Khu vực
      </Button>
      <Button
        icon={<HomeOutlined />}
        onClick={() => onShowModal('building')}
        className="btn-ripple"
        style={{
          color: '#722ed1',
          borderColor: '#722ed1',
          fontWeight: 600,
          transition: 'all 0.3s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = '#722ed1'
          e.currentTarget.style.color = '#fff'
          e.currentTarget.style.transform = 'translateY(-2px)'
          e.currentTarget.style.boxShadow = '0 4px 12px rgba(114, 46, 209, 0.4)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent'
          e.currentTarget.style.color = '#722ed1'
          e.currentTarget.style.transform = 'translateY(0)'
          e.currentTarget.style.boxShadow = 'none'
        }}
      >
        + Công trình
      </Button>
    </Space>
  )
}

export default QuickAddButtons
