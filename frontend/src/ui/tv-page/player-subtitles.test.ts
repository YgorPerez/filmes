// @vitest-environment happy-dom
import { expect, test, vi } from 'vite-plus/test'
import { videoPlayer } from './player'

// The change of a subtitle for the same one in another time (#5449): between
// two lines, with the film on.

type Line = [from: number, to: number, says: string]

/** A `<track>` whose file came with `lines`, in seconds of the film. */
function comes(
  element: HTMLTrackElement,
  video: HTMLVideoElement,
  lines: Line[],
) {
  const cues = lines.map(([startTime, endTime, says]) => ({
    startTime,
    endTime,
    getCueAsHTML: () => document.createTextNode(says),
  }))
  const track = Object.assign(new EventTarget(), {
    cues,
    mode: 'hidden',
    oncuechange: null as (() => void) | null,
  })
  Object.defineProperty(track, 'activeCues', {
    get: () =>
      cues.filter(
        (c) =>
          c.startTime <= video.currentTime && video.currentTime < c.endTime,
      ),
  })
  track.addEventListener('cuechange', () => track.oncuechange?.())
  Object.defineProperty(element, 'track', { value: track })
  element.dispatchEvent(new Event('load'))
  return track
}

/** At 1 s of a film with these lines on. */
function playing(...lines: Line[]) {
  const { video, line, player } = videoPlayer()
  let at = 1
  Object.defineProperty(video, 'currentTime', { get: () => at })
  const tracks = () => [...video.querySelectorAll('track')]
  const applied = vi.fn<(ok: boolean, reason?: string) => void>()
  player.subtitles('/first.vtt', () => undefined)
  const first = comes(tracks()[0]!, video, lines)
  return {
    line,
    player,
    tracks,
    applied,
    comes: (...next: Line[]) => comes(tracks()[1]!, video, next),
    goesTo: (seconds: number) => {
      at = seconds
      first.dispatchEvent(new Event('cuechange'))
    },
  }
}

test('it waits for the line on to end', () => {
  const it = playing([0, 2, 'Oi'])
  it.player.subtitles('/fitted.vtt', it.applied, false, true)
  it.comes([0, 9, 'Tchau'])
  expect(it.line.textContent).toBe('Oi')
  expect(it.applied).not.toHaveBeenCalled()
  it.goesTo(3)
  expect(it.line.textContent).toBe('Tchau')
  expect(it.applied).toHaveBeenCalledExactlyOnceWith(true)
  expect(it.tracks().map((t) => t.getAttribute('src'))).toEqual(['/fitted.vtt'])
})

test('lines with no gap between them do not hold it', () => {
  const it = playing([0, 2, 'Oi'], [2, 4, 'Tudo bem?'])
  it.player.subtitles('/fitted.vtt', it.applied, false, true)
  it.comes([0, 9, 'Tchau'])
  it.goesTo(2)
  expect(it.line.textContent).toBe('Tchau')
  expect(it.applied).toHaveBeenCalledExactlyOnceWith(true)
})

test('one that does not load, or that she turned off meanwhile, changes nothing', () => {
  const it = playing([0, 2, 'Oi'])
  it.player.subtitles('/lost.vtt', it.applied, false, true)
  it.tracks()[1]!.dispatchEvent(new Event('error'))
  expect(it.line.textContent).toBe('Oi')
  expect(it.applied).toHaveBeenCalledExactlyOnceWith(false, 'media_error')
  it.player.subtitles('/fitted.vtt', it.applied, false, true)
  it.comes([0, 9, 'Tchau'])
  it.player.subtitles(undefined, () => undefined)
  it.goesTo(3)
  expect(it.line.textContent).toBe('')
  expect(it.tracks()).toEqual([])
  expect(it.applied).toHaveBeenCalledOnce()
})

test('promotion keeps the prepared active line and follows only its clock', () => {
  const main = playing([0, 2, 'Oi'])
  const probe = playing([0, 2, 'Oi'], [2, 4, 'Tudo bem?'])
  main.player.promote(probe.player)
  expect(main.line.textContent).toBe('Oi')
  main.goesTo(3)
  expect(main.line.textContent).toBe('Oi')
  probe.goesTo(3)
  expect(main.line.textContent).toBe('Tudo bem?')
  main.player.subtitles(undefined, () => undefined)
  expect(main.line.textContent).toBe('')
  expect(probe.tracks()).toHaveLength(0)
})
