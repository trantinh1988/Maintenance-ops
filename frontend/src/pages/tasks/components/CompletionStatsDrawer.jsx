import { useEffect, useMemo, useState } from 'react'
import { Alert, Drawer, Empty, Segmented, Select, Space, Spin, Table, Typography } from 'antd'
import { Link } from 'react-router-dom'
import dayjs from 'dayjs'
import api from '../../../utils/api'
import useIsMobile from '../../../hooks/useIsMobile'
import StatusTag from '../../../components/ui/StatusTag'
import { KIND_LABEL, fmtDateTime, formatDelay } from '../../../components/workCompletion/completionModel'

const { Text } = Typography

const PERIODS = [
  { value: '7', label: '7 ngày' },
  { value: '30', label: '30 ngày' },
  { value: 'month', label: 'Tháng này' },
  { value: 'prev', label: 'Tháng trước' },
]

function periodRange(key) {
  const today = dayjs()
  if (key === 'month') return [today.startOf('month'), today]
  if (key === 'prev') {
    const prev = today.subtract(1, 'month')
    return [prev.startOf('month'), prev.endOf('month')]
  }
  return [today.subtract(Number(key) - 1, 'day'), today]
}

/**
 * Thống kê xác nhận hoàn thành theo người phụ trách (GET /api/work-completion/stats/):
 * xác nhận trễ (> 2 giờ sau giờ hoàn thành) và xác nhận thay — để biết ai hay quên bấm Hoàn thành.
 */
export default function CompletionStatsDrawer({ open, onClose }) {
  const isMobile = useIsMobile()
  const [period, setPeriod] = useState('30')
  const [kind, setKind] = useState('')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return undefined
    let alive = true
    const [from, to] = periodRange(period)
    setLoading(true)
    setError('')
    api.get('/work-completion/stats/', {
      params: { from: from.format('YYYY-MM-DD'), to: to.format('YYYY-MM-DD'), ...(kind ? { kind } : {}) },
    })
      .then(({ data: body }) => { if (alive) setData(body) })
      .catch((err) => { if (alive) setError(err?.response?.data?.detail || 'Không tải được thống kê') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [open, period, kind])

  const totals = useMemo(() => (data?.rows || []).reduce((acc, row) => ({
    total: acc.total + row.total,
    late: acc.late + row.late,
    onBehalf: acc.onBehalf + row.on_behalf,
  }), { total: 0, late: 0, onBehalf: 0 }), [data])

  const lateHours = Math.round((data?.late_minutes || 120) / 60)

  const leaderColumns = [
    { title: 'Người phụ trách', dataIndex: 'leader_name', key: 'leader', fixed: isMobile ? undefined : 'left' },
    { title: 'Xác nhận', dataIndex: 'total', key: 'total', align: 'right', width: 90 },
    { title: 'Tự xác nhận', dataIndex: 'self', key: 'self', align: 'right', width: 100 },
    {
      title: 'Xác nhận thay',
      dataIndex: 'on_behalf',
      key: 'on_behalf',
      align: 'right',
      width: 110,
      render: (v) => (v ? <StatusTag tone="info">{v}</StatusTag> : 0),
    },
    {
      title: `Trễ > ${lateHours} giờ`,
      dataIndex: 'late',
      key: 'late',
      align: 'right',
      width: 100,
      render: (v) => (v ? <StatusTag tone="warning">{v}</StatusTag> : 0),
    },
    { title: 'Trễ TB', dataIndex: 'delay_avg', key: 'avg', align: 'right', width: 110, render: formatDelay },
    { title: 'Trễ lâu nhất', dataIndex: 'delay_max', key: 'max', align: 'right', width: 120, render: formatDelay },
  ]

  const itemColumns = [
    {
      title: 'Việc',
      key: 'title',
      render: (_, item) => (
        <Space direction="vertical" size={0}>
          <Text type="secondary" style={{ fontSize: 12 }}>{KIND_LABEL[item.kind] || item.kind_label}</Text>
          <Link to={item.link} onClick={onClose}>{item.title}</Link>
        </Space>
      ),
    },
    { title: 'Phụ trách', dataIndex: 'leader_name', key: 'leader', width: 150 },
    { title: 'Hoàn thành lúc', dataIndex: 'completed_at', key: 'done', width: 150, render: fmtDateTime },
    {
      title: 'Xác nhận',
      key: 'confirm',
      width: 220,
      render: (_, item) => (
        <Space direction="vertical" size={2}>
          <Text>{fmtDateTime(item.confirmed_at)}</Text>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {item.confirmed_by_name || 'Hệ thống'}
            {item.on_behalf ? ' (xác nhận thay)' : ''}
          </Text>
        </Space>
      ),
    },
    {
      title: 'Trễ',
      key: 'delay',
      width: 120,
      render: (_, item) => (item.late
        ? <StatusTag tone="warning">{formatDelay(item.delay_minutes)}</StatusTag>
        : <Text type="secondary">{formatDelay(item.delay_minutes)}</Text>),
    },
  ]

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Xác nhận hoàn thành"
      width={isMobile ? '100%' : 'min(960px, 96vw)'}
      destroyOnClose
    >
      <Space wrap size={8} style={{ marginBottom: 12 }}>
        <Segmented options={PERIODS} value={period} onChange={setPeriod} />
        <Select
          value={kind}
          onChange={setKind}
          style={{ minWidth: 160 }}
          options={[
            { value: '', label: 'Mọi loại việc' },
            ...Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })),
          ]}
        />
      </Space>
      <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
        Tính theo ngày bấm xác nhận. Trễ = xác nhận sau giờ hoàn thành thực tế quá {lateHours} giờ.
        Chỉ có số liệu từ khi áp dụng luật «Hoàn thành lúc» (13/11/2026).
      </Text>
      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      <Spin spinning={loading}>
        {data && !data.rows.length ? (
          <Empty description="Chưa có lần xác nhận nào trong khoảng này" />
        ) : null}
        {data?.rows?.length ? (
          <>
            <Space wrap size={8} style={{ marginBottom: 12 }}>
              <Text>Tổng <Text strong>{totals.total}</Text> lần xác nhận</Text>
              <StatusTag tone="warning">Trễ: {totals.late}</StatusTag>
              <StatusTag tone="info">Xác nhận thay: {totals.onBehalf}</StatusTag>
            </Space>
            <Table
              size="small"
              rowKey={(row) => row.leader_id || 0}
              columns={leaderColumns}
              dataSource={data.rows}
              pagination={false}
              scroll={{ x: 760 }}
            />
            <Typography.Title level={5} style={{ marginTop: 20 }}>
              Việc xác nhận trễ hoặc xác nhận thay
            </Typography.Title>
            <Table
              size="small"
              rowKey={(item) => `${item.kind}-${item.source_id}`}
              columns={itemColumns}
              dataSource={data.items}
              pagination={{ pageSize: 20, hideOnSinglePage: true }}
              scroll={{ x: 820 }}
              locale={{ emptyText: 'Không có' }}
            />
          </>
        ) : null}
      </Spin>
    </Drawer>
  )
}
