import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  Button,
  Form,
  Input,
  Pagination,
  Popconfirm,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd'
import {
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseData } from '../../utils/api'
import useIsMobile from '../../hooks/useIsMobile'
import useModulePermission from '../../hooks/useModulePermission'
import AddBrandButton from './components/AddBrandButton'
import ResourceFormDrawer from './components/ResourceFormDrawer'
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
import { fetchResourceBlob, triggerBlobDownload } from './fileActions'
import '../Maintenance/maintenance.css'
import './resources.css'

export default function ResourcesPage() {
  const { pathname } = useLocation()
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
  const [buildingId, setBuildingId] = useState()
  const [systemTypeId, setSystemTypeId] = useState()
  const [brandId, setBrandId] = useState()
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)

  useEffect(() => {
    setPage(1)
    setBuildingId(undefined)
    setSystemTypeId(undefined)
    setBrandId(undefined)
    setSearchInput('')
    setSearch('')
    setFormOpen(false)
    setEditing(null)
  }, [config?.category])

  useEffect(() => {
    if (byBrand) return undefined
    let cancelled = false
    api.get('/resource-files/sites/')
      .then((response) => {
        const rows = Array.isArray(response.data) ? response.data : []
        if (!cancelled) setBuildings(rows)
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
        if (cancelled) return
        const rows = getResponseData(response)
        rows.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'))
        setSystems(rows)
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
      setSearch((current) => (current === next ? current : next))
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput])

  const systemFilterOptions = useMemo(() => {
    const selected = buildingId
      ? buildings.find((item) => item.name === buildingId)
      : null
    const map = new Map()
    if (selected && !selected.in_catalog) {
      systems.forEach((system) => {
        if (system?.id != null) map.set(system.id, system.name)
      })
    } else {
      const source = selected ? [selected] : buildings.filter((item) => item.in_catalog)
      source.forEach((building) => {
        ;(building.system_types || []).forEach((system) => {
          if (!map.has(system.id)) map.set(system.id, system.name)
        })
      })
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }))
  }, [buildings, buildingId, systems])

  const loadFiles = useCallback(async () => {
    if (!config?.category) return
    setLoading(true)
    try {
      const response = await api.get('/resource-files/', {
        params: {
          category: config.category,
          page,
          page_size: pageSize,
          ...(buildingId ? { site_name: buildingId } : {}),
          ...(systemTypeId ? { system_type: systemTypeId } : {}),
          ...(brandId ? { brand: brandId } : {}),
          ...(search ? { search } : {}),
        },
      })
      const data = response.data
      setItems(Array.isArray(data?.results) ? data.results : [])
      setTotal(Number(data?.count) || 0)
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không tải được danh sách tài liệu'))
      setItems([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [config?.category, page, pageSize, buildingId, systemTypeId, brandId, search])

  useEffect(() => {
    loadFiles()
  }, [loadFiles])

  const openCreate = () => {
    setEditing(null)
    form.resetFields()
    setFormOpen(true)
  }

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
    try {
      const values = await form.validateFields()
      setSaving(true)
      if (editing) {
        await api.patch(`/resource-files/${editing.id}/`, {
          name: (values.name || '').trim() || editing.name,
          notes: values.notes || '',
        })
        message.success('Đã cập nhật tài liệu')
      } else {
        const fileList = values.files || []
        const files = fileList.map((item) => item.originFileObj).filter(Boolean)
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
        if (failed > 0 && uploaded === 0) return
      }
      closeForm()
      setPage(1)
      if (page === 1) loadFiles()
    } catch (error) {
      if (error?.errorFields) return
      message.error(apiErrorMessage(error, 'Không lưu được tài liệu'))
    } finally {
      setSaving(false)
    }
  }

  const columns = [
    {
      title: 'Tên tài liệu',
      dataIndex: 'name',
      ellipsis: true,
    },
    byBrand
      ? {
          title: 'Hãng',
          dataIndex: 'brand_name',
          ellipsis: true,
          responsive: ['md'],
          render: (value) => value || '—',
        }
      : {
          title: 'Công trình',
          dataIndex: 'building_name',
          ellipsis: true,
          responsive: ['md'],
        },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      ellipsis: true,
      responsive: ['lg'],
    },
    {
      title: 'Định dạng',
      width: 90,
      render: (_, record) => <Tag>{resourceKindLabel(record.name)}</Tag>,
    },
    {
      title: 'Dung lượng',
      dataIndex: 'file_size',
      width: 110,
      responsive: ['md'],
      render: (value) => formatFileSize(value),
    },
    {
      title: 'Người tải',
      dataIndex: 'uploaded_by_name',
      width: 140,
      responsive: ['lg'],
      render: (value) => value || '—',
    },
    {
      title: 'Ngày',
      dataIndex: 'created_at',
      width: 120,
      render: (value) => (value ? dayjs(value).format('DD/MM/YYYY') : '—'),
    },
    {
      title: '',
      width: 160,
      render: (_, record) => (
        <Space size={0}>
          <Tooltip title="Xem">
            <Button type="text" icon={<EyeOutlined />} onClick={() => handleView(record)} />
          </Tooltip>
          <Tooltip title="Tải xuống">
            <Button type="text" icon={<DownloadOutlined />} onClick={() => handleDownload(record)} />
          </Tooltip>
          {canEdit && (
            <Tooltip title="Sửa">
              <Button type="text" icon={<EditOutlined />} onClick={() => openEdit(record)} />
            </Tooltip>
          )}
          {canDelete && (
            <Popconfirm
              title="Xóa tài liệu này?"
              onConfirm={() => handleDelete(record)}
              okText="Xóa"
              cancelText="Hủy"
              okType="danger"
            >
              <Tooltip title="Xóa">
                <Button type="text" danger icon={<DeleteOutlined />} />
              </Tooltip>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  if (!config) return null

  return (
    <div className={`resources-page${isMobile ? ' resources-page--mobile' : ''}`}>
      <div className="resources-header">
        <Typography.Title level={4}>{config.title}</Typography.Title>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={loadFiles}>
            Tải lại
          </Button>
          {canCreate && (
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              Thêm file
            </Button>
          )}
        </Space>
      </div>

      <div className="resources-filters">
        {byBrand ? (
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Hệ thống"
            value={systemTypeId}
            options={systems.map((item) => ({ value: item.id, label: item.name }))}
            onChange={(value) => {
              setSystemTypeId(value)
              setBrandId(undefined)
              setPage(1)
            }}
            style={{ minWidth: isMobile ? '100%' : 220 }}
          />
        ) : (
          <Select
            allowClear
            showSearch
            placeholder="Công trình"
            value={buildingId}
            options={buildings.map((item) => ({ value: item.name, label: item.name }))}
            filterOption={(input, option) => foldSearch(option?.label).includes(foldSearch(input))}
            onChange={(value) => {
              setBuildingId(value)
              setSystemTypeId(undefined)
              setPage(1)
            }}
            style={{ minWidth: isMobile ? '100%' : 220 }}
          />
        )}
        {byBrand ? (
          <>
            <Select
              allowClear
              showSearch
              placeholder={systemTypeId ? 'Hãng (A–Z)' : 'Chọn hệ thống trước'}
              value={brandId}
              options={groupBrandOptions(brands)}
              disabled={!systemTypeId}
              filterOption={(input, option) => foldSearch(option?.label).includes(foldSearch(input))}
              onChange={(value) => {
                setBrandId(value)
                setPage(1)
              }}
              style={{ minWidth: isMobile ? '100%' : 220 }}
            />
            {canCreate && (
              <AddBrandButton
                systemTypeId={systemTypeId}
                systemName={systems.find((item) => item.id === systemTypeId)?.name || ''}
                onCreated={(brand) => {
                  setBrands((current) => {
                    const next = current.filter((item) => item.id !== brand.id)
                    next.push(brand)
                    next.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'))
                    return next
                  })
                  setBrandId(brand.id)
                  setPage(1)
                }}
              />
            )}
          </>
        ) : (
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Hệ thống"
            value={systemTypeId}
            options={systemFilterOptions}
            onChange={(value) => {
              setSystemTypeId(value)
              setPage(1)
            }}
            style={{ minWidth: isMobile ? '100%' : 220 }}
          />
        )}
        <Input.Search
          allowClear
          placeholder={byBrand ? 'Tìm tên, hãng, hệ thống' : 'Tìm tên tài liệu'}
          value={searchInput}
          onChange={(event) => {
            const value = event.target.value
            setSearchInput(value)
            if (!value) {
              setSearch('')
              setPage(1)
            }
          }}
          onSearch={(value) => {
            setSearch(value.trim())
            setPage(1)
          }}
          style={{ width: isMobile ? '100%' : 240 }}
        />
      </div>

      {isMobile ? (
        <>
          <Spin spinning={loading}>
            <ResourcesMobileList
              items={items}
              loading={loading}
              canEdit={canEdit}
              canDelete={canDelete}
              onView={handleView}
              onDownload={handleDownload}
              onEdit={openEdit}
              onDelete={handleDelete}
              byBrand={byBrand}
            />
          </Spin>
          {total > pageSize && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Pagination
                current={page}
                pageSize={pageSize}
                total={total}
                showSizeChanger={false}
                onChange={(nextPage, nextSize) => {
                  setPage(nextPage)
                  setPageSize(nextSize)
                }}
              />
            </div>
          )}
        </>
      ) : (
        <Table
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={items}
          scroll={{ x: 860 }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            onChange: (nextPage, nextSize) => {
              setPage(nextPage)
              setPageSize(nextSize)
            },
          }}
        />
      )}

      <ResourceFormDrawer
        open={formOpen}
        editing={editing}
        scope={config.scope}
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
          setBrands((current) => {
            const next = current.filter((item) => item.id !== brand.id)
            next.push(brand)
            next.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'))
            return next
          })
        }}
      />
    </div>
  )
}
