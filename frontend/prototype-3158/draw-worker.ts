// PROTOTYPE (#3158), throwaway. Decodes HEVC in WebAssembly lanes, keeps the
// few frames ahead of the element's clock and draws the current one in the
// colours of an ordinary screen. The page only sends packets and the clock.

import { FRAGMENT, VERTEX } from './shaders'
import { now, type FromWorker, type ToWorker } from './protocol'

type Packet = { ts: number; dur: number; key: boolean; data: ArrayBuffer }
type Order = { cvsId: number; poc: number }
type Packed = Order & {
  format: string
  data: Uint16Array<ArrayBuffer> | Uint8Array<ArrayBuffer>
  width: number
  height: number
}
/** Packets from a keyframe to the next, and the pictures an open one shows
 * before that. `whole` once no more come. */
type Stretch = { start: number; end: number; packets: Packet[]; whole: boolean }
type Frame = { ts: number; dur: number; image: Packed }

const EPS = 0.002
const say = (message: FromWorker) => self.postMessage(message)
let setup: Extract<ToWorker, { type: 'init' }>
let gl: WebGL2RenderingContext
let stretches: Stretch[] = []
let ended = false
let frames: Frame[] = []
let lanes: Lane[] = []
/** The next stretch no lane has taken starts at this keyframe. */
let nextKey: number | undefined
let clock = { time: 0, at: 0, rate: 0 }
let seek = 0
let held = true
/** From a seek until its frame shows: only the lane that has it works, so
 * the others take no thread and no memory bus from it. */
let catching = false
let drawn = -1
let hidden = false
let stopped = false
let stalled = false
/** The lanes were closed while hidden: what they had is gone. */
let reopened = false
let parked: Frame[] = []
const counts = { drawn: 0, dropped: 0, holds: 0, decoded: 0, peak: 0, drawMs: 0, restarts: 0 }
let decodeSince = 0

/** One decoder thread, on one stretch between two keyframes at a time. */
class Lane {
  private worker = new Worker('/hevc/decode-worker.js')
  private slots: { ts: number; dur: number }[] = []
  private suppressed: Order[] = []
  private stretch: Stretch = { start: 0, end: 0, packets: [], whole: true }
  private fed = 0
  private inFlight = 0
  private flushing = false
  busy = false
  /** The latest frame it gave, in the order shown. */
  passed = -1
  dead = false

  constructor() {
    this.worker.onmessage = ({ data }) => this.hear(data)
    this.worker.onerror = (event) => console.error('lane', event.message)
    this.worker.postMessage({
      type: 'init',
      wasmUrl: '/hevc/hevc-decode.js',
      wasmBinaryUrl: '/hevc/hevc-decode.wasm',
      nalLengthSize: setup.nalLengthSize,
      parameterSets: setup.parameterSets,
      i420p10: true,
    })
  }

  get start() {
    return this.stretch.start
  }

  take(stretch: Stretch) {
    this.busy = true
    this.stretch = stretch
    this.fed = 0
    this.passed = -1
    this.slots = []
    this.suppressed = []
    this.flushing = false
    this.pump()
  }

  /** The clock went past all it had to give: what is left is not decoded. */
  giveUp() {
    this.fed = this.stretch.packets.length
  }

  get end() {
    return this.stretch.end
  }

  pump() {
    if (!this.busy || this.dead) return
    // The lane the screen waits for always goes on; others mind the cap.
    const first = lanes.every((l) => !l.busy || l.start >= this.start || l.end <= at())
    if (catching && !first) return
    while (
      this.fed < this.stretch.packets.length &&
      this.inFlight < 4 &&
      (frames.length + parked.length + laneFlight() < setup.cap ||
        (first && this.passed < at() + 0.5))
    ) {
      const packet = this.stretch.packets[this.fed++]!
      const at = this.slots.findIndex((slot) => slot.ts > packet.ts)
      this.slots.splice(at < 0 ? this.slots.length : at, 0, packet)
      this.inFlight++
      const copy = packet.data.slice(0)
      this.worker.postMessage({ type: 'decode', data: copy }, [copy])
    }
    if (
      (this.stretch.whole || this.end <= at()) &&
      this.fed === this.stretch.packets.length &&
      !this.inFlight &&
      !this.flushing
    ) {
      this.flushing = true
      this.worker.postMessage({ type: 'flush' })
    }
  }

  get flight() {
    return this.inFlight
  }

