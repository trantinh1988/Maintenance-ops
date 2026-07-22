import { useEffect, useState } from 'react'
import { Button, Empty, Table } from 'antd'
import { DownOutlined, UpOutlined } from '@ant-design/icons'
import { getDailyStaffingDetailRows } from '../exportReportUtils'
import { formatPersonDaysNumber } from '../staffingUtils'

/**
 * Nút hiện/ẩn danh sách ngày công trong modal chi tiết.
 */
const DailyLaborDetailPanel = ({ record, users = [], defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen)
  const rows = getDailyStaffingDetailRows(record, { users })

  useEffect(() => {
    setOpen(defaultOpen)
  }, [record?.id, defaultOpen])

  if (!record) return null

  return (
    <div style={{ marginTop: 4 }}>
      <Button
        type="link"
        size="small"
        icon={open ? <UpOutlined /> : <DownOutlined />}
        onClick={() => setOpen((v) => !v)}
        style={{ paddingLeft: 0 }}
      >
        {open ? 'Ẩn danh sách ngày công' : 'Hiện danh sách ngày công'}
        {rows.length > 0 ? ` (${rows.length} ngày)` : ''}
      </Button>

      {open && (
        <div style={{ marginTop: 8 }}>
          {rows.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="Chưa có lịch phân công theo ngày"
              style={{ margin: '8px 0' }}
            />
          ) : (
            <Table
              size="small"
              rowKey="workDate"
              pagination={false}
              dataSource={rows}
              columns={[
                {
                  title: 'Ngày',
                  dataIndex: 'dateLabel',
                  width: 100,
                  render: (_, row) => `Ngày ${row.shortLabel}`,
                },
                {
                  title: 'Nhân sự',
                  dataIndex: 'names',
                  render: (_, row) =>
                    (row.people || []).length > 0 ? (
                      <div>
                        {(row.people || []).map((p) => (
                          <div key={`${row.workDate}-${p.userId}`}>
                            {p.displayName}
                            <span style={{ color: '#8c8c8c', marginLeft: 6 }}>
                              {formatPersonDaysNumber(p.weight)} NC
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      row.names
                    ),
                },
                {
                  title: 'Ca',
                  key: 'shifts',
                  width: 72,
                  align: 'center',
                  render: (_, row) =>
                    (row.people || []).map((p) => p.shiftShort).join(' · ') || '—',
                },
                {
                  title: 'Số NS',
                  dataIndex: 'headcount',
                  width: 64,
                  align: 'center',
                },
                {
                  title: 'Ngày công',
                  dataIndex: 'personDays',
                  width: 88,
                  align: 'center',
                  render: (v) => formatPersonDaysNumber(v),
                },
              ]}
            />
          )}
        </div>
      )}
    </div>
  )
}

export default DailyLaborDetailPanel
