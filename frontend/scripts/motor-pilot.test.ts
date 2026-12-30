import { expect, it } from 'vite-plus/test'
import { control, matchesFixture, pilotModes } from './motor-control.ts'

it('resumes HTML only after the crashed Motor has released playback', async () => {
  const events: string[] = []
  const player = control({
    paired: () => true,
    async command(action) {
      if (action === 'play') return 12
      throw new Error('closed')
    },
    async release() {
      events.push('released')
    },
    async web(position) {
      events.push('HTML ' + position)
    },
  })
  await player('play')
  await player('position')
  await player('position')
  expect(events).toEqual(['released', 'HTML 12'])
})

it('cancels a pending Play without starting HTML or accepting late progress', async () => {
  const pending = Promise.withResolvers<number>()
  const events: string[] = []
  const player = control({
    paired: () => true,
    command: () => pending.promise,
    async release() {
      events.push('released')
    },
    async web() {
      events.push('HTML')
    },
  })
  const play = player('play')
  const stop = player('stop')
  pending.resolve(42)
  await stop
  expect(await play).toBeUndefined()
  expect(events).toEqual(['released'])
})

it('cancels a fallback while the Motor is still shutting down', async () => {
  const closing = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  let transfers = 0
  const player = control({
    paired: () => true,
    async command() {
      throw new Error('closed')
    },
    release() {
      started.resolve()
      return closing.promise
    },
    async web() {
      transfers++
    },
  })
  const play = player('play')
  await started.promise
  const stop = player('stop')
  closing.resolve()
  await Promise.all([play, stop])
  expect(transfers).toBe(0)
})

it('revokes both outputs when the paired profile changes during startup', async () => {
  const pending = Promise.withResolvers<number>()
  let paired = true
  const events: string[] = []
  const player = control({
    paired: () => paired,
    command: () => pending.promise,
    async release() {
      events.push('released')
    },
    async web() {
      events.push('HTML')
    },
  })
  const play = player('play')
  paired = false
  pending.resolve(1)
  expect(await play).toBeUndefined()
  expect(events).toEqual(['released'])
})

it('keeps a fixed height and rejects an unpaired profile or a different source', () => {
  const fixture = {
    fileId: 'fixture',
    url: 'https://pilot.invalid/fixture.webm',
    originalAudio: ['pt-BR'],
    next: 1,
    sourceDetails: [{ next: 1, resolution: 180 }],
  }
  expect(matchesFixture(fixture, 'pilot', 180)).toBe(true)
  expect(matchesFixture(fixture, 'pilot', 1080)).toBe(false)
  expect(matchesFixture(fixture, 'other')).toBe(false)
  expect(matchesFixture({ ...fixture, url: 'file:///movie' }, 'pilot')).toBe(
    false,
  )
  expect(matchesFixture({ ...fixture, originalAudio: ['ja'] }, 'pilot')).toBe(
    false,
  )
})

it('opens only the Stop trial on explicit opt-in and keeps fallback silent', () => {
  expect(pilotModes(['--window'])).toEqual(['stop'])
  expect(pilotModes(['--fallback-only', '--window'])).not.toContain('stop')
  expect(pilotModes([])).toContain('crash')
})

it('compares one HTML handback and one native run on the same fixture', () => {
  expect(pilotModes(['--compare', '--window'])).toEqual(['absent', 'stop'])
})

it('never captures a comparison, fallback or a hidden trial', () => {
  for (const flag of ['--compare', '--fallback-only'])
    expect(() => pilotModes(['--capture', '--window', flag])).toThrow(
      'capture requires one visible Stop trial',
    )
  expect(() => pilotModes(['--capture'])).toThrow(
    'capture requires one visible Stop trial',
  )
  expect(pilotModes(['--capture', '--window'])).toEqual(['stop'])
})

it('runs only the matched pair for the short resource control', () => {
  expect(pilotModes(['--resources', '--window'])).toEqual(['absent', 'stop'])
  expect(() => pilotModes(['--resources', '--capture', '--window'])).toThrow(
    'capture requires one visible Stop trial',
  )
})
