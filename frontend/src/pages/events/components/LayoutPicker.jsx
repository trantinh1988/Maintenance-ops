import { LAYOUTS, LAYOUT_ORDER, paletteOf } from '../../../../invite/src/palettes.js'

export function LayoutSwatch({ layout, palette, size = 'md' }) {
  const pal = paletteOf(layout, palette)
  return (
    <span className={`ev-swatch ev-swatch-${size}`} style={{ background: pal.v.bg, borderColor: pal.v.line, color: pal.v.accent }}>
      {LAYOUTS[layout]?.name || layout}
    </span>
  )
}

export function LayoutPicker({ value, onChange, palettes = {} }) {
  return (
    <div className="ev-layouts" role="radiogroup">
      {LAYOUT_ORDER.map((key) => (
        <button
          key={key} type="button" role="radio" aria-checked={value === key}
          className={`ev-layout${value === key ? ' is-on' : ''}`} onClick={() => onChange?.(key)}
        >
          <LayoutSwatch layout={key} palette={palettes[key]} size="sm" />
          <small>{LAYOUTS[key].use}</small>
        </button>
      ))}
    </div>
  )
}

