import * as names from '../python-names.ts'
import { rmSync } from 'node:fs'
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
  reloadPeople,
  Sqlite,
  type EngineServices,
  type Run,
  favoritesSet,
  personDelete,
  recommend,
  consult,
  filmCard,
  personRate,
  personRatingOf,
  personRatingsOf,
  personSeenOf,
  ratingProgress,
  ratingQueue,
  setupGuide,
  tasteSummary,
  answerBillboard,
  billboardText,
  castVotes,
  decidePairwise,
  pairwiseAnswers,
  recommendSession,
  REWATCH_TEXT,
  yamlToJson,
  type BillboardReply,
  recordFeedback,
  recordSeenBatch,
  seenCheck,
  importLetterboxd,
  personWatchlistOf,
  watchlistAdd,
  watchlistRemove,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'
import {
  weightsWith,
  engineRecommendation,
  film,
} from '../recommendation/support.ts'
import { zipOf } from '../imports/zip.ts'

const FAROL = 'tt9000101'

const IARA = { name: 'Iara', email: 'iara@example.org' }

// Actions

// The first `pessoa` actions and the Pessoa sync (ticket #87): the pytest
// twins are tests/test_pessoa.py (criar, ver, declarar, relatar and the
// sync; the `vetar` and `recomendar` parts wait for their tickets) and
// tests/test_pessoa_visto.py. Where Python rebuilt the database with
// `reconstruir`, these reload the Pessoas (`reloadPeople`), the loading
// step of a rebuild; what a Declarado does to a Recomendação comes with the
// Recomendação's port, so these check the rows it feeds.

// Sofia Rangel (Q9000018) directed Porão Escuro, A Casa do Fim and Risos de
// Domingo.
const SOFIA_RANGEL = 'Q9000018'
const COMEDY = 'Q9001802'
const DAVI_COUTO = 'Q9001803'

const BARULHO = 'tt9000501'
// Teo has no Nota in the fixture.
const PEQUENOS_MILAGRES = 'tt9000601'
const CASA_CHEIA = 'tt9000602'

const file = (slug: string) => doc('people', `${slug}.md`)

const read = (fixture: Fixture, slug: string) => fixture.docs.read(file(slug))

const frontmatter = (fixture: Fixture, slug: string) => {
  const text = read(fixture, slug)
  const value = parseYaml(text.slice(4, text.indexOf('\n---', 4)))
  return value instanceof Map ? Object.fromEntries(value) : value
}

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

/** Every row the Pessoa files feed, as a rebuild loads them. */
const PERSON_ROWS = [
  'SELECT slug, nome, dono FROM pessoas ORDER BY slug',
  'SELECT * FROM apelidos ORDER BY pessoa, apelido',
  'SELECT * FROM vetos ORDER BY fato_id',
  'SELECT * FROM perguntas_abertas ORDER BY fato_id',
  'SELECT * FROM declarados ORDER BY fato_id',
  'SELECT * FROM relatos ORDER BY fato_id',
  'SELECT * FROM notas ORDER BY fato_id',
  'SELECT * FROM ja_visto ORDER BY fato_id',
]

const personRows = (fixture: Fixture) =>
  Promise.all(PERSON_ROWS.map((sql) => query(fixture, sql)))

/** A Pessoa file with a Veto, an Ajuste, an open question and an import. */
const CAROL_WITH_LISTS = `---
name: Carol
aliases: []
vetoes:
- text: nada de comédia boba
  target: silly_comedy
  label: comédia boba
  date: 2026-01-05
adjustments:
- link: cast
  level: low
  date: 2026-01-06
open_questions:
- text: a Carol curte terror?
  subject: slow
  label: filme lento
  date: 2026-01-07
  skips: 1
imports:
- kind: letterboxd
  file: imports/carol.zip
  date: '2026-01-08'
  original: carol.zip
  sha256: abc
---
`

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
  test('creating a Pessoa writes her file with name and aliases', async () => {
    const fixture = useFixture()

    const created = await fixture.ok(
      personCreate({
        name: 'Ana Lima',
        aliases: ['Ana', 'Aninha'],
        slug: 'ana',
      }),
    )

    expect(created).toEqual({
      person: 'ana',
      name: 'Ana Lima',
      aliases: ['Ana', 'Aninha'],
      owner: false,
    })
    const front = frontmatter(fixture, 'ana')
    expect(front.name).toBe('Ana Lima')
    expect(front.aliases).toEqual(['Ana', 'Aninha'])
    expect(front.vetoes).toEqual([])
    expect(front).not.toHaveProperty('age')
    expect(
      await query(fixture, "SELECT * FROM apelidos WHERE pessoa = 'ana'"),
    ).toEqual([
      { pessoa: 'ana', apelido: 'Ana' },
      { pessoa: 'ana', apelido: 'Aninha' },
    ])
  })

  test('a Dono is created with her Google e-mail, in lower case', async () => {
    const fixture = useFixture()

    const created = await fixture.ok(
      personCreate({
        name: 'Luana',
        owner: true,
        email: ' Luana.Farias@Example.ORG ',
      }),
    )

    expect(created).toMatchObject({ person: 'luana', owner: true })
    expect(frontmatter(fixture, 'luana')).toMatchObject({
      owner: true,
      email: 'luana.farias@example.org',
    })
  })
})

describe('pessoa criar and ver', () => {
  test('ver finds the Pessoa by an alias', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personCreate({ name: 'Ana Lima', aliases: ['Aninha'], slug: 'ana' }),
    )

    const view = await fixture.ok(personView('aninha'))

    expect(view).toMatchObject({
      person: 'ana',
      name: 'Ana Lima',
      aliases: ['Aninha'],
      owner: false,
    })
  })

  test('the slug is the name without accents', async () => {
    const fixture = useFixture()

    const created = await fixture.ok(personCreate({ name: 'Léo Araújo' }))

    expect(created.person).toBe('leo-araujo')
    expect(read(fixture, 'leo-araujo')).toContain('name: Léo Araújo')
  })

  test('creating a Pessoa that exists is an error', async () => {
    const fixture = useFixture()

    const error = await errorOf(
      fixture,
      personCreate({ name: 'Outro Bruno', slug: 'bruno' }),
    )

    expect(error).toMatchObject({ exitCode: 1, code: 'person_exists' })
  })

  test('an unknown Pessoa is an error', async () => {
    const fixture = useFixture()

    const error = await errorOf(fixture, personView('fulano'))

    expect(error).toMatchObject({ exitCode: 1, code: 'unknown_person' })
  })

  test('"dono" is the Dono', async () => {
    const fixture = useFixture()

    const view = await fixture.ok(personView('dono'))

    expect(view).toMatchObject({ person: 'bruno', owner: true })
  })
})

describe('pessoa criar and ver', () => {
  test('ver shows the Notas of the Pessoa', async () => {
    const fixture = useFixture()

    const view = await fixture.ok(personView('dono'))

    expect(view.ratings).toHaveLength(11)
    expect(view.ratings).toContainEqual(
      expect.objectContaining({
        filmId: FAROL,
        title: 'O Farol de Areia',
        rating: 5,
        date: '2025-06-01',
        source: 'Letterboxd do Bruno',
        kind: 'rating',
      }),
    )
  })
})

