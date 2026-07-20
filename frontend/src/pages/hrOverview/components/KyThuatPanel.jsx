import { Card, Space, Button, Typography } from 'antd'
import { ArrowRightOutlined, ToolOutlined } from '@ant-design/icons'
import OverviewKpiRow from './OverviewKpiRow'

const { Text } = Typography

function KyThuatPanel({
  title = 'Phòng Kỹ thuật',
  cards = [],
  subtitle,
  onOpenSchedule,
  isMobile = false,
  footer = null,
}) {
  return (
    <Card
      size="small"
      className={`construction-overview-section glass hro-ky-thuat-panel${isMobile ? ' is-mobile' : ''}`}
      title={
        <Space size={6}>
          <ToolOutlined />
          <span>{title}</span>
        </Space>
      }
      extra={
        <Button type="link" size="small" onClick={onOpenSchedule} icon={<ArrowRightOutlined />}>
          {isMobile ? 'Lịch' : 'Lịch công tác'}
        </Button>
      }
    >
      <div className="construction-overview-panel-body">
        {subtitle ? (
          <Text type="secondary" className="hro-panel-subtitle">
            {subtitle}
          </Text>
        ) : null}
        <OverviewKpiRow cards={cards} cols={4} isMobile={isMobile} compact />
        {footer}
      </div>
    </Card>
  )
}

export default KyThuatPanel
