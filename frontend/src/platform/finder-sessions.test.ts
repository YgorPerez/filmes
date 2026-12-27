import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  addReaction,
  history,
  makeEngine,
  readSession,
  recommendSession,
  yamlToJson,
} from '@filmes/engine'
import type { HomeSessions } from '@filmes/finder/home-sessions'
import type { SessionListed } from '@filmes/finder/personal'
import type { SessionView } from '@filmes/finder/session-view'
import type { TellForm } from '@filmes/finder/tell'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import { tvOrigin, tvOwner } from '../../test/finder'
import { personalRequest } from './finder-personal'
import { requestLimit } from './owners'
import { closeAuthDatabases } from './server-env'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'

// The Sessões of a phone signed in with her Conta (#2172): she lists the open
// ones she sees, reads one as the web's Cartaz builds it for her, and votes,
// confirms and asks for a film as herself.

/** Bruno's phone, signed in with his Conta, over the fixture. */
async function brunoPhone(fixture: Fixture) {
  const auth = tempFolder('filmes-auth')
  vi.stubEnv('AUTH_DATABASE_PATH', join(auth, 'auth.sqlite'))
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  onTestFinished(() => {
    vi.unstubAllEnvs()
    closeAuthDatabases()
  })
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  const done = await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  if (done.exitCode !== 0 || done.output?.kind !== 'account')
    throw new Error('no account')
  const account = done.output.account
  const verify = async (token: string) => ({
    token,
    clientId: 'client',
    scopes: ['finder'],
    extra: { account, owner: tvOwner },
  })
  const limit = () =>
    requestLimit({ max: 100, windowMs: 60_000, waitMs: 60_000 })
  const deps = {
    verify,
    engine,
    reads: limit(),
    writes: limit(),
    cursorKey: randomBytes(32),
  }
  const headers = { authorization: 'Bearer phone' }
  const get = async (path: string) =>
    personalRequest(
      new Request(tvOrigin + '/api/pessoal/' + path, { headers }),
      path.split('?')[0]!,
      deps,
    )
  const post = async (path: string, body: object) =>
    personalRequest(
      new Request(tvOrigin + '/api/pessoal/' + path, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      }),
      path,
      deps,
    )
  const read = async (id: string) =>
    (await (await get('sessao?id=' + id)).json()) as SessionView
  return { engine, get, post, read }
}

test('Sessões no celular: lists the open Sessões she sees and reads one as her Cartaz, with her Votos (#2172)', async () => {
  const { engine, get, post, read } = await brunoPhone(useFixture())
  const opened = await engine.run(
    recommendSession({ attendees: ['bruno', 'iara'] }),
    { owner: 'bruno' },
  )
  if (opened.exitCode !== 0) throw new Error('open')
  const id = opened.output.session.id
  const { sessions } = (await (await get('sessoes')).json()) as {
    sessions: { id: string }[]
  }
  expect(sessions).toContainEqual(
    expect.objectContaining({ id, active: ['Bruno', 'Iara'] }),
  )
  const view = await read(id)
  expect(view).toMatchObject({ id, open: true, canConfirm: true })
  expect(view.canVote).toBe(true)
  expect(view).not.toHaveProperty('canShareVoting')
  for (const card of view.cards) {
    expect(card.groupTitle?.about.imdbUrl).toContain(card.id)
    expect(card.groupTitle?.reasons).toContain(
      'Passou pelas restrições da Sessão.',
    )
    expect(card.groupTitle?.reasons).toContainEqual(
      expect.stringMatching(/\d{4} · /u),
    )
    expect(card.groupTitle).not.toHaveProperty('you')
    expect(card.groupTitle).not.toHaveProperty('lines')
  }
  const [first, second] = view.cards.map((card) => card.id)
  const voted = await post('sessao-votar', {
    session: id,
    film: first,
    vote: 'yes',
  })
  expect(await voted.json()).toEqual({ ok: true, match: null })
  expect(
    (await post('sessao-votar', { session: id, film: second, vote: 'no' }))
      .status,
  ).toBe(200)
  const after = await read(id)
  expect(after.cards.find((card) => card.id === first)?.vote).toBe('yes')
  expect(after.cards.map((card) => card.id)).not.toContain(second)
  expect(after.members.find((m) => m.person === 'bruno')?.voted).toBe(true)
  expect(
    await (await get(`sessao?id=${id}&revisao=${after.revision}`)).json(),
  ).toEqual({ same: true })
  expect((await post('sessao-hoje', { session: id, film: first })).status).toBe(
    200,
  )
  const confirmed = await read(id)
  expect(confirmed.tonight).toMatchObject({ film: first, confirmed: true })
  expect(confirmed).not.toHaveProperty('canVote')
  expect((await get('sessao?id=nada-assim')).status).toBe(404)
})

