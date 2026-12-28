import { afterEach, vi } from 'vite-plus/test'
import { type ServiceConnection, simklService } from '../../src/index.ts'
import { SimklLogins, SimklSite } from '../sources/simkl-site.ts'
import { cutsAt } from './cuts.ts'
import { person } from './two-services.ts'
import { type AccountOf, undoneTwice, undoneTwiceAndCut } from './undo-twice.ts'

// The second undo of Simkl (#5099): `undo-twice.ts` says what it is.

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const accountOf: AccountOf = () => {
  const site = new SimklSite().install()
  site.applies = true
  const logins = new SimklLogins(site, person)
  // The very one of the logins, so that a death reaches it.
  const connection = Object.assign(logins.connection, {
    writeToken: (...args: Parameters<ServiceConnection['accessToken']>) =>
      logins.connection.accessToken(...args),
  })
  return {
    live: simklService(connection, 0),
    logins,
    cuts: (at, how) => cutsAt(site, (one) => one.install(), at, how, logins),
    passes: () => site.runUntil(Date.now()),
    has: ({ id }) => site.find({ imdb: id }) !== undefined,
  }
}

undoneTwice('simkl', accountOf)
undoneTwiceAndCut('simkl', accountOf)