describe('pessoa criar and ver', () => {
  test('ver shows everything known of the Pessoa', async () => {
    const fixture = useFixture()
    await ana(fixture)
    await fixture.ok(
      personState({
        person: 'ana',
        text: 'amo O Farol',
        target: FAROL,
        reaction: 'love',
        source: 'questionário',
        date: '2026-10-01',
      }),
    )
    await fixture.ok(personReport({ person: 'ana', text: 'odeia filme lento' }))

    const view = await fixture.ok(personView('ana'))

    const [stated] = view.stated
    expect(view.stated).toHaveLength(1)
    expect(stated).toMatchObject({
      text: 'amo O Farol',
      source: 'questionário',
      date: '2026-10-01',
      reaction: 'love',
      target: FAROL,
      label: 'O Farol de Areia',
      rating: 5,
      kind: 'stated',
      strength: 'strong',
    })
    expect(
      view.reports.map((r) => [r.text, r.specific, r.strength, r.target]),
    ).toEqual([['odeia filme lento', false, 'weak', null]])
    expect(view.ratings?.map((r) => [r.filmId, r.rating, r.kind])).toEqual([
      [FAROL, 5, 'stated'],
    ])
    expect(view).toMatchObject({
      vetoes: [],
      seen: [],
      openQuestions: [],
      imports: [],
    })
  })
})

describe('pessoa criar and ver', () => {
  test('ver shows the Vetos, open questions and imports of the file, with their fato_ids', async () => {
    const fixture = useFixture()
    fixture.docs.write(file('carol'), CAROL_WITH_LISTS)

    const view = await fixture.ok(personView('carol'))

    // Python's ids: the same file, read by `pessoa ver`.
    expect(view.vetoes).toEqual([
      {
        text: 'nada de comédia boba',
        target: 'silly_comedy',
        label: 'comédia boba',
        date: '2026-01-05',
        factId: 'vetos:ccaca318c0d0',
      },
    ])
    expect(view.openQuestions).toEqual([
      {
        text: 'a Carol curte terror?',
        subject: 'slow',
        label: 'filme lento',
        date: '2026-01-07',
        skips: 1,
        factId: 'perguntas_abertas:36a96bc7fb7f',
      },
    ])
    expect(view.imports).toEqual([
      {
        kind: 'letterboxd',
        file: 'imports/carol.zip',
        date: '2026-01-08',
        original: 'carol.zip',
        sha256: 'abc',
      },
    ])
  })
})

describe('pessoa criar and ver', () => {
  test('without a database, ver shows the file and says the Notas are missing', async () => {
    const fixture = useFixture()
    rmSync(fixture.database)

    const view = await fixture.ok(personView('teo'))

    expect(view.ratings).toBeNull()
    expect(view.warning).toBe(
      'banco não encontrado: as Notas aparecem depois de `reconstruir`',
    )
  })
})

describe('pessoa declarar and relatar', () => {
  test('a Declarado about a director is specific and strong, in her file and in the database', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const result = await fixture.ok(
      personState({
        person: 'ana',
        text: 'adoro os filmes da Sofia Rangel',
        target: SOFIA_RANGEL,
        reaction: 'like',
        source: 'questionário',
      }),
    )

    expect(read(fixture, 'ana')).toContain(
      '- 2026-11-20 · questionário · específico · gosta de Sofia Rangel (Q9000018) · ' +
        '"adoro os filmes da Sofia Rangel"',
    )
    expect(result).toMatchObject({
      person: 'ana',
      new: true,
      stated: {
        label: 'Sofia Rangel',
        specific: true,
        kind: 'stated',
        strength: 'strong',
        rating: null,
      },
    })
    expect(
      await query(
        fixture,
        "SELECT fato_id, reacao, alvo, especifico FROM declarados WHERE pessoa = 'ana'",
      ),
    ).toEqual([
      {
        fato_id: result.stated.factId,
        reacao: 'gosta',
        alvo: SOFIA_RANGEL,
        especifico: 1,
      },
    ])
  })
})

describe('pessoa declarar and relatar', () => {
  test('a Declarado about a genre is generic and moderate', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const result = await fixture.ok(
      personState({
        person: 'ana',
        text: 'gosto de comédia',
        target: COMEDY,
        reaction: 'like',
      }),
    )

    expect(result.stated).toMatchObject({
      specific: false,
      strength: 'moderate',
      label: 'Comédia',
      source: 'conversa com o Dono',
    })
  })

  test('a Declarado about an actor is specific', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const result = await fixture.ok(
      personState({
        person: 'ana',
        text: 'vejo qualquer coisa com o Davi Couto',
        target: DAVI_COUTO,
        reaction: 'love',
      }),
    )

    expect(result.stated).toMatchObject({
      specific: true,
      strength: 'strong',
    })
  })
})

describe('pessoa declarar and relatar', () => {
  test('a Relato is one level below and goes into relatos', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const result = await fixture.ok(
      personReport({
        person: 'ana',
        text: 'não suporta os filmes da Sofia Rangel',
        target: SOFIA_RANGEL,
        reaction: 'hate',
      }),
    )

    expect(result.report).toMatchObject({
      source: 'descrição do Dono',
      kind: 'report',
      strength: 'moderate',
    })
    expect(
      await query(
        fixture,
        "SELECT reacao, alvo FROM relatos WHERE pessoa = 'ana'",
      ),
    ).toEqual([{ reacao: 'odeia', alvo: SOFIA_RANGEL }])
  })

  test('a generic Relato is weak', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const result = await fixture.ok(
      personReport({
        person: 'ana',
        text: 'gosta de comédia',
        target: COMEDY,
        reaction: 'like',
      }),
    )

    expect(result.report.strength).toBe('weak')
  })
})

describe('pessoa declarar and relatar', () => {
  test('a Declarado or a Relato older than two years falls a level', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const strengths = [
      (
        await fixture.ok(
          personState({
            person: 'ana',
            text: 'adoro a Sofia Rangel',
            target: SOFIA_RANGEL,
            reaction: 'like',
            date: '2024-11-19',
          }),
        )
      ).stated.strength,
      (
        await fixture.ok(
          personReport({
            person: 'ana',
            text: 'ama o Davi Couto',
            target: DAVI_COUTO,
            reaction: 'love',
            date: '2024-11-19',
          }),
        )
      ).report.strength,
      (
        await fixture.ok(
          personState({
            person: 'ana',
            text: 'gosto de comédia',
            target: COMEDY,
            reaction: 'like',
            date: '2024-11-21',
          }),
        )
      ).stated.strength,
    ]

    // Specific, 2 years and a day; specific, one below, one more; generic,
    // not 2 years yet.
    expect(strengths).toEqual(['moderate', 'weak', 'moderate'])
  })
})

describe('pessoa declarar and relatar', () => {
  test('her own review counts as a specific Declarado', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const result = await fixture.ok(
      personState({
        person: 'ana',
        text: 'comédia boa é comédia de constrangimento',
        target: COMEDY,
        reaction: 'like',
        review: true,
        source: 'review no Letterboxd',
      }),
    )

    expect(result.stated).toMatchObject({
      specific: true,
      strength: 'strong',
    })
  })

  test('"ama" a film is a declared Nota 5', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const result = await fixture.ok(
      personState({
        person: 'ana',
        text: 'O Farol de Areia é o meu filme favorito',
        target: FAROL,
        reaction: 'love',
        source: 'questionário',
      }),
    )

    expect(result.stated).toMatchObject({ specific: true, rating: 5 })
    expect(
      await query(
        fixture,
        "SELECT fato_id, nota, tipo, fonte FROM notas WHERE pessoa = 'ana'",
      ),
    ).toEqual([
      {
        fato_id: result.stated.factId,
        nota: 5,
        tipo: 'declarado',
        fonte: 'questionário',
      },
    ])
  })
})

