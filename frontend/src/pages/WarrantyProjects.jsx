import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Card,
  Button,
  Space,
  Tag,
  Drawer,
  Form,
  Input,
  Select,
  DatePicker,
  message,
  Row,
  Col,
  Descriptions,
  Badge,
  Pagination,
  Tooltip,
} from 'antd'
import {
  PlusOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  ReloadOutlined,
  LinkOutlined,
  FilterOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getAllPaginatedData, getResponseData } from '../utils/api'
import { mergeAssigneeSelectOptions, nameHintsFromIdsAndNames } from '../utils/assigneeSelectOptions'
import { filterAdminLeaderUsers, filterTechDepartmentUsers } from '../utils/rolePermissions'
import {
  KPI_FILTER_KEYS,
  WARRANTY_MONTHS_MAX,
  WARRANTY_MONTHS_MIN,
  WARRANTY_OPTIONS,
  WARRANTY_STATUS_FILTER_OPTIONS,
} from './warranty/constants'
import {
  computeKpiCounts,
  computeWarrantyEndDate,
  filterByKpi,
  getDisplayStatus,
  getWarrantyLabel,
  sortProjectsForDisplay,
} from './warranty/utils'
import WarrantyMonthsField from './warranty/components/WarrantyMonthsField'
import WarrantyStatCards from './warranty/WarrantyStatCards'
import WarrantyFilters from './warranty/WarrantyFilters'
import WarrantyProjectsTable from './warranty/WarrantyProjectsTable'
import WarrantyMobileList from './warranty/components/mobile/WarrantyMobileList'
import WarrantySourceFilesModal from './warranty/components/WarrantySourceFilesModal'
import MaintenanceFilterDrawer from './Maintenance/components/mobile/MaintenanceFilterDrawer'
import {
  exportWarrantyProjectsCsv,
  exportWarrantyProjectsPdf,
  printWarrantyProjects,
  resolveWarrantyFilterLabels,
} from './warranty/exportReports'
import { useModulePermission } from '../hooks/useModulePermission'
import useIsMobile from '../hooks/useIsMobile'
import './Maintenance/maintenance.css'

const { TextArea } = Input

const EMPTY_FILTERS = {
  code: '',
  name: '',
  warranty_months: null,
  status: null,
  date_range: null,
}

