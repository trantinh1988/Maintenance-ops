import { DatePicker } from 'antd'
import { CloseCircleFilled } from '@ant-design/icons'
import dayjs from 'dayjs'
import useIsMobile from '../../hooks/useIsMobile'

/**
 * Ô chọn ngày (+ giờ) cho form: thay thế trực tiếp DatePicker trong Form.Item.
 * - Máy tính: DatePicker antd, nhận nguyên các prop như cũ.
 * - Mobile (< 768px): ô Ngày và ô Giờ tách riêng, dùng bộ chọn gốc của điện thoại
 *   (popup lịch + cột giờ của antd quá chật để bấm trên màn hình nhỏ).
 * Giá trị vào / ra luôn là dayjs (hoặc null) nên getValueFromEvent, rules, watch không đổi.
 * Chọn ngày khi chưa có giờ → lấy giờ mặc định của showTime.defaultValue, không có thì 00:00
 * (giống DatePicker), để các hàm như withDefaultHour vẫn hoạt động.
 */
const DateTimeField = (props) => {
  const isMobile = useIsMobile()
  if (!isMobile) return <DatePicker {...props} />

  const { id, value, onChange, showTime, disabled, allowClear = true, status } = props
  const withTime = Boolean(showTime)
  const minuteStep = (typeof showTime === 'object' && showTime?.minuteStep) || 1
  const defaultTime = typeof showTime === 'object' && dayjs.isDayjs(showTime?.defaultValue)
    ? showTime.defaultValue.format('HH:mm')
    : '00:00'

  const current = value && dayjs(value).isValid() ? dayjs(value) : null
  const dateStr = current ? current.format('YYYY-MM-DD') : ''
  const timeStr = current ? current.format('HH:mm') : ''

  const emit = (nextDate, nextTime) => {
    if (!nextDate) {
      onChange?.(null)
      return
    }
    const time = withTime ? (nextTime || defaultTime) : '00:00'
    const next = dayjs(`${nextDate}T${time}`)
    if (next.isValid()) onChange?.(next)
  }

  return (
    <div className={`ui-dt-field${status === 'error' ? ' is-error' : ''}${withTime ? ' has-time' : ''}`}>
      <input
        id={id}
        type="date"
        className="ui-dt-input"
        value={dateStr}
        disabled={disabled}
        aria-label="Ngày"
        onChange={(e) => emit(e.target.value, timeStr)}
      />
      {withTime ? (
        <input
          type="time"
          className="ui-dt-input ui-dt-input--time"
          value={timeStr}
          step={minuteStep * 60}
          disabled={disabled || !dateStr}
          aria-label="Giờ"
          onChange={(e) => emit(dateStr, e.target.value)}
        />
      ) : null}
      {allowClear && current && !disabled ? (
        <button type="button" className="ui-dt-clear" aria-label="Xóa ngày" onClick={() => onChange?.(null)}>
          <CloseCircleFilled />
        </button>
      ) : null}
    </div>
  )
}

export default DateTimeField
