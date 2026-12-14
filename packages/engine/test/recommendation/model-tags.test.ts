import {
  appendFileSync,
  cpSync,
  writeFileSync,
  existsSync,
  readFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { expect, test, describe } from 'vite-plus/test'
import {
  personVeto,
  rebuild,
  type Recommendation,
  type RecommendRequest,
  billboardModel,
  recommendSession,
  popularTags,
  searchTags,
  sessionRedoRequest,
  consult,
  panelSliders,
  expandSeed,
  filmDetails,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture, suiteFixture } from '../fixture.ts'
import {
  addModelTags,
  engineRecommendation,
  titles,
  film,
  weightsWith,
  withoutPosterWarning,
} from './support.ts'

// Model tags

// The Tags do modelo (#390): the tone of a film without a genome, read by
// Claude Code subagents. They pull the Clima and count in the Parecido like
// the genome from `[model_tags] min_confidence` (0.5, as a genome 0.6), and
// remove a film (Veto by group, `no_mood`) only from `min_removal` (0.7).
// Never a Fato nor a line.
//
// The six films of `tests/fixture/model_tags` are the only ones from 2026:
// Riso Solto (Comedy; funny 0.8, comedy 0.7, silly 0.75, goofy 0.65), Meio
// Riso (Comedy; funny 0.45, silly 0.6, suspense 0.45), Noite Escura
// (Thriller; dark 0.75, grim 0.6, tense 0.55, suspense 0.7), Sem Tags
// (Drama; none), Riso Frouxo (Comedy; funny 0.7, comedy 0.6) and Noite Fria
// (Thriller; suspense 0.65, funny 0.45). More votes from the first to the
// last.

const ask = (
  fixture: Fixture,
  request: Partial<RecommendRequest> = {},
): Promise<Recommendation> =>
  engineRecommendation(fixture, {
    attendees: ['teo'],
    since: 2026,
    count: 10,
    ...request,
  })

const allLines = (out: Recommendation) =>
  out.films.flatMap((film) => film.filmLines.map((line) => line.text))

test('a model tag from 0.5 pulls the Clima without a line or a Fato', async () => {
  const fixture = useFixture()
  await addModelTags(fixture)

  const plain = await ask(fixture)
  const funny = await ask(fixture, { moods: ['pra rir'] })

  expect(titles(plain)).toEqual([
    'Noite Fria',
    'Riso Frouxo',
    'Sem Tags',
    'Noite Escura',
    'Meio Riso',
    'Riso Solto',
  ])
  // funny 0.7, silly 0.6 and funny 0.8 pull, by votes; Noite Fria's funny
  // 0.45 does not.
  expect(titles(funny)).toEqual([
    'Riso Frouxo',
    'Meio Riso',
    'Riso Solto',
    'Noite Fria',
    'Sem Tags',
    'Noite Escura',
  ])
  expect(allLines(funny).filter((text) => text.includes('Clima'))).toEqual([])
  expect(funny.films.every((film) => film.onlyGuesses)).toBe(true)
})

test('a Veto to a tag group removes by a model tag only from 0.7', async () => {
  const fixture = useFixture()
  await addModelTags(fixture)
  await fixture.ok(
    personVeto({
      person: 'teo',
      text: 'não quer comédia boba',
      target: 'silly_comedy',
      group: true,
    }),
  )

  const out = await ask(fixture)

  // silly 0.75 removes Riso Solto; Meio Riso's silly 0.6 does not.
  expect(titles(out)).toEqual([
    'Noite Fria',
    'Riso Frouxo',
    'Sem Tags',
    'Noite Escura',
    'Meio Riso',
  ])
  // Before the year: Turma do Recreio and Piada Pronta too (vetoes.test.ts).
  expect(out.vetoes).toMatchObject([
    { person: 'teo', target: 'silly_comedy', filmsRemoved: 3 },
  ])
})

test('"Nada de um Clima" removes by a model tag only from 0.7', async () => {
  const fixture = useFixture()
  await addModelTags(fixture)

  const noDark = await ask(fixture, { noMoods: ['sombrio'] })
  const noTense = await ask(fixture, { noMoods: ['tenso'] })

  // dark 0.75 removes Noite Escura; its tense 0.55 and suspense 0.7 count
  // for "nada tenso" only through suspense, and Noite Fria's 0.65 stays.
  expect(titles(noDark)).not.toContain('Noite Escura')
  expect(titles(noTense)).toEqual([
    'Noite Fria',
    'Riso Frouxo',
    'Sem Tags',
    'Meio Riso',
    'Riso Solto',
  ])
})

test('a model tag from 0.5 counts in the Parecido like the genome, with no theme', async () => {
  const fixture = useFixture()
  await addModelTags(fixture)

  // Dia de Feira has suspense 0.8 in the genome.
  const fromGenome = await ask(fixture, { similar: ['tt9001101'] })
  const fromModel = await ask(fixture, { similar: ['tt9043103'] })

  // suspense 0.7 and 0.65 count as a genome 0.6; Meio Riso's 0.45 does not.
  expect(titles(fromGenome)).toEqual(['Noite Fria', 'Noite Escura'])
  expect(titles(fromModel)).toEqual(['Noite Fria'])
  expect(
    allLines(fromGenome).filter((text) => text.startsWith('parecido')),
  ).toEqual(['parecido com Dia de Feira', 'parecido com Dia de Feira'])
  expect(allLines(fromModel)).toContain('parecido com Noite Escura')
})

test('a show reads its model tags like a film without a genome (#511)', async () => {
  const fixture = useFixture()
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  // The tone the shows' batch gives Estação Norte: heartwarming 0.8, of the
  // leve Clima.
  appendFileSync(
    join(catalog, 'tags_do_modelo.csv'),
    'filme_id,tag,confianca\ntt9050703,heartwarming,0.8\n',
  )
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  const shows = (moods: ReadonlyArray<string>) =>
    engineRecommendation(fixture, {
      attendees: ['teo'],
      count: 10,
      kind: 'show',
      moods: [...moods],
    })

  const plain = await shows([])
  const light = await shows(['leve'])

  expect(titles(plain).at(-1)).toBe('Estação Norte')
  expect(titles(light)[0]).toBe('Estação Norte')
  expect(allLines(light).filter((text) => text.includes('Clima'))).toEqual([])
})

// Tags

// A request by any tag or subgenre (#587): `tags` pulls the film one of
// them backs, as a Clima tag does, and `onlyTags` keeps only those films.
// In the fixture, Dia de Feira has "enemies to lovers" from 3 MovieLens users;
// Outro Dia Qualquer, tied with it on taste, ranks above it without the tag
// (more votes). See the fixture's LEIAME.

const tagsAsk = (
  fixture: Fixture,
  fields: Partial<RecommendRequest> = {},
): Promise<Recommendation> =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 50,
    ...fields,
  })

