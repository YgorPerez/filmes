import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  addHouseholdMember,
  personCreate,
  personRate,
  recommendSession,
  sessionRequestEditDraft,
  titleNamesSet,
  watchlistAdd,
} from '@filmes/engine'
import type { HomeSessions } from '@filmes/finder/home-sessions'
import {
  draftOf,
  guideFields,
  similarOf,
  type AskDraft,
  type AskedRequest,
} from '@filmes/finder/request-guide'
import type { SeedTiles } from '@filmes/finder/seed-tiles'
import type { SessionListed } from '@filmes/finder/personal'
import type { SessionView } from '@filmes/finder/session-view'
import type { TellForm } from '@filmes/finder/tell'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  protectedPair,
  pairedDevice,
  tvCasa,
  tvOrigin,
} from '../../test/finder'
import { makeAnime } from '../../../packages/engine/test/make-anime.ts'
import { loveHelena } from '../../../packages/engine/test/recommendation/support.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support.ts'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'

// The Sessões of a Casa on its TV and phone (#2156): the device reads the
// Sessão's view model, the one the web's Cartaz reads, as the Casa.

async function casaSessions(fixture: Fixture) {
  const device = await pairedDevice(fixture)
  sessionAuth()
  const call = async (action: string, body: object) =>
    device.api(action, device.deviceToken, body)
  const read = async (body: object) =>
    (await (await call('sessao-ler', body)).json()) as SessionView
  return { ...device, call, read }
}

function sessionAuth() {
  // Its own folder: the auth pool keeps the file open, which Windows
  // will not delete with the fixture.
  const auth = tempFolder('filmes-auth')
  vi.stubEnv('AUTH_DATABASE_PATH', join(auth, 'auth.sqlite'))
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
}

test('the paired phone needs the second profile PIN for session reads and feedback (#2335)', async () => {
  const { api, partial, complete } = await protectedPair(useFixture())
  sessionAuth()
  const unlocked = await complete('0456')
  const opened = await api('sessao', unlocked, { attendees: ['bruno', 'iara'] })
  expect(opened.status).toBe(200)
  const { session, films } = (await opened.json()) as {
    session: string
    films: { id: string }[]
  }
  const film = films[0]!.id
  expect((await api('hoje', unlocked, { session, film })).status).toBe(200)
  const body = { session, person: 'iara' }
  expect((await api('sessao-ler', partial, body)).ok).toBe(false)
  expect((await api('sessao-contar', partial, body)).ok).toBe(false)
  const answer = { ...body, film, rating: 9 }
  expect((await api('sessao-contar', partial, answer)).ok).toBe(false)
  expect(
    await (await api('sessao-contar', unlocked, body)).json(),
  ).toMatchObject({ rating: null })
  expect((await api('sessao-contar', unlocked, answer)).status).toBe(200)
  expect(
    await (await api('sessao-contar', unlocked, body)).json(),
  ).toMatchObject({ rating: 9 })
  expect(
    await (
      await api('sessao-contar', unlocked, { session, person: 'bruno' })
    ).json(),
  ).toMatchObject({ rating: null })
})

test('the Casa tells how a Sessão went for everyone, only with every PIN open (#2958)', async () => {
  const { api, partial, complete } = await protectedPair(useFixture())
  sessionAuth()
  const unlocked = await complete('0456')
  const opened = await api('sessao', unlocked, { attendees: ['bruno', 'iara'] })
  const { session, films } = (await opened.json()) as {
    session: string
    films: { id: string }[]
  }
  const body = { session, person: 'iara' }
  const read = async () =>
    (await (
      await api('sessao-contar', unlocked, { ...body, form: true })
    ).json()) as TellForm
  const told = {
    film: films[1]!.id,
    answers: [
      { person: 'bruno', rating: 6 },
      { person: 'iara', rating: 9 },
    ],
  }
  expect(
    (await api('sessao-contar', partial, { ...body, form: true })).ok,
  ).toBe(false)
  expect((await api('sessao-contar', partial, { ...body, told })).ok).toBe(
    false,
  )
  // Nobody is "Você" on the room's screen, and no signed link goes to it.
  const open = await read()
  expect(open.people).toEqual([
    { person: 'bruno', name: 'Bruno' },
    { person: 'iara', name: 'Iara' },
  ])
  expect(open).not.toHaveProperty('links')
  expect((await api('sessao-contar', unlocked, { ...body, told })).status).toBe(
    200,
  )
  expect(await read()).toMatchObject({
    told: true,
    film: { id: films[1]!.id },
    people: [
      { person: 'bruno', rating: 6 },
      { person: 'iara', rating: 9 },
    ],
  })
})