describe('pessoa declarar and relatar', () => {
  test('"odeia" a film is a declared Nota 1', async () => {
    const fixture = useFixture()
    await ana(fixture)

    await fixture.ok(
      personState({
        person: 'ana',
        text: 'Barulho é insuportável',
        target: BARULHO,
        reaction: 'hate',
      }),
    )

    expect(
      await query(fixture, "SELECT nota, tipo FROM notas WHERE pessoa = 'ana'"),
    ).toEqual([{ nota: 1, tipo: 'declarado' }])
  })

  test('a Relato that she loves a film is a Nota of kind relato', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const result = await fixture.ok(
      personReport({
        person: 'ana',
        text: 'ama O Farol de Areia',
        target: FAROL,
        reaction: 'love',
      }),
    )

    expect(result.report).toMatchObject({ rating: 5, strength: 'moderate' })
    expect(
      await query(fixture, "SELECT nota, tipo FROM notas WHERE pessoa = 'ana'"),
    ).toEqual([{ nota: 5, tipo: 'relato' }])
  })
})

describe('pessoa declarar and relatar', () => {
  test('liking a film is not a Nota', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const result = await fixture.ok(
      personState({
        person: 'ana',
        text: 'gostei do Farol',
        target: FAROL,
        reaction: 'like',
      }),
    )

    expect(result.stated.rating).toBeNull()
    expect(
      await query(
        fixture,
        "SELECT count(*) AS n FROM notas WHERE pessoa = 'ana'",
      ),
    ).toEqual([{ n: 0 }])
  })

  test('the same Declarado again is not new and the file keeps one', async () => {
    const fixture = useFixture()
    await ana(fixture)
    const input = { person: 'ana', text: 'gosto de comédia', target: COMEDY }
    await fixture.ok(personState(input))

    const again = await fixture.ok(personState(input))

    expect(again.new).toBe(false)
    expect(read(fixture, 'ana').split('gosto de comédia')).toHaveLength(2)
  })

  test('writing to the file keeps the free text', async () => {
    const fixture = useFixture()
    fixture.docs.write(file('carol'), CAROL)

    await fixture.ok(
      personReport({ person: 'carol', text: 'odeia filme lento' }),
    )

    const text = read(fixture, 'carol')
    expect(text).toContain('Amiga da faculdade.')
    expect(text.indexOf('canastrão')).toBeLessThan(
      text.indexOf('"odeia filme lento"'),
    )
    expect(text.split('## Relatos')).toHaveLength(2)
  })
})

describe('pessoa declarar and relatar', () => {
  test('a target outside the Catalog is an error and nothing is written', async () => {
    const fixture = useFixture()
    await ana(fixture)
    const before = read(fixture, 'ana')

    const error = await errorOf(
      fixture,
      personState({ person: 'ana', text: 'nunca vê isso', target: 'Q1' }),
    )

    expect(error).toMatchObject({
      exitCode: 1,
      code: 'unknown_target',
      message: "'Q1' não está no Catálogo",
    })
    expect(read(fixture, 'ana')).toBe(before)
  })

  test('a Relato about the Dono is invalid usage', async () => {
    const fixture = useFixture()

    const error = await errorOf(
      fixture,
      personReport({ person: 'dono', text: 'gosta de comédia' }),
    )

    expect(error).toMatchObject({ exitCode: 2, code: 'invalid_usage' })
  })
})

describe('pessoa declarar and relatar', () => {
  test.each([
    [
      'a reaction without a target',
      { reaction: 'hate' as const },
      '--reacao precisa de --filme ou --entidade',
    ],
    [
      'a generic review',
      { review: true, specific: false },
      'review ou tag da própria Pessoa é sempre específico',
    ],
    [
      'a source with the separator',
      { source: 'a · b' },
      "a fonte não pode ser vazia nem ter ' · '",
    ],
    [
      'an empty source',
      { source: '  ' },
      "a fonte não pode ser vazia nem ter ' · '",
    ],
    [
      'a date that is not one',
      { date: 'ontem' },
      "data inválida: 'ontem' (use AAAA-MM-DD)",
    ],
    ['an empty text', { text: ' \t ' }, 'o texto não pode ser vazio'],
  ])('%s is invalid usage', async (_, input, message) => {
    const fixture = useFixture()
    await ana(fixture)
    const before = read(fixture, 'ana')

    const error = await errorOf(
      fixture,
      personState({ person: 'ana', text: 'odeio filme lento', ...input }),
    )

    expect(error).toEqual({ exitCode: 2, code: 'invalid_usage', message })
    expect(read(fixture, 'ana')).toBe(before)
  })
})

describe('pessoa declarar and relatar', () => {
  test('the date is any ISO form Python takes, written as YYYY-MM-DD; the text and source lose their extra spaces', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const result = await fixture.ok(
      personState({
        person: 'ana',
        text: '  gosto   de\tcomédia ',
        source: ' conversa  com o Dono ',
        date: '20261119',
      }),
    )

    expect(result.stated).toMatchObject({
      text: 'gosto de comédia',
      source: 'conversa com o Dono',
      date: '2026-11-19',
    })
  })

  test('without a database, a Declarado with no target is written to the file alone; one with a target needs the database', async () => {
    const fixture = useFixture()
    rmSync(fixture.database)

    const plain = await fixture.ok(
      personReport({ person: 'teo', text: 'odeia filme lento' }),
    )
    const error = await errorOf(
      fixture,
      personState({ person: 'teo', text: 'adoro', target: FAROL }),
    )

    expect(plain.new).toBe(true)
    expect(read(fixture, 'teo')).toContain('"odeia filme lento"')
    expect(error).toEqual({
      exitCode: 1,
      code: 'missing_database',
      message: `banco não encontrado em ${fixture.database}: rode \`pnpm db:publish --build\``,
    })
  })
})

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

describe('the Pessoa sync and the reload', () => {
  test('reloading the fixture Pessoas gives the rows Python loaded', async () => {
    const fixture = useFixture()
    const built = await personRows(fixture)

    const slugs = await fixture.ok(reloadPeople)

    expect(slugs).toEqual(['bruno', 'iara', 'quim', 'rosa', 'teo', 'vera'])
    expect(await personRows(fixture)).toEqual(built)
  })

  test('the synced database equals the reloaded one', async () => {
    const fixture = useFixture()
    await ana(fixture)
    await fixture.ok(
      personState({
        person: 'ana',
        text: 'amo O Farol',
        target: FAROL,
        reaction: 'love',
      }),
    )
    await fixture.ok(
      personReport({
        person: 'ana',
        text: 'odeia comédia',
        target: COMEDY,
        reaction: 'hate',
      }),
    )
    fixture.docs.write(file('carol'), CAROL)
    await fixture.ok(
      personReport({ person: 'carol', text: 'odeia filme lento' }),
    )
    await fixture.ok(
      personSeen({ person: 'teo', film: CASA_CHEIA, rating: '4,5' }),
    )
    const synced = await personRows(fixture)

    await fixture.ok(reloadPeople)

    expect(await personRows(fixture)).toEqual(synced)
  })
})