  private hear(message: {
    type: string
    message?: string
    frames?: Packed[]
    suppressed?: Order[]
  }) {
    if (this.dead) return
    if (message.type === 'error') return console.error('lane', message.message)
    if (message.type === 'ready') return
    if (message.type === 'output') {
      this.inFlight--
      this.suppressed.push(...message.suppressed!)
    }
    for (const image of message.frames!) {
      for (let i = this.suppressed.length - 1; i >= 0; i--) {
        const s = this.suppressed[i]!
        if (s.cvsId < image.cvsId || (s.cvsId === image.cvsId && s.poc < image.poc)) {
          this.suppressed.splice(i, 1)
          this.slots.shift()
        }
      }
      const slot = this.slots.shift()
      counts.decoded++
      if (slot) this.passed = slot.ts
      if (!slot || slot.ts < this.start - EPS || slot.ts >= this.stretch.end - EPS) continue
      ;(stalled ? parked : frames).push({ ...slot, image })
    }
    frames.sort((a, b) => a.ts - b.ts)
    if (message.type === 'flushed') this.busy = false
    counts.peak = Math.max(counts.peak, frames.length + parked.length)
    // A first frame, or one a stopped element waits for, goes out at once.
    if (held || clock.rate === 0) tick()
    schedule()
  }

  close() {
    this.dead = true
    this.worker.terminate()
  }
}

const laneFlight = () => lanes.reduce((sum, lane) => sum + lane.flight, 0)
/** Frames in a row from the clock on. */
function ahead() {
  let count = 0
  let next: number | undefined
  const time = at()
  for (const frame of frames) {
    if (frame.ts + frame.dur <= time + EPS) continue
    if (next === undefined ? frame.ts > time + EPS + 0.03 : frame.ts > next + 0.02) break
    next = frame.ts + frame.dur
    count++
  }
  return count
}

/** The film's time now, by the last word of the element. */
const at = () => clock.time + (clock.rate ? ((now() - clock.at) / 1000) * clock.rate : 0)

/** Files a packet under its stretch. */
function file(packet: Packet) {
  const last = stretches.at(-1)
  if (packet.key) {
    if (last) last.end = packet.ts
    stretches.push({ start: packet.ts, end: Infinity, packets: [packet], whole: false })
    return
  }
  if (!last) return
  const before = stretches.at(-2)
  if (before && !before.whole) {
    if (packet.ts < last.start) {
      if (last.packets.length === 1) before.packets.push(last.packets[0]!)
      before.packets.push(packet)
    } else before.whole = true
  }
  last.packets.push(packet)
}

/** Gives free lanes the next stretches. */
function schedule() {
  if (stopped) return
  const time = at()
  // Behind the clock: go to the stretch it is in, not through those before.
  const covering = stretches.findLast((s) => s.start <= time + EPS)
  if (nextKey !== undefined && covering && covering.start > nextKey) nextKey = covering.start
  for (const lane of lanes) {
    if (lane.busy && lane.end <= time) lane.giveUp()
    if (!lane.busy && nextKey !== undefined) {
      const index = stretches.findIndex((s) => s.start >= nextKey! - EPS)
      const stretch = stretches[index]
      if (stretch) {
        // The one after is not here yet: just past this one.
        nextKey = stretches[index + 1]?.start ?? (ended ? undefined : stretch.start + 0.01)
        lane.take(stretch)
      }
    }
    lane.pump()
  }
}

function restart(time: number) {
  frames = []
  parked = []
  for (const lane of lanes)
    if (lane.busy) {
      lane.close()
      lanes[lanes.indexOf(lane)] = new Lane()
    }
  nextKey = stretches.findLast((s) => s.start <= time + EPS)?.start ?? 0
  schedule()
}

function tick() {
  if (!gl || stopped) return
  const time = at()
  while (
    frames.length &&
    (frames[1] ? frames[1].ts <= time + EPS : frames[0]!.ts + frames[0]!.dur <= time - 0.5)
  ) {
    const gone = frames.shift()!
    if (gone.ts > drawn) counts.dropped++
  }
  const frame = frames[0]
  const last = ended && !lanes.some((l) => l.busy) && nextKey === undefined && frames.length <= 1
  // The element's time may step back some milliseconds when its speed changes:
  // the frame already on the screen still counts, or a held film never goes on.
  const reached = frame && (frame.ts <= time + EPS || (frame.ts === drawn && frame.ts < time + 0.1))
  const current = reached && (frame.ts + frame.dur > time - EPS || last)
  if (!current && !last && !stalled && gone(time)) {
    counts.restarts++
    restart(time)
    return
  }
  if (current && frame.ts !== drawn && !hidden) {
    draw(frame.image)
    drawn = frame.ts
    catching = false
    counts.drawn++
    say({ type: 'shown', ts: frame.ts, at: now(), seek })
  }
  if (!current && !held && !hidden && !last && clock.rate) {
    held = true
    counts.holds++
    say({ type: 'hold', time })
  } else if (held && current && (last || ahead() >= setup.resume || !nextSoon(time))) {
    held = false
    say({ type: 'go', seek })
  }
  // Even with the queue full: later lanes may hold all of it while the lane on
  // the screen is empty, and only this wakes that one.
  schedule()
}

