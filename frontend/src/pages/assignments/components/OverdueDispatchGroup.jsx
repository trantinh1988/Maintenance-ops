import { useMemo, useState } from 'react'
import { Button } from 'antd'
import { DownOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import { overdueUnplannedSites } from '../maintenanceQueueModel'

const SHOWN = 5

/**
 * Nhóm đầu hàng đợi Điều phối bảo trì: «Quá hạn chưa điều phối · N công trình» (lộ trình D1).
 * Thu gọn mặc định; mở ra = 5 công trình quá hạn lâu nhất + «Xem tất cả» (bảng Cần điều phối có sẵn).
 */
export default function OverdueDispatchGroup({ rows, count, canCreate, onDispatch, onShowAll }) {
  const [open, setOpen] = useState(false)
  const sites = useMemo(() => overdueUnplannedSites(rows), [rows])
  const total = count ?? sites.length
  if (!total) return null
  return (
    <div className="dispatch-overdue-group">
      <button type="button" className="dispatch-overdue-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? <DownOutlined /> : <RightOutlined />}
        <span className="dispatch-overdue-title">Quá hạn chưa điều phối</span>
        <span className="dispatch-overdue-count">{total} công trình</span>
      </button>
      {open && (
        <div className="dispatch-overdue-body">
          {sites.slice(0, SHOWN).map((site) => (
            <div key={site.key} className="dispatch-overdue-row">
              <div className="dispatch-overdue-main">
                <div className="dispatch-overdue-name">{site.buildingName}</div>
                <div className="dispatch-overdue-sub">
                  {[site.zoneName, site.rows.map((r) => r.system_type_name).join(', ')].filter(Boolean).join(' · ')}
                </div>
              </div>
              <span className="dispatch-overdue-days">
                {site.days != null ? `Quá ${Math.abs(site.days)} ngày` : 'Quá hạn'}
                {site.missed > 1 ? ` · trễ ${site.missed} đợt` : ''}
              </span>
              {canCreate ? (
                <Button size="small" type="primary" ghost icon={<PlusOutlined />} onClick={() => onDispatch(site.rows[0])}>
                  Điều phối
                </Button>
              ) : null}
            </div>
          ))}
          <Button type="link" size="small" onClick={onShowAll}>Xem tất cả {total} công trình →</Button>
        </div>
      )}
    </div>
  )
}
