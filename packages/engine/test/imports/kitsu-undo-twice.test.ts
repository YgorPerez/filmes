import { afterEach, vi } from 'vite-plus/test'
import { kitsuService } from '../../src/index.ts'
import { KitsuLogins, onNetwork } from '../sources/kitsu-logins.ts'
import { KitsuSite } from '../sources/kitsu-site.ts'
import { cutsAt } from './cuts.ts'
import { person } from './two-services.ts'
import { type AccountOf, undoneTwice, undoneTwiceAndCut } from './undo-twice.ts'

// The second undo of Kitsu (#5099): `undo-twice.ts` says what it is.

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const accountOf: AccountOf = (shows) => {
  const site = onNetwork(new KitsuSite())
  for (const { there: id } of shows)
    site.knows({ id, title: `Show ${id}`, episodes: 4 })
  const logins = new KitsuLogins(site, person)
  return {
    live: kitsuService(logins.connection, 0),
    logins,
    cuts: (at, how) => cutsAt(site, onNetwork, at, how, logins),
    passes: () => site.runUntil(Date.now() - 1000),
    has: ({ there }) => site.of(there) !== undefined,
  }
}

undoneTwice('kitsu', accountOf)
undoneTwiceAndCut('kitsu', accountOf)