test('Sessões no celular: the list says who is in an open Sessão, and its film once confirmed (#2822)', async () => {
  const { engine, get, post, read } = await brunoPhone(useFixture())
  const opened = await engine.run(
    recommendSession({ attendees: ['bruno', 'iara'] }),
    { owner: 'bruno' },
  )
  if (opened.exitCode !== 0) throw new Error('open')
  const session = opened.output.session.id
  const listed = async () => {
    const { sessions } = (await (await get('sessoes')).json()) as {
      sessions: { id: string }[]
    }
    return sessions.find((s) => s.id === session)
  }
  const people = ['Bruno', 'Iara']
  expect(await listed()).toMatchObject({ people })
  // The suggestion is not yet the Sessão's film.
  expect(await listed()).not.toHaveProperty('filmTitle')
  const film = (await read(session)).cards[0]!.id
  expect((await post('sessao-hoje', { session, film })).status).toBe(200)
  const filmTitle = (await read(session)).tonight!.title
  expect(await listed()).toMatchObject({ people, filmTitle })
})

test('the Sessões list leads with posters, who was there and their stars (#2981)', async () => {
  const { engine, get, post, read } = await brunoPhone(useFixture())
  const open = async (attendees: string[]) => {
    const opened = await engine.run(recommendSession({ attendees }), {
      owner: 'bruno',
    })
    if (opened.exitCode !== 0) throw new Error('open')
    return opened.output.session.id
  }
  const rows = async () => {
    const { sessions } = (await (await get('sessoes')).json()) as {
      sessions: SessionListed[]
    }
    return new Map(sessions.map((s) => [s.id, s.row]))
  }
  const tonight = await open(['bruno', 'iara'])
  const cards = (await read(tonight)).cards
  const listed = (await rows()).get(tonight)
  expect(listed).toMatchObject({
    when: 'Hoje',
    state: 'open',
    people: [
      { person: 'bruno', name: 'Você' },
      { person: 'iara', name: 'Iara' },
    ],
  })
  // Its first films, by the title the Cartaz says, and how many more.
  expect(listed!.films.map(({ id, title }) => ({ id, title }))).toEqual(
    cards.slice(0, 3).map(({ id, title }) => ({ id, title })),
  )
  expect(listed!.more ?? 0).toBe(cards.length - 3)
  expect(listed).not.toHaveProperty('chosen')

  // Only Iara's Como foi: the list has her stars, and Contar is still to come.
  const film = cards[1]!.id
  const quick = await engine.run(
    addReaction({ session: tonight, person: 'iara', film, rating: 9 }),
  )
  expect(quick.exitCode).toBe(0)
  expect((await rows()).get(tonight)).toMatchObject({
    state: 'told',
    chosen: true,
    films: [{ id: film, title: cards[1]!.title }],
    people: [{ name: 'Você' }, { name: 'Iara', rating: 9 }],
  })
  expect(await read(tonight)).toMatchObject({ open: false, partial: true })
  const told = {
    film,
    answers: [{ person: 'bruno', rating: 7 }],
  }
  expect((await post('sessao-contar', { session: tonight, told })).status).toBe(
    200,
  )
  expect(await read(tonight)).not.toHaveProperty('partial')
  expect((await rows()).get(tonight)?.people).toEqual([
    { person: 'bruno', name: 'Você', rating: 7 },
    { person: 'iara', name: 'Iara', rating: 9 },
  ])
})