describe('the Pessoa sync and the reload', () => {
  test('the reload reads Declarados, Relatos and Vetos from the file', async () => {
    const fixture = useFixture()
    fixture.docs.write(file('carol'), CAROL)

    await fixture.ok(reloadPeople)

    expect(
      await query(
        fixture,
        "SELECT reacao, alvo, especifico, texto FROM declarados WHERE pessoa = 'carol' ORDER BY data",
      ),
    ).toEqual([
      {
        reacao: 'gosta',
        alvo: COMEDY,
        especifico: 0,
        texto: 'comédia sempre',
      },
      {
        reacao: 'ama',
        alvo: BARULHO,
        especifico: 1,
        texto: 'Barulho é o melhor',
      },
    ])
    expect(
      await query(
        fixture,
        "SELECT reacao, alvo, texto FROM relatos WHERE pessoa = 'carol'",
      ),
    ).toEqual([
      {
        reacao: 'nao_gosta',
        alvo: DAVI_COUTO,
        texto: 'acha o Davi Couto canastrão',
      },
    ])
    expect(
      await query(
        fixture,
        "SELECT nota, tipo FROM notas WHERE pessoa = 'carol'",
      ),
    ).toEqual([{ nota: 5, tipo: 'declarado' }])
    expect(
      await query(
        fixture,
        "SELECT alvo, data FROM vetos WHERE pessoa = 'carol'",
      ),
    ).toEqual([{ alvo: SOFIA_RANGEL, data: '2026-01-05' }])
  })
})

describe('the Pessoa sync and the reload', () => {
  test('a Veto on a tag group, an Ajuste and an open question are kept with their Portuguese values', async () => {
    const fixture = useFixture()
    fixture.docs.write(
      file('carol'),
      `---
name: Carol
aliases: [Carol, Carolzinha, Carol]
vetoes:
- {text: nada bobo, target: silly_comedy, label: comédia boba, date: 2026-01-05}
adjustments:
- {link: series, level: high, date: 2026-01-06}
open_questions:
- {text: Curte filme lento?, subject: slow, label: filme lento, date: 2026-01-07, skips: 1}
- {text: E terror?, date: 2026-01-07, skips: 1}
imports: []
---
`,
    )

    await fixture.ok(reloadPeople)

    expect(
      await query(
        fixture,
        "SELECT 'v' AS t, alvo AS a, rotulo AS b FROM vetos WHERE pessoa = 'carol' " +
          "UNION ALL SELECT 'p', fato_id, assunto FROM perguntas_abertas WHERE pessoa = 'carol' " +
          "UNION ALL SELECT 'a', apelido, NULL FROM apelidos WHERE pessoa = 'carol' ORDER BY 1, 2",
      ),
    ).toEqual([
      { t: 'a', a: 'Carol', b: null },
      { t: 'a', a: 'Carolzinha', b: null },
      { t: 'p', a: 'perguntas_abertas:36a96bc7fb7f', b: 'lento' },
      // Without a subject, the id is the casefolded text's.
      { t: 'p', a: 'perguntas_abertas:c53ae61e78d0', b: null },
      { t: 'v', a: 'comedia_boba', b: 'comédia boba' },
    ])
  })

  test('a body line out of format is invalid data naming the file and the line', async () => {
    const fixture = useFixture()
    fixture.docs.write(
      file('carol'),
      CAROL.replace('2025-03-01 · questionário', 'ontem, no questionário'),
    )

    const error = await errorOf(fixture, reloadPeople)

    expect(error.code).toBe('invalid_data')
    expect(error.message).toContain('carol.md')
    expect(error.message).toContain('ontem, no questionário')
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

describe('pessoa visto', () => {
  test('a Já visto without a Nota is a row of ja_visto, at once', async () => {
    const fixture = useFixture()

    const result = await fixture.ok(
      personSeen({ person: 'teo', film: PEQUENOS_MILAGRES }),
    )

    expect(result).toMatchObject({
      person: 'teo',
      new: true,
      seen: {
        film: PEQUENOS_MILAGRES,
        title: 'Pequenos Milagres',
        rating: null,
        date: '2026-11-20',
        source: 'conversa com o Dono',
      },
    })
    expect(
      await query(
        fixture,
        "SELECT fato_id, filme_id, tipo FROM ja_visto WHERE pessoa = 'teo'",
      ),
    ).toEqual([
      {
        fato_id: result.seen.factId,
        filme_id: PEQUENOS_MILAGRES,
        tipo: 'declarado',
      },
    ])
  })

  test('a Nota from 1 to 10 becomes a Nota on the scale of 5', async () => {
    const fixture = useFixture()

    const result = await fixture.ok(
      personSeen({
        person: 'teo',
        film: CASA_CHEIA,
        rating: '8/10',
        source: 'Sessão de sábado',
      }),
    )

    expect(result.seen.rating).toBe(4)
    const { ratings } = await fixture.ok(personView('teo'))
    expect(ratings?.map((r) => [r.filmId, r.rating, r.source, r.date])).toEqual(
      [[CASA_CHEIA, 4, 'Sessão de sábado', '2026-11-20']],
    )
  })
})

describe('pessoa visto', () => {
  test('it holds after a reload as synced, and the body has the lines', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personSeen({
        person: 'teo',
        film: PEQUENOS_MILAGRES,
        date: '2026-11-19',
      }),
    )
    await fixture.ok(
      personSeen({ person: 'teo', film: CASA_CHEIA, rating: '4,5' }),
    )
    const sql =
      "SELECT 'j' AS t, fato_id, filme_id, tipo AS x, data, fonte FROM ja_visto WHERE pessoa = 'teo' UNION ALL " +
      "SELECT 'n', fato_id, filme_id, nota, data, fonte FROM notas WHERE pessoa = 'teo' ORDER BY 1, 2"
    const synced = await query(fixture, sql)

    await fixture.ok(reloadPeople)

    expect(await query(fixture, sql)).toEqual(synced)
    expect(
      synced.map(({ filme_id, x, data, fonte }) => [filme_id, x, data, fonte]),
    ).toEqual([
      [PEQUENOS_MILAGRES, 'declarado', '2026-11-19', 'conversa com o Dono'],
      [CASA_CHEIA, 4.5, '2026-11-20', 'conversa com o Dono'],
    ])
    expect(read(fixture, 'teo')).toContain(
      '## Já vistos\n\n- 2026-11-19 · conversa com o Dono · Pequenos Milagres (tt9000601)\n' +
        '- 2026-11-20 · conversa com o Dono · Casa Cheia (tt9000602) · nota 4,5\n',
    )
  })

  test('the same again is not new and is not repeated', async () => {
    const fixture = useFixture()
    await fixture.ok(personSeen({ person: 'teo', film: PEQUENOS_MILAGRES }))

    const again = await fixture.ok(
      personSeen({ person: 'teo', film: PEQUENOS_MILAGRES }),
    )

    expect(again.new).toBe(false)
    expect(read(fixture, 'teo').split(PEQUENOS_MILAGRES)).toHaveLength(2)
  })
})

describe('pessoa visto', () => {
  test('a Nota off the scale is invalid usage and suggests 1 to 10', async () => {
    const fixture = useFixture()

    const error = await errorOf(
      fixture,
      personSeen({ person: 'teo', film: CASA_CHEIA, rating: '8' }),
    )

    expect(error).toMatchObject({ exitCode: 2, code: 'invalid_usage' })
    expect(error.message).toContain('"8/10"')
    expect(read(fixture, 'teo')).not.toContain('Já vistos')
  })

  test('a film outside the Catalog is an error', async () => {
    const fixture = useFixture()

    const error = await errorOf(
      fixture,
      personSeen({ person: 'teo', film: 'tt0000001' }),
    )

    expect(error.code).toBe('unknown_target')
  })

  test('an id that is not a film is invalid usage', async () => {
    const fixture = useFixture()

    const error = await errorOf(
      fixture,
      personSeen({ person: 'teo', film: SOFIA_RANGEL }),
    )

    expect(error).toEqual({
      exitCode: 2,
      code: 'invalid_usage',
      message: "--filme precisa ser um ID de filme (tt...), não 'Q9000018'",
    })
  })

  test('ver shows her Já vistos', async () => {
    const fixture = useFixture()
    await fixture.ok(personSeen({ person: 'teo', film: PEQUENOS_MILAGRES }))
    await fixture.ok(
      personSeen({ person: 'teo', film: CASA_CHEIA, rating: '7/10' }),
    )

    const view = await fixture.ok(personView('teo'))

    expect(view.seen.map((s) => [s.film, s.title, s.rating])).toEqual([
      [PEQUENOS_MILAGRES, 'Pequenos Milagres', null],
      [CASA_CHEIA, 'Casa Cheia', 3.5],
    ])
  })
})

// Favorites

// Favoritos (#660): up to 4 films a Pessoa picks, in her order, kept in
// filmes-dados as `favorites/<slug>.json`. They show on her page and never
// reach the Recomendação: no Fato, no Evidência, no semente.

const MARE = 'tt9000102'
const CIDADE = 'tt9000103'
const HORAS = 'tt9000104'
const PORAO = 'tt9001801'

describe('Favoritos', () => {
  test('set, they show on her page in her order, with title and year', async () => {
    const fixture = useFixture()

    const set = await fixture.ok(
      favoritesSet({ person: 'iara', films: [CIDADE, FAROL] }),
    )
    const view = await fixture.ok(personView('iara'))

    const expected = [
      { film: CIDADE, title: 'Cidade de Vidro', year: 2018 },
      { film: FAROL, title: 'O Farol de Areia', year: 2012 },
    ]
    expect(set).toEqual({ person: 'iara', favorites: expected })
    expect(view.favorites).toEqual(expected)
    expect(JSON.parse(fixture.docs.read('favorites/iara.json'))).toEqual([
      CIDADE,
      FAROL,
    ])
  })

  test('set again, the new order replaces the old', async () => {
    const fixture = useFixture()
    await fixture.ok(favoritesSet({ person: 'iara', films: [CIDADE, FAROL] }))

    await fixture.ok(
      favoritesSet({ person: 'iara', films: [FAROL, MARE, CIDADE] }),
    )

    expect(
      (await fixture.ok(personView('iara'))).favorites.map((f) => f.film),
    ).toEqual([FAROL, MARE, CIDADE])
  })

  test('an empty list takes them all out', async () => {
    const fixture = useFixture()
    await fixture.ok(favoritesSet({ person: 'iara', films: [CIDADE] }))

    await fixture.ok(favoritesSet({ person: 'iara', films: [] }))

    expect((await fixture.ok(personView('iara'))).favorites).toEqual([])
  })

  test('more than 4 are refused, and the 4 she had stay', async () => {
    const fixture = useFixture()
    const four = [FAROL, MARE, CIDADE, HORAS]
    await fixture.ok(favoritesSet({ person: 'iara', films: four }))

    const five = await fixture.run(
      favoritesSet({ person: 'iara', films: [...four, PORAO] }),
    )

    expect(five.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'too_many_favorites' },
    })
    expect(
      (await fixture.ok(personView('iara'))).favorites.map((f) => f.film),
    ).toEqual(four)
  })

  test('a film twice or outside the Catálogo is refused', async () => {
    const fixture = useFixture()

    const twice = await fixture.run(
      favoritesSet({ person: 'iara', films: [FAROL, FAROL] }),
    )
    const unknown = await fixture.run(
      favoritesSet({ person: 'iara', films: ['tt0000001'] }),
    )

    expect(twice.output).toMatchObject({ error: { code: 'invalid_usage' } })
    expect(unknown.output).toMatchObject({
      error: { code: 'unknown_target' },
    })
  })

  test('they do not change her Recomendação', async () => {
    const fixture = useFixture()
    const before = await fixture.ok(recommend({ attendees: ['dono'] }))

    await fixture.ok(
      favoritesSet({ person: 'dono', films: [PORAO, 'tt9000601'] }),
    )

    expect(await fixture.ok(recommend({ attendees: ['dono'] }))).toEqual(before)
  })
  test('a Pessoa taken out takes her Favoritos with her', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Zeca', aliases: [], owner: false }))
    await fixture.ok(favoritesSet({ person: 'zeca', films: [FAROL] }))

    await fixture.ok(personDelete({ person: 'zeca' }))

    expect(fixture.docs.exists('favorites/zeca.json')).toBe(false)
  })
})