describe('a tag asked for', () => {
  test('pulls the film with that own tag above one without it', async () => {
    const fixture = useFixture()
    const without = titles(await tagsAsk(fixture))
    const out = await tagsAsk(fixture, { tags: ['Enemies to Lovers'] })
    const pulled = titles(out)

    expect(without.indexOf('Outro Dia Qualquer')).toBeLessThan(
      without.indexOf('Dia de Feira'),
    )
    expect(pulled.indexOf('Dia de Feira')).toBeLessThan(
      pulled.indexOf('Outro Dia Qualquer'),
    )
    expect([...pulled].sort()).toEqual([...without].sort())
    // The line says the tag by its label in config/tag_labels.toml.
    expect(
      film(out, 'Dia de Feira').filmLines.map((l) => [l.text, l.contribution]),
    ).toContainEqual(['tag: de inimigos a amantes', 0.18])
  })
})

describe('a tag that is an IMDb genre', () => {
  test('backs a film by its IMDb genre when no own tag or Wikidata genre does', async () => {
    const out = await tagsAsk(useFixture(), { tags: ['Romance'] })

    const lines = out.films.flatMap((f) =>
      f.filmLines
        .filter((l) => l.text === 'tag: romance')
        .map((l) => [f.title, l.source]),
    )
    expect(lines).toEqual([
      ['Maré Baixa', 'IMDb'],
      ['Carta de Amor', 'Wikidata'],
      ['Baile de Formatura', 'IMDb'],
    ])
  })

  test('onlyTags keeps the films of either tag, by IMDb or Wikidata genre', async () => {
    const out = await tagsAsk(useFixture(), { onlyTags: ['Romance', 'Terror'] })

    expect(titles(out)).toEqual([
      'Maré Baixa',
      'Explosão Final',
      'Porão Escuro',
      'A Casa do Fim',
      'Carta de Amor',
      'Baile de Formatura',
    ])
  })
})

describe('only the films of a tag', () => {
  test('onlyTags removes every film the tag does not back', async () => {
    const out = await tagsAsk(useFixture(), { onlyTags: ['enemies to lovers'] })

    expect(titles(out)).toEqual(['Dia de Feira'])
    expect(out.constraints['only_tag']).toMatchObject({
      tags: ['enemies to lovers'],
    })
  })

  test('a tag outside the vocabulary is a warning and removes nothing', async () => {
    const fixture = useFixture()
    const out = await tagsAsk(fixture, { onlyTags: ['no such tag here'] })

    expect(titles(out)).toEqual(titles(await tagsAsk(fixture)))
    expect(out.warnings).toContain(
      "a tag 'no such tag here' não está no vocabulário e ficou de fora.",
    )
  })
})