test('the owner can retry feedback for the confirmed film without duplicating history (#2361)', async () => {
  const { engine, post, read } = await brunoPhone(useFixture())
  const opened = await engine.run(
    recommendSession({ attendees: ['bruno', 'iara'] }),
    { owner: 'bruno' },
  )
  if (opened.exitCode !== 0) throw new Error('open')
  const id = opened.output.session.id
  const [first, second] = (await read(id)).cards.map((card) => card.id)
  expect((await post('sessao-hoje', { session: id, film: first })).status).toBe(
    200,
  )
  const response = {
    session: id,
    film: first,
    rating: 9,
    reports: [{ person: 'iara', level: 'liked' }],
  }
  expect(
    (await post('sessao-contar', { ...response, film: second })).status,
  ).toBe(400)
  expect(
    (
      await post('sessao-contar', {
        ...response,
        reports: [...response.reports, ...response.reports],
      })
    ).status,
  ).toBe(400)
  expect((await post('sessao-contar', response)).status).toBe(200)
  expect((await post('sessao-contar', { ...response, rating: 8 })).status).toBe(
    400,
  )
  expect((await post('sessao-contar', response)).status).toBe(200)
  expect(
    await (await post('sessao-contar', { session: id })).json(),
  ).toMatchObject({
    film: first,
    rating: 9,
    reports: [{ person: 'iara', level: 'liked' }],
  })
  const watches = await engine.run(
    history({ person: 'bruno', viewer: 'bruno' }),
  )
  if (watches.exitCode !== 0) throw Error('history')
  expect(
    watches.output.items.filter((i) => i.source.session === id),
  ).toMatchObject([{ film: first, rating: 9 }])
})

test('Sessões no celular: O que assistir? opens a Sessão with the Presentes and her words, as the web does (#2172)', async () => {
  const { post, read } = await brunoPhone(useFixture())
  const asked = await post('sessao-pedir', {
    attendees: ['bruno', 'iara'],
    request: 'algo leve',
  })
  expect(asked.status).toBe(200)
  const { id } = (await asked.json()) as { id: string }
  const view = await read(id)
  expect(view.members.map((m) => m.person)).toEqual(['bruno', 'iara'])
  expect(view.cards.length).toBeGreaterThan(0)
  expect((await post('sessao-pedir', { attendees: [] })).status).toBe(400)
  expect(
    (await post('sessao-pedir', { attendees: ['ninguem-assim'] })).status,
  ).toBe(400)
})

test('O que assistir? reopens with the same visible request from words or the guide (#2357)', async () => {
  const { post, read } = await brunoPhone(useFixture())
  const attendees = ['bruno', 'iara']
  const ask = async (fields: object) => {
    const response = await post('sessao-pedir', { attendees, ...fields })
    expect(response.status).toBe(200)
    const { id } = (await response.json()) as { id: string }
    return read(id)
  }
  const quick = await ask({ request: 'algo leve' })
  const guided = await ask({ guide: { climas: ['leve'] } })
  expect(guided.request).toContain('leve')
  expect(quick.request).toBe(guided.request)
  // A repeat of the exact words within ten minutes reopens the first Session (#547).
  const refined = await ask({
    request: 'leve',
    guide: { quantos: ['1'], duracao: ['120'] },
  })
  expect(refined.cards).toHaveLength(1)
  expect(refined.request).toContain('leve')
  expect(
    (await post('sessao-pedir', { attendees, guide: { duracao: ['-1'] } }))
      .status,
  ).toBe(400)
  expect(
    (await post('sessao-pedir', { attendees, guide: { casa: ['outra'] } }))
      .status,
  ).toBe(400)
})

