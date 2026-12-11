// The Cartaz by Motivo (#183): the same films, in the same order, under
// titles from each film's strongest Evidence for it. The Session file keeps
// each film's Motivo, written when the Recomendação is made, because the
// body loses the sign of each Evidence.

import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  billboardModel,
  filmReason,
  parseYaml,
  readSession,
  recommendSession,
  writeSession,
  yamlToJson,
  type Billboard,
  type Kind,
  type RecommendSessionRequest,
  type SessionRecommendation,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'

/** Bruno's taste neighbours on (k 3, 5 films shared): Pequenos Milagres is
 * the Aposta (#178). */
const tasteOn = (fixture: Fixture) =>
  weightsWith(fixture, 'k = 50\nmin_shared = 10', 'k = 3\nmin_shared = 5')

const recommend = (
  fixture: Fixture,
  request: RecommendSessionRequest,
): Promise<SessionRecommendation> =>
  fixture.ok(recommendSession(request), tasteOn(fixture))

const sessionFile = (id: string) => doc('sessions', `${id}.md`)

const front = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(sessionFile(id))
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

/** Rewrites the `reason` of each recommended film with `change`. */
const editReasons = (
  fixture: Fixture,
  id: string,
  change: (reason: unknown, index: number) => string | null,
) => {
  const file = sessionFile(id)
  let index = 0
  const text = fixture.docs
    .read(file)
    .replace(/\n {2}reason:(?: null|(?:\n {4}.*)+)/gu, (match) => {
      const replacement = change(match, index++)
      return replacement === null ? '' : `\n  reason: ${replacement}`
    })
  fixture.docs.write(file, text)
}

const sections = (model: Billboard) =>
  model.sections.map((s) => [
    s.title,
    s.again,
    s.films.map((id) => model.films.find((f) => f.id === id)?.position),
  ])

describe('the Motivo of each film, in the Session file', () => {
  test('is the strongest Evidence for it, with who shares it', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })

    const reasons = front(fixture, session.session.id)['recommendation'].map(
      (r: any) => r.reason,
    )

    expect(reasons).toEqual([
      { kind: 'entity', name: 'Rui Tavares', people: ['bruno', 'iara'] },
      { kind: 'film', name: 'Fronteira (2008)', people: ['bruno', 'iara'] },
      {
        kind: 'film',
        name: 'O Farol de Areia (2012)',
        people: ['bruno', 'iara'],
      },
      {
        kind: 'film',
        name: 'O Farol de Areia (2012)',
        people: ['bruno', 'iara'],
      },
      { kind: 'taste', people: ['bruno'] },
    ])
  })

  test('Evidence against the film is never its Motivo', () => {
    expect(
      filmReason({
        bruno: [
          {
            text: 'disse "odeio a Helena Prado"; dirigido por Helena Prado',
            kind: 'stated',
            contribution: -1.5,
          },
          { text: 'já viu', kind: 'rating', contribution: -1 },
          {
            text: '3 pessoas de gosto parecido deram 4,2 de 10 em média a este filme',
            kind: 'review',
            contribution: -0.4,
          },
          {
            text: 'disse "adoro faroeste"; do gênero faroeste',
            kind: 'stated',
            contribution: 0.3,
          },
        ],
        iara: [{ text: 'sem fato', kind: 'guess', contribution: 0 }],
      }),
    ).toEqual({ kind: 'entity', name: 'faroeste', people: ['bruno'] })
  })
})

