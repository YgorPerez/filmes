import * as names from '../python-names.ts'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  personCreate,
  personEdit,
  personReport,
  personSeen,
  personState,
  personVeto,
  personView,
  Sqlite,
  type EngineServices,
  type Run,
  addItem,
  createPerson,
  decodePerson,
  decodePersonSync,
  EngineError,
  items,
  LEVELS,
  LINKS,
  parseYaml,
  readPeople,
  readPerson,
  removeItem,
  resolvePerson,
  savePerson,
  skipQuestion,
  STATEMENT_REACTIONS,
  type OpenQuestion,
  type Person,
  importTrakt,
  personRename,
  signIn,
  childBirthYearSet,
  editSessionAttendees,
  ratingProgress,
  recommendSession,
  sessionRedoRequest,
  yamlToJson,
  setupGuide,
  skipSetupStep,
  peopleCounts,
  personDelete,
  personSessions,
  recordFeedback,
  addHouseholdMember,
  compareStats,
  createHousehold,
  personCompatibility,
  personImports,
  readVisiblePeople,
  stremioConnect,
  type RunOptions,
  swipeTutorialDone,
  swipeTutorialSeen,
} from '../../src/index.ts'
import {
  doc,
  FIXTURE_TODAY,
  useFixture,
  type Fixture,
  ROOT,
} from '../fixture.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { zipOf } from '../imports/zip.ts'
import { weightsWith } from '../recommendation/support.ts'
import { AUTHOR, signUp } from '../data/accounts.ts'

const file = (slug: string) => doc('people', `${slug}.md`)

// Edit

// `person edit` (#330): a Declarado, a Relato, a Veto or a Já visto
// corrected in place, keeping its date and line, with `editado <today>`
// outside the fato_id.

const TERROR = 'Q9001801'
const COMEDY = 'Q9001802'
const FAROL = 'tt9000101'
const PEQUENOS_MILAGRES = 'tt9000601'

const read = (fixture: Fixture, slug: string) =>
  fixture.docs.read(doc('people', `${slug}.md`))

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
  if (outcome.exitCode !== 0) return outcome.output.error
  throw new Error('expected an error')
}

const ana = (fixture: Fixture) =>
  fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))

