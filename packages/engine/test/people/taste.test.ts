import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test, onTestFinished } from 'vite-plus/test'
import {
  parseYaml,
  choiceSettings,
  personCreate,
  personQuestions,
  personRemove,
  personReport,
  personSeen,
  personSkip,
  personState,
  personVeto,
  personView,
  reloadPeople,
  Sqlite,
  yamlToJson,
  type EngineServices,
  type Run,
  type YamlValue,
  personCompatibility,
  rebuild,
  personRate,
  fewRatings,
  choiceSettingsSet,
  makeEngine,
  recommend,
  recommendSession,
  shelves,
  type RecommendRequest,
  type Shelves,
  previewLinkWeight,
  type LinkWeightPreview,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture, ROOT } from '../fixture.ts'
import { appendFileSync, cpSync } from 'node:fs'
import { weightsWith } from '../recommendation/support.ts'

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
const HELENA = 'Q9000001'
const FAROL = 'tt9000101'
const PEQUENOS_MILAGRES = 'tt9000601'
const CASA_CHEIA = 'tt9000602'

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
  test('writes the Veto to the frontmatter and to the database at once', async () => {
    const fixture = useFixture()
    await ana(fixture)

    const result = await fixture.ok(
      personVeto({ person: 'ana', text: 'nunca vê terror', target: TERROR }),
    )

    expect(result.veto.label).toBe('Terror')
    expect(result.new).toBe(true)
    expect(plain(frontmatter(fixture, 'ana').vetoes)).toEqual([
      {
        text: 'nunca vê terror',
        target: TERROR,
        label: 'Terror',
        date: '2026-11-20',
      },
    ])
    expect(
      await query(
        fixture,
        "SELECT alvo, rotulo, fato_id FROM vetos WHERE pessoa = 'ana'",
      ),
    ).toEqual([{ alvo: TERROR, rotulo: 'Terror', fato_id: result.veto.factId }])
  })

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

describe('pessoa vetar', () => {
  test('a tag group is kept by its key, with its Portuguese value in the database', async () => {
    const fixture = useFixture()

    const result = await fixture.ok(
      personVeto({
        person: 'bruno',
        text: 'não quer comédia boba',
        target: 'silly_comedy',
        group: true,
      }),
    )

    expect([result.veto.target, result.veto.label]).toEqual([
      'silly_comedy',
      'comédia boba',
    ])
    expect(plain(frontmatter(fixture, 'bruno').vetoes)).toEqual([
      expect.objectContaining({ target: 'silly_comedy' }),
    ])
    expect(
      await query(
        fixture,
        "SELECT alvo, rotulo FROM vetos WHERE pessoa = 'bruno'",
      ),
    ).toEqual([{ alvo: 'comedia_boba', rotulo: 'comédia boba' }])

    await fixture.ok(
      personRemove({ person: 'bruno', kind: 'veto', id: 'silly_comedy' }),
    )
    expect(
      await query(
        fixture,
        "SELECT count(*) AS n FROM vetos WHERE pessoa = 'bruno'",
      ),
    ).toEqual([{ n: 0 }])
  })
})

describe('pessoa vetar', () => {
  test('a group outside tag_vetoes.toml is an unknown target', async () => {
    const fixture = useFixture()

    expect(
      await errorOf(
        fixture,
        personVeto({
          person: 'bruno',
          text: 'nunca vê besteirol',
          target: 'besteirol',
          group: true,
        }),
      ),
    ).toEqual({
      exitCode: 1,
      code: 'unknown_target',
      message:
        "'besteirol' não é um grupo de config/tag_vetoes.toml (há: silly_comedy, slow, violent)",
    })
  })
})

describe('pessoa vetar', () => {
  test('a target outside the Catalog, an empty text or a bad date write nothing', async () => {
    const fixture = useFixture()
    const before = read(fixture, 'teo')

    // One after another: each run is its own engine, and a write holds
    // SQLite's lock while git runs.
    const errors = [
      await errorOf(
        fixture,
        personVeto({ person: 'teo', text: 'não', target: 'Q1' }),
      ),
      await errorOf(
        fixture,
        personVeto({ person: 'teo', text: '  ', target: TERROR }),
      ),
      await errorOf(
        fixture,
        personVeto({
          person: 'teo',
          text: 'não',
          target: TERROR,
          date: 'ontem',
        }),
      ),
    ]

    expect(errors).toEqual([
      {
        exitCode: 1,
        code: 'unknown_target',
        message: "'Q1' não está no Catálogo",
      },
      {
        exitCode: 2,
        code: 'invalid_usage',
        message: 'o texto não pode ser vazio',
      },
      {
        exitCode: 2,
        code: 'invalid_usage',
        message: "data inválida: 'ontem' (use AAAA-MM-DD)",
      },
    ])
    expect(read(fixture, 'teo')).toBe(before)
  })
})

