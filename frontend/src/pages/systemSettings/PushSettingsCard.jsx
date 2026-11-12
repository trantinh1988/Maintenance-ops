import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, Checkbox, Col, Input, Popconfirm, Row, Space, Switch, Table, Typography, message } from 'antd'
import { BellOutlined, DeleteOutlined, SaveOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { Link } from 'react-router-dom'
import api, { getResponseObject } from '../../utils/api'
import { StatusTag } from '../../components/ui'
import useIsMobile from '../../hooks/useIsMobile'

const { Text, Paragraph } = Typography

const apiError = (err, fallback) => err?.response?.data?.detail || fallback
const formatTime = (value) => (value ? dayjs(value).format('HH:mm DD/MM/YYYY') : '')

/**
 * Hệ thống → Cài đặt → Thông báo đẩy (backend `GET/PUT /api/system/push/`).
 * Ai được nhận = ô «Thông báo đẩy» trên ma trận Vai trò; ở đây chỉ bật / tắt toàn hệ thống,
 * nhóm tin bật sẵn cho thiết bị mới, liên hệ VAPID và danh sách thiết bị đã bật.
 */
export default function PushSettingsCard({ canEdit, onDirtyChange }) {
  const isMobile = useIsMobile()
  const [data, setData] = useState(null)
  const [draft, setDraft] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const apply = (next) => {
    setData(next)
    setDraft(next?.available ? {
      enabled: next.enabled,
      default_categories: next.default_categories || [],
      contact: next.contact || '',
    } : null)
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      apply(getResponseObject(await api.get('/system/push/')))
    } catch (err) {
      message.error(apiError(err, 'Không tải được cài đặt thông báo đẩy'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const dirty = Boolean(data?.available && draft && (
    draft.enabled !== data.enabled
    || draft.contact !== (data.contact || '')
    || [...draft.default_categories].sort().join() !== [...(data.default_categories || [])].sort().join()
  ))

  useEffect(() => { onDirtyChange?.(dirty) }, [dirty, onDirtyChange])

  const save = async () => {
    setSaving(true)
    try {
      apply(getResponseObject(await api.put('/system/push/', draft)))
      message.success('Đã lưu cài đặt thông báo đẩy')
    } catch (err) {
      message.error(apiError(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }

  const removeDevice = async (id) => {
    try {
      apply(getResponseObject(await api.delete(`/system/push/devices/${id}/`)))
      message.success('Đã gỡ thiết bị')
    } catch (err) {
      message.error(apiError(err, 'Không gỡ được thiết bị'))
    }
  }

  const categoryLabel = Object.fromEntries((data?.categories || []).map((c) => [c.key, c.label]))
  const allowedRoles = (data?.roles || []).filter((r) => r.allowed)
  const deniedRoles = (data?.roles || []).filter((r) => !r.allowed)

  const columns = [
    {
      title: 'Người dùng',
      dataIndex: 'user_name',
      render: (value, row) => (
        <Space direction="vertical" size={0}>
          <span>{value}</span>
          {!row.can_receive && <StatusTag tone="neutral">Vai trò không được nhận</StatusTag>}
        </Space>
      ),
    },
    { title: 'Thiết bị', dataIndex: 'label', render: (v) => v || '—', responsive: ['md'] },
    {
      title: 'Nhận',
      dataIndex: 'categories',
      responsive: ['lg'],
      render: (cats) => (cats?.length ? cats.map((c) => categoryLabel[c] || c).join(' · ') : 'Không nhóm nào'),
    },
    {
      title: 'Gửi gần nhất',
      dataIndex: 'last_sent_at',
      render: (value, row) => (row.last_error
        ? <Text type="danger" style={{ fontSize: 12 }}>{row.last_error}</Text>
        : (formatTime(value) || <Text type="secondary">Chưa gửi</Text>)),
    },
    ...(canEdit ? [{
      title: '',
      key: 'actions',
      width: 56,
      render: (_, row) => (
        <Popconfirm
          title="Gỡ thiết bị này?"
          description="Thiết bị thôi nhận tin; người đó có thể tự bật lại nếu vai trò còn được nhận."
          okText="Gỡ"
          cancelText="Hủy"
          okButtonProps={{ danger: true }}
          onConfirm={() => removeDevice(row.id)}
        >
          <Button type="text" danger icon={<DeleteOutlined />} aria-label="Gỡ thiết bị" />
        </Popconfirm>
      ),
    }] : []),
  ]

  return (
    <Card
      className="glass"
      loading={loading && !data}
      title={(
        <Space size={8} wrap>
          <BellOutlined />
          <span>Thông báo đẩy (điện thoại / máy tính)</span>
          {data?.available && (data.enabled
            ? <StatusTag tone="success">Đang bật</StatusTag>
            : <StatusTag tone="neutral">Đang tắt</StatusTag>)}
        </Space>
      )}
      extra={canEdit && data?.available ? (
        <Button type="primary" size="small" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>
          Lưu
        </Button>
      ) : null}
    >
      {data && !data.available ? (
        <Alert
          type="warning"
          showIcon
          message="Máy chủ chưa cập nhật CSDL cho thông báo đẩy"
          description="Báo quản trị viên chạy migrate rồi tải lại trang."
        />
      ) : draft && (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Paragraph type="secondary" style={{ margin: 0 }}>
            Tin của chuông (giao việc, phiếu mới, hoàn thành công việc, cập nhật của người phụ trách) của sự cố, sửa chữa,
            bảo trì, hạng mục nhỏ, dự án hiện trên màn hình điện thoại / máy tính,
            kể cả khi đã đóng ứng dụng. Mỗi người tự bật trên thiết bị của mình ở chân bảng chuông.
          </Paragraph>

          <Row gutter={[24, 16]}>
            <Col xs={24} lg={12}>
              <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>Bật cho toàn hệ thống</div>
                    <Text type="secondary" style={{ fontSize: 12 }}>Tắt = không gửi cho ai, không ai bật thêm được</Text>
                  </div>
                  <Switch
                    checked={draft.enabled}
                    disabled={!canEdit}
                    onChange={(enabled) => setDraft({ ...draft, enabled })}
                  />
                </div>

                <div>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Nhóm tin bật sẵn khi bật trên thiết bị mới</div>
                  <Checkbox.Group
                    value={draft.default_categories}
                    disabled={!canEdit}
                    onChange={(default_categories) => setDraft({ ...draft, default_categories })}
                    options={(data.categories || []).map((c) => ({ label: c.label, value: c.key }))}
                  />
                  <div><Text type="secondary" style={{ fontSize: 12 }}>Người dùng vẫn tự đổi trên thiết bị của mình.</Text></div>
                </div>

                <div>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Email liên hệ (gửi kèm cho Google / Apple)</div>
                  <Input
                    id="push-contact"
                    value={draft.contact}
                    disabled={!canEdit}
                    placeholder="vd. it@congty.vn — để trống thì dùng địa chỉ ứng dụng của Telegram"
                    onChange={(e) => setDraft({ ...draft, contact: e.target.value })}
                  />
                </div>
              </Space>
            </Col>

            <Col xs={24} lg={12}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Ai được nhận</div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                Theo ô «Thông báo đẩy» của từng vai trò ở{' '}
                <Link to="/users?tab=roles">Quản trị viên → Vai trò</Link>. Mỗi người chỉ nhận tin của những mục vai trò đó được Xem.
                Vai trò giới hạn (kỹ thuật viên, QL dự án) và vai trò không có «Xem tất cả» của Bảng công việc
                chỉ nhận việc giao cho chính người đó.
              </Text>
              <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {allowedRoles.map((r) => (
                  <StatusTag key={r.code} tone="success">{r.only_mine ? `${r.name}: việc của mình` : r.name}</StatusTag>
                ))}
                {deniedRoles.map((r) => <StatusTag key={r.code} tone="neutral">{r.name}: không</StatusTag>)}
              </div>
            </Col>
          </Row>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>
              Thiết bị đã bật · {data.device_count} thiết bị / {data.user_count} người
            </div>
            <Table
              size="small"
              rowKey="id"
              columns={columns}
              dataSource={data.devices}
              pagination={data.devices.length > 10 ? { pageSize: 10, size: 'small' } : false}
              scroll={isMobile ? { x: 420 } : undefined}
              locale={{ emptyText: 'Chưa ai bật thông báo đẩy' }}
            />
          </div>

          {(data.updated_at && data.updated_by) && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              Cập nhật {formatTime(data.updated_at)} bởi {data.updated_by}.
            </Text>
          )}
        </Space>
      )}
    </Card>
  )
}
