import { vi } from 'vite-plus/test'
import {
  ACCESS_REVOKED,
  type ServiceConnection,
  type SyncRecord,
} from '../../src/index.ts'
import type { KitsuSite } from './kitsu-site.ts'

// What a test puts around `kitsu-site.ts` (#4200): the network, and her login in memory.

/** The engine keeps the first `fetch` it finds, so it is one for the file. */
let installed: typeof fetch | undefined
const network: typeof fetch = (address, init) => installed!(address, init)

/** Nothing in the test reaches another address. */
export function onNetwork(site: KitsuSite) {
  installed = site.fetch
  vi.stubGlobal('fetch', network)
  return site
}

/** The app's side of a connection: a login of each, whose renewal rotates. */
export class KitsuLogins {
  readonly records = new Map<string, SyncRecord>()
  readonly people: Set<string>
  revoked = false
  renewals = 0
  private running: string | null = null
  private serial = 0
  private token: string

  constructor(
    private readonly site: KitsuSite,
    ...people: string[]
  ) {
    this.people = new Set(people)
    this.token = site.token
  }

  readonly connection: ServiceConnection = {
    clientId: '',
    signed: (account) => `signed ${Number(account) * 7}`,
    accessToken: async (person, _signal, refused) => {
      if (this.revoked) {
        this.people.delete(person)
        return ACCESS_REVOKED
      }
      if (!this.people.has(person)) return null
      if (refused === undefined) return this.token
      this.renewals += 1
      this.token = this.site.token
      return this.token
    },
    connected: async (person) => this.people.has(person),
    lastSync: async (person, lease) =>
      lease && lease !== this.running
        ? null
        : (this.records.get(person) ??
          (lease ? { cursor: null, syncedAt: null, failure: null } : null)),
    keepSync: async (person, record) => {
      if (this.people.has(person)) this.records.set(person, record)
    },
    startSync: async () => {
      if (this.running) return null
      this.running = String(++this.serial)
      return this.running
    },
    stageSync: async (person, lease, record) => {
      if (this.running !== lease || !this.people.has(person)) return null
      return (commit) => {
        if (commit) this.records.set(person, record)
      }
    },
    endSync: async (_person, lease) => {
      if (this.running === lease) this.running = null
    },
  }
}
