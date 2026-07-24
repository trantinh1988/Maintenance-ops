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
}) => {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  useEffect(() => {
    setSearch('')
    setPage(1)
  }, [zoneId])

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

  const showEmpty = !hasZone || filtered.length === 0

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
                        style={{ margin: 0, lineHeight: '18px', fontSize: 11 }}
                      >
                        {count}
                      </Tag>
                    </button>
                  )
                })
              )}
            </div>
          )}

          {hasZone && buildings.length > 0 && (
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
            />
          )}
        </div>

        {hasZone && filtered.length > 0 && (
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
            {hasZone && (
              <Tag color="purple" style={{ marginInlineStart: 0 }}>
                {filtered.length}
                {filtered.length !== buildings.length ? ` / ${buildings.length}` : ''}
              </Tag>
            )}
          </Space>
          {selectionLabel && (
            <span className="buildings-master-list__breadcrumb">{selectionLabel}</span>
          )}
        </div>
        {canCreate && hasZone && (
          <Button type="primary" icon={<PlusOutlined />} onClick={onAddBuilding}>
            Thêm Công trình
          </Button>
        )}
      </div>

      {hasZone && buildings.length > 0 && (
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
              {canCreate && hasZone && buildings.length === 0 && (
                <Button type="primary" icon={<PlusOutlined />} onClick={onAddBuilding}>
                  Thêm công trình đầu tiên
                </Button>
              )}
            </Empty>
          </div>
        ) : (
          <div className="buildings-master-table">
            <div className="buildings-master-table__head">
              <span>Tên công trình</span>
              <span>Địa chỉ</span>
              <span>Loại</span>
              <span>Trạng thái</span>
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
                      <span className="buildings-master-row__name" title={building.name}>
                        {building.name}
                      </span>
                      <span className="buildings-master-row__addr" title={building.address || ''}>
                        {building.address || '-'}
                      </span>
                      <span>
                        <Tag color="purple" style={{ margin: 0 }}>
                          Công trình
                        </Tag>
                      </span>
                      <span>
                        <Tag color={building.status === 'active' ? 'success' : 'default'}>
                          {building.status === 'active' ? 'Hoạt động' : 'Ngừng'}
                        </Tag>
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

      {hasZone && filtered.length > 0 && (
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
