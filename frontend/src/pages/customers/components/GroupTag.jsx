import { Tag } from 'antd'

/** Nhãn nhóm khách hàng — màu phân loại do người dùng đặt (không phải màu trạng thái). */
export default function GroupTag({ name, color }) {
  if (!name) return <span className="cus-sub">Chưa có nhóm</span>
  const style = color
    ? { color, background: `color-mix(in srgb, ${color} 12%, transparent)`, borderColor: `color-mix(in srgb, ${color} 35%, transparent)` }
    : undefined
  return <Tag className="cus-group-tag" style={style}>{name}</Tag>
}
