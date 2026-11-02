import { useCallback, useEffect, useRef, useState } from 'react'
import { Segmented, Select } from 'antd'
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  FieldTimeOutlined,
  HomeOutlined,
  SyncOutlined,
  TeamOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../utils/api'
import { StatCards } from '../../../components/ui'
import BreakdownTable from '../../maintenanceOverview/components/BreakdownTable'
import { formatDate } from '../../maintenanceOverview/overviewModel'
import '../../constructionOverview/overviewBoard.css'
import '../../maintenanceOverview/maintenanceOverview.css'

/**
 * Màn hình đầu trang Lịch sử (chưa chọn công trình): tổng hợp đợt đã làm trong năm.
 * Đúng hạn / trễ / sớm so với khung đợt chuẩn của hợp đồng (bắt đầu HĐ + chu kỳ × số đợt) —
 * GET /maintenance/history/statistics/?operating_year=
 */
const HistoryOverview = ({ onSelectBuilding, isMobile }) => {
  const [year, setYear] = useState(dayjs().year())
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [buildingView, setBuildingView] = useState('late')
  const seqRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const res = await api.get('/maintenance/history/statistics/', {
        params: { operating_year: year, cache_ttl: 30 },
        timeout: 60000,
      })
      if (seq === seqRef.current) setData(res.data || null)
    } catch {
      if (seq === seqRef.current) setData(null)
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [year])

  useEffect(() => {
    load()
  }, [load])

  const d = data
  const cards = [
    {
      key: 'rounds',
      label: `Đợt đã làm ${year}`,
      value: d?.total,
      tone: 'neutral',
      icon: <HomeOutlined />,
      hint: d ? `${d.done} hoàn thành · ${d.in_progress} đang làm` : null,
    },
    {
      key: 'on_time',
      label: 'Trong khung đợt',
      value: d ? `${d.on_time_rate}%` : null,
      tone: d ? (d.on_time_rate >= 95 ? 'success' : d.on_time_rate >= 85 ? 'warning' : 'danger') : 'neutral',
      icon: <CheckCircleOutlined />,
      hint: d ? `${d.on_time + d.early}/${d.on_time + d.late + d.early} đợt có khung HĐ` : null,
    },
    {
      key: 'late',
      label: 'Làm trễ khung',
      value: d?.late,
      tone: d?.late ? 'danger' : 'neutral',
      icon: <FieldTimeOutlined />,
      hint: d?.late ? `TB ${d.avg_late_days} ngày · lâu nhất ${d.max_late_days} ngày` : 'Không có đợt trễ',
    },
    {
      key: 'early',
      label: 'Làm sớm hơn khung',
      value: d?.early,
      tone: 'neutral',
      icon: <ThunderboltOutlined />,
      hint: 'Trước ngày bắt đầu đợt',
    },
    {
      key: 'in_progress',
      label: 'Đang làm',
      value: d?.in_progress,
      tone: 'info',
      icon: <SyncOutlined />,
    },
  ]

  const buildings = (d?.by_building || []).filter((r) => (buildingView === 'late' ? r.late > 0 : true))

  return (
    <div className="history-ov">
      <div className="history-ov-head">
        <span className="history-ov-note">Chọn công trình ở trên để xem dòng thời gian từng hệ thống, hoặc bấm một dòng bên dưới.</span>
        <Select
          value={year}
          onChange={setYear}
          style={{ width: 110 }}
          options={[0, 1, 2].map((i) => ({ value: dayjs().year() - i, label: `Năm ${dayjs().year() - i}` }))}
        />
      </div>
      <StatCards loading={loading && !d} items={cards} />
      <div className="cov-grid" style={{ marginTop: 12 }}>
        <div className={isMobile ? 'cov-span-12' : 'cov-span-6'}>
          <BreakdownTable
            title="Theo công trình"
            icon={<HomeOutlined />}
            rowKey="building_id"
            loading={loading}
            rows={buildings}
            empty={buildingView === 'late' ? 'Không có công trình nào làm trễ khung' : 'Chưa có đợt nào'}
            extra={
              <Segmented
                size="small"
                value={buildingView}
                onChange={setBuildingView}
                options={[
                  { value: 'late', label: 'Có đợt trễ' },
                  { value: 'all', label: 'Tất cả' },
                ]}
              />
            }
            onRowClick={(r) => onSelectBuilding(r.building_id)}
            columns={[
              {
                key: 'building_name',
                label: 'Công trình',
                render: (r) => (
                  <span className="mo-cell-name">
                    {r.building_name}
                    <em>{r.zone_name}</em>
                  </span>
                ),
              },
              { key: 'rounds', label: 'Đợt', num: true, width: '52px' },
              { key: 'late', label: 'Trễ', num: true, width: '52px', tone: () => 'danger' },
              { key: 'early', label: 'Sớm', num: true, width: '52px' },
              { key: 'last_date', label: 'Gần nhất', width: '92px', render: (r) => formatDate(r.last_date) },
            ]}
          />
        </div>
        <div className={isMobile ? 'cov-span-12' : 'cov-span-6'}>
          <BreakdownTable
            title="Theo người phụ trách"
            icon={<TeamOutlined />}
            rowKey="leader_id"
            loading={loading}
            rows={d?.by_leader || []}
            empty="Chưa có đợt nào"
            extra={<span className="cov-muted"><ClockCircleOutlined /> Trễ = sau hạn đợt theo HĐ</span>}
            columns={[
              { key: 'leader_name', label: 'Người phụ trách' },
              { key: 'rounds', label: 'Đợt', num: true, width: '56px' },
              { key: 'buildings', label: 'CT', num: true, width: '48px' },
              { key: 'late', label: 'Trễ', num: true, width: '48px', tone: () => 'danger' },
              {
                key: 'late_rate',
                label: '% trễ',
                num: true,
                width: '56px',
                render: (r) => `${r.late_rate}%`,
                tone: (r) => (r.late_rate >= 10 ? 'danger' : null),
              },
            ]}
          />
        </div>
      </div>
    </div>
  )
}

export default HistoryOverview
