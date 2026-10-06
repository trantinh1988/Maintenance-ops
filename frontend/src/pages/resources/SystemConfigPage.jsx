import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  Tooltip,
  Typography,
  message,
} from 'antd'
import {
  DeleteOutlined,
  EditOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../../utils/api'
import useIsMobile from '../../hooks/useIsMobile'
import useModulePermission from '../../hooks/useModulePermission'
import { apiErrorMessage, foldSearch } from './constants'
import ConfigSecret from './components/ConfigSecret'
import SystemConfigDrawer from './components/SystemConfigDrawer'
import SystemConfigMobileList from './components/mobile/SystemConfigMobileList'
import {
  exportSystemConfigExcel,
  exportSystemConfigPdf,
} from './systemConfigExcel'
import './resources.css'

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
    { title: 'Công trình', dataIndex: 'building_name', ellipsis: true },
    { title: 'Hệ thống', dataIndex: 'system_type_name', ellipsis: true },
    { title: 'Thiết bị', dataIndex: 'device_name', ellipsis: true },
    { title: 'IP / Tên miền', dataIndex: 'host', ellipsis: true },
    {
      title: 'Port',
      dataIndex: 'port',
      width: 80,
      render: (value) => (value == null || value === '' ? '—' : value),
    },
    { title: 'Tên đăng nhập', dataIndex: 'username', ellipsis: true },
    {
      title: 'Mật khẩu',
      dataIndex: 'password',
      width: 180,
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
      ellipsis: true,
      render: (value) => value || '—',
    },
    {
      title: '',
      width: 90,
      render: (_, record) => (
        <Space size={0}>
          {canEdit && (
            <Tooltip title="Sửa">
              <Button type="text" icon={<EditOutlined />} onClick={() => openEdit(record)} />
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
                <Button type="text" danger icon={<DeleteOutlined />} />
              </Tooltip>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  return (
    <div className={`resources-page${isMobile ? ' resources-page--mobile' : ''}`}>
      <div className="resources-header">
        <Typography.Title level={4}>Quản lý cấu hình hệ thống</Typography.Title>
        <Space wrap>
          <Button icon={<ReloadOutlined />} onClick={loadItems}>Tải lại</Button>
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
          {canCreate && (
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              Thêm cấu hình
            </Button>
          )}
        </Space>
      </div>

      <div className="resources-filters">
        <Select
          allowClear
          showSearch
          placeholder="Công trình"
          value={siteName}
          options={buildings.map((item) => ({ value: item.name, label: item.name }))}
          filterOption={(input, option) => foldSearch(option?.label).includes(foldSearch(input))}
          onChange={(value) => {
            setSiteName(value)
            setPage(1)
          }}
          style={{ minWidth: isMobile ? '100%' : 220 }}
        />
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
        <Input.Search
          allowClear
          placeholder="Tìm công trình, hệ thống, thiết bị, IP, tài khoản, ghi chú"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          onSearch={(value) => setSearchInput(value)}
          style={{ width: isMobile ? '100%' : 320 }}
        />
      </div>

      {isMobile ? (
        <>
          <Spin spinning={loading}>
            <SystemConfigMobileList
              items={items}
              loading={loading}
              canEdit={canEdit}
              canDelete={canDelete}
              revealed={revealed}
              onToggleSecret={toggleSecret}
              onEdit={openEdit}
              onDelete={handleDelete}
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
          scroll={{ x: 1280 }}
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
