import { useEffect, useMemo, useState } from 'react'
import {
  Button,
  Checkbox,
  Collapse,
  Dropdown,
  Empty,
  Modal,
  Popconfirm,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd'
import {
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  FolderOutlined,
  HistoryOutlined,
  ImportOutlined,
  PlusOutlined,
  PushpinFilled,
  PushpinOutlined,
  SwapOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import {
  ALLOCATED_STATUSES,
  EXCEPTION_STATUSES,
  LIFECYCLE_LABELS,
  getCategoryColor,
} from '../../constants'

const { Text } = Typography

function AssetCard({
  row,
  categoryColor,
  selected,
  canEdit,
  canDelete,
  onToggleSelect,
  onOpenCheckout,
  onOpenCheckin,
  onOpenTransfer,
  onLifecycleAction,
  onOpenAssetHistory,
  onToggleLocationLock,
  onUpdateNotes,
}) {
  const meta = LIFECYCLE_LABELS[row.lifecycle_status] || {
    color: 'default',
    text: row.lifecycle_status,
  }
  // Phiếu mượn là nguồn sự thật; lịch phân công chỉ là gợi ý khi khác phiếu
  const place = row.lifecycle_status === 'in_stock'
    ? 'Trong kho'
    : row.slip_place || row.current_building_name || row.current_project_name || '—'
  const holder = row.current_holder_name

  const lifecycleMenuItems = (row.lifecycle_next_actions || [])
    .map((a) => ({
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
    .concat(
      row.latest_repair_id
        ? [
            {
              key: 'view_repair',
              label: `Xem phiếu SC #${row.latest_repair_id}`,
              icon: <ToolOutlined />,
              onClick: () => window.open(`/repairs?id=${row.latest_repair_id}`, '_blank'),
            },
          ]
        : []
    )

  const locLine = holder ? `${place} · ${holder}` : place
  const notesText = row.notes || ''
  const isInStock = row.lifecycle_status === 'in_stock'
  const statusClass = isInStock ? 'is-in-stock' : 'is-checked-out'

  return (
    <div
      className={`materials-m-card materials-m-asset-card ${statusClass}${selected ? ' is-selected' : ''}`}
      style={
        categoryColor && !selected
          ? { background: categoryColor.soft }
          : undefined
      }
    >
      <div className="materials-m-asset-row">
        {(canEdit || canDelete) && (
          <Checkbox
            checked={selected}
            onChange={() => onToggleSelect(row.key)}
            className="materials-m-card-check"
          />
        )}
        <div className="materials-m-asset-body">
          <div className="materials-m-asset-name-row" title={row.name}>
            <span className="materials-asset-name materials-m-asset-name-primary">
              {row.name}
            </span>
          </div>
          <div className="materials-m-asset-head">
            {row.asset_code && (
              <span className="materials-asset-code">{row.asset_code}</span>
            )}
            <Tag color={meta.color} className="materials-m-asset-status">
              {meta.text}
            </Tag>
          </div>
          <div className="materials-m-asset-sub" title={locLine}>
            <span className="materials-m-asset-loc">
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
            </span>
          </div>
          {row.schedule_hint && (
            <Text type="warning" style={{ fontSize: 12 }}>
              Theo lịch hôm nay: {row.schedule_hint}
            </Text>
          )}
          {(notesText || (canEdit && onUpdateNotes)) && (
            <div className="materials-m-asset-notes">
              {canEdit && onUpdateNotes ? (
                <Text
                  className="materials-notes-cell materials-m-card-notes-wrap"
                  type="secondary"
                  title={notesText ? `${notesText} (nhấp để sửa)` : 'Nhấp để thêm ghi chú'}
                  editable={{
                    tooltip: false,
                    triggerType: ['text'],
                    icon: <span />,
                    autoSize: { minRows: 1, maxRows: 6 },
                    onChange: (value) => onUpdateNotes(row, value),
                  }}
                >
                  {notesText || 'Ghi chú'}
                </Text>
              ) : (
                <Text type="secondary" className="materials-m-card-notes-wrap">
                  {notesText}
                </Text>
              )}
            </div>
          )}
        </div>
        <div className="materials-m-asset-actions">
          {EXCEPTION_STATUSES.includes(row.lifecycle_status) &&
            canEdit &&
            lifecycleMenuItems.length > 0 && (
              <Dropdown menu={{ items: lifecycleMenuItems }}>
                <Button
                  size="small"
                  type="primary"
                  ghost
                  icon={<ToolOutlined />}
                  title="Xử lý tiếp"
                  aria-label="Xử lý tiếp"
                />
              </Dropdown>
            )}
          {row.lifecycle_status === 'in_stock' && canEdit && (
            <Button
              type="primary"
              size="small"
              icon={<ExportOutlined />}
              onClick={() => onOpenCheckout(row)}
              title="Xuất"
              aria-label="Xuất"
            />
          )}
          {ALLOCATED_STATUSES.includes(row.lifecycle_status) && canEdit && (
            <>
              <Button
                size="small"
                icon={<ImportOutlined />}
                onClick={() => onOpenCheckin(row)}
                title="Trả"
                aria-label="Trả"
              />
              <Button
                size="small"
                icon={<SwapOutlined />}
                onClick={() => onOpenTransfer(row)}
                title="Chuyển"
                aria-label="Chuyển"
              />
              {!['allocated_personal', 'allocated_repair'].includes(row.lifecycle_status) && row.current_movement && (
                <Button
                  size="small"
                  icon={
                    row.location_locked ? (
                      <PushpinFilled style={{ color: 'var(--c-tx-d48806)' }} />
                    ) : (
                      <PushpinOutlined />
                    )
                  }
                  onClick={() => onToggleLocationLock(row)}
                  title={row.location_locked ? 'Bỏ cố định' : 'Cố định tại công trình'}
                  aria-label={row.location_locked ? 'Bỏ cố định' : 'Cố định tại công trình'}
                />
              )}
            </>
          )}
          <Button
            size="small"
            icon={<HistoryOutlined />}
            onClick={() => onOpenAssetHistory(row)}
            title="Lịch sử mượn/trả"
            aria-label="Lịch sử mượn/trả"
          />
        </div>
      </div>
    </div>
  )
}

const InventoryCardList = ({
  loading,
  filters,
  tableRows,
  selectedAssetKeys,
  setSelectedAssetKeys,
  canCreate,
  canEdit,
  canDelete,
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
}) => {
  const categories = useMemo(
    () => (tableRows || []).filter((r) => r.is_category),
    [tableRows]
  )

  const [openKeys, setOpenKeys] = useState([])

  useEffect(() => {
    const stockScoped =
      Boolean(filters?.lifecycle_status) || Boolean(filters?.lifecycle_group) || Boolean(filters?.search)
    if (!stockScoped || loading) return
    setOpenKeys(categories.map((c) => c.key))
  }, [
    filters?.lifecycle_status,
    filters?.lifecycle_group,
    filters?.category_id,
    filters?.search,
    categories,
    loading,
  ])

  const selectedSet = useMemo(() => new Set(selectedAssetKeys), [selectedAssetKeys])

  const toggleSelect = (key) => {
    setSelectedAssetKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    )
  }

  if (loading && !categories.length) {
    return (
      <div className="materials-m-loading">
        <Spin />
      </div>
    )
  }

  if (!categories.length) {
    return (
      <Empty
        description="Chưa có loại công cụ - dụng cụ — hãy thêm «Máy Khoan», «Thang»…"
        className="materials-m-empty"
      />
    )
  }

  const collapseItems = categories.map((cat, index) => {
    const color = getCategoryColor(cat.category_id ?? cat.id, index)
    return {
      key: cat.key,
      className: 'materials-m-cat-item',
      styles: {
        header: {
          background: color.soft,
          borderLeft: `4px solid ${color.ink}`,
        },
      },
      label: (
        <div className="materials-m-cat-label">
          <Space size={6} wrap>
            <span className="materials-m-cat-dot" style={{ background: color.ink }} />
            <FolderOutlined style={{ color: color.ink }} />
            <Text strong style={{ color: color.ink }}>
              {cat.name}
            </Text>
            <Tag>{cat.asset_count ?? 0} TB</Tag>
            <Tag color="success">{cat.in_stock_count ?? 0} kho</Tag>
            <Tag color="processing">{cat.exported_count ?? 0} mượn</Tag>
          </Space>
        </div>
      ),
      extra: (
        <Space size={4} onClick={(e) => e.stopPropagation()}>
          {canCreate && cat.category_id && (
            <Button
              size="small"
              type="text"
              icon={<PlusOutlined />}
              onClick={() => onAddAsset(cat.category_id)}
            />
          )}
          {canEdit && cat.category_id && (
            <Button
              size="small"
              type="text"
              icon={<EditOutlined />}
              onClick={() => onEditCategory(cat)}
            />
          )}
          {canDelete && cat.category_id && (
            <Popconfirm
              title="Xóa loại này?"
              description={
                (cat.children?.length || 0) > 0
                  ? 'Loại còn thiết bị — cần xóa/chuyển hết thiết bị trước.'
                  : 'Thao tác không hoàn tác.'
              }
              onConfirm={() => onDeleteCategory(cat)}
            >
              <Button size="small" type="text" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          )}
        </Space>
      ),
      children: (
        <div className="materials-m-card-list">
          {(cat.children || []).length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có thiết bị" />
          ) : (
            (cat.children || []).map((asset) => (
              <AssetCard
                key={asset.key}
                row={asset}
                categoryColor={color}
                selected={selectedSet.has(asset.key)}
                canEdit={canEdit}
                canDelete={canDelete}
                onToggleSelect={toggleSelect}
                onOpenCheckout={onOpenCheckout}
                onOpenCheckin={onOpenCheckin}
                onOpenTransfer={onOpenTransfer}
                onLifecycleAction={onLifecycleAction}
                onOpenAssetHistory={onOpenAssetHistory}
                onToggleLocationLock={onToggleLocationLock}
                onUpdateNotes={onUpdateNotes}
              />
            ))
          )}
        </div>
      ),
    }
  })

  return (
    <div className="materials-m-inventory">
      <Collapse
        className="materials-m-collapse"
        activeKey={openKeys}
        onChange={setOpenKeys}
        items={collapseItems}
      />
    </div>
  )
}

export default InventoryCardList
