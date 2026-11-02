import { Button, Dropdown, Modal, Popconfirm, Space, Tag, Typography } from 'antd'
import { RowActions } from '../../../../components/ui'
import {
  ClockCircleOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  ExportOutlined,
  FolderOutlined,
  HistoryOutlined,
  ImportOutlined,
  PlusOutlined,
  PushpinOutlined,
  SwapOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import {
  ALLOCATED_STATUSES,
  EXCEPTION_STATUSES,
  LIFECYCLE_LABELS,
  getCategoryColor,
} from '../constants'

const { Text } = Typography

/** Dòng loại: tên + số TB/kho/xuất trải qua Ghi chú, Trạng thái, Đang tại. */
const CATEGORY_NAME_COL_SPAN = 4

function categoryCell(row, span) {
  if (!row.is_category) return {}
  return { colSpan: span }
}

/**
 * Xây dựng cột cho bảng cây Loại / Thiết bị.
 * Tất cả hành động được truyền vào dưới dạng callback để tránh phụ thuộc vòng
 * với MaterialsPage (nơi giữ state modal/form).
 */
export function buildInventoryColumns({
  canCreate,
  canEdit,
  canDelete,
  onAddAsset,
  onEditAsset,
  onEditCategory,
  onDeleteCategory,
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
      title: 'Loại / Thiết bị',
      dataIndex: 'name',
      width: 260,
      ellipsis: true,
      onCell: (row) => categoryCell(row, CATEGORY_NAME_COL_SPAN),
      render: (name, row) => {
        if (row.is_category) {
          const color = getCategoryColor(row.category_id ?? row.id)
          return (
            <Space size={6} wrap={false} style={{ whiteSpace: 'nowrap' }}>
              <span
                className="materials-cat-dot"
                style={{ background: color.ink }}
                aria-hidden
              />
              <FolderOutlined style={{ color: color.ink }} />
              <Text strong style={{ fontSize: 14, color: color.ink }}>
                {name}
              </Text>
              <Tag>{row.asset_count ?? 0} TB</Tag>
              <Tag color="success">{row.in_stock_count ?? 0} trong kho</Tag>
              <Tag color="processing">{row.exported_count ?? 0} đang mượn</Tag>
            </Space>
          )
        }
        return (
          <Space size={6} wrap={false} style={{ whiteSpace: 'nowrap' }}>
            <span className="materials-asset-name">{name}</span>
            {row.asset_code && (
              <span className="materials-asset-code">{row.asset_code}</span>
            )}
          </Space>
        )
      },
    },
    {
      title: 'Ghi chú',
      dataIndex: 'notes',
      key: 'notes',
      width: 180,
      ellipsis: true,
      onCell: (row) => categoryCell(row, 0),
      render: (notes, row) => {
        if (row.is_category) return <Text type="secondary">—</Text>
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
      title: 'Trạng thái',
      dataIndex: 'lifecycle_status',
      width: 130,
      onCell: (row) => categoryCell(row, 0),
      render: (s, row) => {
        if (row.is_category) return null
        const meta = LIFECYCLE_LABELS[s] || { color: 'default', text: s }
        return <Tag color={meta.color}>{meta.text}</Tag>
      },
    },
    {
      title: 'Nơi dùng (theo phiếu) / Người giữ',
      key: 'loc',
      width: 320,
      ellipsis: true,
      onCell: (row) => categoryCell(row, 0),
      render: (_, row) => {
        if (row.is_category) return null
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
      title: 'Thao tác',
      key: 'actions',
      width: 200,
      fixed: 'right',
      render: (_, row) => {
        if (row.is_category) {
          return (
            <Space size="small" wrap>
              {canCreate && row.category_id && (
                <Button size="small" icon={<PlusOutlined />} onClick={() => onAddAsset(row.category_id)}>
                  Thêm TB
                </Button>
              )}
              {canEdit && row.category_id && (
                <Button size="small" icon={<EditOutlined />} onClick={() => onEditCategory(row)} />
              )}
              {canDelete && row.category_id && (
                <Popconfirm
                  title="Xóa loại này?"
                  description={
                    (row.children?.length || 0) > 0
                      ? 'Loại còn thiết bị — cần xóa/chuyển hết thiết bị trước.'
                      : 'Thao tác không hoàn tác.'
                  }
                  onConfirm={() => onDeleteCategory(row)}
                >
                  <Button size="small" danger icon={<DeleteOutlined />} />
                </Popconfirm>
              )}
            </Space>
          )
        }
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
