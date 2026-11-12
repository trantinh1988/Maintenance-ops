import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, DatePicker, Select, Row, Col, Card, Statistic,
  Tag, Progress, Tooltip, Space, Typography, message, Spin, Badge,
} from 'antd'
import {
  TrophyOutlined, SyncOutlined, BarChartOutlined,
  ToolOutlined, BuildOutlined, ThunderboltOutlined, ProjectOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../utils/api'

const { Option } = Select
const { Text, Title } = Typography

// ─── Score badge ─────────────────────────────────────────────────────────────

const ScoreBadge = ({ score }) => {
  if (score == null) return <Text type="secondary">Chưa tính</Text>
  const color = score >= 80 ? 'var(--c-tx-52c41a)' : score >= 60 ? '#faad14' : '#ff4d4f'
  const label = score >= 80 ? 'Tốt' : score >= 60 ? 'Khá' : 'Cần cải thiện'
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ fontSize: 22, fontWeight: 800, color, lineHeight: 1 }}>{score.toFixed(1)}</div>
      <div style={{ fontSize: 11, color }}>{label}</div>
    </div>
  )
}

// ─── Score breakdown bars ─────────────────────────────────────────────────────

const ScoreBreakdown = ({ breakdown }) => {
  if (!breakdown || !Object.keys(breakdown).length) return null
  const items = [
    { key: 'volume',     label: 'Khối lượng', max: 40, color: '#1677ff' },
    { key: 'attendance', label: 'Chuyên cần', max: 30, color: 'var(--c-tx-52c41a)' },
    { key: 'ot',         label: 'Ngoài giờ',  max: 20, color: '#fa8c16' },
    { key: 'diversity',  label: 'Đa dạng',    max: 10, color: '#722ed1' },
  ]
  return (
    <div style={{ minWidth: 220 }}>
      {items.map(it => (
        <div key={it.key} style={{ marginBottom: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 2 }}>
            <span style={{ color: 'var(--app-gray-666)' }}>{it.label}</span>
            <span style={{ fontWeight: 700, color: it.color }}>
              {(breakdown[it.key] || 0).toFixed(1)}/{it.max}
            </span>
          </div>
          <Progress
            percent={Math.min(100, ((breakdown[it.key] || 0) / it.max) * 100)}
            strokeColor={it.color}
            showInfo={false}
            size="small"
          />
        </div>
      ))}
    </div>
  )
}

// ─── Summary stats ────────────────────────────────────────────────────────────

const KPISummary = ({ kpis }) => {
  if (!kpis.length) return null

  const avg    = kpis.reduce((s, k) => s + (k.performance_score || 0), 0) / kpis.length
  const top    = [...kpis].sort((a, b) => (b.performance_score || 0) - (a.performance_score || 0))[0]
  const total  = kpis.reduce((s, k) => s + (k.total_tasks || 0), 0)
  const totalOT = kpis.reduce((s, k) => s + parseFloat(k.total_ot_hours || 0), 0)

  return (
    <Row gutter={[16, 12]} style={{ marginBottom: 16 }}>
      <Col xs={12} sm={6}>
        <Card size="small" style={{ textAlign: 'center', borderTop: '3px solid #1677ff' }}>
          <Statistic title="Điểm KPI trung bình" value={avg.toFixed(1)} suffix="/100"
            valueStyle={{ color: '#1677ff', fontWeight: 800 }} />
        </Card>
      </Col>
      <Col xs={12} sm={6}>
        <Card size="small" style={{ textAlign: 'center', borderTop: '3px solid #52c41a' }}>
          <Statistic title="Tổng công việc thực hiện" value={total}
            valueStyle={{ color: 'var(--c-tx-52c41a)', fontWeight: 800 }} />
        </Card>
      </Col>
      <Col xs={12} sm={6}>
        <Card size="small" style={{ textAlign: 'center', borderTop: '3px solid #fa8c16' }}>
          <Statistic title="Tổng giờ OT" value={totalOT.toFixed(1)} suffix="giờ"
            valueStyle={{ color: '#fa8c16', fontWeight: 800 }} />
        </Card>
      </Col>
      <Col xs={12} sm={6}>
        <Card size="small" style={{ textAlign: 'center', borderTop: '3px solid #722ed1' }}>
          <div style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>Nhân viên xuất sắc</div>
          <div style={{ fontWeight: 700, color: '#722ed1', fontSize: 14 }}>
            <TrophyOutlined style={{ marginRight: 4 }} />
            {top?.employee_name || '-'}
          </div>
          {top && <Text type="secondary" style={{ fontSize: 11 }}>{(top.performance_score || 0).toFixed(1)} điểm</Text>}
        </Card>
      </Col>
    </Row>
  )
}

// ─── Main KPI Tab ─────────────────────────────────────────────────────────────