test('Finder TV: lists its Casa’s open Sessões and reads one as the Casa, with no Evidence', async () => {
  const fixture = useFixture()
  await loveHelena(fixture)
  await loveHelena(fixture, 'iara')
  const { call, read } = await casaSessions(fixture)
  const opened = await call('sessao', { attendees: ['bruno', 'iara'] })
  const { session } = (await opened.json()) as { session: string }
  const [listed] = (
    (await (await call('sessoes', {})).json()) as { sessions: object[] }
  ).sessions
  expect(listed).toMatchObject({ id: session, people: ['Bruno', 'Iara'] })
  expect(listed).not.toHaveProperty('filmTitle')
  const view = await read({ session })
  expect(view).toMatchObject({
    id: session,
    open: true,
    canConfirm: true,
    members: [
      { person: 'bruno', name: 'Bruno', voted: false },
      { person: 'iara', name: 'Iara', voted: false },
    ],
  })
  expect(view.cards.length).toBeGreaterThan(0)
  for (const card of view.cards) {
    expect(card).not.toHaveProperty('predicted')
    expect(card).not.toHaveProperty('seen')
    expect(card).not.toHaveProperty('lines')
    // The room's row says what anyone may read: no one's taste (#2957).
    expect(card).not.toHaveProperty('why')
    expect(card).not.toHaveProperty('reasons')
    expect(Object.keys(card.reason ?? { text: '' })).toEqual(['text'])
    expect(card.groupTitle?.reasons.join(' · ')).toContain(
      card.reason?.text ?? '',
    )
    expect(card.groupTitle?.reasons).toContain(
      'Passou pelas restrições da Sessão.',
    )
    expect(card.groupTitle?.reasons).toContainEqual(
      expect.stringMatching(/\d{4} · /u),
    )
    expect(card.groupTitle?.about.imdbUrl).toContain(card.id)
    expect(card.groupTitle).not.toHaveProperty('you')
    expect(card.groupTitle).not.toHaveProperty('lines')
  }
  expect(view.cards.some((card) => card.reason)).toBe(true)
  expect(view.invite?.code).toMatch(/^[A-Z2-9]{6}$/)
  expect(view.invite?.url).toContain('/participar?')
  expect(await read({ session, revision: view.revision })).toEqual({
    same: true,
  })
})

test('Finder TV: once it confirms Hoje é este, the Sessão closes the Votos and the invite', async () => {
  const { call, read } = await casaSessions(useFixture())
  const opened = await call('sessao', { attendees: ['bruno', 'iara'] })
  const { session, films } = (await opened.json()) as {
    session: string
    films: { id: string }[]
  }
  const before = await read({ session })
  const film = films[0]!.id
  expect((await call('hoje', { session, film })).status).toBe(200)
  const after = await read({ session, revision: before.revision })
  expect(after.tonight).toMatchObject({ film, confirmed: true })
  expect(await (await call('sessoes', {})).json()).toMatchObject({
    sessions: [
      {
        id: session,
        people: ['Bruno', 'Iara'],
        filmTitle: after.tonight!.title,
      },
    ],
  })
  expect(after).not.toHaveProperty('invite')
  expect(after).not.toHaveProperty('canConfirm')
  expect(after).not.toHaveProperty('canShareVoting')
  const tell = (person: string, extra: object = {}) =>
    call('sessao-contar', { session, person, ...extra })
  expect((await tell('teo', { film, rating: 8 })).status).toBe(400)
  expect(
    (
      await tell('bruno', {
        film,
        rating: 8,
        reports: [{ person: 'iara', level: 'liked' }],
      })
    ).status,
  ).toBe(400)
  expect((await read({ session })).open).toBe(true)
  expect((await tell('iara', { film, rating: 8 })).status).toBe(200)
  expect(
    await (await call('sessoes', { includeTold: true })).json(),
  ).toMatchObject({ sessions: [{ id: session, told: true }] })
  // The room's list names everyone, with the stars given so far (#2981).
  const { sessions } = (await (
    await call('sessoes', { includeTold: true })
  ).json()) as { sessions: SessionListed[] }
  expect(sessions[0]!.row).toMatchObject({
    chosen: true,
    films: [{ id: film, title: after.tonight!.title }],
    people: [
      { person: 'bruno', name: 'Bruno' },
      { person: 'iara', name: 'Iara', rating: 8 },
    ],
  })
  expect(sessions[0]!.row).not.toHaveProperty('household')
  expect(await (await tell('iara')).json()).toMatchObject({ film, rating: 8 })
  expect(await (await tell('bruno')).json()).toMatchObject({
    film,
    rating: null,
    reports: [],
  })
  expect((await tell('bruno', { film, rating: 6 })).status).toBe(200)
  expect(await (await tell('iara')).json()).toMatchObject({ film, rating: 8 })
  expect(await (await tell('bruno')).json()).toMatchObject({ film, rating: 6 })
})

