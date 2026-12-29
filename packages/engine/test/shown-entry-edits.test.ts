// What an edit, an undo or an import does to a mark she has under the other id of a work the IMDb lists twice (#3377):
// the documents keep the ids, the days and the Notas they were written with.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  type RecommendSessionRequest,
  type SessionRecommendation,
  block,
  comment,
  commentEdit,
  commentRemove,
  correctEpisode,
  episodeHistory,
  exportMyData,
  favoritedBy,
  favoritesSet,
  feedbackEpisodes,
  importLetterboxd,
  importTrakt,
  listCreate,
  listEdit,
  listGet,
  markEpisodes,
  personEdit,
  personRatingOf,
  personSeen,
  personVeto,
  personView,
  publicComments,
  recommend,
  recommendSession,
  recordFeedback,
  reloadData,
  restoreMyData,
  unblock,
  watchedMark,
} from '../src/index.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'
import { signUp } from './households/support.ts'
import { zipOf } from './imports/zip.ts'
import {
  CHAPTERS,
  ORIGINAL,
  PARTS,
  RELEASE,
  addReleases,
  pairTitles,
} from './releases.ts'

/** Her episode history, one line per mark. */
const lines = (f: Fixture, person: string) =>
  f.docs
    .read(`episodes/${person}.md`)
    .split('\n')
    .filter((line) => line.startsWith('- '))

const writeLines = (f: Fixture, person: string, marks: readonly string[]) =>
  f.docs.write(
    `episodes/${person}.md`,
    `## Episódios vistos\n\n${marks.map((mark) => `- ${mark}\n`).join('')}`,
  )

const PART_1 = `Vila Serena (${RELEASE}) · T1E1 Parte 1 (${PARTS[0]})`
const CHAPTER_1 = `Vila Serena (${ORIGINAL}) · T1E1 Chegada (${CHAPTERS[0]})`

describe('the episodes she watched in the other release', () => {
  test('telling a Sessão goes on from them, and marks none of them again', async () => {
    const f = addReleases(useFixture())
    await f.ok(
      markEpisodes({
        person: 'teo',
        show: RELEASE,
        episodes: PARTS.slice(0, 2),
        date: '2025-03-01',
      }),
    )
    const before = lines(f, 'teo')
    const { session } = await f.ok(
      recommendSession({ attendees: ['teo'], kind: 'show' }),
    )
    const { shows } = await f.ok(
      feedbackEpisodes({ session: session.id, shows: [ORIGINAL] }),
    )
    expect(shows[ORIGINAL]?.start).toBe(CHAPTERS[2])
    await f.ok(
      recordFeedback({
        session: session.id,
        film: ORIGINAL,
        upTo: CHAPTERS[2]!,
      }),
    )
    const after = lines(f, 'teo')
    expect(after.slice(0, 2)).toEqual(before)
    expect(after).toHaveLength(3)
    expect(after[2]).toContain(CHAPTERS[2])
  })
  test('Tirar takes out her own mark, and leaves the one an import brought under the other id', async () => {
    const f = addReleases(useFixture())
    const imported = `2025-03-01 · TV Time de Teo · ${PART_1}`
    writeLines(f, 'teo', [
      imported,
      `2026-11-10 · conversa com o Dono · ${CHAPTER_1}`,
    ])
    await f.ok(correctEpisode({ person: 'teo', episode: CHAPTERS[0]! }))
    expect(lines(f, 'teo')).toEqual([`- ${imported}`])
  })
})

