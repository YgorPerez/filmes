// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { videoPlayer } from './player'

// The change of a subtitle for the same one in another time (#5449): between
// two lines, with the film on.

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

/** A `<track>` whose file came, with `says` on now. */
function comes(element: HTMLTrackElement, says: () => string) {
  const cue = () => ({ getCueAsHTML: () => document.createTextNode(says()) })
  const track = {
    cues: [{}],
    get activeCues() {
      return says() ? [cue()] : []
    },
    mode: 'hidden',
    oncuechange: null as (() => void) | null,
  }
  Object.defineProperty(element, 'track', { value: track })
  element.dispatchEvent(new Event('load'))
  return track
}

function playing() {
  const { video, line, player } = videoPlayer()
  const tracks = () => [...video.querySelectorAll('track')]
  const applied = vi.fn<(ok: boolean, reason?: string) => void>()
  let says = 'Oi'
  player.subtitles('/first.vtt', () => undefined)
  const first = comes(tracks()[0]!, () => says)
  const change = (next: string) => {
    says = next
    first.oncuechange?.()
  }
  return { line, player, tracks, applied, change }
}

test('it waits for the line on to end', () => {
  const { line, player, tracks, applied, change } = playing()
  player.subtitles('/fitted.vtt', applied, false, true)
  comes(tracks()[1]!, () => 'Tchau')
  expect(line.textContent).toBe('Oi')
  expect(applied).not.toHaveBeenCalled()
  change('')
  expect(line.textContent).toBe('Tchau')
  expect(applied).toHaveBeenCalledExactlyOnceWith(true)
  expect(tracks().map((t) => t.getAttribute('src'))).toEqual(['/fitted.vtt'])
})

test('lines with no gap between them do not hold it for long', () => {
  const { line, player, tracks, applied } = playing()
  player.subtitles('/fitted.vtt', applied, false, true)
  comes(tracks()[1]!, () => 'Tchau')
  vi.advanceTimersByTime(10_000)
  expect(line.textContent).toBe('Tchau')
  expect(applied).toHaveBeenCalledExactlyOnceWith(true)
})

test('one that does not load, or that she turned off meanwhile, changes nothing', () => {
  const { line, player, tracks, applied, change } = playing()
  player.subtitles('/lost.vtt', applied, false, true)
  tracks()[1]!.dispatchEvent(new Event('error'))
  expect(line.textContent).toBe('Oi')
  expect(applied).toHaveBeenCalledExactlyOnceWith(false, 'media_error')
  player.subtitles('/fitted.vtt', applied, false, true)
  comes(tracks()[1]!, () => 'Tchau')
  player.subtitles(undefined, () => undefined)
  change('')
  vi.advanceTimersByTime(20_000)
  expect(line.textContent).toBe('')
  expect(tracks()).toEqual([])
  expect(applied).toHaveBeenCalledOnce()
})
