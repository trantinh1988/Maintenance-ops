import { Button } from 'antd'
import { EyeOutlined } from '@ant-design/icons'
import { CATEGORIES, LAYOUTS, layoutsOf, paletteOf } from '../../../../invite/src/palettes.js'

export function LayoutSwatch({ layout, palette, size = 'md' }) {
  const pal = paletteOf(layout, palette)
  return (
    <span className={`ev-swatch ev-swatch-${size}`} style={{ background: pal.v.bg, borderColor: pal.v.line, color: pal.v.accent }}>
      {LAYOUTS[layout]?.name || layout}
    </span>
  )
}

/** Chọn mẫu thiệp, chia nhóm theo loại sự kiện. `onPreview(layout)` = nút xem thử mẫu (không lưu). */
export function LayoutPicker({ value, onChange, palettes = {}, onPreview, disabled }) {
  return (
    <div className="ev-layout-groups">
      {CATEGORIES.map((cat) => (
        <div key={cat.key} className="ev-layout-group">
          <div className="ev-layout-group-title">{cat.name} <span>{layoutsOf(cat.key).length} mẫu</span></div>
          <div className="ev-layouts" role="radiogroup" aria-label={cat.name}>
            {layoutsOf(cat.key).map((key) => (
              <div key={key} className={`ev-layout${value === key ? ' is-on' : ''}`}>
                <button type="button" role="radio" aria-checked={value === key} disabled={disabled} className="ev-layout-pick" onClick={() => onChange?.(key)}>
                  <LayoutSwatch layout={key} palette={palettes[key]} size="sm" />
                  <small>{LAYOUTS[key].use}</small>
                </button>
                {onPreview ? (
                  <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => onPreview(key)} className="ev-layout-preview">Xem thử</Button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