test('Finder TV: a Sessão the web opened for the Casa is read, but not its to confirm; one outside the Casa is refused without unpairing', async () => {
  const { call, read, engine } = await casaSessions(useFixture())
  const owner = { owner: 'bruno' }
  const web = await engine.run(
    recommendSession({ attendees: ['bruno', 'iara'], household: tvCasa }),
    owner,
  )
  const elsewhere = await engine.run(
    recommendSession({ attendees: ['bruno', 'iara'] }),
    owner,
  )
  if (web.exitCode !== 0 || elsewhere.exitCode !== 0) throw new Error('open')
  const view = await read({ session: web.output.session.id, person: 'bruno' })
  expect(view.editor).toBeUndefined()
  expect(
    (
      await call('sessao-editar', {
        session: view.id,
        person: 'bruno',
        version: 1,
        moods: ['leve'],
        marks: {},
      })
    ).status,
  ).toBe(400)
  expect(view.canShareVoting).toBe(true)
  expect(
    (
      await call('sessao-votar', {
        session: view.id,
        person: 'iara',
        film: view.cards[0]!.id,
        vote: 'yes',
      })
    ).status,
  ).toBe(200)
  const after = await read({ session: view.id, person: 'bruno' })
  expect(after).not.toHaveProperty('canShareVoting')
  const shared = await read({ session: view.id, person: 'bruno', shared: true })
  expect(shared.cards[0]?.namedVotes).toEqual({ want: [], willing: [] })
  expect(after).not.toHaveProperty('canConfirm')
  expect(after.members.find((m) => m.person === 'iara')?.voted).toBe(true)
  expect(after.members.find((m) => m.person === 'bruno')?.voted).toBe(false)
  expect(view.members.map((m) => m.person)).toEqual(['bruno', 'iara'])
  expect(view).not.toHaveProperty('canConfirm')
  const refused = await call('sessao-ler', {
    session: elsewhere.output.session.id,
  })
  expect(refused.status).toBe(400)
  expect((await call('sessao-ler', {})).status).toBe(400)
})

test('Finder TV: votes for the chosen profile, and her não takes the film out of the list (#2172)', async () => {
  const { call, read } = await casaSessions(useFixture())
  const opened = await call('sessao', { attendees: ['bruno', 'iara'] })
  const { session } = (await opened.json()) as { session: string }
  const before = await read({ session, person: 'iara' })
  expect(before.canShareVoting).toBe(true)
  expect(before.canVote).toBe(true)
  const [first, second] = before.cards.map((card) => card.id)
  const vote = (film: string, value: string) =>
    call('sessao-votar', { session, person: 'iara', film, vote: value })
  expect(await (await vote(first!, 'yes')).json()).toEqual({
    ok: true,
    match: null,
  })
  expect((await vote(second!, 'no')).status).toBe(200)
  const after = await read({ session, person: 'iara' })
  expect(after.cards.find((card) => card.id === first)?.vote).toBe('yes')
  expect(after.cards.map((card) => card.id)).not.toContain(second)
  expect(after.members.find((m) => m.person === 'iara')?.voted).toBe(true)
  // Without a chosen profile, the TV reads the Casa's, with no Votos.
  const casa = await read({ session })
  expect(casa).not.toHaveProperty('canVote')
  expect(casa.cards.every((card) => card.vote === undefined)).toBe(true)
  expect((await vote(first!, 'maybe')).status).toBe(400)
})

test('Finder TV: does not vote for a member who is not among the Presentes (#2172)', async () => {
  const { call, read } = await casaSessions(useFixture())
  const opened = await call('sessao', { attendees: ['iara', 'teo'] })
  const { session, films } = (await opened.json()) as {
    session: string
    films: { id: string }[]
  }
  const outsider = await read({ session, person: 'bruno' })
  expect(outsider).not.toHaveProperty('canVote')
  expect(outsider).not.toHaveProperty('canShareVoting')
  const refused = await call('sessao-votar', {
    session,
    person: 'bruno',
    film: films[0]!.id,
    vote: 'yes',
  })
  expect(refused.status).toBe(400)
})

test('only the shared Casa read names explicit votes, including the confirmed match', async () => {
  const { call, read } = await casaSessions(useFixture())
  const { session } = (await (
    await call('sessao', { attendees: ['bruno', 'iara'] })
  ).json()) as { session: string }
  const profile = { session, person: 'bruno' }
  const film = (await read(profile)).cards[0]!.id
  const shared = { ...profile, shared: true }
  expect(
    (await call('sessao-votar', { ...profile, film, vote: 'want' })).status,
  ).toBe(200)
  expect((await read(profile)).cards[0]).not.toHaveProperty('namedVotes')
  expect(
    (await read({ ...shared, person: 'teo' })).cards[0],
  ).not.toHaveProperty('namedVotes')
  expect((await read(shared)).cards[0]?.namedVotes).toEqual({
    want: ['Bruno'],
    willing: [],
  })
  expect(
    (
      await call('sessao-votar', {
        session,
        person: 'iara',
        film,
        vote: 'willing',
      })
    ).status,
  ).toBe(200)
  const result = await read(shared)
  expect(result.tonight?.confirmed).toBe(true)
  expect(result.cards[0]?.namedVotes).toEqual({
    want: ['Bruno'],
    willing: ['Iara'],
  })
  expect((await read(profile)).cards[0]).not.toHaveProperty('namedVotes')
})

