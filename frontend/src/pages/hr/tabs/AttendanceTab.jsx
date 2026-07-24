import { useState, useCallback } from 'react'
import { Tabs, Space, DatePicker } from 'antd'
import {
  CalendarOutlined, FileTextOutlined, StopOutlined,
  ClockCircleOutlined, FlagOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import useIsMobile from '../../../hooks/useIsMobile'
import TimesheetMatrix from './attendance/TimesheetMatrix'
import HolidayTab from './attendance/HolidayTab'
import LeaveTab from './attendance/LeaveTab'
import TerminatedTab from './attendance/TerminatedTab'
import OvertimeTab from './attendance/OvertimeTab'
import { isInTimesheetMonth } from './attendance/helpers'
import '../../Maintenance/maintenance.css'

const AttendanceTab = ({ employees, departments }) => {
  const isMobile = useIsMobile()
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

  const monthPicker = (
    <DatePicker
      picker="month"
      value={dayjs(`${year}-${month}-01`)}
      format="MM/YYYY"
      onChange={v => v && handleMonthChange(v.year(), v.month() + 1)}
      allowClear={false}
      size={isMobile ? 'small' : 'middle'}
      style={{ width: isMobile ? 110 : 120 }}
    />
  )

  const tabItems = [
    {
      key: 'timesheet',
      label: <Space size={4}><CalendarOutlined />{isMobile ? 'Chấm công' : 'Bảng chấm công'}</Space>,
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
      label: <Space size={4}><FlagOutlined />{isMobile ? 'Nghỉ lễ' : 'Ngày nghỉ - lễ'}</Space>,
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
      label: <Space size={4}><FileTextOutlined />Nghỉ phép</Space>,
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
      label: <Space size={4}><StopOutlined />Nghỉ việc</Space>,
      children: <TerminatedTab employees={employees} />,
    },
    {
      key: 'overtime',
      label: <Space size={4}><ClockCircleOutlined />{isMobile ? 'OT' : 'Ngoài giờ (OT)'}</Space>,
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
      {!isMobile && (
        <div style={{ position: 'absolute', top: 8, right: 0, zIndex: 1 }}>
          {monthPicker}
        </div>
      )}
      <Tabs
        activeKey={activeKey}
        onChange={handleTabChange}
        items={tabItems}
        size={isMobile ? 'small' : 'middle'}
        tabBarExtraContent={isMobile ? monthPicker : null}
        tabBarStyle={{ marginBottom: 12 }}
      />
    </div>
  )
}

export default AttendanceTab
