import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Badge, Button, Drawer, Empty, Popconfirm, Segmented, Space, Table, Tag, Tooltip, Typography, message } from 'antd'
import { ThunderboltOutlined } from '@ant-design/icons'
import CustomerSelect, { NONE } from '../../../components/customers/CustomerSelect'
import { getApiErrorMessage } from '../../../utils/api'
import { customerApi } from '../customerApi'
import { LINK_KINDS } from '../customerModel'

const { Text } = Typography

/**
 * «Gắn phiếu cũ» — công trình / phiếu chưa gắn khách hàng, gộp theo tên trên phiếu (một lần gắn cho mọi phiếu
 * cùng tên). «Tự gắn theo tên» = gắn mọi bản ghi tên khớp đúng một khách hàng (tên hoặc tên khác).
 */
export default function LinkRecordsDrawer({ open, isMobile, canEdit, onClose, onChanged }) {
  const [summary, setSummary] = useState(null)
  const [kind, setKind] = useState('building')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(null)
  const [picked, setPicked] = useState({})

  const loadSummary = useCallback(async () => {
    try {
      setSummary(await customerApi.linksSummary())
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không tải được số liệu'))
    }
  }, [])

  const loadKind = useCallback(async (k) => {
    setLoading(true)
    try {
      setData(await customerApi.unlinked(k))
      setPicked({})
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không tải được danh sách'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    loadSummary()
  }, [open, loadSummary])
  useEffect(() => {
    if (open) loadKind(kind)
  }, [open, kind, loadKind])

  const refresh = () => {
    loadSummary()
    loadKind(kind)
    onChanged?.()
  }

  const assign = async (group, customer) => {
    setBusy(group.name)
    try {
      const res = await customerApi.assignLinks(kind, group.ids, customer === NONE ? null : customer)
      message.success(customer === NONE ? `Đã đánh dấu ${res.updated} bản ghi không thuộc khách hàng` : `Đã gắn ${res.updated} bản ghi`)
      refresh()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa gắn được'))
    } finally {
      setBusy(null)
    }
  }

  const autoLink = async () => {
    setBusy('auto')
    try {
      const res = await customerApi.autoLink(false)
      const total = Object.values(res.result || {}).reduce((n, r) => n + (r.matched || 0), 0)
      message.success(total ? `Đã tự gắn ${total} bản ghi theo tên` : 'Không còn bản ghi nào khớp tên để tự gắn')
      refresh()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa tự gắn được'))
    } finally {
      setBusy(null)
    }
  }

  const totalUnlinked = useMemo(() => Object.values(summary || {}).reduce((n, r) => n + (r.unlinked || 0), 0), [summary])
  const current = summary?.[kind]

  const columns = [
    {
      title: 'Tên trên phiếu', key: 'name',
      render: (_, g) => (
        <div>
          <b>{g.name}</b>
          {g.count > 1 && <Tag bordered={false} style={{ marginLeft: 6 }}>{g.count} bản ghi</Tag>}
          <div className="cus-sub">
            {g.items.map((it) => [it.label, it.date].filter(Boolean).join(' · ')).filter(Boolean).slice(0, 3).join(' — ')}
          </div>
        </div>
      ),
    },
    {
      title: 'Gợi ý', key: 'suggest', width: 260,
      render: (_, g) => (g.suggestions.length ? (
        <Space size={[4, 4]} wrap>
          {g.suggestions.map((s) => (
            <Tooltip key={s.id} title={canEdit ? `Gắn vào ${s.code} · ${s.name}` : s.code}>
              <Tag.CheckableTag checked={false} className="cus-suggest" onClick={() => canEdit && assign(g, s.id)}>
                {s.name}
              </Tag.CheckableTag>
            </Tooltip>
          ))}
        </Space>
      ) : <Text type="secondary">Không có tên gần giống</Text>),
    },
    {
      title: 'Chọn khách hàng', key: 'pick', width: 300,
      render: (_, g) => (
        <Space.Compact style={{ width: '100%' }}>
          <CustomerSelect
            disabled={!canEdit}
            value={picked[g.name]}
            placeholder="Chọn hoặc thêm khách hàng"
            onChange={(v) => setPicked((prev) => ({ ...prev, [g.name]: v }))}
            style={{ width: '100%' }}
          />
          <Button type="primary" disabled={!canEdit || picked[g.name] === undefined} loading={busy === g.name}
            onClick={() => assign(g, picked[g.name])}>
            Gắn
          </Button>
        </Space.Compact>
      ),
    },
  ]

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Gắn phiếu cũ vào khách hàng"
      width={isMobile ? '100%' : 'min(1080px, 96vw)'}
      destroyOnClose
      extra={canEdit && (
        <Popconfirm
          title="Tự gắn theo tên?"
          description="Gắn mọi công trình / phiếu chưa gắn mà tên trùng đúng một khách hàng (tên hoặc tên khác)."
          okText="Tự gắn" onConfirm={autoLink}>
          <Button icon={<ThunderboltOutlined />} loading={busy === 'auto'}>Tự gắn theo tên</Button>
        </Popconfirm>
      )}
    >
      <Segmented
        block={isMobile}
        value={kind}
        onChange={setKind}
        style={{ marginBottom: 12 }}
        options={LINK_KINDS.map((k) => ({
          value: k.key,
          label: (
            <span>
              {k.label}{' '}
              <Badge count={summary?.[k.key]?.unlinked || 0} size="small" overflowCount={999}
                color={summary?.[k.key]?.unlinked ? undefined : 'var(--app-gray-7, #8c8c8c)'} showZero />
            </span>
          ),
        }))}
      />
      {current && (
        <Alert
          style={{ marginBottom: 12 }}
          type={current.unlinked ? 'info' : 'success'}
          showIcon
          message={`${current.label}: ${current.linked}/${current.total} đã gắn khách hàng`
            + `${current.none ? ` · ${current.none} không thuộc khách hàng nào` : ''}`
            + `${current.unlinked ? ` · còn ${current.unlinked} chưa gắn` : ' · đã gắn hết'}`}
          description={current.parts ? (
            <>
              <div className="cus-sub" style={{ marginBottom: 4 }}>
                Gồm {current.parts.maintenance_active} công trình bảo trì đang hoạt động
                {current.parts.maintenance_inactive ? ` · ${current.parts.maintenance_inactive} công trình bảo trì Ngừng` : ''}
                {' · '}{current.parts.site} công trình khách hàng (không có hợp đồng bảo trì, không hiện trên cây Công trình bảo trì)
              </div>
              {totalUnlinked && current.unlinked
                ? 'Bấm một gợi ý để gắn ngay, hoặc chọn khách hàng rồi bấm «Gắn». Mọi bản ghi cùng tên được gắn một lần. Chọn «Không thuộc khách hàng nào» để bỏ khỏi danh sách này.'
                : null}
            </>
          ) : totalUnlinked && current.unlinked
            ? 'Bấm một gợi ý để gắn ngay, hoặc chọn khách hàng rồi bấm «Gắn». Mọi bản ghi cùng tên được gắn một lần. Chọn «Không thuộc khách hàng nào» để bỏ khỏi danh sách này.'
            : null}
        />
      )}
      <Table
        size="small"
        rowKey="name"
        loading={loading}
        dataSource={data?.groups || []}
        columns={columns}
        scroll={{ x: 800 }}
        pagination={(data?.groups?.length || 0) > 30 ? { pageSize: 30, showSizeChanger: false } : false}
        locale={{ emptyText: <Empty description="Không còn bản ghi nào chưa gắn" /> }}
      />
    </Drawer>
  )
}
