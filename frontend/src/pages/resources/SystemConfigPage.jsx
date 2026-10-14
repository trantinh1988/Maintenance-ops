import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  Dropdown,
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
  message,
} from 'antd'
import {
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  KeyOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../../utils/api'
import useIsMobile from '../../hooks/useIsMobile'
import useModulePermission from '../../hooks/useModulePermission'
import { apiErrorMessage, foldSearch } from './constants'
import { copySystemConfig } from './copySystemConfig'
import ConfigSecret from './components/ConfigSecret'
import SystemConfigDrawer from './components/SystemConfigDrawer'
import SystemConfigMobileList from './components/mobile/SystemConfigMobileList'
import {
  exportSystemConfigExcel,
  exportSystemConfigPdf,
} from './systemConfigExcel'
import './systemConfig.css'

const MODULE = 'resources_system_config'

export default function SystemConfigPage() {
  const isMobile = useIsMobile()
  const { canCreate, canEdit, canDelete } = useModulePermission(MODULE)
  const [form] = Form.useForm()
  const [buildings, setBuildings] = useState([])
  const [systems, setSystems] = useState([])
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState('')
  const [siteName, setSiteName] = useState()
  const [systemTypeId, setSystemTypeId] = useState()
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const searchRef = useRef('')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [revealed, setRevealed] = useState(() => new Set())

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

  useEffect(() => {
    let cancelled = false
    api.get('/system-device-configs/sites/')
      .then((response) => {
        if (!cancelled) setBuildings(Array.isArray(response.data) ? response.data : [])
      })
      .catch(() => {
        if (!cancelled) message.error('Không tải được danh sách công trình')
      })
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

  const listParams = useMemo(() => ({
    ...(siteName ? { site_name: siteName } : {}),
    ...(systemTypeId ? { system_type: systemTypeId } : {}),
    ...(search ? { search } : {}),
  }), [siteName, systemTypeId, search])

  const loadItems = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/system-device-configs/', {
        params: { ...listParams, page, page_size: pageSize },
      })
      const data = response.data
      setItems(Array.isArray(data?.results) ? data.results : [])
      setTotal(Number(data?.count) || 0)
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không tải được danh sách cấu hình'))
      setItems([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [listParams, page, pageSize])

  useEffect(() => {
    loadItems()
  }, [loadItems])

  const systemFilterOptions = useMemo(
    () => systems.map((item) => ({ value: item.id, label: item.name })),
    [systems],
  )

  const filterLabels = {
    site: siteName || '',
    system: systems.find((item) => item.id === systemTypeId)?.name || '',
    search,
  }
  const filtering = Boolean(siteName || systemTypeId || searchInput.trim())
  const summary = filtering
    ? `${total.toLocaleString('vi-VN')} cấu hình phù hợp bộ lọc`
    : `${total.toLocaleString('vi-VN')} cấu hình`

  const clearFilters = () => {
    searchRef.current = ''
    setSiteName(undefined)
    setSystemTypeId(undefined)
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  const toggleSecret = (id) => {
    setRevealed((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const openCreate = () => {
    setEditing(null)
    form.resetFields()
    setFormOpen(true)
  }

  const openEdit = (record) => {
    setEditing(record)
    form.setFieldsValue({
      site_name: record.building_name,
      system_type: record.system_type,
      device_name: record.device_name,
      host: record.host,
      port: record.port ?? undefined,
      username: record.username,
      note: record.note || '',
      password: '',
    })
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
  }

  const handleSubmit = async ({ keepOpen = false } = {}) => {
    let values
    try {
      values = await form.validateFields()
    } catch {
      return
    }
    setSaving(true)
    const payload = {
      site_name: values.site_name,
      system_type: values.system_type,
      device_name: String(values.device_name || '').trim(),
      host: String(values.host || '').trim(),
      port: values.port ?? null,
      username: String(values.username || '').trim(),
      note: String(values.note || '').trim(),
      password: values.password || '',
    }
    try {
      if (editing) {
        await api.patch(`/system-device-configs/${editing.id}/`, payload)
        message.success('Đã cập nhật cấu hình')
      } else {
        await api.post('/system-device-configs/', payload)
        message.success('Đã thêm cấu hình')
      }
      if (keepOpen && !editing) {
        form.resetFields(['device_name', 'host', 'port', 'username', 'password', 'note'])
      } else {
        closeForm()
      }
      loadItems()
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không lưu được cấu hình'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (record) => {
    try {
      await api.delete(`/system-device-configs/${record.id}/`)
      message.success('Đã xóa cấu hình')
      if (items.length === 1 && page > 1) setPage((current) => current - 1)
      else loadItems()
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không xóa được cấu hình'))
    }
  }

  const runExport = async (kind) => {
    setExporting(kind)
    try {
      if (kind === 'pdf') await exportSystemConfigPdf(listParams, filterLabels)
      else await exportSystemConfigExcel(listParams, filterLabels)
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không xuất được file'))
    } finally {
      setExporting('')
    }
  }

  const columns = [
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      ellipsis: { showTitle: false },
      render: (value) => <CellText value={value} />,
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      ellipsis: { showTitle: false },
      render: (value) => (
        value ? (
          <Tooltip title={value}>
            <span>
              <Tag className="sc-system-tag"><span className="sc-system-tag-text">{value}</span></Tag>
            </span>
          </Tooltip>
        ) : <span className="sc-muted">—</span>
      ),
    },
    {
      title: 'Thiết bị',
      dataIndex: 'device_name',
      ellipsis: { showTitle: false },
      render: (value) => <CellText value={value} strong />,
    },
    {
      title: 'IP / Tên miền',
      dataIndex: 'host',
      ellipsis: { showTitle: false },
      render: (value) => (
        value ? (
          <Tooltip title={value}>
            <span className="sc-host">{value}</span>
          </Tooltip>
        ) : <span className="sc-muted">—</span>
      ),
    },
    {
      title: 'Port',
      dataIndex: 'port',
      width: 64,
      align: 'center',
      render: (value) => (
        value == null || value === '' ? <span className="sc-muted">—</span> : <span className="sc-port">{value}</span>
      ),
    },
    {
      title: 'Tên đăng nhập',
      dataIndex: 'username',
      ellipsis: { showTitle: false },
      render: (value) => <CellText value={value} />,
    },
    {
      title: 'Mật khẩu',
      dataIndex: 'password',
      width: 160,
      render: (value, record) => (
        <ConfigSecret
          value={value}
          revealed={revealed.has(record.id)}
          onToggle={() => toggleSecret(record.id)}
        />
      ),
    },
    {
      title: 'Ghi chú',
      dataIndex: 'note',
      render: (value) => <NoteCell value={value} />,
    },
    {
      title: '',
      width: 108,
      render: (_, record) => (
        <Space size={0}>
          <Tooltip title="Sao chép">
            <Button
              type="text"
              icon={<CopyOutlined />}
              aria-label="Sao chép"
              onMouseDown={(event) => copySystemConfig(record, event)}
              onClick={(event) => copySystemConfig(record, event)}
            />
          </Tooltip>
          {canEdit && (
            <Tooltip title="Sửa">
              <Button type="text" icon={<EditOutlined />} aria-label="Sửa" onClick={() => openEdit(record)} />
            </Tooltip>
          )}
          {canDelete && (
            <Popconfirm
              title="Xóa cấu hình này?"
              onConfirm={() => handleDelete(record)}
              okText="Xóa"
              cancelText="Hủy"
              okType="danger"
            >
              <Tooltip title="Xóa">
                <Button type="text" danger icon={<DeleteOutlined />} aria-label="Xóa" />
              </Tooltip>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  const exportMenu = {
    items: [
      {
        key: 'pdf',
        icon: <FilePdfOutlined />,
        label: 'Xuất PDF',
        disabled: !total || Boolean(exporting),
      },
      {
        key: 'excel',
        icon: <FileExcelOutlined />,
        label: 'Xuất Excel',
        disabled: !total || Boolean(exporting),
      },
    ],
    onClick: ({ key }) => runExport(key),
  }

  return (
    <div className={`sc-page${isMobile ? ' sc-page--mobile' : ''}`}>
      <header className="sc-header">
        <div className="sc-title-block">
          <span className="sc-mark" aria-hidden="true"><KeyOutlined /></span>
          <div>
            <h2 className="sc-title">Quản lý cấu hình hệ thống</h2>
            <p className="sc-subtitle">{summary}</p>
          </div>
        </div>
        <div className="sc-actions">
          <Button
            icon={<ReloadOutlined />}
            aria-label="Tải lại"
            onClick={loadItems}
          >
            {isMobile ? null : 'Tải lại'}
          </Button>
          {isMobile ? (
            <Dropdown menu={exportMenu} trigger={['click']}>
              <Button icon={<ExportOutlined />} loading={Boolean(exporting)}>Xuất</Button>
            </Dropdown>
          ) : (
            <>
              <Button
                icon={<FilePdfOutlined />}
                loading={exporting === 'pdf'}
                disabled={!total || Boolean(exporting)}
                onClick={() => runExport('pdf')}
              >
                Xuất PDF
              </Button>
              <Button
                icon={<FileExcelOutlined />}
                loading={exporting === 'excel'}
                disabled={!total || Boolean(exporting)}
                onClick={() => runExport('excel')}
              >
                Xuất Excel
              </Button>
            </>
          )}
          {canCreate && (
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              {isMobile ? 'Thêm' : 'Thêm cấu hình'}
            </Button>
          )}
        </div>
      </header>

      <section className="sc-panel">
        <div className="sc-filters">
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
              setPage(1)
            }}
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Hệ thống"
            value={systemTypeId}
            options={systemFilterOptions}
            popupMatchSelectWidth={false}
            onChange={(value) => {
              setSystemTypeId(value)
              setPage(1)
            }}
          />
          <Input.Search
            allowClear
            placeholder={isMobile ? 'Tìm thiết bị, IP, tài khoản…' : 'Tìm công trình, hệ thống, thiết bị, IP, tài khoản, ghi chú'}
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            onSearch={(value) => setSearchInput(value)}
          />
          {filtering && (
            <Button type="link" className="sc-clear" onClick={clearFilters}>
              Xóa bộ lọc
            </Button>
          )}
        </div>

        {isMobile ? (
          <div className="sc-panel-body">
            <Spin spinning={loading}>
              <SystemConfigMobileList
                items={items}
                loading={loading}
                filtering={filtering}
                canEdit={canEdit}
                canDelete={canDelete}
                revealed={revealed}
                onToggleSecret={toggleSecret}
                onEdit={openEdit}
                onDelete={handleDelete}
              />
            </Spin>
            {total > pageSize && (
              <div className="sc-pager">
                <Pagination
                  size="small"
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
          </div>
        ) : (
          <Table
            className="sc-table"
            rowKey="id"
            size="middle"
            loading={loading}
            columns={columns}
            dataSource={items}
            tableLayout="auto"
            pagination={{
              current: page,
              pageSize,
              total,
              showSizeChanger: true,
              showTotal: (count) => `${count.toLocaleString('vi-VN')} cấu hình`,
              onChange: (nextPage, nextSize) => {
                setPage(nextPage)
                setPageSize(nextSize)
              },
            }}
          />
        )}
      </section>

      <SystemConfigDrawer
        open={formOpen}
        editing={editing}
        buildings={buildings}
        systems={systems}
        form={form}
        saving={saving}
        isMobile={isMobile}
        onClose={closeForm}
        onSubmit={handleSubmit}
      />
    </div>
  )
}

function CellText({ value, strong = false }) {
  const text = value == null || String(value).trim() === '' ? '' : String(value)
  if (!text) return <span className="sc-muted">—</span>
  return (
    <Tooltip title={text}>
      <span className={strong ? 'sc-strong' : undefined}>{text}</span>
    </Tooltip>
  )
}

function NoteCell({ value }) {
  const text = value == null || String(value).trim() === '' ? '' : String(value)
  if (!text) return <span className="sc-muted">—</span>
  const clamped = <span className="sc-note-clamp">{text}</span>
  if (text.length <= 90 && !text.includes('\n')) return clamped
  return (
    <Tooltip title={<span style={{ whiteSpace: 'pre-wrap' }}>{text}</span>} placement="topLeft">
      {clamped}
    </Tooltip>
  )
}
