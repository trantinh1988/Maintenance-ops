import { Button, Card, Empty } from 'antd'
import {
  CalendarOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  RightOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import { toneColor } from '../../constructionOverview/overviewModel'
import { LEAVE_TYPE_LABEL } from '../overviewModel'

const SEGMENTS = [
  { key: 'on_site', label: 'Ngoài công trình', tone: 'info' },
  { key: 'at_office', label: 'Văn phòng', tone: 'neutral' },
  { key: 'on_leave', label: 'Nghỉ phép', tone: 'warning' },
]

const Column = ({ icon, title, count, tone, children, empty }) => (
  <div className="hro-col">
    <div className="hro-col-head" style={{ '--hro-tone': toneColor(tone) }}>
      {icon}
      <span>{title}</span>
      <b>{count}</b>
    </div>
    {empty ? <div className="cov-muted hro-col-empty">{empty}</div> : children}
  </div>
)

/**
 * Phòng Kỹ thuật trong ngày: ngoài công trình (theo lưới phân công, khớp Lịch công tác) /
 * văn phòng / nghỉ phép. Sau giờ làm hôm nay: ngoài công trình chỉ còn người gắn OT.
 */
const TeamTodayCard = ({ kt = {}, dateLabel, monthMode, loading, onOpenSchedule, onOpenLeave }) => {
  const focus = kt.focus || kt
  const total = kt.total || 0
  const onSiteList = kt.on_site_list || []
  const officeList = kt.at_office_list || []
  const leaveList = kt.on_leave_list || []
  const afterHours = Boolean(kt.after_hours)

  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !kt.total}
      title={(
        <span className="cov-card-title">
          <ToolOutlined /> Phòng Kỹ thuật · {dateLabel}
        </span>
      )}
      extra={(
        <Button type="link" size="small" onClick={onOpenSchedule}>
          Lịch công tác <RightOutlined />
        </Button>
      )}
    >
      <div className="cov-dist-head">
        <span>Tổng: <b>{total}</b> người</span>
        <span className="cov-muted">
          {afterHours
            ? `Sau ${kt.business_hour_end || '17:00'}: chỉ tính người có OT`
            : monthMode ? 'Danh sách theo ngày đang xem trong tháng' : 'Theo lịch còn hiệu lực trong ngày'}
        </span>
      </div>
      <div className="cov-dist-bar" role="img" aria-label="Phân bổ kỹ thuật">
        {total > 0 ? SEGMENTS.filter((s) => (focus[s.key] || 0) > 0).map((s) => (
          <span
            key={s.key}
            className="cov-dist-seg"
            style={{ flexGrow: focus[s.key], background: toneColor(s.tone) }}
            title={`${s.label}: ${focus[s.key]}`}
          />
        )) : <span className="cov-dist-empty" />}
      </div>

      {total === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có nhân viên phòng Kỹ thuật" />
      ) : (
        <div className="hro-cols">
          <Column
            icon={<EnvironmentOutlined />}
            title="Ngoài công trình"
            tone="info"
            count={focus.on_site ?? 0}
            empty={onSiteList.length === 0 ? (kt.on_site_empty_text || 'Không có ai ngoài công trình') : null}
          >
            <ul className="hro-sites">
              {onSiteList.map((row) => (
                <li key={row.building}>
                  <span className="hro-site-name">{row.building}</span>
                  <span className="hro-site-people">{row.full_name}</span>
                </li>
              ))}
            </ul>
          </Column>
          <Column
            icon={<HomeOutlined />}
            title="Văn phòng"
            tone="neutral"
            count={afterHours ? '—' : (focus.at_office ?? 0)}
            empty={afterHours
              ? (kt.office_message || 'Hết giờ làm việc')
              : officeList.length === 0 ? 'Không có ai ở văn phòng' : null}
          >
            <ul className="hro-names">
              {officeList.map((p) => <li key={p.user_id}>{p.full_name}</li>)}
            </ul>
          </Column>
          <Column
            icon={<CalendarOutlined />}
            title="Nghỉ phép"
            tone="warning"
            count={focus.on_leave ?? 0}
            empty={leaveList.length === 0 ? 'Không có ai nghỉ' : null}
          >
            <ul className="hro-names">
              {leaveList.map((p) => (
                <li key={p.user_id}>
                  {p.full_name}
                  {p.leave_type && p.leave_type !== 'FULL_DAY' && p.leave_type !== 'MULTI_DAY' && (
                    <span className="cov-muted"> · {LEAVE_TYPE_LABEL[p.leave_type]}</span>
                  )}
                </li>
              ))}
            </ul>
            {onOpenLeave && (
              <Button type="link" size="small" className="hro-col-link" onClick={onOpenLeave}>
                Đơn nghỉ phép <RightOutlined />
              </Button>
            )}
          </Column>
        </div>
      )}
    </Card>
  )
}

export default TeamTodayCard
