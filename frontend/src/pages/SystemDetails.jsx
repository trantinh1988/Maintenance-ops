import { useEffect, useState, useCallback } from 'react'
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom'
import { Alert, Button, Card, Dropdown, Empty, Input, Modal, Select, Space, Spin, Table, Tag, message } from 'antd'
import {
  CalendarOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  FileDoneOutlined,
  FileProtectOutlined,
  HistoryOutlined,
  MergeCellsOutlined,
  RightOutlined,
  SaveOutlined,
  SendOutlined,
  ToolOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'
import { StatCards } from '../components/ui'
import { useModulePermission } from '../hooks/useModulePermission'
import { OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'
import { formatMaintenanceContractPeriod, isMaintenanceContractExpired } from './Maintenance/utils'
import ExportMenuButton from './Maintenance/components/ExportMenuButton'
import { ProposeWaiverModal, useRoundWaivers } from './Maintenance/components/RoundWaivers'
import { exportSystemDetailExcel } from './Maintenance/export/systemDetailReportExcel'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
import BuildingsPageShell from './buildings/components/BuildingsPageShell'
import DrilldownToolbar from './buildings/components/DrilldownToolbar'
import { loadSelection } from './buildings/utils/selectionStorage'
import { resolveBuildingsReturnLocation } from './buildings/utils/urlSelection'
import useBuildingDetail from './buildings/drilldown/useBuildingDetail'
import RoundTrack from './buildings/drilldown/RoundTrack'
import RecentCard from './buildings/drilldown/RecentCard'
import {
  INCIDENT_STATUS,
  ROUND_META,
  STATE_META,
  debtText,
  paths,
  systemStateText,
  toneColor,
} from './buildings/drilldown/drilldownModel'
import './constructionOverview/overviewBoard.css'
import './maintenanceOverview/maintenanceOverview.css'
import './Maintenance/maintenance.css'
import './buildings/buildings.css'
import './buildings/drilldown/drilldown.css'
import { COMPANY_NAME, COMPANY_HOTLINE } from '../utils/companyInfo'

const formatContractPeriodFromSchedule = (s) => {
  if (!s) return '—'
  return formatMaintenanceContractPeriod(s)
}

const { TextArea } = Input

const SystemDetails = () => {
  const { buildingId, systemTypeId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const scheduleIdParam = searchParams.get('schedule_id')
  const [loading, setLoading] = useState(false)
  const [systemDetail, setSystemDetail] = useState(null)
  const [contractSchedules, setContractSchedules] = useState([])
  const [contractNotes, setContractNotes] = useState('')
  const [notesSaving, setNotesSaving] = useState(false)
  const { canCreate: canDispatch } = useModulePermission('assignments_maintenance')
  // Đợt nợ của HĐ đã hết hạn: đề xuất bỏ / gộp (services/round_waivers.py)
  const waivers = useRoundWaivers()
  const [waiverRow, setWaiverRow] = useState(null)
  // Tình trạng / đợt / sự cố theo cùng luật với Tổng quan (GET /maintenance-overview/buildings/:id/)
  const { data: detail, loading: detailLoading } = useBuildingDetail(buildingId, {
    systemTypeId: Number(systemTypeId) || null,
    scheduleId: scheduleIdParam ? Number(scheduleIdParam) : null,
  })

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
      const detail = response.data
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
      in_progress: 'Đang làm',
      active: 'Đang làm',
      pending: 'Chờ thực hiện',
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

  const handleExportExcel = async () => {
    if (!systemDetail) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      await exportSystemDetailExcel({
        systemDetail,
        formatDate,
        formatDateTime,
        getStatusText,
        getStatusLabel,
        getStatusLabelForExport,
      })
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    }
  }

  const openSystemDetailReport = async ({ mode = 'pdf' } = {}) => {
    if (!systemDetail) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    const isPrint = mode === 'print'

    try {
      const printWindow = window.open('', '_blank')
      const companyName = COMPANY_NAME
      const hotline = COMPANY_HOTLINE

      const logoHtml = await loadLogoHTML()
      const headerHtml = await generateHeaderHTML({
        companyName,
        hotline,
        title: 'CHI TIẾT HỆ THỐNG',
        subtitle: `Hệ thống: ${systemDetail.system_name || ''}`,
        exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
      })

      const accent = '#1677ff'
      const nextMaintenanceHtml =
        systemDetail.is_expired && systemDetail.plan_end_date
          ? `Hết hạn từ ngày <span class="status-alert">${formatDate(systemDetail.plan_end_date)}</span>`
          : systemDetail.contract_batches_completed
            ? '<span class="status-done">Đã hoàn thành</span>'
            : `<span class="status-alert">${formatDate(systemDetail.next_maintenance_date)}</span>`

      const styleCss = isPrint
        ? `
            @page { margin: 15mm; }
            html, body {
              margin: 0; padding: 0; font-size: 12px; font-family: Arial, sans-serif;
              color: #000; box-sizing: border-box; min-height: 100vh;
            }
            body { padding-bottom: 40px; }
            ${getHeaderCSS(!!logoHtml)}
            .header { margin-bottom: 8px !important; padding-bottom: 10px !important; border-bottom: 2px solid #000 !important; }
            .header .company-name, .header h1 { color: #000 !important; font-weight: 800 !important; }
            .header .hotline, .header p { color: #000 !important; font-weight: 700 !important; }
            .header h1 { font-size: 20px; }
            .header p { font-size: 12px; }
            .section { margin-bottom: 16px; }
            .section-title {
              background: none !important;
              color: #000 !important;
              padding: 6px 0;
              margin-bottom: 8px;
              font-size: 13px;
              font-weight: 800;
              border-bottom: 2px solid #000;
            }
            .report-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; page-break-inside: avoid; }
            .info-grid { display: grid; grid-template-columns: 1fr 2fr; gap: 8px; margin-bottom: 10px; }
            .info-label { font-weight: 800; color: #000; }
            .info-value { color: #000; font-weight: 700; }
            table { width: 100%; border-collapse: collapse; font-size: 11px; color: #000; }
            th, td {
              border: 1px solid #000; padding: 6px; text-align: left; white-space: nowrap;
              background: none !important; color: #000 !important;
            }
            th { font-weight: 800; }
            td { max-width: 280px; overflow: hidden; text-overflow: ellipsis; font-weight: 700; }
            tr:nth-child(even), tr.total-row { background: none !important; }
            .timeline-item { border-left: 2px solid #000; padding-left: 15px; margin-bottom: 15px; padding-bottom: 10px; }
            .timeline-date { font-weight: 800; color: #000; font-size: 12px; }
            .timeline-meta, .timeline-desc { font-size: 11px; color: #000; font-weight: 700; margin-top: 5px; }
            .empty-note { text-align: center; padding: 20px; color: #000; font-weight: 700; }
            .status-done, .status-pending, .status-alert { color: #000 !important; font-weight: 800; }
            .status-alert { text-decoration: underline; }
            .footer {
              position: fixed; bottom: 0; left: 0; right: 0; width: 100%;
              text-align: center; color: #000; font-size: 11px; font-weight: 700;
              border-top: 1.5px solid #000; padding: 6px 15px; background: #fff; z-index: 1000;
            }
            @media print {
              .report-grid { grid-template-columns: 1fr 1fr !important; }
              .footer { position: fixed; bottom: 0; padding: 4px 0; }
              th, td, .section-title, tr, tr.total-row {
                background: none !important;
                background-color: transparent !important;
                color: #000 !important;
                -webkit-print-color-adjust: economy;
                print-color-adjust: economy;
              }
              body, .info-value, .timeline-meta, .timeline-desc, td, .header p, .header .hotline {
                color: #000 !important; font-weight: 700 !important;
              }
              .info-label, .timeline-date, th, .section-title, .header h1, .header .company-name, .footer {
                color: #000 !important; font-weight: 800 !important;
              }
            }
          `
        : `
            @page { margin: 15mm; }
            html, body {
              margin: 0; padding: 0; font-size: 11px; font-family: Arial, sans-serif;
              min-height: 100vh; box-sizing: border-box;
              -webkit-print-color-adjust: exact; print-color-adjust: exact;
            }
            body { padding-bottom: 40px; }
            ${getHeaderCSS(!!logoHtml)}
            .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
            .header h1 { font-size: 20px; }
            .header p { font-size: 12px; }
            .section { margin-bottom: 20px; page-break-inside: avoid; }
            .section-title {
              background-color: ${accent}; color: white; padding: 8px 12px;
              font-weight: bold; margin-bottom: 10px; font-size: 12px;
            }
            .report-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 20px; }
            @media print { .report-grid { grid-template-columns: 1fr 1fr; } }
            .info-grid { display: grid; grid-template-columns: 1fr 2fr; gap: 8px; margin-bottom: 10px; }
            .info-label { font-weight: bold; color: #333; }
            .info-value { color: #666; }
            table { width: 100%; border-collapse: collapse; margin-top: 0; table-layout: auto; font-size: 10px; }
            th, td { border: 1px solid #ddd; padding: 6px; text-align: left; white-space: nowrap; }
            th { background-color: ${accent}; color: white; font-weight: bold; }
            td { max-width: 280px; overflow: hidden; text-overflow: ellipsis; }
            tr:nth-child(even) { background-color: #f9f9f9; }
            tr.total-row { background-color: #f0f0f0; font-weight: bold; }
            .timeline-item { border-left: 2px solid ${accent}; padding-left: 15px; margin-bottom: 15px; padding-bottom: 10px; }
            .timeline-date { font-weight: bold; color: #333; }
            .timeline-meta { font-size: 10px; color: #666; margin-top: 5px; }
            .timeline-desc { margin-top: 5px; font-size: 10px; color: #666; }
            .empty-note { text-align: center; padding: 20px; color: #999; }
            .status-done { color: #52c41a; font-weight: 600; }
            .status-pending { color: #666; font-weight: 600; }
            .status-alert { color: #ff0000; font-weight: 600; }
            .footer {
              position: fixed; bottom: 0; left: 0; right: 0; width: 100%;
              text-align: center; color: #666; font-size: 10px;
              border-top: 1px solid #ddd; padding: 6px 15px; background: #fff; z-index: 1000;
            }
            @media print { .footer { position: fixed; bottom: 0; padding: 4px 0; } }
          `

      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Chi tiết Hệ thống - ${systemDetail.system_name}</title>
          <style>${styleCss}</style>
        </head>
        <body>
          ${headerHtml}

          <div class="section">
            <div class="section-title">THÔNG TIN HỆ THỐNG</div>
            <div class="info-grid">
              <div class="info-label">Tên hệ thống:</div>
              <div class="info-value">${systemDetail.system_name || ''}</div>
              <div class="info-label">Mã hệ thống:</div>
              <div class="info-value">${systemDetail.system_code || ''}</div>
              <div class="info-label">Công trình:</div>
              <div class="info-value"${isPrint ? '' : ' style="font-weight: bold; color: #000;"'}>${systemDetail.building_name || ''}</div>
              <div class="info-label">Chu kỳ bảo trì:</div>
              <div class="info-value">${systemDetail.maintenance_cycle_months ? `${systemDetail.maintenance_cycle_months} tháng` : 'Chưa thiết lập'}</div>
              <div class="info-label">Bảo trì gần nhất:</div>
              <div class="info-value">${formatDate(systemDetail.last_maintenance_date)}</div>
              <div class="info-label">Bảo trì kế tiếp:</div>
              <div class="info-value">${nextMaintenanceHtml}</div>
              <div class="info-label">Trạng thái bảo trì:</div>
              <div class="info-value">${getStatusText(systemDetail.maintenance_status)}</div>
            </div>
          </div>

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
                  ${
                    systemDetail.equipment && systemDetail.equipment.length > 0
                      ? systemDetail.equipment
                          .map(
                            (eq) => `
                      <tr>
                        <td>${eq.name || ''}</td>
                        <td>${eq.model || '-'}</td>
                        <td style="text-align: center;">${eq.quantity || 1}</td>
                        <td>${getStatusLabelForExport(eq.status)}</td>
                      </tr>`,
                          )
                          .join('') +
                        `
                  <tr class="total-row">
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
              ${
                systemDetail.maintenance_batches && systemDetail.maintenance_batches.length > 0
                  ? `<table>
                <thead>
                  <tr>
                    <th style="width: 25%; text-align: center;">Đợt</th>
                    <th style="width: 45%;">Ngày bắt đầu</th>
                    <th style="width: 30%; text-align: center;">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  ${systemDetail.maintenance_batches
                    .map(
                      (batch) => `
                    <tr>
                      <td style="text-align: center;">Bảo trì đợt ${batch.so_thu_tu_dot}</td>
                      <td>${batch.start_date != null ? formatDate(batch.start_date) : 'Chưa có ngày'}</td>
                      <td style="text-align: center;" class="${batch.is_completed ? 'status-done' : 'status-pending'}">${batch.is_completed ? 'Đã thực hiện' : 'Chưa thực hiện'}</td>
                    </tr>`,
                    )
                    .join('')}
                </tbody>
              </table>`
                  : '<div class="empty-note">Chưa có đợt bảo trì</div>'
              }
            </div>
          </div>

          <div class="section">
            <div class="section-title">LỊCH SỬ BẢO TRÌ (${systemDetail.maintenance_history?.length || 0} bản ghi)</div>
            ${
              systemDetail.maintenance_history && systemDetail.maintenance_history.length > 0
                ? systemDetail.maintenance_history
                    .map((history) => {
                      const personnelNames =
                        history.personnel_list && history.personnel_list.length > 0
                          ? history.personnel_list.map((p) => p.user_name).join(', ')
                          : history.user_name || 'N/A'
                      return `
                <div class="timeline-item">
                  <div class="timeline-date">${formatDate(history.start_date)}</div>
                  <div class="timeline-meta">
                    <strong>Trạng thái:</strong> ${getStatusLabel(history.status)} |
                    <strong>Người thực hiện:</strong> ${personnelNames} |
                    ${history.completion_date ? `<strong>Hoàn thành:</strong> ${formatDate(history.completion_date)}` : ''}
                  </div>
                  ${history.work_description ? `<div class="timeline-desc">${history.work_description}</div>` : ''}
                </div>`
                    })
                    .join('')
                : '<div class="empty-note">Chưa có lịch sử bảo trì</div>'
            }
          </div>

          <div class="footer">
            <p style="margin: 0;">Chi tiết hệ thống | Công trình: ${systemDetail.building_name || ''}</p>
          </div>
        </body>
        </html>
      `)

      printWindow.document.close()
      setTimeout(() => {
        printWindow.print()
      }, 250)
      message.success(isPrint ? 'Đang mở cửa sổ in...' : 'Đang mở cửa sổ in PDF...')
    } catch (error) {
      message.error(isPrint ? 'Lỗi khi in' : 'Lỗi khi xuất file PDF')
      console.error(error)
    }
  }

  const handleExportPDF = () => openSystemDetailReport({ mode: 'pdf' })
  const handlePrint = () => openSystemDetailReport({ mode: 'print' })

  const columns = [
    {
      title: 'Tên thiết bị',
      dataIndex: 'name',
      key: 'name',
      render: (text, r) => (
        <div className="mnt-round-name">
          <strong>{text}</strong>
          {r.notes && <span>{r.notes}</span>}
        </div>
      ),
    },
    { title: 'Model', dataIndex: 'model', key: 'model', width: 160, render: (text) => text || '—' },
    { title: 'Số lượng', dataIndex: 'quantity', key: 'quantity', align: 'right', width: 90 },
    {
      title: 'Tình trạng',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status) => {
        const meta = {
          active: ['success', 'Hoạt động'],
          inactive: ['default', 'Ngừng'],
          error: ['error', 'Lỗi'],
          maintenance: ['warning', 'Bảo trì'],
          warranty: ['processing', 'Bảo hành'],
        }[status] || ['default', status]
        return <Tag color={meta[0]}>{meta[1]}</Tag>
      },
    },
  ]

  const go = (path) => navigate(path, { state: location.state })
  const handleBackToDashboard = () => go(paths.dashboard(buildingId))
  const handleBackToBuildings = () => navigate(resolveBuildingsReturnLocation(location.state, loadSelection()))

  const activeContractId = scheduleIdParam ? Number(scheduleIdParam) : systemDetail?.schedule_id
  const selectedContract = contractSchedules.find((s) => s.id === activeContractId)
  const selectedContractExpired = selectedContract ? isMaintenanceContractExpired(selectedContract) : false

  // Tình trạng + các đợt theo cùng luật với Tổng quan / tab Quá hạn (services/maintenance_overview.py)
  const sys = detail?.systems?.[0] || null
  const row = sys?.status_row || null
  const rounds = sys?.rounds || []
  const stateMeta = sys?.state ? STATE_META[sys.state] : null
  const line = sys ? systemStateText(sys) : null
  const doneQty = rounds.filter((r) => r.status === 'done').length
  // Nợ đợt (HĐ đã hết hạn còn đợt chưa làm — services/maintenance_overview.schedule_debts)
  const debts = sys?.debts || []
  const ownDebt = debts.find((d) => d.schedule_id === sys?.contract?.schedule_id) || null
  const otherDebts = debts.filter((d) => d.schedule_id !== sys?.contract?.schedule_id)
  const owedCount = sys?.owed_rounds || 0
  const pendingWaiver = (dot) =>
    (waivers.results || []).some((w) => w.schedule_id === sys?.contract?.schedule_id && w.dot === dot)
  const openWaiver = (r) =>
    setWaiverRow({
      state: 'owed',
      schedule_id: sys?.contract?.schedule_id,
      dot: r.dot,
      due_date: r.due_date,
      renewed: !!ownDebt?.renewed,
      building_name: systemDetail?.building_name,
      system_type_name: systemDetail?.system_name,
      start_date_hd: sys?.contract?.start,
      end_date_hd: sys?.contract?.end,
    })
  const expiredStateText = ownDebt ? debtText(ownDebt) : 'HĐ đã hết hạn — không còn nợ đợt'
  const equipmentQty = (systemDetail?.equipment || []).reduce((sum, eq) => sum + (Number(eq.quantity) || 1), 0)

  const uniqueHistory = (() => {
    const seen = new Set()
    return (systemDetail?.maintenance_history || []).filter((hItem) => {
      const key = hItem.id ? `id_${hItem.id}` : `combo_${hItem.so_thu_tu_dot}_${hItem.start_date}_${hItem.completion_date || ''}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  })()

  const cards = systemDetail
    ? [
        {
          key: 'state',
          label: 'Tình trạng bảo trì',
          value: selectedContractExpired
            ? owedCount ? `HĐ hết hạn · nợ ${owedCount} đợt` : 'HĐ đã hết hạn'
            : stateMeta?.label || (sys?.contract ? 'Chưa có đợt' : 'Chưa có HĐ'),
          tone: selectedContractExpired ? (owedCount ? 'danger' : 'neutral') : stateMeta?.tone || 'neutral',
          icon: <ClockCircleOutlined />,
          hint: selectedContractExpired ? expiredStateText : line ? line.text : null,
          go: () =>
            go(
              selectedContractExpired && owedCount
                ? '/maintenance/projects?tab=owed'
                : sys?.state === 'overdue' ? paths.overdue(buildingId) : paths.plan(buildingId, systemTypeId)
            ),
        },
        {
          key: 'rounds',
          label: 'Tiến độ hợp đồng',
          value: rounds.length ? `${doneQty}/${rounds.length} đợt` : '—',
          tone: 'info',
          icon: <CalendarOutlined />,
          hint: systemDetail.maintenance_cycle_months ? `Chu kỳ ${systemDetail.maintenance_cycle_months} tháng` : 'Chưa thiết lập chu kỳ',
          go: () => go(paths.plan(buildingId, systemTypeId)),
        },
        {
          key: 'equipment',
          label: 'Thiết bị',
          value: equipmentQty.toLocaleString('vi-VN'),
          tone: systemDetail.error_equipment ? 'warning' : 'neutral',
          icon: <ToolOutlined />,
          hint: systemDetail.error_equipment ? `${systemDetail.error_equipment} thiết bị lỗi` : `${systemDetail.equipment?.length || 0} dòng khai báo`,
          go: () => go(paths.equipment(buildingId, systemTypeId)),
        },
        {
          key: 'reports',
          label: `Biên bản ${new Date().getFullYear()}`,
          value: sys?.reports_year ?? 0,
          tone: sys?.missing_reports ? 'warning' : 'neutral',
          icon: <FileDoneOutlined />,
          hint: sys?.missing_reports ? `${sys.missing_reports} đợt xong chưa có biên bản` : 'Đợt xong đều có biên bản',
          go: () => go(sys?.missing_reports ? paths.missingReports(buildingId) : paths.reports(buildingId, systemTypeId)),
        },
        {
          key: 'contract',
          label: 'Kỳ hợp đồng',
          value: systemDetail.contract_end_date ? `đến ${formatDate(systemDetail.contract_end_date)}` : '—',
          tone: selectedContractExpired ? 'danger' : sys?.contract?.state === 'expiring' ? 'warning' : 'neutral',
          icon: <FileProtectOutlined />,
          hint: systemDetail.contract_start_date ? `Từ ${formatDate(systemDetail.contract_start_date)}` : null,
          go: () => go(paths.contracts()),
        },
      ]
    : []
  const cardByKey = Object.fromEntries(cards.map((c) => [c.key, c]))

  const roundColumns = [
    { title: 'Đợt', dataIndex: 'dot', key: 'dot', width: 64, align: 'center' },
    { title: 'Đến hạn', key: 'due', width: 110, render: (_, r) => formatDate(r.due_date) },
    {
      title: 'Ngày làm / lịch',
      key: 'start',
      width: 130,
      render: (_, r) =>
        r.status === 'done'
          ? formatDate(r.done_date || r.start)
          : ['scheduled', 'scheduled_late', 'in_progress'].includes(r.status)
            ? formatDate(r.start)
            : <span className="mnt-muted">—</span>,
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 170,
      render: (_, r) => {
        const meta = ROUND_META[r.status] || ROUND_META.planned
        const makeup = r.owed && r.status !== 'owed'
        return (
          <span className="buildings-state" style={{ '--tone': toneColor(meta.tone) }}>
            {makeup ? `Làm bù · ${meta.label.toLowerCase()}` : meta.label}
            {r.status === 'overdue' && r.days != null ? ` ${Math.abs(r.days)} ngày` : ''}
            {r.status === 'owed' && r.days != null && r.days < 0 ? ` · quá ${Math.abs(r.days)} ngày` : ''}
            {r.status === 'due' && r.days != null ? ` · còn ${r.days} ngày` : ''}
            {r.status === 'owed' && pendingWaiver(r.dot) ? ' · chờ duyệt bỏ / gộp' : ''}
          </span>
        )
      },
    },
    { title: 'Phụ trách', dataIndex: 'leader', key: 'leader', render: (v) => v || <span className="mnt-muted">—</span> },
    {
      title: 'Biên bản',
      key: 'report',
      width: 120,
      render: (_, r) =>
        r.status !== 'done' ? (
          <span className="mnt-muted">—</span>
        ) : r.has_report ? (
          <Tag color="success">Đã có</Tag>
        ) : (
          <Button size="small" type="link" style={{ padding: 0 }} onClick={() => go(paths.missingReports(buildingId))}>
            Thiếu — tải lên
          </Button>
        ),
    },
    {
      title: '',
      key: 'action',
      width: 190,
      align: 'right',
      render: (_, r) =>
        r.status === 'owed' ? (
          <Space size={0}>
            {canDispatch && (
              <Button
                size="small"
                type="link"
                icon={<SendOutlined />}
                onClick={() => go(paths.dispatch(buildingId, systemTypeId, r.dot, sys?.contract?.schedule_id))}
              >
                Làm bù
              </Button>
            )}
            {waivers.can_propose && waivers.ready && !pendingWaiver(r.dot) && (
              <Button size="small" type="link" icon={<MergeCellsOutlined />} onClick={() => openWaiver(r)}>
                Bỏ / gộp
              </Button>
            )}
          </Space>
        ) : r.task_id ? (
          <Button size="small" type="link" icon={<SendOutlined />} onClick={() => go(paths.task(r.task_id))}>
            Mở việc
          </Button>
        ) : ['overdue', 'due'].includes(r.status) && canDispatch ? (
          <Button size="small" type="link" icon={<SendOutlined />} onClick={() => go(paths.dispatch(buildingId, systemTypeId, r.dot))}>
            Lên lịch
          </Button>
        ) : null,
    },
  ]

  const linkMenu = {
    items: [
      { key: 'plan', icon: <CalendarOutlined />, label: 'Đợt bảo trì (Kế hoạch)', onClick: () => go(paths.plan(buildingId, systemTypeId)) },
      { key: 'history', icon: <HistoryOutlined />, label: 'Lịch sử bảo trì', onClick: () => go(paths.history(buildingId)) },
      { key: 'reports', icon: <FileDoneOutlined />, label: 'Biên bản bảo trì', onClick: () => go(paths.reports(buildingId, systemTypeId)) },
      { key: 'equipment', icon: <ToolOutlined />, label: 'Quản lý thiết bị', onClick: () => go(paths.equipment(buildingId, systemTypeId)) },
      { key: 'incident', icon: <WarningOutlined />, label: 'Ghi nhận sự cố mới', onClick: () => go(paths.newIncident()) },
    ],
  }

  const toolbarActions = (
    <Space size="small" wrap>
      {contractSchedules.length > 0 && (
        <>
          <span className="dd-label">Kỳ HĐ</span>
          <Select
            size="small"
            style={{ minWidth: 220 }}
            value={activeContractId ?? undefined}
            onChange={handleContractChange}
            options={contractSchedules.map((s) => ({ value: s.id, label: formatContractPeriodFromSchedule(s) }))}
          />
          {selectedContract && (
            <Tag color={selectedContractExpired ? 'error' : 'success'}>
              {selectedContractExpired ? 'Hết hạn HĐ' : 'Đang hiệu lực'}
            </Tag>
          )}
        </>
      )}
      <Dropdown menu={linkMenu} trigger={['click']}>
        <Button size="small">
          Mở trang <DownOutlined />
        </Button>
      </Dropdown>
      {selectedContractExpired && ownDebt && !ownDebt.scheduled && canDispatch && (
        <Button
          size="small"
          type="primary"
          icon={<SendOutlined />}
          onClick={() => go(paths.dispatch(buildingId, systemTypeId, ownDebt.dot, ownDebt.schedule_id))}
        >
          Điều phối làm bù đợt {ownDebt.dot}
        </Button>
      )}
      {row?.state === 'overdue' && !row.scheduled && canDispatch && !selectedContractExpired && (
        <Button
          size="small"
          type="primary"
          icon={<SendOutlined />}
          onClick={() => go(paths.dispatch(buildingId, systemTypeId, row.dot))}
        >
          Lên lịch điều phối
        </Button>
      )}
      <ExportMenuButton size="small" disabled={!systemDetail} onPrint={handlePrint} onExcel={handleExportExcel} onPdf={handleExportPDF} />
    </Space>
  )

  return (
    <BuildingsPageShell>
      <DrilldownToolbar
        backLabel="Quay lại Dashboard"
        onBack={handleBackToDashboard}
        breadcrumb={[
          { label: 'Công trình bảo trì', onClick: handleBackToBuildings },
          { label: systemDetail?.building_name || 'Dashboard', onClick: handleBackToDashboard },
          { label: systemDetail?.system_name || 'Hệ thống' },
        ]}
        title={systemDetail ? `${systemDetail.system_name} · ${systemDetail.building_name}` : 'Chi tiết hệ thống'}
        subtitle={
          detail?.building ? (
            <>
              {[detail.building.zone_name, detail.building.address].filter(Boolean).join(' · ')}
              {stateMeta && !selectedContractExpired && (
                <span className="buildings-state" style={{ '--tone': toneColor(stateMeta.tone), marginInlineStart: 8 }}>
                  {stateMeta.label}
                </span>
              )}
            </>
          ) : null
        }
        actions={toolbarActions}
      />

      {loading && !systemDetail ? (
        <div className="buildings-drilldown__empty">
          <Spin size="large" />
        </div>
      ) : !systemDetail ? (
        <div className="buildings-drilldown__empty">
          <Empty description="Không tìm thấy dữ liệu" />
        </div>
      ) : (
        <div className="dd-body">
          <StatCards loading={detailLoading && !detail} items={cards} onItemClick={(key) => cardByKey[key]?.go?.()} />

          <div className="cov-grid">
            <div className="cov-span-8">
              <Card
                size="small"
                className="cov-card dd-card"
                title={
                  <span className="cov-card-title">
                    <CalendarOutlined /> Tiến độ các đợt của hợp đồng
                  </span>
                }
                extra={
                  <Button type="link" size="small" onClick={() => go(paths.plan(buildingId, systemTypeId))}>
                    Mở trên Kế hoạch <RightOutlined />
                  </Button>
                }
              >
                {otherDebts.map((d) => (
                  <Alert
                    key={d.schedule_id}
                    type="error"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message={`HĐ ${formatDate(d.start_date_hd)} – ${formatDate(d.end_date_hd)} đã hết hạn còn nợ đợt ${(d.owed_dots || []).join(', ')}`}
                    description={`${debtText(d)}. Làm bù hoặc đề xuất bỏ / gộp ở kỳ HĐ đó.`}
                    action={
                      <Button size="small" onClick={() => handleContractChange(d.schedule_id)}>
                        Xem kỳ HĐ đó
                      </Button>
                    }
                  />
                ))}
                {selectedContractExpired && ownDebt && (
                  <Alert
                    type="error"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message={`Hợp đồng đã hết hạn nhưng còn nợ khách ${ownDebt.missed} đợt`}
                    description={
                      ownDebt.renewed
                        ? 'Điều phối làm bù (việc tính cho HĐ này, không tính cho HĐ gia hạn) hoặc đề xuất bỏ / gộp vào đợt 1 HĐ mới.'
                        : 'Điều phối làm bù (việc tính cho HĐ này) hoặc đề xuất bỏ đợt (vd. khách đồng ý, trừ khi quyết toán).'
                    }
                  />
                )}
                {rounds.length === 0 ? (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có đợt bảo trì cho kỳ hợp đồng này" />
                ) : (
                  <>
                    <div className="dd-track-wrap">
                      <RoundTrack
                        size="large"
                        rounds={rounds}
                        onSelect={(r) => (r.task_id ? go(paths.task(r.task_id)) : null)}
                      />
                    </div>
                    <Table
                      size="small"
                      rowKey="dot"
                      columns={roundColumns}
                      dataSource={rounds}
                      pagination={false}
                      scroll={{ x: 820 }}
                      rowClassName={(r) => (['overdue', 'scheduled_late', 'owed'].includes(r.status) ? 'dd-row-alert' : '')}
                    />
                  </>
                )}
              </Card>
            </div>

            <div className="cov-span-4 dd-stack">
              <Card
                size="small"
                className="cov-card dd-card"
                title={
                  <span className="cov-card-title">
                    <FileProtectOutlined /> Hợp đồng
                  </span>
                }
                extra={
                  <Button type="link" size="small" onClick={() => go(paths.contracts())}>
                    Thời hạn HĐ <RightOutlined />
                  </Button>
                }
              >
                <dl className="dd-facts">
                  <dt>Kỳ hợp đồng</dt>
                  <dd>
                    {systemDetail.contract_start_date && systemDetail.contract_end_date
                      ? `${formatDate(systemDetail.contract_start_date)} – ${formatDate(systemDetail.contract_end_date)}`
                      : 'Chưa thiết lập'}
                  </dd>
                  <dt>Chu kỳ</dt>
                  <dd>{systemDetail.maintenance_cycle_months ? `${systemDetail.maintenance_cycle_months} tháng / đợt` : '—'}</dd>
                  <dt>Làm gần nhất</dt>
                  <dd>{formatDate(row?.last_done_date || systemDetail.last_maintenance_date)}</dd>
                  <dt>Đợt cần theo dõi</dt>
                  <dd
                    style={
                      selectedContractExpired
                        ? ownDebt ? { color: toneColor('danger') } : undefined
                        : line && line.tone !== 'neutral' ? { color: toneColor(line.tone) } : undefined
                    }
                  >
                    {selectedContractExpired ? expiredStateText : line?.text || '—'}
                  </dd>
                  {sys?.contracts?.length > 1 && (
                    <>
                      <dt>Các kỳ HĐ</dt>
                      <dd>{sys.contracts.length} kỳ — đổi ở ô "Kỳ HĐ" phía trên</dd>
                    </>
                  )}
                </dl>
              </Card>

              <Card
                size="small"
                className="cov-card dd-card"
                title={
                  <span className="cov-card-title">
                    <EditOutlined /> Ghi chú kỳ hợp đồng
                  </span>
                }
                extra={
                  systemDetail.notes_updated_at ? (
                    <span className="cov-muted">Cập nhật {formatDateTime(systemDetail.notes_updated_at)}</span>
                  ) : null
                }
              >
                {!systemDetail.schedule_id ? (
                  <Empty description="Chưa có kỳ hợp đồng — không thể ghi chú" image={Empty.PRESENTED_IMAGE_SIMPLE} />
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
                      <Button type="primary" size="small" icon={<SaveOutlined />} onClick={handleSaveNotes} loading={notesSaving} disabled={!notesDirty}>
                        Lưu
                      </Button>
                      <Button danger size="small" icon={<DeleteOutlined />} onClick={handleDeleteNotes} loading={notesSaving} disabled={!contractNotes?.trim()}>
                        Xóa
                      </Button>
                    </Space>
                  </>
                ) : contractNotes?.trim() ? (
                  <div className="dd-notes">{contractNotes}</div>
                ) : (
                  <Empty description="Chưa có ghi chú" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                )}
              </Card>
            </div>

            <div className="cov-span-8">
              <Card
                size="small"
                className="cov-card dd-card"
                title={
                  <span className="cov-card-title">
                    <ToolOutlined /> Thiết bị
                    <span className="cov-card-count">{equipmentQty.toLocaleString('vi-VN')}</span>
                  </span>
                }
                extra={
                  <Button type="link" size="small" onClick={() => go(paths.equipment(buildingId, systemTypeId))}>
                    Quản lý thiết bị <RightOutlined />
                  </Button>
                }
              >
                {systemDetail.equipment?.length ? (
                  <Table
                    columns={columns}
                    dataSource={systemDetail.equipment}
                    rowKey="id"
                    size="small"
                    pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (total) => `${total} dòng thiết bị` }}
                  />
                ) : (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa khai báo thiết bị cho hệ thống này">
                    <Button size="small" onClick={() => go(paths.equipment(buildingId, systemTypeId))}>
                      Khai báo thiết bị
                    </Button>
                  </Empty>
                )}
              </Card>
            </div>

            <div className="cov-span-4 dd-stack">
              <RecentCard
                title="Lịch sử bảo trì"
                icon={<HistoryOutlined />}
                empty="Chưa có lần bảo trì nào"
                onViewAll={() => go(paths.history(buildingId))}
                items={uniqueHistory.slice(0, 8).map((hItem, idx) => ({
                  key: hItem.id || idx,
                  title: `${hItem.so_thu_tu_dot ? `Đợt ${hItem.so_thu_tu_dot} · ` : ''}${formatDate(hItem.start_date)}`,
                  sub:
                    (hItem.personnel_list || []).map((pp) => pp.user_name).join(', ') ||
                    hItem.user_name ||
                    'Chưa có nhân sự',
                  side: getStatusLabel(hItem.status),
                  sideTone: ['done', 'completed'].includes(String(hItem.status)) ? 'success' : 'info',
                  sideSub: hItem.completion_date ? `Xong ${formatDate(hItem.completion_date)}` : null,
                  onClick: hItem.id ? () => go(paths.task(hItem.id)) : undefined,
                }))}
              />
              <RecentCard
                title="Sự cố của hệ thống"
                icon={<WarningOutlined />}
                empty="Chưa có sự cố"
                items={(detail?.incidents || []).map((i) => ({
                  key: i.id,
                  title: i.title,
                  sub: i.leader_name || '',
                  side: INCIDENT_STATUS[i.status]?.label || i.status,
                  sideTone: INCIDENT_STATUS[i.status]?.tone,
                  sideSub: formatDate(i.created_at),
                  onClick: () => go(paths.incident(i.id)),
                }))}
              />
            </div>
          </div>
        </div>
      )}
      <ProposeWaiverModal
        row={waiverRow}
        open={!!waiverRow}
        onClose={() => setWaiverRow(null)}
        onDone={waivers.reload}
      />
    </BuildingsPageShell>
  )
}

export default SystemDetails
