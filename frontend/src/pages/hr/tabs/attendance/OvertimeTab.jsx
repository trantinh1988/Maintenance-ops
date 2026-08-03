import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import {
  Table, Button, Space, Tag, message, Row, Col, Statistic, Card, Empty, Tooltip,
  Modal, Form, TimePicker, InputNumber, Input, Alert,
} from 'antd'
import {
  SyncOutlined, ClockCircleOutlined, UnorderedListOutlined, CalendarOutlined,
  EditOutlined, LockOutlined, UnlockOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../../utils/api'
import useIsMobile from '../../../../hooks/useIsMobile'
import ExportMenuButton from '../../../Maintenance/components/ExportMenuButton'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { OT_WORK_TYPE_COLOR } from './constants'
import { formatOtPeriod, formatOtBreak } from './helpers'
import '../../../Maintenance/maintenance.css'

const OtStatCard = ({ value, label, color, icon, suffix }) => (
  <Card
    size="small"
    style={{
      textAlign: 'center',
      borderTop: `4px solid ${color}`,
      borderRadius: 12,
      background: `linear-gradient(135deg, ${color}12 0%, #fff 100%)`,
      boxShadow: '0 2px 8px rgba(0,0,0,0.07)',
    }}
    styles={{ body: { padding: '12px 16px' } }}
  >
    <Statistic
      value={value}
      suffix={suffix}
      prefix={icon}
      valueStyle={{ color, fontWeight: 800, fontSize: 22 }}
    />
    <div style={{ color: '#888', fontSize: 12, marginTop: 2 }}>{label}</div>
  </Card>
)

const parseTime = (value) => {
  if (!value) return null
  const s = String(value).slice(0, 5)
  const d = dayjs(s, 'HH:mm', true)
  return d.isValid() ? d : null
}

const previewManualOt = (range, breakMinutes) => {
  const [from, to] = range || []
  if (!from || !to) return null
  let startM = from.hour() * 60 + from.minute()
  let endM = to.hour() * 60 + to.minute()
  if (endM < startM) endM += 24 * 60
  const grossM = Math.max(endM - startM, 0)
  if (grossM <= 0) return null
  const breakM = Math.max(0, Math.min(parseInt(breakMinutes, 10) || 0, grossM))
  return {
    grossHours: Math.round((grossM / 60) * 100) / 100,
    breakMinutes: breakM,
    otHours: Math.round(((grossM - breakM) / 60) * 100) / 100,
  }
}

const OvertimeTab = ({ year, month }) => {
  const isMobile = useIsMobile()
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm()
  const autoSyncedRef = useRef({})
  const monthPad = String(month).padStart(2, '0')
  const monthLabel = `${monthPad}/${year}`

  const watchRange = Form.useWatch('overtimeTimeRange', form)
  const watchBreak = Form.useWatch('breakMinutes', form)
  const preview = useMemo(
    () => previewManualOt(watchRange, watchBreak),
    [watchRange, watchBreak],
  )

  const fetch = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/hr/overtime/', { params: { year, month } })
      setRecords(res.data?.results || res.data || [])
    } catch { message.error('Không tải được danh sách OT') }
    finally { setLoading(false) }
  }, [year, month])

  const handleSync = useCallback(async ({ silent = false } = {}) => {
    setSyncing(true)
    try {
      const res = await api.post('/hr/overtime/sync/', { year, month })
      const total = res.data?.total
        ?? (
          (res.data?.incidents || 0)
          + (res.data?.personnel_tasks || 0)
          + (res.data?.construction_works || 0)
          + (res.data?.repairs || 0)
          + (res.data?.project_tasks || 0)
        )
      if (!silent) {
        message.success(`Đồng bộ OT hoàn tất: ${total} bản ghi (bản ghi đã khóa chỉnh tay được giữ nguyên)`)
      }
      await fetch()
      return total
    } catch {
      if (!silent) message.error('Lỗi đồng bộ OT')
      else message.error('Không đồng bộ được OT từ Lịch công tác')
    } finally {
      setSyncing(false)
    }
  }, [year, month, fetch])

  // Tự đồng bộ khi mở tab / đổi tháng để khớp Lịch công tác
  useEffect(() => {
    const key = `${year}-${month}`
    if (autoSyncedRef.current[key]) {
      fetch()
      return
    }
    autoSyncedRef.current[key] = true
    handleSync({ silent: true })
  }, [year, month, fetch, handleSync])

  const totalOT = records.reduce((s, r) => s + parseFloat(r.ot_hours || 0), 0)
  const sundayCount = records.filter(r => r.is_sunday).length
  const lockedCount = records.filter(r => r.manual_override).length

  const openEdit = (record) => {
    setEditing(record)
    form.setFieldsValue({
      overtimeTimeRange: [
        parseTime(record.ot_start_time) || dayjs('08:00', 'HH:mm'),
        parseTime(record.ot_end_time) || dayjs('17:00', 'HH:mm'),
      ],
      breakMinutes: parseInt(record.break_minutes, 10) || 0,
      note: record.note || '',
    })
    setEditOpen(true)
  }

  const closeEdit = () => {
    setEditOpen(false)
    setEditing(null)
    form.resetFields()
  }

  const handleSaveEdit = async () => {
    if (!editing) return
    try {
      const values = await form.validateFields()
      const [from, to] = values.overtimeTimeRange || []
      setSaving(true)
      const res = await api.patch(`/hr/overtime/${editing.id}/`, {
        ot_start_time: from.format('HH:mm:ss'),
        ot_end_time: to.format('HH:mm:ss'),
        break_minutes: parseInt(values.breakMinutes, 10) || 0,
        note: values.note || '',
      })
      const updated = res.data
      setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
      message.success('Đã cập nhật OT và khóa chống đồng bộ ghi đè')
      closeEdit()
    } catch (e) {
      if (e?.errorFields) return
      const detail = e?.response?.data
      const msg = detail?.detail
        || detail?.ot_start_time?.[0]
        || detail?.ot_end_time?.[0]
        || detail?.break_minutes?.[0]
        || 'Không lưu được OT'
      message.error(msg)
    } finally {
      setSaving(false)
    }
  }

  const handleUnlock = async (record) => {
    Modal.confirm({
      title: 'Bỏ khóa chỉnh tay?',
      content: 'Bản ghi sẽ lấy lại khoản ngoài giờ từ Lịch công tác khi đồng bộ.',
      okText: 'Bỏ khóa & đồng bộ',
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          const res = await api.post(`/hr/overtime/${record.id}/unlock/`)
          const updated = res.data?.record
          if (updated) {
            setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
          } else {
            await fetch()
          }
          message.success('Đã bỏ khóa và đồng bộ lại từ Lịch công tác')
          if (editing?.id === record.id) closeEdit()
        } catch {
          message.error('Không bỏ khóa được bản ghi OT')
        }
      },
    })
  }

  const handleExportExcel = async () => {
    try {
      const XLSX = (await import('xlsx-js-style')).default
      const headers = [
        'STT', 'Nhân viên', 'Ngày', 'Nguồn', 'Công trình',
        'Khoản ngoài giờ', 'Nghỉ', 'Số giờ OT', 'Khóa', 'Ghi chú',
      ]
      const rows = records.map((r, i) => [
        i + 1,
        r.employee_name || '',
        r.work_date ? dayjs(r.work_date).format('DD/MM/YYYY') : '',
        r.work_type_display || r.source_type_display || '',
        r.building_name || '',
        formatOtPeriod(r),
        formatOtBreak(r),
        parseFloat(r.ot_hours || 0).toFixed(1),
        r.manual_override ? 'Có' : '',
        r.note || '',
      ])
      const aoa = [
        [`DANH SÁCH NGOÀI GIỜ (OT) THÁNG ${monthLabel}`],
        [`Tổng: ${records.length} bản ghi — ${totalOT.toFixed(1)} giờ OT — ${sundayCount} ngày CN — ${lockedCount} đã khóa`],
        headers,
        ...rows,
      ]
      const ws = XLSX.utils.aoa_to_sheet(aoa)
      ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: headers.length - 1 } },
      ]
      ws['!cols'] = [
        { wch: 5 }, { wch: 22 }, { wch: 12 }, { wch: 12 },
        { wch: 28 }, { wch: 14 }, { wch: 8 }, { wch: 10 }, { wch: 8 }, { wch: 36 },
      ]
      if (ws['A1']) {
        ws['A1'].s = { font: { bold: true, sz: 13 }, alignment: { horizontal: 'center' } }
      }
      if (ws['A2']) {
        ws['A2'].s = { font: { sz: 9, color: { rgb: '666666' } }, alignment: { horizontal: 'center' } }
      }
      headers.forEach((_, ci) => {
        const addr = XLSX.utils.encode_cell({ r: 2, c: ci })
        if (!ws[addr]) ws[addr] = { v: headers[ci] }
        ws[addr].s = {
          font: { bold: true, sz: 9, color: { rgb: 'FFFFFF' } },
          fill: { fgColor: { rgb: '1677FF' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: {
            top: { style: 'thin', color: { rgb: 'AAAAAA' } },
            bottom: { style: 'thin', color: { rgb: 'AAAAAA' } },
            left: { style: 'thin', color: { rgb: 'AAAAAA' } },
            right: { style: 'thin', color: { rgb: 'AAAAAA' } },
          },
        }
      })
      rows.forEach((row, ri) => {
        row.forEach((_, ci) => {
          const addr = XLSX.utils.encode_cell({ r: ri + 3, c: ci })
          if (!ws[addr]) return
          ws[addr].s = {
            font: { sz: 9, bold: ci === 7, color: { rgb: ci === 7 ? 'CF1322' : '000000' } },
            fill: { fgColor: { rgb: ri % 2 === 1 ? 'F5F5F5' : 'FFFFFF' } },
            alignment: {
              horizontal: [0, 2, 5, 6, 7, 8].includes(ci) ? 'center' : 'left',
              vertical: 'center',
              wrapText: ci === 9,
            },
            border: {
              top: { style: 'thin', color: { rgb: 'E0E0E0' } },
              bottom: { style: 'thin', color: { rgb: 'E0E0E0' } },
              left: { style: 'thin', color: { rgb: 'E0E0E0' } },
              right: { style: 'thin', color: { rgb: 'E0E0E0' } },
            },
          }
        })
      })
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Ngoài giờ OT')
      XLSX.writeFile(wb, `NgoaiGio_OT_T${monthPad}_${year}.xlsx`)
      message.success('Đã xuất Excel')
    } catch (e) {
      console.error(e)
      message.error('Không xuất được Excel')
    }
  }

  const handleExportPDF = () => {
    const escapeHtml = (s) => String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')

    const bodyRows = records.map((r, i) => {
      const rowBg = i % 2 === 1 ? '#f5f5f5' : '#fff'
      const isSun = dayjs(r.work_date).day() === 0
      return `<tr>
        <td style="text-align:center;background:${rowBg}">${i + 1}</td>
        <td style="font-weight:600;background:${rowBg}">${escapeHtml(r.employee_name)}${r.manual_override ? ' 🔒' : ''}</td>
        <td style="text-align:center;background:${rowBg}">${r.work_date ? dayjs(r.work_date).format('DD/MM/YYYY') : ''}${isSun ? ' <b style="color:#cf1322">CN</b>' : ''}</td>
        <td style="text-align:center;background:${rowBg}">${escapeHtml(r.work_type_display || r.source_type_display || '')}</td>
        <td style="background:${rowBg}">${escapeHtml(r.building_name || '-')}</td>
        <td style="text-align:center;background:${rowBg}">${escapeHtml(formatOtPeriod(r))}</td>
        <td style="text-align:center;background:${rowBg}">${escapeHtml(formatOtBreak(r))}</td>
        <td style="text-align:center;font-weight:700;color:#cf1322;background:${rowBg}">${parseFloat(r.ot_hours || 0).toFixed(1)}h</td>
        <td style="background:${rowBg};color:#444">${escapeHtml(r.note || '-')}</td>
      </tr>`
    }).join('')

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>Ngoài giờ OT tháng ${monthLabel}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; font-size: 9px; margin: 0; padding: 8px; }
    h2 { text-align: center; font-size: 13px; margin: 0 0 3px; text-transform: uppercase; letter-spacing: 1px; }
    p.sub { text-align: center; color: #666; margin: 0 0 8px; font-size: 9px; }
    table { border-collapse: collapse; width: 100%; }
    th { color: #fff; background: #1677ff; padding: 5px 4px; text-align: center; border: 1px solid #aaa; font-size: 9px; }
    td { border: 1px solid #ddd; padding: 3px 5px; font-size: 9px; vertical-align: top; }
    @page { size: A4 landscape; margin: 10mm; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <h2>Danh sách ngoài giờ (OT) tháng ${monthLabel}</h2>
  <p class="sub">Tổng: ${records.length} bản ghi — ${totalOT.toFixed(1)} giờ OT — ${sundayCount} ngày Chủ nhật — ${lockedCount} đã khóa chỉnh tay</p>
  <table>
    <thead>
      <tr>
        <th style="width:36px">STT</th>
        <th style="width:140px">Nhân viên</th>
        <th style="width:90px">Ngày</th>
        <th style="width:80px">Nguồn</th>
        <th style="width:160px">Công trình</th>
        <th style="width:100px">Khoản ngoài giờ</th>
        <th style="width:60px">Nghỉ</th>
        <th style="width:70px">Số giờ OT</th>
        <th>Ghi chú</th>
      </tr>
    </thead>
    <tbody>${bodyRows || '<tr><td colspan="9" style="text-align:center;padding:16px;color:#888">Không có dữ liệu</td></tr>'}</tbody>
  </table>
  <script>window.onload = () => window.print()</script>
</body>
</html>`

    const win = window.open('', '_blank')
    if (!win) { message.warning('Trình duyệt đã chặn cửa sổ mới. Vui lòng cho phép popup.'); return }
    win.document.write(html)
    win.document.close()
  }

  const actionButtons = (r) => (
    <Space size={4}>
      <Tooltip title="Chỉnh khoản OT">
        <Button
          type="link"
          size="small"
          icon={<EditOutlined />}
          onClick={() => openEdit(r)}
          aria-label="Sửa OT"
        />
      </Tooltip>
      {r.manual_override ? (
        <Tooltip title="Bỏ khóa — lấy lại từ Lịch công tác">
          <Button
            type="link"
            size="small"
            icon={<UnlockOutlined />}
            onClick={() => handleUnlock(r)}
            aria-label="Bỏ khóa OT"
          />
        </Tooltip>
      ) : null}
    </Space>
  )

  const columns = [
    { title: 'STT', key: 'stt', width: 48, align: 'center', fixed: 'left', render: (_, __, i) => i + 1 },
    {
      title: 'Nhân viên', dataIndex: 'employee_name', key: 'emp', width: 170, fixed: 'left',
      ellipsis: true,
      render: (t, r) => (
        <Space size={4}>
          <b>{t}</b>
          {r.manual_override ? (
            <Tooltip title="Đã chỉnh tay — sync không ghi đè">
              <Tag color="purple" icon={<LockOutlined />} style={{ margin: 0, fontSize: 10, padding: '0 4px' }}>
                Khóa
              </Tag>
            </Tooltip>
          ) : null}
        </Space>
      ),
    },
    {
      title: 'Ngày', dataIndex: 'work_date', key: 'date', width: 110, align: 'center',
      render: d => {
        const wd = dayjs(d).day()
        return (
          <Space size={4}>
            <span>{dayjs(d).format('DD/MM/YYYY')}</span>
            {wd === 0 && <Tag color="error" style={{ fontSize: 10, padding: '0 4px', margin: 0 }}>CN</Tag>}
          </Space>
        )
      },
    },
    {
      title: 'Nguồn', dataIndex: 'work_type_display', key: 'src', width: 100, align: 'center',
      render: (t, r) => (
        <Tag color={OT_WORK_TYPE_COLOR[r.work_type] || 'default'}>
          {t || r.source_type_display || '-'}
        </Tag>
      ),
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building',
      width: 180,
      ellipsis: true,
      render: t => t || '-',
    },
    {
      title: 'Khoản ngoài giờ',
      key: 'period',
      width: 120,
      align: 'center',
      render: (_, r) => formatOtPeriod(r),
    },
    {
      title: 'Nghỉ',
      key: 'break',
      width: 70,
      align: 'center',
      render: (_, r) => formatOtBreak(r),
    },
    {
      title: 'Số giờ OT', dataIndex: 'ot_hours', key: 'hours', width: 90, align: 'right',
      render: h => <b style={{ color: '#ff4d4f' }}>{parseFloat(h || 0).toFixed(1)}h</b>,
    },
    {
      title: 'Ghi chú',
      dataIndex: 'note',
      key: 'note',
      width: 200,
      ellipsis: true,
      render: t => t || '-',
    },
    {
      title: '',
      key: 'actions',
      width: 72,
      align: 'center',
      fixed: 'right',
      render: (_, r) => actionButtons(r),
    },
  ]

  return (
    <>
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={8}>
          <OtStatCard
            value={totalOT.toFixed(1)}
            suffix="giờ"
            label="Tổng giờ OT"
            color="#ff4d4f"
            icon={<ClockCircleOutlined />}
          />
        </Col>
        <Col xs={24} sm={8}>
          <OtStatCard
            value={records.length}
            label="Số lần OT"
            color="#1677ff"
            icon={<UnorderedListOutlined />}
          />
        </Col>
        <Col xs={24} sm={8}>
          <OtStatCard
            value={sundayCount}
            label="OT Chủ Nhật"
            color="#faad14"
            icon={<CalendarOutlined />}
          />
        </Col>
      </Row>

      {isMobile ? (
        <div className="mnt-m-toolbar">
          <div className="mnt-m-toolbar-row">
            <Tooltip title="Đồng bộ từ Lịch công tác">
              <Button
                icon={<SyncOutlined />}
                loading={syncing}
                onClick={() => handleSync()}
                type="primary"
                ghost
                className="mnt-m-btn-icon"
                aria-label="Đồng bộ"
              />
            </Tooltip>
            <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
              <Tooltip title="Làm mới">
                <Button
                  icon={<SyncOutlined />}
                  onClick={fetch}
                  loading={loading}
                  className="mnt-m-btn-icon mnt-m-btn-reload"
                  aria-label="Làm mới"
                />
              </Tooltip>
              <ExportMenuButton
                iconOnly
                onPrint={handleExportPDF}
                onExcel={handleExportExcel}
                onPdf={handleExportPDF}
              />
            </div>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <ExportMenuButton
            onPrint={handleExportPDF}
            onExcel={handleExportExcel}
            onPdf={handleExportPDF}
          />
          <Button icon={<SyncOutlined />} loading={syncing} onClick={() => handleSync()} type="primary" ghost>
            Đồng bộ từ Lịch công tác
          </Button>
          <Button icon={<SyncOutlined />} onClick={fetch} loading={loading}>Làm mới</Button>
        </div>
      )}

      {isMobile ? (
        records.length === 0 ? (
          <Empty description={loading ? 'Đang tải...' : 'Không có dữ liệu OT'} image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <div className="mnt-m-card-list">
            {records.map((r) => {
              const isSun = dayjs(r.work_date).day() === 0
              return (
                <MaintenanceMobileCard
                  key={r.id}
                  borderColor={r.manual_override ? '#722ed1' : (isSun ? '#faad14' : '#1677ff')}
                >
                  <div className="mnt-m-card-header">
                    <span className="mnt-m-card-title">
                      {r.employee_name || '—'}
                      {r.manual_override ? (
                        <Tag color="purple" icon={<LockOutlined />} style={{ marginLeft: 6, fontSize: 10 }}>
                          Khóa
                        </Tag>
                      ) : null}
                    </span>
                    <Space size={4}>
                      <Tag color="error" style={{ margin: 0 }}>
                        {parseFloat(r.ot_hours || 0).toFixed(1)}h
                      </Tag>
                      {actionButtons(r)}
                    </Space>
                  </div>
                  <div className="mnt-m-card-subtitle">
                    <Tag color={OT_WORK_TYPE_COLOR[r.work_type] || 'default'} style={{ margin: 0 }}>
                      {r.work_type_display || r.source_type_display || '—'}
                    </Tag>
                    {' '}
                    {r.building_name || '—'}
                  </div>
                  <div className="mnt-m-card-meta">
                    <span>
                      {r.work_date ? dayjs(r.work_date).format('DD/MM/YYYY') : '—'}
                      {isSun ? ' · CN' : ''}
                    </span>
                    <span>{formatOtPeriod(r)}{formatOtBreak(r) !== '-' ? ` · Nghỉ ${formatOtBreak(r)}` : ''}</span>
                    {r.note ? <span>{r.note}</span> : null}
                  </div>
                </MaintenanceMobileCard>
              )
            })}
          </div>
        )
      ) : (
        <Table
          rowKey="id"
          dataSource={records}
          columns={columns}
          loading={loading}
          size="small"
          pagination={{ pageSize: 20, showTotal: t => `${t} bản ghi` }}
          scroll={{ x: 1200 }}
        />
      )}

      <Modal
        title={editing ? `Chỉnh OT — ${editing.employee_name || ''}` : 'Chỉnh OT'}
        open={editOpen}
        onCancel={closeEdit}
        onOk={handleSaveEdit}
        okText="Lưu & khóa"
        cancelText="Hủy"
        confirmLoading={saving}
        width={520}
        destroyOnClose
        footer={(_, { OkBtn, CancelBtn }) => (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <div>
              {editing?.manual_override ? (
                <Button icon={<UnlockOutlined />} onClick={() => handleUnlock(editing)} disabled={saving}>
                  Bỏ khóa
                </Button>
              ) : null}
            </div>
            <Space>
              <CancelBtn />
              <OkBtn />
            </Space>
          </div>
        )}
      >
        {editing ? (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={`${editing.work_date ? dayjs(editing.work_date).format('DD/MM/YYYY') : ''} · ${editing.building_name || '—'} · ${editing.work_type_display || editing.source_type_display || ''}`}
            description="Lưu sẽ khóa bản ghi này — đồng bộ từ Lịch công tác không ghi đè. Dùng «Bỏ khóa» nếu muốn lấy lại theo lịch."
          />
        ) : null}
        <Form form={form} layout="vertical">
          <Form.Item
            label="Khoản thời gian ngoài giờ"
            name="overtimeTimeRange"
            rules={[{ required: true, message: 'Chọn khoảng thời gian OT' }]}
          >
            <TimePicker.RangePicker format="HH:mm" minuteStep={15} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            label="Thời gian nghỉ (phút)"
            name="breakMinutes"
            rules={[{ required: true, message: 'Nhập phút nghỉ (0 nếu không trừ)' }]}
            extra="Không tính vào số giờ OT."
          >
            <InputNumber min={0} max={24 * 60} step={15} style={{ width: '100%' }} addonAfter="phút" />
          </Form.Item>
          <Form.Item label="Ghi chú" name="note">
            <Input.TextArea rows={2} maxLength={500} showCount placeholder="VD: Hỗ trợ 16h–18h" />
          </Form.Item>
          {preview ? (
            <Alert
              type="success"
              showIcon
              message={`Số giờ OT: ${preview.otHours.toFixed(1)}h (gộp ${preview.grossHours.toFixed(1)}h − nghỉ ${preview.breakMinutes}p)`}
            />
          ) : null}
        </Form>
      </Modal>
    </>
  )
}

export default OvertimeTab
