import { useEffect, useState } from 'react'
import { InputNumber, Select, Space } from 'antd'
import {
  WARRANTY_CUSTOM_VALUE,
  WARRANTY_MONTHS_MAX,
  WARRANTY_MONTHS_MIN,
  WARRANTY_OPTIONS,
  WARRANTY_SELECT_OPTIONS,
} from '../constants'

function isPresetMonths(months) {
  return WARRANTY_OPTIONS.some((option) => option.value === months)
}

function toMonthsNumber(value) {
  if (value == null || value === '') return undefined
  const months = Number(value)
  return Number.isFinite(months) ? months : undefined
}

/**
 * Select preset (6/12/…) + “Khác…” để nhập số tháng tùy ý.
 * Form value luôn là số tháng (number) hoặc undefined.
 */
const WarrantyMonthsField = ({ value, onChange, disabled, placeholder = 'Chọn thời gian bảo hành' }) => {
  const months = toMonthsNumber(value)
  // forceCustom: user vừa chọn “Khác…” nhưng chưa nhập số (value vẫn undefined)
  const [forceCustom, setForceCustom] = useState(() => months != null && !isPresetMonths(months))

  useEffect(() => {
    if (months != null && isPresetMonths(months)) {
      setForceCustom(false)
    } else if (months != null && !isPresetMonths(months)) {
      setForceCustom(true)
    }
  }, [months])

  const customMode = forceCustom || (months != null && !isPresetMonths(months))
  const selectValue = customMode ? WARRANTY_CUSTOM_VALUE : months

  const handleSelectChange = (next) => {
    if (next === WARRANTY_CUSTOM_VALUE) {
      setForceCustom(true)
      if (months != null && !isPresetMonths(months)) {
        onChange?.(months)
      } else {
        onChange?.(undefined)
      }
      return
    }
    setForceCustom(false)
    onChange?.(next)
  }

  return (
    <Space direction="vertical" size={8} style={{ width: '100%' }}>
      <Select
        value={selectValue}
        onChange={handleSelectChange}
        options={WARRANTY_SELECT_OPTIONS}
        placeholder={placeholder}
        disabled={disabled}
        style={{ width: '100%' }}
        allowClear={false}
      />
      {customMode ? (
        <InputNumber
          value={months}
          onChange={(next) => onChange?.(next ?? undefined)}
          min={WARRANTY_MONTHS_MIN}
          max={WARRANTY_MONTHS_MAX}
          precision={0}
          step={1}
          disabled={disabled}
          placeholder="Nhập số tháng"
          addonAfter="tháng"
          style={{ width: '100%' }}
        />
      ) : null}
    </Space>
  )
}

export default WarrantyMonthsField