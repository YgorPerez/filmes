// The forms the anime release (#4182) stores, which a site rolled back to the version before it reads too (#5081): a
// change of one of them breaks that rollback. `tests/fixture/anime-release/` is what the release's own code wrote over the
// fixture: Teo's five services, his marks and settings, Vera's ordinary
// Trakt sync and her imports, and a comment on an episode.

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  audioProfile,
  audioProfileSet,
  commentEdit,
  filmPage,
  markEpisodes,
  markHouseholdEpisodes,
  progress,
  pushSubscriptions,
  rebuild,
  recommendSession,
  recordFeedback,
  reloadData,
  setPushKinds,
  subscribePush,
  unmarkEpisodes,
  unmarkHouseholdEpisodes,
} from '../../src/index.ts'
import { sendTraktDue } from '../../src/episodes/trakt-due.ts'
import { ROOT, type Fixture, useFixture } from '../fixture.ts'
import { asBruno, casa, signUp } from '../households/support.ts'
import { plays, useTrakt } from '../imports/trakt-support.ts'

const RELEASE = join(ROOT, 'tests/fixture/anime-release')
const SHOW = 'tt9050701'
const TEO = 'episodes/teo.md'

const written = readdirSync(RELEASE, { recursive: true, encoding: 'utf8' })
  .map((path) => join(RELEASE, path))
  .filter((path) => statSync(path).isFile())
  .map((path) => [relative(RELEASE, path), readFileSync(path)] as const)

/** The fixture with the release's documents, loaded as the site loads them. */
const load = async (fixture: Fixture) => {
  for (const [path, body] of written) fixture.docs.write(path, body)
  await fixture.ok(reloadData)
  const line = (episode: string) =>
    fixture.docs
      .read(TEO)
      .split('\n')
      .find((one) => one.includes(`(${episode})`))
  /** What counts as watched for her; her history lists what she only rated too. */
  const watched = async (person = 'teo') =>
    (await fixture.ok(filmPage({ id: SHOW, viewer: person }))).viewer?.progress
      ?.watched ?? []
  const same = (except: readonly string[] = []) => {
    for (const [path, body] of written)
      if (!except.includes(path))
        expect([path, fixture.docs.read(path)]).toEqual([path, body.toString()])
  }
  return { fixture, line, watched, same }
}

test('every document of the release loads and no reload or rebuild changes one', async () => {
  const { fixture, watched, same } = await load(useFixture())
  await fixture.ok(rebuild)
  same()
  // T1E1 and T2E2 have a Nota and no watch.
  expect(await watched()).toEqual(['tt9050712', 'tt9050713', 'tt9050715'])
  expect(await watched('vera')).toEqual(['tt9050711'])
  const { shows } = await fixture.ok(progress({ person: 'vera' }))
  expect(shows.find(({ show }) => show === SHOW)?.next.code).toBe('T1E2')
})

test('a mark leaves every other line as it was, and undoing it gives the file back', async () => {
  const { fixture, line, same } = await load(useFixture())
  const mark = (episode: string, rating?: number) =>
    fixture.ok(
      markEpisodes({
        person: 'teo',
        show: SHOW,
        episodes: [episode],
        date: '2026-11-19',
        ...(rating !== undefined && { rating }),
      }),
    )
  const undo = (episode: string) =>
    fixture.ok(unmarkEpisodes({ person: 'teo', episodes: [episode] }))

  await mark('tt9050717')
  expect(line('tt9050717')).toMatch(/\(tt9050717\)$/u)
  await undo('tt9050717')
  same()

  // One she only rated: watched now, with the Nota it had.
  await mark('tt9050711')
  expect(line('tt9050711')).toBe(
    '- 2026-11-19 · conversa com o Dono · Vila Serena (tt9050701) · T1E1 Chegada (tt9050711) · nota 7 · nota de simkl',
  )
  await undo('tt9050711')
  expect(line('tt9050711')).toContain(' · só nota · nota 7 · nota de simkl')
  // Undone, a mark that gave a Nota puts the account's back.
  await undo('tt9050713')
  expect(line('tt9050713')).toMatch(/ · só nota · nota 5 · nota de simkl$/u)
  // Undone, one she had not rated before leaves.
  await undo('tt9050715')
  expect(line('tt9050715')).toBeUndefined()

  // A Nota given here is hers, over the account's.
  await mark('tt9050712', 4)
  expect(line('tt9050712')).toMatch(
    / · nota 4 · avaliado em 2026-11-19 · substituiu 6 de simkl · nota de finder$/u,
  )
})

test('the Casa and a Sessão mark what she only rated, and taking it back leaves the Nota', async () => {
  const { fixture, line, watched, same } = await load(useFixture())
  const before = await watched()
  const { marked } = await asBruno(
    fixture,
    markHouseholdEpisodes({ ...casa, show: SHOW, upTo: 'tt9050714' }),
  )
  expect(line('tt9050711')).toMatch(
    / · pela Casa casa-do-bruno · .* · sem data · nota 7 · nota de simkl$/u,
  )
  expect(await watched()).toHaveLength(before.length + 2)
  await asBruno(
    fixture,
    unmarkHouseholdEpisodes({
      ...casa,
      show: SHOW,
      episodes: marked.map(({ episode }) => episode),
    }),
  )
  expect(line('tt9050711')).toMatch(/ · só nota · nota 7 · nota de simkl$/u)
  expect(await watched()).toEqual(before)

  const attendees = ['bruno', 'teo']
  const { session } = await fixture.ok(
    recommendSession({ attendees, count: 2, kind: 'show' }),
  )
  const night = (upTo: string, correct = false) =>
    asBruno(
      fixture,
      recordFeedback({
        session: session.id,
        film: SHOW,
        upTo,
        ...(correct && { correct, attendees }),
      }),
    )
  await night('tt9050714')
  expect(line('tt9050714')).toMatch(/\(tt9050714\) · nota 9 · nota de simkl$/u)
  await night('tt9050711', true)
  expect(line('tt9050714')).toMatch(/ · só nota · nota 9 · nota de simkl$/u)
  expect(await watched()).toEqual(
    expect.arrayContaining([...before, 'tt9050711']),
  )
  same([TEO, 'episodes/bruno.md'])
})