describe('the Nota of an episode she has in both releases', () => {
  const PROTECTED = `2025-03-01 · TV Time de Teo · ${PART_1} · nota 6`
  const OWN = `2026-11-10 · conversa com o Dono · ${CHAPTER_1} · nota 7`
  const rate = (f: Fixture, show: string, episode: string, rating: number) =>
    f.ok(markEpisodes({ person: 'teo', show, episodes: [episode], rating }))
  const read = async (f: Fixture) => {
    return (await f.ok(episodeHistory('teo')))
      .flatMap((show) => show.seasons)
      .flatMap((season) => season.episodes)
      .map((episode) => episode.rating)
  }

  test('goes to the line of the id she rated', async () => {
    const f = addReleases(useFixture())
    writeLines(f, 'teo', [PROTECTED, OWN])
    await rate(f, ORIGINAL, CHAPTERS[0]!, 9)
    expect(lines(f, 'teo')).toEqual([
      `- ${PROTECTED}`,
      `- ${OWN.replace('nota 7', 'nota 9')} · avaliado em 2026-11-20`,
    ])
    expect(await read(f)).toEqual([9, 6])
  })

  test('goes to the newest line when no line has the id she rated', async () => {
    const f = addReleases(useFixture())
    const older = `2025-03-01 · TV Time de Teo · ${PART_1} · nota 6`
    writeLines(f, 'teo', [older])
    await rate(f, ORIGINAL, CHAPTERS[0]!, 9)
    expect(lines(f, 'teo')).toEqual([
      `- ${older.replace('nota 6', 'nota 9')} · avaliado em 2026-11-20`,
    ])
    expect(await read(f)).toEqual([9])
  })
})

describe('the Favoritos', () => {
  const set = (films: string[]) => favoritesSet({ person: 'vera', films })
  const saved = (f: Fixture, person = 'vera') =>
    JSON.parse(f.docs.read(`favorites/${person}.json`)) as string[]
  const TWO = [RELEASE, 'tt9000301', ORIGINAL, 'tt9000101']

  test('two ids of a work take one of the four places, and a save keeps each id where it was', async () => {
    const f = addReleases(useFixture())
    f.docs.write('favorites/vera.json', JSON.stringify(TWO))
    const shown = [ORIGINAL, 'tt9000301', 'tt9000101']
    await f.ok(set(shown))
    expect(saved(f)).toEqual(TWO)
    const { favorites } = await f.ok(set([...shown, 'tt9000201']))
    expect(favorites.map((film) => film.film)).toEqual([...shown, 'tt9000201'])
    expect(saved(f)).toEqual([...TWO, 'tt9000201'])
  })

  test('a restore fills the place left, and brings no work she has under another id', async () => {
    const f = addReleases(useFixture())
    const { account, owner } = await signUp(f, 'rita', 'Rita')
    f.docs.write(
      `favorites/${owner}.json`,
      JSON.stringify([ORIGINAL, 'tt9000101', 'tt9000201']),
    )
    const { content: zip } = await f.ok(exportMyData({ account }))
    f.docs.write(
      `favorites/${owner}.json`,
      JSON.stringify([RELEASE, 'tt9000301', 'tt9000101']),
    )
    const { added, kept } = await f.ok(restoreMyData({ account, zip }))
    expect([added.favorites, kept.favorites]).toEqual([1, 2])
    expect(saved(f, owner)).toEqual([
      RELEASE,
      'tt9000301',
      'tt9000101',
      'tt9000201',
    ])
    f.docs.write(`favorites/${owner}.json`, JSON.stringify(TWO))
    await f.ok(restoreMyData({ account, zip }))
    expect(saved(f, owner)).toEqual([...TWO, 'tt9000201'])
  })
})

describe('a Lista with both ids', () => {
  test.each(['public', 'private'] as const)(
    'a %s one shows the work once, and a save with no change keeps every item',
    async (visibility) => {
      const f = addReleases(useFixture())
      const as = <A, E>(effect: Parameters<typeof f.ok<A, E>>[0]) =>
        f.ok(effect, undefined, { owner: 'vera' })
      const { id } = await as(
        listCreate({
          title: 'Séries',
          visibility,
          items: [
            { film: RELEASE, note: 'a dublada' },
            { film: 'tt9000301' },
            { film: 'tt9000201', note: 'a original' },
            { film: 'tt9000101', note: 'primeiro' },
          ],
        }),
      )
      const path = `lists/vera/${id}.md`
      // The pair came after she added both.
      f.docs.write(path, f.docs.read(path).replaceAll('tt9000201', ORIGINAL))
      const before = f.docs.read(path)
      const { items: shown } = await as(listGet({ id, viewer: 'vera' }))
      expect(shown.map((item) => item.film)).toEqual([
        ORIGINAL,
        'tt9000301',
        'tt9000101',
      ])
      await as(
        listEdit({
          id,
          items: shown.map(({ film, note }) => ({
            film,
            ...(note !== null && { note }),
          })),
        }),
      )
      expect(f.docs.read(path)).toBe(before)
    },
  )
})

