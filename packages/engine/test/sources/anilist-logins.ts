import { vi } from 'vite-plus/test'
import {
  ACCESS_REVOKED,
  type ServiceConnection,
  type SyncRecord,
} from '../../src/index.ts'
import type { AniListSite } from './anilist-site.ts'

// What a test puts around `AniListSite` (#4198): it in the place of the network, and the app's side of a connection.

/** The engine keeps the first `fetch` it finds, so it is one for the file. */
let current: typeof fetch | undefined
const network: typeof fetch = (address, init) => current!(address, init)

/** Nothing in the test reaches another address. */
export const installed = (site: AniListSite) => {
  current = site.fetch
  vi.stubGlobal('fetch', network)
  return site
}

/** The app's side of a connection: an access with no renewal, that ends. */
export class AniListLogins {
  readonly records = new Map<string, SyncRecord>()
  readonly people: Set<string>
  /** The accesses AniList said no to. */
  readonly refused: string[] = []
  running: string | null = null
  private serial = 0

  constructor(
    private readonly site: AniListSite,
    ...people: string[]
  ) {
    this.people = new Set(people)
  }

  token = 'anilist_at_1'

  /** She connects again, with a new access. */
  connect(person: string, token = this.site.token) {
    this.people.add(person)
    this.records.delete(person)
    this.token = token
  }

  readonly connection: ServiceConnection = {
    clientId: 'app',
    signed: (account) => `signed ${Number(account) * 7}`,
    accessToken: async (person, _signal, refused) => {
      if (refused !== undefined) {
        this.refused.push(refused)
        this.people.delete(person)
        return ACCESS_REVOKED
      }
      return this.people.has(person) ? this.token : null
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