describe('person edit', () => {
  test('a Declarado keeps its date and line, and says when it was edited', async () => {
    const fixture = useFixture()
    await ana(fixture)
    const first = await fixture.ok(
      personState({
        person: 'ana',
        text: 'adoro terror',
        target: TERROR,
        reaction: 'love',
        date: '2024-03-12',
      }),
    )
    await fixture.ok(personState({ person: 'ana', text: 'gosto de comédia' }))

    const result = await fixture.ok(
      personEdit({
        person: 'ana',
        kind: 'stated',
        id: first.stated.factId,
        text: 'adoro terror dos anos 80',
        reaction: 'like',
      }),
    )

    expect(result).toMatchObject({
      changed: true,
      edited: {
        text: 'adoro terror dos anos 80',
        reaction: 'like',
        target: TERROR,
        date: '2024-03-12',
        edited: FIXTURE_TODAY,
      },
    })
    const lines = read(fixture, 'ana')
      .split('\n')
      .filter((l) => l.startsWith('- '))
    expect(lines).toEqual([
      `- 2024-03-12 · conversa com o Dono · genérico · gosta de Terror (${TERROR}) · "adoro terror dos anos 80" · editado ${FIXTURE_TODAY}`,
      expect.stringContaining('"gosto de comédia"'),
    ])
    const view = await fixture.ok(personView('ana'))
    expect(view.stated[0]).toEqual(result.edited)
    expect(
      await query(
        fixture,
        "SELECT fato_id FROM declarados WHERE pessoa = 'ana'",
      ),
    ).toContainEqual({ fato_id: result.edited.factId })
  })

  test('the edit date is not part of the fato_id', async () => {
    const fixture = useFixture()
    await ana(fixture)
    const first = await fixture.ok(
      personState({ person: 'ana', text: 'adoro esse', target: FAROL }),
    )
    const edited = await fixture.ok(
      personEdit({
        person: 'ana',
        kind: 'stated',
        id: first.stated.factId,
        text: 'adoro',
      }),
    )
    const back = await fixture.ok(
      personEdit({
        person: 'ana',
        kind: 'stated',
        id: edited.edited.factId,
        text: 'adoro esse',
      }),
    )

    expect(back.edited.factId).toBe(first.stated.factId)
    expect(back.edited).toMatchObject({ edited: FIXTURE_TODAY })
  })

  test('an edit that changes nothing writes nothing', async () => {
    const fixture = useFixture()
    await ana(fixture)
    const first = await fixture.ok(
      personState({ person: 'ana', text: 'adoro esse', target: FAROL }),
    )
    const before = read(fixture, 'ana')

    const result = await fixture.ok(
      personEdit({
        person: 'ana',
        kind: 'stated',
        id: first.stated.factId,
        text: 'adoro esse',
      }),
    )

    expect(result.changed).toBe(false)
    expect(result.edited).not.toHaveProperty('edited')
    expect(read(fixture, 'ana')).toBe(before)
  })

  test('a Relato can lose its target and its reaction', async () => {
    const fixture = useFixture()
    await ana(fixture)
    const first = await fixture.ok(
      personReport({
        person: 'ana',
        text: 'ama comédia',
        target: COMEDY,
        reaction: 'love',
      }),
    )

    const result = await fixture.ok(
      personEdit({
        person: 'ana',
        kind: 'report',
        id: first.report.factId,
        target: null,
        reaction: null,
      }),
    )

    expect(result.edited).toMatchObject({
      text: 'ama comédia',
      target: null,
      reaction: null,
      label: null,
    })
  })

  test('a Veto changes its target in the frontmatter, and its label follows', async () => {
    const fixture = useFixture()
    await ana(fixture)
    await fixture.ok(
      personVeto({
        person: 'ana',
        text: 'nunca vê terror',
        target: TERROR,
        date: '2024-01-02',
      }),
    )

    const result = await fixture.ok(
      personEdit({
        person: 'ana',
        kind: 'veto',
        id: TERROR,
        target: 'slow',
        text: 'nada lento',
      }),
    )

    expect(result.edited).toMatchObject({
      text: 'nada lento',
      target: 'slow',
      label: 'lento',
      date: '2024-01-02',
      edited: FIXTURE_TODAY,
    })
    expect(read(fixture, 'ana')).toContain(`edited: '${FIXTURE_TODAY}'`)
    expect(
      await query(fixture, "SELECT alvo FROM vetos WHERE pessoa = 'ana'"),
    ).toEqual([{ alvo: 'lento' }])
  })

  test('a Veto cannot take the target of another one', async () => {
    const fixture = useFixture()
    await ana(fixture)
    await fixture.ok(
      personVeto({ person: 'ana', text: 'nunca terror', target: TERROR }),
    )
    await fixture.ok(
      personVeto({ person: 'ana', text: 'nunca comédia', target: COMEDY }),
    )
    const before = read(fixture, 'ana')

    expect(
      await errorOf(
        fixture,
        personEdit({
          person: 'ana',
          kind: 'veto',
          id: TERROR,
          target: COMEDY,
        }),
      ),
    ).toMatchObject({ code: 'invalid_usage', reason: 'duplicate_item' })
    expect(read(fixture, 'ana')).toBe(before)
  })

  test('a Já visto changes its Nota and its Fonte, not its film', async () => {
    const fixture = useFixture()
    await ana(fixture)
    const first = await fixture.ok(
      personSeen({
        person: 'ana',
        film: PEQUENOS_MILAGRES,
        rating: '4',
        date: '2023-05-01',
      }),
    )

    const result = await fixture.ok(
      personEdit({
        person: 'ana',
        kind: 'seen',
        id: first.seen.factId,
        rating: '7/10',
        source: 'cinema com a Bia',
      }),
    )

    expect(result.edited).toMatchObject({
      film: PEQUENOS_MILAGRES,
      rating: 3.5,
      source: 'cinema com a Bia',
      date: '2023-05-01',
      edited: FIXTURE_TODAY,
    })
    expect(read(fixture, 'ana')).toContain(
      `· nota 3,5 · editado ${FIXTURE_TODAY}`,
    )
    expect(
      await query(
        fixture,
        `SELECT nota FROM notas WHERE pessoa = 'ana' AND filme_id = '${PEQUENOS_MILAGRES}'`,
      ),
    ).toEqual([{ nota: 3.5 }])

    expect(
      await errorOf(
        fixture,
        personEdit({
          person: 'ana',
          kind: 'seen',
          id: PEQUENOS_MILAGRES,
          target: FAROL,
        }),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
  })

  test('a Já visto can lose its Nota', async () => {
    const fixture = useFixture()
    await ana(fixture)
    await fixture.ok(
      personSeen({ person: 'ana', film: PEQUENOS_MILAGRES, rating: '4' }),
    )

    const result = await fixture.ok(
      personEdit({
        person: 'ana',
        kind: 'seen',
        id: PEQUENOS_MILAGRES,
        rating: null,
      }),
    )

    expect(result.edited).toMatchObject({ rating: null })
    expect(read(fixture, 'ana')).toContain(
      `(${PEQUENOS_MILAGRES}) · editado ${FIXTURE_TODAY}`,
    )
  })

  test('what is not in her file is not found', async () => {
    const fixture = useFixture()
    await ana(fixture)

    expect(
      await errorOf(
        fixture,
        personEdit({
          person: 'ana',
          kind: 'stated',
          id: 'letterboxd:abc',
          text: 'x',
        }),
      ),
    ).toMatchObject({ code: 'unknown_stated' })
  })

  test('a target two items share asks for the fato_id', async () => {
    const fixture = useFixture()
    await ana(fixture)
    await fixture.ok(personState({ person: 'ana', text: 'um', target: FAROL }))
    await fixture.ok(
      personState({ person: 'ana', text: 'dois', target: FAROL }),
    )

    expect(
      await errorOf(
        fixture,
        personEdit({
          person: 'ana',
          kind: 'stated',
          id: FAROL,
          text: 'três',
        }),
      ),
    ).toMatchObject({ code: 'ambiguous_stated' })
  })

  test('a Declarado cannot become another one of hers', async () => {
    const fixture = useFixture()
    await ana(fixture)
    await fixture.ok(personState({ person: 'ana', text: 'um', target: FAROL }))
    const two = await fixture.ok(
      personState({ person: 'ana', text: 'dois', target: FAROL }),
    )

    expect(
      await errorOf(
        fixture,
        personEdit({
          person: 'ana',
          kind: 'stated',
          id: two.stated.factId,
          text: 'um',
        }),
      ),
    ).toMatchObject({ code: 'invalid_usage', reason: 'duplicate_item' })
  })

  test('a Veto to another Catalog id takes its label, and reads back edited', async () => {
    const fixture = useFixture()
    await ana(fixture)
    await fixture.ok(
      personVeto({ person: 'ana', text: 'nunca vê terror', target: TERROR }),
    )

    await fixture.ok(
      personEdit({ person: 'ana', kind: 'veto', id: TERROR, target: COMEDY }),
    )

    expect((await fixture.ok(personView('ana'))).vetoes).toEqual([
      expect.objectContaining({
        text: 'nunca vê terror',
        target: COMEDY,
        label: 'Comédia',
        edited: FIXTURE_TODAY,
      }),
    ])
  })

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

  test('a Já visto keeps its pairwise mark while its Nota stays, and the same Nota writes nothing', async () => {
    const fixture = useFixture()
    await ana(fixture)
    await fixture.ok(
      personSeen({ person: 'ana', film: PEQUENOS_MILAGRES, rating: '4' }),
    )
    const file = doc('people', 'ana.md')
    fixture.docs.write(
      file,
      read(fixture, 'ana').replace('· nota 4', '· nota 4 · par a par'),
    )

    const same = await fixture.ok(
      personEdit({
        person: 'ana',
        kind: 'seen',
        id: PEQUENOS_MILAGRES,
        rating: '8/10',
      }),
    )
    expect(same.changed).toBe(false)

    await fixture.ok(
      personEdit({
        person: 'ana',
        kind: 'seen',
        id: PEQUENOS_MILAGRES,
        source: 'cinema',
      }),
    )
    expect(read(fixture, 'ana')).toContain(
      `· nota 4 · par a par · editado ${FIXTURE_TODAY}`,
    )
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

const frontmatter = (fixture: Fixture, slug: string) => {
  const text = fixture.docs.read(file(slug))
  const value = parseYaml(text.slice(4, text.indexOf('\n---', 4)))
  return value instanceof Map ? Object.fromEntries(value) : value
}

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
]

describe('reading the Pessoas', () => {
  test('every fixture Pessoa parses', async () => {
    const fixture = useFixture()

    const people = await fixture.ok(readPeople)

    expect(people.map((p) => p.slug)).toEqual([
      'bruno',
      'iara',
      'quim',
      'rosa',
      'teo',
      'vera',
    ])
    const [bruno, iara, quim] = people
    expect(bruno).toMatchObject({
      name: 'Bruno',
      aliases: ['eu'],
      owner: true,
      email: 'bruno@example.org',
      admin: false,
      vetoes: [],
      body: '',
    })
    expect(iara).toMatchObject({ owner: false, email: 'iara@example.org' })
    expect(quim?.openQuestions).toEqual([
      {
        text: 'o Quim curte os filmes da Helena Prado?',
        subject: 'Q9000001',
        label: 'Helena Prado',
        date: '2026-11-19',
        skips: 1,
      },
    ])
  })
})

describe('reading the Pessoas', () => {
  test('a Pessoa with Vetos and body sections parses', async () => {
    const fixture = useFixture()
    write(fixture, 'carol', CAROL)

    const carol = await person(fixture, 'carol')

    expect(carol.aliases).toEqual(['Carolzinha'])
    // An unquoted date is a date to YAML 1.1, kept as its text.
    expect(carol.vetoes).toEqual([
      {
        text: 'nada da Sofia Rangel',
        target: 'Q9000018',
        label: 'Sofia Rangel',
        date: '2026-01-05',
      },
    ])
    expect(await fixture.ok(items(carol, 'stated'))).toEqual([
      {
        date: '2025-03-01',
        source: 'questionário',
        specific: false,
        reaction: 'like',
        label: 'Comédia',
        target: 'Q9001802',
        text: 'comédia sempre',
      },
      {
        date: '2026-02-02',
        source: 'questionário',
        specific: true,
        reaction: 'love',
        label: 'Barulho',
        target: 'tt9000501',
        text: 'Barulho é o melhor',
      },
    ])
    expect(await fixture.ok(items(carol, 'reports'))).toMatchObject([
      { reaction: 'dislike', target: 'Q9001803', specific: true },
    ])
    expect(await fixture.ok(items(carol, 'seen'))).toEqual([])
  })
})

describe('reading the Pessoas', () => {
  test('a line out of format is invalid_data naming the file and the line', async () => {
    const fixture = useFixture()
    write(
      fixture,
      'carol',
      CAROL.replace('2025-03-01 · questionário', 'ontem, no questionário'),
    )
    const carol = await person(fixture, 'carol')

    const error = await peopleErrorOf(fixture, items(carol, 'stated'))

    expect(error).toEqual({
      code: 'invalid_data',
      message:
        'people/carol.md, linha 5 do corpo: Declarado fora do formato: ' +
        '- ontem, no questionário · genérico · gosta de Comédia (Q9001802) · "comédia sempre"',
    })
    // Read lazily, as in Python: the other sections still read.
    expect(await fixture.ok(items(carol, 'reports'))).toHaveLength(1)
  })

  test('a date that is not a calendar date is out of format', async () => {
    const fixture = useFixture()
    write(fixture, 'carol', CAROL.replace('2026-04-04', '2026-02-30'))

    const error = await peopleErrorOf(
      fixture,
      Effect.flatMap(readPerson(file('carol')), (p) => items(p, 'reports')),
    )

    expect(error.message).toContain('linha 10 do corpo: Relato fora do formato')
  })

  test('no people folder is no Pessoa', async () => {
    const fixture = useFixture()
    fixture.docs.remove('people')

    expect(await fixture.ok(readPeople)).toEqual([])
  })
})

describe('reading the Pessoas', () => {
  test.each(INVALID_FILES)('%s is invalid_data', async (_, text, message) => {
    const fixture = useFixture()
    write(fixture, 'ana', text)

    const error = await peopleErrorOf(fixture, readPeople)

    expect(error.code).toBe('invalid_data')
    expect(error.message).toContain(message)
    expect(error.message).toContain(file('ana'))
  })

  test('a frontmatter that is a number is a defect, as in Python', async () => {
    const fixture = useFixture()
    write(fixture, 'ana', '---\n3\n---\n')

    expect((await peopleErrorOf(fixture, readPeople)).code).toBe('internal')
  })
})

describe('reading the Pessoas', () => {
  test('keys and values read as Python read them', async () => {
    const fixture = useFixture()
    write(
      fixture,
      'ana',
      [
        '---',
        'name: 1.0',
        'aliases: Ana',
        'owner: 0',
        'email: null',
        'admin: on',
        'vetoes:',
        '- {text: x, target: comedy_dumb, date: 20260101}',
        'open_questions:',
        "- {text: x?, subject: '', label: L, date: '2026-01-01', skips: 1}",
        '- {text: y?, subject: Q1, date: 2026-W01, skips: 1}',
        'imports: [{kind: letterboxd, date: 2026-01-01}]',
        '---',
        '',
        '',
        'texto',
      ].join('\n'),
    )

    const ana = await person(fixture, 'ana')

    expect(ana).toMatchObject({
      name: '1.0',
      // A str is iterated by character.
      aliases: ['A', 'n', 'a'],
      owner: false,
      email: null,
      admin: true,
      // 20260101 is an int; str() of it is a date fromisoformat takes.
      vetoes: [
        {
          text: 'x',
          target: 'comedy_dumb',
          label: 'comedy_dumb',
          date: '20260101',
        },
      ],
      openQuestions: [
        { text: 'x?', subject: null, label: null },
        { text: 'y?', subject: 'Q1', label: 'Q1', date: '2026-W01' },
      ],
      body: 'texto',
    })
    expect(ana.imports).toEqual([
      new Map([
        ['kind', 'letterboxd'],
        ['date', '2026-01-01'],
      ]),
    ])
  })
})

describe('reading the Pessoas', () => {
  test('decodePersonSync throws the EngineError', () => {
    expect(decodePersonSync('/x/ana.md', '---\nname: Ana\n---\n').slug).toBe(
      'ana',
    )
    expect(() => decodePersonSync('/x/ana.md', 'nada')).toThrow(EngineError)
  })
})

describe('resolving a Pessoa', () => {
  test('by alias, ignoring case', async () => {
    const fixture = useFixture()
    write(fixture, 'carol', CAROL)

    expect((await fixture.ok(resolvePerson(' CAROLZINHA '))).slug).toBe('carol')
    expect((await fixture.ok(resolvePerson('Carol'))).slug).toBe('carol')
  })

  test('"dono" is the Dono', async () => {
    const fixture = useFixture()

    const owner = await fixture.ok(resolvePerson('Dono'))

    expect(owner.slug).toBe('bruno')
    expect(owner.owner).toBe(true)
  })

  test('no Dono to find', async () => {
    const fixture = useFixture()
    write(fixture, 'bruno', '---\nname: Bruno\n---\n')
    write(fixture, 'vera', '---\nname: Vera\n---\n')

    expect(await peopleErrorOf(fixture, resolvePerson('dono'))).toEqual({
      code: 'unknown_person',
      message: 'nenhuma Pessoa tem dono: true no repo de dados',
    })
  })

  test('an unknown name', async () => {
    const fixture = useFixture()

    expect(await peopleErrorOf(fixture, resolvePerson('fulano'))).toEqual({
      code: 'unknown_person',
      message: "nenhuma Pessoa se chama 'fulano'",
    })
  })

  test('a name two Pessoas share', async () => {
    const fixture = useFixture()
    write(fixture, 'ana', '---\nname: Ana\naliases: [Rô]\n---\n')
    write(fixture, 'rosana', '---\nname: Rosana\naliases: [rô]\n---\n')

    expect(await peopleErrorOf(fixture, resolvePerson('Rô'))).toEqual({
      code: 'ambiguous_person',
      message: "'Rô' pode ser mais de uma Pessoa: ana, rosana",
    })
  })
})

/** A Pessoa that cannot be created: input, code, message and reason. */
const CREATE_ERRORS: ReadonlyArray<
  [Parameters<typeof createPerson>[0], string, string, string]
> = [
  [
    { name: 'Outro Bruno', slug: 'bruno' },
    'person_exists',
    "já existe uma Pessoa com o slug 'bruno'",
    'slug_taken',
  ],
  [
    { name: 'Ana', slug: 'Ana' },
    'invalid_usage',
    "slug inválido: 'Ana' (só letras minúsculas sem acento, números e '-')",
    'invalid_slug',
  ],
  [
    { name: '日本' },
    'invalid_usage',
    "slug inválido: '' (só letras minúsculas sem acento, números e '-')",
    'invalid_slug',
  ],
  [
    { name: ' DONO ' },
    'invalid_usage',
    "'dono' é reservado para achar o Dono",
    'reserved_name',
  ],
  [
    { name: 'Ana', slug: 'dono' },
    'invalid_usage',
    "'dono' é reservado para achar o Dono",
    'reserved_name',
  ],
  [
    { name: 'Ana', owner: true },
    'invalid_usage',
    'um Dono precisa do e-mail do Google, para entrar no site',
    'email_required',
  ],
  [
    { name: 'Ana', owner: true, email: 'ana@example' },
    'invalid_usage',
    "e-mail inválido: 'ana@example'",
    'invalid_email',
  ],
  [
    { name: 'Ana', owner: true, email: 'ana lima@example.org' },
    'invalid_usage',
    "e-mail inválido: 'ana lima@example.org'",
    'invalid_email',
  ],
  [
    { name: 'Ana', email: 'ana@example.org' },
    'invalid_usage',
    'só um Dono tem e-mail: ele serve para entrar no site',
    'email_not_owner',
  ],
  [
    { name: 'Ana', owner: true, email: 'Bruno@Example.org' },
    'invalid_usage',
    "o e-mail 'bruno@example.org' já é de bruno",
    'email_taken',
  ],
  [
    { name: ' VERA ', slug: 'vera-lima' },
    'person_exists',
    "já existe uma Pessoa chamada 'VERA': vera",
    'name_taken',
  ],
  [
    { name: 'Ana', aliases: ['Aninha', 'EU'] },
    'person_exists',
    "já existe uma Pessoa chamada 'EU': bruno",
    'name_taken',
  ],
  [
    { name: 'Joana', aliases: ['quim'] },
    'person_exists',
    "já existe uma Pessoa chamada 'quim': quim",
    'name_taken',
  ],
  [
    { name: 'Teodoro', slug: 'eu' },
    'person_exists',
    "já existe uma Pessoa chamada 'eu': bruno",
    'name_taken',
  ],
]

describe('creating a Pessoa', () => {
  test('writes the file with name and aliases', async () => {
    const fixture = useFixture()

    const ana = await fixture.ok(
      createPerson({
        name: ' Ana Lima ',
        aliases: ['Ana', 'Aninha', 'Ana'],
        slug: 'ana',
      }),
    )

    expect(ana.slug).toBe('ana')
    expect(frontmatter(fixture, 'ana')).toEqual({
      name: 'Ana Lima',
      aliases: ['Ana', 'Aninha'],
      vetoes: [],
      imports: [],
    })
    expect(fixture.docs.read(file('ana'))).toBe(
      '---\nname: Ana Lima\naliases: [Ana, Aninha]\nvetoes: []\nimports: []\n---\n',
    )
  })

  test('the slug comes from the name, without accents', async () => {
    const fixture = useFixture()

    const leo = await fixture.ok(createPerson({ name: 'Léo Araújo' }))

    expect(leo.slug).toBe('leo-araujo')
    expect((await person(fixture, 'leo-araujo')).name).toBe('Léo Araújo')
  })

  test('one more Dono beside the ones there are (#131)', async () => {
    const fixture = useFixture()

    await fixture.ok(
      createPerson({ name: 'Ana', owner: true, email: 'ana@example.org' }),
    )

    expect(frontmatter(fixture, 'ana')).toMatchObject({ owner: true })
  })

  test.each(CREATE_ERRORS)(
    '%j is an error',
    async (input, code, message, reason) => {
      const fixture = useFixture()

      expect(await peopleErrorOf(fixture, createPerson(input))).toEqual({
        code,
        message,
        reason,
      })
    },
  )
})

describe('writing a Pessoa back', () => {
  test('write then read gives the same Pessoa, for every fixture Pessoa and Carol', async () => {
    const fixture = useFixture()
    write(fixture, 'carol', CAROL)
    const before = await fixture.ok(readPeople)

    for (const p of before) await fixture.ok(savePerson(p))

    expect(await fixture.ok(readPeople)).toEqual(before)
  })
})

describe('writing a Pessoa back', () => {
  test('keeps email and admin, and writes the keys in their order', async () => {
    const fixture = useFixture()
    const bruno: Person = {
      ...(await person(fixture, 'bruno')),
      admin: true,
      adjustments: [{ link: 'cast', level: 'none', date: '2026-11-22' }],
      openQuestions: [
        {
          text: "o 'Bruno' curte terror?",
          date: '2026-11-22',
          skips: 1,
          subject: 'horror',
          label: 'terror',
        },
        {
          text: 'e drama?',
          date: '2026-11-22',
          skips: 1,
          subject: null,
          label: null,
        },
      ],
      imports: [new Map([['kind', 'letterboxd']])],
      body: 'Livre.\n',
    }

    await fixture.ok(savePerson(bruno))

    expect(fixture.docs.read(file('bruno'))).toBe(
      [
        '---',
        'name: Bruno',
        'aliases: [eu]',
        'owner: true',
        'email: bruno@example.org',
        'admin: true',
        'vetoes: []',
        'open_questions:',
        "- {text: 'o ''Bruno'' curte terror?', subject: horror, label: terror, date: '2026-11-22', skips: 1}",
        "- {text: 'e drama?', date: '2026-11-22', skips: 1}",
        'imports:',
        '- {kind: letterboxd}',
        'settings:',
        '  links: {cast: 0.0}',
        '---',
        'Livre.',
        '',
      ].join('\n'),
    )
    // The old Ajuste is folded into her elo weight (#1300).
    expect(await person(fixture, 'bruno')).toEqual({
      ...bruno,
      adjustments: [],
      settings: { links: { cast: 0 } },
    })
  })
})

const PEOPLE_TERROR: OpenQuestion = {
  text: 'curte terror?',
  date: '2026-11-21',
  skips: 1,
  subject: null,
  label: null,
}

describe('the sections of a Pessoa', () => {
  test('a new Relato goes after the last one and keeps the free text', async () => {
    const fixture = useFixture()
    write(fixture, 'carol', CAROL)
    const carol = await person(fixture, 'carol')

    const { person: updated, added } = await fixture.ok(
      addItem(carol, 'reports', {
        date: '2026-11-20',
        source: 'descrição do Dono',
        specific: false,
        text: 'odeia filme lento',
        reaction: null,
        target: null,
        label: null,
      }),
    )
    await fixture.ok(savePerson(updated))

    expect(added).toBe(true)
    const text = fixture.docs.read(file('carol'))
    expect(text).toContain('Amiga da faculdade.')
    expect(text.indexOf('canastrão')).toBeLessThan(
      text.indexOf('"odeia filme lento"'),
    )
    expect(text.split('## Relatos')).toHaveLength(2)
    expect(
      text.endsWith(
        'canastrão"\n- 2026-11-20 · descrição do Dono · genérico · "odeia filme lento"\n',
      ),
    ).toBe(true)
  })

  test('an item already there is not added again', async () => {
    const fixture = useFixture()
    write(fixture, 'carol', CAROL)
    const carol = await person(fixture, 'carol')
    const [first] = await fixture.ok(items(carol, 'stated'))
    if (!first) throw new Error('no Declarado')

    const { person: same, added } = await fixture.ok(
      addItem(carol, 'stated', first),
    )

    expect(added).toBe(false)
    expect(same).toBe(carol)
  })
})

describe('the sections of a Pessoa', () => {
  test('a missing section is created at the end, and a removed item leaves it', async () => {
    const fixture = useFixture()
    write(fixture, 'carol', `${CAROL}\n\n`)
    const carol = await person(fixture, 'carol')
    const seen = {
      date: '2026-11-21',
      source: 'conversa com o Dono',
      target: 'tt9000602',
      label: 'Casa Cheia',
      rating: 4.5,
    }

    const { person: withSeen } = await fixture.ok(addItem(carol, 'seen', seen))
    const second = {
      ...seen,
      target: 'tt9000601',
      label: 'Pequenos Milagres',
      rating: null,
    }
    const { person: withTwo } = await fixture.ok(
      addItem(withSeen, 'seen', second),
    )

    expect(
      withTwo.body.endsWith(
        'canastrão"\n\n## Já vistos\n\n' +
          '- 2026-11-21 · conversa com o Dono · Casa Cheia (tt9000602) · nota 4,5\n' +
          '- 2026-11-21 · conversa com o Dono · Pequenos Milagres (tt9000601)\n',
      ),
    ).toBe(true)
    expect(await fixture.ok(items(withTwo, 'seen'))).toEqual([seen, second])

    const removed = await fixture.ok(removeItem(withTwo, 'seen', seen))
    expect(await fixture.ok(items(removed, 'seen'))).toEqual([second])
    const empty = await fixture.ok(removeItem(removed, 'seen', second))
    expect(empty.body).toContain('## Já vistos\n')
    expect(
      (await fixture.run(removeItem(empty, 'seen', second))).exitCode,
    ).toBe(1)
  })
})

describe('the sections of a Pessoa', () => {
  test('a section with nothing but its title gets the item after the blank line', async () => {
    const fixture = useFixture()
    write(fixture, 'ana', '---\nname: Ana\n---\n## Relatos\n\n## Outra\n')
    const ana = await person(fixture, 'ana')
    const report = {
      date: '2026-11-20',
      source: 'x',
      specific: true,
      text: 't',
      reaction: 'hate' as const,
      target: 'Q1',
      label: 'Y',
    }

    const { person: updated } = await fixture.ok(
      addItem(ana, 'reports', report),
    )

    expect(updated.body).toBe(
      '## Relatos\n\n- 2026-11-20 · x · específico · odeia Y (Q1) · "t"\n## Outra\n',
    )
    const first = await fixture.ok(
      addItem({ ...ana, body: '' }, 'stated', report),
    )
    expect(first.person.body).toBe(
      '## Declarados\n\n- 2026-11-20 · x · específico · odeia Y (Q1) · "t"\n',
    )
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

describe('the sections of a Pessoa', () => {
  test('open questions: one per subject, or per text; skipped twice, they leave', async () => {
    const fixture = useFixture()
    const quim = await person(fixture, 'quim')
    const [helena] = quim.openQuestions
    if (!helena) throw new Error('no open question')

    const added = await fixture.ok(
      addItem(quim, 'open_questions', PEOPLE_TERROR),
    )
    const same = await fixture.ok(
      addItem(added.person, 'open_questions', {
        ...PEOPLE_TERROR,
        text: 'CURTE TERROR?',
      }),
    )
    expect([added.added, same.added]).toEqual([true, false])
    expect(await fixture.ok(items(added.person, 'open_questions'))).toEqual([
      helena,
      PEOPLE_TERROR,
    ])
    expect(
      (
        await fixture.ok(
          removeItem(added.person, 'open_questions', PEOPLE_TERROR),
        )
      ).openQuestions,
    ).toEqual([helena])

    // Skipped again with a subject it lacked: the count goes up, the subject stays.
    const subject = skipQuestion(added.person, {
      ...PEOPLE_TERROR,
      date: '2026-11-22',
      subject: 'horror',
      label: 'terror',
    })
    expect(subject).toMatchObject({
      dropped: true,
      question: { skips: 2, subject: 'horror', date: '2026-11-22' },
    })
    expect(subject.person.openQuestions).toEqual([helena])

    const fresh = skipQuestion(quim, PEOPLE_TERROR)
    expect(fresh).toEqual({
      person: added.person,
      question: PEOPLE_TERROR,
      dropped: false,
    })

    const kept = skipQuestion(
      { ...quim, openQuestions: [{ ...helena, skips: 0 }] },
      { ...helena, subject: 'Q9000001', text: 'outra' },
    )
    expect(kept).toMatchObject({
      dropped: false,
      question: { skips: 1, text: helena.text, label: 'Helena Prado' },
    })
    expect(kept.person.openQuestions).toEqual([kept.question])
  })
})

describe('the sections of a Pessoa', () => {
  test('a Pessoa decodes the same from text as from her file', async () => {
    const fixture = useFixture()
    write(fixture, 'carol', CAROL)

    expect(await fixture.ok(decodePerson(file('carol'), CAROL))).toEqual(
      await person(fixture, 'carol'),
    )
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

// Rename

// Mudar nome (#926): the name a Pessoa goes by changes, her slug stays,
// and her imports' Fonte follows the new name.

const RENAME_AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const sources = (fixture: Fixture) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) =>
        db.all("SELECT DISTINCT fonte FROM notas WHERE pessoa = 'teo'"),
      )
      return rows.map((row) => row.fonte)
    }),
  )

const traktZip = () =>
  zipOf(
    ['ratings-movies.json', 'watched-history-1.json'].map(
      (name) =>
        [
          `trakt-export/${name}`,
          readFileSync(join(ROOT, 'tests/fixture/trakt', name)),
        ] as const,
    ),
  )

describe('personRename', () => {
  test('changes her name, keeps her slug, and her imports say it', async () => {
    const fixture = useFixture()
    await fixture.ok(
      importTrakt({
        person: 'teo',
        original: 'trakt.zip',
        content: traktZip(),
        author: RENAME_AUTHOR,
      }),
    )
    expect(await sources(fixture)).toEqual(['Trakt de Teo'])

    const renamed = await fixture.ok(
      personRename({ person: 'teo', name: '  Teodoro   Lima ' }),
    )

    expect(renamed).toEqual({
      person: 'teo',
      name: 'Teodoro Lima',
      new: true,
    })
    expect((await fixture.ok(personView('teo'))).name).toBe('Teodoro Lima')
    expect(fixture.docs.read('people/teo.md')).toContain('name: Teodoro Lima')
    expect(await sources(fixture)).toEqual(['Trakt de Teodoro Lima'])
  })

  test('the same name changes nothing', async () => {
    const fixture = useFixture()

    const same = await fixture.ok(personRename({ person: 'teo', name: 'Teo' }))

    expect(same).toEqual({ person: 'teo', name: 'Teo', new: false })
  })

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

/** The frontmatter of a document, as JSON. */
const front = (fixture: Fixture, path: string): Record<string, unknown> => {
  const text = fixture.docs.read(path)
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, unknown>
}

const born = (fixture: Fixture, person: string, birthYear: number | null) =>
  fixture.ok(childBirthYearSet({ person, birthYear }))

/** The `child` the Session's current version asks again. */
const childOf = async (fixture: Fixture, id: string) =>
  (await fixture.ok(sessionRedoRequest(id))).child

describe('childBirthYearSet', () => {
  test('keeps the year on her file and gives the age she surely turned', async () => {
    const fixture = useFixture()
    const set = await born(fixture, 'teo', 2016)
    expect(set).toEqual({ person: 'teo', birthYear: 2016, age: 9, new: true })
    expect(front(fixture, 'people/teo.md')['birth_year']).toBe(2016)
    expect(await born(fixture, 'teo', 2016)).toMatchObject({ new: false })
    expect(await fixture.ok(personView('teo'))).toMatchObject({
      birthYear: 2016,
      childAge: 9,
    })
    expect(await fixture.ok(personView('iara'))).not.toHaveProperty('birthYear')

    await born(fixture, 'teo', null)
    expect(front(fixture, 'people/teo.md')).not.toHaveProperty('birth_year')
    expect(await fixture.ok(personView('teo'))).not.toHaveProperty('childAge')
  })

  test('refuses a Dono and a year that is no child age', async () => {
    const fixture = useFixture()
    const dono = await fixture.run(
      childBirthYearSet({ person: 'bruno', birthYear: 2016 }),
    )
    expect(dono.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'owner_child' },
    })
    for (const year of [2027, 2007, 2016.5]) {
      const refused = await fixture.run(
        childBirthYearSet({ person: 'teo', birthYear: year }),
      )
      expect(refused.output).toMatchObject({
        error: { code: 'invalid_usage', reason: 'birth_year' },
      })
    }
    // 2008 still gives 17 today.
    expect(await born(fixture, 'teo', 2008)).toMatchObject({ age: 17 })
  })
})

describe('a child among the Presentes', () => {
  test('turns `child` on for the youngest one', async () => {
    const fixture = useFixture()
    await born(fixture, 'teo', 2016)
    await born(fixture, 'iara', 2012)
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara', 'teo'], count: 3 }),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, opened.session.id)).toBe(9)
    expect(opened.constraints['child']).toMatchObject({ age: 9 })
  })

  test('gives way to the `child` the request sets', async () => {
    const fixture = useFixture()
    await born(fixture, 'teo', 2016)
    const older = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 3, child: 12 }),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, older.session.id)).toBe(12)
  })

  test('stays off for the night when the Dono turns it off, redo after redo', async () => {
    const fixture = useFixture()
    await born(fixture, 'teo', 2016)
    const opened = await fixture.ok(
      recommendSession({
        attendees: ['bruno', 'teo'],
        count: 3,
        child: false,
      }),
      undefined,
      OWNER,
    )
    const id = opened.session.id
    expect(await childOf(fixture, id)).toBe(false)
    await fixture.ok(
      recommendSession({ session: id, attendees: ['bruno', 'teo'] }),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, id)).toBe(false)
  })

  test('a Session with no child stays without the Restrição', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 3 }),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, opened.session.id)).toBeUndefined()
  })

  test('Editar Presentes adding her turns it on, or brings the age down', async () => {
    const fixture = useFixture()
    await born(fixture, 'teo', 2016)
    const alone = await fixture.ok(
      recommendSession({ attendees: ['bruno'], count: 3 }),
      undefined,
      OWNER,
    )
    await fixture.ok(
      editSessionAttendees(alone.session.id, ['bruno', 'teo']),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, alone.session.id)).toBe(9)

    const older = await fixture.ok(
      recommendSession({ attendees: ['bruno'], count: 3, child: 14 }),
      undefined,
      OWNER,
    )
    await fixture.ok(
      editSessionAttendees(older.session.id, ['bruno', 'teo']),
      undefined,
      OWNER,
    )
    expect(await childOf(fixture, older.session.id)).toBe(9)
  })
})