describe('the Motivo of each film, in the Session file', () => {
  test('a film with nothing for it has none', () => {
    expect(
      filmReason({
        teo: [{ text: 'sem fato', kind: 'guess', contribution: 0 }],
        bruno: [{ text: 'já viu', kind: 'rating', contribution: -1 }],
      }),
    ).toBeNull()
  })

  test('each path reads as its Motivo', () => {
    const one = (text: string, kind: Kind = 'review') =>
      filmReason({ bruno: [{ text, kind, contribution: 0.5 }] })

    expect([
      one(
        'com Davi Couto no elenco, como 1 filme a que deu nota alta: X (2001)',
        'metadata',
      ),
      one(
        'escrito por Ana Ruiz, como 2 filmes a que deu nota alta: X (2001) e Y, Z (2002)',
        'metadata',
      ),
      one(
        'disse que ama Fronteira, Parte 1 (2008), também com Davi Couto',
        'stated',
      ),
      one(
        'segundo o Dono, ama X (2001), também escrito por Ana Ruiz',
        'report',
      ),
      one('segundo o Dono, "ama a Rita"; com Rita Lobo no elenco', 'report'),
      one('disse "curte filme de júri"; tema: tribunal', 'stated'),
      one(
        'disse que ama Rio, Abaixo (2014); das 1.200 pessoas que deram 8 ou mais a ele, 65% fizeram o mesmo com este',
      ),
      one(
        '1.023 pessoas de gosto parecido deram 8,6 de 10 em média a este filme',
      ),
      one('nota 8,5 no IMDb', 'metadata'),
    ]).toEqual([
      { kind: 'entity', name: 'Davi Couto', people: ['bruno'] },
      { kind: 'entity', name: 'Ana Ruiz', people: ['bruno'] },
      { kind: 'entity', name: 'Davi Couto', people: ['bruno'] },
      { kind: 'entity', name: 'Ana Ruiz', people: ['bruno'] },
      { kind: 'entity', name: 'Rita Lobo', people: ['bruno'] },
      { kind: 'entity', name: 'tribunal', people: ['bruno'] },
      { kind: 'film', name: 'Rio, Abaixo (2014)', people: ['bruno'] },
      { kind: 'taste', people: ['bruno'] },
      null,
    ])
  })
})

describe('the Motivo of each film, in the Session file', () => {
  test('on a tie the first Presente’s wins, and everyone with it shares it', () => {
    expect(
      filmReason({
        bruno: [
          {
            text: 'deu 10 de 10 a X (2001), também de Otávio Lins',
            kind: 'rating',
            contribution: 0.6,
          },
        ],
        iara: [
          {
            text: 'deu 10 de 10 a Y (2002), também de Helena Prado',
            kind: 'rating',
            contribution: 0.6,
          },
          {
            text: 'dirigido por Otávio Lins, como 1 filme a que deu nota alta: X (2001)',
            kind: 'metadata',
            contribution: 0.3,
          },
        ],
      }),
    ).toEqual({
      kind: 'entity',
      name: 'Otávio Lins',
      people: ['bruno', 'iara'],
    })
  })
})

describe('the Cartaz by Motivo', () => {
  test('each film under the title of its Motivo, naming who has it; the Aposta has its own', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(sections(model)).toEqual([
      ['Porque você e Iara gostam de Rui Tavares', false, [1]],
      ['Porque você e Iara gostaram de Fronteira (2008)', false, [2]],
      // Iara's 6 of 10 is no Nota she liked: the title names only who did
      // (#272).
      ['Porque você gostou de O Farol de Areia (2012)', false, [3, 4]],
      ['Aposta', false, [5]],
    ])
    expect(model.sections.map((s) => s.kind)).toEqual([
      'entity',
      'film',
      'film',
      'bet',
    ])
  })

  test('order and size stay: a Motivo that comes back after another opens a section again', async () => {
    // Eleven films: O Farol de Areia and Helena Prado come back (#440
    // moved Bruno's Já vistos, Helena Prado's among them, out of the first
    // five).
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'], count: 11 })

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(sections(model)).toEqual([
      ['Porque você gosta de Helena Prado', false, [1]],
      ['Porque você gosta de Otávio Lins', false, [2]],
      ['Porque você gostou de O Farol de Areia (2012)', false, [3]],
      ['Porque você gosta de Rui Tavares', false, [4]],
      ['Aposta', false, [5]],
      ['Porque você gosta de Marta Quintal', false, [6]],
      ['Porque você gostou de Fronteira (2008)', false, [7]],
      // Sal e Ferrugem shares no IMDb genre with Bruno's Helena dramas: her
      // link is weak there (#535), and it comes after the others.
      ['Porque você gosta de Helena Prado', true, [8]],
      // A screenplay link is capped at moderate: no "gosta de" (#1088).
      ['Escrito por Ana Ruiz', false, [9]],
      ['Porque você gostou de O Farol de Areia (2012)', true, [10]],
      ['Porque você gosta de Trilogia da Fronteira', false, [11]],
    ])
    expect(model.sections.flatMap((s) => s.films)).toEqual(
      model.films.map((f) => f.id),
    )
  })
})

