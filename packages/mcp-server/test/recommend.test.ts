// mcp/test/servidor.test.ts (the `recomendar` part) and parecido.test.ts,
// on the engine.

import assert from 'node:assert/strict'
import { panelSliders, readMoods } from '@filmes/engine'
import { describe, test } from 'vite-plus/test'
import { MOODS, PANEL } from '../src/tools/recommend.ts'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect, failureText } from './connect.ts'

type Film = {
  id: string
  title: string
  new?: boolean
  filmLines: Array<{ text: string }>
}

const titles = (output: { films: Film[] }) => output.films.map((f) => f.title)

describe('recommend', () => {
  test('kind show recommends only Séries de TV, and the Sessão keeps the kind (#512)', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', {
      attendees: ['dono'],
      kind: 'show',
      maxDuration: 50,
    })
    const redone = await ok('recommend', {
      attendees: ['dono'],
      session: output.session.id,
      swap: ['tt9050701'],
      maxDuration: 50,
    })

    assert.equal(output.kind, 'show')
    assert.deepEqual(titles(output).sort(), ['Estação Norte', 'Vila Serena'])
    assert.deepEqual(titles(redone), ['Estação Norte'])
  })

  test('gives the Dono top 5 with Evidence grouped by Presente', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', { attendees: ['dono'] })

    assert.deepEqual(output.attendees, ['bruno'])
    assert.equal(output.films.length, 5)
    assert.equal(output.films[0].title, 'As Horas Lentas')
    for (const film of output.films) {
      assert.deepEqual(Object.keys(film.evidence), ['bruno'])
      for (const evidence of film.evidence.bruno)
        assert.deepEqual(Object.keys(evidence).sort(), [
          'contribution',
          'date',
          'factId',
          'kind',
          'person',
          'source',
          'strength',
          'text',
        ])
    }
  })

  test('the same request again returns the Session it opened, with reused (#547)', async () => {
    const { ok } = await connect(useFixture())
    const request = { attendees: ['dono', 'iara'], request: 'algo leve' }

    const first = await ok('recommend', request)
    const again = await ok('recommend', request)

    assert.equal(first.reused, undefined)
    assert.equal(again.reused, true)
    assert.deepEqual(again.session, first.session)
  })

  test('a short list says whose similar films ran out and what came in', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', {
      attendees: ['dono'],
      similar: ['tt9006701'],
      maxDuration: 90,
      count: 10,
    })

    assert.deepEqual(output.shortfall, {
      asked: 10,
      found: 4,
      similar: ['Escrever Cartas'],
      relaxed: [
        { constraint: 'similar', films: 4, text: 'que não são parecidos' },
      ],
    })
  })

  test('passes the Regra de escolha', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', {
      attendees: ['dono', 'Iara'],
      rule: 'by',
      by: 'iara',
      // Inverno em Lisboa, Iara's first, is one Bruno saw (#996).
      unseen: false,
    })

    assert.deepEqual(output.rule, { name: 'by', person: 'iara' })
    assert.equal(output.films[0].title, 'Inverno em Lisboa')
    assert.deepEqual(Object.keys(output.films[0].evidence), ['bruno', 'iara'])
  })

  test('the Painel in the schema is the engine panel, each step named (#503)', async () => {
    const { client, fixture } = await connect(useFixture())
    const { tools } = await client.listTools()
    const panel = tools.find((t) => t.name === 'recommend')!.inputSchema
      .properties!['panel'] as {
      properties: Record<string, { description: string }>
    }
    const sliders = await fixture.ok(panelSliders)

    assert.deepEqual(
      PANEL,
      sliders.map((s) => ({
        name: s.name,
        label: s.label,
        defaultStep: s.defaultStep,
        steps: s.steps.map((step) => step.label),
      })),
    )
    assert.deepEqual(
      Object.keys(panel.properties),
      sliders.map((s) => s.name),
    )
    assert.match(
      panel.properties['popularity']!.description,
      /4 desconhecido, 5 bem desconhecido/,
    )
  })

  test('a panel step is kept in the version and the billboard gives it (#503)', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', {
      attendees: ['dono'],
      panel: { era: 5 },
    })

    const { billboard } = await ok('billboard', { session: output.session.id })
    assert.deepEqual(billboard.panel, { era: 5 })
  })

  test('a step out of 1 to 5 or a slider the Painel lacks is invalid_usage (#503)', async () => {
    const { error } = await connect(useFixture())

    for (const panel of [{ era: 6 }, { era: 0 }, { mood: 2 }]) {
      const refused = await error('recommend', { attendees: ['dono'], panel })
      assert.equal(refused.error.code, 'invalid_usage')
      assert.match(refused.error.message, /vai de 1 a 5|não tem a régua/)
    }
  })

  test('the Climas in the description are the engine vocabulary', async () => {
    const { client, ok, fixture } = await connect(useFixture())
    const { tools } = await client.listTools()
    const moods = tools.find((t) => t.name === 'recommend')!.inputSchema
      .properties!['moods'] as { description: string }
    const vocabulary = moods.description
      .match(/vocabulário fixo: ([^.]+)\./)![1]!
      .split(', ')
    const engineMoods = await fixture.ok(readMoods)
    assert.deepEqual(vocabulary, MOODS)
    assert.deepEqual(
      engineMoods.map((m) => m.name),
      MOODS,
    )

    const output = await ok('recommend', {
      attendees: ['dono'],
      moods: [...vocabulary, ' épico ', '--sem-ja-visto'],
    })

    assert.deepEqual(output.moods, vocabulary)
    const [warning, dashed] = output.warnings
    assert.ok(warning.startsWith("o Clima 'épico' não está no vocabulário"))
    assert.ok(warning.endsWith(`Os Climas são ${vocabulary.join(', ')}.`))
    assert.ok(
      dashed.startsWith("o Clima '--sem-ja-visto' não está no vocabulário"),
    )
    // A Clima that looks like a flag asks for no Restrição: only the ones
    // on by default, "Só filmes que ninguém viu" (#996) and the Série na
    // ordem (#165).
    assert.deepEqual(Object.keys(output.constraints), [
      'unseen',
      'series_order',
    ])
    assert.ok(Array.isArray(output.films[0].filmLines))
  })

  test('passes the Session Restrições', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', {
      attendees: ['dono'],
      count: 50,
      maxDuration: 110,
      language: 'pt',
      childAge: 7,
      triggers: ['a dog dies'],
      // Maré Baixa, the one left, is one Bruno rated (#996).
      unseen: false,
    })

    assert.deepEqual(Object.keys(output.constraints).sort(), [
      'child',
      'duration',
      'language',
      'series_order',
      'trigger',
      'unseen',
    ])
    assert.equal(output.constraints.child.age, 7)
    assert.deepEqual(output.constraints.trigger.themes, ['a dog dies'])
    // In Portuguese, up to 1h50 and rating 6, only Maré Baixa is left; with
    // no Does the Dog Die key, it carries a warning line.
    assert.deepEqual(titles(output), ['Maré Baixa'])
    assert.deepEqual(
      output.films[0].filmLines.map((e: { text: string }) => e.text).sort(),
      [
        'duração 1h38, dentro do limite de 1h50',
        'classificação L (Kijkwijzer AL convertida)',
        'sem informação do Does the Dog Die sobre "a dog dies"',
        'idioma original português',
      ].sort(),
    )
  })

  // What each Restrição drops is the engine's (its constraints/ tests); here,
  // only that each field reaches it.
  test('passes the other Restrições, a child with no age as rating L', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', {
      attendees: ['dono'],
      count: 100,
      unseen: true,
      since: 2015,
      until: 2016,
      noSad: true,
      noSlow: true,
      noMoods: ['pra rir'],
      onlyMoods: ['tenso'],
      child: true,
      seriesOrder: 'off',
    })

    assert.deepEqual(output.constraints, {
      year: { since: 2015, until: 2016, removed: 0 },
      child: { age: 0, maxAgeRating: 'L', removed: 12 },
      unseen: { removed: 4 },
      no_slow: { removed: 3 },
      no_sad: { bySignal: { sad: 3, heavy_theme: 6 }, removed: 9 },
      no_mood: { moods: ['pra rir'], removed: 2 },
      only_mood: { moods: ['tenso'], removed: 57 },
      series_order: { mode: 'off', removed: 0 },
    })
  })

  test('watchlistOnly keeps only the films on a Presente watchlist', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', {
      attendees: ['dono'],
      count: 100,
      watchlistOnly: true,
    })

    // The Dono of the fixture has no watchlist: nothing passes.
    assert.ok(output.constraints.watchlist_only.removed > 0)
    assert.deepEqual(titles(output), [])
  })

  test('removed lists the sad film with its tag, and exceptions brings it back (#537)', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', {
      attendees: ['dono'],
      count: 100,
      noSad: true,
    })
    assert.ok(
      output.removed.some(
        (r: { filmId: string; constraint: string; tag: string }) =>
          r.filmId === 'tt9000601' &&
          r.constraint === 'no_sad' &&
          r.tag === 'sad',
      ),
    )

    const back = await ok('recommend', {
      attendees: ['dono'],
      session: output.session.id,
      noSad: true,
      exceptions: ['tt9000601'],
    })
    assert.ok(titles(back).includes('Pequenos Milagres'))
  })

  test('minDuration drops the film shorter than the minimum', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', {
      attendees: ['dono'],
      count: 100,
      minDuration: 100,
    })

    assert.equal(output.constraints.min_duration.minMinutes, 100)
    assert.ok(output.constraints.min_duration.removed > 0)
    assert.ok(!titles(output).includes('Maré Baixa')) // 98 min
  })

  test('noViolence reaches the engine as nada violento (#539)', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', {
      attendees: ['dono'],
      count: 100,
      noViolence: true,
    })

    // The violent films of the fixture have 900 votes: none is a Candidato.
    assert.deepEqual(output.constraints.no_violence, { removed: 0 })
  })

  test('minRating and minVotes drop the films below them', async () => {
    const { ok } = await connect(useFixture())

    const output = await ok('recommend', {
      attendees: ['dono'],
      count: 100,
      minRating: 7.5,
      minVotes: 1000,
    })

    // Only Obra-Prima (8,5, 1.000 votes) has that rating in the fixture.
    assert.deepEqual(titles(output), ['Obra-Prima'])
    assert.equal(output.constraints.min_rating.rating, 7.5)
  })

  test('filters exclude by name and include across fields (#988)', async () => {
    const { ok } = await connect(useFixture())

    const everything = await ok('recommend', {
      attendees: ['dono'],
      count: 100,
    })
    const without = await ok('recommend', {
      attendees: ['dono'],
      count: 100,
      filters: { exclude: { people: ['Rita Lobo'] } },
    })
    const only = await ok('recommend', {
      attendees: ['dono'],
      count: 100,
      filters: { include: { people: ['Rita Lobo'], genres: ['Drama'] } },
    })

    const hers = ['Ponte Aérea', 'Voo Noturno', 'Escala em Lisboa']
    assert.deepEqual(
      titles(without),
      titles(everything).filter((title) => !hers.includes(title)),
    )
    assert.deepEqual(without.constraints.list_filters.exclude, {
      people: ['Q9001902'],
    })
    assert.ok(titles(only).every((title) => hers.includes(title)))
    assert.deepEqual(only.constraints.list_filters.include.genres, ['Drama'])
  })

  test('withPeople takes a name or a QID and keeps only their films', async () => {
    const { ok } = await connect(useFixture())

    // Ponte Aérea is one Bruno saw: the Session keeps it with unseen off.
    const byName = await ok('recommend', {
      attendees: ['dono'],
      count: 100,
      withPeople: ['Rita Lobo'],
      unseen: false,
    })
    const byId = await ok('recommend', {
      attendees: ['dono'],
      count: 100,
      withPeople: ['Q9001902'],
      unseen: false,
    })

    // Escala em Lisboa has her past the first 3 credits.
    assert.deepEqual(
      new Set(titles(byName)),
      new Set(['Ponte Aérea', 'Voo Noturno', 'Escala em Lisboa']),
    )
    assert.deepEqual(titles(byId), titles(byName))
    assert.deepEqual(byName.constraints.with_person.people, ['Q9001902'])
    assert.deepEqual(byName.shortfall.people, ['Rita Lobo'])
  })

  test('a name of two people is refused with both, and one of none is unknown_target', async () => {
    const { call } = await connect(useFixture())

    assert.match(
      failureText(
        await call('recommend', {
          attendees: ['dono'],
          withPeople: ['Lia Moura'],
        }),
      ),
      /Q9000006.*Q9006701|Q9006701.*Q9000006/,
    )
    assert.match(
      failureText(
        await call('recommend', {
          attendees: ['dono'],
          withPeople: ['Ninguém Daqui'],
        }),
      ),
      /unknown_target/,
    )
  })

  test('a minRating off the 0,5 steps is refused before the engine', async () => {
    const { call } = await connect(useFixture())

    assert.match(
      failureText(
        await call('recommend', { attendees: ['dono'], minRating: 8.3 }),
      ),
      /minRating/,
    )
  })

  test('keep leaves the kept film in its place and says what left', async () => {
    const { ok } = await connect(useFixture())
    const first = await ok('recommend', { attendees: ['dono', 'iara'] })
    const [one, two] = first.films

    const redone = await ok('recommend', {
      attendees: ['dono', 'iara'],
      session: first.session.id,
      keep: [two.id],
    })

    assert.deepEqual([redone.films[1].id, redone.films[1].new], [two.id, false])
    assert.equal(redone.films[0].new, true)
    assert.deepEqual(redone.kept, [two.id])
    assert.deepEqual(redone.dropped[0], {
      position: 1,
      id: one.id,
      title: one.title,
      cause: 'swapped',
    })
  })

  test('nominate puts the film of a Presente after the Mantidos, with who nominated it', async () => {
    const { ok } = await connect(useFixture())
    const first = await ok('recommend', { attendees: ['dono', 'iara'] })
    const wider = await ok('recommend', {
      attendees: ['dono', 'iara'],
      count: 10,
    })
    const shown = first.films.map((f: Film) => f.id)
    const film = wider.films.find((f: Film) => !shown.includes(f.id))

    const redone = await ok('recommend', {
      attendees: ['dono', 'iara'],
      session: first.session.id,
      keep: shown,
      nominate: { person: 'iara', film: film.id },
    })

    assert.deepEqual(
      redone.films.map((f: Film) => f.id),
      [...shown, film.id],
    )
    assert.deepEqual(redone.films[5].nominatedBy, ['iara'])
    assert.ok(
      redone.films[5].filmLines.some(
        (line: { text: string }) => line.text === 'indicado por Iara',
      ),
    )
  })

  test('session redoes the Recomendação in the same open Session', async () => {
    const { ok } = await connect(useFixture())
    const first = await ok('recommend', {
      attendees: ['dono', 'quim'],
      request: 'algo bom',
    })

    const redone = await ok('recommend', {
      attendees: ['dono', 'quim'],
      request: 'algo curto',
      maxDuration: 100,
      session: first.session.id,
    })

    assert.deepEqual(redone.session, { ...first.session, version: 2 })
    assert.deepEqual(redone.constraints.out_of_session, {
      swapped: 0,
      seen: 0,
      removed: 0,
    })
    const open = await ok('open_sessions')
    assert.deepEqual(
      open.sessions
        .filter((s: { attendees: string[] }) => s.attendees.includes('quim'))
        .map((s: { request: string; version: number }) => [
          s.request,
          s.version,
        ]),
      [['algo curto', 2]],
    )
  })

  test('swap records the screen as Trocados and the redo brings others', async () => {
    const { ok } = await connect(useFixture())
    const first = await ok('recommend', { attendees: ['dono'] })
    const screen = first.films.map((f: Film) => f.id)

    const second = await ok('recommend', {
      attendees: ['dono'],
      session: first.session.id,
      swap: screen,
    })

    assert.equal(
      second.films.filter((f: Film) => screen.includes(f.id)).length,
      0,
    )
    assert.equal(second.constraints.out_of_session.swapped, screen.length)
  })

  test('an engine error comes back as a tool error', async () => {
    const { error } = await connect(useFixture())

    const output = await error('recommend', { attendees: ['fulano'] })

    assert.equal(output.error.code, 'unknown_person')
  })

  test('bad input is refused before the engine', async () => {
    const { call } = await connect(useFixture())

    assert.match(
      failureText(await call('recommend', { attendees: [] })),
      /attendees/,
    )
    assert.match(
      failureText(
        await call('recommend', {
          attendees: ['dono'],
          similar: ['Stuck in Love'],
        }),
      ),
      /similar/,
    )
  })
})

describe('recommend with similar (#67, #68)', () => {
  test('similar stays in the Session and noSimilar takes it off', async () => {
    const { ok } = await connect(useFixture())
    const first = await ok('recommend', {
      attendees: ['dono'],
      similar: ['tt9006702'],
    })
    const session = first.session.id

    const second = await ok('recommend', { attendees: ['dono'], session })
    const third = await ok('recommend', {
      attendees: ['dono'],
      session,
      noSimilar: true,
    })

    assert.deepEqual(second.constraints.similar.films, ['tt9006702'])
    assert.equal(second.films[0].id, 'tt9006713')
    assert.equal(third.constraints.similar, undefined)
  })
})

describe('recommend with the Série na ordem (#165)', () => {
  test('a mode outside the three is refused before the engine', async () => {
    const { call } = await connect(useFixture())

    assert.match(
      failureText(
        await call('recommend', {
          attendees: ['teo'],
          seriesOrder: 'sometimes',
        }),
      ),
      /seriesOrder/,
    )
  })
})
