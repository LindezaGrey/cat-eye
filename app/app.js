import { createApp, reactive, ref, shallowRef, triggerRef, computed, watch, onMounted, nextTick } from 'https://cdn.jsdelivr.net/npm/vue@3.5.48/dist/vue.esm-browser.prod.js'
import { channels, createSampler, autoThreshold, pulses, morse, sampleBits, framedAscii, csv } from './signal.js'
import { createTracker, referenceFrame, moved } from './tracking.js'
import { VideoView } from './viewport.js'
import { Icon } from './icons.js'
import { paint, upperBound, clamp, labelHeight } from './plot.js'

const colors = ['#a4ed69', '#ff83ba', '#63ded6', '#ffbb47', '#aca9ff', '#ff9161']
const corners = ['nw', 'ne', 'sw', 'se']
const timecode = t => [Math.floor(t / 60), Math.floor(t % 60)].map(n => String(n).padStart(2, '0')).join(':')
const fill = n => ({ '--fill': (n || 0) + '%' })
const boxStyle = r => ({
  left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%',
  height: r.h * 100 + '%', '--color': r.color
})

createApp({
  components: { Icon },
  setup() {
    const stage = ref(), frame = ref(), video = ref(), canvas = ref(), output = ref(), dialog = ref()
    const sourcePanel = ref(), plotPanel = ref(), expanded = ref(false)
    const source = ref(null), filename = ref(''), ready = ref(false), playing = ref(false)
    const width = ref(1), height = ref(1), time = ref(0), duration = ref(0), speed = ref(1)
    const view = reactive(new VideoView())
    const scanning = ref(false), progress = ref(0), fallback = ref(false), count = shallowRef(0)
    const regions = ref([]), editing = ref(), active = ref(), adding = ref(false), draft = ref()
    const handheld = ref(false)
    const liveMotion = shallowRef(null)
    let follow, fileReference
    const inputId = ref(), clockId = ref(null), mode = ref('Binary'), invert = ref(false)
    const offset = ref(0), bitMs = ref(1000), dotMs = ref(150), adaptiveMorse = ref(true)
    const gapBits = ref(0), fullRecording = ref(false)
    const windowSize = ref(10), modal = ref(''), notice = ref(''), error = ref(''), copied = ref(false)
    const stopped = ref(false), still = ref()
    const devices = ref([]), deviceId = ref(), controls = ref([]), canAuto = ref(false)
    const requesting = ref(false), exposureAuto = ref(false)
    const sample = createSampler(document.createElement('canvas'))
    let worker, file, url, track, requestId = 0, nextId = 1, liveStart, timer, drag, pointer
    let rows = [], animation, scanTimer
    const previewValues = ref([])
    const inputIndex = computed(() => regions.value.findIndex(r => r.id === inputId.value))
    const input = computed(() => regions.value[inputIndex.value])
    const clockIndex = computed(() => regions.value.findIndex(r => r.id === clockId.value))
    const thresholds = computed(() => {
      // Read the revision once. Keep frame arrays outside Vue's deep proxy.
      const total = count.value
      return regions.value.map((r, i) => r.auto ? (total ? autoThreshold(rows, i) : 50) : r.threshold)
    })
    const cursor = computed(() => count.value && upperBound(rows, time.value + 0.0001))
    const pendingFrame = computed(() => scanning.value && (!count.value || time.value > rows.at(-1).t + 0.0001))
    const motion = computed(() => {
      if (!handheld.value) return null
      if (source.value === 'camera' || fallback.value || pendingFrame.value) return liveMotion.value
      return rows[cursor.value - 1]?.motion
    })
    const current = computed(() => {
      if (pendingFrame.value) return previewValues.value
      const now = time.value
      const row = rows[cursor.value - 1]
      return row && now - row.t < 0.2 ? row.values : previewValues.value
    })
    function decode(runs, clock) {
      if (mode.value === 'Pulses') {
        const labels = runs.map(({ start, end, on }) => ({
          start, end, label: (on ? '+' : '−') + Math.round((end - start) * 1000)
        }))
        return { labels, text: labels.map(s => s.label + 'ms').join(' ') }
      }
      if (mode.value === 'Morse') {
        const dot = adaptiveMorse.value ? 0 : Math.max(10, dotMs.value) / 1000
        const { code, text, inferredSpacing, labels } = morse(runs, dot)
        return { text: code ? code + '\n' + text : '', inferredSpacing, labels }
      }
      const { bits, labels } = sampleBits(runs, clock, Math.max(bitMs.value, 10) / 1000, Math.max(0, offset.value))
      return mode.value === 'ASCII' ? framedAscii(bits, gapBits.value, labels)
        : { text: bits.match(/.{1,4}/g)?.join(' ') || '', labels }
    }
    const decodedRegions = computed(() => {
      const end = fullRecording.value ? count.value : cursor.value
      if (!end) return []
      const data = end === rows.length ? rows : rows.slice(0, end)
      const levels = thresholds.value
      const clockInput = mode.value === 'Binary' || mode.value === 'ASCII' ? clockIndex.value : -1
      const clock = clockInput < 0 ? null : pulses(data, clockInput, levels[clockInput])
      return regions.value.map((region, i) => {
        if (!region.visible && i !== inputIndex.value) return null
        // The clock region uses the fixed interval when decoded as data.
        const runs = i === clockInput && !invert.value ? clock : pulses(data, i, levels[i], invert.value)
        return decode(runs, i === clockInput ? null : clock)
      })
    })
    const decoded = computed(() => decodedRegions.value[inputIndex.value] ?? { text: '' })
    const plotRows = computed(() => regions.value.flatMap(({ visible, name, color }, index) =>
      visible ? [{ index, name, color, labels: decodedRegions.value[index]?.labels ?? [] }] : []))
    const result = computed(() => decoded.value.text)
    watch(result, () => { if (output.value) output.value.scrollTop = output.value.scrollHeight }, { flush: 'post' })
    watch(inputId, id => {
      if (id === clockId.value) clockId.value = null
    })

    function spark(i) {
      let path = ''
      const end = cursor.value, start = Math.max(0, end - 150)
      for (let j = start; j < end; j++) {
        const x = 82 * (j - start) / Math.max(1, end - start - 1)
        path += (j === start ? 'M' : 'L') + x.toFixed(1) + ' ' + (26 - rows[j].values[i] * 0.25).toFixed(1)
      }
      return path
    }
    function draw() {
      return paint(canvas.value, rows, plotRows.value, time.value, duration.value, windowSize.value, pointer, mode.value)
    }
    function redraw() {
      cancelAnimationFrame(animation)
      animation = requestAnimationFrame(draw)
    }
    watch([time, count, duration, windowSize, plotRows, mode], redraw)
    function hoverPlot(e) { pointer = e.offsetX; redraw() }
    function leavePlot() { pointer = null; redraw() }
    function plotSeek(e) {
      pointer = e.offsetX
      const t = draw()
      if (t != null && source.value !== 'camera') seek(t)
    }
    function tell(message) {
      notice.value = message
      clearTimeout(timer)
      timer = setTimeout(() => { notice.value = '' }, 4500)
    }
    function show(title) {
      modal.value = title
      nextTick(() => dialog.value.showModal())
    }
    async function copy() {
      try {
        await navigator.clipboard.writeText(result.value)
        copied.value = true
        setTimeout(() => { copied.value = false }, 1600)
      } catch { tell('Select the output and copy it manually.') }
    }
    function download() {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([csv(rows, regions.value)], { type: 'text/csv;charset=utf-8' }))
      a.download = 'cat-eye-' + new Date().toISOString().replaceAll(':', '-') + '.csv'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    }

    function focusRegion(region) {
      cancel()
      active.value = region.id
      view.focus(displayed(region))
      stage.value.focus({ preventScroll: true })
      const rect = stage.value.getBoundingClientRect()
      if (rect.top < 0 || rect.bottom > window.innerHeight) {
        stage.value.scrollIntoView({ block: 'center' })
      }
    }
    function viewKey(e) {
      const delta = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key]
      if (delta) view.transform(1, { x: 0, y: 0 }, { x: delta[0], y: delta[1] })
      else if (e.key === '+' || e.key === '=') view.step(1)
      else if (e.key === '-') view.step(-1)
      else if (e.key === '0') view.fit()
      else return
      e.preventDefault()
    }
    function makeRegion(box) {
      const id = nextId++
      return { id, name: 'Region ' + id, channel: 'luma', visible: true, threshold: 50, auto: true,
        color: colors.find(c => !regions.value.some(r => r.color === c)), ...box }
    }
    // Edits use the coordinates visible at the playhead as the next reference.
    function rebase() {
      if (!motion.value) return
      for (const r of regions.value) {
        const { x, y } = moved(r, motion.value)
        r.x = x
        r.y = y
      }
    }
    function toggleTracking() {
      rebase()
      handheld.value = !handheld.value
      follow = liveMotion.value = null
      if (source.value === 'file') scan(handheld.value ? fileReference : null)
    }
    function sampleFrame() {
      const v = video.value
      const boxes = regions.value
      if (!handheld.value || !boxes.length) return sample(v, boxes)
      follow ??= createTracker(fileReference || referenceFrame(v, boxes))
      liveMotion.value = follow(v)
      return sample(v, boxes.map(r => moved(r, liveMotion.value)))
    }
    function displayed(r) {
      return draft.value?.id === r.id ? draft.value : moved(r, motion.value)
    }
    function edit(r) { editing.value = { ...r }; show('Edit region') }
    function saveRegion() {
      const region = regions.value.find(r => r.id === editing.value.id)
      const changed = region.channel !== editing.value.channel
      if (changed && track) rebase()
      region.name = editing.value.name
      region.channel = editing.value.channel
      dialog.value.close()
      if (changed) scan(fileReference)
    }
    function remove() {
      rebase()
      const id = editing.value.id
      regions.value = regions.value.filter(r => r.id !== id)
      if (clockId.value === id) clockId.value = null
      if (inputId.value === id) inputId.value = regions.value[0]?.id
      dialog.value.close()
      scan()
    }
    function point(e) {
      const b = frame.value.getBoundingClientRect()
      return { x: clamp((e.clientX - b.left) / b.width, 0, 1), y: clamp((e.clientY - b.top) / b.height, 0, 1) }
    }
    function begin(e, region, action) {
      if (!ready.value || (e.button !== 0 && e.button !== 1)) return
      const pan = e.button === 1 || e.shiftKey || stopped.value ||
        (view.zoom > 1 && !adding.value && !region)
      view.start(e, stage.value, pan)
      if (view.panning) {
        if (drag) cancel()
        e.preventDefault()
        stage.value.focus({ preventScroll: true })
        return
      }
      if (drag || e.target === stage.value) return
      if (adding.value) region = null
      if (!region && regions.value.length >= colors.length) return tell('Use up to six regions.')
      const p = point(e)
      if (!region) action = 'new'
      const original = region ? { ...displayed(region) } : makeRegion({ ...p, w: 0, h: 0 })
      draft.value = { ...original }
      active.value = original.id
      drag = { start: p, original, region, action, id: e.pointerId }
    }
    function move(e) {
      view.move(e, stage.value)
      if (!drag || drag.id !== e.pointerId) return
      const { start, original: o, action } = drag
      const r = draft.value
      const p = point(e)
      if (action === 'move') {
        r.x = clamp(o.x + p.x - start.x, 0, 1 - r.w)
        r.y = clamp(o.y + p.y - start.y, 0, 1 - r.h)
      } else {
        const x = action === 'new' ? start.x : o.x + (action.endsWith('w') ? o.w : 0)
        const y = action === 'new' ? start.y : o.y + (action.startsWith('n') ? o.h : 0)
        Object.assign(r, { x: Math.min(x, p.x), y: Math.min(y, p.y), w: Math.abs(x - p.x), h: Math.abs(y - p.y) })
      }
    }
    function lostPointer(e) {
      view.end(e.pointerId)
      if (drag?.id === e.pointerId) cancel()
    }
    function finish(e) {
      view.end(e.pointerId)
      if (!drag || drag.id !== e.pointerId) return
      const { region, original } = drag
      const r = draft.value
      if (r.w * frame.value.clientWidth < 7 || r.h * frame.value.clientHeight < 7) return cancel()
      if (!['x','y','w','h'].some(key => r[key] !== original[key])) return cancel()
      rebase()
      if (region) Object.assign(region, r)
      else {
        regions.value.push(r)
        if (!input.value) inputId.value = r.id
      }
      draft.value = drag = null
      adding.value = false
      scan()
    }
    function cancel() {
      if (drag?.action === 'new') nextId--
      draft.value = drag = null
      adding.value = false
    }
    function nudge(e, r) {
      const delta = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }[e.key]
      if (!delta || stopped.value) return
      e.preventDefault()
      rebase()
      r.x = clamp(r.x + delta[0] / width.value, 0, 1 - r.w)
      r.y = clamp(r.y + delta[1] / height.value, 0, 1 - r.h)
      scan()
    }
    function clearRows() {
      follow = liveMotion.value = null
      clearTimeout(scanTimer)
      worker?.terminate()
      worker = null
      scanning.value = fallback.value = false
      progress.value = count.value = 0
      rows = []
      previewValues.value = []
      redraw()
    }
    function resetLive() {
      clearRows()
      time.value = 0
      liveStart = undefined
    }
    function clearCapture() {
      rebase()
      resetLive()
    }
    function playbackOnly() {
      clearRows()
      fallback.value = true
      tell('Play the video to collect samples. Rewind to sample from the start.')
      preview()
    }
    function scan(anchor = null) {
      if (track) return resetLive()
      clearRows()
      fileReference = null
      if (!ready.value || !regions.value.length) return
      // Retain the frame where the boxes were drawn, even if tracking is
      // enabled later at a different playback time.
      fileReference = anchor || (video.value.readyState >= 2 ? referenceFrame(video.value, regions.value) : null)
      const reference = handheld.value ? fileReference : null
      if (!window.VideoDecoder || !window.OffscreenCanvas || (handheld.value && !reference)) return playbackOnly()
      scanning.value = true
      preview()
      scanTimer = setTimeout(() => {
        worker = new Worker('./scan.js', { type: 'module' })
        worker.onerror = playbackOnly
        worker.onmessage = ({ data }) => {
          if (data.error) return playbackOnly()
          rows.push(...data.batch)
          count.value = rows.length
          progress.value = Math.min(99, Math.floor((rows.at(-1)?.t || 0) / duration.value * 100))
          if (data.done) {
            worker.terminate()
            worker = null
            scanning.value = false
            if (!rows.length) playbackOnly()
          }
        }
        worker.postMessage({ file, reference, regions: regions.value.map(r => ({ ...r })) })
      }, 120)
    }
    function preview() {
      if (stopped.value || video.value.readyState < 2) return
      if (!track) time.value = video.value.currentTime
      previewValues.value = fallback.value || track || pendingFrame.value ? sampleFrame()
        : sample(video.value, regions.value.map(r => moved(r, motion.value)))
      if (fallback.value) record(time.value, previewValues.value)
    }
    function record(t, values) {
      if (!values.length) return
      if (track && rows.length && rows[0].t < t - 300) rows.splice(0, upperBound(rows, t - 300))
      if (fallback.value && t <= rows.at(-1)?.t) rows.length = upperBound(rows, t - 0.0001)
      rows.push({ t, values, motion: liveMotion.value })
      // The rolling camera buffer can replace samples without changing its length.
      if (count.value === rows.length) triggerRef(count)
      else count.value = rows.length
    }
    function tick(now, info) {
      const v = video.value
      if (ready.value && v.readyState >= 2 && !v.seeking && !v.paused) {
        const t = info?.mediaTime ?? v.currentTime
        if (track) liveStart ??= t
        time.value = track ? t - liveStart : t
        if (track || fallback.value) record(time.value, sampleFrame())
        // Follow the displayed video while the worker catches up. Only the
        // worker writes the file measurements, in presentation order.
        else if (pendingFrame.value) previewValues.value = sampleFrame()
      }
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick)
      else requestAnimationFrame(tick)
    }
    function metadata() {
      const v = video.value
      width.value = v.videoWidth
      height.value = v.videoHeight
      view.aspect = width.value / height.value
      duration.value = Number.isFinite(v.duration) ? v.duration : 0
      ready.value = true
      if (track) v.play().catch(e => {
        if (e.name !== 'AbortError') { stopCamera(); tell('Camera playback failed. Try again.') }
      })
    }
    function seek(t) {
      if (ready.value && !track) time.value = video.value.currentTime = clamp(t, 0, duration.value)
    }
    function togglePlay() {
      if (!ready.value || source.value === 'camera') return
      if (video.value.paused) video.value.play().catch(e => {
        if (e.name !== 'AbortError') tell('Playback failed. Try another video.')
      })
      else video.value.pause()
    }
    function videoError() {
      ready.value = false
      clearRows()
      error.value = 'Video unavailable. Choose another source.'
    }
    function release() {
      cancel()
      stopRequest()
      stopped.value = false
      track?.stop()
      track = null
      video.value.pause()
      video.value.srcObject = null
      if (url) URL.revokeObjectURL(url)
      file = url = fileReference = null
      resetLive()
      ready.value = false
      duration.value = 0
      view.pointers.clear()
      view.panning = false
      view.fit()
      error.value = notice.value = ''
      nextId = 1
      regions.value = []
      speed.value = video.value.playbackRate = 1
      clockId.value = inputId.value = null
      fullRecording.value = false
      gapBits.value = 0
      invert.value = false
      offset.value = 0
    }
    function pickFile(e) {
      const selected = e.target.files[0]
      if (!selected) return
      e.target.value = ''
      release()
      file = selected
      source.value = 'file'
      filename.value = file.name
      url = URL.createObjectURL(file)
      video.value.src = url
    }
    function stopRequest() { requestId++; requesting.value = false }
    function stopCamera() {
      if (!track || stopped.value) return
      cancel()
      const v = video.value
      v.pause()
      still.value.width = width.value
      still.value.height = height.value
      if (v.readyState >= 2) still.value.getContext('2d').drawImage(v, 0, 0)
      track.stop()
      track = null
      stopped.value = true
      if (dialog.value.open) dialog.value.close()
    }
    async function startCamera(id) {
      if (!navigator.mediaDevices?.getUserMedia) return tell('Open Cat Eye on HTTPS or localhost to use the camera.')
      if (track && typeof id !== 'string') return show('Camera settings')
      const request = ++requestId
      requesting.value = true
      try {
        const restarting = stopped.value
        if (restarting && deviceId.value) id = deviceId.value
        const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video:
          typeof id === 'string' ? { deviceId: { exact: id } } : { facingMode: 'environment' } })
        if (request !== requestId) return stream.getTracks().forEach(t => t.stop())
        if (restarting) {
          stopRequest()
          clearCapture()
          stopped.value = false
        } else release()
        source.value = 'camera'
        track = stream.getVideoTracks()[0]
        track.onended = () => { stopCamera(); tell('Camera disconnected.') }
        filename.value = track.label
        video.value.removeAttribute('src')
        video.value.srcObject = stream
        readControls()
        devices.value = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput')
      } catch {
        if (request === requestId) {
          stopRequest()
          tell('Camera unavailable. Check access and try again.')
        }
      }
    }
    function readControls() {
      const caps = track.getCapabilities?.() || {}, s = track.getSettings()
      deviceId.value = s.deviceId
      canAuto.value = caps.exposureMode?.includes('continuous') && caps.exposureMode.includes('manual')
      exposureAuto.value = canAuto.value && s.exposureMode !== 'manual'
      controls.value = [['exposureTime','Shutter','ms'], ['iso','ISO','']].filter(([key]) =>
        caps[key] && s[key] != null).map(([key,label,unit]) => ({ key, label, unit, ...caps[key], value: s[key] }))
    }
    async function apply(settings) {
      try {
        await track.applyConstraints({ advanced: [settings] })
        const actual = track?.getSettings()
        if (actual && Object.keys(settings).some(key => settings[key] !== actual[key])) {
          tell('The camera chose a different setting.')
        }
      }
      catch { tell('The camera rejected this setting.') }
      if (track) readControls()
    }
    function setAuto(auto) { apply({ exposureMode: auto ? 'continuous' : 'manual' }) }
    function adjust(c) { apply({ [c.key]: c.value, ...(canAuto.value ? { exposureMode: 'manual' } : {}) }) }
    async function expand(el) {
      if (document.fullscreenElement) return document.exitFullscreen()
      if (expanded.value) {
        el.classList.remove('enlarged')
        expanded.value = false
      } else {
        try { await el.requestFullscreen() }
        catch { el.classList.add('enlarged'); expanded.value = true }
      }
    }
    onMounted(() => {
      const watchSize = new ResizeObserver(() => {
        view.width = stage.value.clientWidth
        view.height = stage.value.clientHeight
        redraw()
      })
      watchSize.observe(stage.value)
      watchSize.observe(canvas.value)
      document.fonts.ready.then(redraw)
      document.addEventListener('fullscreenchange', () => { expanded.value = !!document.fullscreenElement })
      window.addEventListener('keydown', e => {
        if (dialog.value.open) return
        if (e.key === 'Escape') {
          cancel()
          const enlarged = document.querySelector('.enlarged')
          if (enlarged) expand(enlarged)
        }
        if (e.code === 'Space' && (e.target === document.body || e.target === stage.value)) { e.preventDefault(); togglePlay() }
      })
      window.addEventListener('pagehide', stopCamera)
      tick()
    })
    return { stage, frame, video, still, stopped, stopCamera, canvas, output, dialog, sourcePanel, plotPanel, expanded, source, filename,
      ready, playing, width, height, time, duration, speed, view, scanning, progress, fallback, count,
      regions, editing, active, adding, draft, inputId, clockId, mode, invert, offset, gapBits, bitMs, dotMs, adaptiveMorse,
      fullRecording, decoded, plotRows, labelHeight,
      windowSize, modal, notice, error, copied, devices, deviceId, controls, canAuto, requesting, exposureAuto,
      inputIndex, input, thresholds, current, result, spark, hoverPlot, leavePlot, plotSeek, show, copy, download,
      handheld, motion, displayed, toggleTracking, clearCapture,
      focusRegion, viewKey, lostPointer, edit, saveRegion, remove, begin, move, finish, cancel, nudge, metadata, preview,
      seek, togglePlay, videoError, pickFile, stopRequest, startCamera, setAuto, adjust, expand,
      channels, colors, corners, timecode, fill, boxStyle }
  }
}).mount('#app')