/** Nobody will bring the frame of `time` any more: the clock went back, or the
 * worker's guess of it ran ahead while the page was silent. */
function gone(time: number) {
  const lane = lanes.find((l) => l.busy && l.start <= time + EPS && l.end > time + EPS)
  if (lane) return lane.passed > time + EPS
  if (nextKey !== undefined && nextKey <= time + EPS) return false
  return stretches.some((s) => s.start <= time + EPS && s.end > time + EPS)
}

/** Whether more frames are still to come after `time`. */
const nextSoon = (_: number) => nextKey !== undefined || lanes.some((l) => l.busy)

function draw({ data, width, height }: Packed) {
  const began = performance.now()
  const samples = data as Uint16Array<ArrayBuffer>
  let offset = 0
  for (const unit of [0, 1, 2]) {
    const w = unit ? Math.ceil(width / 2) : width
    const h = unit ? Math.ceil(height / 2) : height
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED_INTEGER, gl.UNSIGNED_SHORT, samples, offset)
    offset += w * h
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  counts.drawMs += performance.now() - began
}

function graphics({ canvas, width, height }: typeof setup) {
  canvas.width = width
  canvas.height = height
  canvas.addEventListener('webglcontextlost', () => say({ type: 'lost' }))
  gl = canvas.getContext('webgl2', { alpha: false, antialias: false })!
  const made = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(made, shader)
  }
  gl.linkProgram(made)
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error('program')
  gl.useProgram(made)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2)
  for (const [unit, name] of ['luma', 'blue', 'red'].entries()) {
    gl.uniform1i(gl.getUniformLocation(made, name), unit)
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    const half = unit ? 2 : 1
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16UI, Math.ceil(width / half), Math.ceil(height / half))
  }
}

self.onmessage = ({ data: message }: MessageEvent<ToWorker>) => {
  switch (message.type) {
    case 'init': {
      setup = message
      // The decoders load while the shaders compile.
      lanes = Array.from({ length: message.lanes }, () => new Lane())
      graphics(message)
      decodeSince = now()
      nextKey = 0
      const loop = () => {
        tick()
        requestAnimationFrame(loop)
      }
      requestAnimationFrame(loop)
      // A hidden page has no animation frames: what passed is still dropped.
      setInterval(() => hidden && tick(), 50)
      break
    }
    case 'packet':
      file(message)
      schedule()
      break
    case 'end':
      ended = true
      for (const s of stretches) s.whole = true
      if (nextKey !== undefined && !stretches.some((s) => s.start >= nextKey! - EPS)) nextKey = undefined
      schedule()
      break
    case 'evict': {
      while (stretches[1] && stretches[1].start <= message.before) stretches.shift()
      break
    }
    case 'reset':
      stretches = []
      ended = false
      break
    case 'clock':
      // Said before the seek the worker already knows of: too old.
      if (message.seek === seek) clock = message
      break
    case 'seek':
      seek = message.seek
      clock = { time: message.time, at: now(), rate: 0 }
      held = true
      drawn = -1
      if (reopened || !frames.some((f) => f.ts <= message.time + EPS && f.ts + f.dur > message.time + EPS))
      {
        catching = setup.alone
        restart(message.time)
      }
      reopened = false
      tick()
      break
    case 'hidden':
      hidden = message.hidden
      if (hidden && message.stop) {
        stopped = true
        frames = []
        parked = []
        for (const lane of lanes) lane.close()
      } else if (!hidden && stopped) {
        stopped = false
        reopened = true
        lanes = lanes.map(() => new Lane())
      }
      break
    case 'stall':
      stalled = message.on
      if (!stalled) {
        frames.push(...parked)
        frames.sort((a, b) => a.ts - b.ts)
        parked = []
        tick()
      }
      break
    case 'lose':
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      break
    case 'stats': {
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      say({
        type: 'stats',
        stats: {
          ...counts,
          queued: frames.length,
          state: {
            time: at(), held, ended, nextKey, seek,
            frames: [frames[0]?.ts, frames.at(-1)?.ts],
            stretches: stretches.map((x) => x.start).join(' '),
            lanes: lanes.map((l) => (l.busy ? `${l.start}:${l.flight}` : '-')).join(' '),
          },
          seconds: (now() - decodeSince) / 1000,
          renderer: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
        },
      })
    }
  }
}
