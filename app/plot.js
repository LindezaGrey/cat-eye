export const clamp = (x, low, high) => Math.max(low, Math.min(high, x))

// Index just after the last sample or label at or before t.
export function upperBound(rows, t, key = 't') {
  let lo = 0, hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (rows[mid][key] <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

export const labelHeight = 26

function drawLabels(ctx, { name, labels, color }, mode, offset, x, start, end, hover) {
  const left = x(start), right = x(end)
  ctx.save()
  ctx.translate(0, offset)
  ctx.fillStyle = color
  ctx.font = '11px Hack, monospace'
  ctx.textAlign = 'right'
  const maxChars = Math.floor((left - 10) / ctx.measureText('0').width)
  const title = name.length > maxChars ? name.slice(0, maxChars - 1) + '…' : name
  ctx.fillText(title, left - 9, 15, left - 10)
  ctx.font = 'bold 13px Hack, monospace'
  ctx.textAlign = 'center'
  const charWidth = ctx.measureText('0').width
  let active
  const first = Math.max(0, upperBound(labels, start, 'start') - 1)
  for (let i = first; i < labels.length && labels[i].start < end; i++) {
    const item = labels[i]
    if (item.end <= start) continue
    const a = Math.max(left, x(item.start)), b = Math.min(right, x(item.end))
    const center = (a + b) / 2
    const selected = hover != null && item.start <= hover && hover < item.end
    if (selected) active = item
    const gap = Math.min(1, (b - a) / 6)
    const high = mode === 'Binary' && item.label === '1'
    ctx.fillStyle = color + (selected ? '66' : high ? '40' : '17')
    ctx.fillRect(a + gap, 0, b - a - gap * 2, 22)
    ctx.fillStyle = color
    ctx.fillRect(a + gap, 20, b - a - gap * 2, 2)
    // Share a pause between adjacent labels. Keep crowded values in the tooltip.
    const prev = labels[i - 1], next = labels[i + 1]
    const before = prev ? Math.max(left, (a + x(prev.end)) / 2) : left
    const after = next ? Math.min(right, (b + x(next.start)) / 2) : right
    const space = 2 * Math.min(center - before, after - center) - 1
    if (space >= 0.65 * item.label.length * charWidth) ctx.fillText(item.label, center, 15.5, space)
  }
  ctx.restore()
  return active
}

export function paint(canvas, rows, series, time, duration, windowSize, pointer, mode) {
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
  ctx.font = '11px Hack, monospace'
  const nameWidth = Math.max(0, ...series.map(s => ctx.measureText(s.name).width))
  const left = Math.max(47, Math.min(Math.ceil(nameWidth) + 12, Math.floor(w / 4)))
  const right = w - 24, top = 10 + series.length * labelHeight, bottom = h - 27
  const span = windowSize || duration || Math.max(1, time - (rows[0]?.t || 0))
  const start = windowSize ? Math.max(0, time - span) : rows[0]?.t || 0
  const x = t => left + (t - start) / span * (right - left)
  const y = v => bottom - v / 100 * (bottom - top)
  const hover = pointer == null ? null : start + clamp((pointer - left) / (right - left), 0, 1) * span
  const active = series.map((s, i) => drawLabels(ctx, s, mode, i * labelHeight, x, start, start + span, hover))
  function line(a, b, c, d, color) {
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.moveTo(a, b)
    ctx.lineTo(c, d)
    ctx.stroke()
  }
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
  series.forEach(({ index, color }) => {
    ctx.beginPath()
    for (let j = first; j < end; j++) ctx.lineTo(x(rows[j].t), y(rows[j].values[index]))
    ctx.lineWidth = 1.8
    ctx.lineJoin = 'round'
    ctx.strokeStyle = color
    ctx.stroke()
    ctx.lineTo(x(rows[end - 1].t), bottom)
    ctx.lineTo(x(rows[first].t), bottom)
    ctx.closePath()
    ctx.fillStyle = color + '10'
    ctx.fill()
  })
  ctx.restore()
  if (x(time) < right - 1) line(x(time), top, x(time), bottom, '#dfeed58a')
  if (hover == null) return
  const row = rows[clamp(upperBound(rows, hover) - 1, first, end - 1)]
  const px = x(row.t)
  line(px, top, px, bottom, '#dfeed5')
  ctx.textAlign = 'left'
  const labels = [[row.t.toFixed(3) + ' s', '#dfeed5']]
  series.forEach(({ index, name, color }, i) => {
    const item = active[i]
    let text = name + '  ' + row.values[index] + '%'
    if (item) {
      text += '  ' + item.label
      if (mode === 'Pulses') text += ' ms'
      if (item.detail) text += '  ' + item.detail
    }
    labels.push([text, color])
  })
  const width = Math.min(w, Math.max(...labels.map(([s]) => ctx.measureText(s).width)) + 20)
  const bx = px + width + 10 > w ? Math.max(0, px - width - 10) : px + 10
  const height = labels.length * 17 + 10
  const by = Math.min(top, h - height)
  ctx.fillStyle = '#030c05f5'
  ctx.fillRect(bx, by, width, height)
  labels.forEach(([s, color], i) => {
    ctx.fillStyle = color
    ctx.fillText(s, bx + 10, by + 17 + i * 17, width - 20)
  })
  return row.t
}
