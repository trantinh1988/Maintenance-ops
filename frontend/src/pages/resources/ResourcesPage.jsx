import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Pagination,
  Select,
  Spin,
  Table,
  Tag,
  Tooltip,
  message,
} from 'antd'
import {
  ClearOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseData } from '../../utils/api'
import useIsMobile from '../../hooks/useIsMobile'
import useModulePermission from '../../hooks/useModulePermission'
import { FilterButton, PageToolbar, ReloadButton, RowActions } from '../../components/ui'
import MaintenanceFilterDrawer from '../Maintenance/components/mobile/MaintenanceFilterDrawer'
import ResourceFormDrawer from './components/ResourceFormDrawer'
import ResourceKindIcon from './components/ResourceKindIcon'
import DocIndexBadge, { DocIndexSummary, canReindex, docIndexBusy } from './components/DocIndexBadge'
import ResourcesMobileList from './components/mobile/ResourcesMobileList'
import {
  RESOURCE_PAGES,
  apiErrorMessage,
  foldSearch,
  formatFileSize,
  groupBrandOptions,
  resourceKindLabel,
} from './constants'
import { openProjectDocument } from '../../utils/documentUrl'
import { openResourceDoc } from '../../utils/resourceDocLink'
import { fetchResourceBlob, triggerBlobDownload } from './fileActions'
import '../Maintenance/maintenance.css'
import './resources.css'

const sortByName = (rows) => [...rows].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'))

