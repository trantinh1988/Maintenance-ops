import { Button, Popover } from 'antd'
import { QuestionCircleOutlined } from '@ant-design/icons'
import {
  GRADE_LABEL, KPI_PARTS, LEAD_WEIGHTS, MIN_KPI_DAYS, OT_EXAMPLES, OT_NATURE_WEIGHTS, TEAM_SIZE_WEIGHTS,
  WORKER_WEIGHTS,
} from './kpiModel'

const content = (
  <div className="sas-kpi-method">
    <p>
      <b>Điểm KPI (0–100)</b> cho Kỹ thuật trên 5 loại việc: Bảo trì · Sự cố · Sửa chữa · Hạng mục nhỏ · Dự án.
      Mỗi việc có <b>Người phụ trách</b> (chịu trách nhiệm chính) và <b>Người thực hiện</b> (có tên trên lưới phân công).
    </p>
    <table className="sas-kpi-method__table">
      <thead>
        <tr><th>Phần</th><th>Điểm</th><th>Cách tính</th></tr>
      </thead>
      <tbody>
        {KPI_PARTS.map((p) => (
          <tr key={p.key}>
            <td><b>{p.label}</b><div className="sas-kpi-method__short">{p.short}</div></td>
            <td className="is-num">{p.bonus ? `+${p.max}` : p.max}</td>
            <td>{p.explain}</td>
          </tr>
        ))}
      </tbody>
    </table>
    <div className="sas-kpi-weights">
      <div>
        <b>Hệ số khi làm (1 ngày)</b>
        {WORKER_WEIGHTS.map(([label, w]) => <div key={label}>{label}: {w}</div>)}
      </div>
      <div>
        <b>Hệ số khi phụ trách</b>
        {LEAD_WEIGHTS.map(([label, w]) => <div key={label}>{label}: {w}</div>)}
      </div>
      <div>
        <b>Quy mô đội khi phụ trách</b>
        {TEAM_SIZE_WEIGHTS.map(([label, w]) => <div key={label}>{label}: {w}</div>)}
      </div>
      <div>
        <b>Hệ số tăng ca</b>
        {OT_NATURE_WEIGHTS.map(([label, w]) => <div key={label}>{label}: {w}</div>)}
      </div>
    </div>
    <p className="sas-kpi-grades">
      Ví dụ điểm tăng ca một tháng (OT có kế hoạch):{' '}
      {OT_EXAMPLES.map(([h, pts]) => `${h} giờ → +${String(pts).replace('.', ',')}`).join(' · ')}.
      Mốc 40 giờ tự quy theo kỳ (nửa tháng ≈ 20 giờ, cả năm ≈ 460 giờ).
    </p>
    <p className="sas-kpi-grades">
      Chỉ tính phần đã diễn ra tới hôm nay. Bộ lọc loại việc / vai trò không đổi điểm. Kỳ dưới {MIN_KPI_DAYS} ngày công không chấm.
      <br />
      Xếp loại: {Object.entries(GRADE_LABEL).map(([g, l]) => `${g} ${l}`).join(' · ')}
    </p>
  </div>
)

/** Nút "Cách tính KPI" — giải thích công thức ngay trên trang. */
const KpiMethodPopover = () => (
  <Popover content={content} title="Cách tính KPI" trigger="click" placement="bottomRight" overlayStyle={{ maxWidth: 620 }}>
    <Button icon={<QuestionCircleOutlined />}>Cách tính KPI</Button>
  </Popover>
)

export default KpiMethodPopover
