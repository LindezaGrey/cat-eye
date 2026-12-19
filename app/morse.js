const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,?/=-+@'
const symbols = [
  '.-', '-...', '-.-.', '-..', '.', '..-.', '--.', '....', '..', '.---', '-.-', '.-..',
  '--', '-.', '---', '.--.', '--.-', '.-.', '...', '-', '..-', '...-', '.--', '-..-', '-.--', '--..',
  '-----', '.----', '..---', '...--', '....-', '.....', '-....', '--...', '---..', '----.',
  '.-.-.-', '--..--', '..--..', '-..-.', '-...-', '-....-', '.-.-.', '.--.-.'
]
const characters = new Map(symbols.map((s, i) => [s, alphabet[i]]))
const maxLength = Math.max(...symbols.map(s => s.length))

function median(sorted) {
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

// Estimate each duration from the median of its nearest samples.
function fit(sorted, centers) {
  for (let step = 0; step < 8; step++) {
    let first = 0
    const next = []
    for (let i = 0; i < centers.length; i++) {
      const split = i + 1 < centers.length ? (centers[i] + centers[i + 1]) / 2 : Infinity
      let end = first
      while (end < sorted.length && sorted[end] < split) end++
      if (end > first) next.push(median(sorted.slice(first, end)))
      first = end
    }
    if (next.length === centers.length && next.every((value, i) => value === centers[i])) break
    centers = next
  }
  return centers
}

function gapCenters(gaps, unit) {
  if (gaps.length > 1) {
    const min = gaps[0], max = gaps.at(-1)
    const [inner, letter, word] = fit(gaps, [min, (min + max) / 2, max])
    // Closely spaced centers can be jitter within one group.
    if (word && letter >= 1.5 * inner && word >= 1.7 * letter) return [inner, letter, word]

    const [low, high] = fit(gaps, [min, max])
    if (high && high >= 1.5 * low) {
      // Use conventional ratios only to identify a missing group.
      if (low > 2.5 * unit && high > 5 * unit) return [unit, low, high]
      if (high > 4.5 * low) return [low, 3 * low, high]
      return [low, high, 7 * high / 3]
    }
  }
  return [unit, 3 * unit, 7 * unit]
}

function estimate(marks, gaps) {
  const lengths = marks.filter(t => t > 0).sort((a, b) => a - b)
  const pauses = gaps.filter(t => t > 0).sort((a, b) => a - b)
  let [dot, dash] = fit(lengths, [lengths[0], lengths.at(-1)])
  if (!dash || dash < 1.8 * dot) {
    dot = lengths.length ? median(lengths) : 0.15
    if (pauses.length && pauses[Math.floor(pauses.length / 4)] < dot / 2) dot /= 3
    dash = 3 * dot
  }
  const [inner, letter, word] = gapCenters(pauses, (dot + dash / 3) / 2)
  return { dot, dash, inner, letter, word }
}

// Refit every few flashes. Keep a full window at either edge of the recording.
function timings(marks, gaps) {
  const result = new Array(marks.length)
  const windowSize = 24, step = 6
  let previous, timing
  for (let i = 0; i < marks.length; i += step) {
    const start = Math.max(0, Math.min(marks.length - windowSize, i + step / 2 - windowSize / 2))
    if (start !== previous) {
      timing = estimate(marks.slice(start, start + windowSize), gaps.slice(start, start + windowSize - 1))
      previous = start
    }
    result.fill(timing, i, i + step)
  }
  return result
}

function fixed(marks, gaps, dot) {
  let code = ''
  for (let i = 0; i < marks.length; i++) {
    if (i && gaps[i - 1] >= 2 * dot) code += gaps[i - 1] >= 5 * dot ? ' / ' : ' '
    code += marks[i] >= 2 * dot ? '-' : '.'
  }
  return { code, inferredSpacing: false }
}

// Positive scores favor a boundary. Overlapping pause groups give weaker scores.
function boundary(gap, shorter, timing) {
  const { dot, dash, inner, letter, word } = timing
  const space = gap >= (letter + word) / 2
  const slow = inner > 1.35 * dot
  const spread = Math.max(2 * inner, letter - inner)
  const score = (2 * gap - inner - letter) / spread
  // Some senders stretch the off time as well as the on time for repeated dashes.
  const stretched = slow && shorter >= (dot + dash) / 2 &&
    gap <= shorter * inner / dot && gap <= 1.2 * letter
  // Favor keeping a character together when the sender stretches short gaps.
  const bias = slow ? 0.42 : 0.1
  const adjusted = stretched ? Math.min(-0.4, score - bias) : score - bias
  return { space, score: adjusted, inferred: score >= 0 && adjusted < 0 }
}

// Near a speed change, the window may contain two distinct sending rates.
// Check both sides of each pulse for nine consecutive durations that fit
// standard timing. Allow up to 40% spread between normalized durations.
function nearbyUnit(durations, pos) {
  let best = 0, spread = 1.4
  for (const start of [pos - 8, pos]) {
    if (start < 0 || start + 9 > durations.length) continue
    let shortest = Infinity
    for (let i = start; i < start + 9; i++) shortest = Math.min(shortest, durations[i])
    if (shortest <= 0) continue
    let high = shortest, low = shortest, hasLong = false
    for (let i = start; i < start + 9; i++) {
      const t = durations[i]
      // Odd positions are pauses. Only a pause can span seven units.
      const units = i % 2 && t > 5 * shortest ? 7 : t > 2 * shortest ? 3 : 1
      if (units > 1) hasLong = true
      high = Math.max(high, t / units)
      low = Math.min(low, t / units)
    }
    if (hasLong && high / low < spread) {
      best = (high + low) / 2
      spread = high / low
    }
  }
  return best
}

function adaptive(marks, gaps) {
  const local = timings(marks, gaps)
  const durations = []
  for (let i = 0; i < marks.length; i++) {
    if (i) durations.push(gaps[i - 1])
    durations.push(marks[i])
  }
  const signs = marks.map((t, i) => {
    const unit = nearbyUnit(durations, 2 * i)
    const threshold = unit ? 2 * unit : (local[i].dot + local[i].dash) / 2
    return t >= threshold ? '-' : '.'
  })
  const breaks = gaps.map((gap, i) => {
    const unit = nearbyUnit(durations, 2 * i + 1)
    if (unit) return { space: gap >= 5 * unit, score: gap / unit - 2 }
    return boundary(gap, Math.min(marks[i], marks[i + 1]), local[i])
  })
  return group(signs, breaks)
}

// For each prefix, keep the lowest cost path ending at a complete character.
// Each candidate pays for crossing likely breaks and splitting short pauses.
function group(signs, breaks) {
  const best = [{ cost: 0 }]
  for (let end = 1; end <= signs.length; end++) {
    let symbol = '', inside = 0
    for (let start = end - 1; start >= Math.max(0, end - maxLength); start--) {
      if (start < end - 1) {
        if (breaks[start].space) break
        inside += Math.max(0, breaks[start].score)
      }
      symbol = signs[start] + symbol
      if (!characters.has(symbol)) continue
      const split = start ? Math.max(0, -breaks[start - 1].score) : 0
      // Prefer letters over a digit or punctuation only for ambiguous gaps.
      const cost = best[start].cost + inside + split + (symbol.length > 4 ? 0.5 : 0)
      if (!best[end] || cost < best[end].cost) best[end] = { cost, start, symbol }
    }
  }
  const tokens = []
  let inferredSpacing = false
  for (let end = signs.length; end > 0;) {
    const { start, symbol } = best[end]
    tokens.push(symbol)
    if (start && breaks[start - 1].space) tokens.push('/')
    for (let i = start; i < end - 1; i++) {
      if (breaks[i].inferred || breaks[i].score >= 0) inferredSpacing = true
    }
    if (start && breaks[start - 1].score < 0) inferredSpacing = true
    end = start
  }
  return { code: tokens.reverse().join(' '), inferredSpacing }
}

export function morse(runs, dotSeconds = 0) {
  // Ignore leading and trailing silence.
  const flashes = runs.filter(r => r.on)
  const marks = flashes.map(r => r.end - r.start)
  const gaps = flashes.slice(1).map((r, i) => r.start - flashes[i].end)
  const result = dotSeconds > 0 ? fixed(marks, gaps, dotSeconds) : adaptive(marks, gaps)
  // Use the decoder's final grouping, including any inferred letter breaks.
  const labels = []
  let index = 0, text = ''
  for (const symbol of result.code.split(' ')) {
    if (!symbol) continue
    if (symbol === '/') { text += ' '; continue }
    const label = characters.get(symbol) || '?'
    const start = flashes[index].start
    index += symbol.length
    labels.push({ start, end: flashes[index - 1].end, label, detail: symbol })
    text += label
  }
  return { ...result, text, labels }
}