describe('personCreate with a birth year', () => {
  test('keeps the year on the new file, checked as on her page', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Luna', birthYear: 2017 }))
    expect(front(fixture, 'people/luna.md')['birth_year']).toBe(2017)
    expect(await fixture.ok(personView('luna'))).toMatchObject({
      childAge: 8,
    })
    // What Avaliar pela Galeria reads to start at her age, or ask it.
    expect(await fixture.ok(ratingProgress({ person: 'luna' }))).toMatchObject({
      birthYear: 2017,
      childAge: 8,
    })
    for (const [input, reason] of [
      [{ name: 'Rui', birthYear: 2027 }, 'birth_year'],
      [
        { name: 'Rui', birthYear: 2017, owner: true, email: 'rui@x.com' },
        'owner_child',
      ],
    ] as const) {
      const refused = await fixture.run(personCreate(input))
      expect(refused.output).toMatchObject({ error: { reason } })
    }
    expect(fixture.docs.exists('people/rui.md')).toBe(false)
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
  test('are read from skipped_setup and written back after imports', async () => {
    const fixture = useFixture()
    const text = fixture.docs.read(file('vera'))
    fixture.docs.write(
      file('vera'),
      text.replace('---\n', '---\nskipped_setup: [connector, import]\n'),
    )

    const vera = await fixture.ok(readPerson(file('vera')))
    expect(vera.skippedSetup).toEqual(['connector', 'import'])

    await fixture.ok(savePerson(vera))
    const written = fixture.docs.read(file('vera'))
    expect(written).toContain(
      'imports: []\nskipped_setup: [connector, import]\n',
    )
    expect(await fixture.ok(readPerson(file('vera')))).toEqual(vera)
  })

  test('an unknown step in the file is invalid data', async () => {
    const fixture = useFixture()
    const text = fixture.docs.read(file('vera'))
    fixture.docs.write(
      file('vera'),
      text.replace('---\n', '---\nskipped_setup: [tour]\n'),
    )

    const outcome = await fixture.run(readPerson(file('vera')))
    expect(outcome).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'invalid_data' } },
    })
  })

  test('a Pessoa who skipped nothing has no skipped_setup key', async () => {
    const fixture = useFixture()
    const bruno = await fixture.ok(readPerson(file('bruno')))
    expect(bruno.skippedSetup).toEqual([])
    await fixture.ok(savePerson(bruno))
    expect(fixture.docs.read(file('bruno'))).not.toContain('skipped_setup')
  })
})