// Rating

// The rating screen (#144): the Fila de Notas a Dono with no history rates
// from, and the Notas she gives there, written in one commit.

describe('the Fila de Notas', () => {
  test('the films with the most IMDb votes, never two of a decade in a row', async () => {
    const fixture = useFixture()

    const queue = await fixture.ok(ratingQueue({ person: 'teo', limit: 5 }))

    // By votes: Pequenos Milagres (2019, 80.000), Deserto Branco (2015),
    // Cidade de Vidro (2018), Casa Cheia (2021), O Farol de Areia (2012),
    // Fronteira (2008). Casa Cheia jumps the two 2010s behind it, and
    // Fronteira the 2010s after Deserto Branco.
    expect(queue.films.map((f) => [f.id, f.year])).toEqual([
      ['tt9000601', 2019],
      ['tt9000602', 2021],
      ['tt9000701', 2015],
      ['tt9000401', 2008],
      ['tt9000103', 2018],
    ])
    expect(queue.films[4]).toEqual({
      id: 'tt9000103',
      title: 'Cidade de Vidro',
      originalTitle: null,
      year: 2018,
      genres: ['Crime', 'Drama'],
      directors: expect.any(Array),
      runtime: expect.any(Number),
    })
  })

  test('each film comes with its directors and runtime, so she knows it', async () => {
    const fixture = useFixture()

    const queue = await fixture.ok(ratingQueue({ person: 'teo', limit: 1 }))

    expect(queue.films[0]).toMatchObject({ id: 'tt9000601', runtime: 96 })
  })

  test('a film she has seen is not in it', async () => {
    const fixture = useFixture()

    const queue = await fixture.ok(ratingQueue({ person: 'bruno', limit: 200 }))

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

  test('refuses a limit out of range', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(ratingQueue({ person: 'teo', limit: 0 }))

    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage' } },
    })
  })
})

