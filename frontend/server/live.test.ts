import { readFileSync } from 'node:fs'
import { LIVE_CLOSE } from '@filmes/finder/live'
import { beforeEach, expect, test, vi } from 'vite-plus/test'
import { serveWebTv } from '#/platform/web-tv'
import { accessChanged } from './access-changes'

// The live connections over a stand-in of the app (#3035): what the e2e
// cannot make happen, an app that fails to answer. The rest is proved over
// the real app in `e2e/remotes.e2e.ts`.

const household = 'casa-do-bruno'
type Saved = { id: string; name: string; person: string }
let remotes: Saved[]
let members: string[]
let down: boolean
let unanswered: number
/** The Casa took the TV out: the app refuses its token. */
let removed: boolean
/** The site's login, which a sign-out ends. */
let signedIn: boolean
/** The Casa the TV is in, when not this one. */
let otherCasa: string | undefined

const SITE = 'http://finder.test'
const PAGE_TOKEN = 'casa-do-bruno.' + 'a'.repeat(43)

vi.mock('nitro/app', () => ({
  serverFetch: (path: string, init: { headers: object; body?: string }) => {
    if (down) {
      unanswered += 1
      return Promise.resolve(new Response(null, { status: 503 }))
    }
    if (path === '/api/tv/perfis') {
      const [, id] = new Headers(init.headers as HeadersInit)
        .get('authorization')!
        .split(' ')
      const profiles = members.map((person) => ({ person }))
      return Promise.resolve(
        Response.json({ id, target: false, household, profiles }),
      )
    }
    if (path === '/api/tv/controle') {
      const { person } = JSON.parse(init.body!) as { person: string }
      const headers = new Headers(init.headers as HeadersInit)
      const id = headers.get('cookie')
      return Promise.resolve(
        signedIn &&
          members.includes(person) &&
          // As the site refuses a page drawn for another profile (#4068).
          headers.get('x-finder-profile') === person
          ? Response.json({ id })
          : new Response(null, { status: 403 }),
      )
    }
    const asked = new Request(SITE + path, init as RequestInit)
    // The step that turns the TV page's cookie into its grant is the real one.
    if (asked.headers.has('x-finder-device'))
      return serveWebTv(asked, 'controles', SITE, (inside) =>
        Promise.resolve(
          inside.headers.get('authorization') === 'Bearer ' + PAGE_TOKEN
            ? controls(init.body!)
            : new Response(null, { status: 401 }),
        ),
      )
    return Promise.resolve(
      asked.headers.has('authorization')
        ? controls(init.body!)
        : new Response(null, { status: 401 }),
    )
  },
}))
function controls(body: string) {
  if (removed) return new Response(null, { status: 401 })
  const { remember, forget } = JSON.parse(body) as {
    remember?: { phone: string; person: string }
    forget?: string
  }
  if (remember) {
    const { phone: id, person } = remember
    remotes = [...remotes, { id, name: 'Celular de ' + person, person }]
  }
  remotes = remotes.filter((r) => r.id !== forget)
  return Response.json({
    id: 'tv-da-sala',
    household: otherCasa ?? household,
    deviceName: 'TV da sala',
    members,
    remotes,
  })
}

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
// The clock of the check of every connection is the test's.
let sweep = () => {}
const clock = vi.spyOn(globalThis, 'setInterval').mockImplementation(((
  run: () => void,
) => {
  sweep = run
  return { unref: () => {} }
}) as unknown as typeof setInterval)
const { default: handler } = await import('./live')
clock.mockRestore()
const { crossws: live } = handler({} as never) as unknown as {
  crossws: Hooks
}

let connections = 0
/** A device's connection; `token` is also its device id. */
const connect = (token: string) =>
  connection({ authorization: 'Bearer ' + token })
/** A page of the site; `login` is also what the TVs remember. */
const browser = (login: string) =>
  connection({ cookie: login, origin: 'http://finder.test' })
function connection(headers: Record<string, string>) {
  const said: Said[] = []
  const heard: Said[] = []
  const types: string[] = []
  let closed: number | undefined
  const peer = {
    id: String((connections += 1)),
    request: new Request('http://finder.test/', { headers }),
    send: (data: string) => {
      const frame = JSON.parse(data) as Said
      types.push(frame.type)
      said.push(frame)
    },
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
    /** The type of every frame so far. */
    heard: () => types,
    leave: () => live.close(peer),
  }
}
async function openTv(accepts?: string[]) {
  const tv = connect('tv')
  tv.say({ type: 'open', household, accepts })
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
  members = ['iara', 'bruno']
  down = false
  unanswered = 0
  removed = false
  signedIn = true
  otherCasa = undefined
})

test('an app that cannot answer tells the device to try again, not that it was removed', async () => {
  const tv = await openTv()
  down = true
  tv.say({ type: 'idle' })
  expect(await tv.closed()).toBe(LIVE_CLOSE.again)
})