describe('the setup guide', () => {
  test('Meu gosto is done with `min_ratings` Notas; the connector comes from the caller', async () => {
    const fixture = useFixture()

    const bruno = await fixture.ok(
      setupGuide({ person: 'bruno', connected: true }),
    )

    expect(bruno.person).toBe('bruno')
    expect(bruno.steps.map((s) => s.step)).toEqual([
      'taste',
      'import',
      'connector',
    ])
    // Every Pessoa of the fixture is below 20: Meu gosto waits, and the
    // guide calls her to the rating mode (#571).
    expect(stepsOf(bruno)).toEqual({
      taste: { step: 'taste', done: false, skipped: false },
      import: { step: 'import', done: false, skipped: false },
      connector: { step: 'connector', done: true, skipped: false },
    })
    expect(bruno.complete).toBe(false)
    // The count of her scale, toward the one goal every screen shows (#923).
    expect(bruno.ratings).toBe(11)
    expect(bruno.needed).toBe(20)
    expect(bruno.fewRatings).toBe(true)
  })

  test('Meu gosto is done, with no call to the rating mode, from `min_ratings` Notas on (#571, #923)', async () => {
    const fixture = useFixture()
    const bruno = await fixture.ok(
      setupGuide({ person: 'bruno', connected: false }),
      weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 11'),
    )
    expect(bruno.needed).toBe(11)
    expect(stepsOf(bruno).taste?.done).toBe(true)
    expect(bruno.fewRatings).toBe(false)
  })

  test('a Dono with no Notas and no import has every step pending', async () => {
    const fixture = useFixture()

    const vera = await fixture.ok(
      setupGuide({ person: 'dono', connected: false }),
      {},
      VERA,
    )

    expect(vera.person).toBe('vera')
    expect(vera.steps.every((s) => !s.done && !s.skipped)).toBe(true)
    expect(vera.complete).toBe(false)
    expect(vera.ratings).toBe(0)
    expect(vera.fewRatings).toBe(true)
  })
})