describe('pessoa vetar', () => {
  test('a Catalog target needs the database; a group does not', async () => {
    const fixture = useFixture()
    const vars = { FILMES_BANCO: join(fixture.root, 'missing.sqlite') }

    const outcome = await fixture.run(
      personVeto({ person: 'teo', text: 'não', target: TERROR }),
      vars,
    )
    const group = await fixture.ok(
      personVeto({
        person: 'teo',
        text: 'nada lento',
        target: 'slow',
        group: true,
      }),
      vars,
    )

    expect(outcome).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'missing_database' } },
    })
    expect(group.veto.label).toBe('lento')
    expect(plain(frontmatter(fixture, 'teo').vetoes)).toEqual([
      expect.objectContaining({ target: 'slow' }),
    ])
  })
})

describe('the old Ajuste (#1300)', () => {
  test('reads as her elo weight and is folded into settings on the next save', async () => {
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
    ).toEqual({ links: { writer: 0.4, cast: 0 } })

    await fixture.ok(
      personVeto({ person: 'bruno', text: 'nada', target: FAROL }),
    )

    expect(frontmatter(fixture, 'bruno')).not.toHaveProperty('adjustments')
    expect(plain(frontmatter(fixture, 'bruno').settings)).toEqual({
      links: { writer: 0.4, cast: 0.0 },
    })
  })
})

describe('pessoa pular and perguntas', () => {
  test('a skipped question goes to the frontmatter without touching the rest', async () => {
    const fixture = useFixture()
    const before = split(read(fixture, 'bruno'))

    const result = await fixture.ok(
      personSkip({
        person: 'bruno',
        text: 'o Bruno curte a Helena Prado?',
        subject: HELENA,
      }),
    )

    expect([result.openQuestion.skips, result.dropped]).toEqual([1, false])
    const after = split(read(fixture, 'bruno'))
    expect(plain(after.frontmatter.open_questions)).toEqual([
      {
        text: 'o Bruno curte a Helena Prado?',
        subject: HELENA,
        label: 'Helena Prado',
        date: '2026-11-20',
        skips: 1,
      },
    ])
    const { open_questions: _, ...rest } = after.frontmatter
    expect(plain(rest)).toEqual(plain(before.frontmatter))
    expect(after.body).toBe(before.body)
  })
})

describe('pessoa pular and perguntas', () => {
  test('skipped for the second time it leaves the list, keeping the first text', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personSkip({
        person: 'bruno',
        text: 'o Bruno curte a Helena Prado?',
        subject: HELENA,
      }),
    )

    const result = await fixture.ok(
      personSkip({
        person: 'bruno',
        text: 'e a Helena Prado, Bruno?',
        subject: HELENA,
        date: '2026-11-27',
      }),
    )

    expect(result).toMatchObject({
      dropped: true,
      openQuestion: {
        skips: 2,
        date: '2026-11-27',
        text: 'o Bruno curte a Helena Prado?',
      },
    })
    expect(frontmatter(fixture, 'bruno')).not.toHaveProperty('open_questions')
  })

  test('without a subject the question is the same by its text', async () => {
    const fixture = useFixture()
    await fixture.ok(personSkip({ person: 'bruno', text: 'Curte filme mudo?' }))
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

describe('pessoa pular and perguntas', () => {
  test('perguntas lists her open questions, as ver does', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personSkip({
        person: 'bruno',
        text: 'o Bruno curte a Helena Prado?',
        subject: HELENA,
      }),
    )
    await fixture.ok(
      personSkip({
        person: 'bruno',
        text: 'o Bruno topa comédia boba?',
        subject: 'silly_comedy',
        group: true,
      }),
    )
    await fixture.ok(
      personSkip({ person: 'iara', text: 'a Iara curte filme mudo?' }),
    )

    const result = await fixture.ok(personQuestions('bruno'))

    expect(result.person).toBe('bruno')
    expect(
      result.openQuestions.map((q) => [q.text, q.subject, q.label, q.skips]),
    ).toEqual([
      ['o Bruno curte a Helena Prado?', HELENA, 'Helena Prado', 1],
      ['o Bruno topa comédia boba?', 'silly_comedy', 'comédia boba', 1],
    ])
    expect((await fixture.ok(personView('bruno'))).openQuestions).toEqual(
      result.openQuestions,
    )
  })
})

describe('pessoa pular and perguntas', () => {
  test('skip and remove hold in the database at once', async () => {
    const fixture = useFixture()
    const skip = () =>
      personSkip({
        person: 'bruno',
        text: 'o Bruno topa comédia boba?',
        subject: 'silly_comedy',
        group: true,
      })
    const { openQuestion } = await fixture.ok(skip())

    expect(
      await query(
        fixture,
        "SELECT fato_id, pessoa, assunto, puladas FROM perguntas_abertas WHERE pessoa = 'bruno'",
      ),
    ).toEqual([
      {
        fato_id: openQuestion.factId,
        pessoa: 'bruno',
        assunto: 'comedia_boba',
        puladas: 1,
      },
    ])

    await fixture.ok(skip())
    expect(
      await query(
        fixture,
        "SELECT count(*) AS n FROM perguntas_abertas WHERE pessoa = 'bruno'",
      ),
    ).toEqual([{ n: 0 }])
  })
})

