// A device in the profile of someone of its Casa (#3680): what `/api/pessoal` opens to the Casa's token, for the
// Pessoa it names, and what takes her own sign-in.

import { randomBytes } from 'node:crypto'
import {
  childBirthYearSet,
  history,
  listCreate,
  personSeen,
  listGet,
  setProfilePin,
  watchlistAdd,
  type Engine,
} from '@filmes/engine'
import { PAGE_PROFILE } from '@filmes/finder/web-profile'
import type { HistoryView, ListView } from '@filmes/finder/social-views'
import type { ToWatchView } from '@filmes/finder/to-watch'
import { expect, test, vi } from 'vite-plus/test'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  linkKeys,
  pairedDevice,
  removeIara,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import { personalRequest, type PersonalDeps } from './finder-personal'
import { requestLimit } from './owners'

const PIN = '0123'

/** The Casa's device, with Bruno's Conta and PIN; Iara has neither. */
async function device(fixture: Fixture, reads = 100) {
  linkKeys(fixture)
  const tv = await pairedDevice(fixture)
  const { engine, api, deviceToken } = tv
  const done = await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const as = { owner: 'bruno', account: done.output.account }
  const protect = async (pin: string) =>
    expect((await engine.run(setProfilePin('bruno', pin), as)).exitCode).toBe(0)
  await protect(PIN)
  const unlock = async (pin = PIN) => {
    const reply = await api('desbloquear', deviceToken, {
      person: 'bruno',
      pin,
    })
    expect(reply.status).toBe(200)
    const { unlock: proof } = (await reply.json()) as { unlock: string }
    return deviceToken + '.' + proof
  }
  const verify = vi.fn<PersonalDeps['verify']>(async () => null as never)
  const siteLink = vi.fn<() => string>(
    () => 'https://finder.example/auth/app?chave=x',
  )
  const deps = {
    verify,
    siteLink,
    engine,
    reads: requestLimit({ max: reads, windowMs: 60_000, waitMs: 60_000 }),
    writes: requestLimit({ max: 100, windowMs: 60_000, waitMs: 60_000 }),
    cursorKey: randomBytes(32),
    editLock: fixture.root + '/edits.lock',
  }
  /** `person`: whose profile the device says it has open. */
  const ask = (
    path: string,
    token: string,
    person: string | null,
    body?: object,
  ) =>
    personalRequest(
      new Request(tvOrigin + '/api/pessoal/' + path, {
        headers: {
          authorization: 'Bearer ' + token,
          ...(person !== null && { [PAGE_PROFILE]: person }),
        },
        ...(body && { method: 'POST', body: JSON.stringify(body) }),
      }),
      path.split('?')[0]!,
      deps,
    )
  return { ...tv, as, ask, unlock, protect, verify, siteLink }
}

const seen = async (engine: Engine, person: string, film: string) => {
  const done = await engine.run(
    personSeen({ person, film, watched: '2026-11-10', private: true }),
    { owner: 'bruno' },
  )
  expect(done.exitCode).toBe(0)
}

test('with her PIN, the device reads her Diário whole, a private entry too, and never her e-mail', async () => {
  const { ask, unlock, engine, deviceToken } = await device(useFixture())
  await seen(engine, 'bruno', 'tt9005601')
  const token = await unlock()
  const reply = await ask('historico', token, 'bruno')
  expect(reply.status).toBe(200)
  expect(reply.headers.get('cache-control')).toBe('private, no-store')
  const page = (await reply.json()) as HistoryView
  const mine = await engine.run(
    history({ person: 'bruno', viewer: 'bruno', limit: 20 }),
    { owner: 'bruno' },
  )
  if (mine.exitCode !== 0) throw new Error('no history')
  expect(page.total).toBe(mine.output.total)
  expect(page.items.map((item) => item.film)).toContain('tt9005601')
  for (const path of [
    'perfil',
    'listas',
    'feed',
    'resenhas',
    'pessoas',
    'convite',
    'sessoes',
    'estatisticas',
    'seguindo',
  ]) {
    const read = await ask(path, token, 'bruno')
    expect([path, read.status]).toEqual([path, 200])
    expect(await read.text()).not.toContain(tvOwner.email)
  }
  // Without the PIN, or with nobody named, the Casa's token opens nothing.
  expect((await ask('historico', deviceToken, 'bruno')).status).toBe(403)
  expect((await ask('historico', token, null)).status).toBe(401)
})

