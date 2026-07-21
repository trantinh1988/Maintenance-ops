import { Button, Progress, Space, Typography } from 'antd'
import { CheckCircleFilled, RightOutlined } from '@ant-design/icons'
import { TYPE_BADGE_COLORS } from '../constants'
import { calcProgress } from '../lib/progress'
import { formatItemDate } from '../lib/fuseSearch'

const { Text } = Typography

const BADGE_STYLES = {
  blue: { bg: '#e6f4ff', fg: '#1677ff' },
  cyan: { bg: '#e6fffb', fg: '#13c2c2' },
  green: { bg: '#f6ffed', fg: '#389e0d' },
  red: { bg: '#fff1f0', fg: '#cf1322' },
  orange: { bg: '#fff7e6', fg: '#d46b08' },
  gold: { bg: '#fffbe6', fg: '#d48806' },
  volcano: { bg: '#fff2e8', fg: '#d4380d' },
  purple: { bg: '#f9f0ff', fg: '#722ed1' },
  magenta: { bg: '#fff0f6', fg: '#c41d7f' },
  geekblue: { bg: '#f0f5ff', fg: '#1d39c4' },
  lime: { bg: '#fcffe6', fg: '#7cb305' },
  processing: { bg: '#e6f4ff', fg: '#0958d9' },
}

export default function SearchResultItem({ item, onGo }) {
  const progress = calcProgress(item)
  const color = TYPE_BADGE_COLORS[item.type] || 'default'
  const badge = BADGE_STYLES[color] || { bg: '#f5f5f5', fg: '#595959' }
  const dateLabel = formatItemDate(item)

  return (
    <div
      className="bot-search-result-item"
      style={{
        padding: '10px 12px',
        borderBottom: '1px solid rgba(0,0,0,0.06)',
        display: 'flex',
        gap: 12,
        alignItems: 'flex-start',
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <Space size={8} wrap style={{ marginBottom: 4 }}>
          <span
            style={{
              display: 'inline-block',
              fontSize: 11,
              fontWeight: 600,
              padding: '1px 8px',
              borderRadius: 4,
              background: badge.bg,
              color: badge.fg,
            }}
          >
            {item.type}
          </span>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {item.status_label || item.status}
          </Text>
          {dateLabel ? (
            <Text type="secondary" style={{ fontSize: 12 }}>
              · Ngày {dateLabel}
            </Text>
          ) : null}
          {progress.completed && (
            <CheckCircleFilled style={{ color: '#52c41a', fontSize: 14 }} />
          )}
        </Space>
        <div
          style={{
            fontWeight: 500,
            fontSize: 14,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={item.title}
        >
          {item.title}
        </div>
        {progress.show && (
          <Progress
            percent={progress.percent}
            size="small"
            status={progress.completed ? 'success' : 'active'}
            style={{ marginTop: 6, marginBottom: 0, maxWidth: 280 }}
          />
        )}
      </div>
      <Button
        type="link"
        size="small"
        icon={<RightOutlined />}
        onClick={() => onGo?.(item)}
        style={{ flexShrink: 0, marginTop: 4 }}
      >
        Đi tới
      </Button>
    </div>
  )
}