describe('pessoa pular and perguntas', () => {
  test('skipped again with a subject keeps the subject', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personSkip({ person: 'bruno', text: 'o Bruno topa comédia boba?' }),
    )

    const result = await fixture.ok(
      personSkip({
        person: 'bruno',
        text: 'o Bruno topa comédia boba?',
        subject: 'silly_comedy',
        group: true,
      }),
    )

    expect(result.dropped).toBe(true)
    expect([result.openQuestion.subject, result.openQuestion.skips]).toEqual([
      'silly_comedy',
      2,
    ])
  })
})

describe('pessoa pular and perguntas', () => {
  test('a database from before the open questions takes a write to the Pessoa', async () => {
    const fixture = useFixture()
    await fixture.ok(
      Effect.gen(function* () {
        yield* (yield* Sqlite).write((db) =>
          db.exec('DROP TABLE perguntas_abertas'),
        )
      }),
    )

    await fixture.ok(
      personVeto({ person: 'bruno', text: 'esse não', target: FAROL }),
    )
    await fixture.ok(
      personSkip({
        person: 'bruno',
        text: 'o Bruno topa comédia boba?',
        subject: 'silly_comedy',
        group: true,
      }),
    )

    expect(
      await query(
        fixture,
        'SELECT pessoa, assunto FROM perguntas_abertas ORDER BY pessoa',
      ),
    ).toEqual([{ pessoa: 'bruno', assunto: 'comedia_boba' }])
    expect(
      await query(fixture, `SELECT pessoa FROM vetos WHERE alvo = '${FAROL}'`),
    ).toEqual([{ pessoa: 'bruno' }])
  })
})

describe('pessoa pular and perguntas', () => {
  test('a film as subject is invalid usage; a group outside the file is an unknown target', async () => {
    const fixture = useFixture()

    expect(
      await errorOf(
        fixture,
        personSkip({ person: 'bruno', text: 'e o Farol?', subject: FAROL }),
      ),
    ).toEqual({
      exitCode: 2,
      code: 'invalid_usage',
      message:
        "o assunto é uma entidade (Q...) ou um grupo, não um filme: 'tt9000101'",
    })
    expect(
      await errorOf(
        fixture,
        personSkip({
          person: 'bruno',
          text: 'besteirol?',
          subject: 'Qx',
          group: true,
        }),
      ),
    ).toMatchObject({ code: 'unknown_target' })
  })
})

describe('pessoa remover', () => {
  test('removes the Declarado by its fato_id from the file and the database', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personState({
        person: 'teo',
        text: 'adoro esse',
        target: FAROL,
        reaction: 'love',
      }),
    )
    const kept = (
      await fixture.ok(personState({ person: 'teo', text: 'gosto de comédia' }))
    ).stated
    const [wrong] = (await fixture.ok(personView('teo'))).stated

    const result = await fixture.ok(
      personRemove({
        person: 'teo',
        kind: 'stated',
        id: wrong?.factId ?? '',
      }),
    )

    expect(result).toMatchObject({
      person: 'teo',
      kind: 'stated',
      removed: { factId: wrong?.factId, text: 'adoro esse' },
    })
    expect(
      (await fixture.ok(personView('teo'))).stated.map((s) => s.factId),
    ).toEqual([kept.factId])
    expect(
      await query(
        fixture,
        "SELECT fato_id FROM declarados WHERE pessoa = 'teo'",
      ),
    ).toEqual([{ fato_id: kept.factId }])
    expect(
      await query(
        fixture,
        `SELECT count(*) AS n FROM notas WHERE pessoa = 'teo' AND filme_id = '${FAROL}'`,
      ),
    ).toEqual([{ n: 0 }])
    expect(read(fixture, 'teo')).not.toContain('adoro esse')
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
})

describe('pessoa remover', () => {
  test('a target with more than one Relato asks for the fato_id', async () => {
    const fixture = useFixture()
    const one = (
      await fixture.ok(
        personReport({
          person: 'teo',
          text: 'gosta de comédia',
          target: COMEDY,
          reaction: 'like',
        }),
      )
    ).report
    const other = (
      await fixture.ok(
        personReport({
          person: 'teo',
          text: 'ri à toa com comédia',
          target: COMEDY,
          reaction: 'love',
        }),
      )
    ).report

    expect(
      await errorOf(
        fixture,
        personRemove({ person: 'teo', kind: 'report', id: COMEDY }),
      ),
    ).toEqual({
      exitCode: 1,
      code: 'ambiguous_report',
      message: `mais de um relato de teo tem o alvo ${COMEDY}; escolha pelo fato_id: ${one.factId}, ${other.factId}`,
    })

    await fixture.ok(
      personRemove({ person: 'teo', kind: 'report', id: other.factId }),
    )

    expect(
      (await fixture.ok(personView('teo'))).reports.map((r) => r.text),
    ).toEqual(['gosta de comédia'])
    expect(
      await query(fixture, "SELECT texto FROM relatos WHERE pessoa = 'teo'"),
    ).toEqual([{ texto: 'gosta de comédia' }])
  })
})

