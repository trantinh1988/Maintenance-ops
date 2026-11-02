import { useCallback, useEffect, useState } from 'react'
import { Alert, Drawer, Input, Select, Space, Table, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { ReloadButton, StatusTag } from '../../../components/ui'

const { Text } = Typography

const STATUS_TONE = { ok: 'success', error: 'danger', limited: 'warning', cancelled: 'neutral' }
const STATUS_OPTIONS = [
  { value: '', label: 'Mọi kết quả' },
  { value: 'ok', label: 'Đã trả lời' },
  { value: 'error', label: 'Lỗi' },
  { value: 'limited', label: 'Vượt giới hạn' },
  { value: 'cancelled', label: 'Đã dừng' },
]
const PAGE_SIZE = 30

/** Nhật ký Trợ lý tra cứu: ai hỏi gì, hàm đọc dữ liệu nào đã chạy (kèm tham số), model, thời gian. */
export default function AssistantLogDrawer({ open, onClose, isMobile }) {
  const [rows, setRows] = useState([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [available, setAvailable] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) })
      if (status) params.set('status', status)
      if (query.trim()) params.set('q', query.trim())
      const data = getResponseObject(await api.get(`/assistant/logs/?${params}`))
      setRows(data.results || [])
      setCount(data.count || 0)
      setAvailable(data.available !== false)
    } catch {
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [page, status, query])

  useEffect(() => {
    if (open) load()
  }, [open, load])

  const columns = [
    {
      title: 'Thời gian',
      dataIndex: 'created_at',
      width: 130,
      render: (value) => dayjs(value).format('HH:mm DD/MM/YYYY'),
    },
    { title: 'Người hỏi', dataIndex: 'user_name', width: 140 },
    {
      title: 'Câu hỏi',
      dataIndex: 'question',
      render: (value, row) => (
        <Space direction="vertical" size={2}>
          <span>{value}</span>
          {row.error ? <Text type="danger">{row.error}</Text> : null}
        </Space>
      ),
    },
    {
      title: 'Hàm đã gọi',
      dataIndex: 'tools',
      render: (value) => (
        <Space size={[4, 4]} wrap>
          {(value || []).map((tool, index) => (
            <Tag key={index} title={JSON.stringify(tool.args || {})} color={tool.error ? 'error' : undefined}>
              {tool.name}{tool.rows ? ` · ${tool.rows}` : ''}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: 'Kết quả',
      dataIndex: 'status',
      width: 120,
      render: (value, row) => (
        <Space direction="vertical" size={2}>
          <StatusTag tone={STATUS_TONE[value] || 'neutral'}>{row.status_label}</StatusTag>
          {row.blocked_writes ? <StatusTag tone="danger">Chặn {row.blocked_writes} lệnh ghi</StatusTag> : null}
        </Space>
      ),
    },
    {
      title: 'Model · lượt · giây',
      key: 'model',
      width: 170,
      render: (_value, row) => (
        <Text type="secondary">
          {row.model || '—'} · {row.requests} · {(row.duration_ms / 1000).toFixed(1)}
        </Text>
      ),
    },
  ]

  return (
    <Drawer open={open} onClose={onClose} width={isMobile ? '100%' : 1000} title="Nhật ký Trợ lý tra cứu">
      {!available && (
        <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="Máy chủ chưa cập nhật CSDL cho nhật ký trợ lý (chạy migrate)." />
      )}
      <Space wrap style={{ marginBottom: 12 }}>
        <Input.Search
          allowClear
          placeholder="Tìm câu hỏi / người hỏi"
          onSearch={(value) => { setPage(1); setQuery(value) }}
          style={{ width: 240 }}
        />
        <Select value={status} options={STATUS_OPTIONS} onChange={(value) => { setPage(1); setStatus(value) }} style={{ width: 160 }} />
        <ReloadButton onClick={load} loading={loading} />
      </Space>
      <Table
        size="small"
        rowKey="id"
        loading={loading}
        columns={isMobile ? columns.filter((col) => col.key !== 'model' && col.dataIndex !== 'tools') : columns}
        dataSource={rows}
        scroll={{ x: true }}
        pagination={{
          current: page,
          pageSize: PAGE_SIZE,
          total: count,
          showSizeChanger: false,
          onChange: setPage,
        }}
      />
    </Drawer>
  )
}
