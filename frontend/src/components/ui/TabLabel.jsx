import { TONE } from '../../theme'

/**
 * Nhãn tab kèm số đếm — dùng chung cho các trang có tab danh sách.
 * Số đếm màu trung tính; chỉ tô màu khi cần chú ý (tone="warning" tới hạn, "danger" quá hạn).
 *   label={<TabLabel icon={<WarningOutlined />} label="Tới hạn" count={12} tone="warning" />}
 */
const TabLabel = ({ icon, label, count, tone = 'neutral' }) => {
  const t = TONE[tone] || TONE.neutral
  const showCount = count != null && count !== ''
  return (
    <span className="ui-tab-label">
      {icon}
      <span>{label}</span>
      {showCount && (
        <span
          className="ui-tab-label-count"
          style={tone === 'neutral' ? undefined : { color: t.color, background: t.bg }}
        >
          {count}
        </span>
      )}
    </span>
  )
}

export default TabLabel