describe('the Cartaz by Motivo', () => {
  test('the shown films are grouped in the order the Dono sees them', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'], count: 8 })
    // Sal e Ferrugem is Helena Prado's like the first.
    const [first, second] = session.films
    const fourth = session.films.find((f) => f.id === 'tt9000105')

    const model = await fixture.ok(
      billboardModel({
        session: session.session.id,
        shown: [fourth!.id, first!.id, second!.id],
      }),
    )

    expect(sections(model)).toEqual([
      ['Porque você gosta de Helena Prado', false, [1, 2]],
      ['Porque você gosta de Otávio Lins', false, [3]],
    ])
  })

  test('the title names who shares the Motivo, and a film with none is among the other choices', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const id = session.session.id
    editReasons(
      fixture,
      id,
      (_, i) =>
        [
          '{kind: entity, name: Rui Tavares, people: [iara]}',
          '{kind: film, name: Fronteira (2008), people: [bruno]}',
          '{kind: taste, people: [iara, bruno]}',
          'null',
          null,
        ][i] ?? null,
    )

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(sections(model)).toEqual([
      ['Porque Iara gosta de Rui Tavares', false, [1]],
      ['Porque você gostou de Fronteira (2008)', false, [2]],
      ['Gente de gosto parecido com você e Iara gostou', false, [3]],
      ['Outras escolhas', false, [4]],
      ['Aposta', false, [5]],
    ])
  })
})

describe('the Cartaz by Motivo', () => {
  test('neighbours share a title with everyone who has the Motivo on any of them', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const id = session.session.id
    editReasons(
      fixture,
      id,
      (_, i) =>
        [
          '{kind: entity, name: Rui Tavares, people: [iara]}',
          '{kind: entity, name: Rui Tavares, people: [bruno]}',
        ][i] ?? 'null',
    )

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(sections(model)[0]).toEqual([
      'Porque você e Iara gostam de Rui Tavares',
      false,
      [1, 2],
    ])
  })

  test('a Session from before #183, with no Motivo stored, has no sections', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    const id = session.session.id
    editReasons(fixture, id, () => null)

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(model.films).toHaveLength(5)
    expect(model.sections).toEqual([])
  })
})

describe('the Cartaz by Motivo, who liked it (#272)', () => {
  test('with nobody whose line for the Motivo is a Nota she liked, the title names the link alone', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const id = session.session.id
    // Only Iara, whose 6 of 10 to O Farol de Areia is film 4's Motivo.
    editReasons(fixture, id, (_, i) =>
      i === 3
        ? '{kind: film, name: O Farol de Areia (2012), people: [iara]}'
        : 'null',
    )

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(sections(model)).toContainEqual([
      'Parecidos com O Farol de Areia (2012)',
      false,
      [4],
    ])
  })
})

/** A line of `withLines` ending in it weighs against the film. */
const AGAINST = ' · Sentido: contra'

/** The first film's Motivo is `reason`, and Bruno's `lines` come first
 * in its body, of Força `strength`; `at` is another film's Motivo and
 * lines, the same way. */