describe('the tag search', () => {
  test('finds a tag by its English name, once over all sources', async () => {
    const { tags } = await useFixture().ok(searchTags({ query: 'FEEL good' }))

    expect(tags).toEqual([
      {
        name: 'feel-good',
        label: 'alto astral',
        sources: ['genome', 'movielens'],
      },
      { name: 'feel good movie', label: 'alto astral', sources: ['genome'] },
    ])
  })

  test('finds a tag by letters in the middle of a word, after the starts', async () => {
    const { tags } = await useFixture().ok(searchTags({ query: 'omanc' }))

    expect(tags.map((t) => t.name)).toEqual(['Romance'])
  })

  test('refuses a query too short and a limit out of range', async () => {
    const fixture = useFixture()
    const short = await fixture.run(searchTags({ query: 'a' }))
    const limit = await fixture.run(searchTags({ query: 'feel', limit: 0 }))

    for (const out of [short, limit])
      expect(out).toMatchObject({
        exitCode: 2,
        output: { error: { code: 'invalid_usage' } },
      })
  })

  test('finds "enemies to lovers" by its pt-BR label', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '["enemies to lovers"]\nlabel = "de inimigos a amantes"\n\n[funny]\nhidden = true\n',
    )

    const found = await fixture.ok(searchTags({ query: 'inimigos' }))
    expect(found.tags).toEqual([
      {
        name: 'enemies to lovers',
        label: 'de inimigos a amantes',
        sources: ['movielens'],
      },
    ])
    expect((await fixture.ok(searchTags({ query: 'funny' }))).tags).toEqual([])
    const out = await tagsAsk(fixture, { onlyTags: ['de inimigos a amantes'] })
    expect(titles(out)).toEqual(['Dia de Feira'])
  })

  test('finds a tag by the start of its pt-BR label alone (#933)', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '[writers]\nlabel = "escritores"\n',
    )

    const found = await fixture.ok(searchTags({ query: 'escri' }))
    expect(found.tags).toEqual([
      expect.objectContaining({ name: 'writers', label: 'escritores' }),
    ])
  })

  test('the same tag by its name and its label is asked once', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '["enemies to lovers"]\nlabel = "de inimigos a amantes"\n\n[writers]\nhidden = false\n',
    )

    const out = await tagsAsk(fixture, {
      tags: ['enemies to lovers', 'de inimigos a amantes'],
    })
    expect(
      film(out, 'Dia de Feira').filmLines.filter((l) =>
        l.text.startsWith('tag:'),
      ),
    ).toEqual([expect.objectContaining({ text: 'tag: de inimigos a amantes' })])
    expect((await fixture.ok(searchTags({ query: 'writers' }))).tags).toEqual([
      expect.objectContaining({ name: 'writers', label: null }),
    ])
  })
})

describe('a tag in the Session', () => {
  test('the Falta says which tag ran out, and a redo asks for it again', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({
        attendees: ['dono'],
        count: 3,
        onlyTags: ['enemies to lovers'],
      }),
    )

    expect(opened.films.map((f) => f.title)).toEqual(['Dia de Feira'])
    expect(opened.shortfall).toEqual({
      asked: 3,
      found: 1,
      similar: [],
      relaxed: [],
      tags: ['enemies to lovers'],
    })
    const request = await fixture.ok(sessionRedoRequest(opened.session.id))
    expect(request.onlyTags).toEqual(['enemies to lovers'])
    const board = await fixture.ok(
      billboardModel({ session: opened.session.id }),
    )
    expect(board.shortfall).toBe(
      'Acabaram os filmes com a tag enemies to lovers: veio 1 dos 3 filmes pedidos.',
    )
  })
})

describe('several tags in the Session', () => {
  test("the Cartaz's top names every tag asked for and every tag kept", async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({
        attendees: ['dono'],
        count: 3,
        tags: ['Romance', 'enemies to lovers'],
        onlyTags: ['Romance', 'Comedy'],
      }),
    )
    const board = await fixture.ok(
      billboardModel({ session: opened.session.id }),
    )

    expect(board.request.parts).toEqual(
      expect.arrayContaining([
        'tags Romance, enemies to lovers',
        'só as tags Romance ou Comedy',
      ]),
    )
  })
})

describe('the popular tags', () => {
  test('are the own tags of the most Candidatos, most first, ties by name', async () => {
    const { tags } = await useFixture().ok(popularTags({ limit: 3 }))

    expect(tags).toEqual([
      { name: 'writers', label: 'escritores', films: 3 },
      { name: 'road trip', label: 'viagem de carro', films: 2 },
      { name: 'teen', label: 'adolescentes', films: 2 },
    ])
  })

  test('leave out the genres and the Climas, which the chips offer (#1097)', async () => {
    const names = (await useFixture().ok(popularTags({ limit: 50 }))).tags.map(
      (tag) => tag.name,
    )

    // family is an IMDb genre; feel-good is a tag of leve, suspense of tenso
    expect(names).not.toContain('family')
    expect(names).not.toContain('feel-good')
    expect(names).not.toContain('suspense')
  })

  test('leave out a tag that names a list or an award, and the ones under it', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'popular_tags.toml'),
      'lists = ["writers", "road"]\n',
    )

    const names = (await fixture.ok(popularTags({ limit: 50 }))).tags.map(
      (tag) => tag.name,
    )
    expect(names).not.toContain('writers')
    expect(names).not.toContain('road trip')
    expect(names).toContain('teen')
  })

  test('leave out a tag whose label names an award (#1239)', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '["road trip"]\nlabel = "vencedor do Oscar"\n',
    )

    const names = (await fixture.ok(popularTags({ limit: 50 }))).tags.map(
      (tag) => tag.name,
    )
    expect(names).not.toContain('road trip')
    expect(names).toContain('teen')
  })

  test('leave out a hidden tag and carry the pt-BR label', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '[writers]\nhidden = true\n\n[boring]\nlabel = "chato"\n',
    )

    const { tags } = await fixture.ok(popularTags())
    expect(tags.slice(0, 2)).toEqual([
      { name: 'boring', label: 'chato', films: 2 },
      { name: 'road trip', label: null, films: 2 },
    ])
    expect(tags.map((tag) => tag.name)).not.toContain('writers')
  })

  test('refuse a limit out of range', async () => {
    const out = await useFixture().run(popularTags({ limit: 0 }))
    expect(out.exitCode).toBe(2)
  })
})

