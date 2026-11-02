import { Button, Popover } from 'antd'
import { QuestionCircleOutlined } from '@ant-design/icons'
import { GRADE_LABEL, KPI_PARTS, LEAD_WEIGHTS, MIN_KPI_DAYS, WORKER_WEIGHTS } from './kpiModel'

const content = (
  <div className="sas-kpi-method">
    <p><b>Điểm KPI (0–100)</b> = 3 phần, chỉ tính phần đã diễn ra tới hôm nay. Bộ lọc nguồn / vai trò không đổi điểm. Kỳ dưới {MIN_KPI_DAYS} ngày công (vd. Hôm nay) không chấm điểm.</p>
    <ol>
      {KPI_PARTS.map((p) => (
        <li key={p.key}><b>{p.label} ({p.max}đ)</b>: {p.explain}</li>
      ))}
    </ol>
    <div className="sas-kpi-weights">
      <div>
        <b>Hệ số thực hiện</b>
        {WORKER_WEIGHTS.map(([label, w]) => <div key={label}>{label}: {w}</div>)}
      </div>
      <div>
        <b>Hệ số phụ trách</b>
        {LEAD_WEIGHTS.map(([label, w]) => <div key={label}>{label}: {w}</div>)}
      </div>
    </div>
    <p className="sas-kpi-grades">
      Xếp loại: {Object.entries(GRADE_LABEL).map(([g, l]) => `${g} ${l}`).join(' · ')}
    </p>
  </div>
)

/** Nút "Cách tính KPI" — giải thích công thức ngay trên trang. */
const KpiMethodPopover = () => (
  <Popover content={content} title="Cách tính KPI" trigger="click" placement="bottomRight" overlayStyle={{ maxWidth: 460 }}>
    <Button icon={<QuestionCircleOutlined />}>Cách tính KPI</Button>
  </Popover>
)

export default KpiMethodPopover
