import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Table, Button, Select, Tag, message, Typography, Empty, Input, Modal,
} from 'antd'
import {
  CheckCircleOutlined, CloseCircleOutlined, EditOutlined, PlusOutlined, StopOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getApiErrorMessage } from '../../../../utils/api'
import useIsMobile from '../../../../hooks/useIsMobile'
import { ExportMenu, FilterButton, PageToolbar, ReloadButton, RowActions, StatusTag } from '../../../../components/ui'
import LeaveRequestModal from '../../modals/LeaveRequestModal'
import MaintenanceFilterDrawer from '../../../Maintenance/components/mobile/MaintenanceFilterDrawer'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { LEAVE_STATUS_TAG, LEAVE_TYPE_CONFIG } from './constants'
import '../../../Maintenance/maintenance.css'

const { Text } = Typography

const STATUS_TONE = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'danger', CANCELLED: 'neutral' }
const STATUS_FILTER_OPTIONS = [
  { value: 'PENDING', label: 'Chờ duyệt' },
  { value: 'APPROVED', label: 'Đã duyệt' },
  { value: 'REJECTED', label: 'Từ chối' },
  { value: 'CANCELLED', label: 'Đã hủy' },
]
const TYPE_OPTIONS = Object.entries(LEAVE_TYPE_CONFIG).map(([value, v]) => ({ value, label: `${v.badge} — ${v.label}` }))

/**
 * Đơn nghỉ phép của tháng (đơn có ngày nghỉ giao với tháng). Duyệt → backend tô ô X/S/C vào bảng công;
 * hủy / từ chối đơn đã duyệt → trả ô về N. Ô X đánh trực tiếp trên bảng công tự sinh đơn "Đồng bộ từ bảng công".
 */
