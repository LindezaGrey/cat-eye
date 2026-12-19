// Decode in presentation order, independent of the screen refresh rate and playhead.
import { createSampler } from './signal.js'
import { createTracker, moved } from './tracking.js'

self.onmessage = async ({ data: { file, regions, reference } }) => {
  let input
  try {
    const { Input, ALL_FORMATS, BlobSource, VideoSampleSink } = await import(
      'https://cdn.jsdelivr.net/npm/mediabunny@1.66.8/dist/bundles/mediabunny.mjs'
    )
    input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
    const track = await input.getPrimaryVideoTrack()
    const sink = new VideoSampleSink(track, { hardwareAcceleration: 'prefer-software' })
    const sample = createSampler(new OffscreenCanvas(1, 1))
    const follow = reference && createTracker(reference)
    let batch = []
    for await (const frame of sink.samples()) {
      try {
        const motion = follow?.(frame)
        const boxes = motion ? regions.map(r => moved(r, motion)) : regions
        batch.push({ t: frame.timestamp, values: sample(frame, boxes), motion })
      } finally {
        frame.close()
      }
      if (batch.length === 60) {
        postMessage({ batch })
        batch = []
      }
    }
    postMessage({ batch, done: true })
  } catch (error) {
    postMessage({ error: error.message })
  } finally {
    input?.dispose()
  }
}
