export const clamp = (x, low, high) => Math.max(low, Math.min(high, x))

// Index just after the last sample at or before t.
export function upperBound(rows, t) {
  let lo = 0, hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (rows[mid].t <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function paint(canvas, rows, regions, time, duration, windowSize, pointer) {
  const w = canvas.clientWidth, h = canvas.clientHeight
  const dpr = devicePixelRatio
  if (w < 100 || h < 60) return
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  const ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const left = 47, right = w - 24, top = 10, bottom = h - 27
  const span = windowSize || duration || Math.max(1, time - (rows[0]?.t || 0))
  const start = windowSize ? Math.max(0, time - span) : rows[0]?.t || 0
  const x = t => left + (t - start) / span * (right - left)
  const y = v => bottom - v / 100 * (bottom - top)
  function line(a, b, c, d, color) {
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.moveTo(a, b)
    ctx.lineTo(c, d)
    ctx.stroke()
  }
  ctx.font = '11px Hack, monospace'
  ctx.textAlign = 'right'
  ctx.fillStyle = '#9aac98'
  ctx.lineWidth = 1
  ctx.setLineDash([3, 4])
  for (let v = 0; v <= 100; v += 25) {
    ctx.fillText(v + '%', left - 11, y(v) + 4)
    line(left, y(v), right, y(v), '#324531')
  }
  ctx.textAlign = 'center'
  const ticks = w > 700 ? 10 : 4
  for (let i = 0; i <= ticks; i++) {
    const t = start + i / ticks * span
    ctx.fillText(+(t.toFixed(1)) + 's', x(t), h - 5)
    line(x(t), top, x(t), bottom, '#2b3d2c')
  }
  ctx.setLineDash([])
  const first = Math.max(0, upperBound(rows, start) - 1)
  const end = upperBound(rows, start + span)
  if (end <= first) return
  ctx.save()
  ctx.beginPath()
  ctx.rect(left, top - 2, right - left + 1, bottom - top + 5)
  ctx.clip()
  regions.forEach((r, i) => {
    if (!r.visible) return
    ctx.beginPath()
    for (let j = first; j < end; j++) ctx.lineTo(x(rows[j].t), y(rows[j].values[i]))
    ctx.lineWidth = 1.8
    ctx.lineJoin = 'round'
    ctx.strokeStyle = r.color
    ctx.stroke()
    ctx.lineTo(x(rows[end - 1].t), bottom)
    ctx.lineTo(x(rows[first].t), bottom)
    ctx.closePath()
    ctx.fillStyle = r.color + '10'
    ctx.fill()
  })
  ctx.restore()
  if (x(time) < right - 1) line(x(time), top, x(time), bottom, '#dfeed58a')
  if (pointer == null) return
  const t = start + clamp((pointer - left) / (right - left), 0, 1) * span
  const row = rows[clamp(upperBound(rows, t) - 1, first, end - 1)]
  const px = x(row.t)
  line(px, top, px, bottom, '#dfeed5')
  ctx.textAlign = 'left'
  const labels = [[row.t.toFixed(3) + ' s', '#dfeed5']]
  regions.forEach((r, i) => {
    if (r.visible) labels.push([r.name + ' ' + row.values[i] + '%', r.color])
  })
  const width = Math.max(...labels.map(([s]) => ctx.measureText(s).width)) + 20
  const bx = px + width + 10 > w ? Math.max(0, px - width - 10) : px + 10
  ctx.fillStyle = '#030c05f5'
  ctx.fillRect(bx, top, width, labels.length * 17 + 10)
  labels.forEach(([s, color], i) => {
    ctx.fillStyle = color
    ctx.fillText(s, bx + 10, top + 17 + i * 17)
  })
  return row.t
}
