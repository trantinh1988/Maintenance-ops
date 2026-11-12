import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Progress,
  Row,
  Space,
  Spin,
  Tabs,
  Typography,
} from 'antd'
import {
  AlertOutlined,
  AppstoreOutlined,
  BarChartOutlined,
  CloudServerOutlined,
  DatabaseOutlined,
  HddOutlined,
  InfoCircleOutlined,
  RightOutlined,
  ScheduleOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons'
import api from '../utils/api'
import { PageToolbar, ReloadButton, StatCards, StatusTag, TabLabel } from '../components/ui'
import JobsPanel, { formatTime } from './systemHost/JobsPanel'
import StorageTab from './systemHost/StorageTab'
import useSystemJobs from './systemHost/useSystemJobs'
import {
  formatBytes,
  formatPercent,
  formatUptime,
  shareOf,
  usageColor,
  usageTone,
} from './systemHost/hostFormat'
import { buildMenuTree, pageLabel, topPages } from './systemHost/storageModel'
import './systemHost.css'

const TABS = ['overview', 'storage', 'jobs', 'machine']

/** Thanh mức dùng nhỏ đặt trong thẻ số liệu. */
const UsageBar = ({ percent }) => (
  <Progress
    className="host-usage-bar"
    percent={Math.min(100, Number(percent) || 0)}
    showInfo={false}
    size="small"
    strokeColor={usageColor(percent)}
  />
)

const CardTitle = ({ icon, children }) => (
  <Space size={8}>
    {icon}
    <span>{children}</span>
  </Space>
)

const AlertList = ({ alerts }) => alerts.map((item) => (
  <Alert
    key={item.key}
    type="warning"
    showIcon
    style={{ marginBottom: 8 }}
    message={item.message}
    description={`Từ ${formatTime(item.first_seen_at)}${item.last_sent_at ? ` · đã báo Telegram lúc ${formatTime(item.last_sent_at)}` : ''}`}
  />
))

const DisksCard = ({ disks }) => (
  <Card
    className="glass"
    title={<CardTitle icon={<HddOutlined />}>Ổ đĩa</CardTitle>}
    extra={disks.length ? <Typography.Text type="secondary">{disks.length} ổ</Typography.Text> : null}
  >
    {disks.length === 0 ? (
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa đọc được ổ đĩa" />
    ) : (
      <div className="host-disks">
        {disks.map((disk) => (
          <div className="host-disk" key={disk.mount}>
            <div className="host-disk-top">
              <div className="host-disk-name">
                <span className="host-strong">{disk.mount}</span>
                {[disk.fstype, disk.device].filter(Boolean).length > 0 ? (
                  <span className="host-muted">{[disk.fstype, disk.device].filter(Boolean).join(' · ')}</span>
                ) : null}
              </div>
              {disk.contains_app ? <StatusTag tone="info">Ổ ứng dụng</StatusTag> : null}
            </div>
            <Progress
              percent={Math.min(100, Number(disk.usage_percent) || 0)}
              strokeColor={usageColor(disk.usage_percent)}
              format={() => formatPercent(disk.usage_percent)}
            />
            <div className="host-muted">
              Đã dùng {formatBytes(disk.used_bytes)} · trống {formatBytes(disk.free_bytes)} · tổng {formatBytes(disk.total_bytes)}
            </div>
          </div>
        ))}
      </div>
    )}
  </Card>
)

const SystemHost = () => {
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'overview'
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const { jobs, alerts, loading: jobsLoading, error: jobsError, reload: reloadJobs } = useSystemJobs()

  const openTab = useCallback((key) => {
    const next = new URLSearchParams(params)
    if (key === 'overview') next.delete('tab')
    else next.set('tab', key)
    setParams(next, { replace: true })
  }, [params, setParams])

  const load = useCallback(async (force = false) => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/system/host/', {
        params: force ? { refresh: 1 } : undefined,
      })
      setData(response.data || null)
    } catch (err) {
      const status = err?.response?.status
      setError(status === 403
        ? 'Bạn chưa có quyền xem trang Cấu hình máy chủ.'
        : 'Không tải được cấu hình máy chủ.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load(false)
  }, [load])

  const host = data?.host || {}
  const cpu = host.cpu || {}
  const memory = host.memory
  const disks = Array.isArray(host.disks) ? host.disks : []
  const modules = useMemo(() => (Array.isArray(data?.modules) ? data.modules : []), [data])
  const grand = Number(data?.totals?.total_bytes) || modules.reduce((sum, row) => sum + (Number(row.total_bytes) || 0), 0)
  const appDisk = disks.find((disk) => disk.contains_app)
    || [...disks].sort((a, b) => (Number(b.total_bytes) || 0) - (Number(a.total_bytes) || 0))[0]
  const diskTotal = Number(appDisk?.total_bytes) || 0

  const sections = useMemo(
    () => buildMenuTree(modules, data?.sections, { grand, diskTotal, hideEmpty: true }),
    [modules, data?.sections, grand, diskTotal],
  )
  const biggest = useMemo(() => topPages(modules, 5), [modules])

  const healthyJobs = jobs.filter((row) => row.last_run?.status === 'ok' && !row.stale).length
  const badJobs = jobs.length - healthyJobs

  const stats = [
    {
      key: 'cpu',
      label: 'CPU',
      icon: <ThunderboltOutlined />,
      tone: usageTone(cpu.usage_percent),
      value: formatPercent(cpu.usage_percent),
      hint: Number.isFinite(Number(cpu.usage_percent)) ? <UsageBar percent={cpu.usage_percent} /> : 'Chưa đọc được',
    },
    {
      key: 'ram',
      label: 'RAM',
      icon: <BarChartOutlined />,
      tone: usageTone(memory?.usage_percent),
      value: memory ? formatPercent(memory.usage_percent) : '—',
      hint: memory ? (
        <>
          <UsageBar percent={memory.usage_percent} />
          {formatBytes(memory.used_bytes)} / {formatBytes(memory.total_bytes)}
        </>
      ) : 'Chưa đọc được',
    },
    {
      key: 'disk',
      label: 'Ổ ứng dụng',
      icon: <HddOutlined />,
      tone: usageTone(appDisk?.usage_percent),
      value: appDisk ? formatPercent(appDisk.usage_percent) : '—',
      hint: appDisk ? (
        <>
          <UsageBar percent={appDisk.usage_percent} />
          Trống {formatBytes(appDisk.free_bytes)} / {formatBytes(appDisk.total_bytes)}
        </>
      ) : 'Chưa đọc được',
    },
    {
      key: 'storage',
      label: 'Dữ liệu ứng dụng',
      icon: <DatabaseOutlined />,
      tone: 'neutral',
      value: formatBytes(grand),
      hint: `DB ${formatBytes(data?.totals?.db_bytes)} · File ${formatBytes(data?.totals?.file_bytes)}`,
    },
    {
      key: 'jobs',
      label: 'Tác vụ nền',
      icon: <ScheduleOutlined />,
      tone: jobs.length === 0 ? 'neutral' : badJobs ? 'danger' : 'success',
      value: jobs.length ? `${healthyJobs}/${jobs.length}` : '—',
      hint: badJobs ? `${badJobs} tác vụ cần xem` : 'Đang chạy ổn định',
    },
    {
      key: 'alerts',
      label: 'Cảnh báo đang mở',
      icon: <AlertOutlined />,
      tone: alerts.length ? 'warning' : 'success',
      value: alerts.length,
      hint: alerts.length ? 'Bấm để xem' : 'Không có sự cố',
    },
  ]
  const statTarget = { storage: 'storage', jobs: 'jobs', alerts: 'jobs', cpu: 'machine', ram: 'machine', disk: 'machine' }

  const cpuSpec = [
    cpu.physical_cores ? `${cpu.physical_cores} nhân` : null,
    cpu.logical_cores ? `${cpu.logical_cores} luồng` : null,
    cpu.frequency_mhz ? `${cpu.frequency_mhz} MHz` : null,
  ].filter(Boolean).join(' · ')

  const facts = [
    ['Tên máy', host.hostname],
    ['Hệ điều hành', host.os],
    ['CPU', [cpu.model, cpuSpec].filter(Boolean).join(' · ')],
    ['RAM', memory ? `${formatBytes(memory.used_bytes)} / ${formatBytes(memory.total_bytes)} (còn ${formatBytes(memory.available_bytes)})` : null],
    ['Swap', host.swap?.total_bytes ? `${formatBytes(host.swap.used_bytes)} / ${formatBytes(host.swap.total_bytes)}` : null],
    ['Python / Django', [host.python, host.django].filter(Boolean).join(' / ')],
    ['Database', [data?.database?.engine, data?.database?.name].filter(Boolean).join(' · ')],
    ['Thư mục media', data?.media?.root],
    ['Thời gian chạy', host.uptime_seconds != null ? formatUptime(host.uptime_seconds) : null],
    ['Đọc lúc', data?.collected_at ? formatTime(data.collected_at) : null],
  ].filter(([, value]) => value)

  const infoCard = (
    <Card className="glass" title={<CardTitle icon={<InfoCircleOutlined />}>Thông tin máy</CardTitle>}>
      {facts.length ? (
        <dl className="host-facts">
          {facts.map(([label, value]) => (
            <div className="host-fact" key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa đọc được thông tin máy" />}
    </Card>
  )

  /** Tổng quan dung lượng: theo mục menu + 5 trang lớn nhất. */
  const storageOverview = (
    <Card
      className="glass"
      title={<CardTitle icon={<DatabaseOutlined />}>Dung lượng theo mục menu</CardTitle>}
      extra={(
        <Button type="link" size="small" onClick={() => openTab('storage')}>
          Chi tiết <RightOutlined />
        </Button>
      )}
    >
      {sections.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có số liệu dung lượng" />
      ) : (
        <>
          <div className="host-bars">
            {sections.map((row) => (
              <div className="host-bar-row" key={row.rowKey}>
                <div className="host-bar-head">
                  <span className="host-strong">{row.name}</span>
                  <span>
                    <strong>{formatBytes(row.total_bytes)}</strong>
                    <span className="host-muted"> · {formatPercent(row.share)}</span>
                  </span>
                </div>
                <Progress percent={Math.min(100, row.share || 0)} showInfo={false} size="small" />
              </div>
            ))}
          </div>
          {biggest.length ? (
            <>
              <h4 className="host-subtitle">Trang chiếm nhiều nhất</h4>
              <ol className="host-top">
                {biggest.map((row) => (
                  <li key={row.key}>
                    <span>{pageLabel(row)}</span>
                    <span className="host-muted">
                      {formatBytes(row.total_bytes)} · {formatPercent(shareOf(row.total_bytes, grand))}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          ) : null}
        </>
      )}
    </Card>
  )

  const items = [
    {
      key: 'overview',
      label: <TabLabel icon={<AppstoreOutlined />} label="Tổng quan" />,
      children: (
        <>
          <StatCards
            className="host-stats"
            items={stats}
            loading={loading && !data}
            onItemClick={(key) => statTarget[key] && openTab(statTarget[key])}
          />
          <div className="host-section">
            <AlertList alerts={alerts} />
          </div>
          <Row gutter={[16, 16]} align="top" className="host-section">
            <Col xs={24} xl={14}>{storageOverview}</Col>
            <Col xs={24} xl={10}>
              <DisksCard disks={appDisk ? [appDisk] : []} />
            </Col>
          </Row>
        </>
      ),
    },
    {
      key: 'storage',
      label: <TabLabel icon={<DatabaseOutlined />} label="Dung lượng" />,
      children: <StorageTab data={data} loading={loading} diskTotal={diskTotal} />,
    },
    {
      key: 'jobs',
      label: (
        <TabLabel
          icon={<ScheduleOutlined />}
          label="Tác vụ nền"
          count={badJobs + alerts.length || null}
          tone={badJobs ? 'danger' : 'warning'}
        />
      ),
      children: (
        <>
          <AlertList alerts={alerts} />
          <JobsPanel jobs={jobs} loading={jobsLoading} error={jobsError} onReload={reloadJobs} />
        </>
      ),
    },
    {
      key: 'machine',
      label: <TabLabel icon={<CloudServerOutlined />} label="Máy chủ" />,
      children: (
        <Row gutter={[16, 16]} align="top">
          <Col xs={24} xl={12}>{infoCard}</Col>
          <Col xs={24} xl={12}><DisksCard disks={disks} /></Col>
        </Row>
      ),
    },
  ]

  return (
    <div className="host-page">
      <PageToolbar
        left={(
          <div className="host-ident">
            <CloudServerOutlined className="host-ident-icon" />
            <div className="host-ident-body">
              <div className="host-strong">{host.hostname || 'Máy chủ'}</div>
              <div className="host-muted">
                {[host.os, host.uptime_seconds != null ? `chạy ${formatUptime(host.uptime_seconds)}` : null]
                  .filter(Boolean).join(' · ') || 'Máy đang chạy ứng dụng'}
              </div>
            </div>
          </div>
        )}
        right={(
          <ReloadButton
            loading={loading}
            onClick={() => {
              load(true)
              reloadJobs()
            }}
          />
        )}
      />

      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      {host.warning ? <Alert type="warning" showIcon message={host.warning} style={{ marginBottom: 12 }} /> : null}
      {data?.storage_error ? <Alert type="warning" showIcon message={data.storage_error} style={{ marginBottom: 12 }} /> : null}

      <Spin spinning={loading && !data}>
        <Tabs activeKey={tab} onChange={openTab} items={items} className="tg-tabs" destroyInactiveTabPane />
      </Spin>
    </div>
  )
}

export default SystemHost
