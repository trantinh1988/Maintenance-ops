import { Button, Card, Empty, Tabs } from 'antd'
import { CalendarOutlined, EnvironmentOutlined, RightOutlined, TeamOutlined } from '@ant-design/icons'
import { StatusTag } from '../../../components/ui'
import { toneColor } from '../../incidentsRepairsOverview/overviewModel'
import { LEAVE_TYPE_LABEL, externalSegments, leaveTotal, teamSegments } from '../dashboardModel'

/** Thanh phân bổ + chú thích (dùng cho cả Kỹ thuật và Đội ngoài) */
const SplitBar = ({ head, note, segments, total, label }) => (
  <>
    <div className="cov-dist-head">
      <span>{head}: <b>{total}</b> người</span>
      {note && <span className="cov-muted">{note}</span>}
    </div>
    <div className="cov-dist-bar" role="img" aria-label={label}>
      {total > 0 ? segments.filter((s) => s.value > 0).map((s) => (
        <span
          key={s.key}
          className="cov-dist-seg"
          style={{ flexGrow: s.value, background: toneColor(s.tone) }}
          title={`${s.label}: ${s.value}`}
        />
      )) : <span className="cov-dist-empty" />}
    </div>
    <div className="dash-team-legend">
      {segments.map((s) => (
        <span key={s.key}>
          <i className="cov-dot" style={{ background: toneColor(s.tone) }} />
          {s.label} <b>{s.value}</b>
        </span>
      ))}
    </div>
  </>
)

/** Công trình có người làm hôm nay — bảng kẻ dòng: tên công trình, ai làm, số người */
export const SiteList = ({ sites, totalSites, emptyText }) => (
  <div>
    <div className="dash-team-section-title">
      <EnvironmentOutlined /> Đang ở {totalSites || 0} công trình
    </div>
    {sites.length === 0 ? (
      <div className="cov-muted">{emptyText}</div>
    ) : (
      <ul className="dash-team-table">
        {sites.map((s) => (
          <li key={s.building}>
            <span className="dash-team-row-main">
              <span className="dash-team-row-title" title={s.building}>{s.building}</span>
              <span className="dash-team-row-sub">{s.names}</span>
            </span>
            <span className="dash-team-count" title={`${s.count} người`}>{s.count}</span>
          </li>
        ))}
        {totalSites > sites.length && (
          <li className="is-more">… và {totalSites - sites.length} công trình khác (xem Lịch công tác)</li>
        )}
      </ul>
    )}
  </div>
)

/** Nghỉ phép hôm nay cả công ty (bảng công) — mỗi người một dòng: tên, phòng ban, cả ngày / nửa buổi */
export const LeaveList = ({ total, rows, onOpen }) => (
  <div className="dash-team-leave-block">
    <div className="dash-team-section-title">
      <CalendarOutlined /> Nghỉ phép hôm nay: {total} người
      <Button type="link" size="small" className="dash-team-more" onClick={onOpen}>
        Chấm công <RightOutlined />
      </Button>
    </div>
    {rows.length === 0 ? (
      <div className="cov-muted">Hôm nay không ai nghỉ phép</div>
    ) : (
      <ul className="dash-team-table">
        {rows.map((p) => (
          <li key={p.user_id}>
            <span className="dash-team-row-main">
              <span className="dash-team-row-title">{p.full_name}</span>
              <span className="dash-team-row-sub">{p.department}</span>
            </span>
            <StatusTag tone={p.leave_type === 'FULL_DAY' ? 'warning' : 'neutral'}>
              {LEAVE_TYPE_LABEL[p.leave_type] || 'Nghỉ'}
            </StatusTag>
          </li>
        ))}
      </ul>
    )}
  </div>
)

/**
 * Nhân sự hôm nay (HROverviewService.build_day / build_external_day), hai tab:
 *  - Kỹ thuật: ngoài công trình / văn phòng / nghỉ phép, công trình có người và ai làm;
 *  - Đội ngoài: công trình đội ngoài đang làm (theo lưới phân công, khớp Lịch công tác) và ai làm.
 * Dưới hai tab: danh sách nghỉ phép hôm nay của cả công ty (khớp số "Nghỉ phép" của bảng công).
 */
const TeamTodayCard = ({ hr, loading, onOpenOverview, onOpenAttendance, onOpenSchedule }) => {
  const kt = hr?.ky_thuat || {}
  const ext = hr?.doi_ngoai
  const leaves = hr?.leave_list || []

  const ktTab = hr && (
    <div className="dash-team">
      <SplitBar
        head="Kỹ thuật"
        note={`Đi làm theo bảng công: ${hr.attendance?.present ?? 0}`}
        segments={teamSegments(kt)}
        total={kt.total || 0}
        label="Phân bổ kỹ thuật hôm nay"
      />
      <SiteList
        sites={hr.on_site_list || []}
        totalSites={hr.on_site_buildings}
        emptyText="Chưa có kỹ thuật ngoài công trình"
      />
    </div>
  )

  const extTab = ext && (
    <div className="dash-team">
      <SplitBar
        head="Đội ngoài"
        note={ext.after_hours ? 'Sau giờ làm: chỉ tính người có OT' : null}
        segments={externalSegments(ext)}
        total={ext.total || 0}
        label="Phân bổ đội ngoài hôm nay"
      />
      <SiteList
        sites={ext.on_site_list || []}
        totalSites={ext.on_site_buildings}
        emptyText="Hôm nay đội ngoài chưa có lịch ở công trình nào"
      />
      {onOpenSchedule && (
        <Button type="link" size="small" className="dash-team-more" onClick={onOpenSchedule}>
          Xem Lịch công tác <RightOutlined />
        </Button>
      )}
    </div>
  )

  const tabs = [
    ktTab && {
      key: 'ky_thuat',
      label: 'Kỹ thuật',
      children: ktTab,
    },
    extTab && {
      key: 'doi_ngoai',
      label: 'Đội ngoài',
      children: extTab,
    },
  ].filter(Boolean)

  return (
    <Card
      size="small"
      className="cov-card dash-team-card"
      loading={loading}
      title={<span className="cov-card-title"><TeamOutlined /> Nhân sự hôm nay</span>}
      extra={(
        <Button type="link" size="small" onClick={onOpenOverview}>
          Chi tiết <RightOutlined />
        </Button>
      )}
    >
      {tabs.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có dữ liệu" />
      ) : (
        <>
          <Tabs size="small" items={tabs} />
          {hr && <LeaveList total={leaveTotal(hr.attendance)} rows={leaves} onOpen={onOpenAttendance} />}
        </>
      )}
    </Card>
  )
}

export default TeamTodayCard