const KPITab = ({ departments }) => {
  const today = dayjs()
  const [year, setYear]       = useState(today.year())
  const [month, setMonth]     = useState(today.month() + 1)
  const [kpis, setKpis]       = useState([])
  const [loading, setLoading] = useState(false)
  const [calculating, setCalculating] = useState(false)
  const [filterDept, setFilterDept]   = useState('')

  const fetch = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/hr/kpis/', { params: { year, month } })
      setKpis(res.data?.results || res.data || [])
    } catch { message.error('Không tải được KPI') }
    finally { setLoading(false) }
  }, [year, month])

  useEffect(() => { fetch() }, [fetch])

  const handleRecalculate = async () => {
    setCalculating(true)
    try {
      const res = await api.post('/hr/kpis/recalculate/', { year, month })
      message.success(`Đã tính KPI cho ${res.data.kpi_count} nhân viên`)
      fetch()
    } catch { message.error('Lỗi tính KPI') }
    finally { setCalculating(false) }
  }

  const filteredKpis = filterDept
    ? kpis.filter(k => k.employee_dept === filterDept)
    : kpis

  const columns = [
    {
      title: 'Hạng',
      key: 'rank',
      width: 52,
      align: 'center',
      render: (_, __, i) => {
        if (i === 0) return <TrophyOutlined style={{ color: '#ffd700', fontSize: 18 }} />
        if (i === 1) return <TrophyOutlined style={{ color: '#c0c0c0', fontSize: 16 }} />
        if (i === 2) return <TrophyOutlined style={{ color: '#cd7f32', fontSize: 14 }} />
        return <Text type="secondary">{i + 1}</Text>
      },
    },
    {
      title: 'Nhân viên',
      dataIndex: 'employee_name',
      key: 'emp',
      width: 180,
      render: (n, r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{n}</div>
        </div>
      ),
    },
    {
      title: 'Điểm KPI',
      dataIndex: 'performance_score',
      key: 'score',
      width: 100,
      align: 'center',
      sorter: (a, b) => (b.performance_score || 0) - (a.performance_score || 0),
      defaultSortOrder: 'ascend',
      render: s => <ScoreBadge score={s != null ? parseFloat(s) : null} />,
    },
    {
      title: 'Phân tích điểm',
      key: 'breakdown',
      width: 260,
      render: (_, r) => <ScoreBreakdown breakdown={r.score_breakdown} />,
    },
    {
      title: <Space><ToolOutlined />Bảo trì</Space>,
      dataIndex: 'maintenance_count',
      key: 'maint',
      width: 80,
      align: 'center',
      render: v => <Tag color="blue">{v}</Tag>,
    },
    {
      title: <Space><BuildOutlined />Thi công</Space>,
      dataIndex: 'construction_count',
      key: 'const',
      width: 80,
      align: 'center',
      render: v => <Tag color="cyan">{v}</Tag>,
    },
    {
      title: <Space><ThunderboltOutlined />Sửa chữa</Space>,
      dataIndex: 'repair_count',
      key: 'repair',
      width: 80,
      align: 'center',
      render: v => <Tag color="orange">{v}</Tag>,
    },
    {
      title: <Space><ProjectOutlined />Dự án</Space>,
      dataIndex: 'project_task_count',
      key: 'project',
      width: 70,
      align: 'center',
      render: v => <Tag color="purple">{v}</Tag>,
    },
    {
      title: 'Tổng CV',
      dataIndex: 'total_tasks',
      key: 'total',
      width: 75,
      align: 'center',
      render: v => <b style={{ color: '#1677ff' }}>{v}</b>,
    },
    {
      title: 'Giờ OT',
      dataIndex: 'total_ot_hours',
      key: 'ot',
      width: 80,
      align: 'right',
      render: h => <b style={{ color: '#fa8c16' }}>{parseFloat(h || 0).toFixed(1)}h</b>,
    },
    {
      title: 'Ngày công',
      dataIndex: 'workday_count',
      key: 'workdays',
      width: 85,
      align: 'center',
      render: v => v || '-',
    },
    {
      title: 'Nghỉ phép',
      dataIndex: 'leave_days',
      key: 'leave',
      width: 80,
      align: 'center',
      render: v => v > 0 ? <Tag color="red">{v}</Tag> : '-',
    },
  ]

  return (
    <div>
      {/* Controls */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <DatePicker
          picker="month"
          value={dayjs(`${year}-${month}-01`)}
          format="MM/YYYY"
          onChange={v => v && (setYear(v.year()), setMonth(v.month() + 1))}
          allowClear={false}
          style={{ width: 120 }}
        />
        <Select placeholder="Phòng ban" allowClear style={{ width: 160 }} value={filterDept || undefined} onChange={v => setFilterDept(v || '')}>
          {departments.map(d => <Option key={d.name} value={d.name}>{d.name}</Option>)}
        </Select>
        <div style={{ flex: 1 }} />
        <Text type="secondary" style={{ fontSize: 12 }}>
          Công thức: Khối lượng(40đ) + Chuyên cần(30đ) + OT(20đ) + Đa dạng(10đ)
        </Text>
        <Button
          type="primary"
          icon={<SyncOutlined spin={calculating} />}
          onClick={handleRecalculate}
          loading={calculating}
        >
          Tính lại KPI tháng {month}/{year}
        </Button>
      </div>

      {/* Summary */}
      <KPISummary kpis={filteredKpis} />

      {/* Table */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 60 }}><Spin size="large" /></div>
      ) : (
        <Table
          rowKey="id"
          dataSource={filteredKpis}
          columns={columns}
          size="small"
          scroll={{ x: 1100 }}
          pagination={{ pageSize: 30, showTotal: t => `${t} nhân viên` }}
          rowClassName={(_, i) => {
            if (i === 0) return 'kpi-rank-1'
            if (i === 1) return 'kpi-rank-2'
            if (i === 2) return 'kpi-rank-3'
            return ''
          }}
        />
      )}

      <style>{`
        .kpi-rank-1 td { background: var(--c-bg-fffbe6) !important; }
        .kpi-rank-2 td { background: var(--app-fill-quaternary) !important; }
        .kpi-rank-3 td { background: var(--app-tone-warning-bg) !important; }
      `}</style>
    </div>
  )
}

export default KPITab
