import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Drawer, Empty, Modal, Select, Space, Table, Tag, Tooltip, Typography, message } from 'antd'
import { ApartmentOutlined, MergeCellsOutlined, WarningOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getApiErrorMessage } from '../../../utils/api'
import { foldText } from '../../../components/filters/filterBarModel'

const { Text } = Typography

const COUNT_LABEL = { incident: 'sự cố', maintenance: 'phiếu bảo trì', equipment: 'thiết bị', schedule: 'hợp đồng BT' }
const countText = (counts = {}) => Object.entries(COUNT_LABEL)
  .filter(([k]) => counts[k]).map(([k, label]) => `${counts[k]} ${label}`).join(' · ') || 'Chưa có việc'

/**
 * Công trình «Chưa xếp khu vực» (2026-11-28): công trình không thuộc Danh mục / Khu vực nào nên không hiện trên cây —
 * chủ yếu do ghi nhận sự cố từ Hạng mục nhỏ / Dự án tự tạo (mã SITE-…). Dải nhắc + Drawer: «Xếp khu vực» (mở form sửa
 * công trình để chọn Danh mục / Khu vực) hoặc «Gộp vào…» công trình đã có (`POST buildings/<id>/merge-into/`).
 */
export function useUnplacedBuildings(enabled) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const load = useCallback(async () => {
    if (!enabled) return
    setLoading(true)
    try {
      const res = await api.get('/buildings/unplaced/')
      setRows(res.data?.results || [])
    } catch {
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [enabled])
  useEffect(() => { load() }, [load])
  return { rows, loading, reload: load }
}

export function UnplacedBuildingsBar({ count, onOpen }) {
  if (!count) return null
  return (
    <Alert
      className="buildings-unplaced-bar"
      type="warning"
      showIcon
      icon={<WarningOutlined />}
      message={`${count} công trình chưa xếp khu vực — không hiện trên cây Danh mục / Khu vực`}
      description="Thường do ghi nhận sự cố từ Hạng mục nhỏ / Dự án tự tạo. Xếp vào khu vực, hoặc gộp vào công trình đã có nếu bị trùng."
      action={<Button size="small" type="primary" onClick={onOpen}>Xem &amp; xử lý</Button>}
    />
  )
}

export default function UnplacedBuildingsDrawer({
  open, rows, loading, isMobile, canEdit, canDelete, allBuildings = [], onClose, onPlace, onChanged,
}) {
  const [target, setTarget] = useState({})
  const [busy, setBusy] = useState(null)

  useEffect(() => { if (open) setTarget({}) }, [open])

  // Công trình đích = đã xếp khu vực (hiện trên cây)
  const placedOptions = useMemo(() => allBuildings
    .filter((b) => b.building_type === 'building' && b.parent != null)
    .map((b) => ({ value: b.id, label: b.name, search: foldText(`${b.name} ${b.code || ''}`) })), [allBuildings])

  const merge = (row, targetId) => {
    const t = placedOptions.find((o) => o.value === targetId)
    Modal.confirm({
      title: `Gộp «${row.name}» vào «${t?.label || 'công trình đã chọn'}»?`,
      content: (
        <div>
          <p>Chuyển sang công trình đích: {countText(row.counts)}. Hệ thống kỹ thuật, khách hàng, địa chỉ (nếu đích còn trống) cũng chuyển theo.</p>
          <p>Sau đó công trình <b>{row.name}</b> ({row.code}) bị xóa. Không hoàn tác được.</p>
        </div>
      ),
      okText: 'Gộp', okButtonProps: { danger: true }, cancelText: 'Hủy',
      onOk: async () => {
        setBusy(row.id)
        try {
          await api.post(`/buildings/${row.id}/merge-into/`, { target_id: targetId })
          message.success(`Đã gộp vào ${t?.label || 'công trình đích'}`)
          onChanged?.()
        } catch (err) {
          message.error(getApiErrorMessage(err, 'Chưa gộp được'))
        } finally {
          setBusy(null)
        }
      },
    })
  }

  const columns = [
    {
      title: 'Công trình', key: 'name',
      render: (_, r) => (
        <div>
          <b>{r.name}</b>
          <div className="cus-sub" style={{ color: 'var(--app-text-45)', fontSize: 12 }}>
            {r.code} · tạo {r.created_at ? dayjs(r.created_at).format('DD/MM/YYYY') : '—'}
            {r.customer ? ` · KH ${r.customer.code}` : ''}
          </div>
          <div style={{ fontSize: 12 }}>{countText(r.counts)}</div>
        </div>
      ),
    },
    {
      title: 'Gợi ý gộp', key: 'sugg', width: 260,
      render: (_, r) => (r.suggestions.length ? (
        <Space direction="vertical" size={4}>
          {r.suggestions.map((s) => (
            <Tooltip key={s.id} title={`${s.reason}${s.zone ? ` · ${s.zone}` : ''}`}>
              <Button size="small" icon={<MergeCellsOutlined />} disabled={!canDelete || r.counts.schedule > 0}
                loading={busy === r.id} onClick={() => merge(r, s.id)}>
                Gộp vào {s.name}
              </Button>
            </Tooltip>
          ))}
        </Space>
      ) : <Text type="secondary">Không thấy công trình trùng</Text>),
    },
    {
      title: 'Xử lý', key: 'act', width: isMobile ? 220 : 320,
      render: (_, r) => (
        <Space direction={isMobile ? 'vertical' : 'horizontal'} wrap>
          <Button size="small" icon={<ApartmentOutlined />} disabled={!canEdit} onClick={() => onPlace?.(r)}>
            Xếp khu vực
          </Button>
          <Space.Compact>
            <Select
              size="small" showSearch allowClear style={{ width: 170 }} placeholder="Gộp vào…"
              disabled={!canDelete || r.counts.schedule > 0}
              value={target[r.id]}
              onChange={(v) => setTarget((p) => ({ ...p, [r.id]: v }))}
              options={placedOptions}
              filterOption={(input, option) => option.search.includes(foldText(input).trim())}
            />
            <Button size="small" danger disabled={!target[r.id]} loading={busy === r.id} onClick={() => merge(r, target[r.id])}>
              Gộp
            </Button>
          </Space.Compact>
          {r.counts.schedule > 0 && <Tag color="orange">Có hợp đồng BT — gộp tay ở Kế hoạch</Tag>}
        </Space>
      ),
    },
  ]

  return (
    <Drawer open={open} onClose={onClose} title={`Công trình chưa xếp khu vực (${rows.length})`}
      width={isMobile ? '100%' : 'min(980px, 96vw)'} destroyOnClose>
      <Alert style={{ marginBottom: 12 }} type="info" showIcon
        message="Xếp khu vực = mở form sửa công trình để chọn Danh mục / Khu vực. Gộp = chuyển sự cố, phiếu bảo trì, thiết bị… sang công trình đã có rồi xóa bản trùng (cần quyền Xóa)." />
      <Table size="small" rowKey="id" loading={loading} dataSource={rows} columns={columns} pagination={false}
        scroll={{ x: 760 }} locale={{ emptyText: <Empty description="Mọi công trình đều đã xếp khu vực" /> }} />
    </Drawer>
  )
}
