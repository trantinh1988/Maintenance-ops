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
} from 'antd'
import {
  PlusOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  ReloadOutlined,
  LinkOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getAllPaginatedData } from '../utils/api'
import { KPI_FILTER_KEYS, WARRANTY_OPTIONS } from './warranty/constants'
import {
  computeKpiCounts,
  filterByKpi,
  getDisplayStatus,
  sortProjectsForDisplay,
} from './warranty/utils'
import WarrantyStatCards from './warranty/WarrantyStatCards'
import WarrantyFilters from './warranty/WarrantyFilters'
import WarrantyProjectsTable from './warranty/WarrantyProjectsTable'
import {
  exportWarrantyProjectsCsv,
  exportWarrantyProjectsPdf,
  printWarrantyProjects,
  resolveWarrantyFilterLabels,
} from './warranty/exportReports'
import { useModulePermission } from '../hooks/useModulePermission'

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
  const [exportLoading, setExportLoading] = useState(false)
  const [form] = Form.useForm()
  const [filters, setFilters] = useState(EMPTY_FILTERS)

  useEffect(() => {
    fetchProjects()
  }, [filters])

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
      content: record.content,
      system: record.system,
      warranty_months: record.warranty_months,
      start_date: record.start_date ? dayjs(record.start_date) : null,
      end_date: record.end_date ? dayjs(record.end_date) : null,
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
        content: values.content || '',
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
      const detail =
        error.response?.data?.detail ||
        (error.response?.data?.code && Array.isArray(error.response.data.code)
          ? error.response.data.code.join(', ')
          : null) ||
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
          canEdit={canEdit}
          canDelete={canDelete}
        />
      </Card>

      <Drawer
        title={editingProject ? 'Chỉnh sửa Công Trình Bảo Hành' : 'Thêm Công Trình Bảo Hành'}
        open={modalVisible}
        onClose={() => {
          setModalVisible(false)
          setEditingProject(null)
          form.resetFields()
        }}
        width="min(720px, 96vw)"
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
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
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
          <Form.Item label="Nội Dung" name="content">
            <TextArea placeholder="Mô tả nội dung bảo hành" rows={3} />
          </Form.Item>
          <Form.Item
            label="Thời Gian Bảo Hành"
            name="warranty_months"
            rules={[{ required: true, message: 'Vui lòng chọn thời gian bảo hành' }]}
          >
            <Select placeholder="Chọn thời gian bảo hành" options={WARRANTY_OPTIONS} />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                label="Ngày Bắt Đầu"
                name="start_date"
                rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu' }]}
              >
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col span={12}>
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
        width="min(720px, 96vw)"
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
              <Tag color="blue" icon={<LinkOutlined />} style={{ marginBottom: 16 }}>
                Nhận từ Quản lý dự án
              </Tag>
            ) : null}
            <Descriptions bordered column={2} size="middle">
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
              <Descriptions.Item label="Nội Dung" span={2}>
                <div style={{ whiteSpace: 'pre-wrap' }}>{viewingProject.content || '-'}</div>
              </Descriptions.Item>
              <Descriptions.Item label="Thời Gian Bảo Hành" span={2}>
                {WARRANTY_OPTIONS.find((o) => o.value === viewingProject.warranty_months)?.label || '-'}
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
