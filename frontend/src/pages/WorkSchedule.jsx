import { useEffect, useState, useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import {
  Card,
  Table,
  Tag,
  Space,
  Button,
  message,
  Row,
  Col,
  Select,
  DatePicker,
  Empty,
  Tooltip,
  Typography,
} from 'antd'
import {
  CalendarOutlined,
  ReloadOutlined,
  FilterOutlined,
  UserOutlined,
  HomeOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'
import { formatNameWithShift } from './assignments/staffingUtils'

const { RangePicker } = DatePicker
const { Title } = Typography

// Log ngay khi file được load
console.log('[WorkSchedule] File loaded at:', new Date().toISOString())
console.warn('[WorkSchedule] ===== FILE LOADED - CHECK CONSOLE =====')

const WorkSchedule = () => {
  const location = useLocation()
  
  console.log('[WorkSchedule] ===== COMPONENT RENDERED =====', new Date().toISOString())
  console.warn('[WorkSchedule] ===== COMPONENT RENDERED - CHECK CONSOLE =====')
  console.log('[WorkSchedule] Current pathname:', location.pathname)
  
  const [loading, setLoading] = useState(false)
  const [assignments, setAssignments] = useState([])
  const [filterVisible, setFilterVisible] = useState(false)
  const [dateRange, setDateRange] = useState([
    dayjs().startOf('month'),
    dayjs().endOf('month'),
  ])
  const [users, setUsers] = useState([]) // Users list để map user_id với user_name
  
  const getInitialOperatingYear = () => {
    try {
      const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
      if (Number.isFinite(v)) return v
    } catch (_) {}
    return dayjs().year()
  }
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
  
  // Hook useOperatingYears - phải gọi ở top level, không thể trong try-catch
  const { years: operatingYearsList = [] } = useOperatingYears()
  console.log('[WorkSchedule] Operating years loaded:', operatingYearsList.length)
  
  // Fetch users list để map user_id với user_name cho ConstructionWork và Repairs
  useEffect(() => {
    const fetchUsers = async () => {
      try {
        const response = await api.get('/users')
        const usersData = getResponseData(response) || []
        setUsers(Array.isArray(usersData) ? usersData : [])
        console.log('[WorkSchedule] Fetched users:', usersData.length)
      } catch (error) {
        console.error('[WorkSchedule] Error fetching users:', error)
        setUsers([])
      }
    }
    fetchUsers()
  }, [])
  
  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])

  useEffect(() => {
    console.log('[WorkSchedule] useEffect triggered - fetching assignments')
    fetchAssignments()
  }, [dateRange, activeOperatingYear])

  const expandAssignmentsByCalendarDay = (items) => {
    if (!Array.isArray(items) || items.length === 0) return []

    const rangeStart = dateRange?.[0]?.startOf('day') || null
    const rangeEnd = dateRange?.[1]?.endOf('day') || null
    const expanded = []

    items.forEach((item) => {
      const rawStart = item?.execution_date
      if (!rawStart) return

      const startDt = dayjs(rawStart)
      const endDt = item?.end_date ? dayjs(item.end_date) : startDt
      if (!startDt.isValid()) return

      const normalizedEnd = endDt.isValid() ? endDt : startDt
      const startDay = startDt.startOf('day')
      const endDay = normalizedEnd.startOf('day')

      if (rangeStart && endDay.isBefore(rangeStart, 'day')) return
      if (rangeEnd && startDay.isAfter(rangeEnd, 'day')) return

      const calendarDays = Math.max(1, endDay.diff(startDay, 'day') + 1)
      const dailyDays = item?.daily_staffing?.days
      const hasDaily = Array.isArray(dailyDays) && dailyDays.some(
        (d) => (d.assignments || []).length > 0 || (d.user_ids || []).length > 0,
      )
      const usersByDate = {}
      if (hasDaily) {
        dailyDays.forEach((day) => {
          const workDate = day?.work_date ? String(day.work_date).slice(0, 10) : ''
          if (!workDate) return
          const namesById = {}
          ;(day.users || []).forEach((u) => {
            if (u?.id != null) namesById[u.id] = { name: u.name, shift: u.shift }
          })
          if (Array.isArray(day.assignments) && day.assignments.length > 0) {
            usersByDate[workDate] = day.assignments
              .map((a) => {
                const uid = a?.user_id ?? a?.id
                if (uid == null) return null
                const fromUsers = namesById[uid]
                return {
                  user_id: uid,
                  user_name: a?.name || fromUsers?.name || null,
                  shift: a?.shift || fromUsers?.shift || 'full',
                }
              })
              .filter(Boolean)
            return
          }
          usersByDate[workDate] = (day.user_ids || []).map((uid) => ({
            user_id: uid,
            user_name: namesById[uid]?.name || null,
            shift: namesById[uid]?.shift || 'full',
          }))
        })
      }

      for (let i = 0; i < calendarDays; i += 1) {
        const dayDate = startDay.add(i, 'day')
        const dayStart = dayDate.startOf('day')
        const dayEnd = dayDate.endOf('day')
        const dayStr = dayDate.format('YYYY-MM-DD')

        if (rangeStart && dayEnd.isBefore(rangeStart)) continue
        if (rangeEnd && dayStart.isAfter(rangeEnd)) continue

        const rowStart = startDt.isAfter(dayStart) ? startDt : dayStart
        const rowEnd = normalizedEnd.isBefore(dayEnd) ? normalizedEnd : dayEnd

        let dayAssignments = item.assignments
        if (hasDaily) {
          // Đã lập lịch theo ngày: ngày trống không fallback pool → bỏ khỏi lịch
          dayAssignments = usersByDate[dayStr] || []
          if (!dayAssignments.length) continue
        }

        expanded.push({
          ...item,
          id: `${item.id}_day_${dayStr}`,
          original_id: item.original_id || item.id,
          execution_date: rowStart.format('YYYY-MM-DDTHH:mm:ss'),
          end_date: rowEnd.format('YYYY-MM-DDTHH:mm:ss'),
          assignments: dayAssignments,
        })
      }
    })

    return expanded
  }

  const fetchAssignments = async () => {
    try {
      setLoading(true)
      let allData = []
      
      // 1. Fetch Công việc định kỳ (maintenance) và Công việc đột xuất (incident) từ PersonnelTask
      try {
        const params = {
          page_size: 1000, // Lấy nhiều dòng để hiển thị đầy đủ
          full: 1, // Cần daily_staffing để expand NV theo ngày
        }
        
        if (activeOperatingYear) {
          params.operating_year = activeOperatingYear
        }

        // Add date range if selected
        if (dateRange && dateRange.length === 2) {
          params.execution_date_after = dateRange[0].format('YYYY-MM-DD')
          params.execution_date_before = dateRange[1].format('YYYY-MM-DD')
        }
        
        // Fetch cả maintenance và incident (không filter work_type để lấy tất cả)
        const response = await api.get('/personnel/tasks', { params })
        let personnelTasks = getResponseData(response) || []
        
        if (!Array.isArray(personnelTasks)) {
          personnelTasks = []
        }
        
        // Filter chỉ lấy maintenance và incident
        personnelTasks = personnelTasks.filter(task => 
          task.work_type === 'maintenance' || task.work_type === 'incident'
        )
        
        console.log('[WorkSchedule] Fetched PersonnelTasks (maintenance + incident):', personnelTasks.length)
        allData = [...allData, ...personnelTasks]
      } catch (error) {
        console.error('[WorkSchedule] Error fetching personnel tasks:', error)
      }
      
      // 2. Fetch Công việc thi công (ConstructionWork)
      try {
        const constructionParams = {}
        if (dateRange && dateRange.length === 2) {
          constructionParams['date_range[]'] = [
            dateRange[0].format('YYYY-MM-DD'),
            dateRange[1].format('YYYY-MM-DD')
          ]
        }
        
        const constructionResponse = await api.get('/construction-works/', { params: constructionParams })
        const constructionData = getResponseData(constructionResponse) || []
        
        // Transform ConstructionWork to match PersonnelTask format
        const transformedConstructionData = (Array.isArray(constructionData) ? constructionData : []).map(cw => {
          // Lấy đầy đủ nhân viên từ ConstructionWork
          const assignments = []
          
          // Ưu tiên 1: Lấy từ assignments (từ employee_ids JSONField)
          if (cw.assignments && Array.isArray(cw.assignments) && cw.assignments.length > 0) {
            cw.assignments.forEach(a => {
              if (a.user_id && a.user_name) {
                assignments.push({
                  user_id: a.user_id,
                  user_name: a.user_name
                })
              }
            })
          }
          
          // Ưu tiên 2: Lấy từ employee_ids nếu có
          if (assignments.length === 0 && cw.employee_ids && Array.isArray(cw.employee_ids) && cw.employee_ids.length > 0) {
            // Map employee_ids với users list để lấy tên
            cw.employee_ids.forEach(userId => {
              if (userId) {
                const user = users.find(u => u.id === userId)
                assignments.push({
                  user_id: userId,
                  user_name: user?.full_name || cw.employee_name || null
                })
              }
            })
          }
          
          // Fallback: dùng employee (backward compatibility)
          if (assignments.length === 0 && cw.employee) {
            assignments.push({
              user_id: cw.employee_id || cw.employee,
              user_name: cw.employee_name || null
            })
          }
          
          return {
            id: `construction_${cw.id}`,
            execution_date: cw.start_date,
            end_date: cw.end_date,
            building_name: cw.building_name,
            system_type_name: cw.system || null,
            so_thu_tu_dot: null, // ConstructionWork doesn't have đợt
            assignments,
            daily_staffing: cw.daily_staffing || null,
            status: cw.status,
            work_type: 'construction',
            source: 'construction_work',
            leader_name: cw.leader_name || null,
            leader_id: cw.leader_id || cw.leader,
          }
        })
        
        console.log('[WorkSchedule] Fetched ConstructionWorks:', transformedConstructionData.length)
        allData = [...allData, ...transformedConstructionData]
      } catch (error) {
        console.error('[WorkSchedule] Error fetching construction works:', error)
      }
      
      // 3. Fetch Sửa chữa tại công trình (Repairs với repair_location=at_site)
      try {
        const repairParams = { repair_location: 'at_site' }
        if (activeOperatingYear) {
          repairParams.operating_year = activeOperatingYear
        }
        if (dateRange && dateRange.length === 2) {
          repairParams.start_date = dateRange[0].format('YYYY-MM-DD')
          repairParams.end_date = dateRange[1].format('YYYY-MM-DD')
        }
        
        const repairsResponse = await api.get('/repairs/', { params: repairParams })
        const repairsList = getResponseData(repairsResponse) || []
        
        const transformedRepairs = (Array.isArray(repairsList) ? repairsList : []).map(r => {
          const ids = r.assigned_to_ids || []
          const names = r.assigned_to_names || []
          const assignments = ids.map((userId, i) => ({
            user_id: userId,
            user_name: names[i] || null,
            shift: null,
          }))
          
          const buildingName = r.building_name || (r.equipment?.building_name) || (r.equipment?.building?.name) || null
          const rangeEnd = r.actual_return_date || r.expected_return_date || r.receive_date
          
          return {
            id: `repair_${r.id}`,
            execution_date: r.receive_date,
            end_date: rangeEnd,
            incident_execution_datetime: r.receive_date,
            incident_end_datetime: rangeEnd,
            building_name: buildingName,
            system_type_name: r.system_type_name || (r.equipment?.system_type_name) || (r.equipment?.system_type?.name) || null,
            so_thu_tu_dot: null,
            assignments,
            daily_staffing: r.daily_staffing || null,
            status: r.status,
            work_type: 'repair',
            source: 'repair',
            leader_name: r.leader_name || null,
            leader_id: r.leader || r.leader_id || null,
          }
        })
        
        console.log('[WorkSchedule] Fetched Repairs (at_site):', transformedRepairs.length)
        allData = [...allData, ...transformedRepairs]
      } catch (error) {
        console.error('[WorkSchedule] Error fetching repairs:', error)
      }
      
      const expandedData = expandAssignmentsByCalendarDay(allData)

      console.log('[WorkSchedule] ===== TOTAL DATA FETCHED =====')
      console.log('[WorkSchedule] Total raw items:', allData.length)
      console.log('[WorkSchedule] Total expanded items:', expandedData.length)
      console.log('[WorkSchedule] Breakdown:', {
        maintenance: expandedData.filter(d => d.work_type === 'maintenance').length,
        incident: expandedData.filter(d => d.work_type === 'incident').length,
        construction: expandedData.filter(d => d.work_type === 'construction').length,
        repair: expandedData.filter(d => d.work_type === 'repair').length,
      })
      
      setAssignments(expandedData)
    } catch (error) {
      console.error('[WorkSchedule] Error fetching assignments:', error)
      message.error('Lỗi khi tải danh sách công việc')
      setAssignments([])
    } finally {
      setLoading(false)
    }
  }

  // Nhóm dữ liệu theo Ngày, Nhân viên, Công trình, Đợt
  // Nếu các trường này giống nhau thì gom thành 1 dòng, Hệ thống hiển thị đầy đủ dạng tag
  const groupedTableData = useMemo(() => {
    console.log('[WorkSchedule] ===== STARTING GROUPING =====')
    console.log('[WorkSchedule] Assignments count:', assignments.length)
    
    if (!assignments || assignments.length === 0) {
      console.log('[WorkSchedule] No assignments to group')
      return []
    }
    
    const grouped = {}
    
    assignments.forEach((assignment, index) => {
      if (!assignment.execution_date) {
        console.log(`[WorkSchedule] Assignment ${index} skipped: no execution_date`)
        return
      }
      
      // Format ngày: YYYY-MM-DD để so sánh (chỉ so sánh ngày, không so sánh giờ)
      // Xử lý timezone đúng cách với dayjs
      const execDate = dayjs(assignment.execution_date)
      if (!execDate.isValid()) {
        console.warn(`[WorkSchedule] Assignment ${assignment.id} has invalid date:`, assignment.execution_date)
        return
      }
      const dateKey = execDate.format('YYYY-MM-DD')
      
      // Normalize building name (trim)
      const buildingName = (assignment.building_name || '').trim() || '-'
      
      // Normalize dot (convert sang string và trim để so sánh nhất quán)
      const dot = assignment.so_thu_tu_dot != null ? String(assignment.so_thu_tu_dot).trim() : '-'
      
      // Lấy tất cả nhân viên từ assignments array
      const employees = Array.isArray(assignment.assignments) ? assignment.assignments : []
      
      // Tạo danh sách user_id đã sắp xếp để so sánh (ưu tiên user_id hơn user_name)
      const employeeIds = employees
        .map(emp => {
          const userId = emp?.user_id || emp?.user?.id || emp?.id
          return userId != null ? String(userId) : null
        })
        .filter(id => id !== null && id !== '')
        .sort((a, b) => parseInt(a) - parseInt(b)) // Sắp xếp số để đảm bảo thứ tự nhất quán
        .join('|') // Dùng | để phân tách
      
      // Fallback: nếu không có user_id, dùng user_name
      const employeeNames = employees
        .map(emp => {
          const name = emp?.user_name || emp?.user?.full_name || emp?.full_name || ''
          return name.trim()
        })
        .filter(name => name !== '')
        .sort() // Sắp xếp để đảm bảo thứ tự nhất quán
        .join('|')
      
      // Tạo key để nhóm: date-employees-building-dot
      // Ưu tiên dùng employeeIds, fallback về employeeNames nếu không có
      const employeeKey = employeeIds || employeeNames || '-'
      const groupKey = `${dateKey}|${employeeKey}|${buildingName}|${dot}`
      
      // Log chi tiết cho tất cả assignments (không chỉ 5 đầu tiên)
      console.log(`[WorkSchedule] Assignment ${index} (ID: ${assignment.id}):`, {
        execution_date: assignment.execution_date,
        dateKey,
        buildingName,
        dot,
        employeeIds,
        employeeNames,
        employeeKey,
        groupKey,
        system_type_name: assignment.system_type_name,
        assignments_count: employees.length,
        assignments: employees.map(e => ({ user_id: e?.user_id, user_name: e?.user_name })),
      })
      
      if (!grouped[groupKey]) {
        // Lấy thông tin ngày giờ từ item đầu tiên trong nhóm
        const executionDate = dayjs(assignment.execution_date)
        const endDate = assignment.end_date ? dayjs(assignment.end_date) : null
        
        // Lấy danh sách nhân viên duy nhất (loại bỏ trùng lặp)
        const uniqueEmployees = []
        const seenEmployeeIds = new Set()
        employees.forEach(emp => {
          const userId = emp?.user_id || emp?.user?.id || emp?.id
          const userName = emp?.user_name || emp?.user?.full_name || emp?.full_name || '-'
          const shift = emp?.shift || null
          
          if (userId && !seenEmployeeIds.has(userId)) {
            seenEmployeeIds.add(userId)
            uniqueEmployees.push({
              user_id: userId,
              user_name: userName,
              shift,
            })
          } else if (!userId && userName !== '-') {
            // Nếu không có user_id nhưng có tên, vẫn thêm vào
            uniqueEmployees.push({
              user_id: null,
              user_name: userName,
              shift,
            })
          }
        })
        
        grouped[groupKey] = {
          key: groupKey,
          date: dateKey,
          executionDate: executionDate,
          endDate: endDate,
          employees: uniqueEmployees, // Danh sách nhân viên duy nhất
          employeeNames: employeeNames || '-',
          building: buildingName,
          dot: dot === '-' ? null : dot,
          systems: [], // Sẽ thu thập tất cả hệ thống
          status: assignment.status,
          workType: assignment.work_type,
          items: [], // Lưu tất cả items trong nhóm
        }
        
        console.log(`[WorkSchedule] ✓ Created NEW group: ${groupKey}`, {
          dateKey,
          employeeKey,
          buildingName,
          dot,
        })
      } else {
        console.log(`[WorkSchedule] → Using EXISTING group: ${groupKey}`, {
          currentItemsCount: grouped[groupKey].items.length,
          currentSystems: grouped[groupKey].systems,
        })
      }
      
      // Thêm item vào nhóm (tránh trùng lặp theo id)
      const existingItem = grouped[groupKey].items.find(
        (item) => item.id === assignment.id
      )
      if (!existingItem) {
        grouped[groupKey].items.push(assignment)
        
        // Thu thập hệ thống từ item này (loại bỏ trùng lặp)
        const systemName = assignment.system_type_name
        if (systemName && systemName.trim() && !grouped[groupKey].systems.includes(systemName.trim())) {
          grouped[groupKey].systems.push(systemName.trim())
          console.log(`[WorkSchedule] ✓ Added system "${systemName.trim()}" to group ${groupKey}. Total systems now: ${grouped[groupKey].systems.length}, Total items: ${grouped[groupKey].items.length}`)
        } else {
          console.log(`[WorkSchedule] System "${systemName}" already exists in group ${groupKey}`)
        }
      } else {
        console.log(`[WorkSchedule] ⚠ Assignment ${assignment.id} already in group ${groupKey}`)
      }
    })
    
    // Chuyển đổi thành array và sắp xếp theo ngày (mới nhất trước)
    const result = Object.values(grouped).sort((a, b) => {
      const aDate = a.executionDate ? a.executionDate.valueOf() : 0
      const bDate = b.executionDate ? b.executionDate.valueOf() : 0
      return bDate - aDate
    })
    
    // Debug: Log để kiểm tra
    console.log('[WorkSchedule] ===== GROUPING RESULTS =====')
    console.log('[WorkSchedule] Total assignments:', assignments.length)
    console.log('[WorkSchedule] Grouped rows:', result.length)
    console.log('[WorkSchedule] All groups:', result.map(g => ({
      key: g.key,
      building: g.building,
      dot: g.dot,
      employees: g.employeeNames,
      systems: g.systems,
      itemsCount: g.items.length,
      itemIds: g.items.map(i => i.id),
    })))
    
    return result
  }, [assignments])

  // Debug: Hiển thị thông tin trên UI
  const debugInfo = useMemo(() => {
    return {
      assignmentsCount: assignments.length,
      groupedCount: groupedTableData.length,
      timestamp: new Date().toLocaleTimeString(),
      // Thêm thông tin chi tiết về groups
      groupsWithMultipleItems: groupedTableData.filter(g => g.items.length > 1).length,
      totalItemsInGroups: groupedTableData.reduce((sum, g) => sum + g.items.length, 0),
    }
  }, [assignments.length, groupedTableData.length, groupedTableData])

  // Log ngay khi có dữ liệu
  useEffect(() => {
    if (assignments.length > 0) {
      console.log('[WorkSchedule] ===== DATA LOADED =====')
      console.log('[WorkSchedule] Assignments count:', assignments.length)
      console.log('[WorkSchedule] Grouped count:', groupedTableData.length)
      console.log('[WorkSchedule] Groups with multiple items:', debugInfo.groupsWithMultipleItems)
      console.log('[WorkSchedule] Sample assignments:', assignments.slice(0, 3))
    }
  }, [assignments.length, groupedTableData.length, debugInfo.groupsWithMultipleItems])

  try {
    return (
      <div style={{ padding: '0 8px' }}>
        <Title level={4} style={{ marginBottom: 16 }}>
          <CalendarOutlined style={{ marginRight: 8 }} />
          Lịch Công Tác
          <span style={{ fontSize: '12px', color: '#999', marginLeft: '16px' }}>
            (Debug: {debugInfo.assignmentsCount} assignments → {debugInfo.groupedCount} rows, {debugInfo.groupsWithMultipleItems} groups có nhiều items)
          </span>
        </Title>
        
        {/* Debug panel - tạm thời để kiểm tra */}
        {assignments.length > 0 && groupedTableData.length > 0 && (
          <div style={{ 
            marginBottom: 16, 
            padding: '8px', 
            backgroundColor: '#f0f0f0', 
            borderRadius: '4px',
            fontSize: '12px'
          }}>
            <strong>Debug Info:</strong> {assignments.length} assignments → {groupedTableData.length} groups. 
            {debugInfo.groupsWithMultipleItems > 0 ? (
              <span style={{ color: 'green' }}> ✓ {debugInfo.groupsWithMultipleItems} groups đã được nhóm</span>
            ) : (
              <span style={{ color: 'red' }}> ✗ Chưa có group nào được nhóm (tất cả groups chỉ có 1 item)</span>
            )}
          </div>
        )}
        
        <Card>
        <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <Space wrap>
            <Button
              icon={<FilterOutlined />}
              onClick={() => setFilterVisible(!filterVisible)}
            >
              Bộ lọc
            </Button>
            <Button icon={<ReloadOutlined />} onClick={fetchAssignments} loading={loading}>
              Tải lại
            </Button>
          </Space>
        </div>

        {filterVisible && (
          <Card size="small" style={{ marginBottom: 16, backgroundColor: '#fafafa' }}>
            <Row gutter={[12, 12]} align="middle">
              <Col xs={24} sm={12} md={8}>
                <Space direction="vertical" style={{ width: '100%' }}>
                  <span>Khoảng thời gian:</span>
                  <RangePicker
                    style={{ width: '100%' }}
                    value={dateRange}
                    onChange={(dates) => {
                      if (dates && dates.length === 2) {
                        setDateRange(dates)
                      } else {
                        setDateRange([
                          dayjs().startOf('month'),
                          dayjs().endOf('month'),
                        ])
                      }
                    }}
                    format="DD/MM/YYYY"
                  />
                </Space>
              </Col>
              <Col xs={24} sm={12} md={8}>
                <Space direction="vertical" style={{ width: '100%' }}>
                  <span>Năm vận hành:</span>
                  <Select
                    style={{ width: '100%' }}
                    value={activeOperatingYear}
                    onChange={setActiveOperatingYear}
                    options={operatingYearsList.map((year) => ({
                      label: year,
                      value: year,
                    }))}
                  />
                </Space>
              </Col>
            </Row>
          </Card>
        )}

        <Table
          rowKey="key"
          columns={[
            {
              title: 'STT',
              key: 'stt',
              width: 60,
              align: 'center',
              render: (_, __, index) => index + 1,
            },
            {
              title: 'Ngày',
              key: 'date',
              width: 200,
              render: (_, record) => {
                const execDate = record.executionDate
                const endDate = record.endDate
                
                if (!execDate) return '-'
                
                const dateStr = execDate.format('DD/MM/YYYY')
                const timeStr = execDate.format('HH:mm')
                const endTimeStr = endDate && endDate.isValid() ? endDate.format('HH:mm') : null
                
                return (
                  <div>
                    <div>{dateStr}</div>
                    {timeStr && (
                      <div style={{ fontSize: '12px', color: '#666' }}>
                        {timeStr}{endTimeStr ? `-${endTimeStr}` : ''}
                      </div>
                    )}
                  </div>
                )
              },
            },
            {
              title: 'Nhân viên',
              key: 'employees',
              width: 200,
              render: (_, record) => {
                const employees = record.employees || []
                if (employees.length === 0) return '-'
                
                return (
                  <Space wrap>
                    {employees.map((emp, idx) => (
                      <Tag key={idx} icon={<UserOutlined />} color="green">
                        {formatNameWithShift(emp.user_name ?? emp, emp.shift) || '-'}
                      </Tag>
                    ))}
                  </Space>
                )
              },
            },
            {
              title: 'Công trình',
              key: 'building',
              width: 200,
              render: (_, record) => (
                <Space>
                  <HomeOutlined />
                  <span>{record.building}</span>
                </Space>
              ),
            },
            {
              title: 'Hệ thống',
              key: 'systems',
              width: 300,
              render: (_, record) => {
                const systems = record.systems || []
                if (systems.length === 0) return '-'
                
                return (
                  <Space wrap>
                    {systems.map((system, idx) => (
                      <Tag key={idx} color="blue">
                        {system}
                      </Tag>
                    ))}
                  </Space>
                )
              },
            },
            {
              title: 'Đợt',
              key: 'dot',
              width: 80,
              align: 'center',
              render: (_, record) => {
                if (!record.dot) return '-'
                return <Tag color="orange">Đợt {record.dot}</Tag>
              },
            },
            {
              title: 'Trạng thái',
              key: 'status',
              width: 150,
              render: (_, record) => {
                const status = record.status
                const statusMap = {
                  'pending': { label: 'Chưa bắt đầu', color: 'default' },
                  'in_progress': { label: 'Đang thực hiện', color: 'processing' },
                  'completed': { label: 'Hoàn thành', color: 'success' },
                  'cancelled': { label: 'Đã hủy', color: 'error' },
                }
                const statusInfo = statusMap[status] || { label: status, color: 'default' }
                return <Tag color={statusInfo.color}>{statusInfo.label}</Tag>
              },
            },
            {
              title: 'Loại thực hiện',
              key: 'workType',
              width: 120,
              render: (_, record) => {
                const workType = record.workType
                const workTypeMap = {
                  'maintenance': { label: 'Bảo trì', color: 'blue' },
                  'incident': { label: 'Sự cố', color: 'red' },
                  'construction': { label: 'Thi công', color: 'green' },
                }
                const workTypeInfo = workTypeMap[workType] || { label: workType, color: 'default' }
                return <Tag color={workTypeInfo.color}>{workTypeInfo.label}</Tag>
              },
            },
          ]}
          dataSource={groupedTableData}
          loading={loading}
          pagination={{
            pageSize: 20,
            showSizeChanger: true,
            showTotal: (total) => `Tổng ${total} dòng`,
            pageSizeOptions: ['10', '20', '50', '100'],
          }}
          scroll={{ x: 1200 }}
          locale={{ emptyText: <Empty description="Chưa có dữ liệu" /> }}
        />
        </Card>
      </div>
    )
  } catch (error) {
    console.error('[WorkSchedule] Component error:', error)
    return (
      <div style={{ padding: '20px' }}>
        <Title level={4}>Lỗi khi tải trang Lịch Công Tác</Title>
        <p>Chi tiết lỗi: {error.message}</p>
        <pre>{error.stack}</pre>
      </div>
    )
  }
}

export default WorkSchedule