test('Finder TV resumes a shared turn without repeating the handoff', async () => {
  const fixture = useFixture()
  const { call, read } = await casaSessions(fixture)
  const opened = await call('sessao', { attendees: ['bruno', 'iara'] })
  const { session } = (await opened.json()) as { session: string }
  const profile = { session, person: 'bruno' }
  expect((await read(profile)).sharedPlan).toEqual({ size: 8, goal: 3 })
  const [first, second] = (await read(profile)).cards.map((c) => c.id)
  const act = async (person: string, shared: string, film = '', vote = 'yes') =>
    expect(
      (await call('sessao-votar', { session, person, film, vote, shared }))
        .status,
    ).toBe(200)
  await act('iara', 'start')
  const before = await read({ ...profile, shared: true })
  expect(before.editor).toBeUndefined()
  expect(
    (
      await call('sessao-editar', {
        ...profile,
        version: 1,
        moods: ['leve'],
        marks: {},
      })
    ).status,
  ).toBe(400)
  await fixture.ok(
    personRate({ person: 'iara', ratings: [{ film: first!, rating: 8 }] }),
  )
  const after = await read({ ...profile, shared: true })
  expect(after.shared).toEqual(before.shared)
  expect(after.shared).not.toHaveProperty('keepRating')
  expect(after.cards[0]).toEqual(before.cards[0])
  for (const reaction of ['love', 'like', 'dislike', 'hate']) {
    await act('iara', 'answer', first, reaction)
    expect((await read(profile)).shared).toMatchObject({
      at: 1,
      canPass: false,
    })
    await act('iara', 'undo', second)
  }
  await act('iara', 'answer', first, 'love-want')
  await act('iara', 'undo', second)
  expect((await read(profile)).shared?.at).toBe(0)
  await act('iara', 'answer', first, 'love-willing')
  expect((await read(profile)).shared).toMatchObject({
    person: 'iara',
    at: 1,
    canPass: true,
  })
  expect(await read({ session })).not.toHaveProperty('shared')
  await act('iara', 'pass', second)
  expect((await read(profile)).shared).toMatchObject({
    person: 'bruno',
    handoff: true,
    films: [first],
  })
  await act('bruno', 'begin', first)
  expect((await read(profile)).shared).toMatchObject({
    person: 'bruno',
    handoff: false,
    films: [first],
  })
  expect((await read(profile)).cards[0]).not.toHaveProperty('namedVotes')
  expect(
    (await read({ ...profile, shared: true })).cards[0]?.namedVotes,
  ).toEqual({
    want: [],
    willing: ['Iara'],
  })
  await act('bruno', 'answer', first, 'no')
  expect((await read(profile)).shared).toMatchObject({
    films: [],
    retry: ['bruno', 'iara'],
  })
  await act('bruno', 'retry')
  const next = (await read(profile)).shared!
  expect(next.person).toBe('bruno')
  expect(next.films[0]).toBe(second)
  expect(next.films).not.toContain(first)
  expect(next.films).toHaveLength(8)
})

test('the TV receives a public extra card outside its five billboard cards', async () => {
  const { call, read } = await casaSessions(useFixture())
  const opened = await call('sessao', { attendees: ['bruno', 'iara'] })
  const { session } = (await opened.json()) as { session: string }
  const profile = { session, person: 'bruno' }
  const vote = async (shared: string, film = '') =>
    expect(
      (await call('sessao-votar', { ...profile, film, vote: 'no', shared }))
        .status,
    ).toBe(200)
  await vote('start')
  const start = await read(profile)
  for (const card of start.cards) await vote('answer', card.id)
  const extra = await read(profile)
  expect(extra.cards).toHaveLength(5)
  expect(extra.sharedCard).toMatchObject({
    id: start.shared?.films[5],
    number: 6,
    title: expect.any(String),
  })
  expect(extra.sharedCard).not.toHaveProperty('predicted')
  expect(await read({ session })).not.toHaveProperty('sharedCard')
})

