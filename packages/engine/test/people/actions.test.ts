import * as names from '../python-names.ts'
import { readFileSync } from 'node:fs'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  DB_LINKS,
  DB_REACTIONS,
  DB_TAG_GROUPS,
  dbTarget,
  parseYaml,
  personCreate,
  personReport,
  personSeen,
  personState,
  personView,
  Sqlite,
  favoriteChoices,
  favoritesSet,
  personDelete,
  filmCard,
  personRate,
  personRatingOf,
  ratingQueue,
  setupGuide,
  tasteSummary,
  billboardText,
  castVotes,
  decidePairwise,
  pairwiseAnswers,
  recommendSession,
  REWATCH_TEXT,
  yamlToJson,
  recordFeedback,
  recordSeenBatch,
  seenCheck,
  importLetterboxd,
  personSeenOf,
  personWatchlistOf,
  watchlistAdd,
  watchlistRemove,
  personEdit,
  personVeto,
  type EngineServices,
  type Run,
  addItem,
  createPerson,
  items,
  LEVELS,
  LINKS,
  readPeople,
  readPerson,
  removeItem,
  resolvePerson,
  savePerson,
  STATEMENT_REACTIONS,
  personRename,
  signIn,
  ratingProgress,
  sessionRedoRequest,
  skipSetupStep,
  peopleCounts,
  addHouseholdMember,
  createHousehold,
  personImports,
  readVisiblePeople,
  swipeTutorialDone,
  swipeTutorialSeen,
  choiceSettings,
  personRemove,
  personSkip,
  reloadPeople,
  type YamlValue,
  personCompatibility,
  fewRatings,
  choiceSettingsSet,
  recommend,
  type RecommendRequest,
  previewLinkWeight,
  audioProfile,
  audioProfileSet,
  subtitleAppearanceSet,
  avatarSet,
  DEFAULT_AUDIO_PROFILE,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'
import {
  weightsWith,
  engineRecommendation,
  film,
} from '../recommendation/support.ts'
import { zipOf } from '../imports/zip.ts'
import { AUTHOR, signUp } from '../data/accounts.ts'

type Fields = Record<string, unknown>
/** The table every player follows (#3944). */
const LOOK = JSON.parse(
  readFileSync(
    new URL('../../../finder/subtitle-look-golden.json', import.meta.url),
    'utf8',
  ),
) as {
  standard: Fields
  saved: { kept: Record<string, string | number>; look: Fields }[]
  before: { look: Fields; size: string; style: string }[]
  written: { name: string; look: Fields; write: Fields; after: Fields }[]
}

const lookKept = async (fixture: Fixture): Promise<Fields> => ({
  ...(await fixture.ok(audioProfile({ person: 'iara' }))).profile,
})

/** Her file with these lines of `audio_profile:`. */
const keepProfile = (fixture: Fixture, lines: readonly string[]) => {
  const path = doc('people', 'iara.md')
  fixture.docs.write(
    path,
    fixture.docs
      .read(path)
      .replace(
        'imports: []\n',
        `imports: []\n${lines.length ? `audio_profile:\n${lines.join('\n')}\n` : ''}`,
      ),
  )
}

const snake = (field: string) =>
  field.replace(/[A-Z]/gu, (letter) => `_${letter.toLowerCase()}`)