describe('a Veto on both ids', () => {
  const both = async (f: Fixture) => {
    addReleases(f)
    const veto = (target: string, text: string) =>
      f.ok(personVeto({ person: 'vera', text, target }))
    await veto(RELEASE, 'nem a dublada')
    await veto('tt9000201', 'nunca mais')
    f.docs.write(
      'people/vera.md',
      f.docs.read('people/vera.md').replaceAll('tt9000201', ORIGINAL),
    )
    await f.ok(reloadData)
    return f
  }
  const vetoes = async (f: Fixture) => (await f.ok(personView('vera'))).vetoes
  const edit = { person: 'vera', kind: 'veto' } as const

  test('is one, and an edit of its text is on both', async () => {
    const f = await both(useFixture())
    const [veto, ...others] = await vetoes(f)
    expect(others).toEqual([])
    for (const [n, id] of [veto!.factId, ORIGINAL, RELEASE].entries()) {
      const text = `nunca ${n}`
      await f.ok(personEdit({ ...edit, id, text }))
      expect((await vetoes(f)).map((v) => v.text)).toEqual([text])
      const file = f.docs.read('people/vera.md')
      expect(file.split(text)).toHaveLength(3)
      expect(file).toContain(RELEASE)
      expect(file).toContain(ORIGINAL)
    }
  })

  test('moves to another target as one', async () => {
    const f = await both(useFixture())
    await f.ok(personEdit({ ...edit, id: ORIGINAL, target: 'tt9000301' }))
    expect((await vetoes(f)).map((v) => v.target)).toEqual(['tt9000301'])
    expect(f.docs.read('people/vera.md')).not.toContain(RELEASE)
  })
})

describe('an old link', () => {
  test('to her mark on the hidden id opens the mark, and says whose Favorito it is', async () => {
    const f = addReleases(useFixture())
    const { owner } = await signUp(f, 'rita', 'Rita')
    await f.ok(personSeen({ person: owner, film: RELEASE, rating: '8/10' }))
    await f.ok(favoritesSet({ person: owner, films: [RELEASE] }))
    for (const film of [ORIGINAL, RELEASE]) {
      expect(
        await f.ok(watchedMark({ handle: owner, film, viewer: owner })),
      ).toMatchObject({ film: ORIGINAL, rating: 8 })
      expect(await f.ok(favoritedBy({ film, viewer: owner }))).toMatchObject({
        total: 1,
      })
    }
  })
})

