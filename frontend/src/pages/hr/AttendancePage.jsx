/**
 * Trang Chấm công — một tháng chung cho 4 tab:
 *   Bảng chấm công · Nghỉ phép · Ngày lễ · Nghỉ việc.
 * Ngoài giờ (OT) tách thành trang Nhân sự → Bảng OT (2026-11-07): thẻ «Giờ OT» mở trang đó đúng tháng,
 * ?tab=overtime cũ tự chuyển sang /hr/ot-board.
 * Thẻ số liệu lấy từ GET /api/hr/timesheets/summary/ (cùng phạm vi NV với bảng công) và bấm để mở tab.
 * URL: ?tab=, ?year=&month=, ?status= (lọc đơn nghỉ phép — link "Cần xử lý" ở Tổng quan Nhân sự).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Card, DatePicker, Tabs, Typography, message } from 'antd'
import {
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  FlagOutlined,
  StopOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseData, getResponseObject } from '../../utils/api'
import { isEmployeeProfile } from '../../utils/rolePermissions'
import { useModulePermission } from '../../hooks/useModulePermission'
import useIsMobile from '../../hooks/useIsMobile'
import { PageToolbar, ReloadButton, StatCards, TabLabel } from '../../components/ui'
import TimesheetMatrix from './tabs/attendance/TimesheetMatrix'
import HolidayTab from './tabs/attendance/HolidayTab'
import LeaveTab from './tabs/attendance/LeaveTab'
import TerminatedTab from './tabs/attendance/TerminatedTab'
import { isInTimesheetMonth } from './tabs/attendance/helpers'
import '../Maintenance/maintenance.css'
import './hr.css'

const { Text } = Typography

// Bảng chấm công: mọi phòng ban trừ "Đội ngoài" và "Giám đốc" (khớp TimesheetInitService)
const EXCLUDED_DEPTS = ['đội ngoài', 'giám đốc']
const isTimesheetDept = (dept) => {
  const name = dept?.toLowerCase?.().trim?.()
  return Boolean(name) && !EXCLUDED_DEPTS.includes(name)
}
const TAB_KEYS = ['timesheet', 'leave', 'holiday', 'terminated']
const fmt = (v) => {
  const n = Number(v) || 0
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}

const asList = (res) => {
  const data = getResponseData(res)
  return Array.isArray(data) ? data : data?.results || []
}

const AttendancePage = () => {
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { canCreate, canEdit } = useModulePermission('hr_attendance')
  const canWrite = canCreate || canEdit

  const urlYear = Number(searchParams.get('year'))
  const urlMonth = Number(searchParams.get('month'))
  const initialMonth = urlYear && urlMonth >= 1 && urlMonth <= 12
    ? dayjs(`${urlYear}-${String(urlMonth).padStart(2, '0')}-01`)
    : dayjs().startOf('month')
  const [period, setPeriod] = useState(initialMonth)
  const year = period.year()
  const month = period.month() + 1

  const tabParam = searchParams.get('tab')
  const otBoardPath = `/hr/ot-board?year=${year}&month=${month}`

  // Đường dẫn cũ tab Ngoài giờ → trang Bảng OT cùng tháng
  useEffect(() => {
    if (tabParam === 'overtime') navigate(otBoardPath, { replace: true })
  }, [tabParam, otBoardPath, navigate])
  const activeTab = TAB_KEYS.includes(tabParam) ? tabParam : 'timesheet'
  const leaveStatus = searchParams.get('status') || ''

  const [employees, setEmployees] = useState([])
  const [departments, setDepartments] = useState([])
  const [summary, setSummary] = useState(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  // Tăng khi dữ liệu đổi ở tab khác để tab đang giữ trạng thái tải lại (bảng công ↔ đơn nghỉ ↔ ngày lễ)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    Promise.all([api.get('/users/'), api.get('/departments/')])
      .then(([usersRes, deptsRes]) => {
        // Hồ sơ có mã NV — không lấy tài khoản đăng nhập trùng vai trò kỹ thuật viên
        setEmployees(asList(usersRes).filter((u) => isEmployeeProfile(u) && isTimesheetDept(u.department)))
        setDepartments(asList(deptsRes).filter((d) => isTimesheetDept(d.name)))
      })
      .catch(() => message.error('Không tải được danh sách nhân viên'))
  }, [])

  const fetchSummary = useCallback(async () => {
    setSummaryLoading(true)
    try {
      const res = await api.get('/hr/timesheets/summary/', { params: { year, month } })
      setSummary(getResponseObject(res))
    } catch {
      setSummary(null)
    } finally {
      setSummaryLoading(false)
    }
  }, [year, month])

  useEffect(() => { fetchSummary() }, [fetchSummary])

  const handleChanged = useCallback(() => {
    setRefreshKey((k) => k + 1)
    fetchSummary()
  }, [fetchSummary])

  const setTab = (key, extra = {}) => {
    const next = new URLSearchParams(searchParams)
    next.set('tab', key)
    if (key !== 'leave') next.delete('status')
    Object.entries(extra).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)))
    setSearchParams(next, { replace: true })
  }

  const changeMonth = (value) => {
    if (!value) return
    setPeriod(value.startOf('month'))
    const next = new URLSearchParams(searchParams)
    next.delete('year')
    next.delete('month')
    setSearchParams(next, { replace: true })
  }

  const monthEmployees = useMemo(
    () => employees.filter((e) => isInTimesheetMonth(e, year, month)),
    [employees, year, month],
  )

  const s = summary || {}
  const kpis = [
    {
      key: 'employees',
      label: 'Nhân viên chấm công',
      value: s.employees,
      tone: 'info',
      icon: <TeamOutlined />,
      hint: s.initialized ? `${s.initialized_employees ?? 0} người đã có bảng công` : 'Bảng công chưa khởi tạo',
      tab: 'timesheet',
    },
    {
      key: 'standard',
      label: 'Ngày công chuẩn',
      value: s.standard_days,
      tone: 'neutral',
      icon: <CalendarOutlined />,
      hint: `Thứ 2 – Thứ 7, trừ ${s.holidays ?? 0} ngày lễ`,
      tab: 'holiday',
    },
    {
      key: 'work',
      label: 'Tổng công (N)',
      value: fmt(s.work_days),
      tone: 'success',
      icon: <CheckCircleOutlined />,
      hint: 'Cả tháng, nửa buổi = 0,5',
      tab: 'timesheet',
    },
    {
      key: 'leave',
      label: 'Ngày nghỉ phép',
      value: fmt(s.leave_days),
      tone: Number(s.leave_days) > 0 ? 'warning' : 'neutral',
      icon: <FileTextOutlined />,
      hint: `${s.approved_leaves ?? 0} đơn đã duyệt`,
      tab: 'leave',
    },
    {
      key: 'pending',
      label: 'Đơn chờ duyệt',
      value: s.pending_leaves,
      tone: s.pending_leaves ? 'warning' : 'neutral',
      icon: <FileTextOutlined />,
      tab: 'leave',
      status: 'PENDING',
    },
    {
      key: 'ot',
      label: 'Giờ OT',
      value: fmt(s.ot_hours),
      suffix: 'giờ',
      tone: 'accent',
      icon: <ClockCircleOutlined />,
      hint: `${s.ot_people ?? 0} người · ${s.ot_records ?? 0} lượt · mở Bảng OT`,
      href: otBoardPath,
    },
    {
      key: 'terminated',
      label: 'Nghỉ việc trong tháng',
      value: s.terminated,
      tone: 'neutral',
      icon: <StopOutlined />,
      tab: 'terminated',
    },
  ]
  const kpiByKey = Object.fromEntries(kpis.map((k) => [k.key, k]))

  const tabItems = [
    {
      key: 'timesheet',
      label: <TabLabel icon={<CalendarOutlined />} label={isMobile ? 'Chấm công' : 'Bảng chấm công'} />,
      children: (
        <TimesheetMatrix
          employees={monthEmployees}
          departments={departments}
          year={year}
          month={month}
          canEdit={canWrite}
          refreshKey={refreshKey}
          onTimesheetChanged={handleChanged}
        />
      ),
    },
    {
      key: 'leave',
      label: (
        <TabLabel
          icon={<FileTextOutlined />}
          label="Nghỉ phép"
          count={s.pending_leaves || null}
          tone={s.pending_leaves ? 'warning' : 'neutral'}
        />
      ),
      children: (
        <LeaveTab
          employees={employees.filter((e) => !e.is_terminated)}
          year={year}
          month={month}
          canEdit={canWrite}
          refreshKey={refreshKey}
          initialStatus={leaveStatus}
          onChanged={handleChanged}
        />
      ),
    },
    {
      key: 'holiday',
      label: <TabLabel icon={<FlagOutlined />} label={isMobile ? 'Nghỉ lễ' : 'Ngày lễ'} count={s.holidays || null} />,
      children: <HolidayTab year={year} month={month} canEdit={canWrite} onChanged={handleChanged} />,
    },
    {
      key: 'terminated',
      label: <TabLabel icon={<StopOutlined />} label="Nghỉ việc" />,
      children: <TerminatedTab employees={employees} year={year} month={month} />,
    },
  ]

  return (
    <>
      <PageToolbar
        left={(
          <>
            <DatePicker
              picker="month"
              value={period}
              format="MM/YYYY"
              allowClear={false}
              onChange={changeMonth}
              style={{ width: 120 }}
            />
            {!isMobile && !canWrite && <Text type="secondary">Chỉ xem — không có quyền sửa chấm công</Text>}
          </>
        )}
        right={<ReloadButton onClick={handleChanged} loading={summaryLoading} />}
      />
      <StatCards
        loading={summaryLoading && !summary}
        items={kpis}
        activeKey={activeTab === 'leave' && leaveStatus === 'PENDING' ? 'pending' : null}
        onItemClick={(key) => {
          const k = kpiByKey[key]
          if (k?.href) navigate(k.href)
          else if (k) setTab(k.tab, { status: k.status })
        }}
      />
      <Card className="hr-page-card">
        <Tabs activeKey={activeTab} onChange={(key) => setTab(key)} items={tabItems} destroyInactiveTabPane />
      </Card>
    </>
  )
}

export default AttendancePage