test('Sessões no celular: her own phone says who each reason is about, as the site’s Cartaz (#2957)', async () => {
  const { post, read } = await brunoPhone(useFixture())
  const { id } = (await (
    await post('sessao-pedir', { attendees: ['bruno', 'iara'] })
  ).json()) as { id: string }
  const { cards } = await read(id)
  const reasons = cards.flatMap((card) => card.why?.lines ?? [])
  expect(reasons).toContainEqual(
    expect.objectContaining({
      who: expect.arrayContaining(['Você']),
      strength: expect.stringMatching(/^(strong|moderate|weak)$/u),
      source: expect.any(String),
    }),
  )
  // The three dots of an app up to 1139 (#3829), and nowhere else.
  const rest = cards.map((card) => ({ ...card, why: null, reason: null }))
  expect(JSON.stringify(rest)).not.toMatch(/"strength"/u)
  // In stars, as every screen writes a Nota (#2966).
  expect(reasons.map((line) => line.text).join(' ')).not.toMatch(/ de 10 /u)
  const reasoned = cards.filter((card) => card.reason)
  expect(reasoned.length).toBeGreaterThan(0)
  for (const { why, reason } of reasoned)
    expect(why?.lines).toContainEqual(reason)
  // The numbers, each under the name of whose they are (#3826).
  const sides = cards.flatMap((card) => card.reasons?.sides ?? [])
  const names = sides.flatMap(({ people }) => people.map(({ name }) => name))
  expect(new Set(names)).toEqual(new Set(['Você', 'Iara']))
  for (const { reasons } of cards)
    expect(Boolean(reasons?.row)).toBe((reasons?.sides.length ?? 0) > 0)
})

test('Cartaz retries an interrupted edit, keeps positions and records only the named Já vi (#2359)', async () => {
  const { engine, post, read } = await brunoPhone(useFixture())
  const { id: session } = (await (
    await post('sessao-pedir', { attendees: ['bruno', 'iara'] })
  ).json()) as { id: string }
  const view = await read(session)
  expect(view.editor?.person).toBe('bruno')
  const [first, second, third] = view.cards
  const change = {
    session,
    version: view.editor!.version,
    moods: [],
    marks: {
      [first!.id]: { swap: false, ratings: { iara: 8 } },
      [second!.id]: { swap: true, ratings: {} },
    },
  }
  const edit = (fields: object) => post('sessao-editar', fields)
  expect(
    (
      await edit({
        ...change,
        marks: { [first!.id]: { swap: true, ratings: { iara: 11 } } },
      })
    ).status,
  ).toBe(400)
  expect((await read(session)).revision).toBe(view.revision)
  expect((await edit(change)).status).toBe(200)
  const after = await read(session)
  expect(after.cards[2]?.id).toBe(third!.id)
  expect(after.cards.map((c) => c.id)).not.toContain(first!.id)
  expect(after.cards.map((c) => c.id)).not.toContain(second!.id)
  expect(after.cards[0]?.new).toBe(true)
  expect((await edit(change)).status).toBe(400)
  const page = await engine.run(history({ person: 'iara', viewer: 'iara' }))
  if (page.exitCode !== 0) throw Error('history')
  expect(page.output.items.filter((i) => i.film === first!.id)).toMatchObject([
    { rating: 8 },
  ])
  expect(
    (
      await edit({
        session,
        version: after.editor!.version,
        marks: {},
        moods: ['leve'],
      })
    ).status,
  ).toBe(200)
  const changed = await read(session)
  expect(changed.request).toContain('leve')
  expect(
    (
      await edit({
        session,
        version: changed.editor!.version,
        guide: { duracao: ['120'] },
      })
    ).status,
  ).toBe(200)
  const reopened = await read(session)
  expect(reopened.request).toContain('leve')
  expect(reopened.request).toContain('2h')
})

