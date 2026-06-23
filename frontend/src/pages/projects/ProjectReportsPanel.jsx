import { useEffect, useState } from 'react'
import { Card, Tabs, Table, Statistic, Row, Col, DatePicker, Button, Space, message } from 'antd'
import { FileExcelOutlined, ReloadOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../utils/api'

const exportCsv = (filename, rows, headers) => {
  const lines = [headers.join(',')]
  rows.forEach((row) => {
    lines.push(headers.map((h) => `"${String(row[h] ?? '').replace(/"/g, '""')}"`).join(','))
  })
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  URL.revokeObjectURL(link.href)
}

const ProjectReportsPanel = () => {
  const [weekly, setWeekly] = useState(null)
  const [monthly, setMonthly] = useState(null)
  const [loadingW, setLoadingW] = useState(false)
  const [loadingM, setLoadingM] = useState(false)
  const [weekPick, setWeekPick] = useState(dayjs())
  const [monthPick, setMonthPick] = useState(dayjs())

  const fetchWeekly = async () => {
    try {
      setLoadingW(true)
      const startDate = weekPick.startOf('week').format('YYYY-MM-DD')
      const res = await api.get('/projects/reports/weekly/', { params: { start_date: startDate } })
      setWeekly(getResponseObject(res))
    } catch (e) {
      message.error('Không tải được báo cáo tuần')
    } finally {
      setLoadingW(false)
    }
  }

  const fetchMonthly = async () => {
    try {
      setLoadingM(true)
      const month = monthPick.format('YYYY-MM')
      const res = await api.get('/projects/reports/monthly/', { params: { month } })
      setMonthly(getResponseObject(res))
    } catch (e) {
      message.error('Không tải được báo cáo tháng')
    } finally {
      setLoadingM(false)
    }
  }

  useEffect(() => {
    fetchWeekly()
  }, [weekPick])

  useEffect(() => {
    fetchMonthly()
  }, [monthPick])

  const weeklyUserCols = [
    { title: 'Nhân sự', dataIndex: 'full_name', key: 'full_name' },
    { title: 'Hoàn thành', dataIndex: 'completed', key: 'completed' },
  ]

  const monthlyProjectCols = [
    { title: 'Mã', dataIndex: 'project_code', key: 'project_code' },
    { title: 'Dự án', dataIndex: 'project_name', key: 'project_name' },
    { title: 'Hoàn thành', dataIndex: 'completed', key: 'completed' },
  ]

  return (
    <Tabs
      items={[
        {
          key: 'weekly',
          label: 'Báo cáo tuần',
          children: (
            <Card loading={loadingW}>
              <Space style={{ marginBottom: 16 }} wrap>
                <DatePicker picker="week" value={weekPick} onChange={(v) => v && setWeekPick(v)} />
                <Button icon={<ReloadOutlined />} onClick={fetchWeekly}>
                  Tải lại
                </Button>
                {weekly && (
                  <Button
                    icon={<FileExcelOutlined />}
                    onClick={() =>
                      exportCsv(
                        `bao-cao-du-an-tuan-${weekly.start_date}.csv`,
                        weekly.by_user_completed || [],
                        ['full_name', 'completed']
                      )
                    }
                  >
                    Xuất CSV
                  </Button>
                )}
              </Space>
              {weekly && (
                <>
                  <Row gutter={16} style={{ marginBottom: 16 }}>
                    <Col span={6}>
                      <Statistic title="Tạo mới" value={weekly.tasks_created} />
                    </Col>
                    <Col span={6}>
                      <Statistic title="Hoàn thành" value={weekly.tasks_completed} />
                    </Col>
                    <Col span={6}>
                      <Statistic title="Đến hạn tuần" value={weekly.tasks_due_this_week} />
                    </Col>
                    <Col span={6}>
                      <Statistic title="Trễ hạn" value={weekly.overdue_at_end} valueStyle={{ color: '#cf1322' }} />
                    </Col>
                  </Row>
                  <Table
                    size="small"
                    rowKey="user_id"
                    columns={weeklyUserCols}
                    dataSource={weekly.by_user_completed || []}
                    pagination={false}
                  />
                </>
              )}
            </Card>
          ),
        },
        {
          key: 'monthly',
          label: 'Báo cáo tháng',
          children: (
            <Card loading={loadingM}>
              <Space style={{ marginBottom: 16 }} wrap>
                <DatePicker picker="month" value={monthPick} onChange={(v) => v && setMonthPick(v)} />
                <Button icon={<ReloadOutlined />} onClick={fetchMonthly}>
                  Tải lại
                </Button>
                {monthly && (
                  <Button
                    icon={<FileExcelOutlined />}
                    onClick={() =>
                      exportCsv(
                        `bao-cao-du-an-thang-${monthly.start_date?.slice(0, 7)}.csv`,
                        monthly.by_project || [],
                        ['project_code', 'project_name', 'completed']
                      )
                    }
                  >
                    Xuất CSV
                  </Button>
                )}
              </Space>
              {monthly && (
                <>
                  <Row gutter={16} style={{ marginBottom: 16 }}>
                    <Col span={6}>
                      <Statistic title="Tạo mới" value={monthly.tasks_created} />
                    </Col>
                    <Col span={6}>
                      <Statistic title="Hoàn thành" value={monthly.tasks_completed} />
                    </Col>
                    <Col span={6}>
                      <Statistic
                        title="Tỷ lệ HT (toàn hệ thống)"
                        value={monthly.completion_rate_overall}
                        suffix="%"
                      />
                    </Col>
                  </Row>
                  <Table
                    size="small"
                    rowKey="project_id"
                    columns={monthlyProjectCols}
                    dataSource={monthly.by_project || []}
                    pagination={false}
                  />
                </>
              )}
            </Card>
          ),
        },
      ]}
    />
  )
}

export default ProjectReportsPanel
