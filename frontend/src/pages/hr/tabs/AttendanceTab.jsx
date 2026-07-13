import { useState, useCallback } from 'react'
import { Tabs, Space, DatePicker } from 'antd'
import {
  CalendarOutlined, FileTextOutlined, StopOutlined,
  ClockCircleOutlined, FlagOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import TimesheetMatrix from './attendance/TimesheetMatrix'
import HolidayTab from './attendance/HolidayTab'
import LeaveTab from './attendance/LeaveTab'
import TerminatedTab from './attendance/TerminatedTab'
import OvertimeTab from './attendance/OvertimeTab'
import { isInTimesheetMonth } from './attendance/helpers'

const AttendanceTab = ({ employees, departments }) => {
  const today = dayjs()
  const [year, setYear]   = useState(today.year())
  const [month, setMonth] = useState(today.month() + 1)
  const [activeKey, setActiveKey] = useState('timesheet')
  const [leaveRefreshKey, setLeaveRefreshKey] = useState(0)

  const handleMonthChange = (y, m) => { setYear(y); setMonth(m) }

  const bumpLeaveRefresh = useCallback(() => {
    setLeaveRefreshKey(k => k + 1)
  }, [])

  const handleTabChange = (key) => {
    setActiveKey(key)
    // Tab Nghỉ phép giữ pane cũ → refetch khi mở lại để đồng bộ với bảng công
    if (key === 'leave') bumpLeaveRefresh()
  }

  const tabItems = [
    {
      key: 'timesheet',
      label: <Space><CalendarOutlined />Bảng chấm công</Space>,
      children: (
        <TimesheetMatrix
          employees={employees.filter(e => isInTimesheetMonth(e, year, month))}
          departments={departments}
          year={year}
          month={month}
          onMonthChange={handleMonthChange}
          onTimesheetChanged={bumpLeaveRefresh}
        />
      ),
    },
    {
      key: 'holiday',
      label: <Space><FlagOutlined />Ngày nghỉ - lễ</Space>,
      children: (
        <HolidayTab
          year={year}
          month={month}
          onMonthChange={handleMonthChange}
        />
      ),
    },
    {
      key: 'leave',
      label: <Space><FileTextOutlined />Nghỉ phép</Space>,
      children: (
        <LeaveTab
          employees={employees.filter(e => !e.is_terminated)}
          year={year}
          month={month}
          refreshKey={leaveRefreshKey}
        />
      ),
    },
    {
      key: 'terminated',
      label: <Space><StopOutlined />Nghỉ việc</Space>,
      children: <TerminatedTab employees={employees} />,
    },
    {
      key: 'overtime',
      label: <Space><ClockCircleOutlined />Ngoài giờ (OT)</Space>,
      children: (
        <OvertimeTab
          year={year}
          month={month}
        />
      ),
    },
  ]

  return (
    <div style={{ position: 'relative' }}>
      <div style={{ position: 'absolute', top: 8, right: 0, zIndex: 1 }}>
        <DatePicker
          picker="month"
          value={dayjs(`${year}-${month}-01`)}
          format="MM/YYYY"
          onChange={v => v && handleMonthChange(v.year(), v.month() + 1)}
          allowClear={false}
          style={{ width: 120 }}
        />
      </div>
      <Tabs
        activeKey={activeKey}
        onChange={handleTabChange}
        items={tabItems}
        tabBarStyle={{ marginBottom: 12 }}
      />
    </div>
  )
}

export default AttendanceTab
