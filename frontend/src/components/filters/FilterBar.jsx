import { useMemo, useState } from 'react'
import { Button, DatePicker, Dropdown, Popover, Select, Tag, Tooltip, TreeSelect } from 'antd'
import { CalendarOutlined, CloseOutlined, DownOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import FilterKeywordSuggest from '../incidentsRepairs/FilterKeywordSuggest'
import {
  buildPeriodPresets,
  countActive,
  foldText,
  isFieldActive,
  matchPreset,
  normalizePeriod,
  periodLabel,
} from './filterBarModel'
import './filterBar.css'

/**
 * Thanh lọc chung (Sự cố, Sửa chữa, Điều phối bảo trì, Hạng mục nhỏ) — luôn hiện, không cần bấm "Bộ lọc":
 *   [Ô tìm có gợi ý] [Thời gian ▾ (mốc nhanh / ngày / tháng / khoảng)] [chip từng điều kiện…] [+ Lọc thêm] · Xóa lọc (N)
 * Hàng thẻ phía dưới = điều kiện không có chip riêng (thẻ KPI, link từ Tổng quan…), bấm × để bỏ.
 *
 *   search: { value, onChange(v), placeholder, options: string[] }
 *   period: { value: {start,end}|null, onChange(period|null), emptyLabel, extraPresets: [{key,label,start,end}],
 *             disabled, disabledReason, allowClear (mặc định true) }
 *   fields: [{ key, label, value, onChange(v), options | treeData, type: 'select'|'tree', multiple,
 *              more (ẩn sau "+ Lọc thêm" khi chưa chọn), hidden, disabled, disabledReason, width }]
 *   tags:   [{ key, label, onClear }] (null bị bỏ qua)
 *   onReset: xóa mọi điều kiện (trang tự quyết giá trị mặc định)
 *   summary: chữ nhỏ cuối thanh (vd. "128 phiếu")
 */

const searchFilter = (input, option) =>
  foldText(option?.label ?? option?.title ?? option?.value).includes(foldText(input).trim())

function PeriodControl({ period, isMobile }) {
  const [open, setOpen] = useState(false)
  const presets = useMemo(
    () => [...(period.extraPresets || []), ...buildPeriodPresets()],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, period.extraPresets],
  )
  const value = normalizePeriod(period.value)
  const activeKey = matchPreset(value, presets)
  const years = period.years
  const yearLabel = years
    ? (years.options || []).find((o) => o.value === years.value)?.label
      || (years.value != null ? `Năm ${years.value}` : 'Tất cả năm')
    : null
  // yearsOnly: trang không lọc theo ngày — nút Thời gian chỉ chọn Năm (+ Tháng nếu months !== false)
  const label = periodLabel(value, presets) || period.emptyLabel || yearLabel || 'Mọi thời gian'
  const allowClear = period.allowClear !== false
  const choose = (next) => {
    // Khoảng ngày ở năm khác → đổi luôn năm (năm là phạm vi gốc của trang, khoảng ngày lọc trong năm đó)
    if (next && years && Number.isInteger(years.value) && next.start.year() !== years.value) {
      years.onChange(next.start.year())
    }
    period.onChange(next ? { start: next.start, end: next.end } : null)
    setOpen(false)
  }
  const chooseYear = (y) => {
    years.onChange(y)
    period.onChange(null)
    setOpen(false)
  }
  const monthYear = Number.isInteger(years?.value) ? years.value : dayjs().year()
  const activeMonth = value
    && value.start.date() === 1
    && value.start.isSame(value.end, 'month')
    && value.end.isSame(value.end.endOf('month'), 'day')
    && value.start.year() === monthYear
    ? value.start.month() + 1
    : null

  // Năm + 12 tháng của năm đang chọn (thay ô chọn Năm rời trên thanh công cụ)
  const yearsBlock = years ? (
    <div className="fb-period__years">
      <div className="fb-period__line">
        <span className="fb-period__line-label">Năm</span>
        {(years.options || []).map((o) => (
          <button
            key={String(o.value)}
            type="button"
            className={`fb-period__chip${o.value === years.value && !value ? ' is-active' : o.value === years.value ? ' is-current' : ''}`}
            onClick={() => chooseYear(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
      {Number.isInteger(years.value) && period.months !== false && (
        <div className="fb-period__line">
          <span className="fb-period__line-label">Tháng</span>
          {Array.from({ length: 12 }, (_, i) => {
            const m = dayjs(`${monthYear}-${String(i + 1).padStart(2, '0')}-01`)
            return (
              <button
                key={i}
                type="button"
                className={`fb-period__chip fb-period__chip--month${activeMonth === i + 1 ? ' is-active' : ''}`}
                onClick={() => choose({ start: m, end: m.endOf('month').startOf('day') })}
              >
                T{i + 1}
              </button>
            )
          })}
        </div>
      )}
    </div>
  ) : null

  const content = period.yearsOnly ? (
    <div className="fb-period-wrap">{yearsBlock}</div>
  ) : (
    <div className="fb-period-wrap">
    {yearsBlock}
    <div className="fb-period">
      <div className="fb-period__presets">
        {allowClear && (
          <button
            type="button"
            className={`fb-period__preset${!value ? ' is-active' : ''}`}
            onClick={() => choose(null)}
          >
            {period.emptyLabel || 'Mọi thời gian'}
          </button>
        )}
        {presets.map((p) => (
          <button
            key={p.key}
            type="button"
            className={`fb-period__preset${activeKey === p.key ? ' is-active' : ''}`}
            onClick={() => choose(p)}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="fb-period__pickers">
        <div className="fb-period__row">
          <span>Một ngày</span>
          <DatePicker
            format="DD/MM/YYYY"
            placeholder="Chọn ngày"
            value={value && value.start.isSame(value.end, 'day') ? value.start : null}
            onChange={(d) => d && choose({ start: d, end: d })}
            getPopupContainer={(el) => el.parentElement}
          />
        </div>
        <div className="fb-period__row">
          <span>Một tháng</span>
          <DatePicker
            picker="month"
            format="MM/YYYY"
            placeholder="Chọn tháng"
            value={
              value
              && value.start.date() === 1
              && value.start.isSame(value.end, 'month')
              && value.end.isSame(value.end.endOf('month'), 'day')
                ? value.start
                : null
            }
            onChange={(d) => d && choose({ start: d.startOf('month'), end: d.endOf('month').startOf('day') })}
            getPopupContainer={(el) => el.parentElement}
          />
        </div>
        <div className="fb-period__row">
          <span>Khoảng ngày</span>
          <DatePicker.RangePicker
            format="DD/MM/YYYY"
            placeholder={['Từ ngày', 'Đến ngày']}
            value={value ? [value.start, value.end] : null}
            onChange={(r) => r && r[0] && r[1] && choose({ start: r[0], end: r[1] })}
            getPopupContainer={(el) => el.parentElement}
          />
        </div>
      </div>
    </div>
    </div>
  )

  const button = (
    <Button
      className={`fb-chip fb-chip--period${value ? ' is-active' : ''}`}
      icon={<CalendarOutlined />}
      disabled={period.disabled}
      aria-label={`Thời gian: ${label}`}
    >
      <span className="fb-chip__text">{label}</span>
      {value && allowClear && !period.disabled ? (
        <CloseOutlined
          className="fb-chip__clear"
          aria-label="Bỏ lọc thời gian"
          onClick={(e) => {
            e.stopPropagation()
            period.onChange(null)
          }}
        />
      ) : (
        <DownOutlined className="fb-chip__caret" />
      )}
    </Button>
  )

  if (period.disabled) {
    return <Tooltip title={period.disabledReason}>{button}</Tooltip>
  }
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement={isMobile ? 'bottom' : 'bottomLeft'}
      content={content}
      destroyOnHidden
    >
      {button}
    </Popover>
  )
}

function FieldChip({ field, autoOpen }) {
  const active = isFieldActive(field)
  const common = {
    className: `fb-select${active ? ' is-active' : ''}`,
    prefix: <span className="fb-select__label">{field.label}</span>,
    placeholder: 'Tất cả',
    allowClear: true,
    value: active ? field.value : undefined,
    onChange: (v) => field.onChange(v ?? (field.multiple ? [] : null)),
    disabled: field.disabled,
    popupMatchSelectWidth: false,
    style: { minWidth: field.width || 150, maxWidth: 320 },
    showSearch: true,
    defaultOpen: autoOpen,
    autoFocus: autoOpen,
  }
  const control = field.type === 'tree' ? (
    <TreeSelect
      {...common}
      treeData={field.treeData || []}
      treeNodeFilterProp="title"
      filterTreeNode={(input, node) => foldText(node?.title).includes(foldText(input).trim())}
      treeDefaultExpandAll={false}
      listHeight={360}
    />
  ) : (
    <Select
      {...common}
      mode={field.multiple ? 'multiple' : undefined}
      // Không dùng 'responsive': chip rộng theo nội dung (min/maxWidth) nên antd đo chỗ trống
      // → ẩn tag → chip co lại → hiện tag → nở ra… lặp mãi (ô Công trình nháy liên tục).
      maxTagCount={field.multiple ? 1 : undefined}
      maxTagTextLength={field.multiple ? 22 : undefined}
      maxTagPlaceholder={(omitted) => `+${omitted.length}`}
      options={field.options || []}
      filterOption={searchFilter}
      optionFilterProp="label"
    />
  )
  if (field.disabled && field.disabledReason) {
    return (
      <Tooltip title={field.disabledReason}>
        <span>{control}</span>
      </Tooltip>
    )
  }
  return control
}

const FilterBar = ({
  search,
  period,
  fields = [],
  tags = [],
  onReset,
  summary,
  isMobile = false,
  className,
}) => {
  const [added, setAdded] = useState(() => new Set())
  const [justAdded, setJustAdded] = useState(null)
  const visibleFields = fields.filter((f) => f && !f.hidden)
  const shownFields = visibleFields.filter((f) => !f.more || isFieldActive(f) || added.has(f.key))
  const moreFields = visibleFields.filter((f) => f.more && !isFieldActive(f) && !added.has(f.key))
  const tagList = (tags || []).filter(Boolean)
  const activeCount = countActive({ search, period, fields: visibleFields, tags: tagList })

  const reset = () => {
    setAdded(new Set())
    setJustAdded(null)
    onReset?.()
  }

  return (
    <div className={['fb', isMobile ? 'fb--mobile' : '', className].filter(Boolean).join(' ')}>
      <div className="fb__row">
        {search && (
          <div className="fb__search">
            <FilterKeywordSuggest
              value={search.value}
              options={search.options || []}
              placeholder={search.placeholder || 'Tìm…'}
              onCommit={(v) => search.onChange(v || '')}
            />
          </div>
        )}
        <div className="fb__chips">
          {period && <PeriodControl period={period} isMobile={isMobile} />}
          {shownFields.map((f) => (
            <FieldChip key={f.key} field={f} autoOpen={justAdded === f.key} />
          ))}
          {moreFields.length > 0 && (
            <Dropdown
              trigger={['click']}
              menu={{
                items: moreFields.map((f) => ({ key: f.key, label: f.label })),
                onClick: ({ key }) => {
                  setAdded((prev) => new Set(prev).add(key))
                  setJustAdded(key)
                },
              }}
            >
              <Button className="fb-chip fb-chip--more" type="dashed" icon={<PlusOutlined />}>
                Lọc thêm
              </Button>
            </Dropdown>
          )}
          {activeCount > 0 && onReset && (
            <Button type="link" className="fb__reset" onClick={reset}>
              Xóa lọc ({activeCount})
            </Button>
          )}
          {summary != null && summary !== '' && <span className="fb__summary">{summary}</span>}
        </div>
      </div>
      {tagList.length > 0 && (
        <div className="fb__tags">
          <span className="fb__tags-label">Đang lọc:</span>
          {tagList.map((t) => (
            <Tag
              key={t.key}
              color="processing"
              closable={Boolean(t.onClear)}
              onClose={(e) => {
                e.preventDefault()
                t.onClear?.()
              }}
            >
              {t.label}
            </Tag>
          ))}
        </div>
      )}
    </div>
  )
}

export default FilterBar

/** Giúp trang tạo options từ danh sách người: [{id, full_name}] → [{value, label}] */
export const peopleOptions = (users = []) =>
  (users || [])
    .filter((u) => u && u.id != null)
    .map((u) => ({ value: u.id, label: u.full_name || u.username || `#${u.id}` }))
    .sort((a, b) => a.label.localeCompare(b.label, 'vi'))