test('a profile without a Conta opens too, and writes as herself', async () => {
  const { ask, deviceToken, engine } = await device(useFixture())
  // Only a Conta has a Perfil: hers is closed, says no day and has her Listas.
  const profile = await ask('perfil', deviceToken, 'iara')
  expect(await profile.json()).toMatchObject({
    noConta: true,
    profile: { handle: 'iara', memberSince: '', public: false },
    lists: [],
  })
  for (const path of [
    'historico',
    'estatisticas',
    'feed',
    'resenhas',
    'pessoas',
    'sessoes',
  ]) {
    const read = await ask(path, deviceToken, 'iara')
    expect([path, read.status]).toEqual([path, 200])
  }
  const made = await ask('lista-criar', deviceToken, 'iara', { title: 'Noite' })
  expect(made.status).toBe(200)
  const view = (await (await ask('listas', deviceToken, 'iara')).json()) as {
    lists: { title: string }[]
  }
  expect(view.lists.map((list) => list.title)).toEqual(['Noite'])
  // What is Bruno's stays closed to her.
  const his = await engine.run(
    listCreate({ title: 'Rascunho', visibility: 'private' }),
    { owner: 'bruno' },
  )
  if (his.exitCode !== 0) throw new Error('no list')
  const path = `lista?de=bruno&id=${his.output.id}`
  expect((await ask(path, deviceToken, 'iara')).status).toBe(404)
})

test('a change kept for another person is not written in this profile', async () => {
  const { ask, deviceToken, unlock } = await device(useFixture())
  const edit = {
    id: '123e4567-e89b-42d3-a456-426614174000',
    person: 'bruno',
    version: '',
    operation: 'create',
    list: {
      id: '',
      title: 'De outra pessoa',
      description: null,
      ranked: false,
      visibility: 'private',
      items: [],
    },
  }
  const send = async (token: string, person: string, sent: object = edit) =>
    (await ask('editar', token, person, sent)).json()
  expect(await send(deviceToken, 'iara')).toEqual({ locked: true })
  // Each of the two, with a Conta and without, writes hers; the answer lost on the way is given again, not a new Lista.
  const his = await send(await unlock(), 'bruno')
  expect(his).toMatchObject({ listId: expect.any(String) })
  expect(await send(await unlock(), 'bruno')).toEqual(his)
  const hers = await send(deviceToken, 'iara', { ...edit, person: 'iara' })
  expect(hers).toMatchObject({ listId: expect.any(String) })
  expect(await send(deviceToken, 'iara', { ...edit, person: 'iara' })).toEqual(
    hers,
  )
})

test('what takes her own sign-in refuses the device, and gives it no link nor token', async () => {
  const { ask, unlock, siteLink, verify } = await device(useFixture())
  const token = await unlock()
  for (const [action, body] of [
    ['site', { path: '/casas' }],
    ['pacote', { action: 'backup', person: 'bruno' }],
    ['exportar', { person: 'bruno', format: 'imdb' }],
    ['casa', { acao: 'senha', casa: tvCasa }],
    ['autorizar-perfil', { device: 'x', proof: 'y' }],
    ['relatorios', { automatic: false }],
    ['servicos', undefined],
    ['servico', { service: 'simkl', action: 'desconectar' }],
  ] as const) {
    const reply = await ask(action, token, 'bruno', body)
    expect([action, reply.status, await reply.json()]).toEqual([
      action,
      403,
      { error: 'borrowed_profile' },
    ])
  }
  expect(siteLink).not.toHaveBeenCalled()
  expect(verify).not.toHaveBeenCalled()
})

