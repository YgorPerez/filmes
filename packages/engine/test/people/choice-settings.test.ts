// Como o app escolhe (#1000, map #985): each Pessoa sets the Candidate
// minimums (films and series), the weight of each elo and the bonuses for
// herself; today's config is the default. In a group the minimums take the
// strictest Presente and the bonuses the mean, each Presente's elo weights
// weigh only her own Evidências (#1300), and the Session records what it
// used.

import { describe, expect, onTestFinished, test } from 'vite-plus/test'
import {
  choiceSettings,
  choiceSettingsSet,
  makeEngine,
  parseYaml,
  recommend,
  recommendSession,
  shelves,
  yamlToJson,
  type RecommendRequest,
  type Shelves,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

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
