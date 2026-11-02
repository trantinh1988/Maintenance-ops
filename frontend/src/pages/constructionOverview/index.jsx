import { Alert, Card, Select, Typography } from 'antd'
import {
  ApartmentOutlined,
  ClockCircleOutlined,
  FieldTimeOutlined,
  ProjectOutlined,
  ScheduleOutlined,
  TeamOutlined,
  WarningOutlined,
  FileDoneOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { PageToolbar, ReloadButton, StatCards } from '../../components/ui'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useConstructionOverview } from './hooks/useConstructionOverview'
import ProjectHealthBoard from './components/ProjectHealthBoard'
import InsightList from './components/InsightList'
import WorkloadChart from './components/WorkloadChart'
import DeadlineList from './components/DeadlineList'
import StatusDistribution from './components/StatusDistribution'
import OwnerLoad from './components/OwnerLoad'
import OnSiteToday from './components/OnSiteToday'
import {
  CONSTRUCTION_STATUS_SEGMENTS,
  PROJECT_STATUS_SEGMENTS,
  buildListPath,
  deadlinePath,
  formatPersonDays,
  sitePath,
} from './overviewModel'
import './overviewBoard.css'

const { Text } = Typography

/**
 * Tổng quan Quản lý công trình — một màn hình trả lời 4 câu hỏi của người quản lý:
 * đang có bao nhiêu việc / việc nào đang có vấn đề / sắp tới hạn gì / người đang ở đâu.
 * Mọi số đều bấm được và mở đúng danh sách đã lọc (cùng bộ lọc kỳ + ?due= ở backend).
 */
