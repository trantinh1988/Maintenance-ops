import { useEffect, useMemo, useState } from 'react'
import {
  Button,
  Dropdown,
  Empty,
  Input,
  Pagination,
  Popconfirm,
  Space,
  Tag,
  Tooltip,
} from 'antd'
import {
  DashboardOutlined,
  DeleteOutlined,
  EditOutlined,
  EnvironmentOutlined,
  EyeOutlined,
  FolderOutlined,
  HomeOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import BuildingsMasterMobileList from './mobile/BuildingsMasterMobileList'
import { CONTRACT_META, STATE_META, contractLine, maintenanceLine, toneColor } from '../utils/healthModel'

/** Ô "Bảo trì": trạng thái + việc cần chú ý nhất */
const MaintenanceCell = ({ health }) => {
  const meta = health && STATE_META[health.state]
  if (!meta) return <span className="buildings-muted">Chưa theo dõi</span>
  const line = maintenanceLine(health)
  return (
    <>
      <span className="buildings-state" style={{ '--tone': toneColor(meta.tone) }}>
        {meta.label}
      </span>
      {line && (
        <span
          className="buildings-master-row__sub"
          style={line.tone === 'neutral' ? undefined : { color: toneColor(line.tone) }}
        >
          {line.text}
        </span>
      )}
    </>
  )
}

/** Ô "Hệ thống": số hệ thống khai báo + cảnh báo hệ thống chưa có HĐ */
const SystemsCell = ({ building, health }) => {
  const total = Array.isArray(building.system_types) ? building.system_types.length : 0
  const missing = health?.uncovered_systems?.length || 0
  return (
    <>
      <span>{total ? `${total} hệ thống` : <span className="buildings-muted">Chưa khai báo</span>}</span>
      {missing > 0 && health.contracts > 0 ? (
        <Tooltip title={`Chưa có HĐ bảo trì: ${health.uncovered_systems.join(', ')}`}>
          <span className="buildings-master-row__sub" style={{ color: toneColor('warning') }}>
            {missing} chưa có HĐ
          </span>
        </Tooltip>
      ) : health?.equipment_qty ? (
        <span className="buildings-master-row__sub">
          {health.equipment_qty.toLocaleString('vi-VN')} thiết bị
        </span>
      ) : null}
    </>
  )
}

/** Ô "Hợp đồng đến" */
const ContractCell = ({ health }) => {
  const meta = health && CONTRACT_META[health.contract_state]
  if (!meta) return <span className="buildings-muted">—</span>
  const line = contractLine(health)
  if (!line) return <span className="buildings-muted">{meta.label}</span>
  return (
    <>
      <span style={line.tone === 'neutral' ? undefined : { color: toneColor(line.tone) }}>{line.text}</span>
      {health.contract_state !== 'active' && <span className="buildings-master-row__sub">{meta.label}</span>}
    </>
  )
}

const PAGE_SIZE_OPTIONS = ['10', '20', '50']

const countBuildingsInZone = (zone) => {
  if (!zone?.children?.length) return 0
  return zone.children.filter((child) => child?.building_type === 'building').length
}

/**
 * Master column: searchable + paginated building list for selected zone.
 */
const BuildingMasterList = ({
  buildings = [],
  selectedBuildingId = null,
  zoneId = null,
  hasCategory = false,
  hasZone = false,
  onRowClick,
  onShowModal,
  onDelete,
  onOpenDashboard,
  onAddBuilding,
  onOpenNav,
  selectionLabel = '',
  categoryName = '',
  zones = [],
  selectedZoneId = null,
  onSelectZone,
  canCreate = false,
  canEdit = false,
  canDelete = false,
  isMobile = false,
  healthById = {},
  healthFilter = null,
  healthFilterLabel = '',
  onClearHealthFilter,
  zoneNameOf,
}) => {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  // Lọc theo tình trạng (thẻ thống kê): danh sách lấy từ mọi khu vực, không cần chọn khu vực
  const crossZone = Boolean(healthFilter)
  const listReady = hasZone || crossZone

  useEffect(() => {
    setSearch('')
    setPage(1)
  }, [zoneId, healthFilter])

  useEffect(() => {
    setPage(1)
  }, [search])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return buildings
    return buildings.filter((b) => {
      const name = (b.name || '').toLowerCase()
      const address = (b.address || '').toLowerCase()
      const code = (b.code || '').toLowerCase()
      const responsible = (b.responsible_user || '').toLowerCase()
      return (
        name.includes(q) ||
        address.includes(q) ||
        code.includes(q) ||
        responsible.includes(q)
      )
    })
  }, [buildings, search])

  const pageData = useMemo(() => {
    const start = (page - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, page, pageSize])

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(filtered.length / pageSize) || 1)
    if (page > maxPage) setPage(maxPage)
  }, [filtered.length, pageSize, page])

  let emptyDescription = 'Chọn danh mục bên trái để bắt đầu'
  if (hasCategory && !hasZone) {
    emptyDescription = 'Chọn khu vực để xem danh sách công trình'
  } else if (hasZone && buildings.length === 0) {
    emptyDescription = 'Chưa có công trình trong khu vực này'
  } else if (hasZone && filtered.length === 0) {
    emptyDescription = 'Không tìm thấy công trình phù hợp'
  }
  if (isMobile && !hasCategory) {
    emptyDescription = 'Chọn danh mục để xem khu vực / công trình'
  } else if (isMobile && hasCategory && !hasZone) {
    emptyDescription = 'Chọn khu vực bên trên để xem công trình'
  }
  if (crossZone && filtered.length === 0) emptyDescription = 'Không có công trình nào khớp bộ lọc'

  const showEmpty = !listReady || filtered.length === 0

  const filterBanner = crossZone ? (
    <div className="buildings-health-banner">
      <span>
        Đang lọc <strong>{healthFilterLabel}</strong> trên mọi khu vực · {filtered.length} công trình
      </span>
      <Button size="small" type="link" onClick={onClearHealthFilter}>
        Bỏ lọc
      </Button>
    </div>
  ) : null

  const createMenuItems = [
    {
      key: 'category',
      icon: <FolderOutlined />,
      label: 'Thêm danh mục',
      onClick: () => onShowModal?.('category'),
    },
    {
      key: 'zone',
      icon: <EnvironmentOutlined />,
      label: 'Thêm khu vực',
      onClick: () => onShowModal?.('zone'),
    },
    {
      key: 'building',
      icon: <HomeOutlined />,
      label: 'Thêm công trình',
      onClick: () => onAddBuilding?.(),
    },
  ]

  if (isMobile) {
    return (
      <section className="buildings-master-list buildings-master-list--mobile">
        <div className="mnt-m-toolbar buildings-m-toolbar">
          <div className="mnt-m-toolbar-row">
            <Button
              icon={<FolderOutlined />}
              onClick={onOpenNav}
              className="buildings-m-category-btn"
            >
              <span className="buildings-m-category-btn__label">
                {categoryName || 'Chọn danh mục'}
              </span>
            </Button>
            <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
              {canCreate && (
                <Dropdown menu={{ items: createMenuItems }} trigger={['click']}>
                  <Tooltip title="Thêm">
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      className="mnt-m-btn-icon mnt-m-btn-add"
                      aria-label="Thêm"
                    />
                  </Tooltip>
                </Dropdown>
              )}
            </div>
          </div>

          {hasCategory && (
            <div className="buildings-m-zone-scroll" role="listbox" aria-label="Khu vực">
              {zones.length === 0 ? (
                <span className="buildings-m-zone-empty">Chưa có khu vực trong danh mục này</span>
              ) : (
                zones.map((zone) => {
                  const count = countBuildingsInZone(zone)
                  const active = selectedZoneId === zone.id
                  return (
                    <button
                      key={zone.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`buildings-m-zone-chip${active ? ' is-active' : ''}`}
                      onClick={() => onSelectZone?.(zone.id)}
                    >
                      <EnvironmentOutlined />
                      <span className="buildings-m-zone-chip__name">{zone.name}</span>
                      <Tag
                        color={active ? 'purple' : 'default'}
                        style={{ margin: 0, lineHeight: '18px' }}
                      >
                        {count}
                      </Tag>
                    </button>
                  )
                })
              )}
            </div>
          )}

          {filterBanner}
          {listReady && buildings.length > 0 && (
            <div className="mnt-m-toolbar-row">
              <Input
                allowClear
                className="mnt-m-search"
                prefix={<SearchOutlined style={{ color: '#bfbfbf' }} />}
                placeholder="Tìm tên, địa chỉ, mã..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="buildings-master-list__body">
          {showEmpty ? (
            <div className="buildings-master-list__empty">
              <Empty description={emptyDescription} image={Empty.PRESENTED_IMAGE_SIMPLE}>
                {canCreate && hasZone && buildings.length === 0 && (
                  <Button type="primary" icon={<PlusOutlined />} onClick={onAddBuilding}>
                    Thêm công trình đầu tiên
                  </Button>
                )}
                {!hasCategory && onOpenNav && (
                  <Button type="primary" icon={<FolderOutlined />} onClick={onOpenNav}>
                    Chọn danh mục
                  </Button>
                )}
                {hasCategory && !hasZone && canCreate && (
                  <Button type="primary" icon={<PlusOutlined />} onClick={() => onShowModal?.('zone')}>
                    Thêm khu vực
                  </Button>
                )}
              </Empty>
            </div>
          ) : (
            <BuildingsMasterMobileList
              items={pageData}
              selectedBuildingId={selectedBuildingId}
              selectionLabel={selectionLabel}
              canEdit={canEdit}
              canDelete={canDelete}
              onRowClick={onRowClick}
              onShowModal={onShowModal}
              onDelete={onDelete}
              onOpenDashboard={onOpenDashboard}
              healthById={healthById}
              zoneNameOf={crossZone ? zoneNameOf : null}
            />
          )}
        </div>

        {listReady && filtered.length > 0 && (
          <div className="buildings-master-list__footer">
            <Pagination
              size="small"
              current={page}
              pageSize={pageSize}
              total={filtered.length}
              showSizeChanger
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              showTotal={(total, range) => `${range[0]}-${range[1]} / ${total}`}
              onChange={(nextPage, nextSize) => {
                setPage(nextPage)
                setPageSize(nextSize)
              }}
            />
          </div>
        )}
      </section>
    )
  }

  return (
    <section className="buildings-master-list">
      <div className="buildings-master-list__header">
        <div className="buildings-master-list__header-left">
          {onOpenNav && (
            <Button size="small" className="buildings-master-list__nav-btn" onClick={onOpenNav}>
              Danh mục / Khu vực
            </Button>
          )}
          <Space wrap>
            <HomeOutlined style={{ color: '#722ed1' }} />
            <span className="buildings-master-list__title">Công trình & Thao tác</span>
            {listReady && (
              <Tag style={{ marginInlineStart: 0 }}>
                {filtered.length}
                {filtered.length !== buildings.length ? ` / ${buildings.length}` : ''}
              </Tag>
            )}
          </Space>
          {selectionLabel && !crossZone && (
            <span className="buildings-master-list__breadcrumb">{selectionLabel}</span>
          )}
        </div>
        {canCreate && hasZone && !crossZone && (
          <Button type="primary" icon={<PlusOutlined />} onClick={onAddBuilding}>
            Thêm Công trình
          </Button>
        )}
      </div>

      {filterBanner}

      {listReady && buildings.length > 0 && (
        <div className="buildings-master-list__toolbar">
          <Input
            allowClear
            size="small"
            prefix={<SearchOutlined />}
            placeholder="Tìm theo tên, địa chỉ, mã, NV phụ trách..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="buildings-master-list__search"
          />
        </div>
      )}

      <div className="buildings-master-list__body">
        {showEmpty ? (
          <div className="buildings-master-list__empty">
            <Empty description={emptyDescription} image={Empty.PRESENTED_IMAGE_SIMPLE}>
              {canCreate && hasZone && !crossZone && buildings.length === 0 && (
                <Button type="primary" icon={<PlusOutlined />} onClick={onAddBuilding}>
                  Thêm công trình đầu tiên
                </Button>
              )}
            </Empty>
          </div>
        ) : (
          <div className="buildings-master-table">
            <div className="buildings-master-table__head">
              <span>Công trình</span>
              <span>Bảo trì</span>
              <span>Hệ thống</span>
              <span>Hợp đồng đến</span>
              <span>Thao tác</span>
            </div>
            <ul className="buildings-master-table__body">
              {pageData.map((building) => {
                const isActiveRow = selectedBuildingId === building.id
                return (
                  <li key={building.id}>
                    <div
                      className={`buildings-master-row${isActiveRow ? ' is-active' : ''}`}
                      onClick={(e) => onRowClick(building, e)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onRowClick(building, e)
                        }
                      }}
                    >
                      <span className="buildings-master-row__cell">
                        <span className="buildings-master-row__name" title={building.name}>
                          {building.name}
                          {building.status !== 'active' && <Tag style={{ marginInlineStart: 6 }}>Ngừng</Tag>}
                        </span>
                        <span className="buildings-master-row__sub" title={building.address || ''}>
                          {crossZone && zoneNameOf ? `${zoneNameOf(building)} · ` : ''}
                          {building.address || 'Chưa có địa chỉ'}
                        </span>
                      </span>
                      <span className="buildings-master-row__cell">
                        <MaintenanceCell health={healthById[building.id]} />
                      </span>
                      <span className="buildings-master-row__cell">
                        <SystemsCell building={building} health={healthById[building.id]} />
                      </span>
                      <span className="buildings-master-row__cell">
                        <ContractCell health={healthById[building.id]} />
                      </span>
                      <span
                        className="buildings-master-row__actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Space size={4}>
                          <Tooltip title="Xem chi tiết">
                            <Button
                              type="text"
                              size="small"
                              icon={<EyeOutlined />}
                              onClick={() => onRowClick(building, null)}
                            />
                          </Tooltip>
                          <Tooltip title="Dashboard">
                            <Button
                              type="text"
                              size="small"
                              icon={<DashboardOutlined />}
                              onClick={() => onOpenDashboard(building)}
                            />
                          </Tooltip>
                          {canEdit && (
                            <Tooltip title="Sửa">
                              <Button
                                type="text"
                                size="small"
                                icon={<EditOutlined />}
                                onClick={() =>
                                  onShowModal(
                                    'building',
                                    building.parent ? { id: building.parent } : null,
                                    building
                                  )
                                }
                              />
                            </Tooltip>
                          )}
                          {canDelete && (
                            <Popconfirm
                              title="Xác nhận xóa?"
                              onConfirm={() => onDelete(building.id)}
                              okType="danger"
                            >
                              <Tooltip title="Xóa">
                                <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                              </Tooltip>
                            </Popconfirm>
                          )}
                        </Space>
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>

      {listReady && filtered.length > 0 && (
        <div className="buildings-master-list__footer">
          <Pagination
            size="small"
            current={page}
            pageSize={pageSize}
            total={filtered.length}
            showSizeChanger
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            showTotal={(total, range) => `${range[0]}-${range[1]} / ${total}`}
            onChange={(nextPage, nextSize) => {
              setPage(nextPage)
              setPageSize(nextSize)
            }}
          />
        </div>
      )}
    </section>
  )
}

export default BuildingMasterList
