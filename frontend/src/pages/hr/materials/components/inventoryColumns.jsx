import { Button, Dropdown, Modal, Popconfirm, Space, Tag, Typography } from 'antd'
import {
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  ExportOutlined,
  FolderOutlined,
  HistoryOutlined,
  ImportOutlined,
  PlusOutlined,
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
  selectedAssets,
  onEditSelected,
  onDeleteSelected,
  onAddAsset,
  onEditCategory,
  onDeleteCategory,
  onOpenCheckout,
  onOpenCheckin,
  onOpenTransfer,
  onLifecycleAction,
  onOpenAssetHistory,
  onToggleLocationLock,
  onUpdateNotes,
}) {
  return [
    {
      title: (
        <Space size={8}>
          <span>Loại / Thiết bị</span>
          {(canEdit || canDelete) && (
            <Space size={4}>
              {canEdit && (
                <Button
                  size="small"
                  icon={<EditOutlined />}
                  disabled={selectedAssets.length !== 1}
                  title="Sửa thiết bị đã chọn"
                  onClick={onEditSelected}
                />
              )}
              {canDelete && (
                <Popconfirm
                  title={
                    selectedAssets.length > 1
                      ? `Xóa ${selectedAssets.filter((a) => a.lifecycle_status === 'in_stock').length} thiết bị trong kho?`
                      : 'Xóa thiết bị này?'
                  }
                  onConfirm={onDeleteSelected}
                  disabled={
                    !selectedAssets.length ||
                    !selectedAssets.some((a) => a.lifecycle_status === 'in_stock')
                  }
                >
                  <Button
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    disabled={
                      !selectedAssets.length ||
                      !selectedAssets.some((a) => a.lifecycle_status === 'in_stock')
                    }
                    title="Xóa thiết bị đã chọn"
                  />
                </Popconfirm>
              )}
            </Space>
          )}
        </Space>
      ),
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
              <Tag color={color.tag}>{row.asset_count ?? 0} TB</Tag>
              <Tag color="green">{row.in_stock_count ?? 0} kho</Tag>
              <Tag color="blue">{row.exported_count ?? 0} xuất</Tag>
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
      title: 'Đang tại / Người giữ',
      key: 'loc',
      width: 320,
      ellipsis: true,
      onCell: (row) => categoryCell(row, 0),
      render: (_, row) => {
        if (row.is_category) return null
        const liveName = row.live_location_display
        const stored = row.current_building_name || row.current_project_name
        const place = liveName || stored || '—'
        const holder = row.current_holder_name
        const title = [place, row.location_locked ? 'Cố định' : null, holder].filter(Boolean).join(' · ')
        return (
          <div className="materials-loc-one-line" title={title}>
            <span className="materials-loc-main">{place}</span>
            {row.location_locked ? (
              <Tag color="gold" style={{ marginInlineStart: 6 }}>
                Cố định
              </Tag>
            ) : null}
            {holder ? <span className="materials-loc-sub"> · {holder}</span> : null}
          </div>
        )
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 260,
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
        return (
          <Space size="small" wrap>
            {/* Ưu tiên nút: Thao tác (xử lý) → Xuất → Trả */}
            {EXCEPTION_STATUSES.includes(row.lifecycle_status) && canEdit && (
              <Dropdown
                menu={{
                  items: [
                    ...(row.lifecycle_next_actions || []).map((a) => ({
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
                    })),
                    row.latest_repair_id
                      ? {
                          key: 'view_repair',
                          label: `Xem phiếu SC #${row.latest_repair_id}`,
                          icon: <ToolOutlined />,
                          onClick: () => window.open(`/repairs?id=${row.latest_repair_id}`, '_blank'),
                        }
                      : null,
                  ].filter(Boolean),
                }}
              >
                <Button size="small" type="primary" ghost icon={<ToolOutlined />}>
                  Xử lý tiếp <DownOutlined />
                </Button>
              </Dropdown>
            )}
            {row.lifecycle_status === 'in_stock' && canEdit && (
              <Button
                size="small"
                type="primary"
                icon={<ExportOutlined />}
                onClick={() => onOpenCheckout(row)}
              >
                Xuất
              </Button>
            )}
            {ALLOCATED_STATUSES.includes(row.lifecycle_status) && canEdit && (
              <>
                <Button
                  size="small"
                  icon={<ImportOutlined />}
                  onClick={() => onOpenCheckin(row)}
                >
                  Trả
                </Button>
                <Button
                  size="small"
                  icon={<SwapOutlined />}
                  onClick={() => onOpenTransfer(row)}
                >
                  Chuyển
                </Button>
                {row.lifecycle_status !== 'allocated_personal' && row.current_movement && (
                  <Button size="small" onClick={() => onToggleLocationLock(row)}>
                    {row.location_locked ? 'Bỏ cố định' : 'Cố định'}
                  </Button>
                )}
              </>
            )}
            {/* Xuất kho → SC: under_repair nhưng vẫn còn phiếu mở → cho phép Trả */}
            {row.lifecycle_status === 'under_repair' && row.current_movement && canEdit && (
              <Button
                size="small"
                icon={<ImportOutlined />}
                onClick={() => onOpenCheckin(row)}
              >
                Trả
              </Button>
            )}
            <Button
              size="small"
              icon={<HistoryOutlined />}
              onClick={() => onOpenAssetHistory(row)}
              title="Lịch sử mượn/trả"
            />
          </Space>
        )
      },
    },
  ]
}