test('Trakt is sent the owed Nota of an episode she only rated, never a watch', async () => {
  const { fixture, run, sent } = useTrakt({})
  await load(fixture)
  const due = 'trakt-due/teo.json'
  fixture.docs.write(due, '{"history":["tt9050711"],"ratings":["tt9050711"]}\n')
  await run(sendTraktDue)
  expect(sent.map(({ path }) => path)).toEqual(['/sync/ratings'])
  expect(fixture.docs.exists(due)).toBe(false)
})

test('a Nota given on a plain line says its day, in a form the version before reads', async () => {
  const fixture = useFixture()
  const mark = (rating?: number) =>
    fixture.ok(
      markEpisodes({
        person: 'bruno',
        show: SHOW,
        episodes: ['tt9050713'],
        ...(rating !== undefined && { rating }),
      }),
    )
  await mark(6)
  await mark(9)
  const [line] = fixture.docs
    .read('episodes/bruno.md')
    .split('\n')
    .filter((one) => one.includes('(tt9050713)'))
  expect(line).toMatch(
    /\(tt9050713\) · sem data · nota 9 · avaliado em 2026-11-20$/u,
  )
})

test('a Trakt that lost what its last read had changes no document', async () => {
  const trakt = useTrakt({
    'history/movies': plays(1),
  })
  const { watched, same } = await load(trakt.fixture)
  const before = await watched()
  const { done } = await trakt.read()
  expect(done).toMatchObject({
    output: { error: { reason: 'trakt_stopped' } },
  })
  same()
  expect(await watched()).toEqual(before)
})

test('what she chose in the release outlives a save here', async () => {
  const { fixture } = await load(useFixture())
  const { profile } = await fixture.ok(audioProfile({ person: 'teo' }))
  await fixture.ok(
    audioProfileSet({
      person: 'teo',
      profile: { ...profile, theme: 'dark' },
    }),
  )
  const person = fixture.docs.read('people/teo.md')
  for (const kept of [
    'title_names: {main: original, second: english}',
    'anime_audio: dubbed',
    'anime_voices: {tt9050701: ja}',
    'skip_filler: [tt9050701]',
    'hide_spoilers: true',
    'theme: dark',
  ])
    expect(person).toContain(kept)
})

test('a browser keeps its time zone and its refusal of the episode Aviso', async () => {
  const { fixture } = await load(useFixture())
  const [browser] = await fixture.ok(pushSubscriptions('teo'))
  const entry = () => {
    const [one] = JSON.parse(fixture.docs.read('push/teo.json')) as {
      kinds?: string[]
      offered?: string[]
    }[]
    return one
  }
  // Neither the page's own renewal nor a change of a kind known here.
  await fixture.ok(
    subscribePush('teo', {
      endpoint: browser!.endpoint,
      keys: browser!.keys,
      device: browser!.device,
    }),
  )
  await fixture.ok(setPushKinds('teo', browser!.endpoint, ['reminder']))
  expect(entry()).toMatchObject({
    timeZone: 'America/Manaus',
    kinds: ['reminder'],
  })
  expect(entry()?.offered).toContain('episode')
  // She takes every kind of here, and the page sends back what it was given.
  await fixture.ok(
    setPushKinds('teo', browser!.endpoint, browser!.kinds as string[]),
  )
  expect(entry()?.kinds).not.toContain('episode')
})

test('a page that renews without a time zone leaves the one kept', async () => {
  const { fixture } = await load(useFixture())
  const [browser] = await fixture.ok(pushSubscriptions('teo'))
  const { endpoint, keys, device, timeZone } = browser!
  await fixture.ok(subscribePush('teo', { endpoint, keys, device }))
  const [after] = await fixture.ok(pushSubscriptions('teo'))
  expect(after?.timeZone).toBe(timeZone)
})

test('an edited comment on an episode keeps its spoiler mark', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await load(fixture)
  await fixture.ok(
    commentEdit({ id: '2026-11-20-1', text: 'Que volta!' }),
    {},
    ana,
  )
  expect(
    fixture.docs.read('comments/episode/tt9050701.1.1/2026-11-20-1.md'),
  ).toContain('spoiler: true')
})

test('a broken ending is still reported', async () => {
  const fixture = useFixture()
  fixture.docs.write(
    TEO,
    '## Episódios vistos\n\n- 2026-11-20 · conversa com o Dono · Vila Serena (tt9050701) · T1E1 Chegada (tt9050711) · só no\n',
  )
  expect(await fixture.run(reloadData)).toMatchObject({
    output: { error: { code: 'invalid_data' } },
  })
})
