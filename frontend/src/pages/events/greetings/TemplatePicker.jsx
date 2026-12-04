import { useEffect, useState } from 'react'
import { Skeleton } from 'antd'
import { CheckCircleFilled, SwapOutlined } from '@ant-design/icons'
import { greetingApi } from './greetingApi'

function Thumb({ kind, template }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    setUrl(null)
    setFailed(false)
    greetingApi.thumb(kind, template).then((u) => { if (alive) setUrl(u) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [kind, template])
  if (url) return <img src={url} alt="" loading="lazy" />
  return failed ? <div className="gr-tpl-fail">Không tải được</div> : <Skeleton.Image active className="gr-tpl-skel" />
}

/**
 * Thư viện mẫu thiệp của một loại: ô «Ngẫu nhiên» + ảnh nhỏ từng mẫu. value = mã mẫu | 'random'.
 * Dùng được trong Form.Item (value / onChange).
 */
export default function TemplatePicker({ kind, templates, value, onChange, disabled }) {
  const current = value || 'random'
  const pick = (key) => { if (!disabled && onChange) onChange(key) }
  return (
    <div className="gr-tpl-grid" role="radiogroup" aria-label="Mẫu thiệp">
      <button type="button" className={`gr-tpl${current === 'random' ? ' is-on' : ''}`} onClick={() => pick('random')}
        role="radio" aria-checked={current === 'random'} disabled={disabled}>
        <div className="gr-tpl-img gr-tpl-random"><SwapOutlined /></div>
        <span>Ngẫu nhiên</span>
        {current === 'random' ? <CheckCircleFilled className="gr-tpl-check" /> : null}
      </button>
      {(templates || []).map((t) => (
        <button key={t.key} type="button" className={`gr-tpl${current === t.key ? ' is-on' : ''}`} onClick={() => pick(t.key)}
          role="radio" aria-checked={current === t.key} disabled={disabled}>
          <div className="gr-tpl-img"><Thumb kind={kind} template={t.key} /></div>
          <span>{t.name}</span>
          {current === t.key ? <CheckCircleFilled className="gr-tpl-check" /> : null}
        </button>
      ))}
    </div>
  )
}