describe('the setup guide', () => {
  test('one import does both Meu gosto and the import', async () => {
    const fixture = useFixture()
    const text = fixture.docs.read(file('vera'))
    fixture.docs.write(
      file('vera'),
      text.replace(
        'imports: []',
        'imports:\n- {kind: trakt, file: imports/vera/trakt-1.zip, date: 2026-11-20}',
      ),
    )

    const vera = await fixture.ok(
      setupGuide({ person: 'vera', connected: true }),
    )

    expect(vera.steps.every((s) => s.done)).toBe(true)
    expect(vera.complete).toBe(true)
  })

  test('with no database, the Notas count as none', async () => {
    const fixture = useFixture()

    const bruno = await fixture.ok(
      setupGuide({ person: 'bruno', connected: false }),
      { FILMES_BANCO: join(fixture.root, 'missing.sqlite') },
    )

    expect(stepsOf(bruno).taste?.done).toBe(false)
    expect(bruno.ratings).toBe(0)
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
    expect(fixture.docs.read(file('vera'))).toContain('skipped_setup: [import]')
    const guide = await fixture.ok(
      setupGuide({ person: 'vera', connected: false }),
    )
    expect(stepsOf(guide).import).toEqual({
      step: 'import',
      done: false,
      skipped: true,
    })
  })

  test('twice is the same, and every step skipped completes the guide', async () => {
    const fixture = useFixture()
    for (const step of ['taste', 'import', 'connector'] as const)
      await fixture.ok(skipSetupStep({ person: 'vera', step }))

    const again = await fixture.ok(
      skipSetupStep({ person: 'vera', step: 'taste' }),
    )

    expect(again.new).toBe(false)
    expect(fixture.docs.read(file('vera'))).toContain(
      'skipped_setup: [taste, import, connector]',
    )
    const guide = await fixture.ok(
      setupGuide({ person: 'vera', connected: false }),
    )
    expect(guide.complete).toBe(true)
  })
})

