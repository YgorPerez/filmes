import { afterEach, vi } from 'vite-plus/test'
import { AniListGate, aniListService } from '../../src/index.ts'
import { AniListLogins, installed } from '../sources/anilist-logins.ts'
import { AniListSite } from '../sources/anilist-site.ts'
import { cutsAt } from './cuts.ts'
import { person } from './two-services.ts'
import { type AccountOf, undoneTwice, undoneTwiceAndCut } from './undo-twice.ts'

// The second undo of AniList (#5099): `undo-twice.ts` says what it is.

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const accountOf: AccountOf = (shows) => {
  const site = installed(new AniListSite())
  for (const { there: id } of shows)
    site.knows({ id, idMal: id, episodes: 4, title: `Show ${id}` })
  const logins = new AniListLogins(site, person)
  return {
    live: aniListService(logins.connection, new AniListGate(0)),
    logins,
    cuts: (at, how) => cutsAt(site, installed, at, how, logins),
    writesOn: ({ there }) => site.put(there, { notes: 'mine' }),
    has: ({ there }) => site.of(there) !== undefined,
  }
}

undoneTwice('anilist', accountOf)
undoneTwiceAndCut('anilist', accountOf)
undoneTwiceAndCut('anilist', accountOf, true)