describe('the Notas of the rating screen', () => {
  test('go to her file in one commit, on the scale of 1 to 10', async () => {
    const fixture = useFixture()
    const changes = fixture.trackChanges()

    const result = await fixture.ok(
      personRate({
        person: 'teo',
        ratings: [
          { film: 'tt9000601', rating: 8 },
          { film: 'tt9000701', rating: 3 },
        ],
        author: IARA,
      }),
    )

    expect(result).toEqual({ person: 'teo', added: 2 })
    expect(changes()).toEqual([
      { author: 'Iara <iara@example.org>', message: 'pessoa notas teo: 2' },
    ])
    const file = fixture.docs.read(doc('people', 'teo.md'))
    expect(file).toContain('Pequenos Milagres')
    expect(file).toContain('Deserto Branco')
    const rows = await fixture.ok(
      consult(
        "SELECT filme_id, nota, fonte FROM notas WHERE pessoa = 'teo' ORDER BY filme_id",
      ),
    )
    expect(rows.rows).toEqual([
      ['tt9000601', 4, 'notas no site'],
      ['tt9000701', 1.5, 'notas no site'],
    ])
    const queue = await fixture.ok(ratingQueue({ person: 'teo', limit: 3 }))
    expect(queue.films.map((f) => f.id)).not.toContain('tt9000601')
    // Her Nota in force of each film that has one, on 1 to 10 (#274).
    expect(
      await fixture.ok(
        personRatingsOf({
          person: 'teo',
          films: ['tt9000601', 'tt9000701', 'tt9000601', 'tt9999999'],
        }),
      ),
    ).toEqual({ tt9000601: 8, tt9000701: 3 })
    expect(
      await fixture.ok(personRatingsOf({ person: 'teo', films: [] })),
    ).toEqual({})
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
      await fixture.ok(personRatingOf({ person: 'bruno', film: 'tt9999999' })),
    ).toBeNull()
  })
})

describe("the Galeria's rating mode (#569)", () => {
  test('writes the Notas and the films seen without one in one commit', async () => {
    const fixture = useFixture()
    const changes = fixture.trackChanges()

    const result = await fixture.ok(
      personRate({
        person: 'teo',
        ratings: [{ film: 'tt9000601', rating: 8 }],
        seen: ['tt9000702', 'tt9000601'],
        author: IARA,
      }),
    )

    // A film with a Nota and in `seen` is one Já visto, with the Nota.
    expect(result).toEqual({ person: 'teo', added: 2 })
    expect(changes()).toEqual([
      { author: 'Iara <iara@example.org>', message: 'pessoa notas teo: 2' },
    ])
    const rows = await fixture.ok(
      consult(
        "SELECT DISTINCT j.filme_id, n.nota FROM ja_vistos j LEFT JOIN notas n ON n.pessoa = j.pessoa AND n.filme_id = j.filme_id WHERE j.pessoa = 'teo' AND j.filme_id IN ('tt9000601', 'tt9000702') ORDER BY j.filme_id",
      ),
    )
    expect(rows.rows).toEqual([
      ['tt9000601', 4],
      ['tt9000702', null],
    ])
  })

  test('tells the Galeria (#562) which films she has seen, with the Nota in force or none', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personRate({
        person: 'teo',
        ratings: [{ film: 'tt9000601', rating: 8 }],
        seen: ['tt9000702'],
      }),
    )

    expect(
      await fixture.ok(
        personSeenOf({
          person: 'teo',
          films: ['tt9000601', 'tt9000702', 'tt9000701', 'tt9000601'],
        }),
      ),
    ).toEqual({ tt9000601: 8, tt9000702: 'seen' })
    expect(
      await fixture.ok(personSeenOf({ person: 'teo', films: [] })),
    ).toEqual({})
  })

  test('says whose taste it is and how many Notas she has of the 20 the ruler reads', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(ratingProgress({ person: 'Teo' }))).toEqual({
      person: 'teo',
      name: 'Teo',
      owner: false,
      rated: 0,
      needed: 20,
      imported: false,
      birthYear: null,
      childAge: null,
    })
    await fixture.ok(
      personRate({
        person: 'teo',
        ratings: [
          { film: 'tt9000601', rating: 8 },
          { film: 'tt9000701', rating: 3 },
        ],
        seen: ['tt9000702'],
      }),
    )
    // A film seen without a Nota is no Nota.
    expect(await fixture.ok(ratingProgress({ person: 'teo' }))).toMatchObject({
      rated: 2,
    })
    expect(await fixture.ok(ratingProgress({ person: 'vera' }))).toMatchObject({
      owner: true,
    })
  })

  test('takes films seen without a Nota alone', async () => {
    const fixture = useFixture()

    const result = await fixture.ok(
      personRate({ person: 'teo', ratings: [], seen: ['tt9000702'] }),
    )

    expect(result).toEqual({ person: 'teo', added: 1 })
  })
})

describe('the Notas of the rating screen', () => {
  test('refuses a Nota off the scale and a film not in the Catálogo, writing nothing', async () => {
    const fixture = useFixture()
    const before = fixture.docs.read(doc('people', 'teo.md'))

    const off = await fixture.run(
      personRate({
        person: 'teo',
        ratings: [
          { film: 'tt9000601', rating: 8 },
          { film: 'tt9000701', rating: 11 },
        ],
      }),
    )
    const unknown = await fixture.run(
      personRate({
        person: 'teo',
        ratings: [{ film: 'tt1', rating: 8 }],
      }),
    )
    const none = await fixture.run(personRate({ person: 'teo', ratings: [] }))

    expect(off).toMatchObject({
      output: { error: { code: 'invalid_usage' } },
    })
    expect(unknown).toMatchObject({
      output: { error: { code: 'unknown_target' } },
    })
    expect(none).toMatchObject({
      output: { error: { code: 'invalid_usage' } },
    })
    expect(fixture.docs.read(doc('people', 'teo.md'))).toBe(before)
  })
})

describe('the film card', () => {
  test('the Catalog with TMDB: Portuguese poster and synopsis', async () => {
    const fixture = useFixture()

    const card = await fixture.ok(filmCard({ film: 'tt9000601' }), {
      FILMES_TMDB_CHAVE: 'chave-de-teste',
      FILMES_GRAVACOES: RECORDINGS,
    })

    expect(card).toMatchObject({
      id: 'tt9000601',
      title: 'Pequenos Milagres',
      originalTitle: null,
      year: 2019,
      runtime: 96,
      poster: 'https://image.tmdb.org/t/p/w185/pEqUeNoSmIlAgReS9601.jpg',
      synopsis: expect.stringContaining('costureira'),
    })
    expect(card.attributions).toHaveLength(1)
  })

  test('without TMDB, the Catalog alone', async () => {
    const fixture = useFixture()

    const card = await fixture.ok(filmCard({ film: 'tt9000601' }), {
      FILMES_TMDB_CHAVE: undefined,
    })

    expect(card).toMatchObject({ poster: null, synopsis: null })
    expect(card.attributions).toEqual([])
  })

  test('a film out of the Catalog is unknown_target', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(filmCard({ film: 'tt0000001' }))

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toMatchObject({
      error: { code: 'unknown_target' },
    })
  })
})

