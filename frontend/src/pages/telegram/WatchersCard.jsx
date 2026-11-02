import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Card, Checkbox, Empty, Popconfirm, Select, Space, Switch, Typography, message } from 'antd'
import { DeleteOutlined, EyeOutlined, SaveOutlined, SendOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../utils/api'
import { StatusTag } from '../../components/ui'

const { Text } = Typography

export const WATCH_KINDS = [
  { value: 'incident', label: 'Sự cố' },
  { value: 'repair', label: 'Sửa chữa' },
  { value: 'maintenance', label: 'Bảo trì' },
  { value: 'construction', label: 'Hạng mục nhỏ' },
  { value: 'project', label: 'Dự án' },
]

export const WATCH_EVENTS = [
  { value: 'created', label: 'Tạo mới' },
  { value: 'updated', label: 'Cập nhật' },
  { value: 'completed', label: 'Hoàn thành' },
]

const ALL_EVENTS = WATCH_EVENTS.map((item) => item.value)

const toPayload = (rows) => rows.map((row) => ({
  user_id: row.user_id,
  kinds: row.kinds,
  events: row.events,
  is_active: row.is_active,
}))

/**
 * Người nhận giám sát: nhận tin tạo mới / cập nhật / hoàn thành của mọi công việc thuộc loại đã chọn.
 * Chỉ chọn được loại việc mà người đó có quyền Xem toàn bộ (backend kiểm lại khi lưu và khi gửi).
 */
export default function WatchersCard({ canEdit }) {
  const [data, setData] = useState(null)
  const [rows, setRows] = useState([])
  const [dirty, setDirty] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(0)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/system/telegram/watchers/')
      const payload = getResponseObject(response) || {}
      setData(payload)
      setRows(payload.watchers || [])
      setDirty(false)
    } catch {
      message.error('Không tải được người nhận giám sát')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const candidates = data?.candidates || []
  const addOptions = useMemo(() => {
    const taken = new Set(rows.map((row) => row.user_id))
    return candidates
      .filter((user) => !taken.has(user.id))
      .map((user) => ({ value: user.id, label: user.username ? `${user.name} (@${user.username})` : user.name }))
  }, [candidates, rows])

  const update = (userId, patch) => {
    setRows((current) => current.map((row) => (row.user_id === userId ? { ...row, ...patch } : row)))
    setDirty(true)
  }

  const add = (userId) => {
    const user = candidates.find((item) => item.id === userId)
    if (!user) return
    setRows((current) => [...current, {
      user_id: user.id,
      name: user.name,
      username: user.username,
      linked: true,
      kinds: user.allowed_kinds,
      events: ALL_EVENTS,
      is_active: true,
      allowed_kinds: user.allowed_kinds,
    }])
    setDirty(true)
  }

  const remove = (userId) => {
    setRows((current) => current.filter((row) => row.user_id !== userId))
    setDirty(true)
  }

  const save = async () => {
    setSaving(true)
    try {
      const response = await api.put('/system/telegram/watchers/', { watchers: toPayload(rows) })
      const payload = getResponseObject(response) || {}
      setData(payload)
      setRows(payload.watchers || [])
      setDirty(false)
      message.success('Đã lưu người nhận giám sát')
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không lưu được người nhận giám sát')
    } finally {
      setSaving(false)
    }
  }

  const sendTest = async (userId) => {
    setTesting(userId)
    try {
      const response = await api.post('/system/telegram/watchers/test/', { user_id: userId })
      message.success(getResponseObject(response)?.detail || 'Đã gửi tin thử')
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không gửi được tin thử')
    } finally {
      setTesting(0)
    }
  }

  return (
    <Card
      className="glass"
      loading={loading}
      title={(
        <Space size={8} wrap>
          <EyeOutlined />
          <span>Người nhận giám sát</span>
          <StatusTag tone={rows.some((row) => row.is_active) ? 'info' : 'neutral'}>
            {rows.filter((row) => row.is_active).length} người
          </StatusTag>
          {dirty ? <StatusTag tone="warning">Chưa lưu</StatusTag> : null}
        </Space>
      )}
      extra={canEdit ? (
        <Button size="small" type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>
          Lưu
        </Button>
      ) : null}
    >
      {data && !data.ready ? (
        <Alert type="warning" showIcon message="CSDL chưa cập nhật (migration 0183). Chạy migrate rồi tải lại trang." />
      ) : (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Text type="secondary">
            Nhận tin mọi công việc thuộc loại đã chọn: tạo mới, cập nhật (trạng thái, người phụ trách, hạn, lưới phân công),
            hoàn thành — kèm người thực hiện thay đổi. Thay đổi trong 1 phút được gom thành một tin; không báo lại thay đổi do chính mình làm.
          </Text>
          {rows.length ? rows.map((row) => {
            const allowed = new Set(row.allowed_kinds || [])
            return (
              <div key={row.user_id} className="tg-watch-row">
                <div className="tg-watch-head">
                  <Space size={8} wrap>
                    <Text strong>{row.name}</Text>
                    {row.username ? <Text type="secondary">@{row.username}</Text> : null}
                    {!row.linked ? <StatusTag tone="danger">Chưa liên kết</StatusTag> : null}
                  </Space>
                  <Space size={8} wrap>
                    <Switch
                      size="small"
                      checked={row.is_active}
                      disabled={!canEdit}
                      onChange={(checked) => update(row.user_id, { is_active: checked })}
                    />
                    {canEdit ? (
                      <>
                        <Button size="small" icon={<SendOutlined />} loading={testing === row.user_id} onClick={() => sendTest(row.user_id)}>
                          Gửi thử
                        </Button>
                        <Popconfirm title="Bỏ người này khỏi danh sách giám sát?" okText="Bỏ" cancelText="Không" onConfirm={() => remove(row.user_id)}>
                          <Button size="small" danger icon={<DeleteOutlined />} aria-label="Bỏ người giám sát" />
                        </Popconfirm>
                      </>
                    ) : null}
                  </Space>
                </div>
                <div className="tg-watch-line">
                  <span className="tg-watch-label">Loại việc</span>
                  <Checkbox.Group
                    disabled={!canEdit}
                    value={row.kinds}
                    options={WATCH_KINDS.map((item) => ({
                      ...item,
                      disabled: !allowed.has(item.value),
                      title: allowed.has(item.value) ? '' : 'Không có quyền Xem toàn bộ module này',
                    }))}
                    onChange={(values) => update(row.user_id, { kinds: values })}
                  />
                </div>
                <div className="tg-watch-line">
                  <span className="tg-watch-label">Loại tin</span>
                  <Checkbox.Group
                    disabled={!canEdit}
                    value={row.events}
                    options={WATCH_EVENTS}
                    onChange={(values) => update(row.user_id, { events: values })}
                  />
                </div>
              </div>
            )
          }) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có người nhận giám sát" />}
          {canEdit ? (
            <Select
              value={null}
              showSearch
              optionFilterProp="label"
              placeholder="Thêm người nhận giám sát (nhân viên đã liên kết Telegram, có quyền Xem)"
              options={addOptions}
              onChange={add}
              style={{ width: '100%' }}
              notFoundContent="Không còn ai đủ điều kiện"
            />
          ) : null}
        </Space>
      )}
    </Card>
  )
}
