import { useMemo, useState } from 'react'
import { Alert, Typography } from 'antd'
import {
  AlertOutlined,
  BuildOutlined,
  ProjectOutlined,
  SafetyCertificateOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import { ReloadButton } from '../../components/ui'
import { useAuthStore } from '../../store/authStore'
import { hasPermission } from '../../utils/permissions'
import { useDashboardOverview } from './hooks/useDashboardOverview'
import WorkGroupCard from './components/WorkGroupCard'
import ScheduleTodayCard from './components/ScheduleTodayCard'
import TeamTodayCard from './components/TeamTodayCard'
import TeamTimelineCard from './components/TeamTimelineCard'
import WorkQueueCard from './components/WorkQueueCard'
import ScheduleDetailModal from './components/ScheduleDetailModal'
import IncidentDetailModal from './components/IncidentDetailModal'
import RepairDetailModal from './components/RepairDetailModal'
import { greeting, schedulePeopleCount, todayLabel, workGroups } from './dashboardModel'
import '../constructionOverview/overviewBoard.css'
import '../incidentsRepairsOverview/irOverview.css'
import './dashboard.css'

const { Text } = Typography

/** Icon nhóm việc — loại việc là phân loại, icon dùng màu thương hiệu (màu dành cho trạng thái) */
const GROUP_ICON = {
  incidents: <AlertOutlined />,
  repairs: <ToolOutlined />,
  maintenance: <SafetyCertificateOutlined />,
  construction: <BuildOutlined />,
  projects: <ProjectOutlined />,
}

/**
 * Trang Hôm nay — cho người quản lý vận hành: toàn đội hôm nay đang làm gì, chỗ nào cần can thiệp.
 * Đọc từ trên xuống, mỗi con số chỉ hiện một lần:
 *   1. Tình hình & cần xử lý: 5 thẻ nhóm việc (Sự cố · Sửa chữa · Bảo trì · Hạng mục nhỏ · Dự án) —
 *      số chính, các dòng đỏ / cam có nút hành động, số phụ (`workGroups` trong dashboardModel);
 *   2. Việc hôm nay (lưới phân công, theo trạng thái, cảnh báo trùng ca) + Hàng đợi sự cố & sửa chữa;
 *   3. Đội kỹ thuật hôm nay: timeline theo người (Lịch công tác hôm nay, cần hr_schedule.view) —
 *      không có quyền thì thẻ Nhân sự hôm nay.
 * Số liệu: /dashboard/overview/ (theo quyền) + /dashboard/schedule-today/ (+ /work-schedule/board/ cho timeline).
 */
const Dashboard = () => {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const userName = user?.full_name || user?.username || ''
  // Timeline đội dùng Lịch công tác (hr_schedule.view); không có quyền thì giữ thẻ Nhân sự hôm nay
  const canBoard = hasPermission(user, 'hr_schedule', 'view')
  const [refreshKey, setRefreshKey] = useState(0)
  const { data, loading, error, updatedAt, schedule, scheduleLoading, refresh, refreshing } =
    useDashboardOverview()

  const [scheduleRecord, setScheduleRecord] = useState(null)
  const [incidentId, setIncidentId] = useState(null)
  const [repairId, setRepairId] = useState(null)

  const go = (path) => navigate(path)
  const inc = data?.incidents
  const rep = data?.repairs
  const hr = data?.hr
  const year = data?.construction_year || dayjs().year()
  const firstLoad = loading && !data

  const groups = useMemo(() => workGroups(data, year), [data, year])
  const alertCount = groups.reduce((n, g) => n + g.alerts.length, 0)
  const dangerCount = groups.reduce((n, g) => n + g.alerts.filter((a) => a.tone === 'danger').length, 0)

  const showQueue = Boolean(inc || rep) || firstLoad
  const showTeamCard = !canBoard && (Boolean(hr) || firstLoad)
  const reloadAll = () => {
    refresh()
    setRefreshKey((k) => k + 1)
  }

  // Dòng phụ lời chào: số liệu toàn công ty hôm nay
  const kt = hr?.ky_thuat
  const summary = [
    todayLabel(),
    schedule.length ? `${schedule.length} việc hôm nay` : null,
    schedule.length ? `${schedulePeopleCount(schedule)} người có lịch` : null,
    kt ? `${kt.on_site || 0} kỹ thuật ngoài công trình` : null,
    hr?.on_site_buildings ? `${hr.on_site_buildings} công trình có người` : null,
  ].filter(Boolean).join(' · ')

  return (
    <div className="cov-page dash-page">
      <div className="dash-hero">
        <div className="dash-hello">
          <span className="dash-hello-title">
            {greeting()}{userName ? `, ${userName}` : ''}
          </span>
          <Text type="secondary" className="dash-hello-sub">
            {summary}
            {updatedAt ? ` · cập nhật ${updatedAt.format('HH:mm')}` : ''}
          </Text>
        </div>
        <ReloadButton onClick={reloadAll} loading={refreshing} />
      </div>

      {error && (
        <Alert
          type="error"
          showIcon
          message="Không tải được số liệu"
          description="Kiểm tra kết nối rồi bấm Làm mới."
          style={{ marginBottom: 12 }}
        />
      )}
      {data?.errors?.length > 0 && (
        <Alert
          type="warning"
          showIcon
          message="Một số khối chưa tải được, đang hiện phần còn lại. Bấm Làm mới để thử lại."
          style={{ marginBottom: 12 }}
        />
      )}

      {/* 1. Tình hình & cần xử lý — 5 nhóm việc */}
      {(firstLoad || groups.length > 0) && (
        <>
          <div className="dash-section-title">
            <span className="dash-section-name">
              <i className={`dash-section-dot${alertCount ? '' : ' is-ok'}`} /> Tình hình & cần xử lý
            </span>
            {!firstLoad && (
              <span className="dash-section-note">
                {alertCount
                  ? `${alertCount} mục cần xử lý${dangerCount ? ` · ${dangerCount} quá hạn / nghiêm trọng` : ''}`
                  : 'Không có việc quá hạn hay tồn đọng'}
              </span>
            )}
          </div>
          <div className="dash-wg-grid">
            {firstLoad
              ? Object.keys(GROUP_ICON).map((k) => <WorkGroupCard key={k} loading />)
              : groups.map((g) => <WorkGroupCard key={g.key} group={g} icon={GROUP_ICON[g.key]} onGo={go} />)}
          </div>
        </>
      )}

      {/* 2. Việc hôm nay + Hàng đợi */}
      <div className="cov-grid dash-row dash-row-pair">
        <div className={showQueue ? 'cov-span-7' : 'cov-span-12'}>
          <ScheduleTodayCard
            items={schedule}
            loading={scheduleLoading}
            onItemClick={setScheduleRecord}
            onSeeAll={() => go('/reports/employee')}
          />
        </div>
        {showQueue && (
          <div className="cov-span-5">
            <WorkQueueCard
              incidents={inc}
              repairs={rep}
              loading={firstLoad}
              onOpenIncident={setIncidentId}
              onOpenRepair={setRepairId}
              onGo={go}
            />
          </div>
        )}
      </div>

      {/* 3. Đội kỹ thuật hôm nay */}
      {canBoard && (
        <div className="dash-row-block">
          <TeamTimelineCard hr={hr} refreshKey={refreshKey} onGo={go} />
        </div>
      )}
      {showTeamCard && (
        <div className="cov-grid dash-row">
          <div className="cov-span-6">
            <TeamTodayCard
              hr={hr}
              loading={loading}
              onOpenOverview={() => go('/hr/overview')}
              onOpenAttendance={() => go('/hr/attendance')}
              onOpenSchedule={() => go('/reports/employee')}
            />
          </div>
        </div>
      )}

      <ScheduleDetailModal
        open={scheduleRecord != null}
        record={scheduleRecord}
        onClose={() => setScheduleRecord(null)}
      />
      <IncidentDetailModal
        open={incidentId != null}
        incidentId={incidentId}
        onClose={() => setIncidentId(null)}
      />
      <RepairDetailModal
        open={repairId != null}
        repairId={repairId}
        onClose={() => setRepairId(null)}
      />
    </div>
  )
}

export default Dashboard