describe('the taste summary', () => {
  test('names the genres and directors of the films she liked', async () => {
    const fixture = useFixture()

    const summary = await fixture.ok(tasteSummary({ person: 'bruno' }))

    // Eight films with 8 or more of 10; a director counts with two.
    expect(summary).toEqual({
      person: 'bruno',
      liked: 8,
      genres: ['Drama', 'Crime', 'Romance'],
      directors: ['Helena Prado', 'Otávio Lins', 'Rui Tavares'],
    })
  })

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

const answer = async (fixture: Fixture, session: string, text: string) =>
  JSON.parse(
    JSON.stringify(await fixture.ok(answerBillboard({ session, text }))),
  ) as BillboardReply

const fromSession = (id: string) => (item: { source: string }) =>
  item.source.includes(id)

/** The Dono's Evidence lines on `film` in a Recomendação of every film. */
const brunoOn = async (fixture: Fixture, film: string, unseen = false) => {
  const out = await fixture.ok(
    recommend({ attendees: ['dono'], count: 500, unseen }),
  )
  const found = out.films.find((f) => f.id === film)
  return found && (found.evidence['bruno'] ?? []).map((e) => e.text)
}

describe('já vi, mas reveria', () => {
  test('on the Cartaz it records the Já visto and the Declarado, and the film stays', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const film = f[1]!
    const before = await brunoOn(fixture, film)

    const reply = await answer(
      fixture,
      id,
      `#cartaz ${id} v1\n2 ${film} · reveria: dono\n`,
    )

    expect(reply.rewatch).toEqual([
      expect.objectContaining({ person: 'bruno', film, new: true }),
    ])
    expect(reply.seen).toEqual([])
    expect(reply.dropped).toEqual([])
    expect(reply.regenerate).toBe(false)
    expect(reply.keep).toEqual(f)
    // No Nota: nothing for the Histórico de apostas.
    expect(front(fixture, id).bet_marks).toBeUndefined()

    const bruno = await fixture.ok(personView('bruno'))
    expect(bruno.seen.filter(fromSession(id))).toEqual([
      expect.objectContaining({ film, rating: null }),
    ])
    expect(bruno.stated.filter(fromSession(id))).toEqual([
      expect.objectContaining({
        target: film,
        text: REWATCH_TEXT,
        reaction: null,
        specific: true,
      }),
    ])

    // The Já visto weighs nothing against it and the Declarado nothing in
    // favour: her Evidence on the film is what it was. The film passes "Só
    // filmes que ninguém viu".
    expect(await brunoOn(fixture, film)).toEqual(before)
    expect(await brunoOn(fixture, film, true)).toBeDefined()
    // The Session's redo keeps it among what may stay.
    const redone = await fixture.ok(
      recommendSession({ session: id, attendees: ['dono', 'iara'], keep: f }),
    )
    expect(redone.films.map((x) => x.id)).toEqual(f)
    expect(redone.dropped).toEqual([])

    // Pasting again adds nothing.
    const again = await answer(
      fixture,
      id,
      `#cartaz ${id} v1\n2 ${film} · reveria: dono\n`,
    )
    expect(again.rewatch).toEqual([
      expect.objectContaining({ person: 'bruno', film, new: false }),
    ])
    expect(await fixture.ok(personView('bruno'))).toEqual(bruno)
  })

  test('a Já vi on the Cartaz still weighs against and takes the film out', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)

    const reply = await answer(
      fixture,
      id,
      `#cartaz ${id} v1\n2 ${f[1]} · já vi: dono\n`,
    )

    expect(reply.dropped).toEqual([
      expect.objectContaining({ id: f[1], cause: 'seen' }),
    ])
    expect(await brunoOn(fixture, f[1]!)).toContain('já viu')
    expect(await brunoOn(fixture, f[1]!, true)).toBeUndefined()
  })

  test('one Pessoa in the Já vi and the reveria of a film is invalid', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)

    const outcome = await fixture.run(
      answerBillboard({
        session: id,
        text: `#cartaz ${id} v1\n2 ${f[1]} · já vi: dono · reveria: dono, iara\n`,
      }),
    )

    expect(outcome.exitCode).toBe(2)
    expect(outcome.output).toEqual({
      error: {
        code: 'invalid_usage',
        message: `bruno está no Já vi e no reveria do filme 2 ${f[1]}`,
      },
    })
  })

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

  test('the Dono’s reveria lands in her file at once; a vi on the same film wins', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const owner = String(front(fixture, id).owner)

    const out = await fixture.ok(
      castVotes({
        session: id,
        person: owner,
        version: 1,
        votes: [],
        seen: [{ film: f[0]!, reaction: 'like' }],
        rewatch: [f[0]!, f[3]!],
      }),
    )

    expect(out.dropped).toEqual([
      expect.objectContaining({ id: f[0], cause: 'seen' }),
    ])
    const bruno = await fixture.ok(personView(owner))
    expect(
      bruno.stated.filter(fromSession(id)).map((s) => [s.target, s.text]),
    ).toEqual([
      [f[0], 'vi e gostei'],
      [f[3], REWATCH_TEXT],
    ])
    expect(await fixture.ok(pairwiseAnswers(id))).toEqual([])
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

  test('names each Presente in order, or todos', () => {
    expect(text(['dono', 'iara'], film(['iara']))).toBe(
      '#cartaz s v2\n1 tt9000104 · reveria: iara\n',
    )
    expect(text(['dono', 'iara'], film(['iara', 'dono']))).toBe(
      '#cartaz s v2\n1 tt9000104 · reveria: todos\n',
    )
    expect(text(['dono'], film(['dono']))).toBe(
      '#cartaz s v2\n1 tt9000104 · reveria: dono\n',
    )
  })

  test('a Pessoa in the Já vi is left out of it', () => {
    expect(text(['dono', 'iara'], film(['dono', 'iara'], ['dono']))).toBe(
      '#cartaz s v2\n1 tt9000104 · já vi: dono · reveria: iara\n',
    )
  })
})

// Seen batch

// Já vi em lote (#542): many Já vistos of one Pessoa in one commit, and
// the Quem já viu? list of a Session, the Candidates most likely to reach
// it for each Presente with fewer Notas than `[rating_percentile]
// min_ratings`.

const seenBatchErrorOf = async <A, E>(
  fixture: Fixture,
  effect: Effect.Effect<A, E, EngineServices | Run>,
) => {
  const outcome = await fixture.run(effect)
  if (outcome.exitCode === 0) throw new Error('expected an error')
  return outcome.output.error
}

