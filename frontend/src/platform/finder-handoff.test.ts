import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  addHouseholdMember,
  createHousehold,
  readSession,
  removeHouseholdMember,
  setHouseholdLogin,
  setHouseholdOpenSubtitles,
  signIn,
  yamlToJson,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  tvCasa,
  tvOrigin,
  tvOwner,
  tvPairingSetup,
  setFinderPin,
  casaBrowser,
  credentials,
  sources,
  direct,
} from '../../test/finder'
import { forgetSubtitles, subtitleFile } from '../../server/subtitles'
import { serveHouseholdLogin, serveTv, tvRequest } from './households'

const film = { household: tvCasa, film: 'tt9000102' }
const place = {
  film: film.film,
  audio: 'de',
  position: 754_000,
  paused: true,
  subtitles: null,
}
const episode = {
  household: tvCasa,
  film: 'tt9050701',
  season: 1,
  episode: 2,
  episodeId: 'tt9050712',
  audio: 'de',
  position: 1_200_500,
  paused: false,
  subtitles: 'pt-BR',
}

/** A browser signed in as [owner] and the Finder app paired with the Casa, on one clock. */
async function handoff(fixture: Fixture) {
  const setup = tvPairingSetup(fixture)
  const { deviceToken } = await setup.pair()
  const issue = async (data: object, owner = tvOwner) => {
    const answer = await tvRequest(
      new Request(tvOrigin + '/api/tv/continuar', {
        method: 'POST',
        headers: { origin: tvOrigin },
        body: JSON.stringify(data),
      }),
      'continuar',
      setup.engine,
      setup.pairing,
      tvOrigin,
      owner,
    )
    return {
      status: answer.status,
      body: (await answer.json()) as { handoff: string; expiresAt: string },
    }
  }
  const take = (body: object, token = deviceToken) =>
    setup.api('retomar', token, body)
  return { ...setup, deviceToken, issue, take }
}

test('Continuar no app: the paired Finder takes her place once, then never again', async () => {
  const { issue, take } = await handoff(useFixture())
  const issued = await issue({ ...film, ...place })
  expect(issued.status).toBe(200)
  expect(issued.body.handoff).toMatch(/^[\w-]{32}$/)
  const first = await take({ handoff: issued.body.handoff, person: 'bruno' })
  expect(first.status).toBe(200)
  expect(await first.json()).toEqual(place)
  const replay = await take({ handoff: issued.body.handoff, person: 'bruno' })
  expect(replay.status).toBe(404)
  expect(await replay.json()).toEqual({ error: 'expired' })
})

test('Continuar no app: an Episode keeps its audio, position, play state and subtitles', async () => {
  const { issue, take } = await handoff(useFixture())
  const { body } = await issue(episode)
  const taken = await take({ handoff: body.handoff, person: 'bruno' })
  const { household: _, ...expected } = episode
  expect(await taken.json()).toEqual(expected)
})

test('Continuar no app: another profile or another Casa leaves it for the right one', async () => {
  const fixture = useFixture()
  const owner = { owner: tvOwner.person }
  const { household } = await fixture.ok(
    createHousehold({ name: 'Sala' }),
    undefined,
    owner,
  )
  const { issue, take } = await handoff(fixture)
  const elsewhere = await issue({ ...film, ...place, household })
  expect(elsewhere.status).toBe(200)
  const foreign = await take({
    handoff: elsewhere.body.handoff,
    person: 'bruno',
  })
  expect(foreign.status).toBe(403)
  expect(await foreign.json()).toEqual({ error: 'other_household' })
  const { body } = await issue({ ...film, ...place })
  const wrong = await take({ handoff: body.handoff, person: 'iara' })
  expect(wrong.status).toBe(403)
  expect(await wrong.json()).toEqual({
    error: 'other_profile',
    person: 'bruno',
  })
  expect((await take({ handoff: body.handoff, person: 'bruno' })).status).toBe(
    200,
  )
})

test('Continuar no app: a profile out of the Casa is refused without unpairing the device', async () => {
  const { issue, take, engine } = await handoff(useFixture())
  const bruno = { owner: 'bruno' }
  await engine.run(
    signIn({ sub: 'g-vera', email: 'vera@example.org', name: null }),
  )
  const member = { household: tvCasa, person: 'vera' }
  expect((await engine.run(addHouseholdMember(member), bruno)).exitCode).toBe(0)
  const vera = { ...tvOwner, person: 'vera', name: 'Vera' }
  const { body } = await issue({ ...film, ...place }, vera)
  expect(
    (await engine.run(removeHouseholdMember(member), bruno)).exitCode,
  ).toBe(0)
  const refused = await take({ handoff: body.handoff, person: 'vera' })
  expect(refused.status).toBe(403)
  expect(await refused.json()).toEqual({ error: 'revoked' })
  expect((await take({ handoff: body.handoff, person: 'bruno' })).status).toBe(
    403,
  )
})

