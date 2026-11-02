import { Card, Empty, Tooltip } from 'antd'
import { ApartmentOutlined, CalendarOutlined, CheckSquareOutlined, ProjectOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { daysLeftTone, formatDaysLeft, toneColor } from '../overviewModel'

const KIND = {
  project: { label: 'Dự án', icon: <ProjectOutlined /> },
  project_task: { label: 'Công việc dự án', icon: <CheckSquareOutlined /> },
  construction: { label: 'Hạng mục nhỏ', icon: <ApartmentOutlined /> },
}

/** Mốc kết thúc trong 14 ngày tới, gom theo ngày. */
const DeadlineList = ({ items = [], days = 14, loading, onOpen }) => {
  const groups = []
  items.forEach((item) => {
    const last = groups[groups.length - 1]
    if (last && last.date === item.date) last.items.push(item)
    else groups.push({ date: item.date, days: item.days_left, items: [item] })
  })

  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !items.length}
      title={
        <span className="cov-card-title">
          <CalendarOutlined /> Mốc {days} ngày tới
          {items.length > 0 && <span className="cov-card-count">{items.length}</span>}
        </span>
      }
    >
      {items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`Không có mốc kết thúc trong ${days} ngày tới`} />
      ) : (
        <div className="cov-deadlines">
          {groups.map((g) => (
            <div key={g.date} className="cov-deadline-group">
              <div className="cov-deadline-date" style={{ color: toneColor(daysLeftTone(g.days)) }}>
                {formatDaysLeft(g.days)}
                <span className="cov-muted"> · {dayjs(g.date).format('ddd DD/MM')}</span>
              </div>
              {g.items.map((item) => {
                const kind = KIND[item.kind] || KIND.project
                return (
                  <button
                    key={`${item.kind}-${item.id}`}
                    type="button"
                    className="cov-deadline"
                    onClick={() => onOpen(item)}
                  >
                    <Tooltip title={kind.label}>
                      <span className={`cov-deadline-icon is-${item.kind}`}>{kind.icon}</span>
                    </Tooltip>
                    <span className="cov-deadline-body">
                      <span className="cov-deadline-title">{item.title}</span>
                      {item.sub && <span className="cov-deadline-sub">{item.sub}</span>}
                    </span>
                    {item.progress != null && <span className="cov-deadline-progress">{item.progress}%</span>}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

export default DeadlineList
