import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Table, Button, Select, DatePicker, Space, Tag, message, Typography, Badge, Tooltip,
} from 'antd'
import {
  SyncOutlined, FilterOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../../utils/api'
import useIsMobile from '../../../../hooks/useIsMobile'
import ExportMenuButton from '../../../Maintenance/components/ExportMenuButton'
import MaintenanceFilterDrawer from '../../../Maintenance/components/mobile/MaintenanceFilterDrawer'
import AttendanceCell from './AttendanceCell'
import { STATUS_CONFIG, WEEKDAY_VI, CELL_BOX } from './constants'
import { buildMatrix, getDaysInMonth, isPostTerminationDay } from './helpers'
import '../../../Maintenance/maintenance.css'

const { Text } = Typography
const { Option } = Select

const EMP_COL_WIDTH = 180
const DAY_COL_WIDTH = 58
const TOTAL_COL_WIDTH = 80

const TimesheetMatrix = ({ employees, departments, year, month, onMonthChange, onTimesheetChanged }) => {
  const isMobile = useIsMobile()
  const [timesheets, setTimesheets] = useState([])
  const [holidayDays, setHolidayDays] = useState(new Set()) // day numbers (1–31)
  const [holidayNames, setHolidayNames] = useState({})      // { day: name }
  const [loading, setLoading]       = useState(false)
  const [initLoading, setInitLoading] = useState(false)
  const [filterDept, setFilterDept] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const tableWrapRef = useRef(null)

  const daysInMonth = getDaysInMonth(year, month)
  const today = dayjs()
  const isCurrentMonth = year === today.year() && month === today.month() + 1
  const todayDay = isCurrentMonth ? today.date() : null

  const fetch = useCallback(async () => {
    setLoading(true)
    try {
      const [tsRes, holRes] = await Promise.all([
        api.get('/hr/timesheets/', { params: { year, month } }),
        api.get('/hr/holidays/', { params: { year, month } }),
      ])
      setTimesheets(tsRes.data?.results || tsRes.data || [])
      const holidays = holRes.data?.results || holRes.data || []
      const days = new Set()
      const names = {}
      holidays.forEach(h => {
        const d = h.day ?? dayjs(h.date).date()
        days.add(d)
        names[d] = h.name || 'Nghỉ lễ'
      })
      setHolidayDays(days)
      setHolidayNames(names)
    } catch { message.error('Không tải được bảng chấm công') }
    finally { setLoading(false) }
  }, [year, month])

  useEffect(() => { fetch() }, [fetch])

  const handleInitMonth = async () => {
    setInitLoading(true)
    try {
      const res = await api.post('/hr/timesheets/init_month/', { year, month })
      const created = res.data?.created ?? 0
      const empCount = res.data?.employees ?? 0
      if (created > 0) {
        message.success(`Đã khởi tạo ${created} ô chấm công cho ${empCount} nhân viên`)
      } else {
        message.info(`Tháng này đã có đủ dữ liệu — không tạo ô mới (${empCount} nhân viên)`)
      }
      // Matrix gọn đã kèm trong response → không cần GET lại timesheets
      if (Array.isArray(res.data?.timesheets)) {
        setTimesheets(res.data.timesheets)
      } else {
        await fetch()
      }
    } catch { message.error('Không thể khởi tạo bảng công') }
    finally { setInitLoading(false) }
  }

  /** Optimistic: cập nhật 1 ô trong state, không refetch cả tháng */
  const handleCellChange = useCallback((updatedTs) => {
    if (!updatedTs?.employee || updatedTs.day == null) return
    const empId = Number(updatedTs.employee)
    const day = Number(updatedTs.day)
    setTimesheets(prev => {
      const idx = prev.findIndex(
        t => Number(t.employee) === empId && Number(t.day) === day,
      )
      if (idx >= 0) {
        const next = prev.slice()
        next[idx] = { ...next[idx], ...updatedTs }
        return next
      }
      return [...prev, updatedTs]
    })
    // Báo tab Nghỉ phép refetch (đồng bộ LeaveRequest ↔ Timesheet)
    onTimesheetChanged?.()
  }, [onTimesheetChanged])

  const filteredEmployees = useMemo(() => (
    (filterDept
      ? employees.filter(e => e.department === filterDept)
      : employees
    ).slice().sort((a, b) => {
      const ca = a.employee_code || ''
      const cb = b.employee_code || ''
      return ca.localeCompare(cb, undefined, { numeric: true, sensitivity: 'base' })
    })
  ), [employees, filterDept])

  const data = useMemo(
    () => buildMatrix(timesheets, filteredEmployees, daysInMonth),
    [timesheets, filteredEmployees, daysInMonth],
  )

  /** Cuộn ngang để cột ngày hiện tại nằm trong khung chính (giữa 2 cột cố định) */
  useEffect(() => {
    if (!isCurrentMonth || todayDay == null || loading) return

    const timer = window.setTimeout(() => {
      const root = tableWrapRef.current
      if (!root) return
      const body =
        root.querySelector('.ant-table-body') ||
        root.querySelector('.ant-table-content')
      if (!body) return

      const mainWidth = Math.max(0, body.clientWidth - EMP_COL_WIDTH - TOTAL_COL_WIDTH)
      if (mainWidth <= 0) return

      const colStart = (todayDay - 1) * DAY_COL_WIDTH
      const colEnd = colStart + DAY_COL_WIDTH
      const viewStart = body.scrollLeft
      const viewEnd = viewStart + mainWidth
      const fullyVisible = colStart >= viewStart && colEnd <= viewEnd
      if (fullyVisible) return

      // Đưa cột hôm nay ra giữa khung chính
      const target = colStart - (mainWidth - DAY_COL_WIDTH) / 2
      const maxScroll = Math.max(0, body.scrollWidth - body.clientWidth)
      body.scrollLeft = Math.max(0, Math.min(target, maxScroll))
    }, 120)

    return () => window.clearTimeout(timer)
  }, [isCurrentMonth, todayDay, loading, daysInMonth, data.length, year, month])

  // ─── Helpers dùng chung cho export ────────────────────────────────────────
  const monthPad = String(month).padStart(2, '0')
  const monthLabel = `${monthPad}/${year}`

  const calcTotals = (row) => {
    let full = 0, halfCount = 0, leave = 0
    for (let d = 1; d <= daysInMonth; d++) {
      if (holidayDays.has(d)) continue
      if (isPostTerminationDay(row.employee, year, month, d)) continue
      const ts = row[d]
      if (!ts) continue
      if (ts.status === 'FULL') full++
      else if (['MORNING', 'AFTERNOON'].includes(ts.status)) halfCount++
      else if (ts.status === 'LEAVE') leave++
    }
    const work  = full + halfCount * 0.5
    const off   = leave + halfCount * 0.5
    const fmt   = v => v % 1 === 0 ? String(v) : v.toFixed(1)
    return { work: fmt(work), off: fmt(off), hasLeave: off > 0 }
  }

  const getWeekday = (d) =>
    dayjs(`${year}-${monthPad}-${String(d).padStart(2, '0')}`).day()

  // ─── Export Excel ────────────────────────────────────────────────────────
  const handleExportExcel = async () => {
    try {
      const XLSX = (await import('xlsx-js-style')).default
      const headerDays = Array.from({ length: daysInMonth }, (_, i) => {
        const d = i + 1
        return `${d}\n${WEEKDAY_VI[getWeekday(d)]}`
      })
      const headers = ['STT', 'Họ và tên', ...headerDays, 'Tổng công', 'Nghỉ (X)']

      const rows = data.map((row, idx) => {
        const dayCells = Array.from({ length: daysInMonth }, (_, i) => {
          const d = i + 1
          if (holidayDays.has(d)) return 'H'
          if (isPostTerminationDay(row.employee, year, month, d)) return ''
          const ts = row[d]
          return ts ? (STATUS_CONFIG[ts.status]?.label || '') : ''
        })
        const { work, off } = calcTotals(row)
        return [idx + 1, row.employee?.full_name || '', ...dayCells, work, off]
      })

      const aoa = [
        [`BẢNG CHẤM CÔNG THÁNG ${monthLabel}`],
        headers,
        ...rows,
      ]

      const ws = XLSX.utils.aoa_to_sheet(aoa)

      // Merge title row
      ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }]

      // Column widths — thu hẹp để vừa A4 ngang
      ws['!cols'] = [
        { wch: 4 }, { wch: 16 },
        ...Array(daysInMonth).fill({ wch: 3.5 }),
        { wch: 7 }, { wch: 7 },
      ]

      // Style title
      const titleCell = ws['A1']
      if (titleCell) {
        titleCell.s = {
          font: { bold: true, sz: 12 },
          alignment: { horizontal: 'center', vertical: 'center' },
        }
      }

      // Style header row (row index 1)
      headers.forEach((_, ci) => {
        const addr = XLSX.utils.encode_cell({ r: 1, c: ci })
        if (!ws[addr]) ws[addr] = { v: headers[ci] }
        // Xác định ngày trong tuần để tô màu Thứ 7 / Chủ Nhật khác header
        let fillRgb = '1677FF'
        let fontRgb = 'FFFFFF'
        if (ci >= 2 && ci <= daysInMonth + 1) {
          const dayIdx = ci - 1  // cột 2 = ngày 1
          const wd = getWeekday(dayIdx)
          if (holidayDays.has(dayIdx)) { fillRgb = 'FF85C0'; fontRgb = 'FFFFFF' } // Lễ – hồng
          else if (wd === 0) { fillRgb = 'FF4D4F'; fontRgb = 'FFFFFF' }      // CN – đỏ
          else if (wd === 6) { fillRgb = 'BAE0FF'; fontRgb = '003EB3' }  // T7 – xanh nhạt, chữ xanh đậm
        }
        ws[addr].s = {
          font: { bold: true, sz: 8, color: { rgb: fontRgb } },
          fill: { fgColor: { rgb: fillRgb } },
          alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
          border: {
            top: { style: 'thin', color: { rgb: 'AAAAAA' } },
            bottom: { style: 'thin', color: { rgb: 'AAAAAA' } },
            left: { style: 'thin', color: { rgb: 'AAAAAA' } },
            right: { style: 'thin', color: { rgb: 'AAAAAA' } },
          },
        }
      })

      // Style data rows
      const totalColIdx  = headers.length - 2  // cột "Tổng công"
      const leaveColIdx  = headers.length - 1  // cột "Nghỉ (X)"
      rows.forEach((row, ri) => {
        row.forEach((_, ci) => {
          const addr = XLSX.utils.encode_cell({ r: ri + 2, c: ci })
          if (!ws[addr]) return
          const isEven = ri % 2 === 1
          const val = ws[addr].v
          let fontColor = '000000'
          if (ci === totalColIdx) fontColor = '389e0d'         // Tổng công — xanh
          else if (ci === leaveColIdx) fontColor = 'cf1322'    // Nghỉ — đỏ
          else if (val === 'V') fontColor = '389e0d'
          else if (val === 'S' || val === 'C') fontColor = 'd46b08'
          else if (val === 'X') fontColor = 'cf1322'
          else if (val === 'H') fontColor = 'eb2f96'
          ws[addr].s = {
            font: { bold: ci >= 2, sz: 8, color: { rgb: fontColor } },
            fill: { fgColor: { rgb: isEven ? 'F5F5F5' : 'FFFFFF' } },
            alignment: { horizontal: ci >= 2 ? 'center' : 'left', vertical: 'center' },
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
      XLSX.utils.book_append_sheet(wb, ws, `T${month}-${year}`)
      XLSX.writeFile(wb, `BangChamCong_T${monthPad}_${year}.xlsx`)
    } catch (e) {
      message.error('Xuất Excel thất bại')
    }
  }

  // ─── Export PDF (print window) ────────────────────────────────────────────
  const handleExportPDF = () => {
    const dayHeaders = Array.from({ length: daysInMonth }, (_, i) => {
      const d = i + 1
      const wd = getWeekday(d)
      const isSun = wd === 0
      const isSat = wd === 6
      const isHol = holidayDays.has(d)
      // Thứ 7: nền xanh nhạt + chữ xanh đậm
      // Chủ Nhật: nền đỏ nhạt + chữ đỏ đậm
      // Nghỉ lễ: nền hồng nhạt + chữ hồng
      const thStyle = isHol
        ? 'background:#fff0f6;color:#c41d7f'
        : isSun
          ? 'background:#fff1f0;color:#cf1322'
          : isSat
            ? 'background:#bae0ff;color:#003eb3'
            : 'background:#1677ff;color:#fff'
      return `<th style="${thStyle};padding:2px 1px;line-height:1.2">${d}<br/><span style="font-size:7px">${WEEKDAY_VI[wd]}</span></th>`
    }).join('')

    const bodyRows = data.map((row, idx) => {
      const dayCells = Array.from({ length: daysInMonth }, (_, i) => {
        const d = i + 1
        const ts = row[d]
        const wd = getWeekday(d)
        const isSun = wd === 0
        const isSat = wd === 6
        const isHol = holidayDays.has(d)
        const isPostTerm = isPostTerminationDay(row.employee, year, month, d)
        const label = isPostTerm ? '' : (isHol ? 'H' : (ts ? (STATUS_CONFIG[ts.status]?.label || '') : ''))
        const color = isHol ? '#ffccc7' : (ts && !isPostTerm ? STATUS_CONFIG[ts.status]?.color || '#333' : '#ccc')
        const rowBg = idx % 2 === 1 ? '#f5f5f5' : '#fff'
        const bg = isPostTerm ? '#fafafa' : ((isHol || isSun) && !ts ? '#fff8f8' : isSat && !ts ? '#f0f5ff' : rowBg)
        return `<td style="text-align:center;color:${color};font-weight:700;background:${bg};padding:1px">${label}</td>`
      }).join('')

      const { work, off } = calcTotals(row)
      const bg = idx % 2 === 1 ? '#f5f5f5' : '#fff'
      return `<tr>
        <td style="text-align:center;background:${bg}">${idx + 1}</td>
        <td style="font-weight:600;background:${bg};max-width:70px;overflow:hidden;white-space:nowrap">${row.employee?.full_name || ''}</td>
        ${dayCells}
        <td style="text-align:center;font-weight:700;color:#389e0d;background:${bg}">${work}</td>
        <td style="text-align:center;font-weight:700;color:#cf1322;background:${bg}">${off}</td>
      </tr>`
    }).join('')

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>Bảng Chấm Công Tháng ${monthLabel}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; font-size: 8px; margin: 0; padding: 6px; }
    h2 { text-align: center; font-size: 12px; margin: 0 0 2px; text-transform: uppercase; letter-spacing: 1px; }
    p.sub { text-align: center; color: #666; margin: 0 0 4px; font-size: 8px; }
    table { border-collapse: collapse; width: 100%; table-layout: fixed; }
    col.col-stt  { width: 16px; }
    col.col-name { width: 70px; }
    col.col-day  { width: 12px; }
    col.col-tot  { width: 20px; }
    th { color: #fff; background: #1677ff; padding: 2px 1px; text-align: center;
         border: 1px solid #aaa; font-size: 8px; line-height: 1.2; }
    td { border: 1px solid #ddd; padding: 1px 2px; font-size: 8px; }
    .legend { display: flex; gap: 8px; margin-bottom: 4px; font-size: 8px; flex-wrap: wrap; }
    .legend span { display: inline-flex; align-items: center; gap: 2px; }
    @page { size: A4 landscape; margin: 7mm; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <h2>Bảng Chấm Công Tháng ${monthLabel}</h2>
  <p class="sub">${filterDept ? `Phòng ban: ${filterDept} — ` : ''}Tổng nhân viên: ${data.length}</p>
  <div class="legend">
    <span><b style="color:#389e0d">V</b> Cả ngày</span>
    <span><b style="color:#d46b08">S</b> Nửa sáng (0.5 ngày)</span>
    <span><b style="color:#d46b08">C</b> Nửa chiều (0.5 ngày)</span>
    <span><b style="color:#cf1322">X</b> Nghỉ phép</span>
    <span><b style="color:#eb2f96">H</b> Nghỉ lễ</span>
  </div>
  <table>
    <colgroup>
      <col class="col-stt"/>
      <col class="col-name"/>
      ${Array(daysInMonth).fill('<col class="col-day"/>').join('')}
      <col class="col-tot"/>
      <col class="col-tot"/>
    </colgroup>
    <thead>
      <tr>
        <th>STT</th>
        <th>Họ và tên</th>
        ${dayHeaders}
        <th style="background:#52c41a">Công (V)</th>
        <th style="background:#ff4d4f">Nghỉ (X)</th>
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

  // Build dynamic columns (memo — tránh recreate mỗi render)
  const dayColumns = useMemo(() => Array.from({ length: daysInMonth }, (_, i) => {
    const d = i + 1
    const weekday = dayjs(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`).day()
    const isSunday = weekday === 0
    const isHoliday = holidayDays.has(d)
    const isLocked = isSunday || isHoliday
    const isToday = todayDay === d
    return {
      title: (
        <div style={{ textAlign: 'center', lineHeight: 1.2 }}>
          <div style={{
            fontSize: 12,
            fontWeight: 700,
            color: isToday ? '#d46b08' : undefined,
          }}>
            {d}
          </div>
          <div style={{
            fontSize: 10,
            color: isToday
              ? '#d46b08'
              : isHoliday ? '#eb2f96' : isSunday ? '#ff4d4f' : weekday === 6 ? '#1677ff' : '#888',
            fontWeight: isToday ? 600 : undefined,
          }}>
            {isToday ? 'Nay' : (isHoliday ? 'H' : WEEKDAY_VI[weekday])}
          </div>
        </div>
      ),
      key: `day_${d}`,
      width: DAY_COL_WIDTH,
      align: 'center',
      onHeaderCell: () => ({
        className: isToday ? 'attendance-today-col' : undefined,
        style: {
          background: isToday
            ? '#fff7e6'
            : isHoliday ? '#fff0f6' : isSunday ? '#fff1f0' : weekday === 6 ? '#e6f4ff' : undefined,
          padding: '4px 2px',
        },
      }),
      onCell: () => ({
        className: isToday ? 'attendance-today-col' : undefined,
        style: {
          padding: '2px',
          background: isToday
            ? (isLocked ? '#fff7e6' : '#fffbe6')
            : isLocked ? '#fff8f8' : undefined,
        },
      }),
      render: (_, row) => {
        // Từ ngày nghỉ việc trở đi: ô trống, không chỉnh sửa
        if (isPostTerminationDay(row.employee, year, month, d)) {
          return (
            <div
              style={{
                ...CELL_BOX,
                background: '#f5f5f5',
                border: '1px solid #e8e8e8',
                cursor: 'default',
                fontSize: 11,
                color: '#d9d9d9',
              }}
              title={row.employee?.termination_date
                ? `Đã nghỉ việc từ ${dayjs(row.employee.termination_date).format('DD/MM/YYYY')}`
                : 'Đã nghỉ việc'}
            >
              –
            </div>
          )
        }
        // Ngày nghỉ lễ luôn hiển thị H, mờ, không chỉnh sửa (giống CN)
        if (isHoliday) {
          return (
            <div
              style={{
                ...CELL_BOX,
                background: '#fff1f0',
                border: '1px solid #e8e8e8',
                cursor: 'default',
                fontSize: 11,
                color: '#ffccc7',
              }}
              title={holidayNames[d] || 'Nghỉ lễ'}
            >
              H
            </div>
          )
        }
        return (
          <AttendanceCell
            ts={row[d]}
            day={d}
            employeeId={row.key}
            year={year}
            month={month}
            isSunday={isSunday}
            onCellChange={handleCellChange}
          />
        )
      },
    }
  }), [daysInMonth, year, month, holidayDays, holidayNames, handleCellChange, todayDay])

  const columns = useMemo(() => [
    {
      title: 'Nhân viên',
      key: 'employee',
      fixed: 'left',
      width: EMP_COL_WIDTH,
      render: (_, row) => (
        <Space size={6}>
          <div
            style={{
              width: 8, height: 8, borderRadius: '50%',
              background: row.employee?.is_terminated ? '#ff4d4f' :
                row.employee?.status === 'active' ? '#52c41a' : '#faad14',
            }}
          />
          <div>
            <div style={{ fontWeight: 600, fontSize: 13, lineHeight: 1.2 }}>
              {row.employee?.full_name}
            </div>
            <Text type="secondary" style={{ fontSize: 11 }}>{row.employee?.department || ''}</Text>
          </div>
        </Space>
      ),
    },
    ...dayColumns,
    {
      title: 'Tổng',
      key: 'total',
      fixed: 'right',
      width: TOTAL_COL_WIDTH,
      align: 'center',
      render: (_, row) => {
        let full = 0, halfCount = 0, leave = 0
        for (let d = 1; d <= daysInMonth; d++) {
          if (holidayDays.has(d)) continue
          if (isPostTerminationDay(row.employee, year, month, d)) continue
          const ts = row[d]
          if (!ts) continue
          if (ts.status === 'FULL') full++
          else if (['MORNING', 'AFTERNOON'].includes(ts.status)) halfCount++
          else if (ts.status === 'LEAVE') leave++
        }
        const totalWork  = full + halfCount * 0.5
        const totalLeave = leave + halfCount * 0.5
        const fmtW = totalWork  % 1 === 0 ? totalWork  : totalWork.toFixed(1)
        const fmtL = totalLeave % 1 === 0 ? totalLeave : totalLeave.toFixed(1)
        return (
          <div style={{ fontSize: 11, lineHeight: 1.6, textAlign: 'center' }}>
            <div style={{ fontWeight: 700, color: '#52c41a' }}>{fmtW}V</div>
            {totalLeave > 0 && (
              <div style={{ fontWeight: 700, color: '#ff4d4f' }}>{fmtL}X</div>
            )}
          </div>
        )
      },
    },
  ], [dayColumns, daysInMonth, holidayDays, year, month])

  return (
    <div ref={tableWrapRef} style={isMobile ? { overflowX: 'auto' } : undefined}>
      {/* Legend — desktop only (mobile toolbar is compact) */}
      {!isMobile && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          {Object.entries(STATUS_CONFIG).map(([k, v]) => (
            <Tag key={k} color={v.color} style={{ borderColor: v.border }}>
              <b>{v.label}</b> = {v.title}
            </Tag>
          ))}
          <Tag color="#eb2f96" style={{ borderColor: '#ffadd2' }}>
            <b>H</b> = Nghỉ lễ
          </Tag>
          <Tag color="#ffccc7" style={{ borderColor: '#ffccc7', color: '#ff4d4f' }}>
            <b>CN</b> = Chủ nhật
          </Tag>
          {isCurrentMonth && (
            <Tag color="orange" style={{ borderColor: '#ffd591' }}>
              <b>Nay</b> = Hôm nay
            </Tag>
          )}
          <div style={{ flex: 1 }} />
          <Select placeholder="Phòng ban" allowClear style={{ width: 150 }} value={filterDept || undefined} onChange={v => setFilterDept(v || '')}>
            {departments.map(d => <Option key={d.name} value={d.name}>{d.name}</Option>)}
          </Select>
          <DatePicker
            picker="month"
            value={dayjs(`${year}-${month}-01`)}
            format="MM/YYYY"
            onChange={v => v && onMonthChange(v.year(), v.month() + 1)}
            allowClear={false}
            style={{ width: 120 }}
          />
          <Button
            icon={<SyncOutlined />}
            onClick={handleInitMonth}
            loading={initLoading}
            disabled={initLoading || loading}
          >
            Khởi tạo tháng
          </Button>
          <Button icon={<SyncOutlined />} onClick={fetch} loading={loading} disabled={initLoading}>
            Làm mới
          </Button>
          <ExportMenuButton
            onPrint={handleExportPDF}
            onExcel={handleExportExcel}
            onPdf={handleExportPDF}
          />
        </div>
      )}

      {isMobile && (
        <>
          <div className="mnt-m-toolbar">
            <div className="mnt-m-toolbar-row">
              <DatePicker
                picker="month"
                value={dayjs(`${year}-${month}-01`)}
                format="MM/YYYY"
                onChange={v => v && onMonthChange(v.year(), v.month() + 1)}
                allowClear={false}
                style={{ width: 110 }}
                size="small"
              />
              <Badge count={filterDept ? 1 : 0} size="small" offset={[-4, 4]}>
                <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)} size="small">
                  Lọc
                </Button>
              </Badge>
              <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
                <Tooltip title="Khởi tạo tháng">
                  <Button
                    icon={<SyncOutlined />}
                    onClick={handleInitMonth}
                    loading={initLoading}
                    disabled={initLoading || loading}
                    className="mnt-m-btn-icon"
                    aria-label="Khởi tạo tháng"
                    size="small"
                  />
                </Tooltip>
                <Tooltip title="Làm mới">
                  <Button
                    icon={<SyncOutlined />}
                    onClick={fetch}
                    loading={loading}
                    disabled={initLoading}
                    className="mnt-m-btn-icon mnt-m-btn-reload"
                    aria-label="Làm mới"
                    size="small"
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
          <MaintenanceFilterDrawer
            open={filterOpen}
            onClose={() => setFilterOpen(false)}
            activeCount={filterDept ? 1 : 0}
            onClear={() => setFilterDept('')}
          >
            <div className="mnt-m-filter-field">
              <label>Phòng ban</label>
              <Select
                placeholder="Tất cả phòng ban"
                allowClear
                style={{ width: '100%' }}
                value={filterDept || undefined}
                onChange={v => setFilterDept(v || '')}
              >
                {departments.map(d => <Option key={d.name} value={d.name}>{d.name}</Option>)}
              </Select>
            </div>
          </MaintenanceFilterDrawer>
        </>
      )}

      <Table
        rowKey="key"
        dataSource={data}
        columns={columns}
        loading={loading}
        pagination={false}
        scroll={{ x: EMP_COL_WIDTH + daysInMonth * DAY_COL_WIDTH + TOTAL_COL_WIDTH }}
        sticky={{ offsetHeader: isMobile ? 0 : 64 }}
        size="small"
        bordered
        className="attendance-matrix"
      />
      <style>{`
        .attendance-matrix .ant-table-thead > tr > th {
          padding: 4px 2px !important;
          text-align: center;
          background: #fafafa !important;
        }
        .attendance-matrix .ant-table-tbody > tr > td { padding: 2px !important; }
        .attendance-matrix .ant-select-selector { padding: 0 4px !important; }
        .attendance-matrix .ant-table-thead > tr > th.attendance-today-col {
          background: #fff7e6 !important;
          box-shadow: inset 0 -1px 0 rgba(250, 140, 22, 0.45);
          color: #d46b08;
        }
        .attendance-matrix .ant-table-tbody > tr > td.attendance-today-col {
          background: #fffbe6 !important;
          box-shadow: inset 1px 0 0 rgba(250, 140, 22, 0.35), inset -1px 0 0 rgba(250, 140, 22, 0.35);
        }
        /* Không set overflow trên container — làm sticky header tụt xuống che hàng đầu */
        .attendance-matrix .ant-table-sticky-holder {
          z-index: 5 !important;
          background: #fafafa !important;
        }
        .attendance-matrix .ant-table-sticky-holder .ant-table-thead > tr > th {
          background: #fafafa !important;
        }
        .attendance-matrix .ant-table-sticky-holder .ant-table-thead > tr > th.attendance-today-col {
          background: #fff7e6 !important;
        }
      `}</style>
    </div>
  )
}

export default TimesheetMatrix
