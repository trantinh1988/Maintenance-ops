import { Card, Empty } from 'antd'
import { TeamOutlined } from '@ant-design/icons'
import { toneColor } from '../overviewModel'

const Count = ({ value, alert }) => (
  <span className="cov-owner-num">
    <strong>{value}</strong>
    {alert > 0 && (
      <span className="cov-owner-alert" style={{ color: toneColor('danger') }}>
        {alert} trễ
      </span>
    )}
  </span>
)

/**
 * Tải việc theo người phụ trách: dự án đang chạy (QL dự án) và hạng mục đang mở (người phụ trách).
 * Tài khoản đã liên kết hồ sơ nhân viên được tính là một người.
 */
const OwnerLoad = ({ rows = [], showProjects, showConstruction, loading }) => (
  <Card
    size="small"
    className="cov-card"
    loading={loading && !rows.length}
    title={
      <span className="cov-card-title">
        <TeamOutlined /> Theo người phụ trách
      </span>
    }
  >
    {rows.length === 0 ? (
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có việc đang mở có người phụ trách" />
    ) : (
      <div
        className="cov-owners"
        role="table"
        aria-label="Tải việc theo người phụ trách"
        style={{ '--owner-cols': (showProjects ? 1 : 0) + (showConstruction ? 1 : 0) }}
      >
        <div className="cov-owner-row is-head" role="row">
          <span role="columnheader">Người phụ trách</span>
          {showProjects && <span role="columnheader" className="is-num">Dự án đang chạy</span>}
          {showConstruction && <span role="columnheader" className="is-num">Hạng mục đang mở</span>}
        </div>
        {rows.map((r) => (
          <div key={r.key} className="cov-owner-row" role="row">
            <span role="cell" className="cov-owner-name">{r.name || '—'}</span>
            {showProjects && (
              <span role="cell" className="is-num">
                <Count value={r.projects_active} alert={r.projects_alert} />
              </span>
            )}
            {showConstruction && (
              <span role="cell" className="is-num">
                <Count value={r.works_open} alert={r.works_overdue} />
              </span>
            )}
          </div>
        ))}
      </div>
    )}
  </Card>
)

export default OwnerLoad
