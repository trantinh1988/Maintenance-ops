import { Button, Card, Empty } from 'antd'
import { ApartmentOutlined, RightOutlined } from '@ant-design/icons'
import { BRAND } from '../../../theme'

/** Nhân sự đang làm việc theo phòng ban (không gồm Đội ngoài) — thanh ngang tỉ lệ. */
const DepartmentCard = ({ rows = [], total = 0, loading, onOpen }) => {
  const max = Math.max(1, ...rows.map((r) => r.count || 0))
  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !rows.length}
      title={(
        <span className="cov-card-title">
          <ApartmentOutlined /> Theo phòng ban
          <span className="cov-card-count">{total}</span>
        </span>
      )}
      extra={(
        <Button type="link" size="small" onClick={onOpen}>
          Phòng ban <RightOutlined />
        </Button>
      )}
    >
      {rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có nhân viên" />
      ) : (
        <ul className="hro-bars">
          {rows.map((r) => (
            <li key={r.department}>
              <span className="hro-bar-label" title={r.department}>{r.department}</span>
              <span className="hro-bar-track">
                <span
                  className="hro-bar-fill"
                  style={{ width: `${Math.round(((r.count || 0) / max) * 100)}%`, background: BRAND.primary }}
                />
              </span>
              <b className="hro-bar-value">{r.count}</b>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export default DepartmentCard
