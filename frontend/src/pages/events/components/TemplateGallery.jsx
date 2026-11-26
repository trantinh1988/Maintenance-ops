import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Segmented, Tag, Tooltip } from 'antd'
import { CheckCircleFilled, ExpandOutlined, StarFilled } from '@ant-design/icons'
import { CATEGORIES, LAYOUTS, layoutsOf, paletteOf, tagsOf } from '../../../../invite/src/palettes.js'
import { foldText } from '../eventModel'

// Gợi ý loại sự kiện theo tên sự kiện (chỉ để mở sẵn đúng tab + gắn nhãn «Gợi ý»)
const HINTS = [
  ['year_end', /tat nien|year ?end|tong ket nam|cuoi nam|giao thua/],
  ['team', /team|du lich|da ngoai|cam trai|bien|nui|leo nui|picnic|outing/],
  ['birthday', /sinh nhat|ky niem|thanh lap|anniversary|\d+ nam/],
  ['other', /gala|tri an|khai truong|hoi nghi|tiec|le /],
]
export function suggestCategory(title) {
  const t = foldText(title)
  const hit = HINTS.find(([, re]) => re.test(t))
  return hit ? hit[0] : null
}

function Thumb({ src, layout, palette }) {
  const pal = paletteOf(layout, palette)
  const ref = useRef(null)
  // Thiệp dựng ở bề rộng điện thoại 390px rồi thu nhỏ vừa ô
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const fit = () => el.style.setProperty('--s', String(el.clientWidth / 390))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div className="tg-thumb" ref={ref} style={{ background: pal.v.bg }}>
      {src ? (
        <iframe title={`Xem thử ${LAYOUTS[layout].name}`} src={src} loading="lazy" tabIndex={-1} aria-hidden="true" sandbox="allow-scripts allow-same-origin" />
      ) : (
        <span style={{ color: pal.v.accent }}>{LAYOUTS[layout].name}</span>
      )}
    </div>
  )
}

function TemplateCard({ layout, current, currentPalette, previewBase, disabled, suggested, onPick, onOpen }) {
  const def = LAYOUTS[layout]
  const isCurrent = layout === current
  const keys = Object.keys(def.palettes)
  const [shown, setShown] = useState(isCurrent && keys.includes(currentPalette) ? currentPalette : keys[0])
  const src = previewBase ? `${previewBase}&layout=${layout}&palette=${shown}&fx=off&bare=1` : null
  return (
    <div className={`tg-card${isCurrent ? ' is-on' : ''}`}>
      <button type="button" className="tg-pick" disabled={disabled} onClick={() => onPick(layout, shown)} aria-pressed={isCurrent} aria-label={`Chọn mẫu ${def.name}`}>
        <Thumb src={src} layout={layout} palette={shown} />
        {isCurrent ? <span className="tg-badge"><CheckCircleFilled /> Đang dùng</span> : null}
        {!isCurrent && suggested ? <span className="tg-badge sug"><StarFilled /> Gợi ý</span> : null}
      </button>
      <div className="tg-info">
        <div className="tg-name">{def.name}</div>
        <div className="tg-use">{def.use}</div>
        <div className="tg-tags">{tagsOf(layout).map((t) => <Tag key={t} bordered={false}>{t}</Tag>)}</div>
        <div className="tg-foot">
          <div className="tg-dots" role="radiogroup" aria-label="Bảng màu">
            {keys.map((k) => {
              const p = def.palettes[k]
              const on = shown === k
              return (
                <Tooltip key={k} title={p.n}>
                  <button type="button" role="radio" aria-checked={on} aria-label={p.n} disabled={disabled}
                    className={`tg-dot${on ? ' is-on' : ''}${isCurrent && currentPalette === k ? ' is-used' : ''}`}
                    style={{ background: `conic-gradient(${p.v.accent} 0 50%, ${p.v.bg} 50% 100%)` }}
                    onClick={() => { setShown(k); if (isCurrent) onPick(layout, k) }} />
                </Tooltip>
              )
            })}
          </div>
          <Tooltip title="Mở lớn trong tab mới (chưa lưu)">
            <Button size="small" type="text" icon={<ExpandOutlined />} onClick={() => onOpen(layout, shown)} aria-label={`Xem lớn mẫu ${def.name}`} />
          </Tooltip>
        </div>
        {!isCurrent ? <Button size="small" block disabled={disabled} onClick={() => onPick(layout, shown)}>Dùng mẫu này</Button> : null}
      </div>
    </div>
  )
}

