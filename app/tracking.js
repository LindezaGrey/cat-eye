// Estimate one translation for the scene. The fixed reference prevents slow drift.
const radius = 6
const side = 2 * radius + 1
const maxSize = 384

function reader(width, height) {
  const canvas = typeof OffscreenCanvas === 'function'
    ? new OffscreenCanvas(width, height) : document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false })
  const gray = new Uint8Array(width * height)
  return frame => {
    if (frame.draw) frame.draw(ctx, 0, 0, width, height)
    else ctx.drawImage(frame, 0, 0, width, height)
    const { data } = ctx.getImageData(0, 0, width, height)
    for (let i = 0; i < gray.length; i++) {
      const j = 4 * i
      gray[i] = (data[j] + 2 * data[j + 1] + data[j + 2]) >> 2
    }
    return gray
  }
}

// Prefer corners with contrast in two directions over straight edges.
function corner(gray, width, center) {
  let xx = 0, xy = 0, yy = 0
  for (let y = -2; y <= 2; y++) {
    for (let x = -2; x <= 2; x++) {
      const i = center + y * width + x
      const dx = gray[i + 1] - gray[i - 1]
      const dy = gray[i + width] - gray[i - width]
      xx += dx * dx
      xy += dx * dy
      yy += dy * dy
    }
  }
  return (xx * yy - xy * xy) / (xx + yy + 1)
}

export function referenceFrame(frame, regions) {
  const scale = Math.min(1, maxSize / Math.max(frame.videoWidth, frame.videoHeight))
  const width = Math.max(1, Math.round(frame.videoWidth * scale))
  const height = Math.max(1, Math.round(frame.videoHeight * scale))
  const gray = reader(width, height)(frame)
  const candidates = []
  // Estimate displacement near the lights, where alignment matters most.
  const cx = width * regions.reduce((s, r) => s + r.x + r.w / 2, 0) / regions.length
  const cy = height * regions.reduce((s, r) => s + r.y + r.h / 2, 0) / regions.length
  const cell = Math.max(16, Math.round(Math.max(width, height) / 18))
  const margin = radius + 2
  // Keep the entire patch clear of the blinking lights.
  const boxes = regions.map(r => ({
    left: r.x * width - margin, right: (r.x + r.w) * width + margin,
    top: r.y * height - margin, bottom: (r.y + r.h) * height + margin
  }))
  for (let top = margin; top < height - margin; top += cell) {
    for (let left = margin; left < width - margin; left += cell) {
      let best = 0, point
      for (let y = top; y < Math.min(top + cell, height - margin); y += 2) {
        for (let x = left; x < Math.min(left + cell, width - margin); x += 2) {
          if (boxes.some(b => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)) continue
          const score = corner(gray, width, y * width + x)
          if (score > 1200 && score > best) {
            best = score
            point = { x, y, score }
          }
        }
      }
      if (point) {
        const d = Math.hypot(point.x - cx, point.y - cy)
        point.score = Math.sqrt(point.score) / (1 + (d / 70) ** 2)
        candidates.push(point)
      }
    }
  }
  const patches = []
  for (const { x, y } of candidates.sort((a, b) => b.score - a.score)) {
    if (patches.some(p => Math.hypot(p.x - x, p.y - y) < side)) continue
    const values = new Float32Array(side * side)
    let sum = 0, squares = 0, k = 0
    for (let j = y - radius; j <= y + radius; j++) {
      for (let i = x - radius; i <= x + radius; i++) {
        const value = gray[j * width + i]
        values[k++] = value
        sum += value
        squares += value * value
      }
    }
    const norm = Math.sqrt(squares - sum * sum / k)
    if (norm < 5 * side) continue
    for (let i = 0; i < k; i++) values[i] = (values[i] - sum / k) / norm
    patches.push({ x, y, values })
    if (patches.length === 24) break
  }
  return { width, height, patches, cx, cy }
}

