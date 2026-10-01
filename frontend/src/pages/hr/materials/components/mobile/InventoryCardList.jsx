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
  LIFECYCLE_GROUP_EXPORTED,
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
  const liveName = row.live_location_display
  const stored = row.current_building_name || row.current_project_name
  const place = liveName || stored || '—'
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
              {holder ? <span className="materials-loc-sub"> · {holder}</span> : null}
            </span>
          </div>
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
              {row.lifecycle_status !== 'allocated_personal' && row.current_movement && (
                <Button
                  size="small"
                  icon={
                    row.location_locked ? (
                      <PushpinFilled style={{ color: '#d48806' }} />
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
          {row.lifecycle_status === 'under_repair' && row.current_movement && canEdit && (
            <Button
              size="small"
              icon={<ImportOutlined />}
              onClick={() => onOpenCheckin(row)}
              title="Trả"
              aria-label="Trả"
            />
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
  selectedAssets,
  canCreate,
  canEdit,
  canDelete,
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
}) => {
  const categories = useMemo(
    () => (tableRows || []).filter((r) => r.is_category),
    [tableRows]
  )

  const [openKeys, setOpenKeys] = useState([])

  useEffect(() => {
    const stockScoped =
      filters?.lifecycle_status === 'in_stock' ||
      filters?.lifecycle_group === LIFECYCLE_GROUP_EXPORTED
    if (!stockScoped || loading) return
    setOpenKeys(categories.map((c) => c.key))
  }, [
    filters?.lifecycle_status,
    filters?.lifecycle_group,
    filters?.category_id,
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
        description="Chưa có loại vật tư — hãy thêm «Máy Khoan», «Thang»…"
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
            <Tag color={color.tag}>{cat.asset_count ?? 0} TB</Tag>
            <Tag color="green">{cat.in_stock_count ?? 0} kho</Tag>
            <Tag color="blue">{cat.exported_count ?? 0} xuất</Tag>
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

  const canDeleteSelected =
    selectedAssets.length > 0 &&
    selectedAssets.some((a) => a.lifecycle_status === 'in_stock')

  return (
    <div className="materials-m-inventory">
      {(canEdit || canDelete) && selectedAssets.length > 0 && (
        <div className="materials-m-bulk-bar">
          <span>Đã chọn {selectedAssets.length}</span>
          <Space size={8}>
            {canEdit && (
              <Button
                size="small"
                icon={<EditOutlined />}
                disabled={selectedAssets.length !== 1}
                onClick={onEditSelected}
              >
                Sửa
              </Button>
            )}
            {canDelete && (
              <Popconfirm
                title={
                  selectedAssets.length > 1
                    ? `Xóa ${selectedAssets.filter((a) => a.lifecycle_status === 'in_stock').length} thiết bị trong kho?`
                    : 'Xóa thiết bị này?'
                }
                onConfirm={onDeleteSelected}
                disabled={!canDeleteSelected}
              >
                <Button size="small" danger icon={<DeleteOutlined />} disabled={!canDeleteSelected}>
                  Xóa
                </Button>
              </Popconfirm>
            )}
            <Button size="small" type="link" onClick={() => setSelectedAssetKeys([])}>
              Bỏ chọn
            </Button>
          </Space>
        </div>
      )}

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
