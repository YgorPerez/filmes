// A show that the Finder took out of Kitsu, and the undo of that (#4952), for the files of `kitsu-remade*.test.ts`.
import { expect, vi } from 'vite-plus/test'
import { NARUTO } from '../anime-shows.ts'
import { onNetwork } from '../sources/kitsu-logins.ts'
import { diesAt } from './anilist-many.ts'
import { cutsAt, emptied, untilCut } from './cuts.ts'
import { KITSU_NARUTO, useSync as sceneOf } from './kitsu-scene.ts'
import { person } from './two-services.ts'

type Hers = Parameters<Awaited<ReturnType<typeof sceneOf>>['site']['put']>[1]

const title = { kind: 'show', ids: { imdb: NARUTO } } as const

const PUT_AWAY = { on_hold: 'paused', dropped: 'left' } as const

/** Her Naruto on Kitsu, taken out there by the Finder an hour ago. One she
 * watches or has seen stays there with nothing in it: Kitsu gave that state. */
export const outOfKitsu = async (was: Hers) => {
  const scene = await sceneOf(true)
  scene.site.runUntil(Date.now() - 30_000)
  const { site, simkl, sync } = scene
  site.put(KITSU_NARUTO, was)
  await sync(2)
  // The double makes it watched with the episodes, and she put it away.
  if (was.status === 'on_hold' || was.status === 'dropped') {
    simkl.does(person, {
      change: 'state',
      title,
      state: PUT_AWAY[was.status],
      at: new Date().toISOString(),
    })
    await sync(2)
  }
  await emptied(simkl, sync, async () => {
    // So few go without a question.
  })
  expect(site.of(KITSU_NARUTO) ?? null).toEqual(
    was.status === 'current' || was.status === 'completed'
      ? expect.objectContaining({ progress: 0, ratingTwenty: null })
      : null,
  )
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 3_600_000)
  site.runUntil(Date.now() - 1000)
  return scene
}

/** Undoes it once for each point where it may be cut, and each way. */
export const endsTheSame = async (was: Hers) => {
  for (const how of ['down', 'lost', 'taken', 'dies'] as const) {
    let wasCut = true
    let at = 1
    for (; wasCut; at++) {
      const scene = await outOfKitsu(was)
      const { site, sync, undo, restart, logins } = scene
      const lives =
        how === 'dies'
          ? diesAt(logins, at)
          : cutsAt(site, onNetwork, at, how, logins)
      await untilCut(undo(), how)
      wasCut = lives()
      if (how === 'dies') await restart()
      for (let i = 0; i < 4; i++) {
        vi.setSystemTime(Date.now() + 7 * 3_600_000)
        site.runUntil(Date.now())
        await sync()
      }
      const is = site.of(KITSU_NARUTO)
      expect([how, at, is]).toMatchObject([how, at, was])
      vi.useRealTimers()
    }
    // The last round had nothing left to cut.
    expect([how, at > 4]).toEqual([how, true])
  }
}