// Moods

// `tests/test_clima.py`: the Clima of the request and the group-or-alone
// signal, film lines with no Pessoa. In the fixture, films 1101 to 1110
// have MovieLens tags, Tag Genome scores and genres; all have the same weak
// Evidence for Bruno and Iara (neighbours of O Farol de Areia), so they tie
// on taste. See the fixture's LEIAME.

const moodsAsk = (
  fixture: Fixture,
  moods: string[] = [],
  attendees: string[] = ['dono'],
): Promise<Recommendation> =>
  engineRecommendation(fixture, {
    attendees,
    count: 50,
    moods,
  } satisfies RecommendRequest)

const lines = (out: Recommendation, title: string) =>
  film(out, title).filmLines.map((l) => [l.text, l.strength, l.kind])

describe('the Clima', () => {
  test('a Clima asked for gives a film line with the tag that backs it', async () => {
    const fixture = useFixture()
    const [line] = film(
      await moodsAsk(fixture, ['leve']),
      'Dia de Feira',
    ).filmLines

    expect(line).toEqual({
      person: null,
      text: 'Clima leve: 14 usuários do MovieLens marcaram o filme com a tag "feel-good"',
      source: 'MovieLens ml-32m',
      date: '2023-10-13',
      strength: 'strong',
      kind: 'review',
      factId: line?.factId,
      contribution: 0.3,
    })
    const ids = await fixture.ok(
      consult(
        "SELECT fato_id FROM tags_movielens WHERE filme_id = 'tt9001101'",
      ),
    )
    expect(ids.rows.map(([id]) => id)).toContain(line?.factId)
  })

  test('a Clima pulls the film up and removes none', async () => {
    // Dia de Feira and Outro Dia Qualquer tie on Bruno's taste; the second
    // has more votes.
    const fixture = useFixture()
    const without = titles(await moodsAsk(fixture))
    const light = titles(await moodsAsk(fixture, ['leve']))

    expect(without.indexOf('Outro Dia Qualquer')).toBeLessThan(
      without.indexOf('Dia de Feira'),
    )
    expect(light.indexOf('Dia de Feira')).toBeLessThan(
      light.indexOf('Outro Dia Qualquer'),
    )
    expect([...light].sort()).toEqual([...without].sort())
  })

  test('without a Clima there is no Clima line', async () => {
    const out = await moodsAsk(useFixture())

    expect(out.moods).toEqual([])
    expect(
      out.films.some((f) =>
        f.filmLines.some((l) => l.text.startsWith('Clima')),
      ),
    ).toBe(false)
  })
})

describe('the Clima', () => {
  test("the Clima line's strength follows the review ruler", async () => {
    const out = await moodsAsk(useFixture(), ['leve'])

    expect(lines(out, 'Tarde de Domingo')).toEqual([
      [
        'Clima leve: 5 usuários do MovieLens marcaram o filme com a tag "feel-good"',
        'moderate',
        'review',
      ],
    ])
    // Only 2 users gave "feel-good" to Bolo de Fubá: the Tag Genome counts.
    expect(lines(out, 'Bolo de Fubá')).toEqual([
      [
        'Clima leve: relevância 0,85 da tag "feel-good" para o filme no Tag Genome',
        'moderate',
        'review',
      ],
    ])
    // Pipa no Céu: 0.70 on "feel-good" is weak; 0.50 on "feel good movie" is out.
    expect(lines(out, 'Pipa no Céu')).toEqual([
      [
        'Clima leve: relevância 0,70 da tag "feel-good" para o filme no Tag Genome',
        'weak',
        'review',
      ],
    ])
  })

  test("a user count at the ruler's limit already has the strength", async () => {
    const out = await moodsAsk(useFixture(), ['leve'])

    expect(lines(out, 'Quermesse')).toEqual([
      [
        'Clima leve: 10 usuários do MovieLens marcaram o filme com a tag "feel-good"',
        'strong',
        'review',
      ],
    ])
    expect(lines(out, 'Piquenique')).toEqual([
      [
        'Clima leve: 3 usuários do MovieLens marcaram o filme com a tag "feel-good"',
        'moderate',
        'review',
      ],
    ])
  })
})

