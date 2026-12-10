import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Alert, Button, Card, Dropdown, Empty, Select, Space, Spin, Tooltip } from 'antd'
import {
  AlertOutlined,
  AppstoreOutlined,
  CalendarOutlined,
  DownOutlined,
  EnvironmentOutlined,
  ExclamationCircleOutlined,
  FileDoneOutlined,
  FileProtectOutlined,
  HistoryOutlined,
  ReloadOutlined,
  RightOutlined,
  SendOutlined,
  ToolOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { StatCards } from '../components/ui'
import { useModulePermission } from '../hooks/useModulePermission'
import { loadSelection } from './buildings/utils/selectionStorage'
import { resolveBuildingsReturnLocation } from './buildings/utils/urlSelection'
import BuildingsPageShell from './buildings/components/BuildingsPageShell'
import DrilldownToolbar from './buildings/components/DrilldownToolbar'
import useBuildingDetail from './buildings/drilldown/useBuildingDetail'
import RoundTrack from './buildings/drilldown/RoundTrack'
import RecentCard from './buildings/drilldown/RecentCard'
import {
  CONTRACT_STATE_META,
  INCIDENT_STATUS,
  STATE_META,
  TASK_STATUS,
  formatDate,
  formatDays,
  paths,
  systemStateText,
  toneColor,
} from './buildings/drilldown/drilldownModel'
import './constructionOverview/overviewBoard.css'
import './maintenanceOverview/maintenanceOverview.css'
import './buildings/buildings.css'
import './buildings/drilldown/drilldown.css'

/**
 * Dashboard công trình — một màn hình trả lời: công trình đang ổn hay có vấn đề, hệ thống nào cần làm gì,
 * tiến độ từng đợt của hợp đồng, và các việc / biên bản / sự cố gần đây. Mọi khối đều mở về trang gốc đã lọc.
 */
const BuildingDashboard = () => {
  const { buildingId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { canCreate: canDispatch } = useModulePermission('assignments_maintenance')
  const { data, loading, error, reload } = useBuildingDetail(buildingId)
  const [zones, setZones] = useState([])
  const [zoneBuildings, setZoneBuildings] = useState([])
  const [selectedZone, setSelectedZone] = useState(null)
  const zonesLoadedRef = useRef(false)

  const b = data?.building
  const h = data?.health || {}
  const systems = data?.systems || []
  const go = (path) => navigate(path, { state: location.state })

  // Bộ chọn Khu vực → Công trình (đổi nhanh sang công trình khác)
  useEffect(() => {
    if (zonesLoadedRef.current) return
    zonesLoadedRef.current = true
    api
      .get('/buildings', { params: { building_type: 'zone', cache_ttl: 300 } })
      .then((res) => setZones(getResponseData(res) || []))
      .catch(() => setZones([]))
  }, [])

  useEffect(() => {
    if (b?.zone_id && selectedZone == null) setSelectedZone(b.zone_id)
  }, [b?.zone_id, selectedZone])

  useEffect(() => {
    if (!selectedZone) return
    api
      .get('/buildings', { params: { building_type: 'building', parent: selectedZone, cache_ttl: 300 } })
      .then((res) => {
        const list = getResponseData(res) || []
        setZoneBuildings([...list].sort((x, y) => (x.name || '').localeCompare(y.name || '', 'vi')))
      })
      .catch(() => setZoneBuildings([]))
  }, [selectedZone])

  const backToList = () => navigate(resolveBuildingsReturnLocation(location.state, loadSelection()))

  const contractSystems = systems.filter((s) => s.contract)
  const attentionSystems = systems.filter((s) => ['overdue', 'due'].includes(s.state))
  const firstUnplanned = systems.find((s) => s.state === 'overdue' && !s.status_row?.scheduled)
  const missingReports = systems.reduce((sum, s) => sum + (s.missing_reports || 0), 0)
  const stateMeta = STATE_META[h.state] || null
  const contractMeta = CONTRACT_STATE_META[h.contract_state] || null

  const cards = data
    ? [
        {
          key: 'state',
          label: 'Tình trạng bảo trì',
          value: stateMeta?.label || (contractSystems.length ? 'Chưa có đợt' : 'Chưa có HĐ'),
          tone: stateMeta?.tone || 'neutral',
          icon: <AlertOutlined />,
          hint:
            h.state === 'overdue'
              ? `Đợt ${h.dot} quá ${Math.abs(h.days)} ngày${h.scheduled ? ` · lịch ${formatDate(h.task_start)}` : ' · chưa điều phối'}`
              : h.state === 'due'
                ? `Đến hạn ${formatDate(h.due_date)}`
                : h.next_start
                  ? `Đợt kế ${formatDate(h.next_start)}`
                  : null,
          go: () => go(h.state === 'overdue' ? paths.overdue(b.id) : paths.plan(b.id)),
        },
        {
          key: 'systems',
          label: 'Hệ thống có HĐ',
          value: `${contractSystems.length}/${systems.length}`,
          tone: h.uncovered_systems?.length ? 'warning' : 'neutral',
          icon: <AppstoreOutlined />,
          hint: h.uncovered_systems?.length ? `Chưa có HĐ: ${h.uncovered_systems.join(', ')}` : 'Mọi hệ thống đều có HĐ',
          go: () => go(paths.contracts()),
        },
        {
          key: 'equipment',
          label: 'Thiết bị',
          value: (h.equipment_qty || 0).toLocaleString('vi-VN'),
          tone: 'neutral',
          icon: <ToolOutlined />,
          hint: `${h.equipment_rows || 0} dòng khai báo`,
          go: () => go(paths.equipment(b.id)),
        },
        {
          key: 'incidents',
          label: 'Sự cố đang mở',
          value: data.open_incidents,
          tone: data.open_incidents ? 'danger' : 'neutral',
          icon: <WarningOutlined />,
          hint: data.incidents.length ? `Gần nhất ${formatDate(data.incidents[0].created_at)}` : 'Chưa có sự cố',
          go: data.incidents[0] ? () => go(paths.incident(data.incidents[0].id)) : null,
        },
        {
          key: 'reports',
          label: `Biên bản ${new Date().getFullYear()}`,
          value: h.reports_year || 0,
          tone: missingReports ? 'warning' : 'neutral',
          icon: <FileDoneOutlined />,
          hint: missingReports ? `${missingReports} đợt xong chưa có biên bản` : 'Đợt xong đều có biên bản',
          go: () => go(missingReports ? paths.missingReports(b.id) : paths.reports(b.id)),
        },
        {
          key: 'contract',
          label: 'Hợp đồng đến',
          value: h.contract_end ? formatDate(h.contract_end) : '—',
          tone: contractMeta?.tone || 'neutral',
          icon: <FileProtectOutlined />,
          hint: contractMeta ? `${contractMeta.label}${h.contract_days_left != null ? ` · ${formatDays(h.contract_days_left).toLowerCase()}` : ''}` : null,
          go: () => go(paths.contracts()),
        },
      ]
    : []
  const cardByKey = Object.fromEntries(cards.map((c) => [c.key, c]))

  // Việc cần làm của công trình, nặng trước
  const todo = useMemo(() => {
    if (!data) return []
    const out = []
    systems.forEach((s) => {
      const r = s.status_row
      if (s.state === 'overdue') {
        out.push({
          key: `o-${s.system_type_id}`,
          tone: 'danger',
          title: `${s.system_type_name}: đợt ${r?.dot} quá hạn ${Math.abs(r?.days || 0)} ngày`,
          sub: r?.scheduled ? `Đã lên lịch ${formatDate(r.task_start)} — trễ so với hạn ${formatDate(r.due_date)}` : 'Chưa có việc trên Điều phối',
          action: r?.scheduled
            ? { label: 'Mở việc', onClick: () => go(paths.task(r.dot_task_id)) }
            : canDispatch
              ? { label: 'Lên lịch', onClick: () => go(paths.dispatch(b.id, s.system_type_id, r?.dot)) }
              : null,
        })
      } else if (s.state === 'due') {
        out.push({
          key: `d-${s.system_type_id}`,
          tone: 'warning',
          title: `${s.system_type_name}: đợt ${r?.dot} đến hạn ${formatDate(r?.due_date)}`,
          sub: r?.scheduled ? `Đã lên lịch ${formatDate(r.task_start)}` : `${formatDays(r?.days)} — chốt lịch với khách hàng`,
          action:
            !r?.scheduled && canDispatch
              ? { label: 'Lên lịch', onClick: () => go(paths.dispatch(b.id, s.system_type_id, r?.dot)) }
              : null,
        })
      }
      if (s.missing_reports) {
        out.push({
          key: `r-${s.system_type_id}`,
          tone: 'warning',
          title: `${s.system_type_name}: ${s.missing_reports} đợt xong chưa có biên bản`,
          sub: 'Tải biên bản ký xác nhận của khách hàng',
          action: { label: 'Tải biên bản', onClick: () => go(paths.missingReports(b.id)) },
        })
      }
      if (s.contract?.state === 'expiring') {
        out.push({
          key: `c-${s.system_type_id}`,
          tone: 'warning',
          title: `${s.system_type_name}: HĐ hết hạn ${formatDate(s.contract.end)}`,
          sub: `${formatDays(s.contract.days_left)} — chuẩn bị gia hạn`,
          action: { label: 'Gia hạn', onClick: () => go(paths.contracts()) },
        })
      }
      if (s.declared && !s.contract) {
        out.push({
          key: `u-${s.system_type_id}`,
          tone: 'neutral',
          title: `${s.system_type_name}: chưa có hợp đồng bảo trì`,
          sub: 'Hệ thống đã khai báo ở công trình',
          action: { label: 'Lập HĐ', onClick: () => go(paths.contracts()) },
        })
      }
    })
    data.incidents
      .filter((i) => i.open)
      .forEach((i) =>
        out.push({
          key: `i-${i.id}`,
          tone: 'danger',
          title: `Sự cố: ${i.title}`,
          sub: `${i.system_type_name || ''} · ${INCIDENT_STATUS[i.status]?.label || i.status}`,
          action: { label: 'Mở', onClick: () => go(paths.incident(i.id)) },
        })
      )
    const rank = { danger: 0, warning: 1, neutral: 2 }
    return out.sort((a, b2) => rank[a.tone] - rank[b2.tone])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, canDispatch])

  const linkMenu = b
    ? {
        items: [
          { key: 'plan', icon: <CalendarOutlined />, label: 'Đợt bảo trì (Kế hoạch)', onClick: () => go(paths.plan(b.id)) },
          { key: 'history', icon: <HistoryOutlined />, label: 'Lịch sử bảo trì', onClick: () => go(paths.history(b.id)) },
          { key: 'reports', icon: <FileDoneOutlined />, label: 'Biên bản bảo trì', onClick: () => go(paths.reports(b.id)) },
          { key: 'equipment', icon: <ToolOutlined />, label: 'Thiết bị', onClick: () => go(paths.equipment(b.id)) },
          { key: 'incident', icon: <WarningOutlined />, label: 'Ghi nhận sự cố mới', onClick: () => go(paths.newIncident()) },
        ],
      }
    : { items: [] }

  const toolbarActions = (
    <Space size={8} wrap>
      <Select
        size="small"
        style={{ width: 170 }}
        placeholder="Khu vực"
        value={selectedZone ?? undefined}
        onChange={(v) => setSelectedZone(v ?? null)}
        options={zones.map((z) => ({ value: z.id, label: z.name }))}
        showSearch
        optionFilterProp="label"
      />
      <Select
        size="small"
        style={{ width: 230 }}
        placeholder="Chọn công trình khác"
        value={zoneBuildings.some((x) => x.id === Number(buildingId)) ? Number(buildingId) : undefined}
        onChange={(v) => go(paths.dashboard(v))}
        showSearch
        optionFilterProp="label"
        options={zoneBuildings.map((x) => ({ value: x.id, label: x.name }))}
      />
      <Button size="small" onClick={() => go(`/buildings/${buildingId}/activity`)}>
        Mọi việc &amp; dòng thời gian
      </Button>
      <Dropdown menu={linkMenu} trigger={['click']}>
        <Button size="small">
          Mở trang <DownOutlined />
        </Button>
      </Dropdown>
      {firstUnplanned && canDispatch && (
        <Button
          size="small"
          type="primary"
          icon={<SendOutlined />}
          onClick={() => go(paths.dispatch(b.id, firstUnplanned.system_type_id, firstUnplanned.status_row?.dot))}
        >
          Lên lịch điều phối
        </Button>
      )}
      <Tooltip title="Làm mới">
        <Button size="small" icon={<ReloadOutlined />} onClick={reload} loading={loading} aria-label="Làm mới" />
      </Tooltip>
    </Space>
  )

  return (
    <BuildingsPageShell>
      <DrilldownToolbar
        backLabel="Quay lại"
        onBack={backToList}
        breadcrumb={[
          { label: 'Công trình bảo trì', onClick: backToList },
          { label: b?.name || 'Dashboard công trình' },
        ]}
        title={b?.name || 'Dashboard công trình'}
        subtitle={
          b ? (
            <>
              <EnvironmentOutlined /> {[b.category_name, b.zone_name, b.address].filter(Boolean).join(' · ')}
              {b.responsible_user ? ` · Phụ trách: ${b.responsible_user}` : ''}
              {b.status !== 'active' && <span className="dd-pill">Ngừng</span>}
            </>
          ) : null
        }
        actions={toolbarActions}
      />

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}

      {loading && !data ? (
        <div className="buildings-drilldown__empty">
          <Spin size="large" />
        </div>
      ) : !data ? (
        <div className="buildings-drilldown__empty">
          <Empty description="Không tìm thấy dữ liệu" />
        </div>
      ) : (
        <div className="dd-body">
          <StatCards items={cards} onItemClick={(key) => cardByKey[key]?.go?.()} />

          <div className="cov-grid">
            <div className="cov-span-8">
              <Card
                size="small"
                className="cov-card dd-card"
                title={
                  <span className="cov-card-title">
                    <AppstoreOutlined /> Hệ thống kỹ thuật
                    <span className="cov-card-count">{systems.length}</span>
                  </span>
                }
                extra={
                  <span className="dd-legend">
                    {['done', 'overdue', 'scheduled_late', 'in_progress', 'due', 'planned', ...(systems.some((s) => s.owed_rounds) ? ['owed'] : [])].map((k) => (
                      <span key={k}>
                        <i style={{ background: toneColor({ done: 'success', overdue: 'danger', scheduled_late: 'warning', in_progress: 'info', due: 'warning', planned: 'neutral', owed: 'danger' }[k]) }} />
                        {{ done: 'Xong', overdue: 'Quá hạn', scheduled_late: 'Lịch trễ', in_progress: 'Đang làm', due: 'Tới hạn', planned: 'Chưa tới', owed: 'Nợ (HĐ hết hạn)' }[k]}
                      </span>
                    ))}
                  </span>
                }
              >
                {systems.length === 0 ? (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="Công trình chưa khai báo hệ thống kỹ thuật"
                  />
                ) : (
                  <div className="dd-systems">
                    {systems.map((s) => {
                      const meta = STATE_META[s.state]
                      const line = systemStateText(s)
                      return (
                        <div key={s.system_type_id} className="dd-system">
                          <button
                            type="button"
                            className="dd-system-main"
                            onClick={() => go(paths.system(b.id, s.system_type_id))}
                          >
                            <span className="dd-system-name">
                              {s.system_type_name}
                              {meta ? (
                                <span className="buildings-state" style={{ '--tone': toneColor(meta.tone) }}>
                                  {meta.label}
                                </span>
                              ) : (
                                <span className="buildings-muted">{s.contract ? '' : 'Chưa có HĐ'}</span>
                              )}
                            </span>
                            <span className="dd-system-line" style={line.tone !== 'neutral' ? { color: toneColor(line.tone) } : undefined}>
                              {line.text}
                            </span>
                            <span className="dd-system-meta">
                              {s.contract
                                ? `Chu kỳ ${s.contract.cycle_months} tháng · HĐ ${formatDate(s.contract.start)} – ${formatDate(s.contract.end)}`
                                : 'Chưa có hợp đồng'}
                              {' · '}
                              {s.equipment_qty.toLocaleString('vi-VN')} thiết bị
                              {s.equipment_attention ? ` (${s.equipment_attention} lỗi / bảo trì)` : ''}
                            </span>
                          </button>
                          <div className="dd-system-track">
                            <RoundTrack
                              rounds={s.rounds}
                              onSelect={(r) =>
                                r.task_id
                                  ? go(paths.task(r.task_id))
                                  : r.status === 'done' && r.has_report === false
                                    ? go(paths.missingReports(b.id))
                                    : go(paths.system(b.id, s.system_type_id))
                              }
                            />
                            <span className="dd-system-progress">
                              {s.total_rounds ? `${s.done_rounds}/${s.total_rounds} đợt` : ''}
                            </span>
                          </div>
                          <Tooltip title="Chi tiết hệ thống">
                            <Button
                              type="text"
                              size="small"
                              icon={<RightOutlined />}
                              onClick={() => go(paths.system(b.id, s.system_type_id))}
                              aria-label="Chi tiết hệ thống"
                            />
                          </Tooltip>
                        </div>
                      )
                    })}
                  </div>
                )}
              </Card>
            </div>

            <div className="cov-span-4">
              <Card
                size="small"
                className="cov-card dd-card"
                title={
                  <span className="cov-card-title">
                    <ExclamationCircleOutlined /> Cần xử lý
                    {todo.length > 0 && <span className="cov-card-count">{todo.length}</span>}
                  </span>
                }
              >
                {todo.length === 0 ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc tồn đọng" />
                ) : (
                  <ul className="dd-todo">
                    {todo.map((t) => (
                      <li key={t.key} style={{ '--tone': toneColor(t.tone) }}>
                        <span className="dd-todo-body">
                          <strong>{t.title}</strong>
                          <span>{t.sub}</span>
                        </span>
                        {t.action && (
                          <Button size="small" type="link" onClick={t.action.onClick}>
                            {t.action.label}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {attentionSystems.length > 0 && (
                  <Button block size="small" style={{ marginTop: 8 }} onClick={() => go(paths.overdue(b.id))}>
                    Xem trên tab Quá hạn / Tới hạn
                  </Button>
                )}
              </Card>
            </div>

            <div className="cov-span-4">
              <RecentCard
                title="Lịch sử bảo trì"
                icon={<HistoryOutlined />}
                empty="Chưa có lần bảo trì nào"
                onViewAll={() => go(paths.history(b.id))}
                items={data.history.map((t) => ({
                  key: t.id,
                  title: `${t.system_type_name || 'Hệ thống'}${t.dot ? ` · Đợt ${t.dot}` : ''}`,
                  sub: t.leader_name || 'Chưa có người phụ trách',
                  side: formatDate(t.start),
                  sideSub: TASK_STATUS[t.status]?.label || t.status,
                  sideTone: TASK_STATUS[t.status]?.tone,
                  onClick: () => go(paths.task(t.id)),
                }))}
              />
            </div>
            <div className="cov-span-4">
              <RecentCard
                title="Biên bản gần đây"
                icon={<FileDoneOutlined />}
                empty="Chưa có biên bản"
                onViewAll={() => go(paths.reports(b.id))}
                extra={missingReports ? <span className="cov-muted" style={{ color: toneColor('warning') }}>Thiếu {missingReports}</span> : null}
                items={data.reports.map((r) => ({
                  key: r.id,
                  title: r.name,
                  sub: `${r.system_type_name || ''}${r.dot ? ` · Đợt ${r.dot}` : ''}`,
                  side: formatDate(r.uploaded_at),
                  onClick: () => go(paths.report(r.id)),
                }))}
              />
            </div>
            <div className="cov-span-4">
              <RecentCard
                title="Sự cố"
                icon={<WarningOutlined />}
                empty="Chưa có sự cố"
                onViewAll={() => go('/incidents')}
                viewAllLabel="Trang sự cố"
                items={data.incidents.map((i) => ({
                  key: i.id,
                  title: i.title,
                  sub: `${i.system_type_name || ''}${i.leader_name ? ` · ${i.leader_name}` : ''}`,
                  side: INCIDENT_STATUS[i.status]?.label || i.status,
                  sideTone: INCIDENT_STATUS[i.status]?.tone,
                  sideSub: formatDate(i.created_at),
                  onClick: () => go(paths.incident(i.id)),
                }))}
              />
            </div>
          </div>
        </div>
      )}
    </BuildingsPageShell>
  )
}

export default BuildingDashboard
