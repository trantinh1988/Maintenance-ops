import { useState, useEffect } from 'react'
import { Card } from 'antd'
import api, { getResponseData } from '../../utils/api'
import { isEmployeeProfile } from '../../utils/rolePermissions'
import AttendanceTab from './tabs/AttendanceTab'

// Bảng chấm công: lấy NV từ mọi phòng ban, ngoại trừ "Đội ngoài" và "Giám đốc" (không phân biệt hoa thường)
const EXCLUDED_DEPTS = ['đội ngoài', 'giám đốc']
const isTimesheetDept = (dept) => {
  const name = dept?.toLowerCase?.().trim?.()
  return Boolean(name) && !EXCLUDED_DEPTS.includes(name)
}

const AttendancePage = () => {
  const [employees, setEmployees] = useState([])
  const [departments, setDepartments] = useState([])

  useEffect(() => {
    Promise.all([
      api.get('/users/'),
      api.get('/departments/'),
    ]).then(([usersRes, deptsRes]) => {
      const usersData = getResponseData(usersRes)
      const usersAll = Array.isArray(usersData) ? usersData : usersData?.results || []
      // Hồ sơ có mã NV — không lấy tài khoản Quản trị trùng vai trò kỹ thuật viên
      setEmployees(usersAll.filter(u =>
        isEmployeeProfile(u) &&
        isTimesheetDept(u.department)
      ))

      const deptsData = getResponseData(deptsRes)
      const deptsAll = Array.isArray(deptsData) ? deptsData : deptsData?.results || []
      setDepartments(deptsAll.filter(d => isTimesheetDept(d.name)))
    }).catch(() => {})
  }, [])

  return (
    <div style={{ padding: '0 4px' }}>
      <Card style={{ borderRadius: 12 }} styles={{ body: { padding: '12px 16px' } }}>
        <AttendanceTab employees={employees} departments={departments} />
      </Card>
    </div>
  )
}

export default AttendancePage