test('a new PIN, or leaving the Casa, closes the profile; the device stays in the Casa', async () => {
  const { ask, unlock, protect, engine, deviceToken } =
    await device(useFixture())
  const token = await unlock()
  expect((await ask('perfil', token, 'bruno')).status).toBe(200)
  await protect('4321')
  expect((await ask('perfil', token, 'bruno')).status).toBe(403)
  expect((await ask('listas', deviceToken, 'iara')).status).toBe(200)
  await removeIara(engine)
  expect((await ask('perfil', deviceToken, 'iara')).status).toBe(403)
  expect((await ask('perfil', deviceToken, 'ninguem')).status).toBe(403)
  // Only a token the Casa does not know signs the device out.
  expect((await ask('perfil', tvCasa + '.x', 'iara')).status).toBe(401)
})

test("a child's profile reads and opens nothing over her limit", async () => {
  const { ask, deviceToken, engine, as } = await device(useFixture())
  const child = await engine.run(
    childBirthYearSet({ person: 'iara', birthYear: 2016 }),
    as,
  )
  expect(child.exitCode).toBe(0)
  // L, and 12.
  const [free, twelve] = ['tt9000101', 'tt9000104'] as const
  await seen(engine, 'iara', free)
  await seen(engine, 'iara', twelve)
  const reply = await ask('historico', deviceToken, 'iara')
  const films = ((await reply.json()) as HistoryView).items.map((i) => i.film)
  expect(films).toContain(free)
  expect(films).not.toContain(twelve)
  const opened = await ask(`progresso?id=${twelve}`, deviceToken, 'iara')
  expect(opened.status).toBe(403)
  expect(await opened.json()).toEqual({ error: 'child_limit' })
})

test('Para ver opens to the device, for a child within her limit and counted so', async () => {
  const { api, ask, deviceToken, engine, as, unlock } =
    await device(useFixture())
  const [free, twelve] = ['tt9000102', 'tt9000104'] as const
  for (const [person, film] of [
    ['bruno', twelve],
    ['iara', twelve],
    ['iara', free],
  ] as const)
    expect((await engine.run(watchlistAdd({ person, film }))).exitCode).toBe(0)
  const phone = (token: string, person: string) =>
    ask('para-ver', token, person)
  const tv = (token: string, person: string) =>
    api('para-ver', token, { person })
  for (const read of [phone, tv]) {
    expect((await read(deviceToken, 'bruno')).status).toBe(403)
    const reply = await read(await unlock(), 'bruno')
    expect(await reply.json()).toMatchObject({ films: [{ id: twelve }] })
  }
  const child = await engine.run(
    childBirthYearSet({ person: 'iara', birthYear: 2016 }),
    as,
  )
  expect(child.exitCode).toBe(0)
  for (const read of [phone, tv]) {
    const page = (await (await read(deviceToken, 'iara')).json()) as ToWatchView
    expect(page.films.map((film) => film.id)).toEqual([free])
    expect(page.total).toBe(1)
  }
})

test("a save from a child's profile keeps what her Lista has over her limit", async () => {
  const { ask, api, deviceToken, engine, as } = await device(useFixture())
  const child = await engine.run(
    childBirthYearSet({ person: 'iara', birthYear: 2016 }),
    as,
  )
  expect(child.exitCode).toBe(0)
  // 12, and L.
  const items = [
    { film: 'tt9000104', note: 'Depois' },
    { film: 'tt9000101', note: null },
  ]
  const made = await engine.run(listCreate({ title: 'Noite', items }), {
    owner: 'iara',
  })
  if (made.exitCode !== 0) throw new Error('no list')
  const { id } = made.output
  // Without a Conta she has no Perfil, and her Lista still opens to her.
  const reads = [
    await ask(`lista?id=${id}`, deviceToken, 'iara'),
    await api('lista', deviceToken, { person: 'iara', id, personal: true }),
  ]
  for (const read of reads) {
    expect(read.status).toBe(200)
    const { list, name, viewer } = (await read.json()) as ListView
    expect({ name, viewer }).toEqual({ name: 'Iara', viewer: 'owner' })
    expect(list.items.map((item) => item.film)).toEqual(['tt9000101'])
  }
  const shown = {
    id,
    description: null,
    ranked: false,
    visibility: 'private',
    items: [{ film: 'tt9000101', note: 'Hoje' }],
  }
  const saves = {
    Celular: () =>
      ask('lista-salvar', deviceToken, 'iara', { ...shown, title: 'Celular' }),
    TV: () =>
      api('lista-salvar', deviceToken, {
        person: 'iara',
        list: { ...shown, title: 'TV' },
      }),
  }
  for (const [title, save] of Object.entries(saves)) {
    expect((await save()).status).toBe(200)
    const kept = await engine.run(listGet({ id, viewer: 'iara' }))
    if (kept.exitCode !== 0) throw new Error('no list')
    expect(kept.output.title).toBe(title)
    expect(kept.output.items.map(({ film, note }) => ({ film, note }))).toEqual(
      [items[0], { film: 'tt9000101', note: 'Hoje' }],
    )
  }
})

