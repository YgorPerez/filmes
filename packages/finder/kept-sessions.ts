// Início's Sessões, tonight's and the last one (#2944), kept with the pages she
// has seen, so that neither a visit (#2711) nor a launch (#3416) moves the page
// when the new answer comes.
import {
  sessionsDay,
  sessionsOn,
  shownSessions,
  type HomeSessions,
} from './home-sessions.ts'
import { keptAnswer } from './loading.ts'
import { HERS, type PageStore } from './page-cache.ts'

type Read = (person: string) => Promise<HomeSessions>

/** Hers as her own Conta goes when she signs out; the person
 * in both is what the store forgets a profile by. */
const KEYS = {
  casa: (person: string) => `inicio:${JSON.stringify({ person })}`,
  own: (person: string) =>
    `${HERS}${JSON.stringify({ path: 'inicio', account: person, person })}`,
}

/** Her answers, by the Casa and as her own Conta, and the `store` that
 * forgets them whenever it forgets her pages. */
export function keptSessions(
  store: PageStore,
  now: () => Date = () => new Date(),
) {
  const keep = (key: (person: string) => string, read: Read) =>
    keptAnswer(read, {
      read: async (person) => {
        const saved = await store.read(key(person))
        return saved ? shownSessions(saved.page) : undefined
      },
      write: (person, page) =>
        store.write(key(person), { page, savedAt: now().toISOString() }),
      today: () => sessionsDay(now()),
      on: sessionsOn,
    })
  let own: ReturnType<typeof keep> | undefined
  let casa: ReturnType<typeof keep> | undefined
  return {
    store: {
      ...store,
      clear(prefix) {
        if (KEYS.own('').startsWith(prefix)) own?.forget()
        if (KEYS.casa('').startsWith(prefix)) casa?.forget()
        return store.clear(prefix)
      },
      forgetPerson(person) {
        own?.forget(person)
        casa?.forget(person)
        return store.forgetPerson(person)
      },
    } satisfies PageStore,
    /** Reads them as her own Conta, or the Casa's for the profile chosen
     * here. */
    reading(reads: { own: Read; casa: Read }) {
      const hers = (own = keep(KEYS.own, reads.own))
      const theirs = (casa = keep(KEYS.casa, reads.casa))
      return (person: string, asOwn: boolean) => (asOwn ? hers : theirs)(person)
    },
  }
}

/** How long Início waits for the Sessões when it has none of today. */
const SESSIONS_WAIT_MS = 1500

/** Her Sessões, there for Início's first drawing: one that came later would
 * push the page down on the phone, and the TV takes in none (`Catalog`). With
 * none kept of today, the ones Início shows, `asOwn` or the Casa's, wait a
 * little for the server; without `asOwn` it only takes the kept ones. */
export async function sessionsReady(
  sessions: ReturnType<ReturnType<typeof keptSessions>['reading']>,
  person: string,
  asOwn?: boolean,
  limitMs = SESSIONS_WAIT_MS,
) {
  await Promise.all(
    [true, false].map((own) =>
      own === asOwn
        ? sessions(person, own).ready(limitMs)
        : sessions(person, own).recall(),
    ),
  )
}
