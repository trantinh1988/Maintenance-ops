import { useLayoutEffect, useRef } from 'react'
import { fitText } from '../templates/kit'
import { loadPosterFonts } from '../posterExport'

/** Poster SVG gắn vào trang; chữ quá rộng tự thu nhỏ (chạy lại khi font tải xong). */
export default function PosterPreview({ svg, className = '', label }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current?.querySelector('svg')
    if (!el) return undefined
    fitText(el)
    let alive = true
    loadPosterFonts().then(() => { if (alive) fitText(el) })
    return () => { alive = false }
  }, [svg])
  return <div ref={ref} className={`ann-poster ${className}`.trim()} role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />
}