export default function ResourcesPage() {
  const { pathname } = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const config = RESOURCE_PAGES[pathname]
  const byBrand = config?.scope === 'brand'
  const isMobile = useIsMobile()
  const { canCreate, canEdit, canDelete } = useModulePermission(config?.module)
  const [form] = Form.useForm()

  const [buildings, setBuildings] = useState([])
  const [systems, setSystems] = useState([])
  const [brands, setBrands] = useState([])
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [siteName, setSiteName] = useState()
  const [systemTypeId, setSystemTypeId] = useState()
  const [brandId, setBrandId] = useState()
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const searchRef = useRef('')
  const [filterOpen, setFilterOpen] = useState(true)
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [indexSummary, setIndexSummary] = useState(null)
  const [linkedDoc, setLinkedDoc] = useState(null)

  // Ba trang dùng chung component: đổi trang thì bỏ bộ lọc của trang trước.
  useEffect(() => {
    setPage(1)
    setSiteName(undefined)
    setSystemTypeId(undefined)
    setBrandId(undefined)
    setSearchInput('')
    setSearch('')
    searchRef.current = ''
    setFormOpen(false)
    setEditing(null)
  }, [config?.category])

  useEffect(() => {
    if (byBrand) return undefined
    let cancelled = false
    api.get('/resource-files/sites/')
      .then((response) => {
        if (!cancelled) setBuildings(Array.isArray(response.data) ? response.data : [])
      })
      .catch(() => {
        if (!cancelled) message.error('Không tải được danh sách công trình')
      })
    return () => {
      cancelled = true
    }
  }, [byBrand])

  useEffect(() => {
    let cancelled = false
    api.get('/system-types/')
      .then((response) => {
        if (!cancelled) setSystems(sortByName(getResponseData(response)))
      })
      .catch(() => {
        if (!cancelled) message.error('Không tải được danh sách hệ thống')
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!byBrand || !systemTypeId) {
      setBrands([])
      return undefined
    }
    let cancelled = false
    api.get('/resource-brands/', { params: { system_type: systemTypeId } })
      .then((response) => {
        if (!cancelled) setBrands(getResponseData(response))
      })
      .catch(() => {
        if (!cancelled) setBrands([])
      })
    return () => {
      cancelled = true
    }
  }, [byBrand, systemTypeId])

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim()
      if (searchRef.current === next) return
      searchRef.current = next
      setSearch(next)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput])

  // Hệ thống để lọc: theo công trình đang chọn (công trình ngoài cây danh mục → mọi hệ thống).
  const systemFilterOptions = useMemo(() => {
    const selected = !byBrand && siteName ? buildings.find((item) => item.name === siteName) : null
    const source = selected?.in_catalog ? selected.system_types || [] : systems
    return source.map((item) => ({ value: item.id, label: item.name }))
  }, [byBrand, buildings, siteName, systems])

  const loadIndexSummary = useCallback(async () => {
    if (!config?.indexed) {
      setIndexSummary(null)
      return
    }
    try {
      const response = await api.get('/resource-files/index-summary/', { params: { category: config.category } })
      setIndexSummary(response.data || null)
    } catch {
      setIndexSummary(null)
    }
  }, [config?.category, config?.indexed])

  const loadFiles = useCallback(async ({ silent = false } = {}) => {
    if (!config?.category) return
    if (!silent) setLoading(true)
    loadIndexSummary()
    try {
      const response = await api.get('/resource-files/', {
        params: {
          category: config.category,
          page,
          page_size: pageSize,
          ...(siteName ? { site_name: siteName } : {}),
          ...(systemTypeId ? { system_type: systemTypeId } : {}),
          ...(brandId ? { brand: brandId } : {}),
          ...(search ? { search } : {}),
        },
      })
      const data = response.data
      setItems(Array.isArray(data?.results) ? data.results : [])
      setTotal(Number(data?.count) || 0)
    } catch (error) {
      if (silent) return
      message.error(apiErrorMessage(error, 'Không tải được danh sách tài liệu'))
      setItems([])
      setTotal(0)
    } finally {
      if (!silent) setLoading(false)
    }
  }, [config?.category, page, pageSize, siteName, systemTypeId, brandId, search, loadIndexSummary])

  useEffect(() => {
    loadFiles()
  }, [loadFiles])

  // Máy chủ đọc nội dung tài liệu mỗi phút: còn file chờ / đang đọc thì tự cập nhật trạng thái.
  const indexWaiting = items.some((item) => docIndexBusy(item.doc_index))
  useEffect(() => {
    if (!indexWaiting) return undefined
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadFiles({ silent: true })
    }, 30000)
    return () => clearInterval(timer)
  }, [indexWaiting, loadFiles])

  const handleReindex = async (record) => {
    try {
      const response = await api.post(`/resource-files/${record.id}/reindex/`)
      setItems((current) => current.map((item) => (
        item.id === record.id ? { ...item, doc_index: response.data } : item
      )))
      loadIndexSummary()
      message.success('Máy chủ sẽ đọc lại nội dung tài liệu trong vài phút tới')
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không yêu cầu đọc lại được'))
    }
  }

  const openCreate = useCallback(() => {
    setEditing(null)
    form.resetFields()
    // Đang lọc theo hệ thống / hãng / công trình nào thì điền sẵn cho nhanh.
    form.setFieldsValue({
      system_type: systemTypeId,
      ...(byBrand ? { brand: brandId } : { building: siteName }),
    })
    setFormOpen(true)
  }, [form, systemTypeId, byBrand, brandId, siteName])

  // ?create=1 — mở form tạo (quy ước chung của app).
  useEffect(() => {
    if (searchParams.get('create') !== '1' || !config) return
    if (canCreate) openCreate()
    const next = new URLSearchParams(searchParams)
    next.delete('create')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams, canCreate, openCreate, config])

  // ?doc=<id>&page=<n> — link nguồn của Trợ lý tra cứu. Mở tab mới phải từ thao tác bấm (trình duyệt chặn
  // cửa sổ bật lên tự động) → hiện thẻ tài liệu có nút Xem đúng trang.
  const docParam = searchParams.get('doc')
  const pageParam = searchParams.get('page')
  useEffect(() => {
    if (!docParam || !/^\d+$/.test(docParam) || !config) {
      setLinkedDoc(null)
      return undefined
    }
    let cancelled = false
    const page = /^\d+$/.test(pageParam || '') ? Number(pageParam) : null
    api.get(`/resource-files/${docParam}/`)
      .then((response) => {
        if (!cancelled) setLinkedDoc({ ...response.data, page })
      })
      .catch(() => {
        if (!cancelled) {
          setLinkedDoc(null)
          message.error('Không tìm thấy tài liệu hoặc bạn không có quyền xem')
        }
      })
    return () => {
      cancelled = true
    }
  }, [docParam, pageParam, config])

  const closeLinkedDoc = () => {
    setLinkedDoc(null)
    const next = new URLSearchParams(searchParams)
    next.delete('doc')
    next.delete('page')
    setSearchParams(next, { replace: true })
  }

  const linkedDocBanner = linkedDoc ? (
    <Alert
      className="res-linked-doc"
      type="info"
      showIcon
      closable
      onClose={closeLinkedDoc}
      message={(
        <span>
          <strong>{linkedDoc.name}</strong>
          {linkedDoc.page ? ` — trang ${linkedDoc.page}` : ''}
          {linkedDoc.system_type_name ? <span className="res-muted"> · {linkedDoc.system_type_name}</span> : null}
          {linkedDoc.brand_name ? <span className="res-muted"> · {linkedDoc.brand_name}</span> : null}
        </span>
      )}
      action={(
        <Button
          size="small"
          type="primary"
          icon={<EyeOutlined />}
          onClick={() => openResourceDoc({ id: linkedDoc.id, name: linkedDoc.name, page: linkedDoc.page }, api, message)}
        >
          {linkedDoc.page ? `Xem trang ${linkedDoc.page}` : 'Xem'}
        </Button>
      )}
    />
  ) : null

  const openEdit = (record) => {
    setEditing(record)
    form.setFieldsValue({
      building: record.building_name || undefined,
      system_type: record.system_type,
      brand: record.brand,
      name: record.name,
      notes: record.notes || '',
    })
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
    form.resetFields()
  }

  const handleView = (record) => {
    openProjectDocument(
      { id: record.id, name: record.name, _downloadEndpoint: 'resource-files' },
      api,
      message,
    )
  }

  const handleDownload = async (record) => {
    try {
      const blob = await fetchResourceBlob(record, false)
      triggerBlobDownload(blob, record.name)
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không tải được file'))
    }
  }

  const handleDelete = async (record) => {
    try {
      await api.delete(`/resource-files/${record.id}/`)
      message.success('Đã xóa tài liệu')
      if (items.length === 1 && page > 1) setPage((current) => current - 1)
      else loadFiles()
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không xóa được tài liệu'))
    }
  }

  const handleSubmit = async () => {
    let values
    try {
      values = await form.validateFields()
    } catch {
      return
    }
    setSaving(true)
    try {
      if (editing) {
        await api.patch(`/resource-files/${editing.id}/`, {
          name: (values.name || '').trim() || editing.name,
          notes: values.notes || '',
          system_type: values.system_type,
          ...(byBrand ? { brand: values.brand } : { site_name: values.building }),
        })
        message.success('Đã cập nhật tài liệu')
      } else {
        const files = (values.files || []).map((item) => item.originFileObj).filter(Boolean)
        if (!files.length) {
          message.error('Vui lòng chọn file')
          return
        }
        const customName = (values.name || '').trim()
        let failed = 0
        for (const file of files) {
          const body = new FormData()
          body.append('category', config.category)
          body.append('system_type', values.system_type)
          if (byBrand) body.append('brand', values.brand)
          else body.append('site_name', values.building)
          body.append('name', files.length === 1 && customName ? customName : file.name)
          body.append('notes', values.notes || '')
          body.append('file', file)
          try {
            await api.post('/resource-files/', body)
          } catch (error) {
            failed += 1
            message.error(`${file.name}: ${apiErrorMessage(error, 'Không tải được file')}`)
          }
        }
        const uploaded = files.length - failed
        if (uploaded > 0) message.success(`Đã tải lên ${uploaded} file`)
        if (uploaded === 0) return
      }
      closeForm()
      if (page === 1) loadFiles()
      else setPage(1)
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không lưu được tài liệu'))
    } finally {
      setSaving(false)
    }
  }

  const filterCount = [siteName, systemTypeId, brandId].filter((value) => value != null).length
  const filtering = filterCount > 0 || Boolean(search)

  const clearFilters = () => {
    setSiteName(undefined)
    setSystemTypeId(undefined)
    setBrandId(undefined)
    setSearchInput('')
    setSearch('')
    searchRef.current = ''
    setPage(1)
  }

  const rowActions = (record) => [
    { key: 'view', label: 'Xem', icon: <EyeOutlined />, onClick: () => handleView(record) },
    { key: 'download', label: 'Tải xuống', icon: <DownloadOutlined />, onClick: () => handleDownload(record) },
    { key: 'edit', label: 'Sửa', icon: <EditOutlined />, hidden: !canEdit, onClick: () => openEdit(record) },
    {
      key: 'reindex',
      label: 'Đọc lại nội dung',
      icon: <ReloadOutlined />,
      hidden: !canEdit || !canReindex(record.doc_index),
      onClick: () => handleReindex(record),
    },
    {
      key: 'delete',
      label: 'Xóa',
      icon: <DeleteOutlined />,
      danger: true,
      hidden: !canDelete,
      confirm: 'Xóa tài liệu này?',
      onClick: () => handleDelete(record),
    },
  ]

  const columns = [
    {
      title: 'Tài liệu',
      dataIndex: 'name',
      ellipsis: { showTitle: false },
      render: (value, record) => (
        <div className="res-name-cell">
          <ResourceKindIcon name={value} />
          <div className="res-name-text">
            <Tooltip title={value}>
              <button type="button" className="res-name-link" onClick={() => handleView(record)}>
                {value}
              </button>
            </Tooltip>
            {record.notes ? <div className="res-notes">{record.notes}</div> : null}
            {record.doc_index ? <DocIndexBadge index={record.doc_index} /> : null}
          </div>
        </div>
      ),
    },
    byBrand
      ? {
          title: 'Hãng',
          dataIndex: 'brand_name',
          width: 160,
          ellipsis: true,
          render: (value) => value || '—',
        }
      : {
          title: 'Công trình',
          dataIndex: 'building_name',
          width: 220,
          ellipsis: true,
          render: (value) => value || '—',
        },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      width: 170,
      ellipsis: true,
      render: (value) => value || '—',
    },
    {
      title: 'Định dạng',
      width: 110,
      render: (_, record) => (
        <span className="res-format">
          <Tag>{resourceKindLabel(record.name)}</Tag>
          <span className="res-muted">{formatFileSize(record.file_size)}</span>
        </span>
      ),
    },
    {
      title: 'Cập nhật',
      dataIndex: 'created_at',
      width: 150,
      render: (value, record) => (
        <div>
          <div>{value ? dayjs(value).format('DD/MM/YYYY') : '—'}</div>
          {record.uploaded_by_name ? <div className="res-muted">{record.uploaded_by_name}</div> : null}
        </div>
      ),
    },
    {
      title: '',
      key: 'actions',
      width: 112,
      align: 'right',
      render: (_, record) => <RowActions actions={rowActions(record)} />,
    },
  ]

  if (!config) return null

  const searchBox = (
    <Input
      allowClear
      prefix={<SearchOutlined />}
      placeholder={byBrand ? 'Tìm tên tài liệu, hãng, hệ thống…' : 'Tìm tên tài liệu, công trình…'}
      value={searchInput}
      onChange={(event) => setSearchInput(event.target.value)}
      style={{ width: isMobile ? '100%' : 280 }}
    />
  )

  const systemSelect = (
    <Select
      allowClear
      showSearch
      optionFilterProp="label"
      placeholder="Hệ thống"
      value={systemTypeId}
      options={byBrand ? systems.map((item) => ({ value: item.id, label: item.name })) : systemFilterOptions}
      onChange={(value) => {
        setSystemTypeId(value)
        setBrandId(undefined)
        setPage(1)
      }}
      style={{ width: isMobile ? '100%' : 220 }}
    />
  )

  const scopeSelect = byBrand ? (
    <Select
      allowClear
      showSearch
      placeholder={systemTypeId ? 'Hãng (A–Z)' : 'Chọn hệ thống để lọc theo hãng'}
      value={brandId}
      options={groupBrandOptions(brands)}
      disabled={!systemTypeId}
      filterOption={(input, option) => foldSearch(option?.label).includes(foldSearch(input))}
      onChange={(value) => {
        setBrandId(value)
        setPage(1)
      }}
      style={{ width: isMobile ? '100%' : 240 }}
    />
  ) : (
    <Select
      allowClear
      showSearch
      placeholder="Công trình"
      value={siteName}
      options={buildings.map((item) => ({ value: item.name, label: item.name }))}
      filterOption={(input, option) => foldSearch(option?.label).includes(foldSearch(input))}
      popupMatchSelectWidth={false}
      onChange={(value) => {
        setSiteName(value)
        setSystemTypeId(undefined)
        setPage(1)
      }}
      style={{ width: isMobile ? '100%' : 260 }}
    />
  )

  // Hãng phụ thuộc hệ thống → hệ thống đứng trước; công trình bao hệ thống → công trình đứng trước.
  const filterFields = byBrand ? [systemSelect, scopeSelect] : [scopeSelect, systemSelect]

  const countLabel = (
    <span className="ui-toolbar-count">
      {total.toLocaleString('vi-VN')} tài liệu{filtering ? ' phù hợp' : ''}
    </span>
  )
  const indexSummaryLabel = <DocIndexSummary summary={indexSummary} />

  const addButton = canCreate ? (
    <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
      {isMobile ? 'Thêm' : 'Thêm tài liệu'}
    </Button>
  ) : null

  const formDrawer = (
    <ResourceFormDrawer
      open={formOpen}
      editing={editing}
      scope={config.scope}
      hint={config.hint}
      buildings={buildings}
      systems={systems}
      form={form}
      saving={saving}
      isMobile={isMobile}
      canCreate={canCreate}
      onClose={closeForm}
      onSubmit={handleSubmit}
      onBrandCreated={(brand) => {
        if (!systemTypeId || String(brand.system_type) !== String(systemTypeId)) return
        setBrands((current) => sortByName([...current.filter((item) => item.id !== brand.id), brand]))
      }}
    />
  )

  if (isMobile) {
    return (
      <div className="resources-page resources-page--mobile">
        <PageToolbar
          left={searchBox}
          right={(
            <>
              <FilterButton iconOnly count={filterCount} onClick={() => setFilterDrawerOpen(true)} />
              <ReloadButton onClick={() => loadFiles()} loading={loading} />
              {addButton}
            </>
          )}
        />
        <MaintenanceFilterDrawer
          open={filterDrawerOpen}
          onClose={() => setFilterDrawerOpen(false)}
          activeCount={filterCount}
          onClear={() => {
            clearFilters()
            setFilterDrawerOpen(false)
          }}
        >
          {filterFields.map((field, index) => (
            <div className="mnt-m-filter-field" key={index}>{field}</div>
          ))}
        </MaintenanceFilterDrawer>
        {linkedDocBanner}
        <div className="res-mobile-count">{countLabel}{indexSummaryLabel}</div>
        <Spin spinning={loading}>
          <ResourcesMobileList
            items={items}
            loading={loading}
            filtering={filtering}
            hint={config.hint}
            canEdit={canEdit}
            canDelete={canDelete}
            onView={handleView}
            onDownload={handleDownload}
            onEdit={openEdit}
            onDelete={handleDelete}
            onReindex={handleReindex}
            byBrand={byBrand}
          />
        </Spin>
        {total > pageSize && (
          <div className="res-mobile-pager">
            <Pagination
              size="small"
              current={page}
              pageSize={pageSize}
              total={total}
              showSizeChanger={false}
              onChange={setPage}
            />
          </div>
        )}
        {formDrawer}
      </div>
    )
  }

  return (
    <div className="resources-page">
      {linkedDocBanner}
      <Card>
        <PageToolbar
          left={(
            <>
              {addButton}
              {searchBox}
              {countLabel}
              {indexSummaryLabel}
            </>
          )}
          right={(
            <>
              <FilterButton active={filterOpen} count={filterCount} onClick={() => setFilterOpen((open) => !open)} />
              <ReloadButton onClick={() => loadFiles()} loading={loading} />
            </>
          )}
        />

        {filterOpen && (
          <div className="ui-filter-panel">
            {filterFields.map((field, index) => <span key={index}>{field}</span>)}
            <Button
              className="ui-filter-clear"
              icon={<ClearOutlined />}
              disabled={!filtering && !searchInput}
              onClick={clearFilters}
            >
              Xóa lọc
            </Button>
          </div>
        )}

        <Table
          rowKey="id"
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={items}
          scroll={{ x: 960 }}
          locale={{
            emptyText: filtering ? 'Không có tài liệu phù hợp bộ lọc' : `Chưa có tài liệu. ${config.hint}`,
          }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            showTotal: (count, [from, to]) => `${from}–${to} / ${count.toLocaleString('vi-VN')} tài liệu`,
            onChange: (nextPage, nextSize) => {
              if (nextSize !== pageSize) {
                setPageSize(nextSize)
                setPage(1)
              } else {
                setPage(nextPage)
              }
            },
          }}
        />
      </Card>
      {formDrawer}
    </div>
  )
}