test('a phone hears beside its TVs that the site casts, only from one with a receiver (#4030)', async () => {
  const watch = { type: 'watch', household, person: 'iara' }
  const before = connect('celular')
  before.say(watch)
  expect(await before.next('tvs')).toEqual({ type: 'tvs', tvs: [] })
  before.leave()
  vi.stubEnv('FILMES_CAST_RECEIVER', '0A1B2C3D')
  try {
    const phone = connect('celular')
    phone.say(watch)
    expect(await phone.next('tvs')).toEqual({
      type: 'tvs',
      tvs: [],
      cast: true,
    })
    phone.leave()
  } finally {
    vi.unstubAllEnvs()
  }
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

test('a TV that comes back before its old connection fell is taken again', async () => {
  const tv = await openTv()
  tv.say({ type: 'invite' })
  const { code } = await tv.next('invite')
  const phone = connect('celular')
  phone.say(claim(code))
  await phone.next('connected')
  await phone.next('tvs')
  await tv.next('remotes')
  const back = await openTv()
  // Without the list that lost it, the phone would keep a remote of nothing.
  expect(await phone.next('tvs')).toMatchObject({ tvs: [] })
  expect(await phone.next('tvs')).toMatchObject({ tvs: [{ id: 'tv-da-sala' }] })
  phone.say({ type: 'control', id: 'tv-da-sala' })
  await phone.next('connected')
  expect(await back.next('remotes')).toMatchObject({
    remotes: [{ connected: true }],
  })
  back.leave()
  tv.leave()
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

test('a phone that missed the answer connects with the code it spent, and nobody else does', async () => {
  const tv = await openTv()
  tv.say({ type: 'invite' })
  const { code } = await tv.next('invite')
  const phone = connect('celular')
  phone.say(claim(code))
  await phone.next('connected')
  // The network dropped with the answer on its way.
  phone.leave()
  tv.say({ type: 'invite' })
  await tv.next('invite')
  const other = connect('outro')
  other.say(claim(code))
  expect(await other.next('refused')).toMatchObject({ reason: 'used' })
  const back = connect('celular')
  back.say(claim(code))
  expect(await back.next('connected')).toMatchObject({ tv: 'tv-da-sala' })
  // Removed on the TV, it needs a new code as anyone else.
  tv.say({ type: 'forget', remote: 'celular' })
  expect(await back.closed()).toBe(LIVE_CLOSE.forgotten)
  const removed = connect('celular')
  removed.say(claim(code))
  expect(await removed.next('refused')).toMatchObject({ reason: 'used' })
  for (const each of [tv, other, removed]) each.leave()
})

test('the TV hears that its code was spent, and not that a phone it knows came back', async () => {
  const { tv, phone, code } = await controlled()
  expect(await tv.next('claimed')).toEqual({
    type: 'claimed',
    code,
    name: 'Celular de iara',
  })
  phone.leave()
  const back = connect('celular')
  back.say({ type: 'watch', household, person: 'iara' })
  await back.next('tvs')
  back.say({ type: 'control', id: 'tv-da-sala' })
  await back.next('connected')
  // Nor the same phone saying its code again.
  back.say(claim(code))
  await back.next('connected')
  tv.say({ type: 'invite' })
  await tv.next('invite')
  expect(tv.heard().filter((type) => type === 'claimed')).toHaveLength(1)
  tv.leave()
  back.leave()
})

test('every open connection is checked now and then, with nothing sent', async () => {
  const { tv, phone } = await controlled()
  members = ['bruno']
  sweep()
  expect(await phone.closed()).toBe(LIVE_CLOSE.revoked)
  members = ['iara', 'bruno']
  tv.leave()
})

test('a TV taken out of the Casa hears it at once, and one of another Casa or still in it hears nothing', async () => {
  const tv = await openTv()
  accessChanged('outra-casa')
  accessChanged(household)
  // Its next answer comes after those checks: it is still open.
  tv.say({ type: 'invite' })
  await tv.next('invite')
  removed = true
  accessChanged(household)
  expect(await tv.closed()).toBe(LIVE_CLOSE.revoked)
})

test('an app that cannot answer as the access changes closes nobody', async () => {
  const tv = await openTv()
  down = true
  accessChanged(household)
  await vi.waitFor(() => expect(unanswered).toBe(1))
  down = false
  tv.say({ type: 'invite' })
  expect(await tv.next('invite')).toBeDefined()
  tv.leave()
})

async function controlled(accepts?: string[]) {
  const tv = await openTv(accepts)
  tv.say({ type: 'invite' })
  const { code } = await tv.next('invite')
  const phone = connect('celular')
  phone.say(claim(code))
  await phone.next('connected')
  return { tv, phone, code }
}

test('keys, volume and text reach the TV as sent, and nothing else does', async () => {
  const { tv, phone } = await controlled()
  phone.say({ type: 'key', key: 'up', action: 'down', extra: 1 })
  expect(await tv.next('key')).toEqual({
    type: 'key',
    key: 'up',
    action: 'down',
  })
  phone.say({ type: 'volume', do: 'mute' })
  expect(await tv.next('volume')).toEqual({ type: 'volume', do: 'mute' })
  // None of these is something the remote does.
  phone.say({ type: 'key', key: 'power', action: 'down' })
  phone.say({ type: 'volume', do: 'max' })
  phone.say({ type: 'text', value: 7 })
  phone.say({ type: 'text', value: '1234' })
  expect(await tv.next('text')).toEqual({ type: 'text', value: '1234' })
  phone.say({ type: 'submit' })
  expect(await tv.next('submit')).toEqual({ type: 'submit' })
  tv.leave()
  phone.leave()
})

test('a phone that left the Casa delivers no key', async () => {
  const { tv, phone } = await controlled()
  members = ['bruno']
  phone.say({ type: 'text', value: '1234' })
  expect(await phone.closed()).toBe(LIVE_CLOSE.revoked)
  tv.say({ type: 'invite' })
  // The next thing the TV hears is its own answer.
  expect((await tv.next('invite')).type).toBe('invite')
  expect(tv.heard()).not.toContain('text')
  tv.leave()
})

test('the phone hears where the TV is, on connecting and on change', async () => {
  const { tv, phone } = await controlled()
  const field = { secret: true, numeric: true, label: 'PIN' }
  const volume = { fixed: false, level: 3, max: 15, muted: false }
  tv.say({
    type: 'screen',
    at: 'app',
    field: { ...field, value: '12' },
    volume,
  })
  const screen = { type: 'screen', at: 'app', field, volume }
  expect(await phone.next('screen')).toEqual(screen)
  phone.say({ type: 'control', id: 'tv-da-sala' })
  await phone.next('connected')
  expect(await phone.next('screen')).toEqual(screen)
  tv.say({ type: 'screen', at: 'elsewhere' })
  tv.say({ type: 'screen', at: 'player' })
  expect(await phone.next('screen')).toEqual({ type: 'screen', at: 'player' })
  tv.leave()
  phone.leave()
})

test('the phone hears the names of the audios, the subtitles and the sources', async () => {
  const { tv, phone } = await controlled()
  tv.say({ type: 'viewing', attendees: ['iara'] })
  tv.say({
    type: 'state',
    film: 'tt9000102',
    playing: true,
    position: 0,
    duration: 60000,
    generation: 1,
    sample: 1,
    audio: [1, 2],
    audioNames: ['Inglês', 'Português'],
    subtitles: [1],
    subtitleNames: ['Português', 7],
  })
  const state = await phone.next('state')
  expect(state.audioNames).toEqual(['Inglês', 'Português'])
  expect(state).not.toHaveProperty('subtitleNames')
  tv.leave()
  phone.leave()
})

const panel = {
  type: 'panel',
  name: 'subtitles',
  sample: 4,
  title: 'Legenda',
  sections: [
    {
      title: 'Legenda',
      note: 'Nenhuma',
      rows: [
        { row: 0, label: 'Desligada', selected: true },
        {
          row: 1,
          label: 'Português',
          spoken: 'Português',
          versions: 7,
          note: 'combina com este arquivo',
          mark: { code: 'PT', flag: 'BR' },
        },
        { row: 2, label: 'Aparência', opens: true },
      ],
      credit: { text: 'Subtitles provided', url: 'https://example.test' },
    },
    {
      title: 'Aparência',
      slider: {
        row: 3,
        name: 'Altura da legenda',
        min: 5,
        max: 80,
        step: 1,
        value: 8,
        said: '8%',
      },
    },
    {
      title: 'Aparência',
      slider: {
        row: 6,
        name: 'Tamanho',
        min: 500,
        max: 2000,
        step: 25,
        value: 875,
        parts: 10,
        said: '87,5%',
      },
    },
    {
      title: 'Legenda fora de tempo?',
      stepper: { row: 4, value: '0,0 s', less: '−', more: '+', holds: true },
    },
    {
      title: '1080p',
      rows: [
        {
          row: 5,
          label: '1080p, 4,1 GB, áudio em inglês',
          card: {
            quality: '1080p',
            size: '4,1 GB',
            languages: [{ code: 'EN', flag: 'US' }],
            more: 2,
            notes: ['recomendada'],
          },
        },
      ],
    },
  ],
}

test('a panel is asked of the TV by who asks, and its answer goes to that remote alone', async () => {
  const { tv, phone } = await controlled()
  const other = connect('outro')
  tv.say({ type: 'invite' })
  other.say(claim((await tv.next('invite')).code))
  await other.next('connected')
  phone.say({ type: 'panel', name: 'subtitles', do: 'open', url: 'private' })
  expect(await tv.next('panel')).toEqual({
    type: 'panel',
    name: 'subtitles',
    do: 'open',
    controller: 'celular',
  })
  tv.say({ ...panel, controller: 'celular', url: 'private' })
  expect(await phone.next('panel')).toEqual(panel)
  // None of these is something a remote asks.
  phone.say({ type: 'panel', name: '../x', do: 'open' })
  phone.say({ type: 'panel', name: 'subtitles', do: 'take', row: 1 })
  phone.say({ type: 'panel', name: 'subtitles', do: 'erase', sample: 4 })
  const step = { type: 'panel', name: 'subtitles', do: 'take', sample: 4 }
  phone.say({ ...step, row: 4, by: 5000 })
  phone.say({ ...step, row: 4, by: -5 })
  expect(await tv.next('panel')).toEqual({
    ...step,
    row: 4,
    by: -5,
    controller: 'celular',
  })
  tv.say({
    type: 'panel',
    name: 'subtitles',
    controller: 'celular',
    closed: true,
  })
  expect(await phone.next('panel')).toEqual({
    type: 'panel',
    name: 'subtitles',
    closed: true,
  })
  expect(other.heard()).not.toContain('panel')
  for (const each of [tv, phone, other]) each.leave()
})

test('a panel can be long, a row that says nothing known is left out, and no other frame grows', async () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { tv, phone } = await controlled()
  const rows = Array.from({ length: 60 }, (_, row) => ({
    row,
    label: `Português ${row + 1}, legenda para surdos e ensurdecidos`,
  }))
  const long = {
    ...panel,
    sections: [{ title: 'Legenda', rows: [...rows, { row: 60 }, 'texto'] }],
  }
  tv.say({ ...long, controller: 'celular' })
  expect((await phone.next('panel')).sections).toEqual([
    { title: 'Legenda', rows },
  ])
  // A panel of no shape is not passed on, and closes nobody.
  tv.say({ ...panel, sample: 'a', controller: 'celular' })
  tv.say({ type: 'screen', at: 'app' })
  await phone.next('screen')
  expect(phone.heard().filter((type) => type === 'panel')).toHaveLength(1)
  expect(warned.mock.calls).toEqual([
    ['Live control dropped:', 'panel malformed'],
  ])
  tv.say({ type: 'screen', at: 'app', more: 'x'.repeat(3000) })
  expect(await tv.closed()).toBe(LIVE_CLOSE.revoked)
  phone.say({
    type: 'panel',
    name: 'voice',
    do: 'open',
    more: 'x'.repeat(3000),
  })
  expect(await phone.closed()).toBe(LIVE_CLOSE.revoked)
  // Only the kind of each, never the frame.
  expect(warned.mock.calls.slice(1)).toEqual([
    ['Live control dropped:', 'frame too long'],
    ['Live control dropped:', 'frame too long'],
  ])
  warned.mockRestore()
})

test('Detalhes goes with all it says, and a page of every episode', async () => {
  const { tv, phone } = await controlled()
  const synopsis = 'Uma plataforma vazia. '.repeat(40)
  const details = {
    type: 'panel',
    name: 'details',
    sample: 1,
    title: 'Detalhes',
    sections: [
      {
        title: 'Filme',
        facts: [
          { value: 'Estação Norte', kind: 'title' },
          { value: '2015', kind: 'quiet', seal: '14' },
          { value: synopsis },
          { value: 'Nota prevista: 4 de 5 estrelas · IMDb 7,5', marked: 30 },
          { value: 'Fonte 2', label: 'Fonte', notes: ['no lugar de outra'] },
        ],
      },
      {
        title: 'Em reprodução',
        card: {
          quality: '1080p',
          languages: [{ code: 'EN', flag: 'US' }],
          notes: [],
          spoken: '1080p, áudio em inglês',
        },
      },
    ],
  }
  tv.say({ ...details, controller: 'celular' })
  expect(await phone.next('panel')).toEqual(details)
  const odd = { value: 'a', kind: 'huge', seal: '21', marked: -1, link: 'x' }
  tv.say({
    ...details,
    sections: [{ title: 'Filme', facts: [odd, { label: 'Direção' }] }],
    controller: 'celular',
  })
  expect((await phone.next('panel')).sections).toEqual([
    { title: 'Filme', facts: [{ value: 'a' }] },
  ])
  const rows = Array.from({ length: 700 }, (_, row) => ({
    row,
    label: `T1E${row + 1}`,
  }))
  tv.say({
    ...details,
    sections: [{ title: 'Episódios', rows }],
    controller: 'celular',
  })
  expect((await phone.next('panel')).sections).toEqual([
    { title: 'Episódios', rows },
  ])
  tv.leave()
  phone.leave()
})

test('a panel over the limit closes the TV', async () => {
  const { tv, phone } = await controlled()
  tv.say({ ...panel, more: 'x'.repeat(70_000) })
  expect(await tv.closed()).toBe(LIVE_CLOSE.revoked)
  phone.leave()
})

test('the state says the mark the player offers to skip, and where it ends', async () => {
  const { tv, phone } = await controlled()
  tv.say({ type: 'viewing', attendees: ['iara'] })
  const state = {
    type: 'state',
    film: 'tt9000102',
    playing: true,
    position: 0,
    duration: 60000,
    generation: 1,
  }
  const skip = { label: 'Pular abertura', to: 30000 }
  tv.say({ ...state, sample: 1, skip: { ...skip, more: 1 } })
  expect((await phone.next('state')).skip).toEqual(skip)
  tv.say({ ...state, sample: 2, skip: { ...skip, to: -1 } })
  expect(await phone.next('state')).not.toHaveProperty('skip')
  // And what it says of a pick on its way (#3911).
  tv.say({ ...state, sample: 3, pick: 'Mudando para 1080p…' })
  expect((await phone.next('state')).pick).toBe('Mudando para 1080p…')
  tv.say({ ...state, sample: 4, pick: null })
  expect(await phone.next('state')).not.toHaveProperty('pick')
  tv.leave()
  phone.leave()
})

test('the phone hears what the TV loads, and that what plays waits for its file', async () => {
  const { tv, phone } = await controlled()
  tv.say({ type: 'viewing', attendees: ['iara'] })
  const film = { film: 'tt9050701' }
  const loading = { ...film, episodeId: 'tt9050712', season: 1, episode: 2 }
  // On connecting, and as the player opens.
  await phone.next('idle')
  await phone.next('idle')
  tv.say({ type: 'idle', loading: { ...loading, more: 1 } })
  expect(await phone.next('idle')).toEqual({ type: 'idle', loading })
  // Its loading screen's buttons (#3999), which the phone presses by words.
  const choices = ['Assistir em outro idioma', 'Cancelar']
  const pick = 'Quer assistir em outro idioma?'
  tv.say({ type: 'idle', loading: { ...film, choices, pick } })
  expect(await phone.next('idle')).toEqual({
    type: 'idle',
    loading: { ...film, choices, pick },
  })
  // A title of many languages (#3940) still has the way out.
  const many = Array.from({ length: 14 }, (_, at) => `Idioma ${at + 1}`)
  tv.say({
    type: 'idle',
    loading: { ...film, choices: [...many, 'Cancelar'] },
  })
  expect(await phone.next('idle')).toEqual({
    type: 'idle',
    loading: { ...film, choices: [...many.slice(0, 11), 'Cancelar'] },
  })
  phone.say({ type: 'choose', value: 'Cancelar', more: 1 })
  expect(await tv.next('choose')).toEqual({ type: 'choose', value: 'Cancelar' })
  const ready = { type: 'ready', generation: 0, sample: 1 }
  tv.say({ ...ready, loading: film })
  expect(await phone.next('ready')).toMatchObject({ loading: film })
  const state = {
    type: 'state',
    ...film,
    playing: true,
    position: 0,
    duration: 60000,
    generation: 1,
  }
  tv.say({ ...state, sample: 2, buffering: true })
  expect(await phone.next('state')).toMatchObject({ buffering: true })
  tv.say({ ...state, sample: 3 })
  expect(await phone.next('state')).not.toHaveProperty('buffering')
  // Nothing loads: the older TV says it so, and one that failed.
  tv.say({ type: 'idle', loading: { film: 'none' } })
  expect(await phone.next('idle')).toEqual({ type: 'idle' })
  tv.leave()
  phone.leave()
})

test('the phone controls a film that waits for its only file, beside the buttons of the loading screen', async () => {
  const { tv, phone } = await controlled()
  tv.say({ type: 'viewing', attendees: ['iara'] })
  await phone.next('idle')
  await phone.next('idle')
  const film = 'tt9050701'
  const choices = ['Escolher fonte', 'Cancelar']
  const held = {
    type: 'state',
    film,
    playing: true,
    buffering: true,
    position: 60000,
    duration: 600000,
    generation: 1,
  }
  const waits = (sample: number, more = {}) =>
    tv.say({
      type: 'idle',
      loading: { film, choices, held: { ...held, sample, ...more } },
    })
  waits(1, { more: 1 })
  const { loading } = await phone.next('idle')
  // An older phone reads these two, and shows the buttons as before.
  expect(loading).toMatchObject({ film, choices })
  const { nonce, ...told } = (loading as { held: { nonce: string } }).held
  expect(told).toEqual({ ...held, sample: 1 })
  // Another report crosses the press, which is still good on the first.
  waits(2)
  await phone.next('idle')
  phone.say({ type: 'seek', position: 90000, nonce })
  expect(await tv.next('seek')).toEqual({
    type: 'seek',
    position: 90000,
    generation: 1,
    sample: 2,
  })
  phone.say({ type: 'choose', value: 'Escolher fonte' })
  expect(await tv.next('choose')).toEqual({
    type: 'choose',
    value: 'Escolher fonte',
  })
  // One that cannot be controlled leaves the title and its buttons.
  for (const broken of [
    { film: 'none' },
    { type: 'ready' },
    { duration: -1 },
  ]) {
    waits(3, broken)
    expect(await phone.next('idle')).toEqual({
      type: 'idle',
      loading: { film, choices },
    })
  }
  waits(4)
  await phone.next('idle')
  // It gave up: nothing of the film is left to control.
  tv.say({ type: 'idle' })
  expect(await phone.next('idle')).toEqual({ type: 'idle' })
  tv.leave()
  phone.leave()
})

test('a phone that left the Casa asks for no panel', async () => {
  const { tv, phone } = await controlled()
  members = ['bruno']
  phone.say({ type: 'panel', name: 'voice', do: 'open' })
  expect(await phone.closed()).toBe(LIVE_CLOSE.revoked)
  expect(tv.heard()).not.toContain('panel')
  tv.leave()
})

test('a title reaches a TV with nothing open, as the phone that sent it, and the answer goes back', async () => {
  const { tv, phone } = await controlled()
  const episode = {
    film: 'tt9050703',
    episodeId: 'tt9050733',
    season: 2,
    episode: 1,
  }
  phone.say({ type: 'title', ...episode, chooser: 'bruno', extra: 1 })
  expect(await tv.next('title')).toEqual({
    type: 'title',
    ...episode,
    chooser: 'iara',
    controller: 'celular',
  })
  tv.say({ type: 'title', controller: 'celular', answer: 'asking', extra: 1 })
  expect(await phone.next('title')).toEqual({ type: 'title', answer: 'asking' })
  // None of these is a title, or an answer a TV gives.
  phone.say({ type: 'title', film: 'Fronteira' })
  phone.say({ type: 'title', film: 'tt9050703', episodeId: 'tt9050733' })
  tv.say({ type: 'title', controller: 'celular', answer: 'other' })
  tv.say({ type: 'title', controller: 'celular', answer: 'nobody' })
  expect(await phone.next('title')).toEqual({ type: 'title', answer: 'nobody' })
  phone.say({ type: 'title', film: 'tt9000102' })
  expect((await tv.next('title')).film).toBe('tt9000102')
  tv.leave()
  phone.leave()
})

test('a phone that left the Casa plays nothing on the TV', async () => {
  const { tv, phone } = await controlled()
  members = ['bruno']
  phone.say({ type: 'title', film: 'tt9000102' })
  expect(await phone.closed()).toBe(LIVE_CLOSE.revoked)
  tv.say({ type: 'invite' })
  await tv.next('invite')
  expect(tv.heard()).not.toContain('title')
  tv.leave()
})

async function controlledByBrowser() {
  const tv = await openTv()
  tv.say({ type: 'invite' })
  const { code } = await tv.next('invite')
  const page = browser('browser-1')
  page.say(claim(code))
  expect(await page.next('connected')).toMatchObject({ tv: 'tv-da-sala' })
  return { tv, page }
}

test('a browser connects by the code, and is one more remote the TV remembers and removes', async () => {
  const { tv, page } = await controlledByBrowser()
  await tv.next('remotes')
  expect((await tv.next('remotes')).remotes).toMatchObject([
    { id: 'browser-1', connected: true },
  ])
  page.say({ type: 'key', key: 'up', action: 'down' })
  expect(await tv.next('key')).toMatchObject({ key: 'up' })
  // Another login of hers read no code.
  const other = browser('browser-2')
  other.say({ type: 'watch', household, person: 'iara' })
  expect((await other.next('tvs')).tvs).toEqual([])
  tv.say({ type: 'forget', remote: 'browser-1' })
  expect(await page.closed()).toBe(LIVE_CLOSE.forgotten)
  tv.leave()
  other.leave()
})

test('a browser signed out delivers nothing, nor one whose Pessoa left the Casa', async () => {
  for (const end of [() => (signedIn = false), () => (members = ['bruno'])]) {
    remotes = []
    members = ['iara', 'bruno']
    signedIn = true
    const { tv, page } = await controlledByBrowser()
    end()
    page.say({ type: 'text', value: '1234' })
    expect(await page.closed()).toBe(LIVE_CLOSE.revoked)
    tv.say({ type: 'invite' })
    await tv.next('invite')
    expect(tv.heard()).not.toContain('text')
    tv.leave()
  }
})

test('a second tab takes the TV, and the first hears why', async () => {
  const { tv, page } = await controlledByBrowser()
  const tab = browser('browser-1')
  tab.say({ type: 'watch', household, person: 'iara' })
  await tab.next('tvs')
  tab.say({ type: 'control', id: 'tv-da-sala' })
  await tab.next('connected')
  expect(await page.closed()).toBe(LIVE_CLOSE.taken)
  tv.leave()
  tab.leave()
})

test('a browser no longer asks an old TV for its approval', async () => {
  const page = browser('browser-1')
  page.say({ type: 'list', household, person: 'iara' })
  expect(await page.closed()).toBe(LIVE_CLOSE.revoked)
})

const seaside = { film: 'tt9000102' }
const reported = {
  type: 'state',
  film: 'tt9000101',
  playing: true,
  position: 0,
  duration: 60_000,
  generation: 1,
  sample: 1,
}

test('a phone hears what its TV accepts as it takes it, and an older TV says nothing', async () => {
  const older = await controlled()
  older.phone.say({ type: 'control', id: 'tv-da-sala' })
  expect(await older.phone.next('connected')).not.toHaveProperty('accepts')
  older.phone.leave()
  older.tv.leave()
  const tv = connect('tv')
  tv.say({ type: 'open', household, accepts: ['place', 'voice', 'dance', 7] })
  await tv.next('opened')
  const phone = connect('celular')
  phone.say({ type: 'watch', household, person: 'iara' })
  await phone.next('tvs')
  phone.say({ type: 'control', id: 'tv-da-sala' })
  // Only what this server knows goes through.
  expect(await phone.next('connected')).toMatchObject({
    accepts: ['place', 'voice'],
  })
  phone.leave()
  tv.leave()
})

test('the place goes with a title, a start and a replacement, and only as a time', async () => {
  const { tv, phone } = await controlled()
  phone.say({ type: 'title', ...seaside, position: 754_000 })
  expect(await tv.next('title')).toEqual({
    type: 'title',
    ...seaside,
    position: 754_000,
    chooser: 'iara',
    controller: 'celular',
  })
  for (const position of [-1, 1.5, '9', null]) {
    phone.say({ type: 'title', ...seaside, position })
    expect(await tv.next('title')).not.toHaveProperty('position')
  }
  tv.say({ type: 'viewing', attendees: ['iara'] })
  for (const [frame, type] of [
    [{ type: 'ready', generation: 0, sample: 1 }, 'start'],
    [reported, 'replace'],
  ] as const) {
    tv.say(frame)
    const { nonce } = await phone.next(frame.type)
    phone.say({ type, ...seaside, position: 754_000, nonce })
    expect(await tv.next(type)).toMatchObject({ ...seaside, position: 754_000 })
  }
  tv.say({ type: 'title', controller: 'celular', answer: 'declined' })
  expect(await phone.next('title')).toEqual({
    type: 'title',
    answer: 'declined',
  })
  phone.leave()
  tv.leave()
})

test('a confirmed title goes over what the TV has, only to a TV that takes it so (#4921)', async () => {
  const older = await controlled()
  older.phone.say({ type: 'title', replace: true, ...seaside })
  expect(await older.tv.next('title')).not.toHaveProperty('replace')
  older.phone.leave()
  older.tv.leave()
  remotes = []
  const { tv, phone } = await controlled(['replace'])
  tv.say({ type: 'viewing', attendees: ['bruno'] })
  tv.say({ type: 'idle', loading: { film: 'tt9000101' } })
  phone.say({ type: 'title', replace: true, ...seaside })
  expect(await tv.next('title')).toEqual({
    type: 'title',
    replace: true,
    ...seaside,
    chooser: 'iara',
    controller: 'celular',
  })
  phone.say({ type: 'title', replace: 'yes', ...seaside })
  expect(await tv.next('title')).not.toHaveProperty('replace')
  phone.leave()
  tv.leave()
})

test('whoever sent the title that gave its place hears it, in every page of that browser and later too', async () => {
  const { tv, page } = await controlledByBrowser()
  page.say({ type: 'title', ...seaside })
  await tv.next('title')
  tv.say({ type: 'invite' })
  const { code } = await tv.next('invite')
  const other = connect('celular')
  other.say(claim(code, 'bruno'))
  await other.next('connected')
  await other.next('tvs')
  const tab = browser('browser-1')
  tab.say({ type: 'watch', household, person: 'iara' })
  await tab.next('tvs')
  const list = other.heard().length
  tv.say({ type: 'replaced', controller: 'browser-1', ...seaside, extra: 1 })
  for (const each of [page, tab])
    await vi.waitFor(async () =>
      expect(await each.next('tvs')).toMatchObject({
        tvs: [{ id: 'tv-da-sala' }],
        replaced: seaside,
      }),
    )
  // Nobody else hears what someone sent.
  expect(other.heard().slice(list)).not.toContain('tvs')
  tab.leave()
  // A page that was away as it happened.
  const back = browser('browser-1')
  back.say({ type: 'watch', household, person: 'iara' })
  expect(await back.next('tvs')).toMatchObject({ replaced: seaside })
  // The next title of that browser is not the one replaced.
  page.say({ type: 'title', ...seaside })
  await tv.next('title')
  back.say({ type: 'watch', household, person: 'iara' })
  expect(await back.next('tvs')).not.toHaveProperty('replaced')
  for (const each of [tv, page, other, back]) each.leave()
})

test('every sender of the titles replaced in one pass hears of theirs, now and after coming back (#4921)', async () => {
  const { tv, page } = await controlledByBrowser()
  tv.say({ type: 'invite' })
  const { code } = await tv.next('invite')
  const other = connect('celular')
  other.say(claim(code, 'bruno'))
  await other.next('connected')
  const told = async (who: typeof page, count = 1) => {
    const titles: unknown[] = []
    while (titles.length < count) {
      const { replaced } = await who.next('tvs')
      if (replaced) titles.push(replaced)
    }
    return titles
  }
  // One played, another opened and the last still asked on the TV.
  const pier = { film: 'tt9000103' }
  const cove = { film: 'tt9000104' }
  tv.say({ type: 'replaced', controller: 'browser-1', ...seaside })
  tv.say({ type: 'replaced', controller: 'celular', ...pier })
  tv.say({ type: 'replaced', controller: 'browser-1', ...cove })
  expect(await told(page, 2)).toEqual(expect.arrayContaining([seaside]))
  expect(await told(other)).toEqual([pier])
  const back = browser('browser-1')
  back.say({ type: 'watch', household, person: 'iara' })
  expect(await told(back, 2)).toEqual([seaside, cove])
  for (const each of [tv, page, other, back]) each.leave()
})

test('a report that crosses a press leaves it good, and one press spends every report (#4138)', async () => {
  const { tv, phone } = await controlled()
  tv.say({ type: 'viewing', attendees: ['iara'] })
  const heard = async (sample: number, more = {}) => {
    tv.say({ ...reported, sample, ...more })
    for (;;) {
      const state = await phone.next('state')
      if (state.sample === sample) return state.nonce
    }
  }
  // She presses on the first, and the TV has said the second already.
  const first = await heard(1)
  const second = await heard(2)
  phone.say({ type: 'pause', nonce: first })
  expect(await tv.next('pause')).toEqual({
    type: 'pause',
    generation: 1,
    sample: 2,
  })
  // The second is spent too, and the third while the server checks her press.
  phone.say({ type: 'pause', nonce: second })
  const third = await heard(3)
  phone.say({ type: 'play', nonce: third })
  tv.say({ ...reported, sample: 4 })
  expect(await tv.next('play')).toMatchObject({ generation: 1 })
  expect(tv.heard().filter((type) => type === 'pause')).toHaveLength(1)
  // Of another title, it is not what she saw.
  const stale = await heard(5)
  const next = await heard(1, { generation: 2, film: 'tt9000102' })
  phone.say({ type: 'pause', nonce: stale })
  phone.say({ type: 'seek', position: 9000, nonce: next })
  expect(await tv.next('seek')).toMatchObject({ generation: 2, sample: 1 })
  expect(tv.heard().filter((type) => type === 'pause')).toHaveLength(1)
  phone.leave()
  tv.leave()
})

test('Ver aqui: the TV hears whose picture is on, and its answer goes to that remote alone', async () => {
  const { tv, phone } = await controlled(['here'])
  tv.say({ type: 'viewing', attendees: ['bruno', 'iara'] })
  tv.say(reported)
  expect(await phone.next('state')).toMatchObject({ mine: true })
  const other = browser('browser-1')
  tv.say({ type: 'invite' })
  const { code } = await tv.next('invite')
  other.say(claim(code, 'bruno'))
  await other.next('connected')
  phone.say({ type: 'here', ...seaside, position: 9, extra: 1 })
  expect(await tv.next('here')).toEqual({
    type: 'here',
    ...seaside,
    controller: 'celular',
  })
  // Its player closed before it says so.
  tv.say({ type: 'viewing', attendees: [] })
  tv.say({ type: 'here', controller: 'celular', extra: 1 })
  expect(await phone.next('here')).toEqual({ type: 'here' })
  expect(other.heard()).not.toContain('here')
  phone.say({ type: 'here', film: 'Fronteira' })
  phone.say({ type: 'here', film: 'tt9050703', episodeId: 'tt9050733' })
  tv.say({ type: 'viewing', attendees: ['bruno'] })
  tv.say(reported)
  expect(await phone.next('state')).toMatchObject({ mine: false })
  expect(tv.heard().filter((type) => type === 'here')).toHaveLength(1)
  phone.leave()
  other.leave()
  tv.leave()
})

test('a TV that hands its film to another profile says who watches now', async () => {
  const { tv, phone } = await controlled(['here'])
  tv.say({ type: 'viewing', attendees: ['iara'] })
  tv.say(reported)
  expect(await phone.next('state')).toMatchObject({ mine: true })
  // Bruno sent the film as himself, and the TV took his profile.
  tv.say({ type: 'viewing', attendees: ['bruno'] })
  tv.say(reported)
  expect(await phone.next('state')).toMatchObject({ mine: false })
  phone.leave()
  tv.leave()
})

test('only Sair do controle tells the TV that a remote gave it up', async () => {
  const { tv, phone } = await controlled()
  await tv.next('remotes')
  phone.leave()
  expect((await tv.next('remotes')).remotes).toMatchObject([
    { id: 'celular', connected: true },
  ])
  expect((await tv.next('remotes')).remotes).toMatchObject([
    { id: 'celular', connected: false },
  ])
  const back = connect('celular')
  back.say({ type: 'watch', household, person: 'iara' })
  await back.next('tvs')
  back.say({ type: 'control', id: 'tv-da-sala' })
  await back.next('connected')
  expect(tv.heard()).not.toContain('left')
  back.say({ type: 'release' })
  expect(await tv.next('left')).toEqual({ type: 'left', controller: 'celular' })
  // It is still connected, and controls nothing.
  back.say({ type: 'key', key: 'up', action: 'down' })
  back.say({ type: 'control', id: 'tv-da-sala' })
  await back.next('connected')
  expect(tv.heard()).not.toContain('key')
  back.leave()
  tv.leave()
})

test('a TV from before Ver aqui hears nothing of it, and its remote no word of who watches', async () => {
  const { tv, phone } = await controlled()
  tv.say({ type: 'viewing', attendees: ['iara'] })
  tv.say(reported)
  expect(await phone.next('state')).not.toHaveProperty('mine')
  phone.say({ type: 'here', ...seaside })
  phone.say({ type: 'title', ...seaside })
  await tv.next('title')
  expect(tv.heard()).not.toContain('here')
  phone.leave()
  tv.leave()
})

const TV_COOKIE = 'local-tv=' + PAGE_TOKEN
/** The page of a TV's browser: a socket whose handshake sets no header. */
const tvPage = (headers: Record<string, string> = {}) =>
  connection({ cookie: TV_COOKIE, origin: SITE, ...headers })

test("the page of a TV's browser opens with its cookie, and shows the QR it is given", async () => {
  const page = tvPage()
  page.say({ type: 'open', household, accepts: [] })
  expect(await page.next('opened')).toMatchObject({ id: 'tv-da-sala' })
  page.say({ type: 'invite' })
  const { code, qrSvg } = await page.next('invite')
  expect(qrSvg).toContain('<svg')
  const phone = connect('celular')
  phone.say(claim(code))
  expect(await phone.next('connected')).toMatchObject({ tv: 'tv-da-sala' })
  expect(await page.next('claimed')).toMatchObject({ code })
  // Disconnected on the site, with nothing being said.
  removed = true
  accessChanged(household)
  expect(await page.closed()).toBe(LIVE_CLOSE.revoked)
  phone.leave()
})

test('a socket from another origin, or that says none, opens no TV with the cookie', async () => {
  for (const origin of [
    'https://other.example',
    // Same-site, so the browser sends the cookie along.
    'http://other.finder.test',
    'null',
    '',
  ]) {
    const page = connection({ cookie: TV_COOKIE, ...(origin && { origin }) })
    page.say({ type: 'open', household })
    expect([origin, await page.closed()]).toEqual([origin, LIVE_CLOSE.revoked])
    expect(page.heard()).toEqual([])
  }
})

test("the cookie opens a TV and nothing else: the site's remote on the same browser is as without it", async () => {
  // Every other first word, from a browser with no login.
  for (const word of [
    { type: 'watch', person: 'iara' },
    { type: 'claim', person: 'iara', code: 'ABCDEFGH' },
    { type: 'list', person: 'iara' },
    { type: 'host', attendees: ['iara'] },
  ]) {
    signedIn = false
    const page = tvPage()
    page.say({ household, ...word })
    expect([word.type, await page.closed()]).toEqual([
      word.type,
      LIVE_CLOSE.revoked,
    ])
  }
  // Signed in, it is a remote: of its login, and not of the TV's grant.
  signedIn = true
  const tv = await openTv()
  tv.say({ type: 'invite' })
  const { code } = await tv.next('invite')
  const login = 'local-session=vera; ' + TV_COOKIE
  const remote = tvPage({ cookie: login })
  remote.say(claim(code))
  expect(await remote.next('connected')).toMatchObject({ tv: 'tv-da-sala' })
  expect((await tv.next('remotes')).remotes).toMatchObject([{ id: login }])
  // And a login opens no TV.
  const site = browser('local-session=vera')
  site.say({ type: 'open', household })
  expect(await site.closed()).toBe(LIVE_CLOSE.revoked)
  tv.leave()
  remote.leave()
})

test('the page open twice keeps the newer one, and tells the other why', async () => {
  const first = tvPage()
  first.say({ type: 'open', household })
  await first.next('opened')
  const second = tvPage()
  second.say({ type: 'open', household })
  await second.next('opened')
  // As revoked it would come back, and the two would take turns.
  expect(await first.closed()).toBe(LIVE_CLOSE.taken)
  second.leave()
})

// A TV whose Finder a phone opened (#4924): the TV gives the code of the link
// back, and that alone says which TV it is.

/** What the app and the Motor do filmes take for a code and give as a mark. */
const opening = JSON.parse(
  readFileSync(
    new URL('../../packages/finder/open-tv-golden.json', import.meta.url),
    'utf8',
  ),
) as { code: { pattern: string }; marks: { mark: string }[] }

/** A phone that asked for the code it opens a TV with. `tv`: the one it says
 * it opens, by what an earlier code told it. */
async function calling(from = connect('celular'), tv?: string) {
  from.say({ type: 'watch', household, person: 'iara' })
  await from.next('tvs')
  from.say({ type: 'call', tv })
  const { code, expiresIn } = await from.next('call')
  return { phone: from, code, expiresIn }
}

test('the code a TV gives back tells the phone which one it opened, and connects both', async () => {
  const { phone, code, expiresIn } = await calling()
  expect(code).toMatch(new RegExp(opening.code.pattern))
  expect(expiresIn).toBe(60)
  const tv = await openTv(['wait'])
  tv.say({ type: 'called', code })
  expect(await phone.next('called')).toEqual({
    type: 'called',
    tv: 'tv-da-sala',
    name: 'TV da sala',
  })
  expect(await phone.next('connected')).toMatchObject({
    tv: 'tv-da-sala',
    accepts: ['wait'],
  })
  // The phone is remembered from here on, as one that read the TV's QR.
  expect(remotes).toMatchObject([{ id: 'celular', person: 'iara' }])
  phone.say({ type: 'title', film: 'tt9000102', wait: true })
  expect(await tv.next('title')).toEqual({
    type: 'title',
    film: 'tt9000102',
    wait: true,
    chooser: 'iara',
    controller: 'celular',
  })
  tv.say({ type: 'title', controller: 'celular', answer: 'waiting' })
  expect(await phone.next('title')).toEqual({
    type: 'title',
    answer: 'waiting',
  })
  tv.leave()
  phone.leave()
})

test('a browser of the Casa calls a TV as a phone does', async () => {
  const { phone: page, code } = await calling(browser('navegador'))
  const tv = await openTv()
  tv.say({ type: 'called', code })
  expect(await page.next('called')).toMatchObject({ tv: 'tv-da-sala' })
  await page.next('connected')
  tv.leave()
  page.leave()
})

test('a code is good once, and only the last one asked for', async () => {
  const first = await calling()
  first.phone.say({ type: 'call' })
  const { code } = await first.phone.next('call')
  const tv = await openTv()
  tv.say({ type: 'called', code: first.code })
  tv.say({ type: 'called', code })
  await first.phone.next('called')
  await first.phone.next('connected')
  tv.say({ type: 'called', code })
  tv.say({ type: 'invite' })
  await tv.next('invite')
  expect(first.phone.heard().filter((type) => type === 'called')).toHaveLength(
    1,
  )
  tv.leave()
  first.phone.leave()
})

test.for(['hangUp', 'late', 'leave'] as const)(
  'a code connects nobody after its phone gave up, waited too long or left (%s)',
  async (end) => {
    const { phone, code } = await calling()
    const tv = await openTv()
    if (end === 'hangUp') {
      phone.say({ type: 'hangUp' })
      phone.say({ type: 'watch', household, person: 'iara' })
      await phone.next('tvs')
    } else if (end === 'leave') phone.leave()
    const later = Date.now() + 60_000
    const time = vi.spyOn(Date, 'now')
    if (end === 'late') time.mockReturnValue(later)
    try {
      tv.say({ type: 'called', code })
      tv.say({ type: 'invite' })
      await tv.next('invite')
    } finally {
      time.mockRestore()
    }
    expect(phone.heard()).not.toContain('called')
    expect(remotes).toEqual([])
    tv.leave()
    phone.leave()
  },
)

test('a TV of another Casa spends the code, and the phone hears only that', async () => {
  const { phone, code } = await calling()
  otherCasa = 'outra-casa'
  const other = connect('tv')
  other.say({ type: 'open', household: 'outra-casa' })
  await other.next('opened')
  other.say({ type: 'called', code })
  expect(await phone.next('uncalled')).toEqual({
    type: 'uncalled',
    reason: 'household',
  })
  other.leave()
  otherCasa = undefined
  const tv = await openTv()
  tv.say({ type: 'called', code })
  tv.say({ type: 'invite' })
  await tv.next('invite')
  expect(phone.heard()).not.toContain('called')
  tv.leave()
  phone.leave()
})

test('a phone the TV removed does not come back by opening it', async () => {
  const { phone, code } = await calling(undefined, 'tv-da-sala')
  const tv = await openTv()
  tv.say({ type: 'called', code })
  expect(await phone.next('uncalled')).toEqual({
    type: 'uncalled',
    reason: 'forgotten',
  })
  expect(remotes).toEqual([])
  tv.leave()
  phone.leave()
})

test('a phone hears where on the network its open TVs are, and only marks of it', async () => {
  const [{ mark }] = opening.marks as [{ mark: string }]
  const { tv, phone } = await controlled()
  tv.leave()
  await phone.next('tvs')
  const back = connect('tv')
  back.say({
    type: 'open',
    household,
    near: [mark, '192.0.2.7', 7, mark.toUpperCase()],
  })
  await back.next('opened')
  await vi.waitFor(async () =>
    expect(await phone.next('tvs')).toMatchObject({
      tvs: [{ id: 'tv-da-sala', near: [mark] }],
    }),
  )
  back.leave()
  phone.leave()
})
