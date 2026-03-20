import { useEffect, useState, useMemo } from 'react'
import {
  Table,
  Space,
  Button,
  Card,
  Row,
  Col,
  Select,
  DatePicker,
  message,
} from 'antd'
import {
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  FilterOutlined,
  ReloadOutlined,
  DollarOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'

const RepairRevenue = () => {
  const [repairs, setRepairs] = useState([])
  const [loading, setLoading] = useState(false)
  const [filterVisible, setFilterVisible] = useState(false)
  const [filterOptions, setFilterOptions] = useState({
    buildingNames: [],
    systemTypeNames: [],
    equipmentNames: [],
  })
  const [filters, setFilters] = useState({})
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })

  const getInitialOperatingYear = () => {
    try {
      const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
      if (Number.isFinite(v)) return v
    } catch (_) {}
    return dayjs().year()
  }
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
  const { years: operatingYearsList } = useOperatingYears()
  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])

  useEffect(() => {
    fetchAllRepairsForFilter()
    fetchRepairs()
  }, [])

  useEffect(() => {
    fetchAllRepairsForFilter()
  }, [activeOperatingYear])

  useEffect(() => {
    fetchRepairs()
  }, [filters, activeOperatingYear])

  useEffect(() => {
    setPagination((p) => ({ ...p, current: 1 }))
  }, [filters])

  const fetchAllRepairsForFilter = async () => {
    try {
      const params = {}
      if (activeOperatingYear) params.operating_year = activeOperatingYear
      const response = await api.get('/repairs', { params })
      const repairsData = getResponseData(response) || []
      extractFilterOptions(repairsData.filter(r => r.actual_cost != null && r.actual_cost > 0))
    } catch (error) {
      console.error('Error fetching repairs for filter:', error)
    }
  }

  const extractFilterOptions = (repairsData) => {
    const buildingNames = new Set()
    const systemTypeNames = new Set()
    const equipmentNames = new Set()

    repairsData.forEach((repair) => {
      const buildingName = repair.building_name || repair.equipment?.building?.name
      if (buildingName) buildingNames.add(buildingName)

      const systemTypeName = repair.system_type_name || repair.equipment?.system_type?.name
      if (systemTypeName) systemTypeNames.add(systemTypeName)

      const equipmentName = repair.equipment_name || repair.equipment?.name
      if (equipmentName) equipmentNames.add(equipmentName)
    })

    setFilterOptions({
      buildingNames: Array.from(buildingNames).sort(),
      systemTypeNames: Array.from(systemTypeNames).sort(),
      equipmentNames: Array.from(equipmentNames).sort(),
    })
  }

  const fetchRepairs = async () => {
    try {
      setLoading(true)
      const params = {}
      if (activeOperatingYear) params.operating_year = activeOperatingYear
      if (filters.building_name) params.building_name = filters.building_name
      if (filters.system_type_name) params.system_type_name = filters.system_type_name
      if (filters.equipment_name) params.equipment_name = filters.equipment_name
      const response = await api.get('/repairs', { params })
      const repairsData = getResponseData(response) || []

      // Chỉ lấy sửa chữa có chi phí thực tế
      let filtered = repairsData.filter((r) => r.actual_cost != null && Number(r.actual_cost) > 0)

      // Lọc theo ngày trả nếu có
      if (filters.return_start_date || filters.return_end_date) {
        filtered = filtered.filter((r) => {
          const returnDate = r.actual_return_date
          if (!returnDate) return false
          const d = dayjs(returnDate)
          if (filters.return_start_date && d.isBefore(dayjs(filters.return_start_date), 'day')) return false
          if (filters.return_end_date && d.isAfter(dayjs(filters.return_end_date), 'day')) return false
          return true
        })
      }

      // Mặc định sắp Ngày trả giảm dần (mới nhất trước)
      filtered.sort((a, b) => {
        const da = a.actual_return_date ? dayjs(a.actual_return_date).valueOf() : 0
        const db = b.actual_return_date ? dayjs(b.actual_return_date).valueOf() : 0
        return db - da
      })
      setRepairs(filtered)
    } catch (error) {
      message.error('Lỗi khi tải danh sách doanh thu sửa chữa')
      console.error(error)
      setRepairs([])
    } finally {
      setLoading(false)
    }
  }

  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
  }

  const handleResetFilters = () => {
    setFilters({})
  }

  const totalCost = useMemo(() => {
    return repairs.reduce((sum, r) => sum + Number(r.actual_cost || 0), 0)
  }, [repairs])

  const paginatedData = useMemo(() => {
    const start = (pagination.current - 1) * pagination.pageSize
    return repairs.slice(start, start + pagination.pageSize)
  }, [repairs, pagination.current, pagination.pageSize])

  const totalPages = Math.max(1, Math.ceil(repairs.length / pagination.pageSize))

  const formatCost = (val) => {
    if (val == null) return '-'
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(val))
  }

  const getTitle = (repair) => {
    if (repair.description) {
      return repair.description.length > 80 ? repair.description.substring(0, 80) + '...' : repair.description
    }
    return `${repair.equipment_name || repair.equipment?.name || 'Sửa chữa'} - ${repair.model || repair.serial_number || ''}`
  }

  const handleExportPDF = async () => {
    if (repairs.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'

    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'DOANH THU SỬA CHỮA',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
    })

    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Doanh thu Sửa chữa</title>
          <meta charset="UTF-8">
          <style>
            @page { margin: 20mm; }
            body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
            ${getHeaderCSS(!!logoHtml)}
            .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
            table { width: 100%; border-collapse: collapse; margin-top: 0; table-layout: auto; }
            th, td { border: 1px solid #ddd; padding: 8px; text-align: left; white-space: nowrap; }
            th { background-color: #f0f0f0; font-weight: bold; }
            td { max-width: 300px; overflow: hidden; text-overflow: ellipsis; }
            tr:nth-child(even) { background-color: #f9f9f9; }
            .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 12px; padding: 10px 20px; }
            .total-row { background-color: #e6f7ff !important; font-weight: bold; }
            .total-row td { text-align: right; }
            @media print { 
              @page { size: A4 landscape; margin: 1cm; }
              body { padding: 0; }
              .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
            }
          </style>
        </head>
        <body>
          ${headerHtml}
          <table>
            <thead>
              <tr>
                <th>STT</th>
                <th>Ngày Trả</th>
                <th>Tiêu đề</th>
                <th>Công trình</th>
                <th>Hệ thống</th>
                <th>Thiết bị</th>
                <th>Chi phí</th>
              </tr>
            </thead>
            <tbody>
              ${repairs
                .map(
                  (repair, index) => `
                <tr>
                  <td>${index + 1}</td>
                  <td>${repair.actual_return_date ? dayjs(repair.actual_return_date).format('DD/MM/YYYY') : '-'}</td>
                  <td>${getTitle(repair)}</td>
                  <td>${repair.building_name || repair.equipment?.building?.name || '-'}</td>
                  <td>${repair.system_type_name || repair.equipment?.system_type?.name || '-'}</td>
                  <td>${repair.equipment_name || repair.equipment?.name || '-'}</td>
                  <td style="text-align: right;">${formatCost(repair.actual_cost)}</td>
                </tr>
              `
                )
                .join('')}
              <tr class="total-row">
                <td colspan="6" style="text-align: center; font-weight: bold;">Tổng Chi Phí</td>
                <td style="text-align: right; font-weight: bold;">${formatCost(totalCost)}</td>
              </tr>
            </tbody>
          </table>
          <div class="footer">
            <p>Trang 1 | Tổng số bản ghi: ${repairs.length} | Tổng chi phí: ${formatCost(totalCost)}</p>
          </div>
        </body>
      </html>
    `
    printWindow.document.write(htmlContent)
    printWindow.document.close()
    printWindow.print()
    message.success('Đang mở cửa sổ in PDF')
  }

  const handlePrint = () => {
    handleExportPDF()
  }

  const handleExportExcel = () => {
    if (repairs.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    const headers = ['STT', 'Ngày Trả', 'Tiêu đề', 'Công trình', 'Hệ thống', 'Thiết bị', 'Chi phí']
    const rows = repairs.map((repair, index) => [
      index + 1,
      repair.actual_return_date ? dayjs(repair.actual_return_date).format('DD/MM/YYYY') : '',
      getTitle(repair),
      repair.building_name || repair.equipment?.building?.name || '',
      repair.system_type_name || repair.equipment?.system_type?.name || '',
      repair.equipment_name || repair.equipment?.name || '',
      Number(repair.actual_cost || 0),
    ])
    const sumRow = ['Tổng Chi Phí', '', '', '', '', '', totalCost]

    const csvContent = [
      '\uFEFF', // BOM for UTF-8
      headers.map((h) => `"${h}"`).join(','),
      ...rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')),
      sumRow.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','),
    ].join('\n')

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const link = document.createElement('a')
    const url = URL.createObjectURL(blob)
    link.setAttribute('href', url)
    link.setAttribute('download', `Doanh_thu_sua_chua_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
    link.style.visibility = 'hidden'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    message.success('Xuất file Excel thành công!')
  }

  const columns = [
    {
      title: 'STT',
      key: 'index',
      width: 56,
      align: 'center',
      render: (_, __, index) => (pagination.current - 1) * pagination.pageSize + index + 1,
    },
    {
      title: 'Ngày Trả',
      dataIndex: 'actual_return_date',
      key: 'actual_return_date',
      width: 100,
      align: 'center',
      sorter: (a, b) => {
        const da = a.actual_return_date ? dayjs(a.actual_return_date).valueOf() : 0
        const db = b.actual_return_date ? dayjs(b.actual_return_date).valueOf() : 0
        return db - da
      },
      render: (val) => (val ? dayjs(val).format('DD/MM/YYYY') : '-'),
    },
    {
      title: 'Tiêu đề',
      key: 'title',
      width: 220,
      ellipsis: true,
      render: (_, record) => getTitle(record),
    },
    {
      title: 'Công trình',
      key: 'building_name',
      width: 130,
      ellipsis: true,
      render: (_, r) => r.building_name || r.equipment?.building?.name || '-',
    },
    {
      title: 'Hệ thống',
      key: 'system_type_name',
      width: 110,
      ellipsis: true,
      render: (_, r) => r.system_type_name || r.equipment?.system_type?.name || '-',
    },
    {
      title: 'Thiết bị',
      key: 'equipment_name',
      width: 130,
      ellipsis: true,
      render: (_, r) => r.equipment_name || r.equipment?.name || '-',
    },
    {
      title: 'Chi phí',
      dataIndex: 'actual_cost',
      key: 'actual_cost',
      width: 130,
      align: 'right',
      sorter: (a, b) => Number(a.actual_cost || 0) - Number(b.actual_cost || 0),
      render: (val) => <span style={{ fontWeight: 500 }}>{formatCost(val)}</span>,
    },
  ]

  return (
    <div style={{ padding: 24 }}>
      <div
        style={{
          background: 'linear-gradient(135deg, #1890ff 0%, #096dd9 100%)',
          borderRadius: 16,
          padding: 24,
          marginBottom: 24,
          boxShadow: '0 4px 12px rgba(24,144,255,0.3)',
          position: 'sticky',
          top: 0,
          zIndex: 100,
        }}
      >
        <Row justify="space-between" align="middle" style={{ position: 'relative', zIndex: 1 }}>
          <Col>
            <h1
              style={{
                color: '#fff',
                margin: 0,
                fontSize: 24,
                fontWeight: 'bold',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <DollarOutlined className="pulse" />
              Doanh thu sửa chữa
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Thống kê chi phí từ các sửa chữa đã trả (Chi phí thực tế)
            </p>
          </Col>
          <Col>
            <Space>
              <Button
                className="export-button-hover"
                icon={<PrinterOutlined />}
                onClick={handlePrint}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                }}
              >
                In
              </Button>
              <Button
                className="export-button-hover"
                icon={<FileExcelOutlined />}
                onClick={handleExportExcel}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                }}
              >
                Xuất Excel
              </Button>
              <Button
                className="export-button-hover"
                icon={<FilePdfOutlined />}
                onClick={handleExportPDF}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                }}
              >
                Xuất PDF
              </Button>
            </Space>
          </Col>
        </Row>
      </div>

      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <Space wrap>
            <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm vận hành:</span>
            <Select
              value={activeOperatingYear}
              onChange={(year) => setActiveOperatingYear(year)}
              style={{ minWidth: 130 }}
              options={(() => {
                const currentYear = dayjs().year()
                const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
                const fallbackRange = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
                const merged = [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallbackRange])].filter(
                  (y) => Number.isInteger(y) && y >= 2000 && y <= 2100
                ).sort((a, b) => b - a)
                return merged.map((y) => ({ label: String(y), value: y }))
              })()}
            />
            <Button icon={<FilterOutlined />} onClick={() => setFilterVisible(!filterVisible)}>
              Bộ lọc
            </Button>
            <Button className="export-button-hover" icon={<ReloadOutlined />} onClick={fetchRepairs}>
              Làm mới
            </Button>
            <span style={{ color: 'rgba(0,0,0,0.65)', fontWeight: 600 }}>
              Tổng chi phí: {formatCost(totalCost)}
            </span>
          </Space>
        </div>

        {filterVisible && (
          <Card size="small" style={{ marginBottom: 16, backgroundColor: '#f5f5f5' }}>
            <div style={{ marginBottom: 8, fontWeight: 600 }}>Bộ lọc nâng cao</div>
                <Row gutter={16}>
                  <Col span={6}>
                    <Select
                      placeholder="Công trình"
                      style={{ width: '100%' }}
                      allowClear
                      showSearch
                      filterOption={(input, option) =>
                        (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                      }
                      value={filters.building_name}
                      onChange={(value) => handleFilterChange('building_name', value)}
                      options={filterOptions.buildingNames.map((name) => ({ label: name, value: name }))}
                    />
                  </Col>
                  <Col span={6}>
                    <Select
                      placeholder="Hệ thống"
                      style={{ width: '100%' }}
                      allowClear
                      showSearch
                      filterOption={(input, option) =>
                        (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                      }
                      value={filters.system_type_name}
                      onChange={(value) => handleFilterChange('system_type_name', value)}
                      options={filterOptions.systemTypeNames.map((name) => ({ label: name, value: name }))}
                    />
                  </Col>
                  <Col span={6}>
                    <Select
                      placeholder="Thiết bị"
                      style={{ width: '100%' }}
                      allowClear
                      showSearch
                      filterOption={(input, option) =>
                        (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                      }
                      value={filters.equipment_name}
                      onChange={(value) => handleFilterChange('equipment_name', value)}
                      options={filterOptions.equipmentNames.map((name) => ({ label: name, value: name }))}
                    />
                  </Col>
                  <Col span={6}>
                    <DatePicker.RangePicker
                      placeholder={['Ngày trả từ', 'Ngày trả đến']}
                      style={{ width: '100%' }}
                      value={
                        filters.return_start_date && filters.return_end_date
                          ? [dayjs(filters.return_start_date), dayjs(filters.return_end_date)]
                          : null
                      }
                      onChange={(dates) => {
                        if (dates && dates[0] && dates[1]) {
                          setFilters((prev) => ({
                            ...prev,
                            return_start_date: dates[0].format('YYYY-MM-DD'),
                            return_end_date: dates[1].format('YYYY-MM-DD'),
                          }))
                        } else {
                          setFilters((prev) => ({
                            ...prev,
                            return_start_date: null,
                            return_end_date: null,
                          }))
                        }
                      }}
                    />
                  </Col>
                  <Col span={24} style={{ marginTop: 8 }}>
                    <Button onClick={handleResetFilters}>Xóa bộ lọc</Button>
                  </Col>
                </Row>
          </Card>
        )}

        <Table
          columns={columns}
          dataSource={paginatedData}
          loading={loading}
          rowKey="id"
          scroll={{
            x: 876,
            y: 'calc(100vh - 400px)',
            scrollToFirstRowOnChange: true,
          }}
          sticky={{ offsetHeader: 64 }}
          pagination={false}
          summary={() => (
            <Table.Summary>
              <Table.Summary.Row>
                <Table.Summary.Cell index={0} colSpan={6} align="center">
                  <strong>Tổng Chi Phí</strong>
                </Table.Summary.Cell>
                <Table.Summary.Cell index={1} align="right">
                  <strong>{formatCost(totalCost)}</strong>
                </Table.Summary.Cell>
              </Table.Summary.Row>
            </Table.Summary>
          )}
        />
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 16,
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <Space wrap>
            <span style={{ color: 'rgba(0,0,0,0.65)' }}>
              {repairs.length === 0
                ? 'Không có dữ liệu'
                : `${(pagination.current - 1) * pagination.pageSize + 1}-${Math.min(
                    pagination.current * pagination.pageSize,
                    repairs.length
                  )} của ${repairs.length} bản ghi`}
            </span>
            <Space>
              <span style={{ fontSize: 14, color: 'rgba(0,0,0,0.65)' }}>Hiển thị:</span>
              <Select
                size="small"
                value={pagination.pageSize}
                onChange={(v) => setPagination((p) => ({ ...p, pageSize: v, current: 1 }))}
                options={[
                  { label: '10', value: 10 },
                  { label: '20', value: 20 },
                  { label: '50', value: 50 },
                  { label: '100', value: 100 },
                ]}
                style={{ width: 70 }}
              />
            </Space>
          </Space>
          <Space>
            <Button
              size="small"
              disabled={pagination.current <= 1 || repairs.length === 0}
              onClick={() => setPagination((p) => ({ ...p, current: p.current - 1 }))}
            >
              Trước
            </Button>
            <span style={{ fontSize: 14 }}>Trang {pagination.current} / {totalPages}</span>
            <Button
              size="small"
              disabled={pagination.current >= totalPages || repairs.length === 0}
              onClick={() => setPagination((p) => ({ ...p, current: p.current + 1 }))}
            >
              Sau
            </Button>
          </Space>
        </div>
      </Card>
    </div>
  )
}

export default RepairRevenue