test('Continuar no app: a locked profile asks for its PIN and keeps the continuation', async () => {
  const { issue, take, engine } = await handoff(useFixture())
  const { body } = await issue({ ...film, ...place })
  await setFinderPin(engine, 'bruno', '0123')
  const locked = await take({ handoff: body.handoff, person: 'bruno' })
  expect(locked.status).toBe(403)
  expect(await locked.json()).toEqual({ error: 'locked' })
})

test('Continuar no app: two simultaneous takes play it on one device only', async () => {
  const { issue, take } = await handoff(useFixture())
  const { body } = await issue({ ...film, ...place })
  const request = { handoff: body.handoff, person: 'bruno' }
  const answers = await Promise.all([take(request), take(request)])
  expect(answers.map((a) => a.status).sort((a, b) => a - b)).toEqual([200, 409])
  expect((await take(request)).status).toBe(404)
})

test('Continuar no app: 30 minutes after the tap it expires, and a new tap works', async () => {
  const { issue, take, advance } = await handoff(useFixture())
  const old = await issue({ ...film, ...place })
  expect(Date.parse(old.body.expiresAt)).toBe(30 * 60_000)
  advance(30 * 60_000 - 1)
  const still = await issue({ ...film, ...place })
  advance(1)
  const late = await take({ handoff: old.body.handoff, person: 'bruno' })
  expect(late.status).toBe(404)
  expect(await late.json()).toEqual({ error: 'expired' })
  const fresh = await take({ handoff: still.body.handoff, person: 'bruno' })
  expect(fresh.status).toBe(200)
})

test('Continuar no app: only her own Casa and a well-formed place are kept', async () => {
  const { issue, take } = await handoff(useFixture())
  const vera = { ...tvOwner, person: 'vera', name: 'Vera' }
  expect((await issue({ ...film, ...place }, vera)).status).not.toBe(200)
  for (const broken of [
    { position: -1 },
    { paused: 'yes' },
    { audio: 'https://media.example/a.mkv' },
    { subtitles: 42 },
    { season: 1 },
    { film: 'https://media.example/film.mp4' },
  ])
    expect((await issue({ ...film, ...place, ...broken })).status).toBe(400)
  expect((await issue({ ...episode, episodeId: 'tt9999999' })).status).toBe(400)
  expect((await take({ handoff: '../x', person: 'bruno' })).status).toBe(400)
  expect(
    (await take({ handoff: 'a'.repeat(32), person: 'bruno' })).status,
  ).toBe(404)
})

test('Continuar no app: the device must be paired to take one', async () => {
  const { issue, take } = await handoff(useFixture())
  const { body } = await issue({ ...film, ...place })
  const anonymous = await take(
    { handoff: body.handoff, person: 'bruno' },
    'casa-do-bruno.' + 'x'.repeat(43),
  )
  expect(anonymous.status).toBe(401)
})

test('Continuar no app: a Casa browser hands over the profile it is playing for', async () => {
  const { engine, deviceToken } = await handoff(useFixture())
  const { casa, playing } = await casaBrowser(engine)
  sources({ ...direct, film: film.film })
  expect((await casa('continuar', { ...playing, ...place })).status).toBe(400)
  expect((await casa('resolver', playing)).status).toBe(200)
  const issued = await casa('continuar', { ...playing, ...place })
  expect(issued.status).toBe(200)
  const { handoff: id } = (await issued.json()) as { handoff: string }
  const taken = await serveTv(
    new Request(tvOrigin + '/api/tv/retomar', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + deviceToken },
      body: JSON.stringify({ handoff: id, person: 'bruno' }),
    }),
    'retomar',
  )
  expect(taken.status).toBe(200)
  expect(await taken.json()).toEqual(place)
})

