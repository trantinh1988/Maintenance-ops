import { useState, useEffect } from 'react'
import { Card } from 'antd'
import api, { getResponseData } from '../../utils/api'
import KPITab from './tabs/KPITab'

const KPIPage = () => {
  const [departments, setDepartments] = useState([])

  useEffect(() => {
    api.get('/departments/').then(res => {
      const data = getResponseData(res)
      setDepartments(Array.isArray(data) ? data : data?.results || [])
    }).catch(() => {})
  }, [])

  return (
    <div style={{ padding: '0 4px' }}>
      <Card style={{ borderRadius: 12 }} styles={{ body: { padding: '12px 16px' } }}>
        <KPITab departments={departments} />
      </Card>
    </div>
  )
}

export default KPIPage
