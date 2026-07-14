import { useState, useEffect, useCallback } from 'react'
import {
  Table, Button, Select, Space, Tag, Tooltip, Popconfirm, message,
  Typography, Row, Col, Statistic,
} from 'antd'
import {
  PlusOutlined, CheckCircleOutlined, CloseCircleOutlined,
  EditOutlined, FileExcelOutlined, FilePdfOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../../utils/api'
import LeaveRequestModal from '../../modals/LeaveRequestModal'
import { LEAVE_STATUS_TAG, LEAVE_TYPE_CONFIG } from './constants'

const { Text } = Typography
const { Option } = Select

const LeaveTab = ({ employees, year, month, refreshKey = 0 }) => {
  const [leaves, setLeaves]             = useState([])
  const [loading, setLoading]           = useState(false)
  const [modalOpen, setModalOpen]       = useState(false)
  const [editingLeave, setEditingLeave] = useState(null)
  const [filterStatus, setFilterStatus] = useState('')
  const [filterType, setFilterType]     = useState('')

  const monthPad   = String(month).padStart(2, '0')
  const monthLabel = `${monthPad}/${year}`

  const fetchLeaves = useCallback(async () => {
    setLoading(true)
    try {
      const params = { year, month }
      if (filterStatus) params.status = filterStatus
      const res = await api.get('/hr/leave-requests/', { params })
      setLeaves(res.data?.results || res.data || [])
    } catch { message.error('Không tải được danh sách nghỉ phép') }
    finally { setLoading(false) }
  }, [year, month, filterStatus])

  useEffect(() => { fetchLeaves() }, [fetchLeaves, refreshKey])

  const handleApprove = async (id) => {
    try {
      await api.post(`/hr/leave-requests/${id}/approve/`)
      message.success('Đã duyệt đơn nghỉ phép')
      fetchLeaves()
    } catch (err) { message.error(err?.response?.data?.detail || 'Lỗi duyệt đơn') }
  }

  const handleReject = async (id) => {
    try {
      await api.post(`/hr/leave-requests/${id}/reject/`, { reason: 'Từ chối' })
      message.success('Đã từ chối đơn')
      fetchLeaves()
    } catch (err) { message.error(err?.response?.data?.detail || 'Lỗi') }
  }

  const openCreateModal = () => {
    setEditingLeave(null)
    setModalOpen(true)
  }

  const openEditModal = (record) => {
    setEditingLeave(record)
    setModalOpen(true)
  }

  const closeModal = () => {
    setModalOpen(false)
    setEditingLeave(null)
  }

  const handleCreate = async (data) => {
    try {
      await api.post('/hr/leave-requests/', data)
      message.success('Đã tạo đơn nghỉ phép')
      closeModal()
      fetchLeaves()
    } catch (err) { message.error(err?.response?.data?.detail || 'Không thể tạo đơn') }
  }

  const handleUpdate = async (data) => {
    if (!editingLeave?.id) return
    try {
      await api.patch(`/hr/leave-requests/${editingLeave.id}/`, data)
      message.success('Đã cập nhật đơn nghỉ phép')
      closeModal()
      fetchLeaves()
    } catch (err) {
      message.error(err?.response?.data?.detail || Object.values(err?.response?.data || {})?.[0] || 'Không thể cập nhật đơn')
    }
  }

  const filteredLeaves = (filterType
    ? leaves.filter(l => l.leave_type === filterType)
    : leaves
  ).slice().sort((a, b) => {
    const da = a.start_date || ''
    const db = b.start_date || ''
    return da.localeCompare(db)
  })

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
      const color  = cfg.color || '#333'
      const bg     = cfg.bg    || '#fff'
      const status = LEAVE_STATUS_TAG[l.status] || { color: '#888', label: l.status }
      const rowBg  = i % 2 === 1 ? '#f5f5f5' : '#fff'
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

  const columns = [
    { title: 'STT', key: 'stt', width: 52, align: 'center', render: (_, __, i) => i + 1 },
    {
      title: 'Nhân viên', key: 'emp', width: 180,
      render: (_, r) => <div style={{ fontWeight: 600 }}>{r.employee_name}</div>,
    },
    {
      title: 'Loại nghỉ', dataIndex: 'leave_type', key: 'type', width: 160,
      render: (type, r) => {
        const cfg = LEAVE_TYPE_CONFIG[type]
        if (!cfg) return <Tag>{r.leave_type_display || type}</Tag>
        return (
          <Tag
            style={{
              color: cfg.color,
              background: cfg.bg,
              borderColor: cfg.border,
              fontWeight: 600,
            }}
          >
            <span style={{ marginRight: 4, fontWeight: 700 }}>{cfg.badge}</span>
            {cfg.label}
          </Tag>
        )
      },
    },
    {
      title: 'Từ ngày', dataIndex: 'start_date', key: 'start', width: 110,
      defaultSortOrder: 'ascend',
      sorter: (a, b) => (a.start_date || '').localeCompare(b.start_date || ''),
      render: d => dayjs(d).format('DD/MM/YYYY'),
    },
    {
      title: 'Đến ngày', dataIndex: 'end_date', key: 'end', width: 110,
      render: d => dayjs(d).format('DD/MM/YYYY'),
    },
    {
      title: 'Số ngày', dataIndex: 'duration_days', key: 'days', width: 80, align: 'center',
      render: d => <b>{d}</b>,
    },
    {
      title: 'Lý do', dataIndex: 'reason', key: 'reason',
      render: t => <Text ellipsis style={{ maxWidth: 200 }}>{t || '-'}</Text>,
    },
    {
      title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 110,
      render: s => {
        const cfg = LEAVE_STATUS_TAG[s] || { color: 'default', label: s }
        return <Tag color={cfg.color}>{cfg.label}</Tag>
      },
    },
    {
      title: 'Thao tác', key: 'actions', width: 150, fixed: 'right',
      render: (_, r) => (
        <Space size={4}>
          {(r.status === 'PENDING' || r.status === 'APPROVED') && (
            <Tooltip title="Sửa">
              <Button type="link" icon={<EditOutlined />} onClick={() => openEditModal(r)} size="small" />
            </Tooltip>
          )}
          {r.status === 'PENDING' && (
            <>
              <Tooltip title="Duyệt"><Button type="link" icon={<CheckCircleOutlined />} style={{ color: '#52c41a' }} onClick={() => handleApprove(r.id)} size="small" /></Tooltip>
              <Tooltip title="Từ chối">
                <Popconfirm title="Từ chối đơn này?" onConfirm={() => handleReject(r.id)} okText="Từ chối" okButtonProps={{ danger: true }}>
                  <Button type="link" danger icon={<CloseCircleOutlined />} size="small" />
                </Popconfirm>
              </Tooltip>
            </>
          )}
        </Space>
      ),
    },
  ]

  const stats = {
    pending:  leaves.filter(l => l.status === 'PENDING').length,
    approved: leaves.filter(l => l.status === 'APPROVED').length,
    total:    leaves.length,
    halfDay:  leaves.filter(l => l.leave_type === 'MORNING' || l.leave_type === 'AFTERNOON').length,
  }

  return (
    <>
      <Row gutter={12} style={{ marginBottom: 12 }}>
        <Col><Statistic title="Tổng đơn" value={stats.total} /></Col>
        <Col><Statistic title="Chờ duyệt" value={stats.pending} valueStyle={{ color: '#faad14' }} /></Col>
        <Col><Statistic title="Đã duyệt" value={stats.approved} valueStyle={{ color: '#52c41a' }} /></Col>
        <Col><Statistic title="Nghỉ nửa buổi (S/C)" value={stats.halfDay} valueStyle={{ color: '#fa8c16' }} /></Col>
      </Row>

      {/* Legend */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
        {Object.entries(LEAVE_TYPE_CONFIG).map(([k, v]) => (
          <Tag key={k} style={{ color: v.color, background: v.bg, borderColor: v.border, fontWeight: 600, cursor: 'pointer' }}
            onClick={() => setFilterType(filterType === k ? '' : k)}>
            <b style={{ marginRight: 3 }}>{v.badge}</b>{v.label}
            {filterType === k && ' ✓'}
          </Tag>
        ))}
        {filterType && (
          <Button size="small" type="link" onClick={() => setFilterType('')}>Xóa lọc loại</Button>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <Select placeholder="Trạng thái" allowClear style={{ width: 140 }} value={filterStatus || undefined} onChange={v => setFilterStatus(v || '')}>
          <Option value="PENDING">Chờ duyệt</Option>
          <Option value="APPROVED">Đã duyệt</Option>
          <Option value="REJECTED">Từ chối</Option>
        </Select>
        <div style={{ flex: 1 }} />
        <Button icon={<FileExcelOutlined />} onClick={handleExportLeaveExcel} style={{ color: '#389e0d', borderColor: '#389e0d' }}>
          Excel
        </Button>
        <Button icon={<FilePdfOutlined />} onClick={handleExportLeavePDF} style={{ color: '#cf1322', borderColor: '#cf1322' }}>
          PDF
        </Button>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreateModal}>
          Tạo đơn nghỉ phép
        </Button>
      </div>

      <Table
        rowKey="id"
        dataSource={filteredLeaves}
        columns={columns}
        loading={loading}
        size="small"
        scroll={{ x: 950 }}
        pagination={{ pageSize: 20, showTotal: t => `${t} đơn` }}
        rowClassName={(r) => {
          if (r.leave_type === 'MORNING')   return 'leave-row-morning'
          if (r.leave_type === 'AFTERNOON') return 'leave-row-afternoon'
          if (r.leave_type === 'MULTI_DAY') return 'leave-row-multiday'
          return ''
        }}
      />

      <style>{`
        .leave-row-morning   td { background: #fffbe6 !important; }
        .leave-row-afternoon td { background: #fff7e6 !important; }
        .leave-row-multiday  td { background: #fff1f0 !important; }
      `}</style>

      <LeaveRequestModal
        open={modalOpen}
        employees={employees}
        initialRecord={editingLeave}
        onConfirm={editingLeave ? handleUpdate : handleCreate}
        onCancel={closeModal}
      />
    </>
  )
}

export default LeaveTab
