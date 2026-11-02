import { Alert, Card, Select, Typography } from 'antd'
import {
  AlertOutlined,
  ApartmentOutlined,
  BulbOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  DollarOutlined,
  ExclamationCircleOutlined,
  FieldTimeOutlined,
  RetweetOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { PageToolbar, ReloadButton, StatCards } from '../../components/ui'
import { useIsMobile } from '../../hooks/useIsMobile'
import { CHART_SERIES } from '../../theme'
import InsightList from '../constructionOverview/components/InsightList'
import OpenWorkCard from './components/OpenWorkCard'
import TrendChart from './components/TrendChart'
import PeriodResults from './components/PeriodResults'
import RankCard from './components/RankCard'
import RevenueCard from './components/RevenueCard'
import { useIncidentsRepairsOverview } from './hooks/useIncidentsRepairsOverview'
import {
  changePercent,
  dispatchCreatePath,
  formatVndCompact,
  incidentPath,
  insightPath,
  periodLabel,
  periodListPath,
  repairPath,
} from './overviewModel'
import '../constructionOverview/overviewBoard.css'
import './irOverview.css'

const { Text } = Typography

/**
 * Tổng quan Bảo trì & Sửa chữa — trả lời: việc gì đang tồn / quá hạn (thẻ + Cần xử lý, không theo kỳ),
 * việc nào đang mở cần theo dõi, kỳ này làm được bao nhiêu và nhanh hay chậm, phát sinh ở đâu.
 * Mọi số bấm được, mở đúng danh sách nguồn đã lọc (`?attention=` / `?need=` cùng luật backend).
 */
const IncidentsRepairsOverviewPage = () => {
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
    canViewAny,
    refresh,
  } = useIncidentsRepairsOverview()

  if (!canViewAny) {
    return (
      <Card size="small">
        <Text type="secondary">Bạn chưa có quyền xem Bảo trì, Sự cố, Sửa chữa hoặc Doanh thu sửa chữa.</Text>
      </Card>
    )
  }

  const maint = data?.maintenance
  const inc = data?.incidents
  const rep = data?.repairs
  const rev = data?.revenue
  const period = periodLabel(year, month)
  const go = (path) => navigate(path)
  const openPeriod = (target, status) => go(periodListPath(target, { year, month, status }))
  const rounds = maint?.rounds

  const kpis = [
    // Ba thẻ bảo trì = đúng số của trang Kế hoạch (tab Tới hạn / Quá hạn, đếm theo công trình)
    rounds && {
      key: 'm_overdue',
      label: 'Bảo trì quá hạn',
      value: rounds.overdue_buildings,
      suffix: 'CT',
      tone: rounds.overdue_buildings ? 'danger' : 'neutral',
      icon: <ExclamationCircleOutlined />,
      hint: `${rounds.overdue_unplanned_buildings} chưa điều phối · ${rounds.overdue_scheduled_buildings} đã lên lịch trễ`,
      go: () => go('/maintenance/projects?tab=overdue'),
    },
    rounds && {
      key: 'm_due',
      label: `Bảo trì tới hạn ≤ ${maint.due_days} ngày`,
      value: rounds.due_buildings,
      suffix: 'CT',
      tone: rounds.due_buildings ? 'warning' : 'neutral',
      icon: <ClockCircleOutlined />,
      hint: `${rounds.due_systems} hệ thống · ${rounds.need_due_buildings} CT chưa điều phối`,
      go: () => go('/maintenance/projects?tab=due'),
    },
    rounds && {
      key: 'm_active',
      label: 'Bảo trì đang làm',
      value: rounds.in_progress_buildings,
      suffix: 'CT',
      tone: 'info',
      icon: <CalendarOutlined />,
      hint: `${maint.tasks?.active ?? 0} việc trên Điều phối · ${maint.tasks?.today ?? 0} làm hôm nay`,
      go: () => go('/assignments/add?attention=active'),
    },
    inc && {
      key: 'i_open',
      label: 'Sự cố đang mở',
      value: inc.attention?.open,
      tone: inc.attention?.open ? 'warning' : 'neutral',
      icon: <AlertOutlined />,
      hint: `${inc.attention?.unassigned ?? 0} chưa phân công · ${inc.attention?.urgent ?? 0} mức cao`,
      go: () => go('/incidents?attention=open'),
    },
    inc && {
      key: 'i_overdue',
      label: 'Sự cố quá hạn',
      value: inc.attention?.overdue,
      tone: inc.attention?.overdue ? 'danger' : 'neutral',
      icon: <ClockCircleOutlined />,
      hint: 'Quá giờ hẹn hoặc thời hạn theo mức độ',
      go: () => go('/incidents?attention=overdue'),
    },
    rep && {
      key: 'r_open',
      label: 'Sửa chữa đang mở',
      value: rep.attention?.open,
      tone: rep.attention?.open ? 'info' : 'neutral',
      icon: <ToolOutlined />,
      hint: `${rep.attention?.received ?? 0} chờ · ${rep.attention?.in_progress ?? 0} đang làm`,
      go: () => go('/repairs?attention=open'),
    },
    rep && {
      key: 'r_overdue',
      label: 'Sửa chữa quá hẹn',
      value: rep.attention?.overdue,
      tone: rep.attention?.overdue ? 'danger' : 'neutral',
      icon: <FieldTimeOutlined />,
      hint: `${rep.attention?.not_returned ?? 0} xong chờ trả khách`,
      go: () => go('/repairs?attention=overdue'),
    },
    rev && {
      key: 'rev',
      label: `Doanh thu ${period}`,
      value: formatVndCompact(rev.total),
      tone: 'success',
      icon: <DollarOutlined />,
      hint: (() => {
        const change = changePercent(rev.total, rev.previous_total)
        return change == null
          ? `${rev.count} phiếu`
          : `${rev.count} phiếu · ${change >= 0 ? '+' : ''}${change}% cùng kỳ`
      })(),
      go: () => openPeriod('revenue'),
    },
  ].filter(Boolean)
  const kpiByKey = Object.fromEntries(kpis.map((k) => [k.key, k]))

  const trendSeries = [
    inc && { key: 'incidents', label: 'Sự cố phát sinh', color: CHART_SERIES.incident, months: inc.by_month },
    maint && {
      key: 'maintenance',
      label: 'Công trình bảo trì xong',
      color: CHART_SERIES.maintenance,
      months: maint.by_month,
      total: maint.year_buildings,
      totalHint: 'Số công trình khác nhau trong năm (một công trình làm nhiều tháng chỉ tính 1)',
    },
    rep && { key: 'repairs', label: 'Phiếu sửa chữa nhận', color: CHART_SERIES.repair, months: rep.by_month },
  ].filter(Boolean)

  const repeatItems = (inc?.repeat || []).map((r) => ({
    key: `${r.building_id}-${r.system_type_id}`,
    label: r.building_name,
    sub: r.system_type_name,
    value: r.count,
    display: `${r.count} lần`,
    row: r,
  }))
  const topBuildingItems = (inc?.top_buildings || []).map((r) => ({
    key: String(r.building_id),
    label: r.building_name,
    value: r.count,
    row: r,
  }))

  return (
    <div className={`cov-page irov-page${isMobile ? ' is-mobile' : ''}`}>
      <PageToolbar
        left={
          <>
            <Select value={year} onChange={setYear} options={yearOptions} style={{ width: 96 }} aria-label="Năm" />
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
                Thẻ và "Cần xử lý" tính mọi việc đang tồn, không theo kỳ
              </Text>
            )}
          </>
        }
        right={<ReloadButton onClick={refresh} loading={loading} />}
      />

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}

      <StatCards loading={loading && !data} items={kpis} onItemClick={(key) => kpiByKey[key]?.go?.()} />

      <div className="cov-grid">
        <div className="cov-span-8">
          <OpenWorkCard
            maintenance={maint}
            incidents={inc}
            repairs={rep}
            loading={loading}
            onOpenIncident={(row) => go(incidentPath(row))}
            onOpenRepair={(row) => go(repairPath(row))}
            onDispatch={(row) => go(dispatchCreatePath(row))}
            onSeeAll={(target) => go(
              target === 'maintenance' ? '/assignments/add?need=all' : `/${target}?attention=open`,
            )}
          />
        </div>
        <div className="cov-span-4">
          <InsightList items={data?.insights || []} loading={loading} onOpen={(item) => go(insightPath(item))} />
        </div>

        <div className="cov-span-8">
          <TrendChart
            year={year}
            series={trendSeries}
            loading={loading}
            selectedMonth={month}
            onSelectMonth={(m) => setMonth(m === month ? null : m)}
          />
        </div>
        <div className="cov-span-4">
          <PeriodResults
            period={period}
            incidents={inc}
            repairs={rep}
            maintenance={maint}
            loading={loading}
            onOpen={openPeriod}
          />
        </div>

        {inc && (
          <div className="cov-span-4">
            <RankCard
              title="Hệ thống lặp lại sự cố"
              icon={<RetweetOutlined />}
              extra={<span className="cov-muted">{inc.repeat_window_days} ngày gần nhất</span>}
              items={repeatItems}
              color={CHART_SERIES.incident}
              emptyText="Không có hệ thống nào lặp lại sự cố"
              loading={loading}
              onSelect={(item) => go(`/incidents?view=list&attention=repeat&building_ids=${item.row.building_id}`)}
              footer={repeatItems.length > 0 && (
                <div className="irov-note">
                  <BulbOutlined /> Nên kiểm tra nguyên nhân gốc hoặc đề xuất sửa chữa / thay thế.
                </div>
              )}
            />
          </div>
        )}
        {inc && (
          <div className="cov-span-4">
            <RankCard
              title={`Công trình nhiều sự cố · ${period}`}
              icon={<ApartmentOutlined />}
              items={topBuildingItems}
              color={CHART_SERIES.incident}
              emptyText={`Chưa có sự cố trong ${period}`}
              loading={loading}
              onSelect={(item) => go(
                `${periodListPath('incidents', { year, month })}&building_ids=${item.row.building_id}`,
              )}
              footer={inc.top_systems?.length > 0 && (
                <div className="irov-note">
                  Hệ thống nhiều nhất: {inc.top_systems.slice(0, 3).map((s) => `${s.system_type_name} (${s.count})`).join(' · ')}
                </div>
              )}
            />
          </div>
        )}
        {rev && (
          <div className={inc ? 'cov-span-4' : 'cov-span-8'}>
            <RevenueCard
              revenue={rev}
              year={year}
              month={month}
              period={period}
              loading={loading}
              onOpen={() => openPeriod('revenue')}
              onOpenMissing={() => go('/repairs?attention=no_cost')}
              onSelectMonth={(m) => setMonth(m === month ? null : m)}
            />
          </div>
        )}
      </div>
    </div>
  )
}

export default IncidentsRepairsOverviewPage
