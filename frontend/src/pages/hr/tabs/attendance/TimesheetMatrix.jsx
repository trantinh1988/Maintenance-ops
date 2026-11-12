import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Alert, Table, Button, Select, Space, message, Typography, Tooltip,
} from 'antd'
import { CalendarOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getApiErrorMessage } from '../../../../utils/api'
import useIsMobile from '../../../../hooks/useIsMobile'
import { ExportMenu, FilterButton, PageToolbar, ReloadButton } from '../../../../components/ui'
import MaintenanceFilterDrawer from '../../../Maintenance/components/mobile/MaintenanceFilterDrawer'
import AttendanceCell from './AttendanceCell'
import { STATUS_CONFIG, WEEKDAY_VI, CELL_BOX, cellWeights } from './constants'
import { buildMatrix, getDaysInMonth, isPostTerminationDay } from './helpers'
import '../../../Maintenance/maintenance.css'

const { Text } = Typography

const EMP_COL_WIDTH = 180
const DAY_COL_WIDTH = 58
const TOTAL_COL_WIDTH = 80

/**
 * Bảng chấm công tháng (N/S/C/X). Chủ nhật và ngày lễ không có ô; từ ngày nghỉ việc để trống.
 * canEdit=false → chỉ xem. Đổi ô → backend đồng bộ đơn nghỉ phép (signals_hr).
 */
