import { Segmented } from 'antd'
import './workQueuePage.css'

/**
 * Chọn kiểu xem (Hàng đợi · Theo công trình · Danh sách) + vùng phải (ô tìm, chip lọc).
 *   options: [{ label, value }]
 */
const ViewSwitch = ({ value, onChange, options = [], extra }) => (
  <div className="wqp-viewbar">
    <Segmented value={value} onChange={onChange} options={options} aria-label="Kiểu xem" />
    {extra && <div className="wqp-viewbar-extra">{extra}</div>}
  </div>
)

export default ViewSwitch
