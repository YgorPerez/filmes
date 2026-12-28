import type { FakeService } from '../sources/fake-service.ts'
import { person } from './two-services.ts'

/** Takes everything of hers out of the other service, so that the Finder takes
 * it out of the one of the test; so much at once she has to confirm. */
export const emptied = async (
  other: FakeService,
  sync: (times?: number) => Promise<unknown>,
  confirms: () => Promise<unknown>,
) => {
  for (const { change, title } of other.list(person))
    other.does(person, {
      change:
        change === 'watched'
          ? 'unwatched'
          : change === 'rated'
            ? 'unrated'
            : 'unlisted',
      title,
    })
  await sync()
  await confirms()
  await sync(3)
}

type Fetch = typeof globalThis.fetch

/** From now on, the request number `at` to the site gets no good answer: the
 * service is `down`, or it did what was asked and its answer is `lost`. Or it
 * answers, and by then another run has `taken` the lease. The
 * answer says whether it came to that one, and ends it. The engine keeps the
 * first `fetch` it finds, so `install` puts the site's own on its way again. */
export const cutsAt = <Site extends { readonly fetch: Fetch }>(
  site: Site,
  install: (site: Site) => unknown,
  at: number,
  how: 'down' | 'lost' | 'taken',
  logins: { running: string | null },
) => {
  const { fetch } = site
  const { setTimeout } = globalThis
  let asked = 0
  // The two seconds before it asks again are over at once.
  globalThis.setTimeout = Object.assign(
    ((run: () => void, ms?: number) =>
      setTimeout(run, ms === 2000 ? 0 : ms)) as typeof setTimeout,
    setTimeout,
  )
  const put = (to: Fetch) => {
    Object.assign(site, { fetch: to })
    install(site)
  }
  put(async (...args) => {
    if (++asked !== at) return await fetch(...args)
    if (how === 'down') return new Response('{}', { status: 503 })
    if (how === 'taken') {
      logins.running = 'another'
      return await fetch(...args)
    }
    await fetch(...args)
    throw new TypeError('the answer is lost')
  })
  return () => {
    put(fetch)
    globalThis.setTimeout = setTimeout
    if (how === 'taken') logins.running = null
    return asked >= at
  }
}

/** Waits for what is cut. Only a process that dies ends with an error, which is
 * the cut itself and says nothing more. */
export const untilCut = async (
  running: Promise<unknown>,
  how: 'down' | 'lost' | 'taken' | 'dies',
) => {
  try {
    await running
  } catch (error) {
    if (how !== 'dies') throw error
  }
}