describe('actions', () => {
  const FAROL = 'tt9000101'

  const COMEDY = 'Q9001802'

  const file = (slug: string) => doc('people', `${slug}.md`)

  const read = (fixture: Fixture, slug: string) => fixture.docs.read(file(slug))

  const query = (fixture: Fixture, sql: string) =>
    fixture.ok(
      Effect.gen(function* () {
        return yield* (yield* Sqlite).read((db) => db.all(sql))
      }),
    )

  const ana = (fixture: Fixture) =>
    fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))

  describe('the database spellings', () => {
    test('are the Portuguese values Python stored', () => {
      const flip = (table: Record<string, string>) =>
        Object.fromEntries(Object.entries(table).map(([pt, en]) => [en, pt]))
      expect(DB_LINKS).toEqual(flip({ ...names.LINKS, ...names.LATER_LINKS }))
      expect(DB_REACTIONS).toEqual(flip(names.STATEMENT_REACTIONS))
      expect(DB_TAG_GROUPS).toEqual(flip(names.TAG_GROUPS))
      expect(dbTarget('slow')).toBe('lento')
      expect(dbTarget('Q9001801')).toBe('Q9001801')
      expect(dbTarget('toString')).toBe('toString')
    })
  })

  describe('pessoa criar and ver', () => {
    test('the slug is the name without accents', async () => {
      const fixture = useFixture()

      const created = await fixture.ok(personCreate({ name: 'Léo Araújo' }))

      expect(created.person).toBe('leo-araujo')
      expect(read(fixture, 'leo-araujo')).toContain('name: Léo Araújo')
    })
  })

  describe('pessoa declarar and relatar', () => {
    test('the same Declarado again is not new and the file keeps one', async () => {
      const fixture = useFixture()
      await ana(fixture)
      const input = { person: 'ana', text: 'gosto de comédia', target: COMEDY }
      await fixture.ok(personState(input))

      const again = await fixture.ok(personState(input))

      expect(again.new).toBe(false)
      expect(read(fixture, 'ana').split('gosto de comédia')).toHaveLength(2)
    })
  })

  describe('the Pessoa sync and the reload', () => {
    test('a sync creates the open questions table a database built before it lacks', async () => {
      const fixture = useFixture()
      await fixture.ok(
        Effect.gen(function* () {
          yield* (yield* Sqlite).write((db) =>
            db.exec('DROP TABLE perguntas_abertas'),
          )
        }),
      )

      await fixture.ok(
        personReport({ person: 'quim', text: 'odeia filme lento' }),
      )

      expect(
        await query(fixture, 'SELECT pessoa, assunto FROM perguntas_abertas'),
      ).toEqual([{ pessoa: 'quim', assunto: 'Q9000001' }])
    })
  })

  describe('Favoritos', () => {
    test('a Pessoa taken out takes her Favoritos with her', async () => {
      const fixture = useFixture()
      await fixture.ok(
        personCreate({ name: 'Zeca', aliases: [], owner: false }),
      )
      await fixture.ok(favoritesSet({ person: 'zeca', films: [FAROL] }))

      await fixture.ok(personDelete({ person: 'zeca' }))

      expect(fixture.docs.exists('favorites/zeca.json')).toBe(false)
    })

    test('offers her Notas, the highest first and then the newest (#3197)', async () => {
      const fixture = useFixture()

      const { source, titles, next } = await fixture.ok(
        favoriteChoices({ person: 'bruno' }),
      )

      expect(source).toBe('ratings')
      expect(titles.slice(0, 5).map((t) => t.film)).toEqual([
        FAROL, // 5, in 2025
        'tt9000401', // 5, in 2019
        'tt9000201', // 4.5, in November of 2024
        'tt9000102', // 4.5, in February of 2024
        'tt9000202', // 4, in 2025
      ])
      expect(titles[0]).toEqual({
        film: FAROL,
        title: 'O Farol de Areia',
        year: 2012,
        kind: 'film',
      })
      expect(next).toBeNull()
    })

    test('a series she rated is offered, and may be a Favorito (#3197)', async () => {
      const fixture = useFixture()
      const series = 'tt9050701'
      await fixture.ok(
        personRate({ person: 'teo', ratings: [{ film: series, rating: 9 }] }),
      )

      const { titles } = await fixture.ok(favoriteChoices({ person: 'teo' }))
      expect(titles).toEqual([
        { film: series, title: 'Vila Serena', year: 2019, kind: 'show' },
      ])

      const saved = await fixture.ok(
        favoritesSet({ person: 'teo', films: [series] }),
      )
      expect(saved.favorites).toEqual(titles)
    })

    test('without a Nota to offer, the most voted titles, page by page (#3197)', async () => {
      const fixture = useFixture()

      const first = await fixture.ok(favoriteChoices({ person: 'teo' }))
      expect(first.source).toBe('votes')
      // 80, 70, 61 and 52 thousand votes; the last is a series.
      expect(first.titles.slice(0, 4).map((t) => t.film)).toEqual([
        'tt9000601',
        'tt9000701',
        'tt9000103',
        'tt9050701',
      ])
      const second = await fixture.ok(
        favoriteChoices({ person: 'teo', after: first.next! }),
      )
      expect(second.source).toBe('votes')
      expect(second.titles.length).toBeGreaterThan(0)
      const seen = new Set(first.titles.map((t) => t.film))
      expect(second.titles.filter((t) => seen.has(t.film))).toEqual([])

      // Her only Nota is a Favorito already: nothing of hers is left to offer.
      await fixture.ok(
        personRate({ person: 'teo', ratings: [{ film: FAROL, rating: 9 }] }),
      )
      await fixture.ok(favoritesSet({ person: 'teo', films: [FAROL] }))
      expect(
        (await fixture.ok(favoriteChoices({ person: 'teo' }))).source,
      ).toBe('votes')
    })

    test('a name finds films and series alike (#3197)', async () => {
      const fixture = useFixture()
      const found = async (query: string) => {
        const page = await fixture.ok(
          favoriteChoices({ person: 'bruno', query }),
        )
        expect(page).toMatchObject({ source: 'search', next: null })
        return page.titles.map((t) => [t.film, t.kind])
      }
      expect(await found('farol de areia')).toEqual([[FAROL, 'film']])
      expect(await found('vila serena')).toEqual([['tt9050701', 'show']])
      expect(await found('v')).toEqual([])
    })
  })

  describe('the Fila de Notas', () => {
    test('a film she has seen is not in it', async () => {
      const fixture = useFixture()

      const queue = await fixture.ok(
        ratingQueue({ person: 'bruno', limit: 200 }),
      )

      // Bruno gave Notas to O Farol de Areia, Maré Baixa and Cidade de Vidro.
      expect(queue.rated).toBeGreaterThanOrEqual(3)
      // The count of her scale and the one goal, as every screen says them
      // (#923): the setup guide's.
      const guide = await fixture.ok(
        setupGuide({ person: 'bruno', connected: false }),
      )
      expect(queue.rated).toBe(guide.ratings)
      expect(queue.needed).toBe(guide.needed)
      const ids = queue.films.map((f) => f.id)
      expect(ids).toContain('tt9000601')
      expect(ids).not.toContain('tt9000101')
      expect(ids).not.toContain('tt9000102')
      expect(ids).not.toContain('tt9000103')
    })
  })

  describe('her Nota of one film (#923)', () => {
    test('gives the Nota in force with its Fonte, or null', async () => {
      const fixture = useFixture()
      const farol = await fixture.ok(
        personRatingOf({ person: 'bruno', film: 'tt9000101' }),
      )
      // Bruno gave O Farol de Areia a 5 on the Letterboxd.
      expect(farol).toEqual({
        rating: 10,
        source: 'Letterboxd do Bruno',
        date: '2025-06-01',
      })
      expect(
        await fixture.ok(
          personRatingOf({ person: 'bruno', film: 'tt9999999' }),
        ),
      ).toBeNull()
    })
  })

  describe("the Galeria's rating mode (#569)", () => {
    test('takes films seen without a Nota alone', async () => {
      const fixture = useFixture()

      const result = await fixture.ok(
        personRate({ person: 'teo', ratings: [], seen: ['tt9000702'] }),
      )

      expect(result).toEqual({ person: 'teo', added: 1 })
      // Seen, with no Nota, and no day she watched it (#2841).
      expect(
        await fixture.ok(personSeenOf({ person: 'teo', films: ['tt9000702'] })),
      ).toEqual({ tt9000702: 'seen' })
      const { seen } = await fixture.ok(personView('teo'))
      const added = seen.find((item) => item.film === 'tt9000702')
      expect(added).toMatchObject({ rating: null })
      expect(added?.watched ?? null).toBeNull()
    })
  })

  describe('the film card', () => {
    test('without TMDB, the Catalog alone', async () => {
      const fixture = useFixture()

      const card = await fixture.ok(filmCard({ film: 'tt9000601' }), {
        FILMES_TMDB_CHAVE: undefined,
      })

      expect(card).toMatchObject({ poster: null, synopsis: null })
      expect(card.attributions).toEqual([])
    })
  })

  describe('the taste summary', () => {
    test('a Pessoa with no Nota has nothing to show', async () => {
      const fixture = useFixture()

      const summary = await fixture.ok(tasteSummary({ person: 'teo' }))

      expect(summary).toEqual({
        person: 'teo',
        liked: 0,
        genres: [],
        directors: [],
      })
    })
  })

  // Rewatch

  // Já vi, mas reveria (#401): on the Cartaz and in the swipe's film sheet, a
  // Presente says she saw the film and would watch it again. It records a Já
  // visto with no Nota plus the Declarado "já vi, mas reveria", which takes
  // the Já visto's weight off that film and adds nothing in favour: the film
  // stays on the list, also with "Só filmes que ninguém viu", and is no
  // failure in the Histórico de apostas.

  const front = (fixture: Fixture, id: string) => {
    const text = fixture.docs.read(doc('sessions', `${id}.md`))
    return yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as Record<string, any>
  }

  const open = async (fixture: Fixture) => {
    const out = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
    )
    return { id: out.session.id, f: out.films.map((film) => film.id) }
  }

  const fromSession = (id: string) => (item: { source: string }) =>
    item.source.includes(id)

  describe('já vi, mas reveria', () => {
    test('in the film sheet a guest’s reveria waits for the Dono, and her Voto still counts', async () => {
      const fixture = useFixture()
      const { id, f } = await open(fixture)
      const before = await fixture.ok(personView('iara'))

      const out = await fixture.ok(
        castVotes({
          session: id,
          person: 'iara',
          version: 1,
          votes: [{ film: f[2]!, vote: 'yes' }],
          rewatch: [f[2]!],
        }),
      )

      expect(out.dropped).toEqual([])
      expect(out.keep).toEqual(f)
      expect(await fixture.ok(personView('iara'))).toEqual(before)
      expect(
        front(fixture, id).votes.map((v: { film: string }) => v.film),
      ).toEqual([f[2]])
      expect(await fixture.ok(pairwiseAnswers(id))).toEqual([
        expect.objectContaining({
          person: 'iara',
          seen: [
            {
              film: expect.objectContaining({ id: f[2] }),
              reaction: 'rewatch',
            },
          ],
        }),
      ])

      await fixture.ok(
        decidePairwise({ session: id, person: 'iara', record: true }),
      )
      const iara = await fixture.ok(personView('iara'))
      expect(iara.seen.filter(fromSession(id))).toEqual([
        expect.objectContaining({ film: f[2], rating: null }),
      ])
      expect(iara.stated.filter(fromSession(id))).toEqual([
        expect.objectContaining({ target: f[2], text: REWATCH_TEXT }),
      ])
      const redone = await fixture.ok(
        recommendSession({ session: id, attendees: ['dono', 'iara'] }),
      )
      expect(redone.films.map((x) => x.id)).toContain(f[2])
    })
  })

  describe('the Cartaz text of a reveria', () => {
    const film = (rewatch: string[], seen: string[] = []) => ({
      position: 1,
      id: 'tt9000104',
      seen,
      rewatch,
      swap: false,
      stars: 0,
      comment: '',
    })

    const text = (attendees: string[], ...films: ReturnType<typeof film>[]) =>
      billboardText({
        session: 's',
        version: 2,
        attendees,
        addition: '',
        films,
      })

    test('a Pessoa in the Já vi is left out of it', () => {
      expect(text(['dono', 'iara'], film(['dono', 'iara'], ['dono']))).toBe(
        '#cartaz s v2\n1 tt9000104 · já vi: dono · reveria: iara\n',
      )
    })
  })

  describe('recordSeenBatch', () => {
    test('a film already seen is not new again', async () => {
      const fixture = useFixture()
      const films = [{ film: 'tt9000601' }, { film: 'tt9000602' }]
      await fixture.ok(
        recordSeenBatch({ person: 'teo', films: films.slice(0, 1) }),
      )

      const result = await fixture.ok(recordSeenBatch({ person: 'teo', films }))

      expect(result.added).toBe(1)
    })
  })

  describe('seenCheck', () => {
    // Bruno has 11 Notas: with a minimum of 10 he has his own scale, and Teo,
    // with none, is below it.
    const own = (fixture: Fixture) =>
      weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10')

    const open = async (fixture: Fixture) =>
      fixture.ok(
        recommendSession({ attendees: ['dono', 'teo'], count: 3 }),
        own(fixture),
        { owner: 'bruno' },
      )

    test('nobody is listed in a Session with Feedback', async () => {
      const fixture = useFixture()
      const opened = await open(fixture)
      await fixture.ok(
        recordFeedback({ session: opened.session.id, film: null }),
        {},
        { owner: 'bruno' },
      )

      const check = await fixture.ok(seenCheck(opened.session.id), own(fixture))

      expect(check.people).toEqual([])
    })
  })

  // Watchlist

  // The Lista do Finder (#564): the Watchlist kept in filmes, in the
  // Pessoa's file. Teo has no Nota, so his only Evidence on Jardim Suspenso
  // (tt9000301) is what his lists give.

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const JARDIM = 'tt9000301'

  const letterboxdWatchlist = (rows: string) =>
    zipOf([['watchlist.csv', `Date,Name,Year,Letterboxd URI\n${rows}`]])

  const importLetterboxdZip = (fixture: Fixture, content: Uint8Array) =>
    fixture.ok(
      importLetterboxd({
        person: 'teo',
        original: 'letterboxd-teo.zip',
        content,
        author: AUTHOR,
      }),
    )

  const ON_LETTERBOXD = '2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1\n'

  /** Teo's Evidence on Jardim Suspenso, alone in the round. */
  const teoOnJardim = async (fixture: Fixture) =>
    film(
      await engineRecommendation(fixture, { attendees: ['teo'], count: 50 }),
      'Jardim Suspenso',
    ).evidence['teo']

  const texts = async (fixture: Fixture) =>
    (await teoOnJardim(fixture))?.map((e) => e.text)

  test('a Já visto of the film wins', async () => {
    const fixture = useFixture()
    await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))
    await fixture.ok(personSeen({ person: 'teo', film: JARDIM }))

    expect(await texts(fixture)).toEqual(['já viu'])
  })

  test('a film on no list of hers is unknown_watchlist', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      watchlistRemove({ person: 'teo', film: JARDIM }),
    )

    expect(outcome.output).toMatchObject({
      error: { code: 'unknown_watchlist' },
    })
  })

  describe('the Galeria’s mark of her lists (#566)', () => {
    test('says which list has each film: hers in filmes first', async () => {
      const fixture = useFixture()
      const marks = () =>
        fixture.ok(
          personWatchlistOf({
            person: 'teo',
            films: [JARDIM, 'tt9000601', JARDIM],
          }),
        )
      expect(await marks()).toEqual({})

      await importLetterboxdZip(fixture, letterboxdWatchlist(ON_LETTERBOXD))
      expect(await marks()).toEqual({ [JARDIM]: 'Letterboxd' })

      await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))
      expect(await marks()).toEqual({ [JARDIM]: 'filmes' })
      expect(
        await fixture.ok(personWatchlistOf({ person: 'teo', films: [] })),
      ).toEqual({})
    })
  })
})