const withLines = async (
  fixture: Fixture,
  session: SessionRecommendation,
  reason: string,
  lines: ReadonlyArray<string>,
  strength = 'forte',
  more: ReadonlyArray<readonly [number, ReadonlyArray<string>]> = [],
) => {
  const id = session.session.id
  const motivo = new Map([
    [0, reason],
    ...more.map(([i]) => [i, reason] as const),
  ])
  editReasons(fixture, id, (_, i) => motivo.get(i) ?? 'null')
  await fixture.ok(
    Effect.gen(function* () {
      const { frontmatter, body } = yield* readSession(id)
      const all = body.split('\n')
      for (const [index, texts] of [[0, lines] as const, ...more]) {
        const film = session.films[index]!
        const at = all.findIndex((l) => l.includes(film.id))
        all.splice(
          at + 2,
          0,
          ...texts.map((text) => {
            const [said, against] = text.endsWith(AGAINST)
              ? [text.slice(0, -AGAINST.length), AGAINST]
              : [text, '']
            return `     - Evidência: ${said} · Fonte: Letterboxd do Bruno, 2025-01-01 · Força: ${strength} · Tipo: nota${against}`
          }),
        )
      }
      yield* writeSession(id, frontmatter, all.join('\n'))
    }),
  )
}

describe('the Cartaz by Motivo, the link it names (#1088)', () => {
  test('a Wikidata genre is the Motivo only with no other line for the film', () => {
    expect(
      filmReason({
        bruno: [
          {
            text: 'do gênero filme de caça ao tesouro, como 3 filmes a que deu nota alta: X (2001), Y (2002) e Z (2003)',
            kind: 'metadata',
            contribution: 0.4,
          },
          {
            text: 'deu 9 de 10 a X (2001), também de Otávio Lins',
            kind: 'rating',
            contribution: 0.3,
          },
        ],
      }),
    ).toEqual({ kind: 'entity', name: 'Otávio Lins', people: ['bruno'] })
    expect(
      filmReason({
        bruno: [
          {
            text: 'do gênero Filme carcerário, como 3 filmes a que deu nota alta: X (2001), Y (2002) e Z (2003)',
            kind: 'metadata',
            contribution: 0.4,
          },
        ],
      }),
    ).toEqual({ kind: 'entity', name: 'Filme carcerário', people: ['bruno'] })
  })

  test('a cast link names the actor and the film it starts from, without "gosta de"', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    await withLines(
      fixture,
      session,
      '{kind: entity, name: Stephen Root, people: [bruno]}',
      ['deu 10 de 10 a Corra! (2017), também com Stephen Root'],
    )

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.sections[0]?.title).toBe('Com Stephen Root, de Corra!')
  })

  test('a Wikidata genre is lower-cased and named without "gosta de"', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    await withLines(
      fixture,
      session,
      '{kind: entity, name: Filme carcerário, people: [bruno]}',
      [
        'do gênero Filme carcerário, como 3 filmes a que deu nota alta: X (2001), Y (2002) e Z (2003)',
      ],
    )

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.sections[0]?.title).toBe('Do gênero filme carcerário')
  })

  test('under a section, her line is the one through its link, not her strongest', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    await withLines(
      fixture,
      session,
      '{kind: entity, name: Wes Anderson, people: [bruno]}',
      [
        'deu 9 de 10 a 50% (2011), também com Anjelica Huston',
        'deu 8 de 10 a Rushmore (1998), também de Wes Anderson',
      ],
    )

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.sections[0]?.title).toBe('Porque você gosta de Wes Anderson')
    expect(model.films[0]?.lines.map((l) => l.text)).toEqual([
      'deu 8 de 10 a Rushmore (1998), também de Wes Anderson',
    ])
  })
})