describe('the Clima', () => {
  test('the genome relevance has two places cut, never past the threshold', async () => {
    // 0.799 reads "0,79", not "0,80".
    const out = await moodsAsk(useFixture(), ['tenso'])

    expect(lines(out, 'Dia de Feira')).toEqual([
      [
        'Clima tenso: relevância 0,80 da tag "suspense" para o filme no Tag Genome',
        'moderate',
        'review',
      ],
    ])
    expect(lines(out, 'Bolo de Fubá')).toEqual([
      [
        'Clima tenso: relevância 0,79 da tag "suspense" para o filme no Tag Genome',
        'weak',
        'review',
      ],
    ])
    expect(lines(out, 'Carnaval de Rua')).toEqual([
      [
        'Clima tenso: relevância 0,60 da tag "suspense" para o filme no Tag Genome',
        'weak',
        'review',
      ],
    ])
    expect(lines(out, 'Outro Dia Qualquer')).toEqual([])
  })

  test("a tag backs the Clima only among the film's own tags (#439)", async () => {
    // Bolo de Fubá has "feel-good" further above its genome mean than
    // "suspense": with one own tag, "suspense" no longer makes it tenso.
    // Dia de Feira's only genome tag is "suspense", and it stays.
    const fixture = useFixture()
    const out = await engineRecommendation(
      fixture,
      { attendees: ['dono'], count: 50, moods: ['tenso'] },
      weightsWith(fixture, 'genome_own_tags = 30', 'genome_own_tags = 1'),
    )

    expect(lines(out, 'Bolo de Fubá')).toEqual([])
    expect(lines(out, 'Dia de Feira')).toEqual([
      [
        'Clima tenso: relevância 0,80 da tag "suspense" para o filme no Tag Genome',
        'moderate',
        'review',
      ],
    ])
  })

  test("a MovieLens tag backs the Clima only among the film's most tagged (#439)", async () => {
    // Dia de Feira: 14 users gave "feel-good", 12 "funny". With one own
    // tag, "funny" no longer backs pra rir, and the comedy genre does.
    const fixture = useFixture()
    const out = await engineRecommendation(
      fixture,
      { attendees: ['dono'], count: 50, moods: ['leve', 'pra rir'] },
      weightsWith(fixture, 'movielens_own_tags = 10', 'movielens_own_tags = 1'),
    )

    expect(lines(out, 'Dia de Feira')).toEqual([
      [
        'Clima leve: 14 usuários do MovieLens marcaram o filme com a tag "feel-good"',
        'strong',
        'review',
      ],
      ['Clima pra rir: do gênero comédia cinematográfica', 'weak', 'metadata'],
    ])
  })

  test("the Clima's genre is weak metadata", async () => {
    const [line] = film(
      await moodsAsk(useFixture(), ['pra rir']),
      'Carnaval de Rua',
    ).filmLines

    expect([line?.text, line?.source, line?.strength, line?.kind]).toEqual([
      'Clima pra rir: do gênero comédia cinematográfica',
      'Wikidata',
      'weak',
      'metadata',
    ])
  })
})

describe('the Clima', () => {
  test('each Clima gives one line only, the strongest', async () => {
    // Dia de Feira has "feel-good" (14), "funny" (12) and is a comedy,
    // which is in both Climas.
    const out = await moodsAsk(useFixture(), ['leve', 'pra rir'])

    expect(out.moods).toEqual(['leve', 'pra rir'])
    expect(lines(out, 'Dia de Feira')).toEqual([
      [
        'Clima leve: 14 usuários do MovieLens marcaram o filme com a tag "feel-good"',
        'strong',
        'review',
      ],
      [
        'Clima pra rir: 12 usuários do MovieLens marcaram o filme com a tag "funny"',
        'strong',
        'review',
      ],
    ])
  })

  test('a Clima outside the vocabulary is left out with a warning', async () => {
    const out = await moodsAsk(useFixture(), ['Leve', 'épico'])

    expect(out.moods).toEqual(['leve'])
    const warnings = withoutPosterWarning(out.warnings)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain("'épico' não está no vocabulário")
    expect(warnings[0]).toContain('pra rir') // the warning lists the vocabulary
    expect(lines(out, 'Dia de Feira')[0]?.[0]?.startsWith('Clima leve:')).toBe(
      true,
    )
  })

  test('a Clima holds without accent or capitals', async () => {
    const out = await moodsAsk(useFixture(), ['ACAO', 'Pra-Rir'])

    expect(out.moods).toEqual(['ação', 'pra rir'])
    expect(withoutPosterWarning(out.warnings)).toEqual([])
  })
})