// Directory

// What the Pessoas screens show beyond her file (#273): her Notas and Vetos
// on the list, the Sessions she was in, and taking out a Pessoa made by
// mistake.

const AS_BRUNO = { owner: 'bruno' }

const rowsOf = (fixture: Fixture, sql: string, slug: string) =>
  fixture.ok(
    Effect.gen(function* () {
      return yield* (yield* Sqlite).read((db) => db.all(sql, slug))
    }),
  )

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

  test('says who has fewer Notas than the ruler needs (#571)', async () => {
    const fixture = useFixture()
    // Every Pessoa of the fixture is below 20; Bruno has 11 of his own.
    const counts = await fixture.ok(
      peopleCounts,
      weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10'),
    )
    const few = (slug: string) =>
      counts.find((c) => c.person === slug)?.fewRatings
    expect(few('iara')).toBe(true)
    expect(few('bruno')).toBe(false)
  })

  test('has no Notas without a database', async () => {
    const fixture = useFixture()
    const counts = await fixture.ok(peopleCounts, {
      FILMES_BANCO: join(fixture.root, 'none.sqlite'),
    })
    expect(counts.every((c) => c.ratings === null)).toBe(true)
    expect(counts.every((c) => c.fewRatings === null)).toBe(true)
  })
})

describe('the Sessions of a Pessoa', () => {
  test('lists the latest with her reaction and her Satisfação', async () => {
    const fixture = useFixture()
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
    )
    await fixture.ok(
      recordFeedback({
        session: session.id,
        film: 'tt9000302',
        ratings: ['iara=4'],
      }),
    )

    const iara = await fixture.ok(personSessions('iara'))

    expect(iara.total).toBe(1)
    expect(iara.recent).toEqual([
      {
        id: session.id,
        date: expect.any(String),
        chosen: { id: 'tt9000302', title: expect.any(String) },
        reaction: (4 - 0.5) / 4.5,
      },
    ])
    expect(iara.satisfaction).toEqual({ value: (4 - 0.5) / 4.5, sessions: 1 })
    expect(await fixture.ok(personSessions('quim'))).toEqual({
      total: 0,
      recent: [],
      satisfaction: null,
    })
  })
})