describe('the Cartaz by Motivo, a title that follows the line it shows (#1220)', () => {
  test('with nobody who liked it, a director link is named, and its line comes first', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
    await withLines(
      fixture,
      session,
      '{kind: entity, name: Wes Anderson, people: [bruno]}',
      ['deu 6 de 10 a Rushmore (1998), também de Wes Anderson'],
      'fraca',
    )

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.sections[0]?.title).toBe('Dirigido por Wes Anderson')
    // Iara's moderate line about Rui Tavares is stronger, and comes after:
    // one line with her other one through his direction (#1535).
    expect(model.films[0]?.lines.map((l) => l.text)).toEqual([
      'deu 6 de 10 a Rushmore (1998), também de Wes Anderson',
      'dirigido por Rui Tavares, como 1 filme a que deu nota alta: Fronteira (2008)',
    ])
  })

  test('films that show the Motivo through different links are only "ligados" to it', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    await withLines(
      fixture,
      session,
      '{kind: entity, name: Wes Anderson, people: [bruno]}',
      ['deu 6 de 10 a Rushmore (1998), também de Wes Anderson'],
      'fraca',
      [[1, ['deu 6 de 10 a 50% (2011), também com Wes Anderson']]],
    )

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(sections(model)[0]).toEqual([
      'Ligados a Wes Anderson',
      false,
      [1, 2],
    ])
  })

  test('a liked weak link never says "gosta de", even beside a strong one she did not like', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    await withLines(
      fixture,
      session,
      '{kind: entity, name: Wes Anderson, people: [bruno]}',
      ['deu 9 de 10 a 50% (2011), também com Wes Anderson'],
    )

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.sections[0]?.title).toBe('Com Wes Anderson, de 50%')
  })

  test('a Wikidata genre is said in the genome tag’s words, in the title and its line', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    const film = session.films[0]!.id
    // "crime film" is the genome's "crime" (tag_labels.toml); Wikidata's
    // Portuguese label is what the line was written in.
    const db = new DatabaseSync(fixture.database)
    db.prepare(
      "INSERT INTO rotulos_wikidata (item, pt, en) VALUES ('Q959790', 'filme policial', 'crime film')",
    ).run()
    db.prepare(
      "INSERT INTO arestas VALUES ('teste-1220', ?, 'genero', 'Q959790', 'Wikidata', '2026-11-20')",
    ).run(film)
    db.close()
    const line =
      'do gênero filme policial, como 3 filmes a que deu nota alta: X (2001), Y (2002) e Z (2003)'
    await withLines(
      fixture,
      session,
      '{kind: entity, name: filme policial, people: [bruno]}',
      [line],
    )

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.sections[0]?.title).toBe('Do gênero crime')
    expect(model.films[0]?.lines[0]?.text).toBe(
      line.replace('filme policial', 'crime'),
    )
  })
})

describe('the Cartaz by Motivo, a title from the lines its cards show (#1348)', () => {
  test('her only shown line weighs against the film: the title names the link alone', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    await withLines(
      fixture,
      session,
      '{kind: entity, name: Wes Anderson, people: [bruno]}',
      [
        `já viu${AGAINST}`,
        'deu 9 de 10 a Rushmore (1998), também de Wes Anderson',
      ],
    )

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.sections[0]?.title).toBe('Dirigido por Wes Anderson')
    expect(model.films[0]?.lines[0]?.against).toBe(true)
  })

  test('her shown line is a weak Nota below 8: the title names the film alone', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    await withLines(
      fixture,
      session,
      '{kind: film, name: Fronteira (2008), people: [bruno]}',
      [
        'deu 6 de 10 a Fronteira (2008); das 500 pessoas que deram 8 ou mais a ele, 40% deram 8 ou mais a este',
        'disse que ama Fronteira (2008); das 500 pessoas que deram 8 ou mais a ele, 40% fizeram o mesmo com este',
      ],
      'fraca',
    )

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.sections[0]?.title).toBe('Parecidos com Fronteira (2008)')
  })
})