const WarrantyProjects = () => {
  const { canCreate, canEdit, canDelete } = useModulePermission('maintenance_warranty')
  const isMobile = useIsMobile()
  const [filterOpen, setFilterOpen] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const [loading, setLoading] = useState(false)
  const [projects, setProjects] = useState([])
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [kpiFilter, setKpiFilter] = useState(KPI_FILTER_KEYS.ALL)
  const [modalVisible, setModalVisible] = useState(false)
  const [viewModalVisible, setViewModalVisible] = useState(false)
  const [editingProject, setEditingProject] = useState(null)
  const [viewingProject, setViewingProject] = useState(null)
  const [sourceFilesProject, setSourceFilesProject] = useState(null)
  const [exportLoading, setExportLoading] = useState(false)
  const [form] = Form.useForm()
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [leaderUsers, setLeaderUsers] = useState([])
  const [executorUsers, setExecutorUsers] = useState([])

  useEffect(() => {
    fetchProjects()
  }, [filters])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const response = await api.get('/users', { params: { status: 'active' } })
        if (cancelled) return
        const allUsers = getResponseData(response) || []
        setLeaderUsers(filterAdminLeaderUsers(allUsers))
        setExecutorUsers(filterTechDepartmentUsers(allUsers))
      } catch (error) {
        console.error('[WarrantyProjects] Error fetching users:', error)
        if (!cancelled) {
          setLeaderUsers([])
          setExecutorUsers([])
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const leaderOptions = useMemo(() => {
    const selected = editingProject?.leader
    return mergeAssigneeSelectOptions(
      leaderUsers,
      selected != null ? [selected] : [],
      selected != null ? { [selected]: editingProject?.leader_name } : {},
    )
  }, [leaderUsers, editingProject])

  const executorOptions = useMemo(() => {
    const selected = Array.isArray(editingProject?.executor_ids) ? editingProject.executor_ids : []
    return mergeAssigneeSelectOptions(
      executorUsers,
      selected,
      nameHintsFromIdsAndNames(selected, editingProject?.executor_names || []),
    )
  }, [executorUsers, editingProject])

  const fetchProjects = async () => {
    try {
      setLoading(true)
      const params = {}
      if (filters.code) params.code = filters.code.trim()
      if (filters.name) params.name = filters.name.trim()
      if (filters.warranty_months) params.warranty_months = filters.warranty_months
      if (filters.status) params.status = filters.status
      if (filters.date_range && Array.isArray(filters.date_range) && filters.date_range.length === 2) {
        params['date_range[]'] = [
          filters.date_range[0].format('YYYY-MM-DD'),
          filters.date_range[1].format('YYYY-MM-DD'),
        ]
      }

      const data = await getAllPaginatedData('/warranty-projects/', params)

      data.sort((a, b) => {
        const aStart = a.start_date ? dayjs(a.start_date).valueOf() : 0
        const bStart = b.start_date ? dayjs(b.start_date).valueOf() : 0
        return bStart - aStart
      })

      setProjects(data)
      setPagination((prev) => ({ ...prev, current: 1 }))
    } catch (error) {
      console.error('[WarrantyProjects] Error fetching projects:', error)
      message.error('Lỗi khi tải danh sách công trình bảo hành')
      setProjects([])
    } finally {
      setLoading(false)
    }
  }

  const kpiCounts = useMemo(() => computeKpiCounts(projects), [projects])

  const displayProjects = useMemo(() => {
    const filtered = filterByKpi(projects, kpiFilter)
    return sortProjectsForDisplay(filtered)
  }, [projects, kpiFilter])

  const activeFilterCount = useMemo(() => {
    let count = 0
    if (filters.code?.trim()) count += 1
    if (filters.name?.trim()) count += 1
    if (filters.warranty_months != null) count += 1
    if (filters.status) count += 1
    if (filters.date_range && Array.isArray(filters.date_range) && filters.date_range.length === 2) count += 1
    return count
  }, [filters])

  const mobileProjects = useMemo(() => {
    const start = (pagination.current - 1) * pagination.pageSize
    return displayProjects.slice(start, start + pagination.pageSize)
  }, [displayProjects, pagination.current, pagination.pageSize])

  const handleAdd = () => {
    setEditingProject(null)
    form.resetFields()
    setModalVisible(true)
  }

  const handleEdit = (record) => {
    setEditingProject(record)
    form.setFieldsValue({
      code: record.code,
      name: record.name,
      address: record.address,
      contact_person: record.contact_person,
      contact_phone: record.contact_phone,
      content: record.content,
      system: record.system,
      warranty_months: record.warranty_months,
      start_date: record.start_date ? dayjs(record.start_date) : null,
      end_date: record.end_date ? dayjs(record.end_date) : null,
      leader: record.leader || null,
      executor_ids: Array.isArray(record.executor_ids) ? record.executor_ids.map((id) => Number(id)) : [],
    })
    setModalVisible(true)
  }

  // Deep-link: /maintenance/warranty-projects?id=
  useEffect(() => {
    const raw = searchParams.get('id')
    if (!raw) {
      deepLinkHandledRef.current = null
      return
    }
    const id = Number(raw)
    if (!Number.isFinite(id) || id <= 0) return
    if (deepLinkHandledRef.current === id) return
    deepLinkHandledRef.current = id

    const found = projects.find((p) => Number(p.id) === id)
    if (found) {
      handleEdit(found)
      const next = new URLSearchParams(searchParams)
      next.delete('id')
      setSearchParams(next, { replace: true })
      return
    }
    if (!loading && projects.length >= 0) {
      let cancelled = false
      ;(async () => {
        try {
          const { data } = await api.get(`/warranty-projects/${id}/`)
          if (cancelled || !data) return
          handleEdit(data)
        } catch {
          message.error('Không tải được công trình bảo hành')
        } finally {
          if (!cancelled) {
            const next = new URLSearchParams(searchParams)
            next.delete('id')
            setSearchParams(next, { replace: true })
          }
        }
      })()
      return () => { cancelled = true }
    }
    return undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, projects, loading])

  const handleView = (record) => {
    setViewingProject(record)
    setViewModalVisible(true)
  }

  const handleOpenSourceFiles = (record) => {
    if (!record?.source_project_id && !record?.source_construction_work_id) {
      message.info('Công trình này không nhận từ dự án / hạng mục nhỏ')
      return
    }
    setSourceFilesProject(record)
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/warranty-projects/${id}/`)
      message.success('Xóa công trình bảo hành thành công')
      fetchProjects()
    } catch (error) {
      console.error('[WarrantyProjects] Error deleting project:', error)
      message.error('Lỗi khi xóa công trình bảo hành')
    }
  }

  const handleSubmit = async (values) => {
    try {
      const payload = {
        code: values.code?.trim(),
        name: values.name?.trim(),
        address: values.address || '',
        contact_person: values.contact_person || '',
        contact_phone: values.contact_phone || '',
        content: values.content || '',
        leader: values.leader || null,
        executor_ids: Array.isArray(values.executor_ids) ? values.executor_ids : [],
        warranty_months: values.warranty_months,
        start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : null,
        end_date: values.end_date ? values.end_date.format('YYYY-MM-DD') : null,
      }

      if (payload.start_date && payload.end_date) {
        const s = dayjs(payload.start_date)
        const e = dayjs(payload.end_date)
        if (e.isBefore(s, 'day')) {
          message.error('Ngày kết thúc không được nhỏ hơn ngày bắt đầu')
          return
        }
      }

      if (editingProject) {
        await api.put(`/warranty-projects/${editingProject.id}/`, payload)
        message.success('Cập nhật công trình bảo hành thành công')
      } else {
        await api.post('/warranty-projects/', payload)
        message.success('Thêm công trình bảo hành thành công')
      }

      setModalVisible(false)
      setEditingProject(null)
      form.resetFields()
      fetchProjects()
    } catch (error) {
      console.error('[WarrantyProjects] Error submitting project:', error)
      const data = error.response?.data
      const fieldMessage = ['leader', 'executor_ids', 'code']
        .map((key) => {
          const value = data?.[key]
          if (Array.isArray(value)) return value.join(', ')
          if (typeof value === 'string') return value
          return null
        })
        .find(Boolean)
      const detail =
        data?.detail ||
        fieldMessage ||
        (editingProject
          ? 'Lỗi khi cập nhật công trình bảo hành'
          : 'Lỗi khi tạo công trình bảo hành')
      message.error(detail)
    }
  }

  const handleFilterChange = (key, value) => {
    setKpiFilter(KPI_FILTER_KEYS.ALL)
    setFilters((prev) => ({ ...prev, [key]: value }))
  }

  const handleResetFilters = () => {
    setKpiFilter(KPI_FILTER_KEYS.ALL)
    setFilters(EMPTY_FILTERS)
  }

  const handleKpiClick = (type) => {
    setPagination((prev) => ({ ...prev, current: 1 }))

    if (type === KPI_FILTER_KEYS.ALL) {
      setKpiFilter(KPI_FILTER_KEYS.ALL)
      setFilters(EMPTY_FILTERS)
      return
    }

    if (type === KPI_FILTER_KEYS.EXPIRED) {
      setKpiFilter(KPI_FILTER_KEYS.EXPIRED)
      setFilters((prev) => ({ ...prev, status: 'expired' }))
      return
    }

    if (type === KPI_FILTER_KEYS.IN_WARRANTY) {
      setKpiFilter(KPI_FILTER_KEYS.IN_WARRANTY)
      setFilters((prev) => ({ ...prev, status: 'in_warranty' }))
      return
    }

    if (type === KPI_FILTER_KEYS.EXPIRING_SOON) {
      setKpiFilter(KPI_FILTER_KEYS.EXPIRING_SOON)
      setFilters((prev) => ({ ...prev, status: 'in_warranty' }))
      return
    }

    setKpiFilter(type)
    setFilters((prev) => ({ ...prev, status: null }))
  }

  const handlePrint = async () => {
    if (!displayProjects.length) {
      message.warning('Không có dữ liệu để in')
      return
    }
    try {
      setExportLoading(true)
      const result = await printWarrantyProjects(displayProjects, {
        filterLabels: resolveWarrantyFilterLabels({ filters, kpiFilter }),
      })
      message.success(`Đang in ${result.count} công trình bảo hành`)
    } catch (error) {
      if (error.message === 'POPUP_BLOCKED') {
        message.error('Trình duyệt chặn cửa sổ in. Vui lòng cho phép popup.')
      } else {
        message.error('Lỗi khi in danh sách')
      }
    } finally {
      setExportLoading(false)
    }
  }

  const handleExportExcel = async () => {
    if (!displayProjects.length) {
      message.warning('Không có dữ liệu để xuất')
      return
    }
    try {
      setExportLoading(true)
      const result = await exportWarrantyProjectsCsv(displayProjects, {
        filterLabels: resolveWarrantyFilterLabels({ filters, kpiFilter }),
      })
      message.success(`Đã xuất Excel ${result.count} công trình bảo hành`)
    } catch (error) {
      console.error('[WarrantyProjects] Error exporting Excel:', error)
      message.error('Lỗi khi xuất file Excel')
    } finally {
      setExportLoading(false)
    }
  }

  const handleExportPDF = async () => {
    if (!displayProjects.length) {
      message.warning('Không có dữ liệu để xuất')
      return
    }
    try {
      setExportLoading(true)
      await exportWarrantyProjectsPdf(displayProjects, {
        filterLabels: resolveWarrantyFilterLabels({ filters, kpiFilter }),
      })
      message.success('Đã mở hộp thoại in — chọn “Lưu dưới dạng PDF” để xuất file PDF')
    } catch (error) {
      if (error.message === 'POPUP_BLOCKED') {
        message.error('Trình duyệt chặn cửa sổ in. Vui lòng cho phép popup.')
      } else {
        message.error('Lỗi khi xuất PDF')
      }
    } finally {
      setExportLoading(false)
    }
  }

  return (
    <div className="warranty-page">
      <Card
        className="fade-in glass warranty-page-card"
        styles={{ body: { padding: '16px 20px', display: 'flex', flexDirection: 'column', minHeight: 0 } }}
      >
        {isMobile ? (
          <>
            <div className="mnt-m-toolbar">
              <div className="mnt-m-toolbar-row">
                {canCreate && (
                  <Tooltip title="Thêm">
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={handleAdd}
                      className="mnt-m-btn-icon mnt-m-btn-add"
                      aria-label="Thêm"
                    />
                  </Tooltip>
                )}
                <Badge count={activeFilterCount} size="small" offset={[-4, 4]}>
                  <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
                    Lọc
                  </Button>
                </Badge>
                <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
                  <Tooltip title="Làm mới">
                    <Button
                      icon={<ReloadOutlined />}
                      onClick={fetchProjects}
                      loading={loading}
                      className="mnt-m-btn-icon mnt-m-btn-reload"
                      aria-label="Làm mới"
                    />
                  </Tooltip>
                  <Tooltip title="In">
                    <Button
                      icon={<PrinterOutlined />}
                      onClick={handlePrint}
                      loading={exportLoading}
                      className="mnt-m-btn-icon mnt-m-btn-print"
                      aria-label="In"
                    />
                  </Tooltip>
                  <Tooltip title="Xuất Excel">
                    <Button
                      icon={<FileExcelOutlined />}
                      onClick={handleExportExcel}
                      loading={exportLoading}
                      className="mnt-m-btn-icon mnt-m-btn-excel"
                      aria-label="Xuất Excel"
                    />
                  </Tooltip>
                  <Tooltip title="Xuất PDF">
                    <Button
                      icon={<FilePdfOutlined />}
                      onClick={handleExportPDF}
                      loading={exportLoading}
                      className="mnt-m-btn-icon mnt-m-btn-pdf"
                      aria-label="Xuất PDF"
                    />
                  </Tooltip>
                </div>
              </div>
            </div>

            <WarrantyStatCards
              counts={kpiCounts}
              loading={loading}
              kpiFilter={kpiFilter}
              onKpiClick={handleKpiClick}
            />

            <MaintenanceFilterDrawer
              open={filterOpen}
              onClose={() => setFilterOpen(false)}
              activeCount={activeFilterCount}
              onClear={handleResetFilters}
            >
              <div className="mnt-m-filter-field">
                <label>Khoảng ngày</label>
                <DatePicker.RangePicker
                  style={{ width: '100%' }}
                  placeholder={['Ngày bắt đầu', 'Ngày kết thúc']}
                  value={filters.date_range}
                  format="DD/MM/YYYY"
                  onChange={(dates) => {
                    if (dates && dates.length === 2) {
                      const [start, end] = dates
                      if (start && end && start.isAfter(end, 'day')) {
                        message.error('Ngày bắt đầu không được lớn hơn ngày kết thúc')
                        return
                      }
                    }
                    handleFilterChange('date_range', dates)
                  }}
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Mã công trình</label>
                <Input
                  placeholder="Mã công trình"
                  value={filters.code}
                  onChange={(e) => handleFilterChange('code', e.target.value)}
                  allowClear
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Tên công trình</label>
                <Input
                  placeholder="Tên công trình"
                  value={filters.name}
                  onChange={(e) => handleFilterChange('name', e.target.value)}
                  allowClear
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Thời gian bảo hành</label>
                <Select
                  placeholder="Thời gian bảo hành"
                  allowClear
                  style={{ width: '100%' }}
                  value={filters.warranty_months || undefined}
                  options={WARRANTY_OPTIONS}
                  onChange={(value) => handleFilterChange('warranty_months', value)}
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Trạng thái bảo hành</label>
                <Select
                  placeholder="Trạng thái bảo hành"
                  allowClear
                  style={{ width: '100%' }}
                  value={filters.status || undefined}
                  options={WARRANTY_STATUS_FILTER_OPTIONS}
                  onChange={(value) => handleFilterChange('status', value)}
                />
              </div>
            </MaintenanceFilterDrawer>

            <WarrantyMobileList
              items={mobileProjects}
              loading={loading}
              canEdit={canEdit}
              canDelete={canDelete}
              onView={handleView}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onOpenSourceFiles={handleOpenSourceFiles}
            />

            {displayProjects.length > 0 && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                <Pagination
                  size="small"
                  current={pagination.current}
                  pageSize={pagination.pageSize}
                  total={displayProjects.length}
                  showSizeChanger
                  pageSizeOptions={[10, 20, 50]}
                  onChange={(page, pageSize) => {
                    setPagination({ current: page, pageSize: pageSize || pagination.pageSize })
                  }}
                />
              </div>
            )}

          </>
        ) : (
          <>
            <div className="warranty-toolbar">
              <Space wrap size="small">
                {canCreate && (
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={handleAdd}
                    className="equipment-tab-btn equipment-tab-btn-add btn-ripple"
                  >
                    Thêm Công Trình
                  </Button>
                )}
                <Button
                  icon={<ReloadOutlined />}
                  onClick={fetchProjects}
                  className="equipment-tab-btn page-pill-btn page-pill-btn-reload btn-ripple"
                >
                  Làm Mới
                </Button>
              </Space>
              <Space wrap size="small">
                <Button
                  icon={<PrinterOutlined />}
                  onClick={handlePrint}
                  className="page-pill-btn page-pill-btn-export btn-ripple"
                >
                  In
                </Button>
                <Button
                  icon={<FileExcelOutlined />}
                  onClick={handleExportExcel}
                  loading={exportLoading}
                  className="page-pill-btn page-pill-btn-export btn-ripple"
                >
                  Xuất Excel
                </Button>
                <Button
                  icon={<FilePdfOutlined />}
                  onClick={handleExportPDF}
                  loading={exportLoading}
                  className="page-pill-btn page-pill-btn-export btn-ripple"
                >
                  Xuất PDF
                </Button>
              </Space>
            </div>

            <WarrantyStatCards
              counts={kpiCounts}
              loading={loading}
              kpiFilter={kpiFilter}
              onKpiClick={handleKpiClick}
            />

            <WarrantyFilters
              filters={filters}
              onFilterChange={handleFilterChange}
              onReset={handleResetFilters}
            />

            <WarrantyProjectsTable
              dataSource={displayProjects}
              loading={loading}
              pagination={pagination}
              onPaginationChange={setPagination}
              onView={handleView}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onOpenSourceFiles={handleOpenSourceFiles}
              canEdit={canEdit}
              canDelete={canDelete}
            />
          </>
        )}
      </Card>

      <WarrantySourceFilesModal
        open={!!sourceFilesProject}
        warrantyProject={sourceFilesProject}
        onClose={() => setSourceFilesProject(null)}
      />

      <Drawer
        title={editingProject ? 'Chỉnh sửa Công Trình Bảo Hành' : 'Thêm Công Trình Bảo Hành'}
        open={modalVisible}
        onClose={() => {
          setModalVisible(false)
          setEditingProject(null)
          form.resetFields()
        }}
        className="mnt-form-drawer"
        width={isMobile ? '100%' : 'min(720px, 96vw)'}
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button
              onClick={() => {
                setModalVisible(false)
                setEditingProject(null)
                form.resetFields()
              }}
            >
              Đóng
            </Button>
            <Button type="primary" onClick={() => form.submit()}>
              {editingProject ? 'Cập nhật' : 'Lưu'}
            </Button>
          </Space>
        }
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
          onValuesChange={(changed, all) => {
            if (!('start_date' in changed) && !('warranty_months' in changed)) return
            const endDate = computeWarrantyEndDate(all.start_date, all.warranty_months)
            if (endDate) {
              form.setFieldsValue({ end_date: endDate })
            }
          }}
        >
          <Form.Item
            label="Mã Công Trình"
            name="code"
            rules={[
              { required: true, message: 'Vui lòng nhập mã công trình' },
              { max: 100, message: 'Mã công trình tối đa 100 ký tự' },
            ]}
          >
            <Input placeholder="Nhập mã công trình" disabled={!!editingProject?.source_project_id} />
          </Form.Item>
          <Form.Item
            label="Tên Công Trình"
            name="name"
            rules={[{ required: true, message: 'Vui lòng nhập tên công trình' }]}
          >
            <Input placeholder="Nhập tên công trình" />
          </Form.Item>
          <Form.Item label="Địa Chỉ" name="address">
            <Input placeholder="Nhập địa chỉ công trình" />
          </Form.Item>
          <Row gutter={12}>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item label="Người liên hệ" name="contact_person">
                <Input placeholder="Nhập tên người liên hệ" />
              </Form.Item>
            </Col>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item label="Số điện thoại" name="contact_phone">
                <Input placeholder="Nhập số điện thoại" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item label="Người phụ trách" name="leader">
                <Select
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="Chọn người phụ trách"
                  options={leaderOptions}
                />
              </Form.Item>
            </Col>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item label="Người thực hiện" name="executor_ids">
                <Select
                  mode="multiple"
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="Chọn người thực hiện"
                  maxTagCount="responsive"
                  options={executorOptions}
                />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item label="Nội Dung" name="content">
            <TextArea placeholder="Mô tả nội dung bảo hành" rows={3} />
          </Form.Item>
          <Form.Item
            label="Thời Gian Bảo Hành"
            name="warranty_months"
            rules={[
              { required: true, message: 'Vui lòng chọn thời gian bảo hành' },
              {
                type: 'number',
                min: WARRANTY_MONTHS_MIN,
                max: WARRANTY_MONTHS_MAX,
                message: `Thời gian bảo hành từ ${WARRANTY_MONTHS_MIN} đến ${WARRANTY_MONTHS_MAX} tháng`,
              },
            ]}
          >
            <WarrantyMonthsField />
          </Form.Item>
          <Row gutter={12}>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item
                label="Ngày Bắt Đầu"
                name="start_date"
                rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu' }]}
              >
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item
                label="Ngày Kết Thúc"
                name="end_date"
                rules={[{ required: true, message: 'Vui lòng chọn ngày kết thúc' }]}
              >
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Drawer>

      <Drawer
        title="Chi tiết Công Trình Bảo Hành"
        open={viewModalVisible}
        onClose={() => {
          setViewModalVisible(false)
          setViewingProject(null)
        }}
        className="mnt-form-drawer"
        width={isMobile ? '100%' : 'min(720px, 96vw)'}
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button
              onClick={() => {
                setViewModalVisible(false)
                setViewingProject(null)
              }}
            >
              Đóng
            </Button>
          </Space>
        }
      >
        {viewingProject && (
          <>
            {viewingProject.source_project_id ? (
              <Tag
                color="blue"
                icon={<LinkOutlined />}
                style={{ marginBottom: 16, cursor: 'pointer' }}
                onClick={() => handleOpenSourceFiles(viewingProject)}
              >
                Nhận từ Quản lý dự án — xem tài liệu
              </Tag>
            ) : viewingProject.source_construction_work_id ? (
              <Tag
                color="cyan"
                icon={<LinkOutlined />}
                style={{ marginBottom: 16, cursor: 'pointer' }}
                onClick={() => handleOpenSourceFiles(viewingProject)}
              >
                Nhận từ Hạng mục nhỏ — xem tài liệu
              </Tag>
            ) : null}
            <Descriptions bordered column={isMobile ? 1 : 2} size="middle">
              <Descriptions.Item label="Mã Công Trình">
                {viewingProject.code}
              </Descriptions.Item>
              <Descriptions.Item label="Trạng Thái">
                {(() => {
                  const status = getDisplayStatus(viewingProject.start_date, viewingProject.end_date)
                  return <Tag color={status.color}>{status.label}</Tag>
                })()}
              </Descriptions.Item>
              <Descriptions.Item label="Tên Công Trình" span={2}>
                {viewingProject.name}
              </Descriptions.Item>
              <Descriptions.Item label="Địa Chỉ" span={2}>
                {viewingProject.address || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Người liên hệ">
                {viewingProject.contact_person || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Số điện thoại">
                {viewingProject.contact_phone || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Người phụ trách">
                {viewingProject.leader_name || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Người thực hiện">
                {Array.isArray(viewingProject.executor_names) && viewingProject.executor_names.length
                  ? viewingProject.executor_names.join(', ')
                  : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Nội Dung" span={2}>
                <div style={{ whiteSpace: 'pre-wrap' }}>{viewingProject.content || '-'}</div>
              </Descriptions.Item>
              <Descriptions.Item label="Thời Gian Bảo Hành" span={2}>
                {getWarrantyLabel(viewingProject.warranty_months)}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày Bắt Đầu">
                {viewingProject.start_date ? dayjs(viewingProject.start_date).format('DD/MM/YYYY') : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày Kết Thúc">
                {viewingProject.end_date ? dayjs(viewingProject.end_date).format('DD/MM/YYYY') : '-'}
              </Descriptions.Item>
            </Descriptions>
          </>
        )}
      </Drawer>
    </div>
  )
}

export default WarrantyProjects