describe('recordSeenBatch', () => {
  test('20 films in one call are 20 Já vistos in one commit, and unseen removes them', async () => {
    const fixture = useFixture()
    const changes = fixture.trackChanges()
    const before = await fixture.ok(
      recommend({ attendees: ['teo'], count: 40, unseen: true }),
    )
    const films = before.films.slice(0, 20).map((f) => f.id)
    expect(films).toHaveLength(20)

    const result = await fixture.ok(
      recordSeenBatch({
        person: 'teo',
        films: films.map((film, i) =>
          i === 0 ? { film, rating: 8 } : { film },
        ),
        author: IARA,
      }),
    )

    expect(result).toEqual({ person: 'teo', added: 20 })
    expect(changes()).toEqual([
      {
        author: 'Iara <iara@example.org>',
        message: 'pessoa visto em lote teo: 20',
      },
    ])
    const view = await fixture.ok(personView('teo'))
    const seen = view.seen.filter((s) => films.includes(s.film))
    expect(seen).toHaveLength(20)
    expect(new Set(seen.map((s) => [s.source, s.date].join('|')))).toEqual(
      new Set(['Quem já viu?|2026-11-20']),
    )
    // A Nota of 1 to 10 goes on the scale of 5; the others have none.
    expect(seen.find((s) => s.film === films[0])?.rating).toBe(4)
    expect(seen.filter((s) => s.rating === null)).toHaveLength(19)
    const after = await fixture.ok(
      recommend({ attendees: ['teo'], count: 40, unseen: true }),
    )
    expect(after.films.map((f) => f.id)).not.toContain(films[0])
    expect(
      after.films.map((f) => f.id).filter((id) => films.includes(id)),
    ).toEqual([])
  })

  test('a film already seen is not new again', async () => {
    const fixture = useFixture()
    const films = [{ film: 'tt9000601' }, { film: 'tt9000602' }]
    await fixture.ok(
      recordSeenBatch({ person: 'teo', films: films.slice(0, 1) }),
    )

    const result = await fixture.ok(recordSeenBatch({ person: 'teo', films }))

    expect(result.added).toBe(1)
  })

  test('an empty list, a film that is not tt... or a Nota off the scale refuse them all', async () => {
    const fixture = useFixture()

    expect(
      await seenBatchErrorOf(
        fixture,
        recordSeenBatch({ person: 'teo', films: [] }),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
    expect(
      await seenBatchErrorOf(
        fixture,
        recordSeenBatch({
          person: 'teo',
          films: [{ film: 'tt9000601' }, { film: 'Q9000018' }],
        }),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
    expect(
      await seenBatchErrorOf(
        fixture,
        recordSeenBatch({
          person: 'teo',
          films: [{ film: 'tt9000601', rating: 11 }],
        }),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
    const view = await fixture.ok(personView('teo'))
    expect(view.seen.map((s) => s.film)).not.toContain('tt9000601')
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

  test('lists the top of the Regra for each Presente below the Nota minimum', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const ranked = await fixture.ok(
      // As the Session asks: no film a Presente saw (#996).
      recommend({ attendees: ['dono', 'teo'], count: 30, unseen: true }),
      own(fixture),
      { owner: 'bruno' },
    )

    const check = await fixture.ok(seenCheck(opened.session.id), own(fixture))

    expect(check.session).toBe(opened.session.id)
    expect(check.people.map((p) => [p.person, p.name])).toEqual([
      ['teo', 'Teo'],
    ])
    const [teo] = check.people
    expect(teo!.films.length).toBeLessThanOrEqual(30)
    expect(teo!.films.map((f) => f.id)).toEqual(
      ranked.films.slice(0, 30).map((f) => f.id),
    )
    expect(teo!.films[0]).toMatchObject({
      id: ranked.films[0]!.id,
      title: ranked.films[0]!.title,
      year: ranked.films[0]!.year,
    })
  })

  test('leaves out what she has already seen', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const first = await fixture.ok(seenCheck(opened.session.id), own(fixture))
    const listed = first.people[0]!.films.map((f) => f.id)

    await fixture.ok(
      recordSeenBatch({
        person: 'teo',
        films: listed.slice(0, 2).map((film) => ({ film })),
      }),
    )
    const again = await fixture.ok(seenCheck(opened.session.id), own(fixture))

    const ids = again.people[0]!.films.map((f) => f.id)
    expect(ids).not.toContain(listed[0])
    expect(ids).not.toContain(listed[1])
    expect(ids).toContain(listed[2])
  })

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

// The Lista do filmes (#564): the Watchlist kept in filmes, in the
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

// the Lista do filmes:
test('a film she added is a moderate Declarado in favour, from filmes', async () => {
  const fixture = useFixture()

  const added = await fixture.ok(
    watchlistAdd({ person: 'teo', film: JARDIM, author: AUTHOR }),
  )

  expect(added).toMatchObject({
    person: 'teo',
    new: true,
    entry: {
      film: JARDIM,
      label: 'Jardim Suspenso',
      date: '2026-11-20',
      addedBy: 'teo',
    },
  })
  const lines = await teoOnJardim(fixture)
  expect(lines).toHaveLength(1)
  expect(lines?.[0]).toMatchObject({
    text: 'está na sua lista do filmes',
    source: 'filmes',
    date: '2026-11-20',
    strength: 'moderate',
    kind: 'stated',
    contribution: 0.6,
  })
  expect(lines?.[0]?.factId).toMatch(/^filmes:/)
})

test('the entry goes in her file, with the date and who added it', async () => {
  const fixture = useFixture()

  await fixture.ok(
    watchlistAdd({ person: 'teo', film: JARDIM, addedBy: 'vera' }),
  )

  const file = fixture.docs.read('people/teo.md')
  expect(file).toContain(
    "watchlist:\n- {film: tt9000301, label: Jardim Suspenso, date: '2026-11-20', added_by: vera}\n",
  )
})

test('added by someone else, the line does not say hers', async () => {
  const fixture = useFixture()
  await fixture.ok(
    watchlistAdd({ person: 'teo', film: JARDIM, addedBy: 'vera' }),
  )

  const lines = await teoOnJardim(fixture)
  expect(lines?.[0]).toMatchObject({
    text: 'está na lista do filmes',
    source: 'filmes, por Vera',
  })
})

test('adding it again changes nothing', async () => {
  const fixture = useFixture()
  await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))

  const again = await fixture.ok(
    watchlistAdd({ person: 'teo', film: JARDIM, date: '2026-11-21' }),
  )

  expect(again).toMatchObject({ new: false, entry: { date: '2026-11-20' } })
})

test('removing it takes the Evidence away', async () => {
  const fixture = useFixture()
  await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))

  const removed = await fixture.ok(
    watchlistRemove({ person: 'teo', film: JARDIM, author: AUTHOR }),
  )

  expect(removed).toMatchObject({ person: 'teo', entry: { film: JARDIM } })
  expect(await texts(fixture)).toEqual(['sem fato'])
  const file = fixture.docs.read('people/teo.md')
  expect(file).not.toContain('watchlist:')
})

test('a Já visto of the film wins', async () => {
  const fixture = useFixture()
  await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))
  await fixture.ok(personSeen({ person: 'teo', film: JARDIM }))

  expect(await texts(fixture)).toEqual(['já viu'])
})

test('a newer Letterboxd import does not remove the filmes entry', async () => {
  const fixture = useFixture()
  await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))
  await importLetterboxdZip(fixture, letterboxdWatchlist(''))

  expect(await texts(fixture)).toEqual(['está na sua lista do filmes'])
})

test('on both lists, one Evidence: the latest entry', async () => {
  const fixture = useFixture()
  await importLetterboxdZip(fixture, letterboxdWatchlist(ON_LETTERBOXD))
  await fixture.ok(watchlistAdd({ person: 'teo', film: JARDIM }))

  expect(await texts(fixture)).toEqual(['está na sua lista do filmes'])
})

test('an imported entry is removed at its service, not in filmes', async () => {
  const fixture = useFixture()
  await importLetterboxdZip(fixture, letterboxdWatchlist(ON_LETTERBOXD))

  const outcome = await fixture.run(
    watchlistRemove({ person: 'teo', film: JARDIM }),
  )

  expect(outcome.output).toEqual({
    error: {
      code: 'invalid_usage',
      reason: 'imported_watchlist',
      message:
        'Jardim Suspenso está na lista do Letterboxd: tire o filme de lá',
    },
  })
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

test('only a film goes on the list', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(
    watchlistAdd({ person: 'teo', film: 'Q9000018' }),
  )

  expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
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