const ConstructionOverviewPage = () => {
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const {
    year,
    setYear,
    month,
    setMonth,
    yearOptions,
    monthOptions,
    loading,
    error,
    data,
    canViewProjects,
    canViewConstruction,
    refresh,
  } = useConstructionOverview()

  const period = { year, month }
  const proj = data?.projects
  const cw = data?.construction
  const today = data?.workload?.today
  const goList = (target, query) => navigate(buildListPath(target, query, period))

  if (!canViewProjects && !canViewConstruction) {
    return (
      <Card size="small">
        <Text type="secondary">Bạn chưa có quyền xem Dự án hoặc Hạng mục nhỏ.</Text>
      </Card>
    )
  }

  const kpis = [
    canViewProjects && {
      key: 'p_active',
      label: 'Dự án đang chạy',
      value: proj?.active,
      tone: 'info',
      icon: <ProjectOutlined />,
      hint: proj ? `TB đã xong ${proj.avg_progress}% · KH ${proj.avg_planned_progress}%` : null,
      go: () => goList('projects', { status: 'in_progress' }),
    },
    canViewProjects && {
      key: 'p_behind',
      label: 'Chậm tiến độ',
      value: proj?.behind,
      tone: proj?.behind ? 'danger' : 'neutral',
      icon: <WarningOutlined />,
      hint: proj ? `${proj.overdue_tasks} công việc quá hạn` : null,
      go: () => goList('projects', { behind_schedule: 'true' }),
    },
    canViewProjects && {
      key: 'p_overdue',
      label: 'Quá hạn kết thúc',
      value: proj?.overdue,
      tone: proj?.overdue ? 'danger' : 'neutral',
      icon: <ClockCircleOutlined />,
      hint: proj ? `${proj.ending_soon} sắp hết hạn (14 ngày)` : null,
      go: () => goList('projects', { due: 'overdue' }),
    },
    canViewProjects && {
      key: 'p_accept',
      label: 'Chờ nghiệm thu',
      value: (proj?.by_status?.pending_acceptance || 0) + (proj?.ready_for_acceptance || 0),
      tone: 'warning',
      icon: <FileDoneOutlined />,
      hint: proj?.ready_for_acceptance ? `${proj.ready_for_acceptance} đủ 100% chưa gửi` : 'Đã gửi chờ chủ đầu tư',
      go: () => goList('projects', { status: 'pending_acceptance' }),
    },
    canViewConstruction && {
      key: 'c_open',
      label: 'Hạng mục đang mở',
      value: cw?.open,
      tone: 'info',
      icon: <ApartmentOutlined />,
      hint: cw ? `Hoàn thành ${cw.completion_rate}% trong kỳ` : null,
      go: () => goList('construction', { status: 'in_progress' }),
    },
    canViewConstruction && {
      key: 'c_overdue',
      label: 'Hạng mục quá hạn',
      value: cw?.overdue,
      tone: cw?.overdue ? 'danger' : 'neutral',
      icon: <FieldTimeOutlined />,
      hint: cw ? `${cw.ending_soon} sắp hết hạn (7 ngày)` : null,
      go: () => goList('construction', { due: 'overdue' }),
    },
    {
      key: 'onsite',
      label: 'Tại công trình hôm nay',
      value: today?.headcount,
      suffix: 'người',
      tone: 'neutral',
      icon: <TeamOutlined />,
      hint: today ? `${today.sites?.length || 0} công trình có người` : null,
    },
    {
      key: 'days',
      label: `Ngày công ${year}`,
      value: data
        ? formatPersonDays((data.workload?.total_project_days || 0) + (data.workload?.total_construction_days || 0))
        : null,
      tone: 'neutral',
      icon: <ScheduleOutlined />,
      hint: data
        ? [
            canViewProjects && `DA ${formatPersonDays(data.workload.total_project_days)}`,
            canViewConstruction && `HM ${formatPersonDays(data.workload.total_construction_days)}`,
          ].filter(Boolean).join(' · ')
        : null,
    },
  ].filter(Boolean)

  const kpiByKey = Object.fromEntries(kpis.map((k) => [k.key, k]))
  const workloadSeries = [
    canViewProjects && 'project_days',
    canViewConstruction && 'construction_days',
  ].filter(Boolean)

  return (
    <div className={`cov-page${isMobile ? ' is-mobile' : ''}`}>
      <PageToolbar
        left={
          <>
            <Select
              value={year}
              onChange={setYear}
              options={yearOptions}
              style={{ width: 96 }}
              aria-label="Năm"
            />
            <Select
              value={month ?? undefined}
              onChange={(v) => setMonth(v ?? null)}
              options={monthOptions}
              style={{ width: 130 }}
              placeholder="Cả năm"
              allowClear
              aria-label="Tháng"
            />
            {!isMobile && (
              <Text type="secondary" className="cov-scope-note">
                Tính cả việc đang thi công từ kỳ trước
              </Text>
            )}
          </>
        }
        right={<ReloadButton onClick={refresh} loading={loading} />}
      />

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}

      <StatCards
        loading={loading && !data}
        items={kpis}
        onItemClick={(key) => kpiByKey[key]?.go?.()}
      />

      <div className="cov-grid">
        {canViewProjects ? (
          <div className="cov-span-8">
            <ProjectHealthBoard
              rows={data?.health}
              counts={proj?.health_counts}
              total={proj?.health_total || 0}
              loading={loading}
              onOpenProject={(row) => navigate(`/projects/${row.id}`)}
              onOpenList={() => goList('projects')}
            />
          </div>
        ) : (
          <div className="cov-span-8">
            <OnSiteToday today={today} loading={loading} onOpen={(s) => navigate(sitePath(s))} />
          </div>
        )}
        <div className="cov-span-4">
          <InsightList
            items={data?.insights}
            loading={loading}
            onOpen={(item) => goList(item.target, item.query)}
          />
        </div>

        <div className="cov-span-8">
          <WorkloadChart
            workload={data?.workload}
            visibleSeries={workloadSeries}
            loading={loading}
            selectedMonth={month}
          />
        </div>
        <div className="cov-span-4">
          <DeadlineList
            items={data?.deadlines}
            days={data?.thresholds?.deadline_days || 14}
            loading={loading}
            onOpen={(item) => navigate(deadlinePath(item))}
          />
        </div>

        <div className="cov-span-4">
          <Card size="small" className="cov-card" title={<span className="cov-card-title">Phân bố trạng thái</span>}>
            {canViewProjects && (
              <StatusDistribution
                title="Dự án"
                segments={PROJECT_STATUS_SEGMENTS}
                counts={proj?.by_status}
                onSelect={(status) => goList('projects', { status })}
              />
            )}
            {canViewConstruction && (
              <StatusDistribution
                title="Hạng mục nhỏ"
                segments={CONSTRUCTION_STATUS_SEGMENTS}
                counts={cw?.by_status}
                onSelect={(status) => goList('construction', { status })}
              />
            )}
          </Card>
        </div>
        {canViewProjects && (
          <div className="cov-span-4">
            <OnSiteToday today={today} loading={loading} onOpen={(s) => navigate(sitePath(s))} />
          </div>
        )}
        <div className={canViewProjects ? 'cov-span-4' : 'cov-span-8'}>
          <OwnerLoad
            rows={data?.owners}
            showProjects={canViewProjects}
            showConstruction={canViewConstruction}
            loading={loading}
          />
        </div>
      </div>
    </div>
  )
}

export default ConstructionOverviewPage
