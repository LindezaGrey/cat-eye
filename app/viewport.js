import { clamp } from './plot.js'

const levels = [1, 1.5, 2, 3, 4, 6, 8, 12, 16]

// The view changes only the display rectangle shared by the video and markers.
// Store its center in source coordinates so it survives a change in screen size.
export class VideoView {
  width = 0
  height = 0
  aspect = 1
  zoom = 1
  maxZoom = levels.at(-1)
  cx = 0.5
  cy = 0.5
  pointers = new Map()
  panning = false

  get fitWidth() {
    return Math.min(this.width, this.height * this.aspect)
  }

  get bounds() {
    const w = this.fitWidth * this.zoom, h = w / this.aspect
    // Keep the original fitted area covered, even when the frame has side bars.
    const edge = 0.5 / this.zoom
    return {
      w, h,
      x: this.width / 2 - clamp(this.cx, edge, 1 - edge) * w,
      y: this.height / 2 - clamp(this.cy, edge, 1 - edge) * h
    }
  }

  get style() {
    const { w, h, x, y } = this.bounds
    return { width: w + 'px', height: h + 'px', left: x + 'px', top: y + 'px' }
  }

  fit() {
    this.zoom = 1
    this.cx = this.cy = 0.5
  }

  focus(region) {
    this.cx = region.x + region.w / 2
    this.cy = region.y + region.h / 2
    // Leave room around the box for its handles and the surrounding scene.
    const scale = Math.min(this.width / region.w, this.height * this.aspect / region.h)
    this.zoom = clamp(0.6 * scale / this.fitWidth, 1, this.maxZoom)
  }

  // Keep the source point under the cursor or the midpoint of a pinch.
  transform(factor, from, to = from) {
    const { w, h, x, y } = this.bounds
    if (!w || !h) return
    const zoom = clamp(this.zoom * factor, 1, this.maxZoom)
    if (zoom === 1) return this.fit()
    const ratio = zoom / this.zoom
    this.cx = (from.x - x + (this.width / 2 - to.x) / ratio) / w
    this.cy = (from.y - y + (this.height / 2 - to.y) / ratio) / h
    this.zoom = zoom
  }

  step(direction) {
    const percent = Math.round(this.zoom * 100)
    const next = direction > 0
      ? levels.find(n => n * 100 > percent) ?? this.maxZoom
      : levels.findLast(n => n * 100 < percent) ?? 1
    this.transform(next / this.zoom, { x: this.width / 2, y: this.height / 2 })
  }

  point(event, stage) {
    const rect = stage.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  wheel(event, stage) {
    if (this.pointers.size) return
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.height : 1)
    this.transform(Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.003)), this.point(event, stage))
  }

  start(event, stage, pan) {
    stage.setPointerCapture(event.pointerId)
    this.pointers.set(event.pointerId, this.point(event, stage))
    this.panning = pan || this.pointers.size > 1
  }

  gesture() {
    const [a, b] = this.pointers.values()
    if (!b) return { ...a, distance: 1 }
    return {
      x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
    }
  }

  move(event, stage) {
    if (!this.pointers.has(event.pointerId)) return
    const before = this.gesture()
    this.pointers.set(event.pointerId, this.point(event, stage))
    const after = this.gesture()
    if (this.panning) this.transform(after.distance / before.distance, before, after)
  }

  end(id) {
    this.pointers.delete(id)
    if (!this.pointers.size) this.panning = false
  }
}