describe('edit', () => {
  const file = (slug: string) => doc('people', `${slug}.md`)

  // Edit

  // `person edit` (#330): a Declarado, a Relato, a Veto or a Já visto
  // corrected in place, keeping its date and line, with `editado <today>`
  // outside the fato_id.

  const TERROR = 'Q9001801'

  const ana = (fixture: Fixture) =>
    fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))

  describe('person edit', () => {
    test('a Veto said again as it is writes nothing', async () => {
      const fixture = useFixture()
      await ana(fixture)
      await fixture.ok(
        personVeto({ person: 'ana', text: 'nunca vê terror', target: TERROR }),
      )

      const result = await fixture.ok(
        personEdit({
          person: 'ana',
          kind: 'veto',
          id: TERROR,
          text: 'nunca vê terror',
          target: TERROR,
        }),
      )

      expect(result.changed).toBe(false)
    })
  })

  // People

  // Pessoa files (ticket #86): reading every Pessoa, resolving one, creating
  // one, writing one back, and the body sections. The pytest twins are the
  // file-level parts of tests/test_pessoa.py and test_perguntas_abertas.py;
  // the `pessoa` command and the DB sync come with #87.

  /** Carol, as tests/test_pessoa.py wrote her, in English keys. */
  const CAROL = `---
name: Carol
aliases: [Carolzinha]
vetoes:
- text: nada da Sofia Rangel
  target: Q9000018
  label: Sofia Rangel
  date: 2026-01-05
imports: []
---
Amiga da faculdade.

## Declarados

- 2025-03-01 · questionário · genérico · gosta de Comédia (Q9001802) · "comédia sempre"
- 2026-02-02 · questionário · específico · ama Barulho (tt9000501) · "Barulho é o melhor"

## Relatos

- 2026-04-04 · descrição do Dono · específico · não gosta de Davi Couto (Q9001803) · "acha o Davi Couto canastrão"
`

  const write = (fixture: Fixture, slug: string, text: string) =>
    fixture.docs.write(file(slug), text)

  const peopleErrorOf = async <A, E>(
    fixture: Fixture,
    effect: Effect.Effect<A, E, EngineServices | Run>,
  ) => {
    const outcome = await fixture.run(effect)
    if (outcome.exitCode === 0) throw new Error('expected an error')
    return outcome.output.error
  }

  const person = (fixture: Fixture, slug: string) =>
    fixture.ok(readPerson(file(slug)))

  /** A broken Pessoa file: what it has, its text and the message. */
  const INVALID_FILES: ReadonlyArray<[string, string, string]> = [
    ['no frontmatter', 'só texto\n', 'falta o campo nome'],
    [
      'an open frontmatter',
      '---\nname: Ana\n',
      "frontmatter sem o '---' de fechamento",
    ],
    ['broken YAML', '---\nname: [Ana\n---\n', 'frontmatter inválido: '],
    ['a list frontmatter', '---\n- a\n---\n', 'falta o campo nome'],
    [
      'a Veto with no target',
      '---\nname: Ana\nvetoes:\n- {text: x, date: 2026-01-01}\n---\n',
      "Veto precisa de texto, alvo e data: {'text': 'x', 'date': '2026-01-01'}",
    ],
    [
      'a Veto with a bad date',
      "---\nname: Ana\nvetoes:\n- {text: x, target: Q1, date: '2026-13-01'}\n---\n",
      "data do Veto inválida: '2026-13-01'",
    ],
    [
      'an Ajuste with an unknown link',
      "---\nname: Ana\nadjustments:\n- {link: elenco, level: none, date: '2026-01-01'}\n---\n",
      "elo do Ajuste inválido: 'elenco' (use director, writer, cast, series, genre, cinematography, producer, creator)",
    ],
    [
      'an Ajuste at normal',
      "---\nname: Ana\nadjustments:\n- {link: cast, level: normal, date: '2026-01-01'}\n---\n",
      "nível do Ajuste inválido: 'normal' (use none, low ou high)",
    ],
    [
      'an Ajuste with no level',
      "---\nname: Ana\nadjustments:\n- {link: cast, date: '2026-01-01'}\n---\n",
      "Ajuste precisa de elo, nivel e data: {'link': 'cast', 'date': '2026-01-01'}",
    ],
    [
      'an Ajuste with a bad date',
      '---\nname: Ana\nadjustments:\n- {link: cast, level: low, date: ontem}\n---\n',
      "data do Ajuste inválida: 'ontem'",
    ],
    [
      'two Ajustes for one link',
      "---\nname: Ana\nadjustments:\n- {link: cast, level: low, date: '2026-01-01'}\n- {link: cast, level: high, date: '2026-01-02'}\n---\n",
      'mais de um Ajuste para o elo cast',
    ],
    [
      'an open question skipped twice',
      "---\nname: Ana\nopen_questions:\n- {text: x?, date: '2026-01-01', skips: 2}\n---\n",
      'puladas da pergunta aberta inválido: 2 (de 1 a 1; pulada 2 vezes, sai)',
    ],
    [
      'an open question with skips 1.0',
      "---\nname: Ana\nopen_questions:\n- {text: x?, date: '2026-01-01', skips: 1.0}\n---\n",
      'puladas da pergunta aberta inválido: 1.0',
    ],
    [
      'an open question with no date',
      '---\nname: Ana\nopen_questions:\n- {text: x?, skips: 1}\n---\n',
      "pergunta aberta precisa de texto, data e puladas: {'text': 'x?', 'skips': 1}",
    ],
    [
      'an open question with a bad date',
      "---\nname: Ana\nopen_questions:\n- {text: x?, date: '2026', skips: 1}\n---\n",
      "data da pergunta aberta inválida: '2026'",
    ],
    [
      'an open question asked twice',
      "---\nname: Ana\nopen_questions:\n- {text: Curte X?, date: '2026-01-01', skips: 1}\n- {text: curte x?, date: '2026-01-02', skips: 1}\n---\n",
      "pergunta aberta repetida: 'curte x?'",
    ],
    [
      'an audio_profile that is not a map',
      '---\nname: Ana\naudio_profile: en\n---\n',
      'audio_profile: informe um mapa',
    ],
    [
      'an audio_profile with an unknown language',
      '---\nname: Ana\naudio_profile:\n  subtitle_language: xx\n---\n',
      'audio_profile: idioma de legenda inválido',
    ],
  ]

  describe('reading the Pessoas', () => {
    test('an audio_profile with some keys keeps the default in the others', async () => {
      const fixture = useFixture()
      write(
        fixture,
        'ana',
        '---\nname: Ana\naudio_profile:\n  subtitle_size: large\n---\n',
      )

      expect(
        (await fixture.ok(audioProfile({ person: 'ana' }))).profile,
      ).toEqual({
        ...DEFAULT_AUDIO_PROFILE,
        subtitleScale: 125,
        subtitleSize: 'large',
      })
    })

    test.each(INVALID_FILES)('%s is invalid_data', async (_, text, message) => {
      const fixture = useFixture()
      write(fixture, 'ana', text)

      const error = await peopleErrorOf(fixture, readPeople)

      expect(error.code).toBe('invalid_data')
      expect(error.message).toContain(message)
      expect(error.message).toContain(file('ana'))
    })
  })

  describe('resolving a Pessoa', () => {
    test('by alias, ignoring case', async () => {
      const fixture = useFixture()
      write(fixture, 'carol', CAROL)

      expect((await fixture.ok(resolvePerson(' CAROLZINHA '))).slug).toBe(
        'carol',
      )
      expect((await fixture.ok(resolvePerson('Carol'))).slug).toBe('carol')
    })
  })

  describe('creating a Pessoa', () => {
    test('the slug comes from the name, without accents', async () => {
      const fixture = useFixture()

      const leo = await fixture.ok(createPerson({ name: 'Léo Araújo' }))

      expect(leo.slug).toBe('leo-araujo')
      expect((await person(fixture, 'leo-araujo')).name).toBe('Léo Araújo')
    })
  })

  describe('the sections of a Pessoa', () => {
    test('Vetos are one per target; Ajustes one per link, the new replacing the old', async () => {
      const fixture = useFixture()
      const bruno = await person(fixture, 'bruno')
      const veto = {
        text: 'nunca vê terror',
        target: 'Q9001801',
        label: 'Terror',
        date: '2026-11-20',
      }

      const once = await fixture.ok(addItem(bruno, 'vetoes', veto))
      const twice = await fixture.ok(
        addItem(once.person, 'vetoes', { ...veto, text: 'terror nem pensar' }),
      )
      expect([once.added, twice.added]).toEqual([true, false])
      expect(await fixture.ok(removeItem(once.person, 'vetoes', veto))).toEqual(
        bruno,
      )
      expect(
        (await fixture.run(removeItem(bruno, 'vetoes', veto))).exitCode,
      ).toBe(1)

      expect(await fixture.ok(items(bruno, 'vetoes'))).toEqual([])
    })
  })

  describe('closed lists', () => {
    test('are Python’s, in English, then the ones born after it', () => {
      expect(LINKS).toEqual([
        ...Object.values(names.LINKS),
        ...Object.values(names.LATER_LINKS),
      ])
      expect(LEVELS).toEqual(Object.values(names.LEVELS))
      expect(STATEMENT_REACTIONS).toEqual(
        Object.values(names.STATEMENT_REACTIONS),
      )
    })
  })

  describe('personRename', () => {
    test('refuses an empty name, a long one, "dono" and another Pessoa’s', async () => {
      const fixture = useFixture()
      const reason = async (name: string) => {
        const outcome = await fixture.run(personRename({ person: 'teo', name }))
        return outcome.exitCode === 0 ? null : outcome.output.error.reason
      }

      expect(await reason('   ')).toBe('name_required')
      expect(await reason('x'.repeat(41))).toBe('name_too_long')
      expect(await reason('Dono')).toBe('reserved_name')
      expect(await reason('iara')).toBe('name_taken')
      expect((await fixture.ok(personView('teo'))).name).toBe('Teo')
    })

    test('only her own Conta renames her', async () => {
      const fixture = useFixture()
      const signed = await fixture.ok(
        signIn({ sub: 'sub-ana', email: 'ana@example.org', name: 'Ana' }),
      )
      if (signed.kind !== 'account') throw new Error('no account')
      const as = { account: signed.account, owner: signed.login.person }

      const other = await fixture.run(
        personRename({ person: 'teo', name: 'Teodoro' }),
        {},
        as,
      )
      const own = await fixture.ok(
        personRename({ person: signed.login.person, name: 'Ana Souza' }),
        {},
        as,
      )

      expect(other.exitCode).not.toBe(0)
      expect(own).toMatchObject({ name: 'Ana Souza', new: true })
    })
  })

  // Child age

  // A child's age on her Pessoa (#1116, map #1070): who cares for her sets
  // the year she was born, and the `child` Restrição turns on by itself
  // whenever she is a Presente, for the youngest such Presente, unless the
  // request sets `child` itself (`false` turns it off for the night). The
  // fixture's Hoje is 2026-11-20, and Teo and Iara are no Donos.

  const OWNER = { owner: 'bruno' }

  /** The `child` the Session's current version asks again. */
  const childOf = async (fixture: Fixture, id: string) =>
    (await fixture.ok(sessionRedoRequest(id))).child

  describe('a child among the Presentes', () => {
    test('a Session with no child stays without the Restrição', async () => {
      const fixture = useFixture()
      const opened = await fixture.ok(
        recommendSession({ attendees: ['bruno', 'teo'], count: 3 }),
        undefined,
        OWNER,
      )
      expect(await childOf(fixture, opened.session.id)).toBeUndefined()
    })
  })

  // Setup

  // The Guia de início [setup guide] of the home (#143, map #140): which of
  // its steps a Dono has done, and the steps she skipped, kept in her file
  // (`skipped_setup:`) so the skip holds on every device.

  const VERA = { owner: 'vera' }

  const stepsOf = (guide: {
    steps: readonly { step: string; done: boolean; skipped: boolean }[]
  }) => Object.fromEntries(guide.steps.map((s) => [s.step, s]))

  describe('the steps a Dono skipped', () => {
    test('a Pessoa who skipped nothing has no skipped_setup key', async () => {
      const fixture = useFixture()
      const bruno = await fixture.ok(readPerson(file('bruno')))
      expect(bruno.skippedSetup).toEqual([])
      await fixture.ok(savePerson(bruno))
      expect(fixture.docs.read(file('bruno'))).not.toContain('skipped_setup')
    })
  })

  describe('skipping a step', () => {
    test('keeps it in her file, and the guide counts it as out of the way', async () => {
      const fixture = useFixture()

      const skipped = await fixture.ok(
        skipSetupStep({ person: 'dono', step: 'import' }),
        {},
        VERA,
      )

      expect(skipped).toEqual({ person: 'vera', step: 'import', new: true })
      expect(fixture.docs.read(file('vera'))).toContain(
        'skipped_setup: [import]',
      )
      const guide = await fixture.ok(
        setupGuide({ person: 'vera', connected: false }),
      )
      expect(stepsOf(guide).import).toEqual({
        step: 'import',
        done: false,
        skipped: true,
      })
    })
  })

  // Directory

  // What the Pessoas screens show beyond her file (#273): her Notas and Vetos
  // on the list, the Sessions she was in, and taking out a Pessoa made by
  // mistake.

  const AS_BRUNO = { owner: 'bruno' }

  describe('the counts of the list', () => {
    test('gives each Pessoa her Notas in force and her Vetos', async () => {
      const fixture = useFixture()
      const counts = await fixture.ok(peopleCounts)
      const people = await fixture.ok(readPeople)

      expect(counts.map((c) => c.person)).toEqual(people.map((p) => p.slug))
      expect(counts.find((c) => c.person === 'iara')?.ratings).toBe(2)
      expect(counts.find((c) => c.person === 'quim')).toEqual({
        person: 'quim',
        ratings: 4,
        vetoes: 0,
        fewRatings: true,
      })
    })
  })

  describe('taking a Pessoa out', () => {
    test('keeps a Pessoa a Session lists', async () => {
      const fixture = useFixture()
      await fixture.ok(recommendSession({ attendees: ['dono', 'quim'] }))
      const outcome = await fixture.run(
        personDelete({ person: 'quim' }),
        {},
        AS_BRUNO,
      )
      expect(outcome.output).toMatchObject({ error: { reason: 'in_session' } })
      expect(fixture.docs.exists(doc('people', 'quim.md'))).toBe(true)
    })
  })

  // Pickers

  // Every Pessoa picker of the app offers only the Pessoas the Conta has
  // Acesso to (#920, map #919; the rule of #516): the Casa's "Pôr na Casa",
  // the Presentes of a new Session and of Editar Presentes, and the /pessoas
  // list read `readVisiblePeople`; Comparar picks from the Compatibilidade;
  // Avaliar and the imports of another Pessoa name her by slug, which `resolvePerson` refuses for another Conta's Pessoa.

  /** Ana's Conta with a Pessoa she keeps (Caio), and Beto's Conta. */
  const twoAccounts = async (fixture: Fixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(personCreate({ name: 'Caio', author: AUTHOR }), {}, ana.as)
    const beto = await signUp(fixture, 'beto', 'Beto')
    return { ana, beto }
  }

  const slugs = (people: readonly { slug: string }[]) =>
    people.map((p) => p.slug)

  /** `ok`, or the error's code. */
  const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
    const done = await outcome
    return done.exitCode === 0 ? 'ok' : done.output.error.code
  }

  describe('Pessoa pickers', () => {
    test('the list a picker reads has none of another Conta', async () => {
      const fixture = useFixture()
      const { beto } = await twoAccounts(fixture)

      expect(slugs(await fixture.ok(readVisiblePeople, {}, beto.as))).toEqual([
        'beto',
      ])
    })

    test('Pôr na Casa takes no Pessoa of another Conta', async () => {
      const fixture = useFixture()
      const { beto } = await twoAccounts(fixture)
      const made = await fixture.ok(
        createHousehold({ name: 'Casa do Beto' }),
        {},
        beto.as,
      )

      for (const person of ['ana', 'caio'])
        expect(
          await codeOf(
            fixture.run(
              addHouseholdMember({ household: made.household, person }),
              {},
              beto.as,
            ),
          ),
        ).toBe('unknown_person')
    })

    test('Avaliar and the imports refuse another Conta’s Pessoa', async () => {
      const fixture = useFixture()
      const { beto } = await twoAccounts(fixture)
      const run: Fixture['run'] = (effect) => fixture.run(effect, {}, beto.as)

      for (const person of ['ana', 'caio']) {
        expect(await codeOf(run(ratingProgress({ person })))).toBe(
          'unknown_person',
        )
        expect(await codeOf(run(personImports(person)))).toBe('unknown_person')
      }
    })
  })

  describe('the swipe tutorial', () => {
    test('is kept once, on today, and read back', async () => {
      const fixture = useFixture()
      const original = fixture.docs.read(file('teo'))
      fixture.docs.write(
        file('teo'),
        original.replace('---', '---\nswipe_tutorial: 2026-11-19'),
      )
      expect(await fixture.ok(swipeTutorialSeen('teo'))).toBeNull()

      const first = await fixture.ok(
        swipeTutorialDone({ person: 'teo', by: 'bruno' }),
      )
      expect(first).toEqual({ person: 'teo', date: '2026-11-20', new: true })
      expect(fixture.docs.read(file('teo'))).toMatch(
        /swipe_tutorial: '?2026-11-20'?\n/,
      )
      expect(await fixture.ok(swipeTutorialSeen('teo'))).toBe('2026-11-20')
      expect((await fixture.ok(readPerson(file('teo')))).swipeTutorial).toBe(
        '2026-11-20',
      )

      const again = await fixture.ok(swipeTutorialDone({ person: 'teo' }))
      expect(again).toEqual({ person: 'teo', date: '2026-11-20', new: false })
    })
  })
})