test('a Session with no film chosen yet has no reaction and no Satisfação', async () => {
  const fixture = useFixture()
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['dono', 'quim'] }),
  )

  const quim = await fixture.ok(personSessions('quim'))

  expect(quim.total).toBe(1)
  expect(quim.recent).toEqual([
    {
      id: session.id,
      date: expect.any(String),
      chosen: null,
      reaction: null,
    },
  ])
  expect(quim.satisfaction).toBeNull()
})

describe('taking a Pessoa out', () => {
  test('removes the file and her rows of one made by mistake', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Teste' }), {}, AS_BRUNO)

    const result = await fixture.ok(
      personDelete({ person: 'teste' }),
      {},
      AS_BRUNO,
    )

    expect(result).toEqual({ person: 'teste' })
    expect(fixture.docs.exists(doc('people', 'teste.md'))).toBe(false)
    expect(
      await rowsOf(fixture, 'SELECT slug FROM pessoas WHERE slug = ?', 'teste'),
    ).toEqual([])
  })

  test.each([
    ['vera', 'is_owner'],
    ['bruno', 'is_owner'],
  ])('keeps %s: %s', async (person, reason) => {
    const fixture = useFixture()
    const outcome = await fixture.run(personDelete({ person }), {}, AS_BRUNO)
    expect(outcome.exitCode).not.toBe(0)
    expect(outcome.output).toMatchObject({ error: { reason } })
    expect(fixture.docs.exists(doc('people', `${person}.md`))).toBe(true)
  })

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
// Avaliar, the imports of another Pessoa and the Stremio add-on name her by
// slug, which `resolvePerson` refuses for another Conta's Pessoa.

/** Ana's Conta with a Pessoa she keeps (Caio), and Beto's Conta. */
const twoAccounts = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(personCreate({ name: 'Caio', author: AUTHOR }), {}, ana.as)
  const beto = await signUp(fixture, 'beto', 'Beto')
  return { ana, beto }
}