test('the reads of a device in her profile are counted apart from the other ones', async () => {
  const { ask, deviceToken, unlock } = await device(useFixture(), 1)
  const token = await unlock()
  expect((await ask('listas', deviceToken, 'iara')).status).toBe(200)
  expect((await ask('listas', deviceToken, 'iara')).status).toBe(429)
  expect((await ask('listas', token, 'bruno')).status).toBe(200)
})

test('the episode conversation opens by choice in the unlocked profile only', async () => {
  const { ask, unlock, deviceToken, engine, as } = await device(useFixture())
  const token = await unlock()
  const target = 'episode:tt9050701.1.1'
  const path = 'conversa?alvo=' + target
  expect((await ask(path, deviceToken, 'bruno')).ok).toBe(false)
  const post = (action: string, body: object) =>
    ask(action, token, 'bruno', body)
  expect(
    (await post('comentar', { target, text: 'Final!', spoiler: true })).ok,
  ).toBe(true)
  const read = async (suffix = '') =>
    (await ask(path + suffix, token, 'bruno')).json()
  expect(await read()).toMatchObject({ watched: false, total: 1, comments: [] })
  const page = await read('&mostrar=sim')
  expect(page).toMatchObject({ comments: [{ text: 'Final!', spoiler: true }] })
  const { id } = (page as { comments: [{ id: string }] }).comments[0]
  expect(
    (await post('comentario-editar', { id, text: 'Oi', spoiler: false })).ok,
  ).toBe(true)
  expect(await read('&mostrar=sim')).toMatchObject({
    comments: [{ text: 'Oi' }],
  })

  expect((await post('comentario-apagar', { id })).ok).toBe(true)
  expect(await read()).toMatchObject({ total: 0 })
  expect(
    (
      await engine.run(
        childBirthYearSet({ person: 'iara', birthYear: 2016 }),
        as,
      )
    ).exitCode,
  ).toBe(0)
  expect((await ask(path + '&mostrar=sim', deviceToken, 'iara')).ok).toBe(false)
})

test('only the open profile tracks the episode, and invalid selections do not advance it', async () => {
  const { ask, deviceToken, unlock } = await device(useFixture())
  const show = 'tt9050701'
  const path = 'progresso?id=' + show + '&mostrar=episodios'
  expect((await ask(path, deviceToken, 'bruno')).status).toBe(403)
  const token = await unlock()
  expect(await (await ask(path, token, 'bruno')).json()).toMatchObject({
    person: 'bruno',
    choices: expect.arrayContaining([
      expect.objectContaining({ code: 'T1E2' }),
    ]),
  })
  const change = {
    person: 'bruno',
    show,
    episode: 'tt9050711',
    tracking: true,
    through: false,
    requestId: 'remote',
  }
  expect((await ask('marcar', token, 'iara', change)).status).toBe(403)
  expect(
    (await ask('marcar', token, 'bruno', { ...change, episode: 'tt9050722' }))
      .status,
  ).toBe(400)
  const progress = async () =>
    (await ask('progresso?id=' + show, token, 'bruno')).json()
  expect(await progress()).toMatchObject({ watched: [] })
  expect((await ask('marcar', token, 'bruno', change)).status).toBe(200)
  expect(await progress()).toMatchObject({
    watched: ['tt9050711'],
    next: 'T1E2',
  })
})
