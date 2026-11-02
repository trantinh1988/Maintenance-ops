import { FileExcelOutlined, FileWordOutlined } from '@ant-design/icons'
import { TONE } from '../../../../theme'
import { TARGETS } from '../pdfConvertModel'

const ICONS = {
  docx: FileWordOutlined,
  xlsx: FileExcelOutlined,
}

/** Chọn định dạng ra: hai thẻ kèm câu "dùng khi nào", bấm cả thẻ để chọn. */
export default function TargetPicker({ value, onChange }) {
  return (
    <div className="pdfc-targets" role="radiogroup" aria-label="Định dạng file ra">
      {Object.entries(TARGETS).map(([key, item]) => {
        const Icon = ICONS[key]
        const active = value === key
        return (
          <button
            type="button"
            key={key}
            role="radio"
            aria-checked={active}
            className={`pdfc-target-card${active ? ' is-active' : ''}`}
            onClick={() => onChange(key)}
          >
            <Icon className="pdfc-target-icon" style={{ color: TONE[item.tone].color }} />
            <span>
              <b>{item.label} ({item.ext})</b>
              <small>{item.hint}</small>
            </span>
          </button>
        )
      })}
    </div>
  )
}
