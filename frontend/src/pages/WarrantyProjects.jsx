import { useEffect, useMemo, useState } from 'react'
import {
  Card,
  Tabs,
  Table,
  Button,
  Space,
  Tag,
  Modal,
  Form,
  Input,
  Select,
  DatePicker,
  message,
  Popconfirm,
  Tooltip,
  Row,
  Col,
  Badge,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  EyeOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  FilterOutlined,
  ReloadOutlined,
  HomeOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseData } from '../utils/api'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'

const { TextArea } = Input

const WARRANTY_OPTIONS = [
  { value: 6, label: '6 Tháng' },
  { value: 12, label: '12 Tháng' },
  { value: 18, label: '18 Tháng' },
  { value: 24, label: '24 Tháng' },
  { value: 30, label: '30 Tháng' },
  { value: 36, label: '36 Tháng' },
]

const WarrantyProjects = () => {
  const [loading, setLoading] = useState(false)
  const [projects, setProjects] = useState([])
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 20,
  })
  const [modalVisible, setModalVisible] = useState(false)
  const [viewModalVisible, setViewModalVisible] = useState(false)
  const [editingProject, setEditingProject] = useState(null)
  const [viewingProject, setViewingProject] = useState(null)
  const [filterVisible, setFilterVisible] = useState(false)
  const [exportLoading, setExportLoading] = useState(false)
  const [form] = Form.useForm()

  const [filters, setFilters] = useState({
    code: '',
    name: '',
    warranty_months: null,
    status: null,
    date_range: null,
  })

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

      const response = await api.get('/warranty-projects/', { params })
      const data = getResponseData(response) || []

      // Sắp xếp mặc định: ngày bắt đầu mới nhất trước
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

  const handleAdd = () => {
    setEditingProject(null)
    form.resetFields()
    setModalVisible(true)
  }

  const handleEdit = (record) => {
    setEditingProject(record)
    form.setFieldsValue({
      ...record,
      start_date: record.start_date ? dayjs(record.start_date) : null,
      end_date: record.end_date ? dayjs(record.end_date) : null,
    })
    setModalVisible(true)
  }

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

  const computeStatus = (startDate, endDate) => {
    if (!startDate || !endDate) return { label: '-', color: 'default' }
    const today = dayjs().startOf('day')
    const start = dayjs(startDate).startOf('day')
    const end = dayjs(endDate).startOf('day')

    if (end.isBefore(today)) {
      return { label: 'Hết bảo hành', color: 'error', key: 'expired' }
    }
    if (today.isAfter(start) || today.isSame(start)) {
      if (today.isBefore(end) || today.isSame(end)) {
        return { label: 'Còn bảo hành', color: 'success', key: 'in_warranty' }
      }
    }
    // Chưa tới ngày bắt đầu
    return { label: 'Chưa hiệu lực', color: 'default', key: 'not_started' }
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

      // Validation cơ bản: ngày kết thúc >= ngày bắt đầu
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
    setFilters((prev) => ({ ...prev, [key]: value }))
  }

  const handleResetFilters = () => {
    setFilters({
      code: '',
      name: '',
      warranty_months: null,
      status: null,
      date_range: null,
    })
  }

  const handlePrint = async () => {
    if (!projects || projects.length === 0) {
      message.warning('Không có dữ liệu để in')
      return
    }

    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'

    const sorted = [...projects].sort((a, b) => {
      const nameA = (a.name || '').toLowerCase()
      const nameB = (b.name || '').toLowerCase()
      return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
    })

    const printWindow = window.open('', '_blank')
    if (!printWindow) {
      message.error('Trình duyệt chặn cửa sổ in. Vui lòng cho phép popup.')
      return
    }

    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'DANH SÁCH CÔNG TRÌNH BẢO HÀNH',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
    })

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Danh sách Công trình bảo hành</title>
        <meta charset="UTF-8" />
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
          ${getHeaderCSS(!!logoHtml)}
          table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 12px; table-layout: auto; }
          th, td { border: 1px solid #ddd; padding: 8px; text-align: left; white-space: nowrap; }
          th { background-color: #667eea; color: white; }
          td { max-width: 320px; overflow: hidden; text-overflow: ellipsis; }
          tr:nth-child(even) { background-color: #f9f9f9; }
        </style>
      </head>
      <body>
        ${headerHtml}
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Mã Công Trình</th>
              <th>Tên Công Trình</th>
              <th>Địa Chỉ</th>
              <th>Nội Dung</th>
              <th>Thời Gian BH</th>
              <th>Ngày Bắt Đầu</th>
              <th>Ngày Kết Thúc</th>
              <th>Trạng Thái</th>
            </tr>
          </thead>
          <tbody>
            ${sorted
              .map((item, index) => {
                const status = computeStatus(item.start_date, item.end_date)
                const warrantyLabel =
                  WARRANTY_OPTIONS.find((o) => o.value === item.warranty_months)?.label ||
                  (item.warranty_months ? `${item.warranty_months} Tháng` : '-')
                return `
                  <tr>
                    <td>${index + 1}</td>
                    <td>${item.code || ''}</td>
                    <td>${item.name || ''}</td>
                    <td>${item.address || ''}</td>
                    <td>${item.content ? String(item.content).replace(/\n/g, '<br/>') : ''}</td>
                    <td>${warrantyLabel}</td>
                    <td>${item.start_date ? dayjs(item.start_date).format('DD/MM/YYYY') : ''}</td>
                    <td>${item.end_date ? dayjs(item.end_date).format('DD/MM/YYYY') : ''}</td>
                    <td>${status.label}</td>
                  </tr>
                `
              })
              .join('')}
          </tbody>
        </table>
      </body>
      </html>
    `)
    printWindow.document.close()
    printWindow.focus()
    printWindow.print()
  }

  const handleExportExcel = () => {
    if (!projects || projects.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      setExportLoading(true)
      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'

      const sorted = [...projects].sort((a, b) => {
        const nameA = (a.name || '').toLowerCase()
        const nameB = (b.name || '').toLowerCase()
        return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
      })

      const headers = [
        'STT',
        'Mã Công Trình',
        'Tên Công Trình',
        'Địa Chỉ',
        'Nội Dung',
        'Thời Gian Bảo Hành',
        'Ngày Bắt Đầu',
        'Ngày Kết Thúc',
        'Trạng Thái',
      ]

      const rows = sorted.map((item, index) => {
        const status = computeStatus(item.start_date, item.end_date)
        const warrantyLabel =
          WARRANTY_OPTIONS.find((o) => o.value === item.warranty_months)?.label ||
          (item.warranty_months ? `${item.warranty_months} Tháng` : '-')
        return [
          index + 1,
          item.code || '',
          item.name || '',
          item.address || '',
          item.content || '',
          warrantyLabel,
          item.start_date ? dayjs(item.start_date).format('DD/MM/YYYY') : '',
          item.end_date ? dayjs(item.end_date).format('DD/MM/YYYY') : '',
          status.label,
        ]
      })

      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        '"BÁO CÁO DANH SÁCH CÔNG TRÌNH BẢO HÀNH"',
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        headers.join(','),
        ...rows.map((row) =>
          row
            .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
            .join(',')
        ),
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], {
        type: 'text/csv;charset=utf-8;',
      })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      const filename = `warranty_projects_${dayjs().format('YYYYMMDD_HHmmss')}.csv`
      link.setAttribute('href', url)
      link.setAttribute('download', filename)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      console.error('[WarrantyProjects] Error exporting Excel:', error)
      message.error('Lỗi khi xuất file Excel')
    } finally {
      setExportLoading(false)
    }
  }

  const handleExportPDF = async () => {
    if (!projects || projects.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'

    const sorted = [...projects].sort((a, b) => {
      const nameA = (a.name || '').toLowerCase()
      const nameB = (b.name || '').toLowerCase()
      return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
    })

    const printWindow = window.open('', '_blank')
    if (!printWindow) {
      message.error('Trình duyệt chặn cửa sổ in. Vui lòng cho phép popup.')
      return
    }

    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'BÁO CÁO DANH SÁCH CÔNG TRÌNH BẢO HÀNH',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
    })

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Báo cáo Công trình Bảo hành</title>
        <meta charset="UTF-8" />
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
          ${getHeaderCSS(!!logoHtml)}
          table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 11px; table-layout: auto; }
          th, td { border: 1px solid #ddd; padding: 6px; text-align: left; white-space: nowrap; }
          th { background-color: #667eea; color: white; }
          td { max-width: 280px; overflow: hidden; text-overflow: ellipsis; }
          tr:nth-child(even) { background-color: #f9f9f9; }
          .text-multiline { white-space: pre-wrap; word-wrap: break-word; }
        </style>
      </head>
      <body>
        ${headerHtml}
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Mã Công Trình</th>
              <th>Tên Công Trình</th>
              <th>Địa Chỉ</th>
              <th>Nội Dung</th>
              <th>Thời Gian BH</th>
              <th>Ngày Bắt Đầu</th>
              <th>Ngày Kết Thúc</th>
              <th>Trạng Thái</th>
            </tr>
          </thead>
          <tbody>
            ${sorted
              .map((item, index) => {
                const status = computeStatus(item.start_date, item.end_date)
                const warrantyLabel =
                  WARRANTY_OPTIONS.find((o) => o.value === item.warranty_months)
                    ?.label ||
                  (item.warranty_months
                    ? `${item.warranty_months} Tháng`
                    : '-')
                return `
                  <tr>
                    <td>${index + 1}</td>
                    <td>${item.code || ''}</td>
                    <td>${item.name || ''}</td>
                    <td>${item.address || ''}</td>
                    <td class="text-multiline">${item.content ? String(item.content).replace(/\n/g, '<br/>') : ''}</td>
                    <td>${warrantyLabel}</td>
                    <td>${item.start_date ? dayjs(item.start_date).format('DD/MM/YYYY') : ''}</td>
                    <td>${item.end_date ? dayjs(item.end_date).format('DD/MM/YYYY') : ''}</td>
                    <td>${status.label}</td>
                  </tr>
                `
              })
              .join('')}
          </tbody>
        </table>
      </body>
      </html>
    `)
    printWindow.document.close()
    printWindow.focus()
    // Người dùng có thể chọn "Save as PDF" trong hộp thoại in để xuất PDF
    printWindow.print()
  }

  const columns = useMemo(
    () => [
      {
        title: 'STT',
        key: 'index',
        width: 60,
        fixed: 'left',
        render: (_, __, index) => {
          const start = (pagination.current - 1) * pagination.pageSize
          return start + index + 1
        },
      },
      {
        title: 'Mã Công Trình',
        dataIndex: 'code',
        key: 'code',
        width: 140,
      },
      {
        title: 'Tên Công Trình',
        dataIndex: 'name',
        key: 'name',
        width: 220,
      },
      {
        title: 'Địa Chỉ',
        dataIndex: 'address',
        key: 'address',
        width: 260,
        render: (text) => text || '-',
      },
      {
        title: 'Nội Dung',
        dataIndex: 'content',
        key: 'content',
        width: 260,
        ellipsis: true,
        render: (text) => text || '-',
      },
      {
        title: 'Thời Gian Bảo Hành',
        dataIndex: 'warranty_months',
        key: 'warranty_months',
        width: 160,
        render: (m) => {
          const option = WARRANTY_OPTIONS.find((o) => o.value === m)
          return option ? option.label : m
        },
      },
      {
        title: 'Ngày Bắt Đầu',
        dataIndex: 'start_date',
        key: 'start_date',
        width: 140,
        render: (date) => (date ? dayjs(date).format('DD/MM/YYYY') : '-'),
      },
      {
        title: 'Ngày Kết Thúc',
        dataIndex: 'end_date',
        key: 'end_date',
        width: 140,
        render: (date) => (date ? dayjs(date).format('DD/MM/YYYY') : '-'),
      },
      {
        title: 'Trạng Thái',
        key: 'status',
        width: 130,
        render: (_, record) => {
          const { label, color } = computeStatus(record.start_date, record.end_date)
          return <Tag color={color}>{label}</Tag>
        },
      },
      {
        title: 'Thao tác',
        key: 'actions',
        fixed: 'right',
        width: 150,
      render: (_, record) => (
        <div className="table-actions-cell">
          <Space size="small">
            <Tooltip title="Xem chi tiết">
              <Button
                type="link"
                icon={<EyeOutlined />}
                onClick={() => handleView(record)}
              />
            </Tooltip>
            <Tooltip title="Chỉnh sửa">
              <Button
                type="link"
                icon={<EditOutlined />}
                onClick={() => handleEdit(record)}
              />
            </Tooltip>
            <Popconfirm
              title="Xóa công trình bảo hành"
              description="Bạn có chắc chắn muốn xóa công trình bảo hành này?"
              onConfirm={() => handleDelete(record.id)}
              okText="Xóa"
              cancelText="Hủy"
            >
              <Tooltip title="Xóa">
                <Button type="link" danger icon={<DeleteOutlined />} />
              </Tooltip>
            </Popconfirm>
          </Space>
        </div>
      ),
      },
    ],
    [pagination.current, pagination.pageSize]
  )

  const tabBarExtraContent = {
    left: (
      <Button
        type="primary"
        icon={<PlusOutlined />}
        onClick={handleAdd}
        className="warranty-tab-add-btn equipment-tab-btn equipment-tab-btn-add btn-ripple"
      >
        Thêm Công Trình
      </Button>
    ),
    right: (
      <Space size="small">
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
    ),
  }

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Tabs
          className="warranty-projects-tabs warranty-page-tabs"
          defaultActiveKey="projects"
          tabBarExtraContent={tabBarExtraContent}
          items={[
            {
              key: 'projects',
              label: (
                <div className="warranty-tab-bar-left">
                  <div className="equipment-tab-btn warranty-tab-btn-main btn-ripple">
                    <HomeOutlined />
                    <span>Công Trình</span>
                    <Badge count={projects.length} overflowCount={999999} style={{ backgroundColor: '#1890ff' }} />
                  </div>
                  <Button
                    icon={<FilterOutlined />}
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setFilterVisible(!filterVisible)
                    }}
                    className={`equipment-tab-btn equipment-tab-btn-filter btn-ripple page-pill-btn${filterVisible ? ' equipment-tab-btn-filter-active' : ''}`}
                  >
                    Bộ Lọc
                  </Button>
                  <Button
                    icon={<ReloadOutlined />}
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      fetchProjects()
                    }}
                    className="equipment-tab-btn page-pill-btn page-pill-btn-reload btn-ripple"
                  >
                    Làm Mới
                  </Button>
                </div>
              ),
              children: (
                <>
                    {filterVisible && (
                      <Card
                        size="small"
                        className="fade-in glass"
                        style={{
                          marginBottom: 16,
                          borderRadius: 12,
                          boxShadow: 'none',
                          backgroundColor: '#f5f5f5',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: 12,
                          }}
                        >
                          <DatePicker.RangePicker
                            style={{ flex: 1, minWidth: 220 }}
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
                          <Input
                            placeholder="Mã công trình"
                            value={filters.code}
                            onChange={(e) => handleFilterChange('code', e.target.value)}
                            allowClear
                            style={{ flex: 1, minWidth: 180 }}
                          />
                          <Input
                            placeholder="Tên công trình"
                            value={filters.name}
                            onChange={(e) => handleFilterChange('name', e.target.value)}
                            allowClear
                            style={{ flex: 1, minWidth: 220 }}
                          />
                          <Select
                            style={{ flex: 1, minWidth: 180 }}
                            placeholder="Thời gian bảo hành"
                            allowClear
                            value={filters.warranty_months || undefined}
                            options={WARRANTY_OPTIONS}
                            onChange={(value) => handleFilterChange('warranty_months', value)}
                          />
                          <Select
                            style={{ flex: 1, minWidth: 180 }}
                            placeholder="Trạng thái bảo hành"
                            allowClear
                            value={filters.status || undefined}
                            options={[
                              { value: 'in_warranty', label: 'Còn bảo hành' },
                              { value: 'expired', label: 'Hết bảo hành' },
                            ]}
                            onChange={(value) => handleFilterChange('status', value)}
                          />
                          <Button onClick={handleResetFilters} style={{ flex: '0 0 auto' }}>
                            Xóa bộ lọc
                          </Button>
                        </div>
                      </Card>
                    )}

                  {/* Table */}
                  <Table
                    rowKey="id"
                    loading={loading}
                    sticky={{ offsetHeader: 64 }}
                    dataSource={projects}
                    columns={columns}
                    pagination={{
                      ...pagination,
                      total: projects.length,
                      showSizeChanger: true,
                      showTotal: (total, range) =>
                        `${range[0]}-${range[1]} / ${total} công trình`,
                      pageSizeOptions: ['10', '20', '50', '100'],
                    }}
                    scroll={{ x: 1200 }}
                    onChange={(pag) => setPagination(pag)}
                  />
                </>
              ),
            },
          ]}
        />
      </Card>

      {/* Modal thêm/sửa */}
      <Modal
        title={editingProject ? 'Chỉnh sửa Công Trình Bảo Hành' : 'Thêm Công Trình Bảo Hành'}
        open={modalVisible}
        onCancel={() => {
          setModalVisible(false)
          setEditingProject(null)
          form.resetFields()
        }}
        onOk={() => form.submit()}
        okText={editingProject ? 'Cập nhật' : 'Thêm mới'}
        cancelText="Hủy"
        destroyOnClose
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
        >
          <Form.Item
            label="Mã Công Trình"
            name="code"
            rules={[
              { required: true, message: 'Vui lòng nhập mã công trình' },
              { max: 100, message: 'Mã công trình tối đa 100 ký tự' },
            ]}
          >
            <Input placeholder="Nhập mã công trình" />
          </Form.Item>
          <Form.Item
            label="Tên Công Trình"
            name="name"
            rules={[{ required: true, message: 'Vui lòng nhập tên công trình' }]}
          >
            <Input placeholder="Nhập tên công trình" />
          </Form.Item>
          <Form.Item
            label="Địa Chỉ"
            name="address"
          >
            <Input placeholder="Nhập địa chỉ công trình" />
          </Form.Item>
          <Form.Item
            label="Nội Dung"
            name="content"
          >
            <TextArea placeholder="Mô tả nội dung bảo hành" rows={3} />
          </Form.Item>
          <Form.Item
            label="Thời Gian Bảo Hành"
            name="warranty_months"
            rules={[{ required: true, message: 'Vui lòng chọn thời gian bảo hành' }]}
          >
            <Select
              placeholder="Chọn thời gian bảo hành"
              options={WARRANTY_OPTIONS}
            />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                label="Ngày Bắt Đầu"
                name="start_date"
                rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu' }]}
              >
                <DatePicker
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                label="Ngày Kết Thúc"
                name="end_date"
                rules={[{ required: true, message: 'Vui lòng chọn ngày kết thúc' }]}
              >
                <DatePicker
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY"
                />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>

      {/* Modal xem chi tiết */}
      <Modal
        title="Chi tiết Công Trình Bảo Hành"
        open={viewModalVisible}
        onCancel={() => {
          setViewModalVisible(false)
          setViewingProject(null)
        }}
        footer={null}
        destroyOnClose
      >
        {viewingProject && (
          <Space direction="vertical" size="small" style={{ width: '100%' }}>
            <div>
              <strong>Mã Công Trình:</strong> {viewingProject.code}
            </div>
            <div>
              <strong>Tên Công Trình:</strong> {viewingProject.name}
            </div>
            <div>
              <strong>Địa Chỉ:</strong> {viewingProject.address || '-'}
            </div>
            <div>
              <strong>Nội Dung:</strong>
              <div style={{ whiteSpace: 'pre-wrap' }}>
                {viewingProject.content || '-'}
              </div>
            </div>
            <div>
              <strong>Thời Gian Bảo Hành:</strong>{' '}
              {
                WARRANTY_OPTIONS.find(
                  (o) => o.value === viewingProject.warranty_months
                )?.label
              }
            </div>
            <div>
              <strong>Ngày Bắt Đầu:</strong>{' '}
              {viewingProject.start_date
                ? dayjs(viewingProject.start_date).format('DD/MM/YYYY')
                : '-'}
            </div>
            <div>
              <strong>Ngày Kết Thúc:</strong>{' '}
              {viewingProject.end_date
                ? dayjs(viewingProject.end_date).format('DD/MM/YYYY')
                : '-'}
            </div>
            <div>
              <strong>Trạng Thái:</strong>{' '}
              {(() => {
                const { label, color } = computeStatus(
                  viewingProject.start_date,
                  viewingProject.end_date
                )
                return <Tag color={color}>{label}</Tag>
              })()}
            </div>
          </Space>
        )}
      </Modal>
    </div>
  )
}

export default WarrantyProjects