describe('taste', () => {
  // Taste

  // The rest of the `pessoa` actions (ticket #88): `vetar`, the old Ajuste,
  // `pular`, `perguntas` and `remover`. The pytest twins are the `vetar` parts
  // of tests/test_pessoa.py, tests/test_perguntas_abertas.py,
  // tests/test_pessoa_remover.py (but the Feedback comment, which waits for
  // #96) and the file parts of tests/test_ajuste_e_corte.py and
  // tests/test_veto_por_tag_e_nota_imdb.py. What a Veto or an Ajuste does to a
  // Recomendação comes with the Recomendação's port; these check the rows it
  // reads, synced at once and equal to a reload's.

  // Terror (Q9001801) is the genre of Porão Escuro, A Casa do Fim and
  // Explosão Final.
  const TERROR = 'Q9001801'

  const COMEDY = 'Q9001802'

  const FAROL = 'tt9000101'

  const PEQUENOS_MILAGRES = 'tt9000601'

  const file = (slug: string) => doc('people', `${slug}.md`)

  const read = (fixture: Fixture, slug: string) => fixture.docs.read(file(slug))

  const split = (text: string) => {
    const end = text.indexOf('\n---', 4)
    const value = parseYaml(text.slice(4, end))
    return {
      frontmatter: value instanceof Map ? Object.fromEntries(value) : {},
      body: text.slice(text.indexOf('\n', end + 1) + 1),
    }
  }

  const frontmatter = (fixture: Fixture, slug: string) =>
    split(read(fixture, slug)).frontmatter

  const plain = (value: unknown): unknown =>
    value === undefined ? undefined : yamlToJson(value as YamlValue)

  const query = (fixture: Fixture, sql: string) =>
    fixture.ok(
      Effect.gen(function* () {
        return yield* (yield* Sqlite).read((db) => db.all(sql))
      }),
    )

  const errorOf = async <A, E>(
    fixture: Fixture,
    effect: Effect.Effect<A, E, EngineServices | Run>,
  ) => {
    const outcome = await fixture.run(effect)
    if (outcome.exitCode === 0) throw new Error('expected an error')
    return { exitCode: outcome.exitCode, ...outcome.output.error }
  }

  const ana = (fixture: Fixture) =>
    fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))

  const PERSON_ROWS = [
    'SELECT * FROM vetos ORDER BY fato_id',
    'SELECT * FROM perguntas_abertas ORDER BY fato_id',
    'SELECT * FROM declarados ORDER BY fato_id',
    'SELECT * FROM relatos ORDER BY fato_id',
    'SELECT * FROM notas ORDER BY fato_id',
    'SELECT * FROM ja_visto ORDER BY fato_id',
  ]

  const personRows = (fixture: Fixture) =>
    Promise.all(PERSON_ROWS.map((sql) => query(fixture, sql)))

  describe('pessoa vetar', () => {
    test('the same target again is not new and keeps the first Veto', async () => {
      const fixture = useFixture()
      await ana(fixture)
      const first = await fixture.ok(
        personVeto({ person: 'ana', text: 'nunca vê terror', target: TERROR }),
      )

      const again = await fixture.ok(
        personVeto({
          person: 'ana',
          text: 'terror nem pensar',
          target: TERROR,
        }),
      )

      expect(again).toEqual({ ...first, new: false })
      expect((await fixture.ok(personView('ana'))).vetoes).toHaveLength(1)
    })
  })

  describe('the old Ajuste (#1300)', () => {
    test('reads as her elo weight and is folded into settings on the next save, without an elo that left (#3823)', async () => {
      const fixture = useFixture()
      fixture.docs.write(
        file('bruno'),
        read(fixture, 'bruno').replace(
          '---\n',
          "---\nadjustments:\n- {link: cast, level: none, date: '2026-11-01'}\n- {link: writer, level: low, date: '2026-11-01'}\n",
        ),
      )

      expect(
        (await fixture.ok(choiceSettings({ person: 'bruno' }))).settings,
      ).toEqual({ links: { cast: 0 } })

      await fixture.ok(
        personVeto({ person: 'bruno', text: 'nada', target: FAROL }),
      )

      expect(frontmatter(fixture, 'bruno')).not.toHaveProperty('adjustments')
      expect(plain(frontmatter(fixture, 'bruno').settings)).toEqual({
        links: { cast: 0.0 },
      })
    })
  })

  describe('pessoa pular and perguntas', () => {
    test('without a subject the question is the same by its text', async () => {
      const fixture = useFixture()
      await fixture.ok(
        personSkip({ person: 'bruno', text: 'Curte filme mudo?' }),
      )
      await fixture.ok(
        personSkip({ person: 'bruno', text: 'o Bruno gosta de filme longo?' }),
      )

      const result = await fixture.ok(
        personSkip({ person: 'bruno', text: 'curte  filme mudo?' }),
      )

      expect(result.dropped).toBe(true)
      expect(plain(frontmatter(fixture, 'bruno').open_questions)).toEqual([
        expect.objectContaining({ text: 'o Bruno gosta de filme longo?' }),
      ])
    })
  })

  describe('pessoa remover', () => {
    test('removes the Veto by its target', async () => {
      const fixture = useFixture()
      const vetoed = await fixture.ok(
        personVeto({ person: 'teo', text: 'nunca vê terror', target: TERROR }),
      )

      const result = await fixture.ok(
        personRemove({ person: 'teo', kind: 'veto', id: TERROR }),
      )

      expect(result.removed.factId).toBe(vetoed.veto.factId)
      expect(plain(frontmatter(fixture, 'teo').vetoes)).toEqual([])
      expect((await fixture.ok(personView('teo'))).vetoes).toEqual([])
      expect(
        await query(fixture, "SELECT * FROM vetos WHERE pessoa = 'teo'"),
      ).toEqual([])
    })

    test('every item of ver has a fato_id, and the synced rows equal a reload', async () => {
      const fixture = useFixture()
      await ana(fixture)
      await fixture.ok(
        personVeto({ person: 'teo', text: 'nunca vê terror', target: TERROR }),
      )
      await fixture.ok(personState({ person: 'teo', text: 'gosto de comédia' }))
      await fixture.ok(
        personReport({
          person: 'teo',
          text: 'gosta de comédia',
          target: COMEDY,
        }),
      )
      await fixture.ok(personSeen({ person: 'teo', film: PEQUENOS_MILAGRES }))
      await fixture.ok(
        personVeto({
          person: 'ana',
          text: 'nada lento',
          target: 'slow',
          group: true,
        }),
      )
      await fixture.ok(
        personSkip({
          person: 'ana',
          text: 'topa comédia boba?',
          subject: 'silly_comedy',
          group: true,
        }),
      )

      const view = await fixture.ok(personView('teo'))
      for (const list of [view.vetoes, view.stated, view.reports, view.seen]) {
        expect(list.length).toBeGreaterThan(0)
        for (const item of list) expect(item.factId).toBeTruthy()
      }
      const synced = await personRows(fixture)
      await fixture.ok(reloadPeople)
      expect(await personRows(fixture)).toEqual(synced)
    })

    // The removal itself is in test/sessions/feedback.test.ts (#96).
    test('a Feedback comment whose Session file is gone is an unknown Session', async () => {
      const fixture = useFixture()
      await fixture.ok(
        Effect.gen(function* () {
          yield* (yield* Sqlite).write((db) =>
            db.run(
              `INSERT INTO declarados (fato_id, pessoa, data, fonte, especifico, reacao, alvo, rotulo, texto, sessao)
             VALUES ('feedback:1', 'teo', '2026-11-20', 'Feedback', 1, 'gosta', ?, 'O Farol', 'a trilha é linda', 's1')`,
              FAROL,
            ),
          )
        }),
      )

      expect(
        await errorOf(
          fixture,
          personRemove({ person: 'teo', kind: 'stated', id: 'feedback:1' }),
        ),
      ).toMatchObject({
        exitCode: 1,
        code: 'unknown_session',
      })
    })
  })

  describe('the compatibility between Pessoas', () => {
    test('a name of no one fails', async () => {
      const fixture = useFixture()

      const outcome = await fixture.run(
        personCompatibility({ person: 'ninguém' }),
      )

      expect(outcome.output).toMatchObject({
        error: { code: 'unknown_person' },
      })
    })
  })

  // Taste analysis

  // The taste analysis on the Pessoa page (#404): the genres, directors,
  // actors and decades she rates above her own median, each with the films
  // and Notas behind it.

  /** Her own Escala from `minRatings` Notas on. */
  const scaleFrom = (fixture: Fixture, minRatings: number) =>
    weightsWith(fixture, 'min_ratings = 20', `min_ratings = ${minRatings}`)

  const analysisOf = async (
    fixture: Fixture,
    person: string,
    minRatings: number,
  ) =>
    (
      await fixture.ok(
        personView(person, { tasteAnalysis: true }),
        scaleFrom(fixture, minRatings),
      )
    ).tasteAnalysis

  describe('the taste analysis', () => {
    test('an actor counts in her first three credits, or in a film without credits', async () => {
      const fixture = useFixture()
      // Rita Lobo is the second credit of Voo Noturno and outside the first
      // three of Escala em Lisboa; Ponte Aérea has no credits loaded.
      await fixture.ok(
        personRate({
          person: 'bruno',
          ratings: [
            { film: 'tt9001902', rating: 10 },
            { film: 'tt9003501', rating: 10 },
          ],
        }),
      )

      const analysis = await analysisOf(fixture, 'bruno', 13)

      expect(analysis?.actors).toEqual([
        {
          key: 'Q9001902',
          label: 'Rita Lobo',
          mean: 4.75,
          count: 2,
          films: [
            {
              filmId: 'tt9001902',
              title: 'Voo Noturno',
              year: 2021,
              rating: 5,
            },
            {
              filmId: 'tt9000201',
              title: 'Ponte Aérea',
              year: 2016,
              rating: 4.5,
            },
          ],
        },
      ])
    })
  })

  // Few ratings

  // Few Notas (#654): whether a Pessoa still has fewer Notas of her own than
  // `[rating_percentile] min_ratings`, the count her Escala reads. The home
  // leaves her Prateleiras out then. Every fixture Pessoa has fewer than the
  // 20 of `config/weights.toml`; Bruno has 11.

  test('Bruno, with 11 Notas, has few under the minimum of 20', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(fewRatings({ person: 'bruno' }))).toBe(true)
  })

  test('a Pessoa the engine does not know is refused', async () => {
    const outcome = await useFixture().run(fewRatings({ person: 'ninguem' }))

    expect(outcome.exitCode).not.toBe(0)
  })

  /** The frontmatter of a document, as JSON. */
  const front = (fixture: Fixture, path: string): Record<string, unknown> => {
    const text = fixture.docs.read(path)
    return yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as Record<string, unknown>
  }

  const ranked = async (fixture: Fixture, request: RecommendRequest) =>
    JSON.parse(JSON.stringify(await fixture.ok(recommend(request)))) as {
      settings?: unknown
      films: ReadonlyArray<{
        id: string
        evidence: Record<
          string,
          ReadonlyArray<{ text: string; contribution: number }>
        >
      }>
    }

  /** The IMDb votes of each film in the fixture's Catálogo. */
  const VOTES: Readonly<Record<string, number>> = {
    tt9000102: 32000,
    tt9000103: 61000,
    tt9000104: 28000,
    tt9000402: 30000,
    tt9000403: 20000,
    tt9001004: 12000,
    tt9001005: 16000,
    tt9001108: 30000,
    tt9001107: 10020,
    tt9001903: 8000,
  }

  describe('Como o app escolhe', () => {
    test('the series minimums count only on a list of series', async () => {
      const fixture = useFixture()
      await fixture.ok(
        choiceSettingsSet({
          person: 'iara',
          settings: { show: { min_votes: 20000 } },
        }),
      )

      const shows = await fixture.ok(
        recommend({ attendees: ['iara'], count: 5, kind: 'show' }),
      )
      const films = await ranked(fixture, { attendees: ['iara'], count: 10 })

      // Vila Serena has 52.000 votes; O Vale Calado 18.000, Estação Norte 9.000.
      expect(shows.films.map((f) => f.id)).toEqual(['tt9050701'])
      expect(films.films.some((f) => (VOTES[f.id] ?? 0) < 20000)).toBe(true)
    })

    test('a Session of Presentes at the default records nothing', async () => {
      const fixture = useFixture()

      const session = await fixture.ok(
        recommendSession({ attendees: ['dono', 'iara'], count: 5 }),
      )

      expect(session.settings).toBeUndefined()
      expect(
        front(fixture, `sessions/${session.session.id}.md`)['context'],
      ).not.toHaveProperty('settings')
    })
  })

  describe('previewing an elo weight', () => {
    test('writes nothing: her weight stays as it was', async () => {
      const fixture = useFixture()
      await fixture.ok(
        previewLinkWeight({ person: 'bruno', link: 'cast', weight: 0 }),
      )

      expect(
        (await fixture.ok(choiceSettings({ person: 'bruno' }))).settings,
      ).toEqual({})
    })
  })

  test('Perfil de reprodução: reads defaults and saves per-Pessoa preferences in her file', async () => {
    const fixture = useFixture()

    const initial = await fixture.ok(audioProfile({ person: 'iara' }))
    expect(initial).toEqual({
      person: 'iara',
      name: 'Iara',
      profile: DEFAULT_AUDIO_PROFILE,
    })
    expect(initial.profile).toMatchObject({
      preferredAudioLanguage: 'original',
      subtitlesOnlyWhenAudioDiffers: true,
      subtitleLanguage: 'pt-BR',
      autoplay: true,
      autoSkip: false,
      maxResolution: 0,
      subtitleAutosync: true,
    })

    const profile = {
      ...DEFAULT_AUDIO_PROFILE,
      preferredAudioLanguage: 'en',
      fallbackAudioLanguage: 'pt-BR',
      subtitleLanguage: 'es',
      subtitlesOnlyWhenAudioDiffers: false,
      subtitleScale: 125,
      subtitleSize: 'large' as const,
      subtitleColor: '#4DD0E1' as const,
      subtitleStyle: 'cyan' as const,
      subtitleAutosync: false,
    }
    await fixture.ok(audioProfileSet({ person: 'iara', profile }))

    expect(await fixture.ok(audioProfile({ person: 'iara' }))).toEqual({
      person: 'iara',
      name: 'Iara',
      profile: { ...profile, audioLanguages: ['en', 'pt-BR'] },
    })
    expect(plain(frontmatter(fixture, 'iara').audio_profile)).toEqual({
      preferred_audio_language: 'en',
      fallback_audio_language: 'pt-BR',
      subtitle_language: 'es',
      subtitles_only_when_audio_differs: false,
      subtitle_scale: 125,
      subtitle_color: '#4DD0E1',
      subtitle_autosync: false,
    })
  })

  test('hiding spoilers can be turned off as well as on', async () => {
    const fixture = useFixture()
    const person = 'iara'
    for (const hideSpoilers of [true, false]) {
      const profile = { ...DEFAULT_AUDIO_PROFILE, hideSpoilers }
      const saved = await fixture.ok(audioProfileSet({ person, profile }))
      expect(saved.new).toBe(true)
      const read = await fixture.ok(audioProfile({ person }))
      expect(!!read.profile.hideSpoilers).toBe(hideSpoilers)
    }
  })

  test('subtitle fallbacks keep their order across older clients and reject duplicate languages', async () => {
    const fixture = useFixture()
    const person = 'iara'
    const profile = {
      ...DEFAULT_AUDIO_PROFILE,
      subtitleFallbacks: ['es', 'en'],
    }
    await fixture.ok(audioProfileSet({ person, profile }))
    expect((await fixture.ok(audioProfile({ person }))).profile).toEqual(
      profile,
    )
    expect((await fixture.ok(audioProfileSet({ person, profile }))).new).toBe(
      false,
    )
    const older = {
      ...DEFAULT_AUDIO_PROFILE,
      autoplay: false,
      subtitleFallbacks: undefined,
    }
    await fixture.ok(audioProfileSet({ person, profile: older }))
    expect(
      (await fixture.ok(audioProfile({ person }))).profile.subtitleFallbacks,
    ).toEqual(['es', 'en'])
    for (const subtitleFallbacks of [['es', 'es'], ['pt-BR'], ['xx']]) {
      const result = await fixture.run(
        audioProfileSet({ person, profile: { ...profile, subtitleFallbacks } }),
      )
      expect(result.exitCode).toBe(2)
    }
  })

  describe('her two language lists (#3937)', () => {
    const person = 'iara'
    const read = async (fixture: ReturnType<typeof useFixture>) =>
      (await fixture.ok(audioProfile({ person }))).profile
    // What the installed apps know: everything but the three new fields.
    const {
      audioLanguages: _audio,
      onlyAudioLanguages: _onlyAudio,
      onlySubtitleLanguages: _onlySubtitles,
      ...OLDER
    } = DEFAULT_AUDIO_PROFILE

    test.each([
      [{}, ['original', 'en']],
      [{ preferred_audio_language: 'ja' }, ['ja', 'en']],
      [{ fallback_audio_language: 'pt-BR' }, ['original', 'pt-BR']],
      [{ preferred_audio_language: 'en' }, ['en']],
      [
        {
          preferred_audio_language: 'pt-BR',
          fallback_audio_language: 'pt-BR',
        },
        ['pt-BR'],
      ],
      [
        { preferred_audio_language: 'en', fallback_audio_language: 'pt-BR' },
        ['en', 'pt-BR'],
      ],
    ])('a profile saved before, %j, reads as %j', async (saved, list) => {
      const fixture = useFixture()
      const {
        preferred_audio_language: preferredAudioLanguage = 'original',
        fallback_audio_language: fallbackAudioLanguage = 'en',
      } = saved as Record<string, string>
      await fixture.ok(
        audioProfileSet({
          person,
          profile: { ...OLDER, preferredAudioLanguage, fallbackAudioLanguage },
        }),
      )
      // The file is the one the engine of before wrote.
      expect(plain(frontmatter(fixture, person).audio_profile ?? {})).toEqual(
        saved,
      )
      expect(await read(fixture)).toMatchObject({
        audioLanguages: list,
        preferredAudioLanguage,
        fallbackAudioLanguage,
        onlyAudioLanguages: false,
        onlySubtitleLanguages: false,
      })
    })

    test('each list keeps its order and its own "Só estes", and older apps get the nearest pair', async () => {
      const fixture = useFixture()
      const save = (profile: Record<string, unknown>) =>
        fixture.ok(
          audioProfileSet({
            person,
            profile: {
              ...OLDER,
              preferredAudioLanguage: undefined,
              fallbackAudioLanguage: undefined,
              ...profile,
            },
          }),
        )
      await save({
        audioLanguages: ['ja', 'original', 'en', 'fr'],
        onlyAudioLanguages: true,
      })
      expect(await read(fixture)).toMatchObject({
        audioLanguages: ['ja', 'original', 'en', 'fr'],
        onlyAudioLanguages: true,
        onlySubtitleLanguages: false,
        preferredAudioLanguage: 'ja',
        fallbackAudioLanguage: 'en',
      })
      await save({
        audioLanguages: ['original'],
        onlyAudioLanguages: false,
        onlySubtitleLanguages: true,
      })
      expect(await read(fixture)).toMatchObject({
        audioLanguages: ['original'],
        onlyAudioLanguages: false,
        onlySubtitleLanguages: true,
        preferredAudioLanguage: 'original',
        fallbackAudioLanguage: 'en',
      })
      expect(
        (await save({ audioLanguages: ['original'] })).new,
        'the same again',
      ).toBe(false)
    })

    const HERS = {
      ...DEFAULT_AUDIO_PROFILE,
      audioLanguages: ['de', 'en', 'original', 'fr'],
      preferredAudioLanguage: 'de',
      onlyAudioLanguages: true,
      subtitleFallbacks: ['es', 'en'],
      onlySubtitleLanguages: true,
    }
    const older = (fields: Record<string, unknown>) => ({
      ...OLDER,
      preferredAudioLanguage: 'de',
      subtitleFallbacks: ['es', 'en'],
      ...fields,
    })

    test.each<[string, Record<string, unknown>, readonly string[]]>([
      [
        'another setting',
        older({ autoplay: false }),
        ['de', 'en', 'original', 'fr'],
      ],
      [
        'the preferred',
        older({ preferredAudioLanguage: 'ja' }),
        ['ja', 'en', 'original', 'fr'],
      ],
      [
        'the alternative',
        older({ fallbackAudioLanguage: 'it' }),
        ['de', 'it', 'original', 'fr'],
      ],
      [
        'no alternative',
        older({ fallbackAudioLanguage: 'de' }),
        ['de', 'original', 'fr'],
      ],
      // The app of 1.13 sends back all that it read, with its change.
      [
        'the preferred, with the list it does not know',
        { ...HERS, preferredAudioLanguage: 'ja' },
        ['ja', 'en', 'original', 'fr'],
      ],
    ])(
      'an app from before saves %s, and the rest stays',
      async (_what, write, audioLanguages) => {
        const fixture = useFixture()
        await fixture.ok(audioProfileSet({ person, profile: HERS }))
        await fixture.ok(audioProfileSet({ person, profile: write }))
        expect(await read(fixture)).toMatchObject({
          audioLanguages,
          onlyAudioLanguages: true,
          subtitleLanguage: 'pt-BR',
          subtitleFallbacks: ['es', 'en'],
          onlySubtitleLanguages: true,
        })
      },
    )

    test('the list changed beside the pair as it was read: the list holds', async () => {
      const fixture = useFixture()
      await fixture.ok(audioProfileSet({ person, profile: HERS }))
      await fixture.ok(
        audioProfileSet({
          person,
          profile: { ...HERS, audioLanguages: ['fr', 'de'] },
        }),
      )
      expect(await read(fixture)).toMatchObject({
        audioLanguages: ['fr', 'de'],
        preferredAudioLanguage: 'fr',
        fallbackAudioLanguage: 'de',
      })
    })

    test('two changes in a row, the second made before the first was answered: the last list holds whole (#3936)', async () => {
      const fixture = useFixture()
      const {
        preferredAudioLanguage: _preferred,
        fallbackAudioLanguage: _fallback,
        ...hers
      } = DEFAULT_AUDIO_PROFILE
      for (const audioLanguages of [
        ['original', 'en', 'pt-BR'],
        ['original', 'pt-BR', 'en'],
        ['pt-BR', 'original', 'en'],
      ])
        await fixture.ok(
          audioProfileSet({ person, profile: { ...hers, audioLanguages } }),
        )
      expect(await read(fixture)).toMatchObject({
        audioLanguages: ['pt-BR', 'original', 'en'],
        preferredAudioLanguage: 'pt-BR',
        fallbackAudioLanguage: 'en',
      })
    })

    test.each([
      { audioLanguages: [] },
      { audioLanguages: ['en', 'en'] },
      { audioLanguages: ['xx'] },
      { audioLanguages: 'en' },
      { onlyAudioLanguages: 'sim' },
      { onlySubtitleLanguages: 1 },
    ])('refuses %j', async (fields) => {
      const result = await useFixture().run(
        audioProfileSet({
          person,
          profile: { ...DEFAULT_AUDIO_PROFILE, ...fields },
        }),
      )
      expect(result.exitCode).toBe(2)
    })
  })

  test('Avatar: she chooses one under Perfil, it stays in her file, and null gives her initial back (#1951)', async () => {
    const fixture = useFixture()
    const chosen = await fixture.ok(
      avatarSet({ person: 'iara', avatar: 'fox' }),
    )
    expect(chosen).toEqual({ person: 'iara', avatar: 'fox', new: true })
    expect(frontmatter(fixture, 'iara').avatar).toBe('fox')
    expect(await fixture.ok(audioProfile({ person: 'iara' }))).toMatchObject({
      avatar: 'fox',
    })
    expect(
      (await fixture.ok(avatarSet({ person: 'iara', avatar: 'fox' }))).new,
    ).toBe(false)

    await fixture.ok(avatarSet({ person: 'iara', avatar: null }))
    expect(frontmatter(fixture, 'iara').avatar).toBeUndefined()
    expect(
      await fixture.ok(audioProfile({ person: 'iara' })),
    ).not.toHaveProperty('avatar')

    const odd = await fixture.run(
      avatarSet({ person: 'iara', avatar: '../segredo' }),
    )
    expect(odd.exitCode).toBe(2)
  })

  test('Perfil de reprodução: saving the same profile writes nothing, and the default leaves the file clean', async () => {
    const fixture = useFixture()
    const profile = {
      ...DEFAULT_AUDIO_PROFILE,
      subtitleScale: 87.5,
      subtitleSize: 'small',
    }

    expect(
      (await fixture.ok(audioProfileSet({ person: 'iara', profile }))).new,
    ).toBe(true)
    expect(plain(frontmatter(fixture, 'iara').audio_profile)).toEqual({
      subtitle_scale: 87.5,
    })
    expect(
      (await fixture.ok(audioProfileSet({ person: 'iara', profile }))).new,
    ).toBe(false)

    await fixture.ok(
      audioProfileSet({ person: 'iara', profile: DEFAULT_AUDIO_PROFILE }),
    )
    expect(frontmatter(fixture, 'iara').audio_profile).toBeUndefined()
  })

  test('Aparência da legenda: Padrão is orange yellow, outlined in black and boxless; every field is kept', async () => {
    const fixture = useFixture()
    expect(DEFAULT_AUDIO_PROFILE).toMatchObject(LOOK.standard)
    const appearance = {
      subtitleScale: 112.5,
      subtitleColor: '#ff5252',
      subtitleEdge: 'outline',
      subtitleEdgeWidth: 180,
      subtitleEdgeColor: '#0D2B52',
      subtitleBackground: 33,
      subtitleBackgroundColor: '#FFFFFF',
      subtitleFont: 'serif',
      subtitlePosition: '41%',
    }
    await fixture.ok(subtitleAppearanceSet({ person: 'iara', appearance }))
    expect(plain(frontmatter(fixture, 'iara').audio_profile)).toEqual({
      subtitle_scale: 112.5,
      subtitle_color: '#FF5252',
      subtitle_edge_width: 180,
      subtitle_edge_color: '#0D2B52',
      subtitle_background: 33,
      subtitle_background_color: '#FFFFFF',
      subtitle_font: 'serif',
      subtitle_position: '41%',
    })
    expect(await lookKept(fixture)).toMatchObject({
      ...appearance,
      subtitleColor: '#FF5252',
    })
  })

  test('a look saved before the sliders reads the same, white is the new default, and the next save writes today’s fields', async () => {
    for (const { kept, look } of LOOK.saved) {
      const fixture = useFixture()
      keepProfile(
        fixture,
        Object.entries(kept)
          // The file never held the default of then.
          .filter(([, value]) => value !== 'white' && value !== 'medium')
          .map(([field, value]) => `  ${snake(field)}: ${value}`),
      )
      expect(await lookKept(fixture)).toMatchObject({
        ...LOOK.standard,
        ...look,
      })
      await fixture.ok(
        subtitleAppearanceSet({
          person: 'iara',
          appearance: { subtitleEdgeWidth: 200 },
        }),
      )
      const saved = plain(frontmatter(fixture, 'iara').audio_profile)
      expect(saved).toMatchObject({ subtitle_edge_width: 200 })
      expect(saved).not.toHaveProperty('subtitle_size')
      expect(saved).not.toHaveProperty('subtitle_style')
      expect(await lookKept(fixture)).toMatchObject({
        ...LOOK.standard,
        ...look,
        subtitleEdgeWidth: 200,
      })
    }
  })

  test('an app from before reads the nearest size and colour it knows', async () => {
    const fixture = useFixture()
    for (const { look, size, style } of LOOK.before) {
      await fixture.ok(
        subtitleAppearanceSet({
          person: 'iara',
          appearance: { ...LOOK.standard, ...look },
        }),
      )
      expect(await lookKept(fixture)).toMatchObject({
        subtitleSize: size,
        subtitleStyle: style,
      })
    }
  })

  test.each(LOOK.written)(
    'an app from before writes: $name',
    async ({ look, write, after }) => {
      const kept = { ...LOOK.standard, ...look }
      const expected = { ...LOOK.standard, ...after }
      const known = [
        'subtitleSize',
        'subtitleStyle',
        'subtitleEdge',
        'subtitleBackground',
        'subtitleFont',
        'subtitlePosition',
      ] as const
      // Its player sends the six fields of then, and its Reprodução the whole
      // profile it read, with what it does not know.
      for (const whole of [false, true]) {
        const fixture = useFixture()
        await fixture.ok(
          subtitleAppearanceSet({ person: 'iara', appearance: kept }),
        )
        const read = await lookKept(fixture)
        const sent = { ...read, ...write }
        await fixture.ok(
          whole
            ? audioProfileSet({ person: 'iara', profile: sent })
            : subtitleAppearanceSet({
                person: 'iara',
                appearance: Object.fromEntries(
                  known.map((field) => [field, sent[field]]),
                ),
              }),
        )
        expect(await lookKept(fixture)).toMatchObject(expected)
      }
    },
  )

  test('a profile an app read before the new default does not bring white back when it saves', async () => {
    const fixture = useFixture()
    const before = {
      preferredAudioLanguage: 'original',
      fallbackAudioLanguage: 'en',
      subtitleLanguage: 'es',
      subtitlesOnlyWhenAudioDiffers: true,
      subtitleSize: 'medium',
      subtitleStyle: 'white',
      subtitleEdge: 'outline',
      subtitleBackground: 0,
      subtitleFont: 'sans',
      subtitlePosition: 'bottom',
    }
    await fixture.ok(audioProfileSet({ person: 'iara', profile: before }))
    expect(await lookKept(fixture)).toMatchObject({
      ...LOOK.standard,
      subtitleLanguage: 'es',
    })
  })

  test('an anime audio choice survives older clients and can follow the usual audio again', async () => {
    const fixture = useFixture()
    const save = (animeAudio?: string) =>
      fixture.run(
        audioProfileSet({
          person: 'iara',
          profile: {
            ...DEFAULT_AUDIO_PROFILE,
            audioLanguages: ['es', 'en'],
            preferredAudioLanguage: 'es',
            animeAudio,
          },
        }),
      )
    const read = async () =>
      (await fixture.ok(audioProfile({ person: 'iara' }))).profile
    await save('dubbed')
    await save()
    expect(await read()).toMatchObject({
      preferredAudioLanguage: 'es',
      animeAudio: 'dubbed',
    })
    await save('subtitled')
    expect((await read()).animeAudio).toBe('subtitled')
    expect((await save('bad')).exitCode).toBe(2)
    await save('default')
    expect((await read()).animeAudio).toBeUndefined()
  })

  test('a look out of its range or with no real colour is refused', async () => {
    const fixture = useFixture()
    for (const [field, value, says] of [
      ['subtitleScale', 201, 'tamanho da legenda'],
      ['subtitleScale', '100', 'tamanho da legenda'],
      ['subtitleEdgeWidth', 0, 'espessura do contorno'],
      ['subtitleBackground', 101, 'fundo da legenda'],
      ['subtitleBackground', 12.5, 'fundo da legenda'],
      ['subtitleColor', 'red', 'cor da legenda'],
      ['subtitleEdgeColor', '#FFF', 'cor da legenda'],
      ['subtitleBackgroundColor', '#0000000', 'cor da legenda'],
      ['subtitlePosition', '4%', 'altura da legenda'],
    ] as const) {
      const odd = await fixture.run(
        subtitleAppearanceSet({
          person: 'iara',
          appearance: { [field]: value },
        }),
      )
      expect(odd.exitCode).toBe(2)
      expect(JSON.stringify(odd.output)).toContain(says)
    }
  })

  test('theme belongs to a Pessoa, survives an older client and can follow the system again', async () => {
    const fixture = useFixture()
    const save = (theme?: string) =>
      fixture.ok(
        audioProfileSet({
          person: 'iara',
          profile: { ...DEFAULT_AUDIO_PROFILE, theme },
        }),
      )
    const read = async () =>
      (await fixture.ok(audioProfile({ person: 'iara' }))).profile.theme
    await save('light')
    await save()
    expect(await read()).toBe('light')
    await save('dark')
    expect(await read()).toBe('dark')
    await save('system')
    expect(await read()).toBeUndefined()
    const invalid = await fixture.run(
      audioProfileSet({
        person: 'iara',
        profile: { ...DEFAULT_AUDIO_PROFILE, theme: 'blue' },
      }),
    )
    expect(invalid.exitCode).toBe(2)
  })

  test('a custom subtitle height survives a profile read', async () => {
    const fixture = useFixture()
    await fixture.ok(
      audioProfileSet({
        person: 'iara',
        profile: { ...DEFAULT_AUDIO_PROFILE, subtitlePosition: '38%' },
      }),
    )
    expect(
      (await fixture.ok(audioProfile({ person: 'iara' }))).profile
        .subtitlePosition,
    ).toBe('38%')
  })

  test('Aparência da legenda: the player saves only the appearance and keeps the rest of her profile', async () => {
    const fixture = useFixture()
    await fixture.ok(
      audioProfileSet({
        person: 'iara',
        profile: { ...DEFAULT_AUDIO_PROFILE, subtitleLanguage: 'es' },
      }),
    )
    const saved = await fixture.ok(
      subtitleAppearanceSet({
        person: 'iara',
        appearance: { subtitleColor: '#FFEB3B', subtitleEdge: 'shadow' },
      }),
    )
    expect(saved.new).toBe(true)
    expect(
      (await fixture.ok(audioProfile({ person: 'iara' }))).profile,
    ).toEqual({
      ...DEFAULT_AUDIO_PROFILE,
      subtitleLanguage: 'es',
      subtitleColor: '#FFEB3B',
      subtitleEdge: 'shadow',
    })
    const language = await fixture.run(
      subtitleAppearanceSet({
        person: 'iara',
        appearance: { subtitleLanguage: 'en' },
      }),
    )
    expect(JSON.stringify(language.output)).toContain(
      'não é da aparência da legenda',
    )
  })

  test('Perfil de reprodução: rejects an unsupported language and subtitle style', async () => {
    const fixture = useFixture()
    const result = await fixture.run(
      audioProfileSet({
        person: 'iara',
        profile: { ...DEFAULT_AUDIO_PROFILE, preferredAudioLanguage: 'xx' },
      }),
    )

    expect(result.exitCode).toBe(2)
    expect(JSON.stringify(result.output)).toContain('idioma')

    const invalidStyle = await fixture.run(
      audioProfileSet({
        person: 'iara',
        profile: { ...DEFAULT_AUDIO_PROFILE, subtitleStyle: 'purple' },
      }),
    )
    expect(invalidStyle.exitCode).toBe(2)
    expect(JSON.stringify(invalidStyle.output)).toContain('estilo de legenda')
  })
})
