import { Empty, Tag, Typography } from 'antd'
import { WarningOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'

const { Text } = Typography

const OverdueCardList = ({ overdue, overdueTotal }) => {
  if (!overdue?.length) {
    return <Empty description="Không có phiếu quá hạn" className="materials-m-empty" />
  }

  return (
    <div className="materials-m-overdue">
      <div className="materials-m-overdue-summary">
        Tổng {Math.max(overdue.length, overdueTotal || 0)} phiếu quá hạn
      </div>
      <div className="materials-m-card-list">
        {overdue.map((r) => (
          <div key={r.id} className="materials-m-card is-overdue">
            <div className="materials-m-card-title-row">
              <span className="materials-slip-link">{r.code || '—'}</span>
              <Tag color="error" icon={<WarningOutlined />}>
                Quá hạn
              </Tag>
            </div>
            <div className="materials-m-card-meta">
              <div className="materials-m-card-title-row">
                <span className="materials-asset-name">{r.asset_name}</span>
                <span className="materials-asset-code">{r.asset_code}</span>
              </div>
              <Text strong>{r.borrower_name || '—'}</Text>
              <Text type="danger" strong>
                Hạn trả:{' '}
                {r.expected_return_at
                  ? dayjs(r.expected_return_at).format('DD/MM/YYYY HH:mm')
                  : '—'}
              </Text>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default OverdueCardList