async function sixVoters(fixture: Fixture) {
  const device = await casaSessions(fixture)
  const { call, read } = device
  const attendees = ['bruno', 'iara']
  for (const name of ['Ana', 'Lia', 'Bia', 'Rui']) {
    const { person } = await fixture.ok(personCreate({ name }), undefined, {
      owner: 'bruno',
    })
    await fixture.ok(
      addHouseholdMember({ household: tvCasa, person }),
      undefined,
      { owner: 'bruno' },
    )
    attendees.push(person)
  }
  const { session } = (await (await call('sessao', { attendees })).json()) as {
    session: string
  }
  const resume = () => read({ session, person: 'bruno', shared: true })
  const act = async (
    person: string,
    shared: string,
    film = '',
    vote = 'willing',
  ) =>
    expect(
      (await call('sessao-votar', { session, person, shared, film, vote }))
        .status,
    ).toBe(200)
  await act('rui', 'start')
  const start = await resume()
  expect(start.shared?.goal).toBe(6)
  expect(start.cards).toHaveLength(5)
  expect(start.shared?.films).toHaveLength(20)
  for (const card of start.cards) await act('rui', 'answer', card.id, 'no')
  const [first, second, third] = start.shared!.films.slice(5)
  await act('rui', 'answer', first)
  await act('rui', 'answer', second, 'want')
  await act('rui', 'pass', third)
  return {
    ...device,
    session,
    resume,
    act,
    first: first!,
    second: second!,
    remaining: attendees.slice(0, -1),
  }
}

test('six voters resume two extras and confirm the lower-ranked match', async () => {
  const { remaining, act, resume, first, second, call, session } =
    await sixVoters(useFixture())
  for (const person of remaining) {
    expect((await resume()).shared).toMatchObject({
      person,
      handoff: true,
      films: [first, second],
    })
    await act(person, 'begin', first)
    await act(person, 'answer', first)
    const resumed = await resume()
    expect(
      resumed.sharedCard ?? resumed.cards.find((card) => card.id === second),
    ).toMatchObject({
      id: second,
      namedVotes: { want: ['Rui'] },
    })
    expect(resumed.shared).toMatchObject({
      person,
      at: 1,
      handoff: false,
    })
    await act(person, 'answer', second)
  }
  const result = await resume()
  expect(result.shared).toMatchObject({
    choosing: true,
    films: [second, first],
  })
  expect(result.matches?.map((card) => card.id)).toEqual([second, first])
  expect(result.matches?.[0]?.namedVotes).toEqual({
    want: ['Rui'],
    willing: ['Bruno', 'Iara', 'Ana', 'Lia', 'Bia'],
  })
  expect((await call('hoje', { session, film: first })).status).toBe(200)
  expect((await resume()).tonight).toMatchObject({
    film: first,
    confirmed: true,
  })
})

test('O que assistir? reopens with the same visible request from words or the guide (#2357)', async () => {
  const { call, read } = await casaSessions(useFixture())
  expect(await (await call('sessao', { guide: true })).json()).toMatchObject({
    moods: expect.arrayContaining(['leve']),
    lists: { genres: expect.any(Array) },
  })
  const attendees = ['bruno', 'iara']
  const ask = async (fields: object) => {
    const response = await call('sessao', { attendees, ...fields })
    expect(response.status).toBe(200)
    const { session } = (await response.json()) as { session: string }
    return read({ session })
  }
  const quick = await ask({ request: 'algo leve' })
  const guided = await ask({ guide: { climas: ['leve'] } })
  expect(guided.request).toContain('leve')
  expect(quick.request).toBe(guided.request)
  const refined = await ask({
    request: 'algo leve',
    guide: { quantos: ['1'], duracao: ['120'] },
  })
  expect(refined.cards).toHaveLength(1)
  expect(refined.request).toContain('leve')
  // A refusal about a field is said there (#2956): the app hears its code.
  const refused = await call('sessao', {
    attendees,
    guide: { duracao: ['-1'] },
  })
  expect(refused.status).toBe(200)
  expect(await refused.json()).toEqual({ films: [], refused: 'duracao' })
  expect(
    (await call('sessao', { attendees, guide: { casa: ['outra'] } })).status,
  ).toBe(400)
})

test('Cartaz checks the opening TV and active Dono, without exposing private ratings (#2359)', async () => {
  const { call, read } = await casaSessions(useFixture())
  const { session } = (await (
    await call('sessao', { attendees: ['bruno', 'iara'] })
  ).json()) as { session: string }
  const before = await read({ session, person: 'bruno' })
  expect(before.editor?.person).toBe('bruno')
  expect((await read({ session, person: 'iara' })).editor).toBeUndefined()
  const film = before.cards[0]!.id
  const change = {
    session,
    version: before.editor!.version,
    moods: ['leve'],
    marks: { [film]: { swap: false, ratings: { iara: 7 } } },
  }
  const edit = (person: string, fields: object) =>
    call('sessao-editar', { person, ...fields })
  expect((await edit('iara', change)).status).toBe(400)
  expect(
    (
      await edit('bruno', {
        ...change,
        marks: { [film]: { swap: true, ratings: { teo: 7 } } },
      })
    ).status,
  ).toBe(400)
  expect(await (await edit('bruno', change)).json()).toEqual({ ok: true })
  const reopened = await read({ session })
  expect(reopened.request).toContain('leve')
  expect(reopened.cards.map((c) => c.id)).not.toContain(film)
  expect(reopened.editor).toBeUndefined()
  expect(reopened.cards.every((c) => !c.seen && !c.predicted)).toBe(true)
})

