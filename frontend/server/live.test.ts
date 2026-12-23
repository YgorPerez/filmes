import { LIVE_CLOSE } from '@filmes/finder/live'
import { beforeEach, expect, test, vi } from 'vite-plus/test'

// The live connections over a stand-in of the app (#3035): what the e2e
// cannot make happen, an app that fails to answer. The rest is proved over
// the real app in `e2e/remotes.e2e.ts`.

const household = 'casa-do-bruno'
type Saved = { id: string; name: string; person: string }
let remotes: Saved[]
let down: boolean

vi.mock('nitro/app', () => ({
  serverFetch: (path: string, init: { headers: object; body?: string }) => {
    if (down) return Promise.resolve(new Response(null, { status: 503 }))
    if (path === '/api/tv/perfis') {
      const [, id] = new Headers(init.headers as HeadersInit)
        .get('authorization')!
        .split(' ')
      const profiles = [{ person: 'iara' }, { person: 'bruno' }]
      return Promise.resolve(
        Response.json({ id, target: false, household, profiles }),
      )
    }
    const { remember, forget } = JSON.parse(init.body!) as {
      remember?: { phone: string; person: string }
      forget?: string
    }
    if (remember) {
      const { phone: id, person } = remember
      remotes = [...remotes, { id, name: 'Celular de ' + person, person }]
    }
    remotes = remotes.filter((r) => r.id !== forget)
    return Promise.resolve(
      Response.json({
        id: 'tv-da-sala',
        household,
        deviceName: 'TV da sala',
        members: ['iara', 'bruno'],
        remotes,
      }),
    )
  },
}))

type Said = Record<string, unknown> & { type: string }
type Peer = {
  id: string
  request: Request
  send: (data: string) => void
  close: (code: number) => void
}
type Hooks = {
  open: (peer: Peer) => void
  message: (peer: Peer, message: { text: () => string }) => void
  close: (peer: Peer) => void
}
const { default: handler } = await import('./live')
const { crossws: live } = (await handler.fetch(
  new Request('http://finder.test/api/tv/ao-vivo'),
)) as Response & { crossws: Hooks }

let connections = 0
/** A device's connection; `token` is also its device id. */
function connect(token: string) {
  const said: Said[] = []
  const heard: Said[] = []
  let closed: number | undefined
  const peer = {
    id: String((connections += 1)),
    request: new Request('http://finder.test/', {
      headers: { authorization: 'Bearer ' + token },
    }),
    send: (data: string) => void said.push(JSON.parse(data) as Said),
    close: (code: number) => (closed = code),
  }
  live.open(peer)
  return {
    say: (message: object) =>
      live.message(peer, { text: () => JSON.stringify(message) }),
    /** The next frame of this type, whatever came before it. */
    next: (type: string) =>
      vi.waitFor(() => {
        heard.push(...said.splice(0))
        const at = heard.findIndex((frame) => frame.type === type)
        expect(at).toBeGreaterThan(-1)
        const [frame] = heard.splice(0, at + 1).slice(-1)
        return frame!
      }),
    closed: () => vi.waitFor(() => (expect(closed).toBeDefined(), closed)),
    leave: () => live.close(peer),
  }
}
async function openTv() {
  const tv = connect('tv')
  tv.say({ type: 'open', household })
  await tv.next('opened')
  return tv
}
const claim = (code: unknown, person = 'iara') => ({
  type: 'claim',
  household,
  person,
  code,
})

beforeEach(() => {
  remotes = []
  down = false
})

test('an app that cannot answer tells the device to try again, not that it was removed', async () => {
  const tv = await openTv()
  down = true
  tv.say({ type: 'idle' })
  expect(await tv.closed()).toBe(LIVE_CLOSE.again)
})

test('a code whose connection could not be saved still works', async () => {
  const tv = await openTv()
  tv.say({ type: 'invite' })
  const { code } = await tv.next('invite')
  const first = connect('celular')
  first.say({ type: 'watch', household, person: 'iara' })
  await first.next('tvs')
  down = true
  first.say(claim(code))
  expect(await first.closed()).toBe(LIVE_CLOSE.again)

  down = false
  const back = connect('celular')
  back.say(claim(code))
  expect(await back.next('connected')).toMatchObject({ tv: 'tv-da-sala' })
  expect((await tv.next('remotes')).remotes).toMatchObject([
    { id: 'celular', name: 'Celular de iara' },
  ])
  tv.leave()
  back.leave()
})

test('the phone removed on the TV closes as forgotten, and the other stays', async () => {
  const tv = await openTv()
  const phones = []
  for (const person of ['iara', 'bruno']) {
    tv.say({ type: 'invite' })
    const { code } = await tv.next('invite')
    const phone = connect('celular-' + person)
    phone.say(claim(code, person))
    await phone.next('connected')
    phones.push(phone)
  }
  const [iara, bruno] = phones
  tv.say({ type: 'forget', remote: 'celular-iara' })
  expect(await iara!.closed()).toBe(LIVE_CLOSE.forgotten)
  tv.say({ type: 'viewing', attendees: ['bruno'] })
  expect(await bruno!.next('idle')).toEqual({ type: 'idle' })
  tv.leave()
  bruno!.leave()
})
