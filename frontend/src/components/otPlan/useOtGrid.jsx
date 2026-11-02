import { useRef, useState } from 'react'
import { Button, Tooltip } from 'antd'
import { MoonOutlined } from '@ant-design/icons'
import OtCellModal from './OtCellModal'
import OtTemplateModal from './OtTemplateModal'
import useOtPlan from './useOtPlan'
import { cellKey, cellTip, cellView } from './otPlanModel'
import './otPlan.css'

const LONG_PRESS_MS = 550

/**
 * Ô Tăng ca gắn vào một lưới phân công (đặc tả OT 6.1–6.3). Bấm ô vẫn đổi ca N/S/C như cũ;
 * khối Tăng ca mở bằng nút 🌙 góc ô, chuột phải hoặc giữ ngón tay trên ô.
 *
 * source = { sourceType, sourceId, projectTaskId? } — phiếu chưa lưu (không có id) thì không hiện gì.
 * jobEnd: giờ kết thúc của phiếu (dayjs / chuỗi có giờ) — popup cảnh báo khi giờ OT vượt quá (không chặn).
 * Trả: wrapCell(userId, date, shift, element), toolbar (nút «Áp mẫu OT»), legend, modals, enabled.
 */
export default function useOtGrid({ source, from, to, rowUserIds = [], nameOf, shiftLabelOf, jobEnd = null }) {
  const plan = useOtPlan(source, from, to)
  const [target, setTarget] = useState(null)
  const [templateOpen, setTemplateOpen] = useState(false)
  const press = useRef({ timer: null, fired: false })

  const open = (userId, date) => {
    setTarget({
      userId: Number(userId),
      date,
      name: nameOf?.(userId) || `#${userId}`,
      shiftLabel: shiftLabelOf?.(userId, date) || '',
      cell: plan.cellMap.get(cellKey(userId, date)) || null,
    })
  }

  const wrapCell = (userId, date, shift, element) => {
    if (!plan.enabled) return element
    const cell = plan.cellMap.get(cellKey(userId, date)) || null
    const view = cellView(cell, shift)
    if (!cell && !plan.canEdit) return element
    const clearPress = () => {
      if (press.current.timer) clearTimeout(press.current.timer)
      press.current.timer = null
    }
    const body = (
      <span
        className={`ot-cell${view ? ` ot-cell--${view.kind}` : ''}`}
        onContextMenu={(event) => { event.preventDefault(); open(userId, date) }}
        onTouchStart={() => {
          press.current.fired = false
          clearPress()
          press.current.timer = setTimeout(() => { press.current.fired = true; open(userId, date) }, LONG_PRESS_MS)
        }}
        onTouchMove={clearPress}
        onTouchEnd={clearPress}
        onClickCapture={(event) => {
          // Giữ ngón tay mở popup thì không đổi ca ở lượt chạm đó
          if (press.current.fired) {
            press.current.fired = false
            event.preventDefault()
            event.stopPropagation()
          }
        }}
      >
        {element}
        {view ? <span className="ot-cell__tag">{view.tag}</span> : null}
        <button
          type="button"
          className={`ot-cell__moon${cell ? ' is-set' : ''}`}
          aria-label="Tăng ca (OT)"
          onClick={(event) => { event.stopPropagation(); open(userId, date) }}
        >
          <MoonOutlined />
        </button>
      </span>
    )
    return cell ? <Tooltip title={cellTip(cell)}>{body}</Tooltip> : body
  }

  const people = rowUserIds.map((id) => ({ id: Number(id), name: nameOf?.(id) || `#${id}` }))

  const toolbar = plan.enabled && plan.canEdit && rowUserIds.length ? (
    <Button size="small" icon={<MoonOutlined />} onClick={() => setTemplateOpen(true)}>Áp mẫu OT</Button>
  ) : null

  const legend = plan.enabled ? (
    <span className="ot-legend">
      <span className="ot-legend__item"><span className="ot-legend__swatch ot-legend__swatch--day-ot">N 19h</span> làm ngày, tối OT</span>
      <span className="ot-legend__item"><span className="ot-legend__swatch ot-legend__swatch--only">20h</span> chỉ OT</span>
      <span className="ot-legend__item"><span className="ot-legend__swatch ot-legend__swatch--unknown">?</span> OT chưa chốt giờ</span>
      {plan.canEdit ? <span className="ot-legend__hint">🌙 / chuột phải / giữ ngón tay trên ô: lập Tăng ca</span> : null}
    </span>
  ) : null

  const modals = plan.enabled ? (
    <>
      <OtCellModal
        target={target}
        quickHours={plan.quickHours}
        jobEnd={jobEnd}
        canEdit={plan.canEdit}
        saving={plan.saving}
        onSave={(change) => plan.save([change])}
        onClose={() => setTarget(null)}
      />
      <OtTemplateModal
        open={templateOpen}
        people={people}
        startDate={from}
        endDate={to}
        quickHours={plan.quickHours}
        saving={plan.saving}
        onApply={plan.applyTemplate}
        onClose={() => setTemplateOpen(false)}
      />
    </>
  ) : null

  return { enabled: plan.enabled, wrapCell, toolbar, legend, modals, reload: plan.reload }
}
