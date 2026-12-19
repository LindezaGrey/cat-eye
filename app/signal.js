// Region coordinates are fractions of the uncropped frame. Levels are percentages.
export const channels = {
  luma: 'Brightness', red: 'Red', green: 'Green', blue: 'Blue', cyan: 'Cyan highlights'
}

const size = 24
const pixels = size * size

function level(data, offset, channel) {
  let total = 0
  const cyan = channel === 'cyan' && new Uint16Array(256)
  for (let i = offset; i < offset + pixels * 4; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    switch (channel) {
      case 'red': total += r; break
      case 'green': total += g; break
      case 'blue': total += b; break
      case 'cyan': cyan[Math.max(0, Math.min(g, b) - r)]++; break
      default: total += 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
  }
  // The strongest quarter isolates a small cyan LED from white reflections.
  if (cyan) {
    let remaining = pixels / 4
    for (let value = 255; remaining > 0; value--) {
      const count = Math.min(remaining, cyan[value])
      total += value * count * 4
      remaining -= count
    }
  }
  return Math.round(total * 1000 / (pixels * 255)) / 10
}

export function createSampler(canvas) {
  canvas.width = size
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false })
  return (frame, regions) => {
    if (!regions.length) return []
    const width = frame.videoWidth || frame.displayWidth
    const height = frame.videoHeight || frame.displayHeight
    if (canvas.height !== size * regions.length) canvas.height = size * regions.length
    regions.forEach(({ x, y, w, h }, i) => {
      const box = [x * width, y * height, w * width, h * height, 0, i * size, size, size]
      if (frame.draw) frame.draw(ctx, ...box)
      else ctx.drawImage(frame, ...box)
    })
    const { data } = ctx.getImageData(0, 0, size, canvas.height)
    return regions.map((r, i) => level(data, i * pixels * 4, r.channel))
  }
}

// Split the two brightness clusters at the midpoint of their means.
export function autoThreshold(rows, index) {
  let low = 100, high = 0
  for (const { values } of rows) {
    low = Math.min(low, values[index])
    high = Math.max(high, values[index])
  }
  if (high - low < 4) return 50
  let split = (low + high) / 2
  for (let step = 0; step < 8; step++) {
    let a = 0, b = 0, n = 0
    for (const { values } of rows) {
      if (values[index] < split) { a += values[index]; n++ }
      else b += values[index]
    }
    const next = (a / n + b / (rows.length - n)) / 2
    if (Math.abs(next - split) < 0.1) break
    split = next
  }
  return Math.round(split)
}

export function pulses(rows, index, threshold, invert = false) {
  const runs = []
  let on = false
  for (const { t, values } of rows) {
    // A small dead band prevents flicker at the switching level.
    const margin = runs.length ? Math.min(1, threshold, 100 - threshold) : 0
    const next = values[index] >= threshold + (on ? -margin : margin)
    if (!runs.length || next !== on) {
      if (runs.length) runs.at(-1).end = t
      runs.push({ start: t, end: t, on: next !== invert })
    }
    on = next
  }
  if (runs.length) runs.at(-1).end = rows.at(-1).t
  return runs
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,?/=-+@'
const symbols = [
  '.-', '-...', '-.-.', '-..', '.', '..-.', '--.', '....', '..', '.---', '-.-', '.-..',
  '--', '-.', '---', '.--.', '--.-', '.-.', '...', '-', '..-', '...-', '.--', '-..-', '-.--', '--..',
  '-----', '.----', '..---', '...--', '....-', '.....', '-....', '--...', '---..', '----.',
  '.-.-.-', '--..--', '..--..', '-..-.', '-...-', '-....-', '.-.-.', '.--.-.'
]

export function morse(runs, dotSeconds) {
  const lengths = runs.slice(0, -1).map(r => r.end - r.start).sort((a, b) => a - b)
  const dot = dotSeconds || lengths[Math.floor(lengths.length * 0.25)] || 0.15
  let code = ''
  for (const run of runs) {
    const units = (run.end - run.start) / dot
    if (run.on) code += units >= 2 ? '-' : '.'
    else if (units >= 2) code += units >= 5 ? ' / ' : ' '
  }
  code = code.trim().replace(/(^\/ | \/$)/g, '')
  const text = code.split(' ').map(s => s === '/' ? ' ' : alphabet[symbols.indexOf(s)] || '?').join('')
  return { code, text: code ? text : '' }
}

export function binary(runs, clock, period, offset = 0) {
  if (!runs.length) return ''
  const times = []
  if (clock) {
    for (const pulse of clock) {
      if (pulse.on) times.push((pulse.start + pulse.end) / 2)
    }
  } else {
    const step = Math.max(0.001, period)
    for (let t = runs[0].start + step / 2; t <= runs.at(-1).end; t += step) times.push(t)
  }
  let i = 0
  return times.slice(offset).map(t => {
    while (i + 1 < runs.length && runs[i + 1].start <= t) i++
    return runs[i].on ? '1' : '0'
  }).join('')
}

export function ascii(bits) {
  return (bits.match(/.{8}/g) || []).map(byte => {
    const n = parseInt(byte, 2)
    return n >= 32 && n < 127 ? String.fromCharCode(n) : '·'
  }).join('')
}

// Skip the separator only after a complete byte. Keep the final partial byte
// separate so that copying the decoded text gives only received characters.
export function framedAscii(bits, gapBits = 0) {
  const stride = 8 + Math.max(0, Math.trunc(gapBits) || 0)
  let payload = ''
  for (let i = 0; i < bits.length; i += stride) payload += bits.slice(i, i + 8)
  const end = payload.length - payload.length % 8
  return { text: ascii(payload), partial: payload.slice(end) }
}

export function csv(rows, regions) {
  const headings = regions.map(({ name, channel }, i) =>
    '"' + (i + 1) + ' ' + name.replaceAll('"', '""') + ' ' + channel + ' (%)"')
  const tracked = rows.some(row => row.motion)
  if (tracked) headings.push('tracking')
  const lines = rows.map(({ t, values, motion }) => {
    const line = [Math.round(t * 1000), ...values]
    if (tracked) line.push(motion ? (motion.locked ? 'tracking' : 'held') : 'fixed')
    return line.join(',')
  })
  return [['time_ms', ...headings].join(','), ...lines].join('\r\n') + '\r\n'
}