const slugs = (people: readonly { slug: string }[]) => people.map((p) => p.slug)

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

  test('a Dono of before sign-up with no Conta sees no Pessoa of a sign-up Conta', async () => {
    const fixture = useFixture()
    await twoAccounts(fixture)
    const vera: RunOptions = { owner: 'vera' }

    const seen = slugs(await fixture.ok(readVisiblePeople, {}, vera))

    expect(seen).toContain('vera')
    expect(seen).toContain('bruno')
    for (const other of ['ana', 'caio', 'beto'])
      expect(seen).not.toContain(other)
    // Without a login (a script), it is everyone, as before.
    expect(slugs(await fixture.ok(readVisiblePeople))).toContain('ana')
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

  test('Comparar offers only Pessoas the Conta sees', async () => {
    const fixture = useFixture()
    // Bruno shares 2 films with Iara and 4 with Quim (LEIAME.md).
    const weights = weightsWith(
      fixture,
      'min_shared = 10\nfilms = 3',
      'min_shared = 2\nfilms = 3',
    )
    // Iara claims her Pessoa by her e-mail: another Conta's own (#518).
    await signUp(fixture, 'iara', 'Iara')
    const others = async (as: RunOptions) =>
      (
        await fixture.ok(personCompatibility({ person: 'bruno' }), weights, as)
      ).others.map((o) => o.person)

    expect(await others({})).toEqual(['iara', 'quim'])
    // Bruno, a Dono of before sign-up, with no Conta yet and with one.
    expect(await others({ owner: 'bruno' })).toEqual(['quim'])
    const bruno = await signUp(fixture, 'bruno', 'Bruno')
    expect(await others(bruno.as)).toEqual(['quim'])
    expect(
      await codeOf(
        fixture.run(compareStats({ a: 'bruno', b: 'iara' }), {}, bruno.as),
      ),
    ).toBe('unknown_person')
  })

  test('Avaliar, the imports and the Stremio add-on refuse another Conta’s Pessoa', async () => {
    const fixture = useFixture()
    const { beto } = await twoAccounts(fixture)
    const run: Fixture['run'] = (effect) => fixture.run(effect, {}, beto.as)

    for (const person of ['ana', 'caio']) {
      expect(await codeOf(run(ratingProgress({ person })))).toBe(
        'unknown_person',
      )
      expect(await codeOf(run(personImports(person)))).toBe('unknown_person')
      expect(
        await codeOf(run(stremioConnect({ person, author: AUTHOR }))),
      ).toBe('unknown_person')
    }
  })
})

// Swipe tutorial

// The swipe's first-time tutorial (#1341): once a Pessoa finished or
// skipped it, her file keeps the day (`swipe_tutorial:`), and the link
// reads it to never show it again.

describe('the swipe tutorial', () => {
  test('is kept once, on today, and read back', async () => {
    const fixture = useFixture()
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

  test('a Pessoa who never saw it has no swipe_tutorial key', async () => {
    const fixture = useFixture()
    expect(fixture.docs.read(file('bruno'))).not.toContain('swipe_tutorial')
  })
})