test('Editar pedido keeps the Casa roster and existing criteria while applying the guide and words (#2359)', async () => {
  const { call, read } = await casaSessions(useFixture())
  const attendees = ['bruno', 'iara']
  const { session } = (await (
    await call('sessao', { attendees, guide: { duracao: ['150'] } })
  ).json()) as { session: string }
  const profile = { session, person: 'bruno' }
  const before = await read(profile)
  const change = {
    ...profile,
    version: before.editor!.version,
    request: 'algo leve',
    guide: { quantos: ['1'] },
  }
  expect(
    (await call('sessao-editar', { ...change, guide: { presentes: ['teo'] } }))
      .status,
  ).toBe(400)
  expect((await call('sessao-editar', change)).status).toBe(200)
  const after = await read(profile)
  expect(after.members.map((m) => m.person)).toEqual(attendees)
  expect(after.request).toContain('leve')
  expect(after.request).toContain('2h30')
  expect(after.cards).toHaveLength(1)
  expect((await call('sessao-editar', change)).status).toBe(400)
})

/** Editar o pedido as the app opens it (#2980): the current request as its
 * draft, and Salvar, which sends them all. */
async function requestEditor(fixture: Fixture, asked: object) {
  const casa = await casaSessions(fixture)
  const { call, engine, read } = casa
  const opened = await call('sessao', {
    attendees: ['bruno', 'iara'],
    ...asked,
  })
  const { session } = (await opened.json()) as { session: string }
  const profile = { session, person: 'bruno' }
  const open = async () => {
    const form = (await (
      await call('sessao-editar', { ...profile, form: true })
    ).json()) as AskedRequest
    return { form, draft: draftOf(form) }
  }
  const save = async (
    { form }: Awaited<ReturnType<typeof open>>,
    asked: AskDraft,
    words = form.words,
  ) =>
    (
      await call('sessao-editar', {
        ...profile,
        version: form.version,
        whole: true,
        guide: guideFields(asked),
        ...(words && { request: words }),
      })
    ).json() as Promise<object>
  const draft = async () => {
    const now = await engine.run(sessionRequestEditDraft(session))
    if (now.exitCode !== 0) throw new Error('draft')
    // The size of a list that came short is how many films it has.
    const { count: _count, ...request } = now.output
    return request
  }
  return { ...casa, call, read, profile, open, save, draft }
}

test('Editar o pedido opened and saved with no change keeps every value (#2980)', async () => {
  const { open, save, draft } = await requestEditor(useFixture(), {
    request: 'algo leve',
    guide: {
      climas: ['leve', 'pra rir'],
      'so-climas': ['leve'],
      'sem-climas': ['tenso'],
      parecido: ['tt9000101'],
      duracao: ['155'],
      'duracao-min': ['30'],
      crianca: ['12'],
      'sem-lento': ['sim'],
      'sem-tristeza': ['sim'],
      'sem-violencia': ['sim'],
      gatilhos: ['morte de animal'],
      'sem-ja-visto-campo': ['sim'],
      serie: ['todos'],
      desde: ['1950'],
      ate: ['2025'],
      'votos-minimos': ['1500'],
      'nota-minima': ['7.5'],
      classificacao: ['14'],
      'so-o-que-temos': ['sim'],
      servico: ['8', '119'],
      streaming: ['8'],
      oferta: ['assinatura', 'aluguel'],
      genero: ['Comedy'],
      'sem-genero': ['Horror'],
      'sem-decada': ['1960'],
      'sem-pais': ['Q155'],
      com: ['Q9000001'],
      'sem-com': ['Q9000002'],
      'painel-era': ['2'],
      'painel-discovery': ['4'],
    },
  })
  const before = await draft()
  expect(before).toMatchObject({
    moods: ['leve', 'pra rir'],
    onlyMoods: ['leve'],
    noMoods: ['tenso'],
    similar: ['tt9000101'],
    maxDuration: 155,
    minDuration: 30,
    child: 12,
    unseen: false,
    seriesOrder: 'all',
    minVotes: 1500,
    minRating: 7.5,
    withPeople: ['Q9000001'],
    onlyOurs: { services: [8, 119] },
    panel: { era: 2, discovery: 4 },
    filters: {
      maxAgeRating: '14',
      offerTypes: ['subscription', 'rent'],
      include: { genres: ['Comedy'], services: [8] },
    },
  })
  const opened = await open()
  // Named, not coded: the film and the people the guide does not list.
  const names = new Map(opened.draft.found.map((o) => [o.value, o.label]))
  expect(names.get('tt9000101')).not.toMatch(/^tt/u)
  expect(names.get('Q9000001')).not.toMatch(/^Q/u)
  expect(await save(opened, opened.draft)).toEqual({ ok: true })
  expect(await draft()).toEqual(before)
})

