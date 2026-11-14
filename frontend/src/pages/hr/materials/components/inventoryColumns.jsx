import { Button, Dropdown, Modal, Space, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import { RowActions } from '../../../../components/ui'
import {
  ClockCircleOutlined,
  DownOutlined,
  EditOutlined,
  ExportOutlined,
  HistoryOutlined,
  ImportOutlined,
  PushpinOutlined,
  SwapOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import {
  ALLOCATED_STATUSES,
  EXCEPTION_STATUSES,
  LIFECYCLE_LABELS,
} from '../constants'

const { Text } = Typography

/**
 * Cột bảng thiết bị (tab Kho thiết bị, bảng phẳng bên phải cột loại).
 * showCategory: đang xem «Tất cả» → ghi tên loại dưới tên thiết bị.
 * Mọi hành động truyền vào dạng callback (state modal / form nằm ở MaterialsPage).
 */
export function buildInventoryColumns({
  canEdit,
  showCategory = false,
  onEditAsset,
  onOpenCheckout,
  onOpenCheckin,
  onOpenTransfer,
  onOpenExtend,
  onLifecycleAction,
  onOpenAssetHistory,
  onToggleLocationLock,
  onUpdateNotes,
}) {
  return [
    {
      title: 'Thiết bị',
      dataIndex: 'name',
      width: 260,
      ellipsis: true,
      render: (name, row) => (
        <div className="materials-asset-cell">
          <Space size={6} wrap={false} style={{ whiteSpace: 'nowrap' }}>
            <span className="materials-asset-name">{name}</span>
            {row.asset_code && <span className="materials-asset-code">{row.asset_code}</span>}
          </Space>
          {showCategory && row.category_name && (
            <div className="materials-asset-cat">
              <span className="materials-cat-dot" style={{ background: row.category_color }} aria-hidden />
              {row.category_name}
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'lifecycle_status',
      width: 130,
      render: (s, row) => {
        const meta = LIFECYCLE_LABELS[s] || { color: 'default', text: s }
        return <Tag color={meta.color}>{meta.text}</Tag>
      },
    },
    {
      title: 'Đang ở (theo phiếu) · Người giữ',
      key: 'loc',
      width: 320,
      ellipsis: true,
      render: (_, row) => {
        // Phiếu mượn là nguồn sự thật; lịch phân công chỉ là gợi ý khi khác phiếu
        const place = row.lifecycle_status === 'in_stock'
          ? 'Trong kho'
          : row.slip_place || row.current_building_name || row.current_project_name || '—'
        const holder = row.current_holder_name
        const title = [place, row.location_locked ? 'Cố định' : null, holder].filter(Boolean).join(' · ')
        return (
          <div title={title}>
            <div className="materials-loc-one-line">
              <span className="materials-loc-main">{place}</span>
              {row.location_locked ? (
                <Tag color="gold" style={{ marginInlineStart: 6 }}>
                  Cố định
                </Tag>
              ) : null}
              {row.is_overdue ? (
                <Tag color="error" style={{ marginInlineStart: 6 }}>
                  Quá hạn
                </Tag>
              ) : null}
              {holder ? <span className="materials-loc-sub"> · {holder}</span> : null}
            </div>
            {row.schedule_hint && (
              <Text type="warning" style={{ fontSize: 12 }}>
                Theo lịch hôm nay: {row.schedule_hint}
              </Text>
            )}
          </div>
        )
      },
    },
    {
      title: 'Hạn trả',
      key: 'due',
      width: 110,
      render: (_, row) => {
        if (!row.expected_return_at || row.lifecycle_status === 'in_stock') return <Text type="secondary">—</Text>
        const d = dayjs(row.expected_return_at)
        return row.is_overdue ? (
          <Text type="danger" strong>{d.format('DD/MM/YYYY')}</Text>
        ) : (
          <span>{d.format('DD/MM/YYYY')}</span>
        )
      },
    },
    {
      title: 'Ghi chú',
      dataIndex: 'notes',
      key: 'notes',
      width: 180,
      ellipsis: true,
      render: (notes, row) => {
        if (!canEdit || !onUpdateNotes) {
          return (
            <Text type="secondary" ellipsis title={notes || undefined}>
              {notes || '—'}
            </Text>
          )
        }
        return (
          <Text
            className="materials-notes-cell"
            type="secondary"
            ellipsis
            title={notes ? `${notes} (nhấp để sửa)` : 'Nhấp để sửa'}
            style={{ cursor: 'pointer', display: 'block', minHeight: 22 }}
            editable={{
              tooltip: false,
              triggerType: ['text'],
              icon: <span />,
              onChange: (value) => onUpdateNotes(row, value),
            }}
          >
            {notes || '—'}
          </Text>
        )
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 200,
      fixed: 'right',
      render: (_, row) => {
        const isAllocated = ALLOCATED_STATUSES.includes(row.lifecycle_status)
        const isException = EXCEPTION_STATUSES.includes(row.lifecycle_status)
        const lifecycleItems = (row.lifecycle_next_actions || []).map((a) => ({
          key: a.action,
          label: a.label,
          danger: a.action === 'dispose',
          onClick: () => {
            if (a.action === 'dispose') {
              Modal.confirm({
                title: 'Thanh lý thiết bị?',
                content: `${row.asset_code} – ${row.name} sẽ không còn dùng được.`,
                okText: 'Thanh lý',
                okButtonProps: { danger: true },
                onOk: () => onLifecycleAction(row, a.action),
              })
            } else {
              onLifecycleAction(row, a.action)
            }
          },
        }))
        if (row.latest_repair_id) {
          lifecycleItems.push({
            key: 'view_repair',
            label: `Xem phiếu SC #${row.latest_repair_id}`,
            icon: <ToolOutlined />,
            onClick: () => window.open(`/repairs?id=${row.latest_repair_id}`, '_blank'),
          })
        }
        return (
          <div className="materials-asset-actions">
            {/* Một nút chính theo trạng thái: Xuất / Nhận trả / Xử lý tiếp */}
            {canEdit && row.lifecycle_status === 'in_stock' && (
              <Button size="small" type="primary" icon={<ExportOutlined />} onClick={() => onOpenCheckout(row)}>
                Xuất
              </Button>
            )}
            {canEdit && isAllocated && (
              <Button size="small" icon={<ImportOutlined />} onClick={() => onOpenCheckin(row)}>
                Nhận trả
              </Button>
            )}
            {canEdit && isException && lifecycleItems.length > 0 && (
              <Dropdown menu={{ items: lifecycleItems }} trigger={['click']}>
                <Button size="small" icon={<ToolOutlined />}>
                  Xử lý <DownOutlined />
                </Button>
              </Dropdown>
            )}
            <RowActions
              max={1}
              actions={[
                {
                  key: 'transfer',
                  label: 'Chuyển người / nơi dùng',
                  icon: <SwapOutlined />,
                  hidden: !canEdit || !isAllocated,
                  onClick: () => onOpenTransfer(row),
                },
                {
                  key: 'extend',
                  label: 'Gia hạn trả',
                  icon: <ClockCircleOutlined />,
                  hidden: !canEdit || !isAllocated || !row.current_movement,
                  onClick: () => onOpenExtend(row),
                },
                {
                  key: 'lock',
                  label: row.location_locked ? 'Bỏ cố định tại công trình' : 'Cố định tại công trình',
                  icon: <PushpinOutlined />,
                  hidden:
                    !canEdit || !isAllocated || !row.current_movement ||
                    ['allocated_personal', 'allocated_repair'].includes(row.lifecycle_status),
                  onClick: () => onToggleLocationLock(row),
                },
                { key: 'history', label: 'Lịch sử mượn / trả', icon: <HistoryOutlined />, onClick: () => onOpenAssetHistory(row) },
                { key: 'edit', label: 'Sửa thiết bị', icon: <EditOutlined />, hidden: !canEdit, onClick: () => onEditAsset(row) },
              ]}
            />
          </div>
        )
      },
    },
  ]
}
