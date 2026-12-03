import { useEffect, useState } from 'react'
import { Button, Empty, Spin, Tag } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../utils/api'

/**
 * Sự cố lặp lại gom theo công trình + hệ thống (lộ trình E11) — `GET /incidents/repeat-groups/`, cùng tập
 * `?attention=repeat`. Mỗi nhóm: số lần, lần gần nhất, người xử lý gần nhất; nút «Tạo việc xử lý gốc»
 * (mở form Sự cố điền sẵn) hoặc việc xử lý gốc đang mở.
 */
export default function RepeatGroupsPanel({ canCreate, onCreateRoot, onOpenIncident, reloadKey }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let alive = true
    setLoading(true)
    api.get('/incidents/repeat-groups/')
      .then((res) => { if (alive) setData(res.data) })
      .catch(() => { if (alive) setData({ groups: [] }) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [reloadKey])

  const groups = data?.groups || []
  const windowDays = data?.window_days || 90
  return (
    <section className="incidents-view-card incident-repeat-panel">
      <div className="incident-repeat-head">
        <strong>Theo công trình · hệ thống</strong>
        <span className="incident-repeat-muted">{groups.length} nhóm lặp lại trong {windowDays} ngày</span>
      </div>
      <Spin spinning={loading}>
        {groups.length === 0 && !loading ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có sự cố lặp lại" />
        ) : (
          <ul className="incident-repeat-list">
            {groups.map((g) => (
              <li key={g.key} className="incident-repeat-row">
                <div className="incident-repeat-main">
                  <div className="incident-repeat-name">{g.building_name} · {g.system_type_name || 'Chưa rõ hệ thống'}</div>
                  <div className="incident-repeat-muted">
                    Lần gần nhất {g.last_reported_at ? dayjs(g.last_reported_at).format('DD/MM/YYYY') : '—'}
                    {g.last_leader_name ? ` · ${g.last_leader_name}` : ''}
                  </div>
                </div>
                <Tag bordered={false} color="orange">{g.count} lần</Tag>
                {g.root_task ? (
                  <Button size="small" onClick={() => onOpenIncident(g.root_task.id)}>
                    Đang xử lý gốc: {g.root_task.title}
                  </Button>
                ) : canCreate ? (
                  <Button size="small" type="primary" ghost icon={<PlusOutlined />}
                    onClick={() => onCreateRoot(g, data?.root_prefix, windowDays)}>
                    Tạo việc xử lý gốc
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Spin>
    </section>
  )
}
