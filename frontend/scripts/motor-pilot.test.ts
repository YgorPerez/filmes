import { expect, it } from 'vite-plus/test'
import { control } from './motor-control.ts'

it('resumes HTML only after the crashed Motor has released playback', async () => {
  const events: string[] = []
  const player = control({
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