describe('pessoa remover', () => {
  test('an item not in the file is an error and nothing changes', async () => {
    const fixture = useFixture()
    await fixture.ok(personState({ person: 'teo', text: 'gosto de comédia' }))
    const before = read(fixture, 'teo')

    expect(
      await errorOf(
        fixture,
        personRemove({
          person: 'teo',
          kind: 'stated',
          id: 'declarados:nao-existe',
        }),
      ),
    ).toEqual({
      exitCode: 1,
      code: 'unknown_stated',
      message:
        "teo não tem declarado com fato_id ou alvo 'declarados:nao-existe' no arquivo",
    })
    expect(read(fixture, 'teo')).toBe(before)
  })

  test('an imported Declarado points to importar --remover', async () => {
    const fixture = useFixture()

    const error = await errorOf(
      fixture,
      personRemove({
        person: 'teo',
        kind: 'stated',
        id: 'letterboxd:0123abcd',
      }),
    )

    expect(error.message).toBe(
      "teo não tem declarado com fato_id ou alvo 'letterboxd:0123abcd' no arquivo; " +
        'ele veio de um import: tire o import com `importar --remover`',
    )
  })
})

describe('pessoa remover', () => {
  test('a removed Já visto leaves the database, as a reload agrees', async () => {
    const fixture = useFixture()
    const seen = (
      await fixture.ok(
        personSeen({
          person: 'teo',
          film: PEQUENOS_MILAGRES,
          rating: '8/10',
        }),
      )
    ).seen
    const kept = (
      await fixture.ok(personSeen({ person: 'teo', film: CASA_CHEIA }))
    ).seen

    const result = await fixture.ok(
      personRemove({ person: 'teo', kind: 'seen', id: seen.factId }),
    )

    expect(result.removed).toMatchObject({ film: PEQUENOS_MILAGRES })
    const sql =
      "SELECT fato_id FROM ja_visto WHERE pessoa = 'teo' UNION ALL " +
      "SELECT fato_id FROM notas WHERE pessoa = 'teo' ORDER BY 1"
    expect(await query(fixture, sql)).toEqual([{ fato_id: kept.factId }])
    await fixture.ok(reloadPeople)
    expect(await query(fixture, sql)).toEqual([{ fato_id: kept.factId }])
    expect(split(read(fixture, 'teo')).body).toContain(
      '## Já vistos\n\n- 2026-11-20 · conversa com o Dono · Casa Cheia (tt9000602)\n',
    )
  })
})

describe('pessoa remover', () => {
  test('removes an answered question by its subject or its fato_id', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personSkip({
        person: 'bruno',
        text: 'o Bruno curte a Helena Prado?',
        subject: HELENA,
      }),
    )
    const stays = (
      await fixture.ok(
        personSkip({ person: 'bruno', text: 'Curte filme mudo?' }),
      )
    ).openQuestion

    const result = await fixture.ok(
      personRemove({ person: 'bruno', kind: 'open_question', id: HELENA }),
    )

    expect([result.kind, result.removed]).toEqual([
      'open_question',
      expect.objectContaining({ subject: HELENA }),
    ])
    expect((await fixture.ok(personQuestions('bruno'))).openQuestions).toEqual([
      stays,
    ])
    await fixture.ok(
      personRemove({
        person: 'bruno',
        kind: 'open_question',
        id: stays.factId,
      }),
    )
    expect(frontmatter(fixture, 'bruno')).not.toHaveProperty('open_questions')
  })
})

describe('pessoa remover', () => {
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
})

describe('pessoa remover', () => {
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
    ).toMatchObject({ exitCode: 1, code: 'unknown_session' })
  })
})

// Compatibility

// The Compatibilidade [compatibility] between Pessoas (#403): on her page,
// how close each other Pessoa rates the films both rated, each Nota read on
// its own Escala, and the films where they agree and diverge most.
//
// Every Pessoa of the fixture has fewer Notas than `[rating_percentile]
// min_ratings`, so each Nota is read on the MovieLens population: 1 is
// 0,04, 2 is 0,14, 3 is 0,41, 3,5 is 0,59, 4 is 0,77, 4,5 is 0,92 and 5 is
// 0,98. Bruno shares 4 films with Quim and 2 with Iara (LEIAME.md).

const MIN_SHARED = 'min_shared = 10\nfilms = 3'