describe('the Clima', () => {
  test('a Tag Genome line brings its attribution', async () => {
    const fixture = useFixture()
    const withGenome = await moodsAsk(fixture, ['leve'])
    const withoutGenome = await moodsAsk(fixture)

    const credit = withGenome.attributions.filter(
      (a) => a.source === 'Tag Genome',
    )
    expect(credit).toHaveLength(1)
    expect(credit[0]?.text).toContain(
      'Tag Genome 2021, de Kotkov, Maslov e Neovius',
    )
    expect(credit[0]?.text).toContain('CC BY-NC 3.0')
    expect(
      withoutGenome.attributions.some((a) => a.source === 'Tag Genome'),
    ).toBe(false)
  })

  test('a Clima backs the film even with no Fact about the Presente', async () => {
    // Teo has no Nota, but Dia de Feira has a Fact about the Clima.
    const out = await moodsAsk(useFixture(), ['leve'], ['teo'])

    const [first] = out.films
    expect(first?.title).toBe('Dia de Feira')
    expect(first?.onlyGuesses).toBe(false)
    expect(first?.utility).toEqual({ teo: null })
    expect(first?.evidence['teo']?.[0]?.text).toBe('sem fato')
    expect(film(out, 'Outro Dia Qualquer').onlyGuesses).toBe(true)
  })
})

// Sessão Maldita has "so bad it's good" (12 users); Silêncio no Lago has
// "meditative" (12) and 0.90 of "slow" in the genome. No Clima asked.
describe('group or alone', () => {
  test('a Session alone gives a bonus to the film good alone', async () => {
    const out = await moodsAsk(useFixture())

    expect(lines(out, 'Silêncio no Lago')).toEqual([
      [
        'para ver sozinho: 12 usuários do MovieLens marcaram o filme com a tag "meditative"',
        'strong',
        'review',
      ],
    ])
    expect(lines(out, 'Sessão Maldita')).toEqual([])
    const order = titles(out)
    expect(order.indexOf('Silêncio no Lago')).toBeLessThan(
      order.indexOf('Outro Dia Qualquer'),
    )
    expect(order.indexOf('Outro Dia Qualquer')).toBeLessThan(
      order.indexOf('Sessão Maldita'),
    )
  })

  test('a Session in a group gives a bonus to the film good in a group', async () => {
    const out = await moodsAsk(useFixture(), [], ['dono', 'iara'])

    const [line] = film(out, 'Sessão Maldita').filmLines
    expect(line?.text).toBe(
      'para ver em grupo: 12 usuários do MovieLens marcaram o filme com a tag "so bad it\'s good"',
    )
    expect([line?.person, line?.strength, line?.contribution]).toEqual([
      null,
      'strong',
      0.05,
    ])
    expect(lines(out, 'Silêncio no Lago')).toEqual([])
    const order = titles(out)
    expect(order.indexOf('Sessão Maldita')).toBeLessThan(
      order.indexOf('Outro Dia Qualquer'),
    )
    expect(order.indexOf('Outro Dia Qualquer')).toBeLessThan(
      order.indexOf('Silêncio no Lago'),
    )
  })
})

// Films 53001 to 53004 have 900 votes, so they are Candidates only when the
// test lowers `min_votes` (see the fixture's LEIAME, #530).
describe('the Clima gated by IMDb genre (#530)', () => {
  const askLow = (fixture: Fixture, moods: string[]) =>
    engineRecommendation(
      fixture,
      { attendees: ['dono'], count: 200, moods },
      weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900'),
    )

  test('a war film with "tense" gets no tenso bonus; a Thriller does', async () => {
    const out = await askLow(useFixture(), ['tenso'])

    expect(lines(out, 'Trincheira Fria')).toEqual([])
    expect(lines(out, 'Cerco Noturno')).toEqual([
      [
        'Clima tenso: relevância 0,95 da tag "tense" para o filme no Tag Genome',
        'moderate',
        'review',
      ],
    ])
    // A film with no IMDb genre loaded keeps its tags.
    expect(lines(out, 'Dia de Feira')).toHaveLength(1)
  })

  test('a twist film gets no pra pensar bonus; a philosophical one does', async () => {
    const out = await askLow(useFixture(), ['pra pensar'])

    expect(lines(out, 'Labirinto de Espelhos')).toEqual([])
    // From 1963, it also carries the Época do grupo's line (#536).
    expect(
      lines(out, 'O Peso do Silêncio').filter(([text]) =>
        text?.startsWith('Clima'),
      ),
    ).toEqual([
      [
        'Clima pra pensar: relevância 0,90 da tag "philosophical" para o filme no Tag Genome',
        'moderate',
        'review',
      ],
    ])
  })
})

// Tone

// The Painel's Leve ↔ Pesado slider (#484): the bonus of the Clima leve or
// sombrio, times the step's number. In the fixture, Dia de Feira and Outro
// Dia Qualquer tie on the Dono's taste, and only Dia de Feira is leve
// ("feel-good" by 14 users); the six films of `tests/fixture/model_tags`
// have Noite Escura, the only sombrio one (dark 0.75 as a Tag do modelo).