test('Início on the phone: tonight, the last Sessão and Refazer, as herself (#2944)', async () => {
  const fixture = useFixture()
  const { engine, get, post } = await brunoPhone(fixture)
  const home = async () =>
    (await (await get('sessoes?como=inicio')).json()) as HomeSessions
  expect(await home()).toMatchObject({ tonight: null, last: null, waiting: 0 })
  const earlier = makeEngine({ ...fixture.vars, FILMES_HOJE: '2026-11-18' })
  onTestFinished(earlier.dispose)
  const asked = await earlier.run(
    recommendSession({ attendees: ['bruno', 'iara'], moods: ['leve'] }),
    { owner: 'bruno' },
  )
  if (asked.exitCode !== 0) throw new Error('ask')
  const old = asked.output.session.id
  expect((await home()).last).toMatchObject({
    id: old,
    state: 'to-tell',
    people: [{ name: 'Você' }, { name: 'Iara' }],
  })
  const again = await post('sessao-pedir', { repeat: old })
  expect(again.status).toBe(200)
  const { id } = (await again.json()) as { id: string }
  const opened = await engine.run(readSession(id))
  if (opened.exitCode !== 0) throw new Error('read')
  expect(id).not.toBe(old)
  expect(yamlToJson(opened.output.frontmatter)).toMatchObject({
    attendees: ['bruno', 'iara'],
    context: { moods: ['leve'] },
  })
  expect(await home()).toMatchObject({ tonight: { id }, last: { id: old } })
  expect((await post('sessao-pedir', { repeat: 'nada-assim' })).status).toBe(
    404,
  )
})

test('Contar como foi on the phone: any film the Sessão showed, a Nota for each, then the same screen to correct it (#2958)', async () => {
  const { engine, post, read } = await brunoPhone(useFixture())
  const { id: session } = (await (
    await post('sessao-pedir', { attendees: ['bruno', 'iara'] })
  ).json()) as { id: string }
  const [first, second] = (await read(session)).cards.map((card) => card.id)
  const form = async () =>
    (await (
      await post('sessao-contar', { session, form: true })
    ).json()) as TellForm
  const tell = async (told: object) =>
    (await post('sessao-contar', { session, told })).status

  // Nothing was confirmed: every film with its title, and none chosen.
  const open = await form()
  expect(open.films.map((film) => film.id)).toContain(second)
  expect(open.films.every((film) => film.title)).toBe(true)
  expect(open).not.toHaveProperty('film')
  expect(open.people).toEqual([
    { person: 'bruno', name: 'Bruno', you: true },
    { person: 'iara', name: 'Iara' },
  ])

  expect(await tell({ film: 'nada', answers: [] })).toBe(400)
  expect(
    await tell({ film: second, answers: [{ person: 'teo', rating: 8 }] }),
  ).toBe(400)
  expect(
    await tell({
      film: second,
      answers: [
        { person: 'bruno', rating: 9 },
        { person: 'iara', level: 'liked' },
      ],
    }),
  ).toBe(200)

  const told = await form()
  expect(told).toMatchObject({ told: true, film: { id: second } })
  expect(told.people).toEqual([
    { person: 'bruno', name: 'Bruno', you: true, rating: 9 },
    { person: 'iara', name: 'Iara', level: 'liked' },
  ])

  // Told meanwhile, a plain telling is refused; the correction is not.
  const other = { film: first, answers: [{ person: 'iara', rating: 7 }] }
  expect(await tell(other)).toBe(400)
  expect(await tell({ ...other, correct: true })).toBe(200)
  const corrected = await form()
  expect(corrected.film?.id).toBe(first)
  expect(corrected.people[1]).toMatchObject({ rating: 7 })
  expect(corrected.people[0]).not.toHaveProperty('rating')

  expect(await tell({ film: null, answers: [], correct: true })).toBe(200)
  expect((await form()).film).toBe(null)
  const read2 = await engine.run(readSession(session))
  if (read2.exitCode !== 0) throw new Error('read')
  expect(read2.output.frontmatter.get('chosen')).toBe(null)
})
