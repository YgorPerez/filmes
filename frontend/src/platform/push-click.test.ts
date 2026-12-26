// A tap on an Aviso (#3678): it is of who signed in, so it opens by `/voltar`,
// which goes on in her own profile alone. The worker's source runs over
// stand-ins for the browser's tabs and the network.
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vite-plus/test'

const ORIGIN = 'https://finder.example'
const URL_OF_IT = '/sessoes/2026-11-20-1/contar?de=aviso'
const WAY = `${ORIGIN}/voltar?ir=%2Fsessoes%2F2026-11-20-1%2Fcontar%3Fde%3Daviso`

/** Taps the Aviso with `tabs` open; what the browser did. `answer` is what
 * `/voltar` says of the profile open. */
async function tap(
  tabs: string[],
  answer: 'own' | 'borrowed' | 'offline' = 'own',
) {
  const did: string[] = []
  let work: Promise<unknown> = Promise.resolve()
  const handlers = new Map<string, (event: unknown) => void>()
  const tab = (url: string) => ({
    url,
    focus: async () => void did.push(`focus ${url}`),
    navigate: async (to: string) => {
      did.push(`navigate ${to}`)
      return { focus: async () => void did.push('focus') }
    },
  })
  runInNewContext(
    readFileSync(new URL('service-worker-push.js', import.meta.url), 'utf8'),
    {
      URL,
      URLSearchParams,
      fetch: async (asked: string, init: RequestInit) => {
        expect([asked, init.redirect]).toEqual([WAY, 'manual'])
        if (answer === 'offline') throw new TypeError('no network')
        return { type: answer === 'own' ? 'opaqueredirect' : 'basic' }
      },
      self: {
        location: { origin: ORIGIN },
        addEventListener: (type: string, heard: (event: unknown) => void) =>
          handlers.set(type, heard),
        clients: {
          matchAll: async () => tabs.map((path) => tab(ORIGIN + path)),
          openWindow: async (to: string) => void did.push(`open ${to}`),
        },
      },
    },
  )
  handlers.get('notificationclick')!({
    notification: { close: () => {}, data: { url: URL_OF_IT } },
    waitUntil: (task: Promise<unknown>) => (work = task),
  })
  await work
  return did
}

it('opens by way of her own profile, in a tab of the site when there is one', async () => {
  expect(await tap([])).toEqual([`open ${WAY}`])
  expect(await tap(['/explorar'])).toEqual([`navigate ${WAY}`, 'focus'])
})

it("a tab already there is only shown while her own profile is open, never in someone else's", async () => {
  const there = ['/', URL_OF_IT]
  expect(await tap(there)).toEqual([`focus ${ORIGIN}${URL_OF_IT}`])
  expect(await tap(there, 'offline')).toEqual([`focus ${ORIGIN}${URL_OF_IT}`])
  expect(await tap(there, 'borrowed')).toEqual([`navigate ${WAY}`, 'focus'])
})