const toneAsk = (fixture: Fixture, request: Partial<RecommendRequest>) =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 50,
    ...request,
  })

const leveLines = (fixture: Fixture, request: Partial<RecommendRequest>) =>
  toneAsk(fixture, request).then((out) =>
    film(out, 'Dia de Feira').filmLines.filter((l) =>
      l.text.startsWith('Clima leve'),
    ),
  )

describe('the slider Leve ↔ Pesado', () => {
  test('has 5 steps from the leve bonus ×2 to the sombrio ×2', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'tone')).toEqual({
      name: 'tone',
      label: 'Leve ↔ Pesado',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'bem leve', value: 2 },
        { step: 2, label: 'mais leve', value: 1 },
        { step: 3, label: 'tanto faz', value: 0 },
        { step: 4, label: 'mais pesado', value: -1 },
        { step: 5, label: 'bem pesado', value: -2 },
      ],
    })
  })

  test('the default step ranks as no panel at all', async () => {
    const fixture = useFixture()

    expect(await toneAsk(fixture, { panel: { tone: 3 } })).toEqual(
      await toneAsk(fixture, {}),
    )
  })

  test('step 1 puts the leve film above the one tied with it, with the Clima line', async () => {
    const fixture = useFixture()
    const plain = titles(await toneAsk(fixture, {}))
    const out = await toneAsk(fixture, { panel: { tone: 1 } })

    expect(plain.indexOf('Outro Dia Qualquer')).toBeLessThan(
      plain.indexOf('Dia de Feira'),
    )
    expect(titles(out).indexOf('Dia de Feira')).toBeLessThan(
      titles(out).indexOf('Outro Dia Qualquer'),
    )
    expect([...titles(out)].sort()).toEqual([...plain].sort())
    // The [mood] weight, 0.3, for a strong tag, twice.
    expect(film(out, 'Dia de Feira').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'Clima leve: 14 usuários do MovieLens marcaram o filme com a tag "feel-good"',
        contribution: 0.6,
      }),
    )
  })

  test('step 5 puts the sombrio film above the ones tied with it', async () => {
    const fixture = useFixture()
    await addModelTags(fixture)
    const request = { attendees: ['teo'], since: 2026, count: 10 }
    const plain = titles(await engineRecommendation(fixture, request))
    const heavy = titles(
      await engineRecommendation(fixture, { ...request, panel: { tone: 5 } }),
    )

    expect(plain.indexOf('Noite Escura')).toBeGreaterThan(0)
    expect(heavy[0]).toBe('Noite Escura')
    expect([...heavy].sort()).toEqual([...plain].sort())
  })

  test('step 2 with the leve chip ranks as the chip alone', async () => {
    const fixture = useFixture()
    const chip = await toneAsk(fixture, { moods: ['leve'] })
    const both = await toneAsk(fixture, { moods: ['leve'], panel: { tone: 2 } })

    expect(titles(both)).toEqual(titles(chip))
    expect(film(both, 'Dia de Feira').filmLines).toEqual(
      film(chip, 'Dia de Feira').filmLines,
    )
  })

  test('with the chip of the same end, the larger bonus counts, not the sum', async () => {
    const fixture = useFixture()

    expect(
      await leveLines(fixture, { moods: ['leve'], panel: { tone: 1 } }),
    ).toMatchObject([{ contribution: 0.6 }])
    expect(
      await leveLines(fixture, { moods: ['leve'], panel: { tone: 4 } }),
    ).toMatchObject([{ contribution: 0.3 }])
  })
})

// Tmdb keywords

// TMDB keywords as tags (#1404, map #1401). The fixture's
// `tests/fixture/tmdb_keywords` adds four recent Candidatos with keywords
// to a copy of the catalog: Volta ao Começo, Mesmo Dia de Novo and Outro
// Loop have no genome; Loop com Genoma has one. See the fixture's LEIAME.

/** The fixture rebuilt over a catalog copy with the films of
 * `tests/fixture/tmdb_keywords`. */
const withKeywords = async (fixture: Fixture): Promise<Fixture> => {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  for (const file of ['filmes.csv', 'genoma.csv', 'palavras_chave_tmdb.csv']) {
    const csv = readFileSync(
      join(ROOT, 'tests/fixture/tmdb_keywords', file),
      'utf8',
    )
    const target = join(catalog, file)
    appendFileSync(
      target,
      existsSync(target) ? csv.slice(csv.indexOf('\n') + 1) : csv,
    )
  }
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  return fixture
}

const keywords = suiteFixture(withKeywords)

/** The Dono's list of the recent films (2022 on: only the four). */
const recent = (
  fixture: Fixture,
  fields: Partial<RecommendRequest> = {},
): Promise<Recommendation> =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 10,
    since: 2022,
    ...fields,
  })

/** The film's lines whose text starts with `start`. */
const linesOf = (out: Recommendation, title: string, start: string) =>
  film(out, title)
    .filmLines.filter((l) => l.text.startsWith(start))
    .map((l) => [l.text, l.strength])