test('the list a Casa browser asks for before the tap leaves what plays there alone (#3241)', async () => {
  const { engine } = await handoff(useFixture())
  const { casa, playing } = await casaBrowser(engine)
  sources({ ...direct, film: film.film }, { ...direct, film: 'tt9000102' })
  // Nothing plays yet, and a list starts nothing.
  expect((await casa('resolver', { ...playing, list: true })).status).toBe(200)
  expect((await casa('continuar', { ...playing, ...place })).status).toBe(400)
  expect((await casa('resolver', playing)).status).toBe(200)
  const other = { ...playing, film: 'tt9000102', list: true }
  expect((await casa('resolver', other)).status).toBe(200)
  expect((await casa('continuar', { ...playing, ...place })).status).toBe(200)
})

test('only a play in a Casa browser says Hoje é este, never the list its page asks for early (#3359)', async () => {
  const { engine } = await handoff(useFixture())
  const { casa, together } = await casaBrowser(engine)
  const session = await together()
  const read = async () => {
    const shown = await engine.run(readSession(session))
    if (shown.exitCode !== 0) throw new Error('unread')
    return yamlToJson(shown.output.frontmatter) as {
      recommendation: { id: string }[]
      tonight?: { film: string }
    }
  }
  const chosen = (await read()).recommendation[0]!.id
  sources({ ...direct, film: chosen })
  const asked = {
    household: tvCasa,
    film: chosen,
    session,
    attendees: ['bruno', 'iara'],
  }
  for (const early of [{ list: true }, { refresh: true }])
    expect((await casa('resolver', { ...asked, ...early })).status).toBe(200)
  expect((await read()).tonight).toBeUndefined()
  expect((await casa('resolver', asked)).status).toBe(200)
  expect((await read()).tonight).toMatchObject({ film: chosen })
})

test("a Casa browser downloads from OpenSubtitles.com on the Casa's own account, never on the anonymous quota (#2674)", async () => {
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', 'fake-app-key')
  const { engine } = tvPairingSetup(useFixture())
  const { casa, playing } = await casaBrowser(engine)
  sources({ ...direct, film: film.film })
  expect((await casa('resolver', playing)).status).toBe(200)
  const account = setHouseholdOpenSubtitles({
    household: tvCasa,
    username: 'casa-do-bruno',
    password: 'fake-password',
  })
  expect((await engine.run(account, { owner: 'bruno' })).exitCode).toBe(0)

  forgetSubtitles()
  const paidBy: (string | null)[] = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (input.includes('v3.strem.io')) return Response.json({ subtitles: [] })
    if (input.endsWith('/login')) return Response.json({ token: 'casa-token' })
    if (input.endsWith('/download')) {
      paidBy.push(new Headers(init?.headers).get('authorization'))
      return Response.json({ link: 'https://files.test/1' })
    }
    if (input.includes('/subtitles?'))
      return Response.json({
        data: [{ attributes: { language: 'pt-br', files: [{ file_id: 1 }] } }],
      })
    return new Response('1\n00:00:01,000 --> 00:00:02,000\nOi\n')
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    forgetSubtitles()
  })
  const listed = await casa('legendas', { ...playing, language: 'pt-BR' })
  expect(listed.status).toBe(200)
  const { subtitles } = (await listed.json()) as { subtitles: { id: string }[] }
  expect(await subtitleFile(subtitles[0]!.id)).toMatch(/^WEBVTT/)
  expect(paidBy).toEqual(['Bearer casa-token'])
})

test('a position refused because the Casa took the browser out says so, and one whose session a restart forgot does not (#3373)', async () => {
  const { engine } = tvPairingSetup(useFixture())
  const { casa, playing } = await casaBrowser(engine)
  sources({ ...direct, film: film.film })
  expect((await casa('resolver', playing)).status).toBe(200)
  const save = { ...playing, position: 15000, revisions: [0] }
  expect((await casa('posicao', save)).status).toBe(200)

  const { identifier } = credentials
  const login = setHouseholdLogin(tvCasa, identifier, 'outra senha de teste')
  expect((await engine.run(login, { owner: 'bruno' })).exitCode).toBe(0)
  const left = await casa('posicao', { ...save, revisions: [1] })
  expect(left.status).toBe(401)
  expect(await left.json()).toEqual({ error: 'left' })

  const forgotten = await serveHouseholdLogin(
    new Request(tvOrigin + '/api/casa/posicao', {
      method: 'POST',
      headers: { origin: tvOrigin, cookie: 'finder_casa=forgotten' },
      body: JSON.stringify(save),
    }),
    'posicao',
  )
  expect(forgotten.status).toBe(401)
  expect(await forgotten.json()).toEqual({ error: 'unauthorized' })
})
