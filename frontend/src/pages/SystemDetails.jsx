import { useEffect, useState, useCallback } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Card,
  Table,
  Tag,
  Button,
  Descriptions,
  message,
  Spin,
  Empty,
  Row,
  Col,
  Statistic,
  Timeline,
  Avatar,
  Divider,
  Badge,
  Space,
  Select,
  Input,
  Modal,
} from 'antd'
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  UserOutlined,
  ToolOutlined,
  CloseCircleOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  SaveOutlined,
  DeleteOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'
import { OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'
import { formatMaintenanceContractPeriod, isMaintenanceContractExpired } from './Maintenance/utils'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'

const formatContractPeriodFromSchedule = (s) => {
  if (!s) return '—'
  return formatMaintenanceContractPeriod(s)
}

const { TextArea } = Input

const SystemDetails = () => {
  const { buildingId, systemTypeId } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const scheduleIdParam = searchParams.get('schedule_id')
  const [loading, setLoading] = useState(false)
  const [systemDetail, setSystemDetail] = useState(null)
  const [contractSchedules, setContractSchedules] = useState([])
  const [contractNotes, setContractNotes] = useState('')
  const [notesSaving, setNotesSaving] = useState(false)

  const fetchContractSchedules = useCallback(async () => {
    try {
      const response = await api.get('/maintenance/schedules/', {
        params: {
          building: buildingId,
          system_type: systemTypeId,
          page_size: 100,
        },
      })
      const items = getResponseData(response)
      const list = (Array.isArray(items) ? items : []).slice().sort((a, b) => {
        const aStart = a.last_maintenance_date || ''
        const bStart = b.last_maintenance_date || ''
        return bStart.localeCompare(aStart)
      })
      setContractSchedules(list)
    } catch (error) {
      console.error('Error loading contract schedules:', error)
      setContractSchedules([])
    }
  }, [buildingId, systemTypeId])

  const mapHistoryApiRow = (row) => ({
    id: row.id || row.personnel_task_id,
    so_thu_tu_dot: row.so_thu_tu_dot,
    start_date: row.ngay_thuc_hien || row.start_date,
    completion_date: row.ngay_ket_thuc || row.completion_date || row.ngay_thuc_hien,
    status: row.status === 'completed' || row.status === 'done' ? 'done'
      : row.status === 'in_progress' || row.status === 'active' ? 'in_progress'
      : row.ngay_ket_thuc ? 'done' : 'pending',
    trang_thai: row.trang_thai,
    personnel_list: row.personnel_list?.length
      ? row.personnel_list
      : row.leader_name
        ? [{ user_id: row.leader_id, user_name: row.leader_name, role: '' }]
        : [],
    work_description: row.work_description || '',
    created_at: row.created_at,
  })

  const fetchSystemDetails = useCallback(async (silent = false, scheduleIdOverride = null) => {
    try {
      if (!silent) {
        setLoading(true)
      }
      const params = {}
      const scheduleId = scheduleIdOverride ?? scheduleIdParam
      if (scheduleId) {
        params.schedule_id = scheduleId
      }
      try {
        const operatingYear = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
        if (Number.isFinite(operatingYear)) {
          params.operating_year = operatingYear
        }
      } catch (_) {}
      const response = await api.get(`/buildings/${buildingId}/systems/${systemTypeId}/details`, { params })
      let detail = response.data

      if (!detail?.maintenance_history?.length) {
        try {
          const histParams = {
            building_id: buildingId,
            system_type_id: systemTypeId,
            page_size: 200,
          }
          const histResp = await api.get('/maintenance/history/', { params: histParams })
          const rows = histResp.data?.results || getResponseData(histResp) || []
          if (Array.isArray(rows) && rows.length > 0) {
            detail = {
              ...detail,
              maintenance_history: rows.map(mapHistoryApiRow),
            }
          }
        } catch (histErr) {
          console.warn('Fallback maintenance history fetch failed:', histErr)
        }
      }

      setSystemDetail(detail)
    } catch (error) {
      if (!silent) {
        message.error('Lỗi khi tải chi tiết hệ thống')
      }
      console.error(error)
    } finally {
      if (!silent) {
        setLoading(false)
      }
    }
  }, [buildingId, systemTypeId, scheduleIdParam])

  useEffect(() => {
    fetchContractSchedules()
  }, [fetchContractSchedules])

  useEffect(() => {
    setContractNotes(systemDetail?.notes ?? '')
  }, [systemDetail?.notes, systemDetail?.schedule_id])

  useEffect(() => {
    fetchSystemDetails()
    
    const interval = setInterval(() => {
      fetchSystemDetails(true)
    }, 30000)

    return () => clearInterval(interval)
  }, [fetchSystemDetails])

  const notesDirty = (contractNotes ?? '') !== (systemDetail?.notes ?? '')
  const canEditNotes = Boolean(systemDetail?.can_edit_notes && systemDetail?.schedule_id)

  const handleContractChange = (scheduleId) => {
    const applyChange = () => {
      const next = new URLSearchParams(searchParams)
      if (scheduleId) {
        next.set('schedule_id', String(scheduleId))
      } else {
        next.delete('schedule_id')
      }
      setSearchParams(next, { replace: true })
    }

    if (notesDirty) {
      Modal.confirm({
        title: 'Chưa lưu ghi chú',
        content: 'Bạn có thay đổi ghi chú chưa lưu. Đổi kỳ HĐ sẽ bỏ các thay đổi này. Tiếp tục?',
        okText: 'Tiếp tục',
        cancelText: 'Ở lại',
        onOk: applyChange,
      })
      return
    }
    applyChange()
  }

  const handleSaveNotes = async () => {
    if (!systemDetail?.schedule_id) {
      message.warning('Chưa có kỳ hợp đồng, không thể lưu ghi chú')
      return
    }
    try {
      setNotesSaving(true)
      const response = await api.patch(
        `/buildings/${buildingId}/systems/${systemTypeId}/notes/`,
        {
          notes: contractNotes,
          schedule_id: systemDetail.schedule_id,
        },
      )
      const savedNotes = response.data?.notes ?? contractNotes
      setContractNotes(savedNotes)
      setSystemDetail((prev) => (prev ? { ...prev, notes: savedNotes, notes_updated_at: response.data?.notes_updated_at } : prev))
      message.success('Đã lưu ghi chú')
    } catch (error) {
      const detail = error.response?.data?.detail
      message.error(detail || 'Không thể lưu ghi chú')
      console.error(error)
    } finally {
      setNotesSaving(false)
    }
  }

  const handleDeleteNotes = () => {
    if (!systemDetail?.schedule_id) {
      message.warning('Chưa có kỳ hợp đồng, không thể xóa ghi chú')
      return
    }
    Modal.confirm({
      title: 'Xóa ghi chú',
      content: 'Bạn có chắc muốn xóa toàn bộ ghi chú của kỳ hợp đồng này?',
      okText: 'Xóa',
      okType: 'danger',
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          setNotesSaving(true)
          const response = await api.patch(
            `/buildings/${buildingId}/systems/${systemTypeId}/notes/`,
            {
              notes: '',
              schedule_id: systemDetail.schedule_id,
            },
          )
          setContractNotes('')
          setSystemDetail((prev) => (prev ? { ...prev, notes: '', notes_updated_at: response.data?.notes_updated_at } : prev))
          message.success('Đã xóa ghi chú')
        } catch (error) {
          const detail = error.response?.data?.detail
          message.error(detail || 'Không thể xóa ghi chú')
          console.error(error)
        } finally {
          setNotesSaving(false)
        }
      },
    })
  }

  const getStatusColor = (statusColor) => {
    const colors = {
      green: '#52c41a',
      yellow: '#faad14',
      red: '#ff4d4f',
    }
    return colors[statusColor] || '#d9d9d9'
  }

  const getStatusText = (status) => {
    const texts = {
      ok: 'Bình thường',
      warning: 'Cảnh báo',
      overdue: 'Quá hạn',
      error: 'Có lỗi',
      completed: 'Đã hoàn thành HĐ',
      expired: 'Đã hết hạn',
    }
    return texts[status] || status
  }

  const getStatusLabel = (status) => {
    const normalized = String(status || '').toLowerCase()
    const labels = {
      done: 'Hoàn thành',
      completed: 'Hoàn thành',
      in_progress: 'Đang thực hiện',
      active: 'Đang thực hiện',
      pending: 'Chờ xử lý',
    }
    return labels[normalized] || status
  }

  const formatDate = (dateStr) => {
    if (!dateStr) return 'Chưa có'
    return dayjs(dateStr).format('DD/MM/YYYY')
  }

  const formatDateTime = (dateStr) => {
    if (!dateStr) return 'Chưa có'
    return dayjs(dateStr).format('DD/MM/YYYY HH:mm')
  }

  const getStatusLabelForExport = (status) => {
    const labels = {
      active: 'Hoạt động',
      inactive: 'Ngừng hoạt động',
      error: 'Lỗi',
      maintenance: 'Bảo trì',
    }
    return labels[status] || status
  }

  const handleExportExcel = () => {
    if (!systemDetail) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      // Tạo nhiều sheets cho Excel (simplified - chỉ một sheet với tất cả thông tin)
      const sections = []

      // Section 1: Thông tin hệ thống
      sections.push(['THÔNG TIN HỆ THỐNG'])
      sections.push(['Tên hệ thống', systemDetail.system_name || ''])
      sections.push(['Mã hệ thống', systemDetail.system_code || ''])
      sections.push(['Công trình', systemDetail.building_name || ''])
      sections.push(['Chu kỳ bảo trì', systemDetail.maintenance_cycle_months ? `${systemDetail.maintenance_cycle_months} tháng` : 'Chưa thiết lập'])
      sections.push(['Bảo trì gần nhất', formatDate(systemDetail.last_maintenance_date)])
      sections.push(['Bảo trì kế tiếp', 
        systemDetail.is_expired && systemDetail.plan_end_date 
          ? `Hết hạn từ ngày ${formatDate(systemDetail.plan_end_date)}`
          : systemDetail.contract_batches_completed
            ? 'Đã hoàn thành'
            : formatDate(systemDetail.next_maintenance_date)
      ])
      sections.push(['Trạng thái bảo trì', getStatusText(systemDetail.maintenance_status)])
      sections.push([]) // Empty row

      // Section 2: Danh sách thiết bị
      sections.push(['DANH SÁCH THIẾT BỊ'])
      sections.push(['Tên thiết bị', 'Model', 'Số lượng', 'Trạng thái'])
      if (systemDetail.equipment && systemDetail.equipment.length > 0) {
        systemDetail.equipment.forEach(eq => {
          sections.push([
            eq.name || '',
            eq.model || '',
            eq.quantity || 1,
            getStatusLabelForExport(eq.status),
          ])
        })
        const totalQuantity = systemDetail.equipment.reduce((sum, eq) => sum + (eq.quantity || 1), 0)
        sections.push(['Tổng số thiết bị', '', '', totalQuantity])
      } else {
        sections.push(['Không có thiết bị'])
      }
      sections.push([]) // Empty row

      // Section 3: Danh sách đợt bảo trì
      sections.push(['DANH SÁCH ĐỢT BẢO TRÌ'])
      sections.push(['Đợt', 'Ngày bắt đầu', 'Trạng thái'])
      if (systemDetail.maintenance_batches && systemDetail.maintenance_batches.length > 0) {
        systemDetail.maintenance_batches.forEach(batch => {
          sections.push([
            batch.so_thu_tu_dot,
            batch.start_date != null ? formatDate(batch.start_date) : 'Chưa có ngày',
            batch.is_completed ? 'Đã thực hiện' : 'Chưa thực hiện',
          ])
        })
      } else {
        sections.push(['Chưa có đợt bảo trì'])
      }
      sections.push([]) // Empty row

      // Section 4: Lịch sử bảo trì
      sections.push(['LỊCH SỬ BẢO TRÌ'])
      sections.push(['Ngày bắt đầu', 'Ngày hoàn thành', 'Trạng thái', 'Người thực hiện', 'Mô tả công việc', 'Ngày tạo'])
      if (systemDetail.maintenance_history && systemDetail.maintenance_history.length > 0) {
        systemDetail.maintenance_history.forEach(history => {
          const personnelNames =
            history.personnel_list && history.personnel_list.length > 0
              ? history.personnel_list.map(p => p.user_name).join(', ')
              : (history.user_name || '')
          sections.push([
            formatDate(history.start_date),
            formatDate(history.completion_date),
            getStatusLabel(history.status),
            personnelNames,
            history.work_description || '',
            formatDateTime(history.created_at),
          ])
        })
      } else {
        sections.push(['Chưa có lịch sử bảo trì'])
      }

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      // Convert to CSV format
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        `"CHI TIẾT HỆ THỐNG - ${systemDetail.system_name || systemDetail.system_code}"`,
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        ...sections.map(row => 
          row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')
        )
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `Chi_tiet_he_thong_${systemDetail.system_code || systemDetail.system_name}_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    }
  }

  const handleExportPDF = async () => {
    if (!systemDetail) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      const printWindow = window.open('', '_blank')
      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      // Load logo và generate header
      const logoHtml = await loadLogoHTML()
      const headerHtml = await generateHeaderHTML({
        companyName,
        hotline,
        title: 'CHI TIẾT HỆ THỐNG',
        subtitle: `Hệ thống: ${systemDetail.system_name || ''}`,
        exportDate: dayjs().format('DD/MM/YYYY HH:mm')
      })
      
      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Chi tiết Hệ thống - ${systemDetail.system_name}</title>
          <style>
            @page { margin: 15mm; }
            html, body { margin: 0; padding: 0; font-size: 11px; font-family: Arial, sans-serif; min-height: 100vh; box-sizing: border-box; }
            body { padding-bottom: 40px; }
            ${getHeaderCSS(!!logoHtml)}
            .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
            .header h1 { font-size: 20px; }
            .header p { font-size: 12px; }
            .section { margin-bottom: 20px; page-break-inside: avoid; }
            .section-title { background-color: #667eea; color: white; padding: 8px 12px; font-weight: bold; margin-bottom: 10px; font-size: 12px; }
            .report-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 20px; }
            @media print { .report-grid { grid-template-columns: 1fr; } }
            .info-grid { display: grid; grid-template-columns: 1fr 2fr; gap: 8px; margin-bottom: 10px; }
            .info-label { font-weight: bold; color: #333; }
            .info-value { color: #666; }
            table { width: 100%; border-collapse: collapse; margin-top: 0; table-layout: auto; font-size: 10px; }
            th, td { border: 1px solid #ddd; padding: 6px; text-align: left; white-space: nowrap; }
            th { background-color: #667eea; color: white; font-weight: bold; }
            td { max-width: 280px; overflow: hidden; text-overflow: ellipsis; }
            tr:nth-child(even) { background-color: #f9f9f9; }
            .batch-list { margin: 0; padding-left: 0; list-style: none; }
            .batch-list li { padding: 6px 0; border-bottom: 1px solid #eee; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
            .batch-list li:last-child { border-bottom: none; }
            .timeline-item { border-left: 2px solid #667eea; padding-left: 15px; margin-bottom: 15px; padding-bottom: 10px; }
            .timeline-date { font-weight: bold; color: #333; }
            .timeline-meta { font-size: 10px; color: #666; margin-top: 5px; }
            .footer { position: fixed; bottom: 0; left: 0; right: 0; width: 100%; text-align: center; color: #666; font-size: 10px; border-top: 1px solid #ddd; padding: 6px 15px; background: #fff; z-index: 1000; }
            @media print { .footer { position: fixed; bottom: 0; padding: 4px 0; } }
          </style>
        </head>
        <body>
          ${headerHtml}
          
          <!-- Thông tin hệ thống -->
          <div class="section">
            <div class="section-title">THÔNG TIN HỆ THỐNG</div>
            <div class="info-grid">
              <div class="info-label">Tên hệ thống:</div>
              <div class="info-value">${systemDetail.system_name || ''}</div>
              <div class="info-label">Mã hệ thống:</div>
              <div class="info-value">${systemDetail.system_code || ''}</div>
              <div class="info-label">Công trình:</div>
              <div class="info-value" style="font-weight: bold; color: #000;">${systemDetail.building_name || ''}</div>
              <div class="info-label">Chu kỳ bảo trì:</div>
              <div class="info-value">${systemDetail.maintenance_cycle_months ? `${systemDetail.maintenance_cycle_months} tháng` : 'Chưa thiết lập'}</div>
              <div class="info-label">Bảo trì gần nhất:</div>
              <div class="info-value">${formatDate(systemDetail.last_maintenance_date)}</div>
              <div class="info-label">Bảo trì kế tiếp:</div>
              <div class="info-value">${systemDetail.is_expired && systemDetail.plan_end_date ? `Hết hạn từ ngày <span style="color: #ff0000;">${formatDate(systemDetail.plan_end_date)}</span>` : systemDetail.contract_batches_completed ? '<span style="color: #52c41a;">Đã hoàn thành</span>' : `<span style="color: #ff0000;">${formatDate(systemDetail.next_maintenance_date)}</span>`}</div>
              <div class="info-label">Trạng thái bảo trì:</div>
              <div class="info-value">${getStatusText(systemDetail.maintenance_status)}</div>
            </div>
          </div>

          <!-- Layout 2 cột: Danh sách thiết bị | Danh sách đợt bảo trì -->
          <div class="report-grid">
            <div class="section">
              <div class="section-title">DANH SÁCH THIẾT BỊ (${systemDetail.equipment?.length || 0} thiết bị)</div>
              <table>
                <thead>
                  <tr>
                    <th style="width: 35%;">Tên thiết bị</th>
                    <th style="width: 30%;">Model</th>
                    <th style="width: 15%;">Số lượng</th>
                    <th style="width: 20%;">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  ${systemDetail.equipment && systemDetail.equipment.length > 0 
                    ? systemDetail.equipment.map(eq => `
                      <tr>
                        <td>${eq.name || ''}</td>
                        <td>${eq.model || '-'}</td>
                        <td style="text-align: center;">${eq.quantity || 1}</td>
                        <td>${getStatusLabelForExport(eq.status)}</td>
                      </tr>
                    `).join('') + `
                  <tr style="background-color: #f0f0f0; font-weight: bold;">
                    <td colspan="2" style="text-align: center;">Tổng số thiết bị</td>
                    <td style="text-align: center;">${systemDetail.equipment.reduce((sum, eq) => sum + (eq.quantity || 1), 0)}</td>
                    <td></td>
                  </tr>`
                    : '<tr><td colspan="4" style="text-align: center;">Không có thiết bị</td></tr>'
                  }
                </tbody>
              </table>
            </div>
            <div class="section">
              <div class="section-title">DANH SÁCH ĐỢT BẢO TRÌ (${systemDetail.maintenance_batches?.length || 0} đợt)</div>
              ${systemDetail.maintenance_batches && systemDetail.maintenance_batches.length > 0
                ? `<table>
                <thead>
                  <tr>
                    <th style="width: 25%; text-align: center;">Đợt</th>
                    <th style="width: 45%;">Ngày bắt đầu</th>
                    <th style="width: 30%; text-align: center;">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  ${systemDetail.maintenance_batches.map(batch => `
                    <tr>
                      <td style="text-align: center;">Bảo trì đợt ${batch.so_thu_tu_dot}</td>
                      <td>${batch.start_date != null ? formatDate(batch.start_date) : 'Chưa có ngày'}</td>
                      <td style="text-align: center; font-weight: 600; color: ${batch.is_completed ? '#52c41a' : '#666'};">${batch.is_completed ? 'Đã thực hiện' : 'Chưa thực hiện'}</td>
                    </tr>`).join('')}
                </tbody>
              </table>`
                : '<div style="text-align: center; padding: 20px; color: #999;">Chưa có đợt bảo trì</div>'
              }
            </div>
          </div>

          <!-- Lịch sử bảo trì - full width -->
          <div class="section">
            <div class="section-title">LỊCH SỬ BẢO TRÌ (${systemDetail.maintenance_history?.length || 0} bản ghi)</div>
            ${systemDetail.maintenance_history && systemDetail.maintenance_history.length > 0
              ? systemDetail.maintenance_history.map(history => {
                  const personnelNames =
                    history.personnel_list && history.personnel_list.length > 0
                      ? history.personnel_list.map(p => p.user_name).join(', ')
                      : (history.user_name || 'N/A')
                  return `
                <div class="timeline-item">
                  <div class="timeline-date">${formatDate(history.start_date)}</div>
                  <div class="timeline-meta">
                    <strong>Trạng thái:</strong> ${getStatusLabel(history.status)} | 
                    <strong>Người thực hiện:</strong> ${personnelNames} | 
                    ${history.completion_date ? `<strong>Hoàn thành:</strong> ${formatDate(history.completion_date)}` : ''}
                  </div>
                  ${history.work_description ? `<div style="margin-top: 5px; font-size: 10px; color: #666;">${history.work_description}</div>` : ''}
                </div>`
                }).join('')
              : '<div style="text-align: center; padding: 20px; color: #999;">Chưa có lịch sử bảo trì</div>'
            }
          </div>
          
          <div class="footer">
            <p style="margin: 0;">Trang 1 | Chi tiết hệ thống | Công trình: ${systemDetail.building_name || ''}</p>
          </div>
        </body>
        </html>
      `)
      
      printWindow.document.close()
      setTimeout(() => {
        printWindow.print()
      }, 250)
      message.success('Đang mở cửa sổ in PDF...')
    } catch (error) {
      message.error('Lỗi khi xuất file PDF')
      console.error(error)
    }
  }

  const handlePrint = () => {
    handleExportPDF()
  }

  const columns = [
    {
      title: 'Tên thiết bị',
      dataIndex: 'name',
      key: 'name',
      width: 200,
    },
    {
      title: 'Model',
      dataIndex: 'model',
      key: 'model',
      render: (text) => text || '-',
    },
    {
      title: 'Số lượng',
      dataIndex: 'quantity',
      key: 'quantity',
      align: 'center',
      width: 100,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status) => {
        const colors = {
          active: 'green',
          inactive: 'default',
          error: 'red',
          maintenance: 'orange',
        }
        const labels = {
          active: 'Hoạt động',
          inactive: 'Ngừng hoạt động',
          error: 'Lỗi',
          maintenance: 'Bảo trì',
        }
        return <Tag color={colors[status]}>{labels[status] || status}</Tag>
      },
    },
  ]

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '50px' }}>
        <Spin size="large" />
      </div>
    )
  }

  if (!systemDetail) {
    return <Empty description="Không tìm thấy dữ liệu" />
  }

  return (
    <div style={{ background: '#f0f2f5', minHeight: '100vh', padding: '24px' }}>
      {/* Header */}
      <div
        className="fade-in"
        style={{
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          padding: '12px 20px',
          borderRadius: 12,
          marginBottom: 20,
          boxShadow: '0 4px 16px rgba(102, 126, 234, 0.25)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: -30,
            right: -30,
            width: 120,
            height: 120,
            background: 'rgba(255, 255, 255, 0.1)',
            borderRadius: '50%',
            filter: 'blur(30px)',
            animation: 'float 6s ease-in-out infinite',
          }}
        />
        <div style={{ position: 'relative', zIndex: 1 }}>
          <Row justify="space-between" align="middle">
            <Col>
              <Button
                icon={<ArrowLeftOutlined />}
                onClick={() => navigate(`/buildings/${buildingId}/dashboard`)}
                size="small"
                style={{ marginBottom: 8, background: 'rgba(255,255,255,0.2)', border: 'none', color: 'white' }}
              >
                Quay lại Dashboard
              </Button>
              <h1 style={{ 
                margin: 0, 
                color: 'white', 
                fontSize: 20, 
                fontWeight: 'bold',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}>
                Chi tiết Hệ thống: {systemDetail.system_name}
              </h1>
              <p style={{ margin: '4px 0 0 0', color: 'rgba(255,255,255,0.9)', fontSize: 12 }}>
                Siêu thị: {systemDetail.building_name}
              </p>
              {contractSchedules.length > 0 && (
                <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ color: 'rgba(255,255,255,0.95)', fontSize: 12, fontWeight: 600 }}>Kỳ HĐ:</span>
                  <Select
                    size="small"
                    style={{ minWidth: 240 }}
                    value={
                      scheduleIdParam
                        ? Number(scheduleIdParam)
                        : systemDetail.schedule_id ?? undefined
                    }
                    onChange={handleContractChange}
                    options={contractSchedules.map((s) => ({
                      value: s.id,
                      label: formatContractPeriodFromSchedule(s),
                    }))}
                  />
                  {(() => {
                    const activeId = scheduleIdParam
                      ? Number(scheduleIdParam)
                      : systemDetail.schedule_id
                    const selected = contractSchedules.find((s) => s.id === activeId)
                    if (!selected) return null
                    const expired = isMaintenanceContractExpired(selected)
                    return (
                      <Tag color={expired ? 'error' : 'success'}>
                        {expired ? 'Hết hạn HĐ' : 'Đang hiệu lực'}
                      </Tag>
                    )
                  })()}
                </div>
              )}
            </Col>
            <Col>
              <Space size="small">
                <Button
                  className="export-button-hover"
                  size="small"
                  icon={<PrinterOutlined />}
                  onClick={handlePrint}
                  style={{
                    background: 'rgba(255,255,255,0.2)',
                    border: 'none',
                    color: '#fff',
                    fontWeight: 600,
                  }}
                >
                  In
                </Button>
                <Button
                  className="export-button-hover"
                  size="small"
                  icon={<FileExcelOutlined />}
                  onClick={handleExportExcel}
                  style={{
                    background: 'rgba(255,255,255,0.2)',
                    border: 'none',
                    color: '#fff',
                    fontWeight: 600,
                  }}
                >
                  Xuất Excel
                </Button>
                <Button
                  className="export-button-hover"
                  size="small"
                  icon={<FilePdfOutlined />}
                  onClick={handleExportPDF}
                  style={{
                    background: 'rgba(255,255,255,0.2)',
                    border: 'none',
                    color: '#fff',
                    fontWeight: 600,
                  }}
                >
                  Xuất PDF
                </Button>
              </Space>
            </Col>
          </Row>
        </div>
      </div>

      {/* Thông tin hệ thống - Theo flowchart: Tổng số thiết bị, Chu kỳ bảo trì, Bảo trì gần nhất, Bảo trì kế tiếp */}
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }} align="stretch">
        <Col xs={24} sm={12} md={6}>
          <Card
            className="card-hover fade-in"
            style={{
              background: 'linear-gradient(135deg, #1890ff15 0%, #fff 100%)',
              borderTop: '4px solid #1890ff',
              borderRadius: 16,
              height: '100%',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            bodyStyle={{ minHeight: 120 }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(24, 144, 255, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <Statistic
              title={<span style={{ fontSize: 15, fontWeight: 600 }}>Tổng số thiết bị</span>}
              value={systemDetail.total_equipment}
              prefix={<ToolOutlined style={{ color: '#1890ff' }} />}
              valueStyle={{ color: '#1890ff', fontSize: 34, fontWeight: 700 }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card
            className="card-hover fade-in"
            style={{
              background: 'linear-gradient(135deg, #722ed115 0%, #fff 100%)',
              borderTop: '4px solid #722ed1',
              borderRadius: 16,
              height: '100%',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            bodyStyle={{ minHeight: 120 }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(114, 46, 209, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <Statistic
              title={<span style={{ fontSize: 15, fontWeight: 600 }}>Chu kỳ bảo trì</span>}
              value={systemDetail.maintenance_cycle_months || 0}
              suffix="tháng"
              prefix={<ClockCircleOutlined style={{ color: '#722ed1' }} />}
              valueStyle={{ color: '#722ed1', fontSize: 34, fontWeight: 700 }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card
            className="card-hover fade-in"
            style={{
              background: 'linear-gradient(135deg, #52c41a15 0%, #fff 100%)',
              borderTop: '4px solid #52c41a',
              borderRadius: 16,
              height: '100%',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            bodyStyle={{ minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(82, 196, 26, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <div style={{ textAlign: 'center', width: '100%' }}>
              <div style={{ fontSize: 15, color: '#666', marginBottom: 8, fontWeight: 600 }}>Bảo trì gần nhất</div>
              <div style={{ fontSize: 28, fontWeight: 700, color: '#52c41a' }}>
                {formatDate(systemDetail.last_maintenance_date)}
              </div>
            </div>
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card
            className="card-hover fade-in"
            style={{
              background: 'linear-gradient(135deg, #faad1415 0%, #fff 100%)',
              borderTop: '4px solid #faad14',
              borderRadius: 16,
              height: '100%',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            bodyStyle={{ minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(250, 173, 20, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <div style={{ textAlign: 'center', width: '100%' }}>
              <div style={{ fontSize: 15, color: '#666', marginBottom: 8, fontWeight: 600 }}>Bảo trì kế tiếp</div>
              {systemDetail.is_expired && systemDetail.plan_end_date ? (
                <>
                  <div
                    style={{
                      fontSize: 20,
                      fontWeight: 700,
                      color: '#ff4d4f',
                      marginBottom: 4,
                    }}
                  >
                    Hết hạn từ ngày
                  </div>
                  <div
                    style={{
                      fontSize: 24,
                      fontWeight: 700,
                      color: '#ff4d4f',
                    }}
                  >
                    {formatDate(systemDetail.plan_end_date)}
                  </div>
                </>
              ) : systemDetail.contract_batches_completed ? (
                <div
                  style={{
                    fontSize: 22,
                    fontWeight: 700,
                    color: '#52c41a',
                  }}
                >
                  Đã hoàn thành
                </div>
              ) : (
                <div
                  style={{
                    fontSize: 28,
                    fontWeight: 700,
                    color: getStatusColor(systemDetail.status_color),
                  }}
                >
                  {formatDate(systemDetail.next_maintenance_date)}
                </div>
              )}
              <Tag
                color={systemDetail.is_expired ? 'error' : systemDetail.contract_batches_completed || systemDetail.status_color === 'green' ? 'success' : systemDetail.status_color === 'yellow' ? 'warning' : 'error'}
                style={{ marginTop: 8, fontSize: 13, fontWeight: 600 }}
              >
                {systemDetail.is_expired ? 'Đã hết hạn' : getStatusText(systemDetail.maintenance_status)}
              </Tag>
            </div>
          </Card>
        </Col>
      </Row>

      {/* System Information */}
      <Card style={{ marginBottom: 24 }}>
        <Descriptions title="Thông tin hệ thống" bordered column={{ xs: 1, sm: 2, md: 3 }}>
          <Descriptions.Item label={<span style={{ fontWeight: 600 }}>Tên hệ thống</span>}>
            <span style={{ fontWeight: 600 }}>{systemDetail.system_name}</span>
          </Descriptions.Item>
          <Descriptions.Item label={<span style={{ fontWeight: 600 }}>Mã hệ thống</span>}>
            <span style={{ fontWeight: 600 }}>{systemDetail.system_code}</span>
          </Descriptions.Item>
          <Descriptions.Item label={<span style={{ fontWeight: 600 }}>Chu kỳ bảo trì</span>}>
            <span style={{ fontWeight: 600 }}>
              {systemDetail.maintenance_cycle_months
                ? `${systemDetail.maintenance_cycle_months} tháng`
                : 'Chưa thiết lập'}
            </span>
          </Descriptions.Item>
          <Descriptions.Item label={<span style={{ fontWeight: 600 }}>Bảo trì gần nhất</span>}>
            <span style={{ fontWeight: 600 }}>{formatDate(systemDetail.last_maintenance_date)}</span>
          </Descriptions.Item>
          <Descriptions.Item label={<span style={{ fontWeight: 600 }}>Bảo trì kế tiếp</span>}>
            {systemDetail.is_expired && systemDetail.plan_end_date ? (
              <span style={{ color: '#ff4d4f', fontWeight: 600 }}>
                Hết hạn từ ngày {formatDate(systemDetail.plan_end_date)}
              </span>
            ) : systemDetail.contract_batches_completed ? (
              <span style={{ color: '#52c41a', fontWeight: 600 }}>Đã hoàn thành</span>
            ) : (
              <span style={{ color: getStatusColor(systemDetail.status_color), fontWeight: 600 }}>
                {formatDate(systemDetail.next_maintenance_date)}
              </span>
            )}
          </Descriptions.Item>
          <Descriptions.Item label={<span style={{ fontWeight: 600 }}>Kỳ hợp đồng</span>}>
            <span style={{ fontWeight: 600 }}>
              {systemDetail.contract_start_date && systemDetail.contract_end_date
                ? `${formatDate(systemDetail.contract_start_date)} – ${formatDate(systemDetail.contract_end_date)}`
                : systemDetail.plan_end_date
                  ? `– ${formatDate(systemDetail.plan_end_date)}`
                  : 'Chưa thiết lập'}
            </span>
          </Descriptions.Item>
          <Descriptions.Item label={<span style={{ fontWeight: 600 }}>Trạng thái bảo trì</span>}>
            <Tag color={systemDetail.status_color} style={{ fontWeight: 600 }}>
              {getStatusText(systemDetail.maintenance_status)}
            </Tag>
          </Descriptions.Item>
        </Descriptions>
      </Card>

      {/* Hàng 1: Danh sách thiết bị | Danh sách đợt bảo trì (cùng hàng ngang) */}
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Card
            title="Danh sách thiết bị"
            extra={<Tag color="blue">{systemDetail.equipment.length} thiết bị</Tag>}
          >
            <Table
              columns={columns}
              dataSource={systemDetail.equipment}
              rowKey="id"
              pagination={{
                pageSize: 10,
                showSizeChanger: true,
                showTotal: (total) => `Tổng ${total} thiết bị`,
              }}
              size="middle"
            />
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card
            title="Danh sách đợt bảo trì"
            extra={
              systemDetail.maintenance_batches?.length > 0 ? (
                <Tag color="blue">{systemDetail.maintenance_batches.length} đợt</Tag>
              ) : null
            }
          >
            {systemDetail.maintenance_batches && systemDetail.maintenance_batches.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: 20, listStyle: 'none' }}>
                {systemDetail.maintenance_batches.map((batch, index) => (
                  <li key={index} style={{ marginBottom: 10, paddingLeft: 0, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 14 }}>
                      Bảo trì đợt {batch.so_thu_tu_dot}
                      {batch.start_date != null ? ` – Ngày bắt đầu ${formatDate(batch.start_date)}` : ' – Chưa có ngày'}
                    </span>
                    <Tag color={batch.is_completed ? 'success' : 'default'}>
                      {batch.is_completed ? 'Đã thực hiện' : 'Chưa thực hiện'}
                    </Tag>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty description="Chưa có đợt bảo trì" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>

          <Card
            title="Ghi chú"
            style={{ marginTop: 16 }}
            extra={
              systemDetail.notes_updated_at ? (
                <span style={{ fontSize: 12, color: '#888' }}>
                  Cập nhật: {formatDateTime(systemDetail.notes_updated_at)}
                </span>
              ) : null
            }
          >
            {!systemDetail.schedule_id ? (
              <Empty
                description="Chưa có kỳ hợp đồng — không thể ghi chú"
                image={Empty.PRESENTED_IMAGE_SIMPLE}
              />
            ) : canEditNotes ? (
              <>
                <TextArea
                  rows={4}
                  value={contractNotes}
                  onChange={(e) => setContractNotes(e.target.value)}
                  placeholder="Ghi chú theo kỳ hợp đồng đang chọn..."
                  maxLength={5000}
                  showCount
                  disabled={notesSaving}
                  style={{ marginBottom: 12 }}
                />
                <Space>
                  <Button
                    type="primary"
                    icon={<SaveOutlined />}
                    onClick={handleSaveNotes}
                    loading={notesSaving}
                    disabled={!notesDirty}
                  >
                    Lưu
                  </Button>
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    onClick={handleDeleteNotes}
                    loading={notesSaving}
                    disabled={!contractNotes?.trim()}
                  >
                    Xóa
                  </Button>
                </Space>
              </>
            ) : contractNotes?.trim() ? (
              <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.6 }}>
                {contractNotes}
              </div>
            ) : (
              <Empty description="Chưa có ghi chú" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>
        </Col>
      </Row>

      {/* Hàng 2: Lịch sử bảo trì - full width, bằng hàng ngang với 2 card trên */}
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col span={24}>
          <Card
            title="Lịch sử bảo trì"
            extra={
              <Badge
                count={(() => {
                  // Tính toán số lượng unique để hiển thị trong Badge
                  if (!systemDetail.maintenance_history || systemDetail.maintenance_history.length === 0) {
                    return 0
                  }
                  const seen = new Set()
                  return systemDetail.maintenance_history.filter((history) => {
                    const key = history.id
                      ? `id_${history.id}`
                      : `combo_${history.so_thu_tu_dot}_${history.start_date}_${history.completion_date || ''}`
                    if (seen.has(key)) {
                      return false
                    }
                    seen.add(key)
                    return true
                  }).length
                })()}
                showZero
                style={{ backgroundColor: '#52c41a' }}
              />
            }
          >
            {systemDetail.maintenance_history && systemDetail.maintenance_history.length > 0 ? (
              <Timeline
                items={(() => {
                  // Loại bỏ các bản ghi trùng lặp dựa trên id hoặc combination của các trường unique
                  const seen = new Set()
                  const uniqueHistory = systemDetail.maintenance_history.filter((history) => {
                    const key = history.id
                      ? `id_${history.id}`
                      : `combo_${history.so_thu_tu_dot}_${history.start_date}_${history.completion_date || ''}`
                    if (seen.has(key)) {
                      return false
                    }
                    seen.add(key)
                    return true
                  })
                  
                  return uniqueHistory.map((history, index) => {
                    // Xác định màu và trạng thái dựa trên status và trang_thai
                    let statusColor = 'gray'
                    let statusText = getStatusLabel(history.status)
                    
                    if (history.status === 'done' || history.status === 'completed') {
                      statusColor = 'green'
                      // Hiển thị trạng thái chi tiết nếu có (late/early/on_time)
                      if (history.trang_thai === 'late') {
                        statusText = 'Hoàn thành (Trễ)'
                      } else if (history.trang_thai === 'early') {
                        statusText = 'Hoàn thành (Sớm)'
                      } else if (history.trang_thai === 'on_time') {
                        statusText = 'Hoàn thành (Đúng hạn)'
                      }
                    } else if (history.status === 'in_progress') {
                      statusColor = 'blue'
                    }
                    
                    return {
                      key: history.id ? `id_${history.id}` : `history_${index}`,
                      color: statusColor,
                      children: (
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <strong>
                              {history.so_thu_tu_dot ? `Đợt ${history.so_thu_tu_dot} — ` : ''}
                              {formatDate(history.start_date)}
                            </strong>
                            <Tag color={statusColor}>
                              {statusText}
                            </Tag>
                          </div>
                          {history.completion_date && (
                            <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>
                              Hoàn thành: {formatDate(history.completion_date)}
                            </div>
                          )}
                          {history.personnel_list && history.personnel_list.length > 0 ? (
                        <div style={{ marginBottom: 4 }}>
                          <div style={{ fontSize: 12, color: '#666', marginBottom: 4, fontWeight: 500 }}>
                            Nhân viên thực hiện:
                          </div>
                          {history.personnel_list.map((person, idx) => (
                            <Tag key={idx} style={{ marginBottom: 4 }}>
                              <UserOutlined style={{ marginRight: 4 }} />
                              {person.user_name}
                            </Tag>
                          ))}
                        </div>
                      ) : null}
                          {history.work_description && (
                            <div style={{ fontSize: 12, color: '#666', marginTop: 4, fontStyle: 'italic' }}>
                              {history.work_description}
                            </div>
                          )}
                        </div>
                      ),
                    }
                  })
                })()}
              />
            ) : (
              <Empty description="Chưa có lịch sử bảo trì" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>
        </Col>
      </Row>
    </div>
  )
}

export default SystemDetails
