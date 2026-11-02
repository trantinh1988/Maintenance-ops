import { Card, Empty } from 'antd'
import { EnvironmentOutlined } from '@ant-design/icons'
import { CHART_SERIES } from '../../../theme'

/** Nhân sự đang ở công trình hôm nay (theo lưới phân công theo ngày), xếp theo số người. */
const OnSiteToday = ({ today, loading, onOpen }) => {
  const sites = today?.sites || []
  const max = Math.max(1, ...sites.map((s) => s.people))
  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !today}
      title={
        <span className="cov-card-title">
          <EnvironmentOutlined /> Tại công trình hôm nay
          <span className="cov-card-count">{today?.headcount ?? 0} người</span>
        </span>
      }
    >
      {sites.length > 0 && (
        <div className="cov-legend">
          <span>
            <i style={{ background: CHART_SERIES.project }} /> Dự án · {today.project_people} người
          </span>
          <span>
            <i style={{ background: CHART_SERIES.construction }} /> Hạng mục nhỏ · {today.construction_people} người
          </span>
        </div>
      )}
      {sites.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Hôm nay chưa phân công ai ra công trình" />
      ) : (
        <ul className="cov-sites">
          {sites.map((s) => (
            <li key={`${s.kind}-${s.id}`}>
              <button type="button" onClick={() => onOpen(s)}>
                <span className="cov-site-name">
                  <span>{s.title}</span>
                  {s.sub && <em>{s.sub}</em>}
                </span>
                <span className="cov-site-bar">
                  <span
                    style={{
                      width: `${(s.people / max) * 100}%`,
                      background: s.kind === 'project' ? CHART_SERIES.project : CHART_SERIES.construction,
                    }}
                  />
                </span>
                <strong>{s.people}</strong>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export default OnSiteToday
