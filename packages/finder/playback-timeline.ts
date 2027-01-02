import type {
  PlaybackTimeline,
  PlayEvent,
  PlayRoute,
} from './playback-start.ts'
import { observeConditions } from './playback-conditions.ts'
import { enteredMoving, isMovedByItself } from './playback-start-watch.ts'
import { measuring } from './playback-start-guard.ts'
import { startClock } from './start-intent.ts'

// Preserve the intent and recent history. The gap takes the last omitted
// ordinal so a receiver can distinguish eviction from a quiet interval.
export function playbackTimeline(origin: number, previous?: PlaybackTimeline) {
  const day =
    previous?.day ??
    new Date(Date.now() - Math.max(0, startClock() - origin))
      .toISOString()
      .slice(0, 10)
  const entries = [...(previous?.entries ?? [])]
  let order = entries[entries.length - 1]?.order ?? 0
  const elapsed = (at: number) => Math.max(0, Math.round(at - origin))
  function record(event: PlayEvent) {
    if (event.type === 'seen') return
    if (entries.length >= 180) {
      const last = entries[2]!
      entries.splice(1, 2, { type: 'gap', at: last.at, order: last.order })
    }
    const at = elapsed(event.at)
    entries.push(
      event.type === 'stage'
        ? {
            ...event,
            at,
            from: Math.min(at, elapsed(event.from)),
            order: ++order,
          }
        : { ...event, at, order: ++order },
    )
  }
  return {
    record,
    snapshot: (): PlaybackTimeline => ({ day, entries: [...entries] }),
  }
}

const HAVE_FUTURE_DATA = 3

// Only this short-lived map sees the player's keys.
export function followPlay(record: (event: PlayEvent) => void) {
  const files = new Map<string | number, number>()
  let pending: { file: number; route: PlayRoute } | undefined
  let effective: number | undefined
  let stalled = false
  let paused = false
  let began = false
  let attached: HTMLVideoElement | undefined
  let conditions: ReturnType<typeof observeConditions> | undefined
  let detach = () => {}
  function reference(key: string | number) {
    const file = files.get(key) ?? files.size + 1
    files.set(key, file)
    return file
  }
  function candidate(key: string | number, route: PlayRoute) {
    record({ type: 'candidate', at: startClock(), file: reference(key), route })
  }
  function attempt(key: string | number, route: PlayRoute, via = route) {
    const file = reference(key)
    conditions?.detail()
    pending = { file, route: via }
    record({ type: 'requested', at: startClock(), file, route })
  }
  function plays(at: number) {
    began = true
    if (pending) {
      if (effective !== undefined && effective !== pending.file)
        record({ type: 'switch', at })
      effective = pending.file
      record({ type: 'effective', at, ...pending })
      pending = undefined
    }
    record({
      type: stalled ? 'recovered' : paused ? 'resumed' : 'playing',
      at,
    })
    stalled = paused = false
  }
  function attach(video: HTMLVideoElement) {
    if (attached === video) return
    detach()
    attached = video
    const hear = measuring((event: Event) => {
      const at = startClock()
      if (event.type === 'ended') conditions?.finish()
      else conditions?.detail()
      switch (event.type) {
        case 'playing':
          plays(at)
          break
        case 'waiting':
          if (!video.paused && !video.seeking && !stalled && began) {
            stalled = true
            record({ type: 'stall', at })
          }
          break
        case 'pause':
          if (!video.ended && !paused) {
            paused = true
            stalled = false
            record({ type: 'pause', at })
          }
          break
        case 'seeking':
          if (!isMovedByItself(video)) record({ type: 'seek', at })
          break
        case 'error':
          record({ type: 'mediaError', at })
          break
        case 'ended':
          record({ type: 'ended', at })
          break
      }
    })
    const names = ['playing', 'waiting', 'pause', 'seeking', 'error', 'ended']
    detach = () => {
      conditions?.stop()
      conditions = undefined
      attached = undefined
      for (const name of names)
        video.removeEventListener(name, hear, name === 'ended')
    }
    conditions = observeConditions(video, record)
    // The TV stage closes the player synchronously in its own ended listener.
    for (const name of names)
      video.addEventListener(name, hear, name === 'ended')
    if (
      enteredMoving(video) &&
      pending &&
      !video.paused &&
      !video.ended &&
      video.readyState >= HAVE_FUTURE_DATA
    )
      plays(startClock())
  }
  return {
    candidate,
    attempt,
    attach,
    drain: () => conditions?.drain(),
    detail: () => conditions?.detail(),
    finish: () => conditions?.finish(),
    detach: () => detach(),
  }
}
