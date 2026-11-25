// Bảng LED ma trận điểm vẽ bằng canvas: lấy mẫu chữ thành lưới điểm sáng / tắt rồi vẽ từng đèn.

export function sample(text, rows, family) {
  const c = document.createElement('canvas')
  const x = c.getContext('2d')
  const size = Math.round(rows * 0.74)
  const font = `700 ${size}px ${family}`
  x.font = font
  const w = Math.ceil(x.measureText(text).width) + 2
  c.width = Math.max(w, 1)
  c.height = rows
  x.font = font
  x.fillStyle = '#fff'
  x.fillText(text, 1, Math.round(rows * 0.86))
  const d = x.getImageData(0, 0, c.width, rows).data
  const lit = new Uint8Array(c.width * rows)
  for (let i = 0; i < lit.length; i++) lit[i] = d[i * 4 + 3] > 120 ? 1 : 0
  let minX = c.width
  let maxX = 0
  for (let y = 0; y < rows; y++) {
    for (let xx = 0; xx < c.width; xx++) {
      if (lit[y * c.width + xx]) {
        if (xx < minX) minX = xx
        if (xx > maxX) maxX = xx
      }
    }
  }
  if (minX > maxX) return { cols: 1, rows, lit: new Uint8Array(rows) }
  const cols = maxX - minX + 1
  const out = new Uint8Array(cols * rows)
  for (let y = 0; y < rows; y++) for (let xx = 0; xx < cols; xx++) out[y * cols + xx] = lit[y * c.width + xx + minX]
  return { cols, rows, lit: out }
}

export function paint(cv, m, o) {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const cols = o.viewCols || m.cols
  const p = o.pitch
  const W = cols * p
  const H = m.rows * p
  if (cv._w !== W || cv._h !== H) {
    cv.width = Math.round(W * dpr)
    cv.height = Math.round(H * dpr)
    cv.style.width = `${W}px`
    cv.style.height = `${H}px`
    cv._w = W
    cv._h = H
  }
  const x = cv.getContext('2d')
  x.setTransform(dpr, 0, 0, dpr, 0, 0)
  x.clearRect(0, 0, W, H)
  const r = p * 0.36
  const off = o.offset || 0
  const lit = []
  x.fillStyle = o.dim
  x.beginPath()
  for (let y = 0; y < m.rows; y++) {
    for (let xx = 0; xx < cols; xx++) {
      const sx = o.viewCols ? (xx + off) % m.cols : xx
      const idx = y * m.cols + sx
      let on = m.lit[idx]
      if (on && o.order && o.order[idx] > o.progress) on = 0
      const cx = xx * p + p / 2
      const cy = y * p + p / 2
      if (on) lit.push(cx, cy)
      else {
        x.moveTo(cx + r, cy)
        x.arc(cx, cy, r, 0, 6.2832)
      }
    }
  }
  x.fill()
  if (!lit.length) return
  x.fillStyle = o.glow
  x.beginPath()
  for (let i = 0; i < lit.length; i += 2) {
    x.moveTo(lit[i] + p * 0.62, lit[i + 1])
    x.arc(lit[i], lit[i + 1], p * 0.62, 0, 6.2832)
  }
  x.fill()
  x.fillStyle = o.color
  x.beginPath()
  for (let i = 0; i < lit.length; i += 2) {
    x.moveTo(lit[i] + r, lit[i + 1])
    x.arc(lit[i], lit[i + 1], r, 0, 6.2832)
  }
  x.fill()
}
