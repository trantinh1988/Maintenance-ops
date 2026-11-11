import { Alert, Card, DatePicker, Segmented, Typography } from 'antd'
import {
  CalendarOutlined,
  CheckCircleOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  StopOutlined,
  TeamOutlined,
  UsergroupAddOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import { PageToolbar, ReloadButton, StatCards } from '../../components/ui'
import { useIsMobile } from '../../hooks/useIsMobile'
import InsightList from '../constructionOverview/components/InsightList'
import TeamTodayCard from './components/TeamTodayCard'
import ExternalTeamCard from './components/ExternalTeamCard'
import DepartmentCard from './components/DepartmentCard'
import MonthTrendChart from './components/MonthTrendChart'
import { useHrOverview } from './hooks/useHrOverview'
import {
  PATHS,
  dayNote,
  fmtNum,
  insightPath,
  leaveCount,
  schedulePath,
} from './overviewModel'
import '../constructionOverview/overviewBoard.css'
import './hrOverview.css'

const { Text } = Typography

/**
 * Tổng quan Nhân sự — trả lời: hôm nay ai đi làm / nghỉ / ở công trình nào,
 * HR cần làm gì (đơn chờ duyệt, bảng công chưa khởi tạo, hợp đồng sắp hết…),
 * và trong tháng nhân lực kỹ thuật phân bổ ra sao. Mọi số bấm được, mở đúng trang nguồn.
 */
const HrOverviewPage = () => {
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const {
    canView, mode, setMode, date, setDate, month, setMonth, loading, data, error, refresh,
  } = useHrOverview()

  if (!canView) {
    return (
      <Card size="small">
        <Text type="secondary">Bạn chưa có quyền xem Tổng quan Nhân sự.</Text>
      </Card>
    )
  }

  const monthMode = mode === 'month'
  const workforce = data?.workforce || {}
  const att = data?.attendance || {}
  const kt = data?.ky_thuat || {}
  const ext = data?.doi_ngoai
  const info = data?.day_info
  const offDay = info && !info.is_working_day
  const focusDate = monthMode ? kt.focus_date : data?.date
  const focusLabel = focusDate ? dayjs(focusDate).format('DD/MM/YYYY') : ''
  const avgHint = monthMode
    ? `TB/ngày · ${att.elapsed_days ?? 0}/${att.working_days ?? 0} ngày làm việc đã qua`
    : null
  const go = (path) => navigate(path)

  const kpis = [
    {
      key: 'active',
      label: 'Đang làm việc',
      value: workforce.active,
      tone: 'info',
      icon: <TeamOutlined />,
      hint: `${workforce.departments ?? 0} phòng ban · ${workforce.probation ?? 0} thử việc`,
      go: () => go(PATHS.employees),
    },
    {
      key: 'present',
      label: monthMode ? 'Đi làm (TB/ngày)' : 'Đi làm',
      value: fmtNum(att.present),
      tone: 'success',
      icon: <CheckCircleOutlined />,
      hint: monthMode
        ? avgHint
        : offDay
          ? 'Ngày nghỉ — không chấm công'
          : att.not_marked
            ? `${att.not_marked} người chưa có ô công`
            : `${att.expected ?? 0} người thuộc bảng công`,
      go: () => go(PATHS.attendance),
    },
    {
      key: 'leave',
      label: monthMode ? 'Nghỉ phép (TB/ngày)' : 'Nghỉ phép',
      value: fmtNum(leaveCount(att)),
      tone: leaveCount(att) > 0 ? 'warning' : 'neutral',
      icon: <CalendarOutlined />,
      hint: monthMode
        ? `Tổng ${fmtNum(att.leave_days_total)} ngày phép trong kỳ đã qua`
        : `${att.leave ?? 0} cả ngày · ${(att.leave_morning ?? 0) + (att.leave_afternoon ?? 0)} nửa buổi${att.comp_off ? ` · ${att.comp_off} nghỉ bù` : ''}${att.absent ? ` · ${att.absent} vắng` : ''}`,
      go: () => go(PATHS.leave),
    },
    {
      key: 'on_site',
      label: monthMode ? 'KT ngoài công trình (TB)' : 'Kỹ thuật ngoài công trình',
      value: fmtNum(kt.on_site),
      suffix: `/${kt.total ?? 0}`,
      tone: 'info',
      icon: <EnvironmentOutlined />,
      hint: monthMode ? avgHint : `${(kt.on_site_list || []).length} công trình`,
      go: () => go(schedulePath(monthMode ? null : data?.date)),
    },
    {
      key: 'at_office',
      label: monthMode ? 'KT ở văn phòng (TB)' : 'Kỹ thuật ở văn phòng',
      value: kt.after_hours && !monthMode ? '—' : fmtNum(kt.at_office),
      tone: 'neutral',
      icon: <HomeOutlined />,
      hint: kt.after_hours && !monthMode ? 'Hết giờ làm việc' : 'Không có lịch, không nghỉ',
    },
    ext && {
      key: 'external',
      label: 'Đội ngoài ở công trình',
      value: ext.on_site,
      suffix: `/${ext.total ?? 0}`,
      tone: 'info',
      icon: <UsergroupAddOutlined />,
      hint: `${(ext.on_site_list || []).length} công trình · ${ext.after_hours ? '—' : (ext.idle ?? 0)} chưa có lịch`,
      go: () => go(schedulePath(data?.date)),
    },
    {
      key: 'terminated',
      label: 'Nghỉ việc trong tháng',
      value: workforce.terminated,
      tone: 'neutral',
      icon: <StopOutlined />,
      go: () => go('/hr/attendance?tab=terminated'),
    },
  ].filter(Boolean)
  const kpiByKey = Object.fromEntries(kpis.map((k) => [k.key, k]))

  return (
    <div className={`cov-page hro-page${isMobile ? ' is-mobile' : ''}`}>
      <PageToolbar
        left={(
          <>
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { label: 'Ngày', value: 'day' },
                { label: 'Tháng', value: 'month' },
              ]}
            />
            {monthMode ? (
              <DatePicker
                picker="month"
                value={month}
                onChange={(v) => v && setMonth(v)}
                allowClear={false}
                format="MM/YYYY"
                style={{ width: 120 }}
              />
            ) : (
              <DatePicker
                value={date}
                onChange={(v) => v && setDate(v)}
                allowClear={false}
                format="DD/MM/YYYY"
                style={{ width: 140 }}
              />
            )}
            {!monthMode && dayNote(info) && <Text type="warning" className="cov-scope-note">{dayNote(info)}</Text>}
            {monthMode && !isMobile && (
              <Text type="secondary" className="cov-scope-note">
                Trung bình chỉ tính ngày làm việc đã qua (bỏ Chủ nhật, ngày lễ)
              </Text>
            )}
          </>
        )}
        right={<ReloadButton onClick={refresh} loading={loading} />}
      />

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}

      <StatCards loading={loading && !data} items={kpis} onItemClick={(key) => kpiByKey[key]?.go?.()} />

      <div className="cov-grid">
        <div className="cov-span-8">
          <TeamTodayCard
            kt={kt}
            dateLabel={focusLabel}
            monthMode={monthMode}
            loading={loading}
            onOpenSchedule={() => go(schedulePath(focusDate))}
            onOpenLeave={() => go(PATHS.leave)}
          />
        </div>
        <div className="cov-span-4">
          <InsightList items={data?.insights || []} loading={loading} onOpen={(item) => go(insightPath(item))} />
        </div>

        {monthMode ? (
          <div className="cov-span-8">
            <MonthTrendChart
              series={data?.daily_series || []}
              total={kt.total || 0}
              focusDate={focusDate}
              loading={loading}
              onSelectDay={(d) => {
                setDate(dayjs(d))
                setMode('day')
              }}
            />
          </div>
        ) : (
          <div className="cov-span-8">
            <ExternalTeamCard
              ext={ext}
              dateLabel={focusLabel}
              loading={loading}
              onOpenSchedule={() => go(schedulePath(data?.date))}
            />
          </div>
        )}
        <div className="cov-span-4">
          <DepartmentCard
            rows={workforce.by_department || []}
            total={workforce.active || 0}
            loading={loading}
            onOpen={() => go(PATHS.departments)}
          />
        </div>
      </div>
    </div>
  )
}

export default HrOverviewPage