describe('a Sessão open from before the pair, with the hidden id on its screen', () => {
  const open = async (f: Fixture) => {
    addReleases(f)
    const opened = await f.ok(
      recommendSession({ attendees: ['teo'], kind: 'show', count: 3 }),
    )
    const path = `sessions/${opened.session.id}.md`
    f.docs.write(path, f.docs.read(path).replaceAll(ORIGINAL, RELEASE))
    const position =
      opened.films.find((film) => film.id === ORIGINAL)?.position ?? 0
    expect(position).toBeGreaterThan(0)
    const redo = (more: Partial<RecommendSessionRequest>) =>
      f.ok(
        recommendSession({
          attendees: ['teo'],
          session: opened.session.id,
          ...more,
        }),
      )
    return { f, path, position, redo }
  }
  const gone = (out: SessionRecommendation) =>
    out.dropped?.filter((film) => film.id === ORIGINAL)

  test('kept, it is the entry shown, at its number and not new', async () => {
    const { f, path, position, redo } = await open(useFixture())
    const out = await redo({ keep: [RELEASE] })
    expect(out.films.filter((film) => film.id === ORIGINAL)).toMatchObject([
      { position, new: false },
    ])
    expect(out.warnings.join()).not.toContain('--manter')
    expect(gone(out)).toEqual([])
    // The version that left says what it showed.
    expect(f.docs.read(path)).toContain(RELEASE)
  })

  test('swapped, it does not come back as the entry shown', async () => {
    const { f, path, redo } = await open(useFixture())
    const out = await redo({ swap: [RELEASE] })
    expect(out.films.map((film) => film.id)).not.toContain(ORIGINAL)
    expect(gone(out)).toMatchObject([{ cause: 'swapped' }])
    expect(f.docs.read(path)).toMatch(
      new RegExp(`swapped:\\s*(?:- |\\[)[^\\n]*${RELEASE}`, 'u'),
    )
    const again = await redo({})
    expect(again.films.map((film) => film.id)).not.toContain(ORIGINAL)
  })

  test('seen, it leaves as seen', async () => {
    const { f, redo } = await open(useFixture())
    await f.ok(personSeen({ person: 'teo', film: RELEASE }))
    const out = await redo({})
    expect(gone(out)).toMatchObject([{ cause: 'seen', people: ['teo'] }])
  })
})

describe('an import run twice', () => {
  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  test('Trakt: the second one adds nothing, and leaves her own mark on the other id as it was', async () => {
    const f = addReleases(useFixture())
    const rows = ['watched-history-2.json', 'ratings-episodes.json'].map(
      (file) =>
        [
          file,
          readFileSync(join(ROOT, 'tests/fixture/trakt', file), 'utf8')
            .replaceAll(ORIGINAL, RELEASE)
            .replaceAll(CHAPTERS[0]!, PARTS[0]!),
        ] as const,
    )
    const send = importTrakt({
      person: 'teo',
      original: 'trakt.zip',
      content: zipOf(rows),
      author: AUTHOR,
    })
    await f.ok(send)
    const imported = lines(f, 'teo')
    expect(imported.join()).toContain(`(${PARTS[0]}) · nota 7`)
    const own = `2026-11-10 · conversa com o Dono · ${CHAPTER_1}`
    writeLines(f, 'teo', [...imported.map((line) => line.slice(2)), own])
    expect((await f.ok(send)).episodes).toMatchObject({ new: 0, rated: 0 })
    expect(lines(f, 'teo')).toEqual([...imported, `- ${own}`])
  })

  test('Letterboxd: the Nota is on the entry shown, once', async () => {
    const f = useFixture()
    pairTitles(f, 'tt9000104', 'tt9000101')
    const send = importLetterboxd({
      person: 'vera',
      original: 'letterboxd.zip',
      content: zipOf([
        [
          'ratings.csv',
          'Date,Name,Year,Letterboxd URI,Rating\n2026-11-10,O Farol de Areia,2012,https://boxd.it/1a,4\n',
        ],
      ]),
      author: AUTHOR,
    })
    const ask = personRatingOf({ person: 'vera', film: 'tt9000104' })
    expect((await f.ok(send)).newFacts.ratings).toBe(1)
    expect((await f.ok(ask))?.rating).toBe(8)
    expect((await f.ok(send)).newFacts.ratings).toBe(0)
    expect((await f.ok(ask))?.rating).toBe(8)
  })
})