describe('the compatibility between Pessoas', () => {
  test('with each Pessoa that shares enough films, closest first', async () => {
    const fixture = useFixture()
    const weights = weightsWith(
      fixture,
      MIN_SHARED,
      'min_shared = 2\nfilms = 3',
    )

    const compatibility = await fixture.ok(
      personCompatibility({ person: 'bruno' }),
      weights,
    )

    expect(compatibility.minShared).toBe(2)
    expect(compatibility.others.map((o) => [o.person, o.shared])).toEqual([
      ['iara', 2],
      ['quim', 4],
    ])
    const [iara, quim] = compatibility.others
    // 1 − mean(|0,98 − 0,41|, |0,98 − 0,77|) = 0,61.
    expect(iara?.agreement).toBeCloseTo(0.61)
    // 1 − mean(0,06, 0,33, 0,88, 0,84).
    expect(quim?.agreement).toBeCloseTo(0.4725)
  })

  test('the films where they agree and diverge most, never both', async () => {
    const fixture = useFixture()
    const weights = weightsWith(
      fixture,
      MIN_SHARED,
      'min_shared = 2\nfilms = 3',
    )

    const { others } = await fixture.ok(
      personCompatibility({ person: 'bruno' }),
      weights,
    )

    const quim = others.find((o) => o.person === 'quim')
    expect(quim?.name).toBe('Quim')
    // Her Nota and his, 1 to 10, as the app shows them.
    expect(quim?.agree).toEqual([
      {
        filmId: 'tt9000201',
        title: 'Ponte Aérea',
        year: 2016,
        mine: 9,
        theirs: 10,
      },
      {
        filmId: 'tt9000102',
        title: 'Maré Baixa',
        year: 2015,
        mine: 9,
        theirs: 7,
      },
    ])
    expect(quim?.diverge).toEqual([
      {
        filmId: 'tt9000501',
        title: 'Barulho',
        year: 2013,
        mine: 2,
        theirs: 9,
      },
      {
        filmId: 'tt9000401',
        title: 'Fronteira',
        year: 2008,
        mine: 10,
        theirs: 4,
      },
    ])
    const iara = others.find((o) => o.person === 'iara')
    expect(iara?.agree.map((f) => f.filmId)).toEqual(['tt9000401'])
    expect(iara?.diverge.map((f) => f.filmId)).toEqual(['tt9000101'])
  })

  test('between films as close, the one both liked more agrees first', async () => {
    const fixture = useFixture()
    // Iara gives Rio Abaixo (303) and Inverno em Lisboa (402) what Bruno gave:
    // 3,5 (0,59) and 4 (0,77). Both are 0 apart; 402 is higher.
    const catalog = join(fixture.root, 'catalogo')
    cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
    appendFileSync(
      join(catalog, 'notas.csv'),
      [
        'iara,tt9000303,3.5,2025-09-01,Letterboxd da Iara',
        'iara,tt9000402,4.0,2025-09-02,Letterboxd da Iara',
      ].join('\n') + '\n',
    )
    const vars = {
      FILMES_CATALOGO: catalog,
      ...weightsWith(fixture, MIN_SHARED, 'min_shared = 2\nfilms = 3'),
    }
    await fixture.ok(rebuild, vars)

    const { others } = await fixture.ok(
      personCompatibility({ person: 'bruno' }),
      vars,
    )

    const iara = others.find((o) => o.person === 'iara')
    expect(iara?.shared).toBe(4)
    expect(iara?.agree.map((f) => f.filmId)).toEqual(['tt9000402', 'tt9000303'])
    expect(iara?.diverge.map((f) => f.filmId)).toEqual([
      'tt9000101',
      'tt9000401',
    ])
  })

  test('below the minimum of shared films, no one', async () => {
    const fixture = useFixture()

    const compatibility = await fixture.ok(
      personCompatibility({ person: 'bruno' }),
    )

    expect(compatibility).toEqual({
      person: 'bruno',
      minShared: 10,
      others: [],
    })
  })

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
  test('names the directors and genres above her median, with the films behind each', async () => {
    const fixture = useFixture()

    const analysis = await analysisOf(fixture, 'bruno', 11)

    // Bruno's 11 Notas: 1, 2, 3,5, 4, 4, 4, 4, 4,5, 4,5, 5, 5. Median 4.
    expect(analysis?.ratings).toBe(11)
    expect(analysis?.median).toBe(4)
    // Helena Prado: 5, 4,5 and 4, 0,3 above the median once two films of
    // her median are added to hers. Rui Tavares: 5 and 4 (0,25). Otávio
    // Lins: 4,5 and 4 (0,125). Marta Quintal (4 and 3,5) and Caio Brandão
    // (1 and 2) fall below.
    expect(analysis?.directors).toEqual([
      {
        key: 'Q9000001',
        label: 'Helena Prado',
        mean: 4.5,
        count: 3,
        films: [
          {
            filmId: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            rating: 5,
          },
          {
            filmId: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            rating: 4.5,
          },
          {
            filmId: 'tt9000103',
            title: 'Cidade de Vidro',
            year: 2018,
            rating: 4,
          },
        ],
      },
      {
        key: 'Q9000004',
        label: 'Rui Tavares',
        mean: 4.5,
        count: 2,
        films: [
          { filmId: 'tt9000401', title: 'Fronteira', year: 2008, rating: 5 },
          {
            filmId: 'tt9000402',
            title: 'Inverno em Lisboa',
            year: 2011,
            rating: 4,
          },
        ],
      },
      {
        key: 'Q9000002',
        label: 'Otávio Lins',
        mean: 4.25,
        count: 2,
        films: [
          {
            filmId: 'tt9000201',
            title: 'Ponte Aérea',
            year: 2016,
            rating: 4.5,
          },
          {
            filmId: 'tt9000202',
            title: 'O Último Bonde',
            year: 2019,
            rating: 4,
          },
        ],
      },
    ])
    // The IMDb genre, in Portuguese. Crime and Romance have one film each:
    // one film says nothing of a genre.
    expect(analysis?.genres.map((g) => [g.label, g.mean, g.count])).toEqual([
      ['Drama', 4.5, 3],
    ])
    // Rita Lobo is in one film of his; the 2010s average 3,83.
    expect(analysis?.actors).toEqual([])
    expect(analysis?.decades).toEqual([])
  })

  test('names the decades she rates above her median', async () => {
    const fixture = useFixture()

    const analysis = await analysisOf(fixture, 'quim', 4)

    // Quim: 5, 4,5 and 3,5 in the 2010s, 2 in 2008. Median 4.
    expect(analysis?.decades).toEqual([
      {
        key: '2010',
        label: '2010',
        mean: 13 / 3,
        count: 3,
        films: [
          {
            filmId: 'tt9000201',
            title: 'Ponte Aérea',
            year: 2016,
            rating: 5,
          },
          { filmId: 'tt9000501', title: 'Barulho', year: 2013, rating: 4.5 },
          {
            filmId: 'tt9000102',
            title: 'Maré Baixa',
            year: 2015,
            rating: 3.5,
          },
        ],
      },
    ])
  })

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

  test('is absent below the Notas of her own Escala, and unless asked', async () => {
    const fixture = useFixture()

    // Bruno has 11 Notas, below the 20 of `[rating_percentile]`.
    const view = await fixture.ok(personView('bruno', { tasteAnalysis: true }))
    const unasked = await fixture.ok(
      personView('bruno'),
      scaleFrom(fixture, 11),
    )

    expect(view.tasteAnalysis).toBeUndefined()
    expect(unasked.tasteAnalysis).toBeUndefined()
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

test('with a minimum of 11, Bruno no longer has few', async () => {
  const fixture = useFixture()
  const minimum = weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 11')

  expect(await fixture.ok(fewRatings({ person: 'bruno' }), minimum)).toBe(false)
  expect(
    await fixture.ok(fewRatings({ person: 'dono' }), minimum, {
      owner: 'bruno',
    }),
  ).toBe(false)
})

test('a Pessoa the engine does not know is refused', async () => {
  const outcome = await useFixture().run(fewRatings({ person: 'ninguem' }))

  expect(outcome.exitCode).not.toBe(0)
})

// Choice settings

// Como o app escolhe (#1000, map #985): each Pessoa sets the Candidate
// minimums (films and series), the weight of each elo and the bonuses for
// herself; today's config is the default. In a group the minimums take the
// strictest Presente and the bonuses the mean, each Presente's elo weights
// weigh only her own Evidências (#1300), and the Session records what it
// used.

const DEFAULTS = {
  film: { min_rating: 7, min_votes: 1000 },
  show: { min_rating: 7, min_votes: 1000 },
  links: {
    director: 1,
    writer: 0.8,
    cast: 0.5,
    cinematography: 0.5,
    producer: 0.5,
    series: 1,
    creator: 1,
    genre: 0.3,
  },
  bonuses: {
    imdb_rating: 0.3,
    awards: 0.1,
    curated_lists: 0.1,
    critics: 0.1,
    era: 0.2,
  },
}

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

/** The contribution of Iara's Evidence that says `text`, on any film. */
const contributionOf = (
  films: Awaited<ReturnType<typeof ranked>>['films'],
  text: string,
) =>
  films
    .flatMap((film) => film.evidence['iara'] ?? [])
    .find((e) => e.text.includes(text))?.contribution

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
  test('a Pessoa without settings has today’s config, and nothing in her file', async () => {
    const fixture = useFixture()

    const read = await fixture.ok(choiceSettings({ person: 'iara' }))

    expect(read).toEqual({
      person: 'iara',
      name: 'Iara',
      values: DEFAULTS,
      defaults: DEFAULTS,
      settings: {},
    })
    expect(front(fixture, 'people/iara.md')).not.toHaveProperty('settings')
  })

  test('saving keeps only the values off the default; "Voltar ao padrão" takes them out', async () => {
    const fixture = useFixture()

    const saved = await fixture.ok(
      choiceSettingsSet({
        person: 'iara',
        settings: {
          film: { min_rating: 7, min_votes: 25000 },
          links: { director: 2, writer: 0.8 },
          bonuses: { awards: 0 },
        },
      }),
    )

    const kept = {
      film: { min_votes: 25000 },
      links: { director: 2 },
      bonuses: { awards: 0 },
    }
    expect(saved.new).toBe(true)
    expect(saved.settings).toEqual(kept)
    expect(saved.values.film).toEqual({ min_rating: 7, min_votes: 25000 })
    expect(saved.values.links['director']).toBe(2)
    expect(front(fixture, 'people/iara.md')['settings']).toEqual(kept)
    expect(
      (await fixture.ok(choiceSettings({ person: 'iara' }))).settings,
    ).toEqual(kept)

    const again = await fixture.ok(
      choiceSettingsSet({ person: 'iara', settings: kept }),
    )
    const reset = await fixture.ok(
      choiceSettingsSet({ person: 'iara', settings: {} }),
    )

    expect(again.new).toBe(false)
    expect(reset).toMatchObject({ new: true, settings: {}, values: DEFAULTS })
    expect(front(fixture, 'people/iara.md')).not.toHaveProperty('settings')
  })

  test.each([
    [{ film: { min_rating: 11 } }, 'nota mínima de filmes fora de 1 a 9.5: 11'],
    [
      { show: { min_votes: 2500.5 } },
      'votos mínimos de séries precisam ser inteiros: 2500.5',
    ],
    [{ links: { music: 1 } }, 'links.music: use director, writer'],
    [{ bonuses: { awards: -1 } }, 'bonuses.awards fora de 0 a 5: -1'],
    [{ era: { weight: 1 } }, 'era: use film, show, links ou bonuses'],
    [{ film: { min_votes: '5000' } }, 'film.min_votes precisa ser um número'],
    [{ film: 5 }, 'film precisa ser um objeto'],
    [{ film: { max: 1 } }, 'film.max: use min_rating ou min_votes'],
    [[1], 'as configurações precisam ser um objeto'],
  ])('%j is refused and her file stays', async (settings, message) => {
    const fixture = useFixture()
    await fixture.ok(
      choiceSettingsSet({ person: 'iara', settings: { links: { cast: 1 } } }),
    )

    const refused = await fixture.run(
      choiceSettingsSet({ person: 'iara', settings }),
    )

    expect(refused.output).toMatchObject({
      error: {
        code: 'invalid_usage',
        message: expect.stringContaining(message),
      },
    })
    expect(front(fixture, 'people/iara.md')['settings']).toEqual({
      links: { cast: 1 },
    })
  })

  test('a file with settings out of their bounds is invalid data', async () => {
    const fixture = useFixture()
    const text = fixture.docs.read('people/iara.md')
    fixture.docs.write(
      'people/iara.md',
      text.replace('---\n', '---\nsettings:\n  film:\n    min_rating: 20\n'),
    )

    const read = await fixture.run(choiceSettings({ person: 'iara' }))

    expect(read.output).toMatchObject({
      error: {
        code: 'invalid_data',
        message: expect.stringContaining('settings: nota mínima de filmes'),
      },
    })
  })

  test('her minimum votes leave out the films below it, and the list says what it used', async () => {
    const fixture = useFixture()
    const before = await ranked(fixture, { attendees: ['iara'], count: 10 })
    await fixture.ok(
      choiceSettingsSet({
        person: 'iara',
        settings: { film: { min_votes: 25000 } },
      }),
    )

    const after = await ranked(fixture, { attendees: ['iara'], count: 10 })

    expect(before.settings).toBeUndefined()
    expect(before.films.some((f) => (VOTES[f.id] ?? 0) < 25000)).toBe(true)
    expect(after.settings).toEqual({ film: { min_votes: 25000 } })
    expect(after.films.length).toBeGreaterThan(0)
    for (const film of after.films)
      expect(VOTES[film.id] ?? Infinity).toBeGreaterThanOrEqual(25000)
  })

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

  test('the weight of an elo multiplies her Evidence through it', async () => {
    const fixture = useFixture()
    const text = 'também de Rui Tavares'
    const before = await ranked(fixture, { attendees: ['iara'], count: 10 })
    await fixture.ok(
      choiceSettingsSet({
        person: 'iara',
        settings: { links: { director: 2 } },
      }),
    )

    const after = await ranked(fixture, { attendees: ['iara'], count: 10 })

    expect(contributionOf(before.films, text)).toBe(0.5064)
    expect(contributionOf(after.films, text)).toBe(1.0127)
  })

  test('in a group, the strictest minimum, the mean bonus and her own elo weight, recorded in the Session', async () => {
    const fixture = useFixture()
    await fixture.ok(
      choiceSettingsSet({
        person: 'iara',
        settings: { film: { min_votes: 25000 }, links: { director: 2 } },
      }),
    )
    await fixture.ok(
      choiceSettingsSet({
        person: 'teo',
        settings: { film: { min_votes: 15000 }, bonuses: { era: 0 } },
      }),
    )

    const group = await ranked(fixture, {
      attendees: ['iara', 'teo'],
      count: 10,
    })
    const session = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], count: 5 }),
    )
    const context = front(fixture, `sessions/${session.session.id}.md`)[
      'context'
    ] as Record<string, unknown>

    const merged = {
      film: { min_votes: 25000 },
      links: { iara: { director: 2 } },
      bonuses: { era: 0.1 },
    }
    expect(group.settings).toEqual(merged)
    for (const film of group.films)
      expect(VOTES[film.id] ?? Infinity).toBeGreaterThanOrEqual(25000)
    // Her elo weight is hers alone: not averaged with Teo's default.
    expect(contributionOf(group.films, 'também de Rui Tavares')).toBe(1.0127)
    // The Dono set nothing: the minimum is Iara's, the weight hers.
    expect(context['settings']).toEqual({
      film: { min_votes: 25000 },
      links: { iara: { director: 2 } },
    })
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

  test('her Prateleiras, kept by the day, follow a change on the same day', async () => {
    const fixture = useFixture()
    // One engine for the three calls: the Prateleiras live in its memory.
    const engine = makeEngine(fixture.vars)
    onTestFinished(() => engine.dispose())
    const ids = (s: Shelves) =>
      s.shelves.flatMap((shelf) => shelf.films.map((f) => f.id))

    const shelvesNow = async () => {
      const outcome = await engine.run(shelves({ person: 'iara' }))
      if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
      return outcome.output
    }

    const before = await shelvesNow()
    const saved = await engine.run(
      choiceSettingsSet({
        person: 'iara',
        settings: { film: { min_votes: 25000 } },
      }),
    )
    const after = await shelvesNow()

    expect(saved.exitCode).toBe(0)
    expect(ids(before).some((id) => (VOTES[id] ?? 0) < 25000)).toBe(true)
    expect(ids(after).length).toBeGreaterThan(0)
    for (const id of ids(after))
      expect(VOTES[id] ?? Infinity).toBeGreaterThanOrEqual(25000)
  })
})

