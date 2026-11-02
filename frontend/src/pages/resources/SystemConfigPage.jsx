import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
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
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  LockOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../../utils/api'
import useIsMobile from '../../hooks/useIsMobile'
import useModulePermission from '../../hooks/useModulePermission'
import { ExportMenu, FilterButton, PageToolbar, ReloadButton, RowActions } from '../../components/ui'
import MaintenanceFilterDrawer from '../Maintenance/components/mobile/MaintenanceFilterDrawer'
import { apiErrorMessage, foldSearch } from './constants'
import { copySystemConfig, endpointLabel } from './copySystemConfig'
import ConfigSecret from './components/ConfigSecret'
import SystemConfigDrawer from './components/SystemConfigDrawer'
import SystemConfigMobileList from './components/mobile/SystemConfigMobileList'
import { exportSystemConfigExcel, exportSystemConfigPdf } from './systemConfigExcel'
import '../Maintenance/maintenance.css'
import './systemConfig.css'

const MODULE = 'resources_system_config'
// Mật khẩu đã hiện tự che lại sau 60 giây, tránh để lộ trên màn hình bỏ quên.
const REVEAL_MS = 60_000

export default function SystemConfigPage() {
  const isMobile = useIsMobile()
  const [searchParams, setSearchParams] = useSearchParams()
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
  const [exporting, setExporting] = useState(false)
  const [siteName, setSiteName] = useState()
  const [systemTypeId, setSystemTypeId] = useState()
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const searchRef = useRef('')
  const [filterOpen, setFilterOpen] = useState(true)
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  // id → mật khẩu đang hiện; id đang gọi API
  const [secrets, setSecrets] = useState({})
  const [revealing, setRevealing] = useState(null)
  const hideTimers = useRef({})

  useEffect(() => () => {
    Object.values(hideTimers.current).forEach(clearTimeout)
  }, [])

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
      message.error(apiErrorMessage(error, 'Không tải được danh sách tài khoản thiết bị'))
      setItems([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [listParams, page, pageSize])

  useEffect(() => {
    loadItems()
  }, [loadItems])

  const hideSecret = useCallback((id) => {
    clearTimeout(hideTimers.current[id])
    delete hideTimers.current[id]
    setSecrets((current) => {
      if (!(id in current)) return current
      const next = { ...current }
      delete next[id]
      return next
    })
  }, [])

  /** Lấy mật khẩu một thiết bị qua API (ghi log phía máy chủ). Trả '' nếu không lấy được. */
  const fetchSecret = useCallback(async (id) => {
    if (id in secrets) return secrets[id]
    setRevealing(id)
    try {
      const response = await api.post(`/system-device-configs/${id}/reveal/`)
      return String(response.data?.password || '')
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không lấy được mật khẩu'))
      return null
    } finally {
      setRevealing(null)
    }
  }, [secrets])

  const toggleSecret = async (id) => {
    if (id in secrets) {
      hideSecret(id)
      return
    }
    const password = await fetchSecret(id)
    if (password == null) return
    setSecrets((current) => ({ ...current, [id]: password }))
    clearTimeout(hideTimers.current[id])
    hideTimers.current[id] = setTimeout(() => hideSecret(id), REVEAL_MS)
  }

  const handleCopy = async (record) => {
    let password = ''
    if (record.has_password) {
      password = await fetchSecret(record.id)
      if (password == null) return
    }
    copySystemConfig(record, password)
  }

  const filterLabels = {
    site: siteName || '',
    system: systems.find((item) => item.id === systemTypeId)?.name || '',
    search,
  }
  const filterCount = [siteName, systemTypeId].filter((value) => value != null).length
  const filtering = filterCount > 0 || Boolean(search)

  const clearFilters = () => {
    searchRef.current = ''
    setSiteName(undefined)
    setSystemTypeId(undefined)
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  const openCreate = useCallback(() => {
    setEditing(null)
    form.resetFields()
    form.setFieldsValue({ site_name: siteName, system_type: systemTypeId })
    setFormOpen(true)
  }, [form, siteName, systemTypeId])

  useEffect(() => {
    if (searchParams.get('create') !== '1') return
    if (canCreate) openCreate()
    const next = new URLSearchParams(searchParams)
    next.delete('create')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams, canCreate, openCreate])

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
        if (payload.password) hideSecret(editing.id)
        message.success('Đã cập nhật tài khoản thiết bị')
      } else {
        await api.post('/system-device-configs/', payload)
        message.success('Đã thêm tài khoản thiết bị')
      }
      if (keepOpen && !editing) {
        // Thêm tiếp thiết bị khác cùng công trình + hệ thống.
        form.resetFields(['device_name', 'host', 'port', 'username', 'password', 'note'])
      } else {
        closeForm()
      }
      loadItems()
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không lưu được tài khoản thiết bị'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (record) => {
    try {
      await api.delete(`/system-device-configs/${record.id}/`)
      hideSecret(record.id)
      message.success('Đã xóa tài khoản thiết bị')
      if (items.length === 1 && page > 1) setPage((current) => current - 1)
      else loadItems()
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không xóa được tài khoản thiết bị'))
    }
  }

  const runExport = async (kind, withSecrets = false) => {
    setExporting(true)
    try {
      if (kind === 'pdf') await exportSystemConfigPdf(listParams, filterLabels, { withSecrets })
      else await exportSystemConfigExcel(listParams, filterLabels, { withSecrets })
    } catch (error) {
      message.error(apiErrorMessage(error, 'Không xuất được file'))
    } finally {
      setExporting(false)
    }
  }

  const exportItems = [
    { key: 'excel', label: 'Excel (không mật khẩu)', disabled: !total, onClick: () => runExport('excel') },
    { key: 'pdf', label: 'PDF (không mật khẩu)', disabled: !total, onClick: () => runExport('pdf') },
    canEdit && {
      key: 'excel-secret',
      label: 'Excel kèm mật khẩu',
      icon: <LockOutlined />,
      disabled: !total,
      onClick: () => runExport('excel', true),
    },
  ]

  const rowActions = (record) => [
    { key: 'copy', label: 'Sao chép thông tin', icon: <CopyOutlined />, onClick: () => handleCopy(record) },
    { key: 'edit', label: 'Sửa', icon: <EditOutlined />, hidden: !canEdit, onClick: () => openEdit(record) },
    {
      key: 'delete',
      label: 'Xóa',
      icon: <DeleteOutlined />,
      danger: true,
      hidden: !canDelete,
      confirm: 'Xóa tài khoản thiết bị này?',
      onClick: () => handleDelete(record),
    },
  ]

  const secretProps = (record) => ({
    hasPassword: Boolean(record.has_password),
    value: secrets[record.id] || '',
    revealed: record.id in secrets,
    loading: revealing === record.id,
    onToggle: () => toggleSecret(record.id),
  })

  const columns = [
    {
      title: 'Thiết bị',
      dataIndex: 'device_name',
      ellipsis: { showTitle: false },
      render: (value, record) => (
        <div className="sc-device-cell">
          <CellText value={value} strong />
          {record.system_type_name ? <Tag className="sc-system-tag">{record.system_type_name}</Tag> : null}
        </div>
      ),
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      width: 220,
      ellipsis: { showTitle: false },
      render: (value) => <CellText value={value} />,
    },
    {
      title: 'Địa chỉ truy cập',
      key: 'endpoint',
      width: 200,
      ellipsis: { showTitle: false },
      render: (_, record) => {
        const text = endpointLabel(record)
        return text ? (
          <Tooltip title={text}>
            <span className="sc-mono">{text}</span>
          </Tooltip>
        ) : <span className="sc-muted">—</span>
      },
    },
    {
      title: 'Tên đăng nhập',
      dataIndex: 'username',
      width: 150,
      ellipsis: { showTitle: false },
      render: (value) => <CellText value={value} />,
    },
    {
      title: 'Mật khẩu',
      key: 'password',
      width: 170,
      render: (_, record) => <ConfigSecret {...secretProps(record)} />,
    },
    {
      title: 'Ghi chú',
      dataIndex: 'note',
      render: (value) => <NoteCell value={value} />,
    },
    {
      title: '',
      key: 'actions',
      width: 104,
      align: 'right',
      render: (_, record) => <RowActions actions={rowActions(record)} />,
    },
  ]

  const searchBox = (
    <Input
      allowClear
      prefix={<SearchOutlined />}
      placeholder={isMobile ? 'Tìm thiết bị, IP, tài khoản…' : 'Tìm thiết bị, công trình, IP, tài khoản, ghi chú…'}
      value={searchInput}
      onChange={(event) => setSearchInput(event.target.value)}
      style={{ width: isMobile ? '100%' : 300 }}
    />
  )

  const siteSelect = (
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
      style={{ width: isMobile ? '100%' : 260 }}
    />
  )

  const systemSelect = (
    <Select
      allowClear
      showSearch
      optionFilterProp="label"
      placeholder="Hệ thống"
      value={systemTypeId}
      options={systems.map((item) => ({ value: item.id, label: item.name }))}
      popupMatchSelectWidth={false}
      onChange={(value) => {
        setSystemTypeId(value)
        setPage(1)
      }}
      style={{ width: isMobile ? '100%' : 220 }}
    />
  )

  const countLabel = (
    <span className="ui-toolbar-count">
      {total.toLocaleString('vi-VN')} thiết bị{filtering ? ' phù hợp' : ''}
    </span>
  )

  const addButton = canCreate ? (
    <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
      {isMobile ? 'Thêm' : 'Thêm thiết bị'}
    </Button>
  ) : null

  const drawer = (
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
  )

  if (isMobile) {
    return (
      <div className="sc-page sc-page--mobile">
        <PageToolbar
          left={searchBox}
          right={(
            <>
              <FilterButton iconOnly count={filterCount} onClick={() => setFilterDrawerOpen(true)} />
              <ReloadButton onClick={loadItems} loading={loading} />
              <ExportMenu iconOnly loading={exporting} items={exportItems} />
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
          <div className="mnt-m-filter-field">{siteSelect}</div>
          <div className="mnt-m-filter-field">{systemSelect}</div>
        </MaintenanceFilterDrawer>
        <div className="sc-mobile-count">{countLabel}</div>
        <Spin spinning={loading}>
          <SystemConfigMobileList
            items={items}
            loading={loading}
            filtering={filtering}
            canEdit={canEdit}
            canDelete={canDelete}
            secretProps={secretProps}
            onCopy={handleCopy}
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
              onChange={setPage}
            />
          </div>
        )}
        {drawer}
      </div>
    )
  }

  return (
    <div className="sc-page">
      <Card>
        <PageToolbar
          left={(
            <>
              {addButton}
              {searchBox}
              {countLabel}
            </>
          )}
          right={(
            <>
              <FilterButton active={filterOpen} count={filterCount} onClick={() => setFilterOpen((open) => !open)} />
              <ReloadButton onClick={loadItems} loading={loading} />
              <ExportMenu loading={exporting} items={exportItems} />
            </>
          )}
        />

        {filterOpen && (
          <div className="ui-filter-panel">
            {siteSelect}
            {systemSelect}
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
          className="sc-table"
          rowKey="id"
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={items}
          scroll={{ x: 1100 }}
          locale={{
            emptyText: filtering
              ? 'Không có thiết bị phù hợp bộ lọc'
              : 'Chưa có tài khoản thiết bị. Lưu IP, port, tài khoản đăng nhập của đầu ghi, switch, tủ báo cháy… theo công trình.',
          }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            showTotal: (count, [from, to]) => `${from}–${to} / ${count.toLocaleString('vi-VN')} thiết bị`,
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
      {drawer}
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
