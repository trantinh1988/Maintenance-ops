import { Card, Empty } from 'antd'
import {
  BulbOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  InfoCircleOutlined,
  RightOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import { toneColor } from '../overviewModel'

const SEVERITY = {
  danger: { icon: <ExclamationCircleOutlined />, label: 'Cần xử lý ngay' },
  warning: { icon: <WarningOutlined />, label: 'Nên xử lý' },
  info: { icon: <InfoCircleOutlined />, label: 'Lưu ý' },
}

/**
 * Gợi ý việc cần làm, do backend suy ra từ số liệu (services/construction_overview._insights).
 * Mỗi mục mở đúng danh sách đã lọc.
 */
const InsightList = ({ items = [], loading, onOpen }) => (
  <Card
    size="small"
    className="cov-card"
    loading={loading && !items.length}
    title={
      <span className="cov-card-title">
        <BulbOutlined /> Cần xử lý
        {items.length > 0 && <span className="cov-card-count">{items.length}</span>}
      </span>
    }
  >
    {items.length === 0 ? (
      <Empty
        image={<CheckCircleOutlined style={{ fontSize: 32, color: toneColor('success') }} />}
        imageStyle={{ height: 36 }}
        description="Không có việc tồn đọng trong kỳ"
      />
    ) : (
      <ul className="cov-insights">
        {items.map((item) => {
          const sev = SEVERITY[item.severity] || SEVERITY.info
          const tone = item.severity === 'info' ? 'neutral' : item.severity
          return (
            <li key={item.key}>
              <button
                type="button"
                className="cov-insight"
                style={{ '--insight-tone': toneColor(tone) }}
                onClick={() => onOpen(item)}
                aria-label={`${sev.label}: ${item.title} (${item.count})`}
              >
                <span className="cov-insight-icon">{sev.icon}</span>
                <span className="cov-insight-body">
                  <span className="cov-insight-title">{item.title}</span>
                  <span className="cov-insight-msg">{item.message}</span>
                </span>
                <span className="cov-insight-count">{item.count}</span>
                <RightOutlined className="cov-insight-go" />
              </button>
            </li>
          )
        })}
      </ul>
    )}
  </Card>
)

export default InsightList