const LeaveTab = ({
  employees, year, month, refreshKey = 0, canEdit = true, initialStatus = '', onChanged,
}) => {
  const isMobile = useIsMobile()
  const [leaves, setLeaves] = useState([])
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingLeave, setEditingLeave] = useState(null)
  const [filterStatus, setFilterStatus] = useState(initialStatus || '')
  const [filterType, setFilterType] = useState('')
  const [filterEmployee, setFilterEmployee] = useState(null)
  const [filterOpen, setFilterOpen] = useState(false)

  useEffect(() => { if (initialStatus) setFilterStatus(initialStatus) }, [initialStatus])

  const monthPad = String(month).padStart(2, '0')
  const monthLabel = `${monthPad}/${year}`
  const activeFilterCount = [filterStatus, filterType, filterEmployee].filter(Boolean).length

  const fetchLeaves = useCallback(async () => {
    setLoading(true)
    try {
      const params = { year, month }
      if (filterStatus) params.status = filterStatus
      const res = await api.get('/hr/leave-requests/', { params })
      setLeaves(res.data?.results || res.data || [])
    } catch {
      message.error('Không tải được danh sách nghỉ phép')
    } finally {
      setLoading(false)
    }
  }, [year, month, filterStatus])

  useEffect(() => { fetchLeaves() }, [fetchLeaves, refreshKey])

  const afterChange = (msg) => {
    message.success(msg)
    fetchLeaves()
    onChanged?.()
  }

  const runAction = async (request, okMsg, failMsg) => {
    try {
      await request()
      afterChange(okMsg)
    } catch (err) {
      message.error(getApiErrorMessage(err, failMsg))
    }
  }

  const handleApprove = (r) => runAction(
    () => api.post(`/hr/leave-requests/${r.id}/approve/`), 'Đã duyệt — bảng công đã cập nhật', 'Lỗi duyệt đơn',
  )
  const handleCancel = (r) => runAction(
    () => api.post(`/hr/leave-requests/${r.id}/cancel/`), 'Đã hủy đơn — ô công trả về N', 'Không hủy được đơn',
  )
  const handleReject = (r) => {
    let reason = ''
    Modal.confirm({
      title: `Từ chối đơn của ${r.employee_name}?`,
      content: <Input.TextArea rows={2} placeholder="Lý do (tùy chọn)" onChange={(e) => { reason = e.target.value }} />,
      okText: 'Từ chối',
      okButtonProps: { danger: true },
      cancelText: 'Hủy',
      onOk: () => runAction(
        () => api.post(`/hr/leave-requests/${r.id}/reject/`, { reason: reason || 'Từ chối' }),
        'Đã từ chối đơn', 'Lỗi từ chối đơn',
      ),
    })
  }

  const closeModal = () => {
    setModalOpen(false)
    setEditingLeave(null)
  }

  const handleSubmit = async (data) => {
    try {
      if (editingLeave?.id) {
        await api.patch(`/hr/leave-requests/${editingLeave.id}/`, data)
      } else {
        await api.post('/hr/leave-requests/', data)
      }
      closeModal()
      afterChange(editingLeave ? 'Đã cập nhật đơn nghỉ phép' : 'Đã tạo đơn nghỉ phép')
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không lưu được đơn nghỉ phép'))
    }
  }

  const employeeOptions = useMemo(() => {
    const map = new Map()
    leaves.forEach((l) => { if (!map.has(l.employee)) map.set(l.employee, l.employee_name) })
    return [...map.entries()].map(([value, label]) => ({ value, label }))
      .sort((a, b) => String(a.label).localeCompare(String(b.label), 'vi'))
  }, [leaves])

  const filteredLeaves = leaves
    .filter((l) => (!filterType || l.leave_type === filterType) && (!filterEmployee || l.employee === filterEmployee))
    .sort((a, b) => (a.start_date || '').localeCompare(b.start_date || ''))

  // ─── Export Excel ───────────────────────────────────────────────────────────
  const handleExportLeaveExcel = async () => {
    try {
      const XLSX = (await import('xlsx-js-style')).default
      const headers = ['STT', 'Nhân viên', 'Loại nghỉ', 'Ký hiệu', 'Từ ngày', 'Đến ngày', 'Số ngày', 'Lý do', 'Trạng thái']

      const rows = filteredLeaves.map((l, i) => {
        const cfg    = LEAVE_TYPE_CONFIG[l.leave_type] || {}
        const status = LEAVE_STATUS_TAG[l.status]?.label || l.status
        return [
          i + 1,
          l.employee_name || '',
          cfg.label || l.leave_type_display || '',
          cfg.badge || '',
          l.start_date ? dayjs(l.start_date).format('DD/MM/YYYY') : '',
          l.end_date   ? dayjs(l.end_date).format('DD/MM/YYYY')   : '',
          l.duration_days ?? '',
          l.reason || '',
          status,
        ]
      })

      const aoa = [
        [`DANH SÁCH NGHỈ PHÉP THÁNG ${monthLabel}`],
        headers,
        ...rows,
      ]

      const ws = XLSX.utils.aoa_to_sheet(aoa)
      ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }]
      ws['!cols'] = [
        { wch: 5 }, { wch: 22 }, { wch: 18 }, { wch: 8 },
        { wch: 13 }, { wch: 13 }, { wch: 9 }, { wch: 30 }, { wch: 12 },
      ]

      const titleCell = ws['A1']
      if (titleCell) titleCell.s = { font: { bold: true, sz: 13 }, alignment: { horizontal: 'center' } }

      const BADGE_COLOR = { S: 'D46B08', C: 'D46B08', X: 'CF1322' }
      const STATUS_COLOR = { 'Đã duyệt': '389E0D', 'Chờ duyệt': 'D48806', 'Từ chối': 'CF1322', 'Đã hủy': '888888' }

      headers.forEach((_, ci) => {
        const addr = XLSX.utils.encode_cell({ r: 1, c: ci })
        if (!ws[addr]) ws[addr] = { v: headers[ci] }
        ws[addr].s = {
          font: { bold: true, sz: 9, color: { rgb: 'FFFFFF' } },
          fill: { fgColor: { rgb: '1677FF' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: { top: { style: 'thin', color: { rgb: 'AAAAAA' } }, bottom: { style: 'thin', color: { rgb: 'AAAAAA' } }, left: { style: 'thin', color: { rgb: 'AAAAAA' } }, right: { style: 'thin', color: { rgb: 'AAAAAA' } } },
        }
      })

      rows.forEach((row, ri) => {
        row.forEach((_, ci) => {
          const addr = XLSX.utils.encode_cell({ r: ri + 2, c: ci })
          if (!ws[addr]) return
          const isEven = ri % 2 === 1
          const val    = ws[addr].v
          let fontColor = '000000'
          if (ci === 3) fontColor = BADGE_COLOR[val] || '000000'
          if (ci === 8) fontColor = STATUS_COLOR[val] || '000000'
          ws[addr].s = {
            font: { sz: 9, bold: ci === 3, color: { rgb: fontColor } },
            fill: { fgColor: { rgb: isEven ? 'F5F5F5' : 'FFFFFF' } },
            alignment: { horizontal: ci === 0 || ci === 3 || ci === 6 ? 'center' : 'left', vertical: 'center' },
            border: { top: { style: 'thin', color: { rgb: 'E0E0E0' } }, bottom: { style: 'thin', color: { rgb: 'E0E0E0' } }, left: { style: 'thin', color: { rgb: 'E0E0E0' } }, right: { style: 'thin', color: { rgb: 'E0E0E0' } } },
          }
        })
      })

      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, `NghiPhep_T${month}-${year}`)
      XLSX.writeFile(wb, `DanhSachNghiPhep_T${monthPad}_${year}.xlsx`)
    } catch { message.error('Xuất Excel thất bại') }
  }

  // ─── Export PDF ─────────────────────────────────────────────────────────────
  const handleExportLeavePDF = () => {
    const bodyRows = filteredLeaves.map((l, i) => {
      const cfg    = LEAVE_TYPE_CONFIG[l.leave_type] || {}
      const badge  = cfg.badge || ''
      const color  = cfg.color || 'var(--c-tx-333333)'
      const bg     = cfg.bg    || 'var(--app-surface)'
      const status = LEAVE_STATUS_TAG[l.status] || { color: '#888', label: l.status }
      const rowBg  = i % 2 === 1 ? 'var(--app-fill)' : 'var(--app-surface)'
      return `<tr>
        <td style="text-align:center;background:${rowBg}">${i + 1}</td>
        <td style="font-weight:600;background:${rowBg}">${l.employee_name || ''}</td>
        <td style="background:${bg};color:${color};font-weight:600">${cfg.label || l.leave_type_display || ''}</td>
        <td style="text-align:center;background:${bg};color:${color};font-weight:700;font-size:13px">${badge}</td>
        <td style="text-align:center;background:${rowBg}">${l.start_date ? dayjs(l.start_date).format('DD/MM/YYYY') : ''}</td>
        <td style="text-align:center;background:${rowBg}">${l.end_date ? dayjs(l.end_date).format('DD/MM/YYYY') : ''}</td>
        <td style="text-align:center;font-weight:700;background:${rowBg}">${l.duration_days ?? ''}</td>
        <td style="background:${rowBg};color:#444">${l.reason || '-'}</td>
        <td style="text-align:center;font-weight:600;color:${status.color === 'success' ? '#389e0d' : status.color === 'gold' ? '#d48806' : status.color === 'error' ? '#cf1322' : '#888'};background:${rowBg}">${status.label}</td>
      </tr>`
    }).join('')

    const legendHtml = Object.entries(LEAVE_TYPE_CONFIG).map(([, v]) =>
      `<span><b style="color:${v.color}">${v.badge}</b> ${v.label}</span>`
    ).join('')

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>Danh sách nghỉ phép tháng ${monthLabel}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; font-size: 9px; margin: 0; padding: 8px; }
    h2 { text-align: center; font-size: 13px; margin: 0 0 3px; text-transform: uppercase; letter-spacing: 1px; }
    p.sub { text-align: center; color: #666; margin: 0 0 6px; font-size: 9px; }
    table { border-collapse: collapse; width: 100%; }
    th { color: #fff; background: #1677ff; padding: 4px 3px; text-align: center; border: 1px solid #aaa; font-size: 9px; }
    td { border: 1px solid #ddd; padding: 2px 4px; font-size: 9px; }
    .legend { display: flex; gap: 12px; margin-bottom: 6px; font-size: 9px; flex-wrap: wrap; }
    .legend span { display: inline-flex; align-items: center; gap: 3px; }
    @page { size: A4 landscape; margin: 10mm; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <h2>Danh sách nghỉ phép tháng ${monthLabel}</h2>
  <p class="sub">Tổng: ${filteredLeaves.length} đơn${filterType ? ` — Loại: ${LEAVE_TYPE_CONFIG[filterType]?.label || filterType}` : ''}</p>
  <div class="legend">${legendHtml}</div>
  <table>
    <thead>
      <tr>
        <th style="width:30px">STT</th>
        <th style="width:130px">Nhân viên</th>
        <th style="width:110px">Loại nghỉ</th>
        <th style="width:35px">Ký hiệu</th>
        <th style="width:80px">Từ ngày</th>
        <th style="width:80px">Đến ngày</th>
        <th style="width:55px">Số ngày</th>
        <th>Lý do</th>
        <th style="width:75px">Trạng thái</th>
      </tr>
    </thead>
    <tbody>${bodyRows}</tbody>
  </table>
  <script>window.onload = () => window.print()</script>
</body>
</html>`

    const win = window.open('', '_blank')
    if (!win) { message.warning('Trình duyệt đã chặn cửa sổ mới. Vui lòng cho phép popup.'); return }
    win.document.write(html)
    win.document.close()
  }

  const rowActions = (r) => [
    {
      key: 'approve', label: 'Duyệt', icon: <CheckCircleOutlined />, tone: 'success',
      onClick: () => handleApprove(r), hidden: !canEdit || r.status !== 'PENDING',
    },
    {
      key: 'reject', label: 'Từ chối', icon: <CloseCircleOutlined />, tone: 'warning',
      onClick: () => handleReject(r), hidden: !canEdit || r.status !== 'PENDING',
    },
    {
      key: 'edit', label: 'Sửa', icon: <EditOutlined />,
      onClick: () => { setEditingLeave(r); setModalOpen(true) },
      hidden: !canEdit || !['PENDING', 'APPROVED'].includes(r.status),
    },
    {
      key: 'cancel', label: 'Hủy đơn', icon: <StopOutlined />, danger: true,
      confirm: 'Hủy đơn nghỉ đã duyệt?', description: 'Các ô nghỉ của đơn trên bảng công trả về N.',
      onClick: () => handleCancel(r), hidden: !canEdit || r.status !== 'APPROVED',
    },
  ]

  const typeTag = (type, r) => {
    const cfg = LEAVE_TYPE_CONFIG[type]
    if (!cfg) return <Tag>{r.leave_type_display || type}</Tag>
    return (
      <Tag bordered={false} style={{ color: cfg.color, background: cfg.bg, fontWeight: 600 }}>
        <b style={{ marginRight: 4 }}>{cfg.badge}</b>{cfg.label}
      </Tag>
    )
  }
  const statusTag = (s) => <StatusTag tone={STATUS_TONE[s] || 'neutral'}>{LEAVE_STATUS_TAG[s]?.label || s}</StatusTag>

  const columns = [
    { title: 'Nhân viên', key: 'emp', width: 180, render: (_, r) => <b>{r.employee_name}</b> },
    { title: 'Loại nghỉ', dataIndex: 'leave_type', key: 'type', width: 170, render: typeTag },
    {
      title: 'Thời gian', key: 'range', width: 200,
      sorter: (a, b) => (a.start_date || '').localeCompare(b.start_date || ''),
      render: (_, r) => (r.start_date === r.end_date
        ? dayjs(r.start_date).format('DD/MM/YYYY')
        : `${dayjs(r.start_date).format('DD/MM')} → ${dayjs(r.end_date).format('DD/MM/YYYY')}`),
    },
    { title: 'Số ngày', dataIndex: 'duration_days', key: 'days', width: 80, align: 'center', render: (d) => <b>{d}</b> },
    {
      title: 'Lý do', dataIndex: 'reason', key: 'reason', ellipsis: true,
      render: (t, r) => (
        <span>
          {t || <Text type="secondary">—</Text>}
          {r.source === 'TIMESHEET_SYNC' && <Text type="secondary"> · từ bảng công</Text>}
          {r.status === 'REJECTED' && r.rejected_reason && <Text type="danger"> · {r.rejected_reason}</Text>}
        </span>
      ),
    },
    { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 110, render: statusTag },
    { title: '', key: 'actions', width: 120, fixed: 'right', render: (_, r) => <RowActions actions={rowActions(r)} /> },
  ]

  const statusSelect = (
    <Select
      placeholder="Trạng thái"
      allowClear
      style={{ width: isMobile ? '100%' : 140 }}
      value={filterStatus || undefined}
      onChange={(v) => setFilterStatus(v || '')}
      options={STATUS_FILTER_OPTIONS}
    />
  )
  const typeSelect = (
    <Select
      placeholder="Loại nghỉ"
      allowClear
      style={{ width: isMobile ? '100%' : 170 }}
      value={filterType || undefined}
      onChange={(v) => setFilterType(v || '')}
      options={TYPE_OPTIONS}
    />
  )
  const employeeSelect = (
    <Select
      placeholder="Nhân viên"
      allowClear
      showSearch
      optionFilterProp="label"
      style={{ width: isMobile ? '100%' : 190 }}
      value={filterEmployee}
      onChange={(v) => setFilterEmployee(v ?? null)}
      options={employeeOptions}
    />
  )
  const exportItems = [
    { key: 'excel', label: 'Excel (.xlsx)', onClick: handleExportLeaveExcel },
    { key: 'pdf', label: 'In / PDF', onClick: handleExportLeavePDF },
  ]
  const createButton = canEdit && (
    <Button type="primary" icon={<PlusOutlined />} onClick={() => { setEditingLeave(null); setModalOpen(true) }}>
      {isMobile ? null : 'Tạo đơn nghỉ phép'}
    </Button>
  )

  const modal = (
    <LeaveRequestModal
      open={modalOpen}
      employees={employees}
      initialRecord={editingLeave}
      onConfirm={handleSubmit}
      onCancel={closeModal}
    />
  )

  if (isMobile) {
    return (
      <>
        <PageToolbar
          left={createButton}
          right={(
            <>
              <FilterButton iconOnly count={activeFilterCount} onClick={() => setFilterOpen(true)} />
              <ReloadButton onClick={fetchLeaves} loading={loading} />
              <ExportMenu iconOnly items={exportItems} />
            </>
          )}
        />
        <MaintenanceFilterDrawer
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          activeCount={activeFilterCount}
          onClear={() => { setFilterStatus(''); setFilterType(''); setFilterEmployee(null) }}
        >
          <div className="mnt-m-filter-field"><label>Trạng thái</label>{statusSelect}</div>
          <div className="mnt-m-filter-field"><label>Loại nghỉ</label>{typeSelect}</div>
          <div className="mnt-m-filter-field"><label>Nhân viên</label>{employeeSelect}</div>
        </MaintenanceFilterDrawer>
        {filteredLeaves.length === 0 ? (
          <Empty description={loading ? 'Đang tải…' : 'Không có đơn nghỉ phép'} image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <div className="mnt-m-card-list">
            {filteredLeaves.map((r) => (
              <MaintenanceMobileCard key={r.id} actions={<RowActions actions={rowActions(r)} max={4} />}>
                <div className="mnt-m-card-header">
                  <span className="mnt-m-card-title">{r.employee_name || '—'}</span>
                  {statusTag(r.status)}
                </div>
                <div className="mnt-m-card-subtitle">
                  {typeTag(r.leave_type, r)}
                  {r.duration_days != null ? ` ${r.duration_days} ngày` : ''}
                </div>
                <div className="mnt-m-card-meta">
                  <span>
                    {dayjs(r.start_date).format('DD/MM/YYYY')}
                    {r.end_date !== r.start_date ? ` → ${dayjs(r.end_date).format('DD/MM/YYYY')}` : ''}
                  </span>
                  {r.reason ? <span>{r.reason}</span> : null}
                </div>
              </MaintenanceMobileCard>
            ))}
          </div>
        )}
        {modal}
      </>
    )
  }

  return (
    <>
      <PageToolbar
        left={(
          <>
            {createButton}
            {statusSelect}
            {typeSelect}
            {employeeSelect}
          </>
        )}
        right={(
          <>
            <ReloadButton onClick={fetchLeaves} loading={loading} />
            <ExportMenu items={exportItems} />
          </>
        )}
      />
      <Table
        rowKey="id"
        dataSource={filteredLeaves}
        columns={columns}
        loading={loading}
        size="small"
        scroll={{ x: 1000 }}
        pagination={{ pageSize: 20, showTotal: (t) => `${t} đơn`, hideOnSinglePage: true }}
      />
      {modal}
    </>
  )
}

export default LeaveTab