// Zero-mean normalized correlation tolerates changes in exposure.
function correlation(gray, width, x, y, values) {
  let dot = 0, sum = 0, squares = 0, k = 0
  for (let j = y - radius; j <= y + radius; j++) {
    let pos = j * width + x - radius
    for (let i = 0; i < side; i++) {
      const v = gray[pos++]
      dot += values[k++] * v
      sum += v
      squares += v * v
    }
  }
  const variance = squares - sum * sum / k
  return variance > 9 * k ? dot / Math.sqrt(variance) : 0
}

function match(gray, width, height, patch, dx, dy, wide) {
  let best = 0, result
  const cx = patch.x + dx, cy = patch.y + dy
  const range = wide ? 32 : 8
  const right = Math.min(cx + range, width - radius - 1)
  const bottom = Math.min(cy + range, height - radius - 1)
  for (let y = Math.max(radius, cy - range); y <= bottom; y++) {
    for (let x = Math.max(radius, cx - range); x <= right; x++) {
      // Prefer a nearby match when the scene contains a repeated pattern.
      const distance = Math.abs(x - cx) + Math.abs(y - cy)
      const score = correlation(gray, width, x, y, patch.values) - distance * 0.0005
      if (score > best) {
        best = score
        result = { x: x - patch.x, y: y - patch.y, score, px: patch.x, py: patch.y }
      }
    }
  }
  return best >= 0.71 ? result : null
}

export function createTracker({ width, height, patches, cx, cy }) {
  const read = reader(width, height)
  let dx = 0, dy = 0, misses = 0
  function consensus(gray, wide) {
    const moves = patches.map(p => match(gray, width, height, p, dx, dy, wide)).filter(Boolean)
    const required = Math.min(4, Math.max(2, Math.ceil(patches.length / 4)))
    if (moves.length < required) return null
    let best = 0, estimate = null
    // Each pair gives a candidate change in scale (u) and rotation (v).
    // Compare displacements at the center of the marked areas. Use matches
    // within 2.5 pixels of each other and keep the strongest agreement.
    function fit(a, u, v) {
      const x = a.x - u * (a.px - cx) + v * (a.py - cy)
      const y = a.y - v * (a.px - cx) - u * (a.py - cy)
      let total = 0, count = 0, sx = 0, sy = 0
      for (const m of moves) {
        const mx = m.x - u * (m.px - cx) + v * (m.py - cy)
        const my = m.y - v * (m.px - cx) - u * (m.py - cy)
        const error = (mx - x) ** 2 + (my - y) ** 2
        if (error > 6.25) continue
        const score = m.score * (1 - error / 12.5)
        total += score
        sx += score * mx
        sy += score * my
        count++
      }
      if (count >= required && total > best) {
        estimate = { x: sx / total, y: sy / total }
        best = total
      }
    }
    for (let i = 0; i < moves.length; i++) {
      const a = moves[i]
      fit(a, 0, 0)
      if (required < 3) continue
      for (let j = 0; j < i; j++) {
        const b = moves[j]
        const x = b.px - a.px, y = b.py - a.py
        const d = x * x + y * y
        if (d < 25 * 25) continue
        const u = ((b.x - a.x) * x + (b.y - a.y) * y) / d
        const v = ((b.y - a.y) * x - (b.x - a.x) * y) / d
        if (Math.abs(u) < 0.2 && Math.abs(v) < 0.2) fit(a, u, v)
      }
    }
    return estimate
  }
  return frame => {
    if (patches.length < 2) return { x: 0, y: 0, locked: false }
    const gray = read(frame)
    // The first decoded frame can be far from the frame used to mark the lights.
    // Retry immediately on loss, then periodically to limit camera load.
    let offset = consensus(gray, false)
    if (!offset && misses % 5 === 0) offset = consensus(gray, true)
    const locked = !!offset
    if (locked) {
      dx = Math.round(offset.x)
      dy = Math.round(offset.y)
      misses = 0
    } else misses++
    return { x: dx / width, y: dy / height, locked }
  }
}

export function moved(region, motion) {
  if (!motion) return region
  const x = Math.max(0, Math.min(1 - region.w, region.x + motion.x))
  const y = Math.max(0, Math.min(1 - region.h, region.y + motion.y))
  return { ...region, x, y }
}
