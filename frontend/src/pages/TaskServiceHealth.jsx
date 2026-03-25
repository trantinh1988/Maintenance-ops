import { useEffect, useState } from 'react'
import { Card, Typography, Spin, Alert, Button, Space } from 'antd'
import { ArrowLeftOutlined, ReloadOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import taskApi from '../utils/taskApi'

export default function TaskServiceHealth() {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const { data: body } = await taskApi.get('/health')
      setData(body)
    } catch (e) {
      setError(e.response?.data || e.message)
      setData(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  return (
    <div style={{ padding: 24 }}>
      <Card
        title="Sức khỏe Task service"
        extra={
          <Space>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/tasks')}>
              Danh sách Task
            </Button>
            <Button icon={<ReloadOutlined />} onClick={load}>
              Làm mới
            </Button>
          </Space>
        }
      >
        <Typography.Paragraph type="secondary">
          Kiểm tra Redis và SQLite của microservice Task. Endpoint công khai, không cần đăng nhập Task API
          (health vẫn đi qua cùng origin).
        </Typography.Paragraph>
        {loading && <Spin />}
        {error && <Alert type="error" message={typeof error === 'string' ? error : JSON.stringify(error)} />}
        {!loading && data && (
          <pre style={{ background: '#f5f5f5', padding: 16, borderRadius: 8, overflow: 'auto' }}>
            {JSON.stringify(data, null, 2)}
          </pre>
        )}
      </Card>
    </div>
  )
}