test('Editar o pedido opens with the cover of the film it is like (#3759)', async () => {
  const fixture = useFixture()
  const { open } = await requestEditor(
    {
      ...fixture,
      vars: {
        ...fixture.vars,
        FILMES_TMDB_CHAVE: 'x',
        FILMES_GRAVACOES: RECORDINGS,
      },
    },
    { guide: { parecido: ['tt9000104'] } },
  )
  const { draft } = await open()
  const [pick] = similarOf(draft)
  expect(pick).toMatchObject({ id: 'tt9000104', label: 'As Horas Lentas' })
  expect(pick?.poster).toContain('/hOrAsLeNtAs9104.jpg')
})

test('Editar o pedido takes off what the screen no longer holds, reads new words, and says a refusal by its field (#2980)', async () => {
  const { open, save, draft, call, profile } = await requestEditor(
    useFixture(),
    { request: 'algo leve', guide: { duracao: ['150'], quantos: ['3'] } },
  )
  const first = await open()
  expect(first.form.words).toBe('algo leve')
  expect(first.draft.filters.climas).toBe('leve')
  // The words stay and are not read again: the Clima she took off is off.
  const { climas: _, ...others } = first.draft.filters
  expect(
    await save(first, {
      ...first.draft,
      filters: { ...others, duracao: '120' },
    }),
  ).toEqual({ ok: true })
  expect(await draft()).toMatchObject({
    request: 'algo leve',
    moods: [],
    maxDuration: 120,
  })
  const second = await open()
  expect(await save(second, second.draft, 'algo tenso')).toEqual({ ok: true })
  const after = await draft()
  expect(after).toMatchObject({ moods: ['tenso'], maxDuration: 120 })
  const third = await open()
  const years = { ...third.draft.filters, desde: '99' }
  expect(await save(third, { ...third.draft, filters: years })).toEqual({
    error: 'anos',
  })
  expect(await draft()).toEqual(after)
  // Only the Dono who may edit reads it.
  expect(
    (await call('sessao-editar', { ...profile, person: 'iara', form: true }))
      .status,
  ).toBe(400)
})

test('the tiles of Parecido com say no Nota and nobody, and only for who the device has (#3192)', async () => {
  const { call } = await casaSessions(useFixture())
  const seeds = async (asked: object) => {
    const response = await call('sessao', { seeds: asked })
    return {
      status: response.status,
      body: (await response.json()) as SeedTiles,
    }
  }
  const pair = await seeds({ attendees: ['bruno', 'iara'] })
  expect(pair.status).toBe(200)
  expect(pair.body.tiles.length).toBeGreaterThan(0)
  for (const tile of pair.body.tiles)
    expect(Object.keys(tile).toSorted()).toEqual([
      'id',
      'newToThem',
      'poster',
      'title',
      'year',
    ])
  expect((await seeds({ attendees: ['iara'] })).status).toBe(200)
  const shown = pair.body.tiles.map((tile) => tile.id)
  const film = shown[0]!
  const like = await seeds({ attendees: ['bruno', 'iara'], film, shown })
  expect(like.status).toBe(200)
  expect(like.body.tiles.filter((tile) => shown.includes(tile.id))).toEqual([])
  // Vera is no one of this Casa.
  for (const refused of [
    { attendees: ['bruno', 'vera'] },
    { attendees: [] },
    { attendees: 'bruno' },
    { attendees: ['bruno'], shown: [1] },
  ])
    expect((await seeds(refused)).status).toBe(400)
})

test('a profile the device has not unlocked brings no tiles (#3192)', async () => {
  const { api, partial, complete } = await protectedPair(useFixture())
  const body = { seeds: { attendees: ['iara'] } }
  expect((await api('sessao', partial, body)).status).toBe(400)
  const open = await api('sessao', await complete('0456'), body)
  expect(open.status).toBe(200)
})