describe('the tag vocabulary', () => {
  test('a keyword joins the tag of the same name in the other sources, and a keyword only the TMDB has is a tag too', async () => {
    const fixture = keywords()

    const feelGood = await fixture.ok(searchTags({ query: 'feel good' }))
    const loop = await fixture.ok(searchTags({ query: 'time loop' }))

    expect(feelGood.tags[0]).toEqual({
      name: 'feel-good',
      label: 'alto astral',
      sources: ['genome', 'movielens', 'tmdb'],
    })
    expect(loop.tags).toEqual([
      { name: 'time loop', label: 'loop temporal', sources: ['tmdb'] },
    ])
  })

  test('a hidden keyword is not a tag', async () => {
    const fixture = keywords()

    const { tags } = await fixture.ok(searchTags({ query: 'stinger' }))

    expect(tags).toEqual([])
  })

  test('a keyword with no entry in tag_labels.toml is not a tag', async () => {
    const fixture = keywords()

    const { tags } = await fixture.ok(searchTags({ query: 'pocket universe' }))

    expect(tags).toEqual([])
  })
})

describe('a keyword backs a film with no genome', () => {
  test('a recent film gains a Clima through a keyword; the film with a genome keeps the genome', async () => {
    const out = await recent(keywords(), {
      moods: ['leve'],
    })

    expect(linesOf(out, 'Volta ao Começo', 'Clima leve')).toEqual([
      ['Clima leve: palavra-chave "alto astral" do TMDB', 'weak'],
    ])
    expect(linesOf(out, 'Loop com Genoma', 'Clima leve')).toEqual([])
    expect(titles(out)[0]).toBe('Volta ao Começo')
  })

  test('a tag asked for pulls the films whose keyword it is', async () => {
    const out = await recent(keywords(), {
      tags: ['loop temporal'],
    })

    for (const title of ['Volta ao Começo', 'Mesmo Dia de Novo', 'Outro Loop'])
      expect(linesOf(out, title, 'tag:')).toEqual([
        ['tag: loop temporal', 'weak'],
      ])
    expect(linesOf(out, 'Loop com Genoma', 'tag:')).toEqual([])
  })

  test('onlyTags keeps only the films whose keyword it is', async () => {
    const out = await recent(keywords(), {
      onlyTags: ['heist'],
    })

    expect([...titles(out)].sort()).toEqual([
      'Mesmo Dia de Novo',
      'Volta ao Começo',
    ])
  })

  test('only a Clima keeps the film whose keyword backs it, not the one with a genome', async () => {
    const out = await recent(keywords(), {
      onlyMoods: ['leve'],
    })

    expect(titles(out)).toEqual(['Volta ao Começo'])
  })
})

describe('the keywords in the Parecença', () => {
  test('films with no genome are similar by their keywords, the rarer in common first', async () => {
    const fixture = keywords()

    const tiles = await fixture.ok(
      expandSeed({ attendees: ['dono'], filmId: 'tt9140401', shown: [] }),
    )

    // Mesmo Dia de Novo shares "time loop" and "heist", Outro Loop only
    // "time loop"; "aftercreditsstinger" is on all four and weighs 0. Loop
    // com Genoma keeps the genome, with which it has nothing in common.
    expect(tiles.map((t) => t.id)).toEqual(['tt9140402', 'tt9140403'])
  })

  test('a Parecido with a recent film brings the films with its keywords', async () => {
    const out = await recent(keywords(), {
      similar: ['tt9140401'],
    })

    expect(titles(out)).toEqual(['Mesmo Dia de Novo', 'Outro Loop'])
  })

  test('the Parecido names the keywords in common by their label, never an unlabelled or hidden one', async () => {
    const out = await recent(keywords(), {
      similar: ['tt9140401'],
    })

    // "pocket universe" has no entry and "great" is hidden: both weigh in
    // the Parecença, and neither shows.
    expect(
      film(out, 'Mesmo Dia de Novo')
        .filmLines.filter((l) => l.text.startsWith('parecido com'))
        .map((l) => l.text),
    ).toEqual(['parecido com Volta ao Começo: assalto, loop temporal'])
  })
})

describe('the keywords in the Ficha técnica', () => {
  test('a film with no genome and no MovieLens tags shows its labelled keywords, the rarest first; a film with a genome, its genome', async () => {
    const fixture = keywords()

    const details = await fixture.ok(
      filmDetails({ films: ['tt9140401', 'tt9140404'] }),
    )

    // "aftercreditsstinger" is hidden; "feel good" has the label of
    // "feel-good", joined by the name.
    expect(details.map((d) => d.tags)).toEqual([
      [
        { tag: 'repeating day', label: 'dia que se repete' },
        { tag: 'feel good', label: 'alto astral' },
        { tag: 'heist', label: 'assalto' },
        { tag: 'time loop', label: 'loop temporal' },
      ],
      [{ tag: 'writers', label: 'escritores' }],
    ])
  })
})
