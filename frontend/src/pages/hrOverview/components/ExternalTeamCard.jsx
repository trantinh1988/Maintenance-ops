import { Button, Card, Empty } from 'antd'
import { RightOutlined, TeamOutlined } from '@ant-design/icons'

/**
 * Đội ngoài trong ngày — cùng luật "Ngoài CT" của Kỹ thuật (lưới phân công theo ngày).
 * Đội ngoài không chấm công nên không có nghỉ phép; "Chưa có lịch" = không có việc hôm đó.
 */
const ExternalTeamCard = ({ ext, dateLabel, loading, onOpenSchedule }) => {
  if (!ext) return null
  const sites = ext.on_site_list || []
  const idle = ext.idle_list || []
  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !ext.total}
      title={(
        <span className="cov-card-title">
          <TeamOutlined /> Đội ngoài · {dateLabel}
          <span className="cov-card-count">{ext.on_site ?? 0}/{ext.total ?? 0}</span>
        </span>
      )}
      extra={(
        <Button type="link" size="small" onClick={onOpenSchedule}>
          Lịch công tác <RightOutlined />
        </Button>
      )}
    >
      {ext.total === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có nhân sự Đội ngoài" />
      ) : (
        <div className="hro-cols is-two">
          <div className="hro-col">
            <div className="hro-col-head"><span>Đang ở {sites.length} công trình</span><b>{ext.on_site ?? 0}</b></div>
            {sites.length === 0 ? (
              <div className="cov-muted hro-col-empty">
                {ext.after_hours ? 'Sau giờ làm: không có ai gắn OT' : 'Chưa có lịch ở công trình nào'}
              </div>
            ) : (
              <ul className="hro-sites">
                {sites.map((row) => (
                  <li key={row.building}>
                    <span className="hro-site-name">{row.building}</span>
                    <span className="hro-site-people">{row.full_name}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="hro-col">
            <div className="hro-col-head"><span>Chưa có lịch</span><b>{ext.after_hours ? '—' : (ext.idle ?? 0)}</b></div>
            {ext.after_hours || idle.length === 0 ? (
              <div className="cov-muted hro-col-empty">{ext.after_hours ? 'Hết giờ làm việc' : 'Ai cũng có lịch'}</div>
            ) : (
              <ul className="hro-names">
                {idle.map((p) => <li key={p.user_id}>{p.full_name}</li>)}
              </ul>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}

export default ExternalTeamCard