/**
 * Card «Mẫu thiệp»: ảnh thu nhỏ thật của từng mẫu (thiệp xem thử của chính sự kiện, tắt hiệu ứng),
 * tab theo loại sự kiện (mở sẵn loại đang dùng), lọc theo nhãn, chọn bảng màu ngay trên mẫu.
 */
export default function TemplateGallery({ layout, palette, onPick, previewBase, onOpen, disabled, eventTitle }) {
  const suggestion = useMemo(() => suggestCategory(eventTitle), [eventTitle])
  const [cat, setCat] = useState(LAYOUTS[layout]?.category || suggestion || CATEGORIES[0].key)
  const [tag, setTag] = useState(null)
  const list = layoutsOf(cat)
  const tags = useMemo(() => [...new Set(list.flatMap((k) => tagsOf(k)))], [list])
  const shown = tag ? list.filter((k) => tagsOf(k).includes(tag)) : list
  const cur = LAYOUTS[layout]
  const curPal = paletteOf(layout, palette)

  return (
    <div className="tg">
      <div className="tg-current">
        <div className="tg-current-thumb"><Thumb src={previewBase ? `${previewBase}&layout=${layout}&palette=${palette}&fx=off&bare=1` : null} layout={layout} palette={palette} /></div>
        <div className="tg-current-info">
          <div className="ev-hint">Đang dùng</div>
          <div className="tg-current-name">{cur?.name}</div>
          <div className="ev-hint">{CATEGORIES.find((c) => c.key === cur?.category)?.name} · Bảng màu {curPal?.n}</div>
          <div className="tg-tags">{tagsOf(layout).map((t) => <Tag key={t} bordered={false}>{t}</Tag>)}</div>
          <Button size="small" icon={<ExpandOutlined />} onClick={() => onOpen(layout, palette)}>Xem lớn</Button>
        </div>
      </div>
      <Segmented
        block
        value={cat}
        onChange={(v) => { setCat(v); setTag(null) }}
        options={CATEGORIES.map((c) => ({
          value: c.key,
          label: <span className="tg-seg">{c.name}{suggestion === c.key ? <StarFilled className="tg-seg-star" /> : null}<small>{layoutsOf(c.key).length}</small></span>,
        }))}
      />
      {suggestion && suggestion !== cur?.category ? (
        <div className="ev-hint tg-suggest"><StarFilled /> Tên sự kiện giống loại «{CATEGORIES.find((c) => c.key === suggestion)?.name}» — mẫu của loại này có nhãn Gợi ý.</div>
      ) : null}
      <div className="tg-filter">
        <Tag.CheckableTag checked={!tag} onChange={() => setTag(null)}>Tất cả ({list.length})</Tag.CheckableTag>
        {tags.map((t) => (
          <Tag.CheckableTag key={t} checked={tag === t} onChange={(on) => setTag(on ? t : null)}>{t}</Tag.CheckableTag>
        ))}
      </div>
      <div className="tg-grid">
        {shown.map((key) => (
          <TemplateCard key={key} layout={key} current={layout} currentPalette={palette} previewBase={previewBase}
            disabled={disabled} suggested={suggestion === cat} onPick={onPick} onOpen={onOpen} />
        ))}
      </div>
      {!previewBase ? <div className="ev-hint">Đang chuẩn bị ảnh thu nhỏ…</div> : null}
    </div>
  )
}