const TimesheetMatrix = ({ employees, departments, year, month, canEdit = true, refreshKey = 0, onTimesheetChanged }) => {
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

  // Nghỉ bù từ giờ OT: available = {id: {ngày: phút}} phút OT ngày thường đã duyệt của NGÀY LÀM VIỆC LIỀN TRƯỚC
  // (OT hôm nay → nghỉ bù hôm sau, không dồn quỹ cả tháng); needs = {ngày: {COMP, COMP_MORNING, COMP_AFTERNOON}}
  // phút OT cần cho từng ô (giờ hành chính của ca ÷ hệ số ngày thường). Chỉ ô đủ giờ mới chọn được B / BS / BC.
  const [compEarned, setCompEarned] = useState({ available: {}, needs: {} })

  const fetch = useCallback(async () => {
    setLoading(true)
    api.get('/hr/timesheets/comp-days/', { params: { year, month } })
      .then((res) => setCompEarned({ available: res.data?.available || {}, needs: res.data?.needs || {} }))
      .catch(() => setCompEarned({ available: {}, needs: {} }))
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

  useEffect(() => { fetch() }, [fetch, refreshKey])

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
      onTimesheetChanged?.()
    } catch (err) { message.error(getApiErrorMessage(err, 'Không thể khởi tạo bảng công')) }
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
    const sums = sumRow(row)
    const fmt   = v => v % 1 === 0 ? String(v) : v.toFixed(1)
    return { work: fmt(sums.total), off: fmt(sums.leave), hasLeave: sums.leave > 0, comp: fmt(sums.compUsed) }
  }

  /** Tổng của một dòng: công đi làm + công bù OT kiếm được (nghỉ bù B / BS / BC không trừ phép). */
  function sumRow(row) {
    let work = 0, leave = 0, compUsed = 0
    for (let d = 1; d <= daysInMonth; d++) {
      if (holidayDays.has(d)) continue
      if (isPostTerminationDay(row.employee, year, month, d)) continue
      const ts = row[d]
      if (!ts) continue
      const w = cellWeights(ts.status)
      work += w.work
      leave += w.leave
      compUsed += w.comp
    }
    // Nghỉ bù được tính như ngày công (đã đổi từ giờ OT) → Tổng công = đi làm + nghỉ bù
    return { work, leave, compUsed, total: work + compUsed }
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
          else if (val === 'N') fontColor = '389e0d'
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
        const color = isHol ? '#ffccc7' : (ts && !isPostTerm ? STATUS_CONFIG[ts.status]?.color || 'var(--c-tx-333333)' : 'var(--c-bg-cccccc)')
        const rowBg = idx % 2 === 1 ? 'var(--app-fill)' : 'var(--app-surface)'
        const bg = isPostTerm ? 'var(--app-fill-quaternary)' : ((isHol || isSun) && !ts ? 'var(--c-bg-fff8f8)' : isSat && !ts ? 'var(--c-bg-f0f5ff)' : rowBg)
        return `<td style="text-align:center;color:${color};font-weight:700;background:${bg};padding:1px">${label}</td>`
      }).join('')

      const { work, off } = calcTotals(row)
      const bg = idx % 2 === 1 ? 'var(--app-fill)' : 'var(--app-surface)'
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
    <span><b style="color:#389e0d">N</b> Đi làm cả ngày</span>
    <span><b style="color:#d46b08">S</b> Nghỉ sáng (0,5 công)</span>
    <span><b style="color:#d46b08">C</b> Nghỉ chiều (0,5 công)</span>
    <span><b style="color:#cf1322">X</b> Nghỉ phép cả ngày</span>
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
        <th style="background:#52c41a">Công (N)</th>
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
  /** Phút OT dùng được cho ô nghỉ bù ngày d (= OT đã duyệt của ngày liền trước). */
  function compLeftOf(row, d) {
    return Number(compEarned.available[String(row.employee?.id)]?.[String(d)] || 0)
  }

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
            color: isToday ? 'var(--c-tx-d46b08)' : undefined,
          }}>
            {d}
          </div>
          <div style={{
            fontSize: 10,
            color: isToday
              ? 'var(--c-tx-d46b08)'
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
            ? 'var(--app-tone-warning-bg)'
            : isHoliday ? 'var(--c-bg-fff0f6)' : isSunday ? 'var(--app-tone-danger-bg)' : weekday === 6 ? 'var(--app-tone-info-bg)' : undefined,
          padding: '4px 2px',
        },
      }),
      onCell: () => ({
        className: isToday ? 'attendance-today-col' : undefined,
        style: {
          padding: '2px',
          background: isToday
            ? (isLocked ? 'var(--app-tone-warning-bg)' : 'var(--c-bg-fffbe6)')
            : isLocked ? 'var(--c-bg-fff8f8)' : undefined,
        },
      }),
      render: (_, row) => {
        // Từ ngày nghỉ việc trở đi: ô trống, không chỉnh sửa
        if (isPostTerminationDay(row.employee, year, month, d)) {
          return (
            <div
              style={{
                ...CELL_BOX,
                background: 'var(--app-fill)',
                border: '1px solid var(--app-border-light)',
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
                background: 'var(--app-tone-danger-bg)',
                border: '1px solid var(--app-border-light)',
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
            compLeft={compLeftOf(row, d)}
            compNeed={compEarned.needs[String(d)]}
            employeeId={row.key}
            year={year}
            month={month}
            isSunday={isSunday}
            readOnly={!canEdit}
            onCellChange={handleCellChange}
          />
        )
      },
    }
  }), [daysInMonth, year, month, holidayDays, holidayNames, handleCellChange, todayDay, canEdit, compEarned])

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
                row.employee?.status === 'active' ? 'var(--c-tx-52c41a)' : '#faad14',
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
        const sums = sumRow(row)
        const fmt = (v) => (v % 1 === 0 ? v : v.toFixed(1))
        const hint = sums.compUsed
          ? `Đi làm ${fmt(sums.work)} + nghỉ bù ${fmt(sums.compUsed)} (đổi từ giờ OT ngày liền trước)`
          : ''
        return (
          <div style={{ fontSize: 11, lineHeight: 1.6, textAlign: 'center' }} title={hint}>
            <div style={{ fontWeight: 700, color: 'var(--c-tx-52c41a)' }}>{fmt(sums.total)}N</div>
            {sums.compUsed > 0 && (
              <div style={{ fontWeight: 700, color: 'var(--c-tx-531dab)' }}>gồm {fmt(sums.compUsed)}B</div>
            )}
            {sums.leave > 0 && (
              <div style={{ fontWeight: 700, color: '#ff4d4f' }}>{fmt(sums.leave)}X</div>
            )}
          </div>
        )
      },
    },
  ], [dayColumns, daysInMonth, holidayDays, year, month, compEarned])

  // Tháng đã bắt đầu (hiện tại hoặc quá khứ) mà chưa có ô nào → nhắc khởi tạo
  const monthStarted = dayjs(`${year}-${monthPad}-01`).isBefore(dayjs().add(1, 'month').startOf('month'))
  const notInitialized = !loading && employees.length > 0 && timesheets.length === 0 && monthStarted
  const exportItems = [
    { key: 'excel', label: 'Excel (.xlsx)', onClick: handleExportExcel },
    { key: 'pdf', label: 'In / PDF', onClick: handleExportPDF },
  ]
  const deptSelect = (
    <Select
      placeholder="Phòng ban"
      allowClear
      style={{ width: isMobile ? '100%' : 160 }}
      value={filterDept || undefined}
      onChange={(v) => setFilterDept(v || '')}
      options={departments.map((d) => ({ value: d.name, label: d.name }))}
    />
  )
  const initButton = canEdit && (
    <Tooltip title="Tạo ô N cho mọi ngày công còn trống (không ghi đè ô đã chấm)">
      <Button icon={<CalendarOutlined />} onClick={handleInitMonth} loading={initLoading} disabled={loading}>
        {isMobile ? null : 'Khởi tạo tháng'}
      </Button>
    </Tooltip>
  )

  return (
    <div ref={tableWrapRef} style={isMobile ? { overflowX: 'auto' } : undefined}>
      <PageToolbar
        left={(
          <>
            {initButton}
            {isMobile ? (
              <FilterButton iconOnly count={filterDept ? 1 : 0} onClick={() => setFilterOpen(true)} />
            ) : deptSelect}
            {!isMobile && (
              <span className="hr-legend">
                {Object.entries(STATUS_CONFIG).map(([k, v]) => (
                  <span key={k}><b style={{ color: v.color, background: v.bg }}>{v.label}</b>{v.title}</span>
                ))}
                <span><b className="hr-legend-off">H</b>Nghỉ lễ</span>
                <span><b className="hr-legend-off">CN</b>Chủ nhật</span>
              </span>
            )}
          </>
        )}
        right={(
          <>
            <ReloadButton onClick={fetch} loading={loading} />
            <ExportMenu iconOnly={isMobile} items={exportItems} />
          </>
        )}
      />

      {isMobile && (
        <MaintenanceFilterDrawer
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          activeCount={filterDept ? 1 : 0}
          onClear={() => setFilterDept('')}
        >
          <div className="mnt-m-filter-field"><label>Phòng ban</label>{deptSelect}</div>
        </MaintenanceFilterDrawer>
      )}

      {notInitialized && (
        <Alert
          className="hr-init-alert"
          type="warning"
          showIcon
          message={`Bảng công tháng ${monthLabel} chưa khởi tạo`}
          description={canEdit
            ? 'Bấm "Khởi tạo tháng" để tạo ô N cho các ngày công (Thứ 2 – Thứ 7, trừ ngày lễ), rồi sửa ô nghỉ / nửa buổi.'
            : 'Người phụ trách chấm công cần khởi tạo bảng công cho tháng này.'}
          action={initButton}
        />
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
          background: var(--app-fill-quaternary) !important;
        }
        .attendance-matrix .ant-table-tbody > tr > td { padding: 2px !important; }
        .attendance-matrix .ant-select-selector { padding: 0 4px !important; }
        .attendance-matrix .ant-table-thead > tr > th.attendance-today-col {
          background: var(--app-tone-warning-bg) !important;
          box-shadow: inset 0 -1px 0 rgba(250, 140, 22, 0.45);
          color: var(--c-tx-d46b08);
        }
        .attendance-matrix .ant-table-tbody > tr > td.attendance-today-col {
          background: var(--c-bg-fffbe6) !important;
          box-shadow: inset 1px 0 0 rgba(250, 140, 22, 0.35), inset -1px 0 0 rgba(250, 140, 22, 0.35);
        }
        /* Không set overflow trên container — làm sticky header tụt xuống che hàng đầu */
        .attendance-matrix .ant-table-sticky-holder {
          z-index: 5 !important;
          background: var(--app-fill-quaternary) !important;
        }
        .attendance-matrix .ant-table-sticky-holder .ant-table-thead > tr > th {
          background: var(--app-fill-quaternary) !important;
        }
        .attendance-matrix .ant-table-sticky-holder .ant-table-thead > tr > th.attendance-today-col {
          background: var(--app-tone-warning-bg) !important;
        }
      `}</style>
    </div>
  )
}

export default TimesheetMatrix