test("a fresh group uses the chooser's title names only for an attendee (#4229)", async () => {
  const fixture = useFixture()
  using db = new DatabaseSync(fixture.database)
  db.exec(`UPDATE filmes SET titulo_br = 'Brasil ' || id,
    titulo_en = 'English ' || id, titulo_original = 'Original ' || id`)
  const { engine, call } = await casaSessions(fixture)
  for (const [person, titleNames] of [
    ['bruno', { main: 'brazilian', second: 'original' }],
    ['iara', { main: 'english', second: 'none' }],
    ['teo', { main: 'original', second: 'none' }],
  ] as const) {
    const saved = await engine.run(titleNamesSet({ person, titleNames }), {
      owner: person,
    })
    expect(saved.exitCode).toBe(0)
  }
  const row = async (extra: object) => {
    const result = await call('sessao', {
      attendees: ['bruno', 'iara'],
      ...extra,
    })
    expect(result.status).toBe(200)
    const { films } = (await result.json()) as {
      films: { id: string; title: string; secondTitle?: string }[]
    }
    expect(films.length).toBeGreaterThan(0)
    return films
  }
  for (const extra of [
    { chooser: 'iara' },
    { chooser: 'iara', person: 'bruno' },
  ]) {
    for (const film of await row(extra)) {
      expect(film.title).toBe('English ' + film.id)
      expect(film).not.toHaveProperty('secondTitle')
    }
  }
  for (const extra of [
    {},
    { chooser: 'teo' },
    { chooser: 3, person: 'iara' },
  ]) {
    for (const film of await row(extra)) {
      expect(film.title).toBe('Brasil ' + film.id)
      expect(film.secondTitle).toBe('Original ' + film.id)
    }
  }
})

test("a group's row says the chooser's list, and only for one of the group (#2841)", async () => {
  const { engine, call } = await casaSessions(useFixture())
  const attendees = ['bruno', 'iara']
  const open = async (extra: object) =>
    (
      (await (await call('sessao', { attendees, ...extra })).json()) as {
        films: { id: string; watchlist?: string }[]
      }
    ).films
  const film = (await open({}))[0]!.id
  const added = watchlistAdd({ person: 'iara', film })
  expect((await engine.run(added, { owner: 'iara' })).exitCode).toBe(0)
  const lists = async (extra: object) =>
    new Set((await open(extra)).map((card) => card.watchlist))
  expect(await lists({ chooser: 'iara' })).toContain('filmes')
  for (const extra of [{}, { chooser: 'bruno' }, { chooser: 'teo' }])
    expect(await lists(extra)).toEqual(new Set([undefined]))
})

test("Início on the TV: the Casa's last Sessão and Refazer, and none of outside the Casa (#2944)", async () => {
  const { call, engine } = await casaSessions(useFixture())
  const home = async (person: string) =>
    (await (await call('sessoes', { home: person })).json()) as HomeSessions
  const opened = await call('sessao', {
    attendees: ['bruno', 'iara'],
    guide: { duracao: ['120'] },
  })
  const { session } = (await opened.json()) as { session: string }
  const elsewhere = await engine.run(
    recommendSession({ attendees: ['bruno', 'teo'] }),
    { owner: 'bruno' },
  )
  if (elsewhere.exitCode !== 0) throw new Error('ask')
  expect(await home('bruno')).toMatchObject({
    tonight: { id: session, people: ['Bruno', 'Iara'] },
    last: null,
    waiting: 0,
  })
  const again = await call('sessao', { repeat: session })
  expect(again.status).toBe(200)
  expect(await again.json()).toMatchObject({ session: expect.any(String) })
  expect(
    (await call('sessao', { repeat: elsewhere.output.session.id })).status,
  ).toBe(400)
})

test('the app asks for an anime by the guide or in words, and Editar o pedido keeps it (#3190)', async () => {
  const fixture = useFixture()
  makeAnime(fixture, 'tt9050702', 'tt9000101')
  const seen = { 'sem-ja-visto-campo': ['sim'] }
  const { call, read, profile, open, save, draft } = await requestEditor(
    fixture,
    { guide: { tipo: ['anime'], anime: ['filme'], ...seen } },
  )
  const cards = async (session: string) =>
    (await read({ ...profile, session })).cards.map((card) => card.id)
  expect(await cards(profile.session)).toEqual(['tt9000101'])

  const opened = await open()
  expect(opened.form.fields).toMatchObject({
    tipo: ['anime'],
    anime: ['filme'],
  })
  expect(await save(opened, opened.draft)).toEqual({ ok: true })
  expect(await draft()).toMatchObject({ anime: true })
  expect(await cards(profile.session)).toEqual(['tt9000101'])

  const { session } = (await (
    await call('sessao', {
      attendees: ['bruno', 'iara'],
      request: 'um anime',
      guide: seen,
    })
  ).json()) as { session: string }
  expect(await cards(session)).toEqual(['tt9050702'])
  const cartaz = await read({ session })
  expect(cartaz.request).toContain('só anime')
  expect(cartaz.anime).toBe(true)
})
