import { Card } from 'antd'

const AdvancedFilterPanel = ({ visible, children }) => {
  if (!visible) return null

  return (
    <Card
      size="small"
      style={{ marginBottom: 16, backgroundColor: '#f5f5f5' }}
      bodyStyle={{ padding: '16px' }}
    >
      {children}
    </Card>
  )
}

export default AdvancedFilterPanel