// Link weight preview

// The preview of an elo weight (#544, #1300): the Pessoa's solo top list
// now and with the new weight, the films that enter or leave marked, and
// nothing written.
//
// In the fixture (see its LEIAME), Voo Noturno reaches Bruno only through
// Rita Lobo in the cast; it is 13th in her solo list, and without the cast
// it falls behind the films nobody has a Fact on.

const titles = (films: LinkWeightPreview['now']) => films.map((f) => f.title)

describe('previewing an elo weight', () => {
  test('cast at Não conta drops a film carried only by a cast link', async () => {
    const fixture = useFixture()
    const preview = await fixture.ok(
      previewLinkWeight({
        person: 'bruno',
        link: 'cast',
        weight: 0,
        count: 13,
      }),
    )

    expect(preview).toMatchObject({
      person: 'bruno',
      link: 'cast',
      from: 0.5,
      weight: 0,
    })
    expect(titles(preview.now)).toContain('Voo Noturno')
    expect(titles(preview.after)).not.toContain('Voo Noturno')
    expect(preview.now.find((f) => f.title === 'Voo Noturno')?.change).toBe(
      'out',
    )
    expect(preview.after.filter((f) => f.change === 'in')).toHaveLength(
      preview.now.filter((f) => f.change === 'out').length,
    )
  })

  test('writes nothing: her weight stays as it was', async () => {
    const fixture = useFixture()
    await fixture.ok(
      previewLinkWeight({ person: 'bruno', link: 'cast', weight: 0 }),
    )

    expect(
      (await fixture.ok(choiceSettings({ person: 'bruno' }))).settings,
    ).toEqual({})
  })

  test('a solo top 10 by default', async () => {
    const preview = await useFixture().ok(
      previewLinkWeight({ person: 'bruno', link: 'cast', weight: 0.75 }),
    )

    expect(preview.now).toHaveLength(10)
    expect(preview.after).toHaveLength(10)
  })

  test('the weight she already has changes nothing', async () => {
    const fixture = useFixture()
    await fixture.ok(
      choiceSettingsSet({
        person: 'bruno',
        settings: { links: { cast: 0.25 } },
      }),
    )
    const preview = await fixture.ok(
      previewLinkWeight({ person: 'bruno', link: 'cast', weight: 0.25 }),
    )

    expect(preview.from).toBe(0.25)
    expect(titles(preview.after)).toEqual(titles(preview.now))
    expect(
      [...preview.now, ...preview.after].every((f) => f.change === null),
    ).toBe(true)
  })
})