describe('what others do with a mark from before the pair', () => {
  const setUp = async (f: Fixture) => {
    addReleases(f)
    const as = async (name: string) => {
      const { account, owner } = await signUp(f, name.toLowerCase(), name)
      return { person: owner, as: { account, owner } }
    }
    const ana = await as('Ana')
    const beto = await as('Beto')
    await f.ok(
      personSeen({ person: beto.person, film: RELEASE, rating: '8/10' }),
    )
    const mark = (film: string) => `seen:${beto.person}.${film}`
    const said = await f.ok(
      comment({ target: mark(ORIGINAL), text: 'Boa' }),
      {},
      ana.as,
    )
    // The comment was written on the mark's old id.
    for (const path of f.docs.list(''))
      if (path.includes(said.id)) {
        f.docs.write(
          path.replace(ORIGINAL, RELEASE),
          f.docs.read(path).replaceAll(ORIGINAL, RELEASE),
        )
        if (path.includes(ORIGINAL)) f.docs.remove(path)
      }
    await f.ok(reloadData)
    const texts = async (viewer: string, film = ORIGINAL) => {
      const read = publicComments({ target: mark(film), viewer })
      return (await f.ok(read)).comments.map((c) => c.text)
    }
    return { f, ana, beto, id: said.id, mark, texts }
  }

  test('a comment opens from both ids, and its author edits it and takes it out', async () => {
    const { f, ana, beto, id, texts } = await setUp(useFixture())
    for (const film of [ORIGINAL, RELEASE])
      expect(await texts(beto.person, film)).toEqual(['Boa'])
    await f.ok(commentEdit({ id, text: 'Ótima' }), {}, ana.as)
    expect(await texts(beto.person)).toEqual(['Ótima'])
    await f.ok(commentRemove({ id }), {}, ana.as)
    expect(await texts(beto.person)).toEqual([])
    await f.ok(reloadData)
    expect(await texts(beto.person)).toEqual([])
  })

  test("the mark's owner takes a comment out, and a Bloqueio closes the mark under both ids", async () => {
    const { f, ana, beto, id, mark, texts } = await setUp(useFixture())
    await f.ok(block({ handle: ana.person }), {}, beto.as)
    expect(await texts(beto.person)).toEqual([])
    for (const film of [ORIGINAL, RELEASE]) {
      const viewer = ana.person
      const page = watchedMark({ handle: beto.person, film, viewer })
      expect((await f.run(page)).exitCode).not.toBe(0)
      const said = comment({ target: mark(film), text: 'Oi' })
      expect((await f.run(said, {}, ana.as)).exitCode).not.toBe(0)
    }
    await f.ok(unblock({ handle: ana.person }), {}, beto.as)
    expect(await texts(beto.person)).toEqual(['Boa'])
    await f.ok(commentRemove({ id }), {}, beto.as)
    expect(await texts(beto.person)).toEqual([])
  })
})

test('the child limit reads the rating of the entry shown, never the one only the hidden id has', async () => {
  const listed = async (
    f: Fixture,
    ratings: Readonly<Record<string, number>>,
  ) => {
    addReleases(f)
    {
      using db = new DatabaseSync(f.database)
      db.exec('PRAGMA foreign_keys = OFF')
      db.exec(
        `DELETE FROM faixas_etarias WHERE filme_id IN ('${ORIGINAL}', '${RELEASE}')`,
      )
      for (const [film, age] of Object.entries(ratings))
        db.prepare(
          `INSERT INTO faixas_etarias VALUES
             (?, ?, ?, ?, 'ClassInd', 'P3216', ?, 0, 'Wikidata', '2026-11-20')`,
        ).run(`test-${film}`, film, age === 0 ? 'L' : `${age}`, age, `${age}`)
    }
    const { films } = await f.ok(
      recommend({ attendees: ['teo'], kind: 'show', child: 10, count: 50 }),
    )
    return films
      .map((film) => film.id)
      .filter((id) => [ORIGINAL, RELEASE].includes(id))
  }
  expect(await listed(useFixture(), { [ORIGINAL]: 0 })).toEqual([ORIGINAL])
  expect(await listed(useFixture(), { [RELEASE]: 0 })).toEqual([])
  expect(await listed(useFixture(), { [ORIGINAL]: 16, [RELEASE]: 0 })).toEqual(
    [],
  )
})
