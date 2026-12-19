import { Alert, Card, Select, Typography } from 'antd'
import {
  ApartmentOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  FileExclamationOutlined,
  FileProtectOutlined,
  HomeOutlined,
  ScheduleOutlined,
  SyncOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { PageToolbar, ReloadButton, StatCards } from '../../components/ui'
import { useIsMobile } from '../../hooks/useIsMobile'
import InsightList from '../constructionOverview/components/InsightList'
import StatusDistribution from '../constructionOverview/components/StatusDistribution'
import { useMaintenanceOverview } from './hooks/useMaintenanceOverview'
import AttentionBoard from './components/AttentionBoard'
import RoundsChart from './components/RoundsChart'
import BreakdownTable from './components/BreakdownTable'
import FollowUpCard from './components/FollowUpCard'
import {
  ROUND_SEGMENTS,
  STATE_SEGMENTS,
  buildPath,
  buildingPath,
  formatDate,
  formatDays,
  percent,
} from './overviewModel'
import '../constructionOverview/overviewBoard.css'
import './maintenanceOverview.css'

const { Text } = Typography

/** Tab trang Kế hoạch tương ứng mỗi nhóm của bảng "Công trình cần xử lý" */
const ATTENTION_QUERY = {
  overdue: { tab: 'overdue' },
  due: { tab: 'due' },
  owed: { tab: 'owed' },
}

/**
 * Tổng quan Quản lý bảo trì — trả lời: đang theo dõi bao nhiêu công trình / chỗ nào trễ, sắp tới hạn /
 * kỳ này làm được bao nhiêu, có biên bản chưa / hợp đồng nào sắp hết. Mọi số bấm được.
 */
const MaintenanceOverviewPage = () => {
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
    canViewBuildings,
    canViewPlans,
    canViewReports,
    refresh,
  } = useMaintenanceOverview()

  const period = { year, month }
  const go = (target, query) => navigate(buildPath(target, query, period))
  const openBuilding = (row) => (canViewBuildings ? navigate(buildingPath(row)) : null)

  if (!canViewBuildings && !canViewPlans) {
    return (
      <Card size="small">
        <Text type="secondary">Bạn chưa có quyền xem Công trình bảo trì hoặc Kế hoạch bảo trì.</Text>
      </Card>
    )
  }

  const c = data?.compliance
  const p = data?.period
  const ct = data?.contracts
  const pf = data?.portfolio
  const scope = month ? `T${month}/${year}` : `năm ${year}`

  const kpis = [
    canViewPlans && {
      key: 'overdue',
      label: 'Quá hạn',
      value: c?.overdue_buildings,
      suffix: 'CT',
      tone: c?.overdue_buildings ? 'danger' : 'neutral',
      icon: <ExclamationCircleOutlined />,
      hint: c ? `${c.overdue_unplanned_buildings} chưa điều phối · ${c.overdue_scheduled_buildings} đã lên lịch` : null,
      go: () => go('plans', { tab: 'overdue' }),
    },
    canViewPlans && {
      key: 'due',
      label: `Tới hạn ≤ ${c?.due_days || 20} ngày`,
      value: c?.due_buildings,
      suffix: 'CT',
      tone: c?.due_buildings ? 'warning' : 'neutral',
      icon: <ClockCircleOutlined />,
      hint: c ? `${c.due_buckets.d7} CT còn ≤ 7 ngày · ${c.unplanned_buildings} CT tới/quá hạn chưa điều phối` : null,
      go: () => go('plans', { tab: 'due' }),
    },
    canViewPlans && {
      key: 'in_progress',
      label: 'Đang bảo trì',
      value: c?.in_progress_buildings,
      suffix: 'CT',
      tone: 'info',
      icon: <SyncOutlined />,
      // Đang làm = có người trên lưới + đã tới ngày làm (cùng bước «Đang làm» của Điều phối)
      hint: c ? `Có người trên lưới + đã tới ngày làm · ${c.scheduled_buildings ?? 0} CT khác đã lên lịch (Lên lịch / Có người làm)` : null,
      go: () => go('plans', { tab: 'plan', trang_thai: 'in_progress', all_dots: 1 }),
    },
    canViewPlans && {
      key: 'done',
      label: `Hoàn thành ${scope}`,
      value: p ? `${p.done}/${p.total}` : null,
      tone: 'success',
      icon: <CheckCircleOutlined />,
      hint: p ? `${p.completion_rate}% đợt · đúng hạn ${p.on_time_rate}%` : null,
      go: () => go('plans', { tab: 'plan', trang_thai: 'done', all_dots: 1 }),
    },
    canViewPlans && {
      key: 'reports',
      label: 'Đợt xong thiếu biên bản',
      value: p?.missing_report,
      tone: p?.missing_report ? 'warning' : 'neutral',
      icon: <FileExclamationOutlined />,
      hint: p ? `Đã có biên bản ${p.report_rate}% đợt xong` : null,
      go: canViewReports ? () => go('reports', { missing: '1' }) : null,
    },
    {
      key: 'contracts',
      label: `HĐ hết hạn ≤ ${ct?.expiring_days || 60} ngày`,
      value: ct ? ct.expiring_buildings + ct.expired_buildings : null,
      suffix: 'CT',
      tone: ct?.expired_buildings ? 'danger' : ct?.expiring_buildings ? 'warning' : 'neutral',
      icon: <FileProtectOutlined />,
      hint: ct ? `${ct.expired_buildings} CT đã hết hạn chưa gia hạn · ${ct.active} HĐ hiệu lực` : null,
      go: canViewPlans ? () => go('plans', { tab: 'buildings', hd_status: ct?.expired_buildings ? 'expired' : 'expiring' }) : null,
    },
    canViewBuildings && {
      key: 'buildings',
      label: 'Công trình hoạt động',
      value: pf?.active_buildings,
      tone: 'neutral',
      icon: <HomeOutlined />,
      hint: pf ? `${pf.buildings_with_contract} có HĐ · ${pf.equipment.toLocaleString('vi-VN')} thiết bị` : null,
      go: () => navigate('/buildings/list'),
    },
  ].filter(Boolean)
  const kpiByKey = Object.fromEntries(kpis.map((k) => [k.key, k]))

  const attentionCounts = c
    ? {
        overdue: c.overdue_buildings,
        due: c.due_buildings,
        owed: c.owed_buildings || 0,
        upcoming: data?.lists?.upcoming?.length || 0,
      }
    : null

  const systemColumns = [
    { key: 'name', label: 'Hệ thống' },
    { key: 'contracts', label: 'HĐ', num: true },
    { key: 'overdue', label: 'Quá hạn', num: true, tone: () => 'danger' },
    { key: 'due', label: 'Tới hạn', num: true, tone: () => 'warning' },
    {
      key: 'period',
      label: `Xong ${month ? `T${month}` : year}`,
      num: true,
      width: '84px',
      render: (r) => (r.period_total ? `${percent(r.period_done, r.period_total)}%` : '—'),
      tone: (r) => (r.period_total && percent(r.period_done, r.period_total) >= 80 ? 'success' : null),
    },
    {
      key: 'equipment',
      label: 'Thiết bị',
      num: true,
      width: '72px',
      render: (r) => (r.equipment ? r.equipment.toLocaleString('vi-VN') : 0),
    },
  ]

  const zoneColumns = [
    {
      key: 'name',
      label: 'Khu vực',
      render: (r) => (
        <span className="mo-cell-name">
          {r.name}
          <em>{r.category_name}</em>
        </span>
      ),
    },
    { key: 'buildings', label: 'CT', num: true, width: '48px' },
    { key: 'overdue', label: 'Quá hạn', num: true, tone: () => 'danger' },
    { key: 'due', label: 'Tới hạn', num: true, tone: () => 'warning' },
    { key: 'in_progress', label: 'Đang làm', num: true, width: '72px', tone: () => 'info' },
  ]

  const lists = data?.lists

  return (
    <div className={`cov-page mo-page${isMobile ? ' is-mobile' : ''}`}>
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
                Năm / tháng áp dụng cho số đợt và biểu đồ; trạng thái trễ hạn tính tới hôm nay
              </Text>
            )}
          </>
        }
        right={<ReloadButton onClick={refresh} loading={loading} />}
      />

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}

      <StatCards loading={loading && !data} items={kpis} onItemClick={(key) => kpiByKey[key]?.go?.()} />

      <div className="cov-grid">
        {canViewPlans && (
          <div className="cov-span-8">
            <AttentionBoard
              lists={lists}
              counts={attentionCounts}
              loading={loading}
              onOpenRow={openBuilding}
              onOpenList={(view) => go('plans', ATTENTION_QUERY[view])}
            />
          </div>
        )}
        <div className={canViewPlans ? 'cov-span-4' : 'cov-span-12'}>
          <InsightList
            items={data?.insights || []}
            loading={loading}
            onOpen={(item) => {
              if (item.target === 'buildings' && !canViewBuildings) return
              if (item.target === 'reports' && !canViewReports) return
              go(item.target, item.query)
            }}
          />
        </div>

        {canViewPlans && (
          <>
            <div className="cov-span-8">
              <RoundsChart
                months={data?.months || []}
                year={year}
                selectedMonth={month}
                loading={loading}
                onSelectMonth={setMonth}
              />
            </div>
            <div className="cov-span-4">
              <Card
                size="small"
                className="cov-card"
                title={
                  <span className="cov-card-title">
                    <ScheduleOutlined /> Phân bố
                  </span>
                }
              >
                <StatusDistribution
                  title={`Công trình theo trạng thái (${c?.tracked_buildings ?? 0} CT có HĐ)`}
                  segments={STATE_SEGMENTS}
                  counts={c?.by_state || {}}
                  onSelect={(key) => {
                    if (ATTENTION_QUERY[key]) go('plans', ATTENTION_QUERY[key])
                    else if (key === 'in_progress') kpiByKey.in_progress?.go?.()
                  }}
                />
                <StatusDistribution
                  title={`Đợt bảo trì ${scope} (theo hệ thống)`}
                  segments={ROUND_SEGMENTS}
                  counts={p || {}}
                  onSelect={(key) => go('plans', { tab: 'plan', trang_thai: key, all_dots: 1 })}
                />
                {p && (
                  <div className="mo-dist-foot">
                    <span>
                      Đúng hạn <strong>{p.on_time}</strong> · trễ <strong>{p.late_done}</strong>
                    </span>
                    <span>
                      Qua ngày bắt đầu chưa làm <strong className={p.late_open ? 'is-danger' : ''}>{p.late_open}</strong>
                    </span>
                  </div>
                )}
              </Card>
            </div>

            <div className="cov-span-6">
              <BreakdownTable
                title="Theo hệ thống"
                icon={<ToolOutlined />}
                rows={data?.by_system || []}
                columns={systemColumns}
                loading={loading}
                empty="Chưa có hợp đồng bảo trì"
                onRowClick={() => go('plans', { tab: 'plan' })}
              />
            </div>
            <div className="cov-span-6">
              <BreakdownTable
                title="Theo khu vực"
                icon={<ApartmentOutlined />}
                rows={data?.by_zone || []}
                columns={zoneColumns}
                loading={loading}
                empty="Chưa có công trình"
                onRowClick={
                  canViewBuildings
                    ? (z) => navigate(`/buildings/list?category=${z.category_id}&zone=${z.id}`)
                    : undefined
                }
              />
            </div>

            <div className="cov-span-6">
              <FollowUpCard
                title="Hợp đồng cần gia hạn"
                icon={<FileProtectOutlined />}
                loading={loading}
                onOpenRow={openBuilding}
                views={[
                  {
                    key: 'expiring',
                    label: `Hết hạn ≤ ${ct?.expiring_days || 60} ngày`,
                    tone: 'warning',
                    rows: lists?.expiring,
                    count: ct?.expiring_buildings,
                    empty: 'Không có hợp đồng sắp hết hạn',
                    renderSide: (r) => ({
                      text: formatDays(r.days_left),
                      sub: `Hết hạn ${formatDate(r.end_date_hd)}`,
                      tone: 'warning',
                    }),
                    onOpenList: () => go('plans', { tab: 'buildings', hd_status: 'expiring' }),
                  },
                  {
                    key: 'expired',
                    label: 'Đã hết hạn',
                    tone: 'danger',
                    rows: lists?.expired,
                    count: ct?.expired_buildings,
                    empty: 'Không có hợp đồng hết hạn chưa gia hạn',
                    renderSide: (r) => ({
                      text: `Hết hạn ${formatDate(r.end_date_hd)}`,
                      sub: formatDays(r.days_left),
                      tone: 'danger',
                    }),
                    onOpenList: () => go('plans', { tab: 'buildings', hd_status: 'expired' }),
                  },
                ]}
              />
            </div>
            <div className="cov-span-6">
              <FollowUpCard
                title={`Đợt xong thiếu biên bản · ${scope}`}
                icon={<FileExclamationOutlined />}
                loading={loading}
                onOpenRow={(row) => (canViewReports ? go('reports', { missing: '1', building_id: row.building_id }) : openBuilding(row))}
                views={[
                  {
                    key: 'missing',
                    label: 'Thiếu biên bản',
                    tone: 'warning',
                    rows: lists?.missing_report,
                    count: p?.missing_report,
                    empty: 'Mọi đợt đã xong đều có biên bản',
                    renderSide: (r) => ({
                      text: r.dot ? `Đợt ${r.dot}` : '—',
                      sub: r.done_date ? `Xong ${formatDate(r.done_date)}` : null,
                      tone: 'neutral',
                    }),
                    onOpenList: canViewReports ? () => go('reports', { missing: '1' }) : null,
                  },
                ]}
              />
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default MaintenanceOverviewPage
