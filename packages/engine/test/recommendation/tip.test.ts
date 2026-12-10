// The Dica (#1179): one film for one Pessoa outside a Session, drawn among
// the first positions of her Recomendação alone with `unseen`. The draw is
// seeded by her slug, Hoje and the films already drawn, so the same
// question gives the same film and nothing is written. The TMDB offers are
// the recorded ones of only-ours.test.ts: As Horas Lentas is on Netflix.

import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  recommend,
  tip,
  TIP_POOL,
  type Tip,
  type TipRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const BRUNO = { owner: 'bruno' }

const top = async (
  fixture: Fixture,
  request: Parameters<typeof recommend>[0],
) => (await fixture.ok(recommend(request))).films.map((f) => f.id)

/** Draws with "Outra" until nothing is left, on one engine. */
const drawAll = (request: TipRequest) =>
  Effect.gen(function* () {
    const draws: Tip[] = []
    for (;;) {
      const out = yield* tip({
        ...request,
        after: draws.map((d) => d.film!.id),
      })
      if (out.film === null) return draws
      draws.push(out)
    }
  })

describe('the Dica', () => {
  test('the same question gives the same film, one of her first, and writes nothing', async () => {
    const fixture = useFixture()
    const changes = fixture.trackChanges()
    const first = await top(fixture, {
      attendees: ['bruno'],
      count: TIP_POOL,
      unseen: true,
    })

    const one = await fixture.ok(tip({ person: 'bruno' }))
    const again = await fixture.ok(tip({ person: 'dono' }), undefined, BRUNO)

    expect(one.person).toBe('bruno')
    expect(first).toContain(one.film?.id)
    expect(again.film?.id).toBe(one.film?.id)
    expect(one.left).toBe(first.length - 1)
    expect(one.film?.evidence['bruno']).toBeDefined()
    expect(changes()).toEqual([])
  })

  test('"Outra" never repeats a film and ends with none', async () => {
    const fixture = useFixture()
    const first = await top(fixture, {
      attendees: ['bruno'],
      count: TIP_POOL,
      unseen: true,
    })

    const draws = await fixture.ok(drawAll({ person: 'bruno' }))

    const films = draws.map((d) => d.film!.id)
    expect(new Set(films).size).toBe(films.length)
    expect(films.toSorted()).toEqual(first.toSorted())
    expect(draws.map((d) => d.left)).toEqual(
      first.map((_, i) => first.length - 1 - i),
    )
  })
})

describe('what the Dica is asked for', () => {
  test('a Clima keeps only its films, and a Série de TV comes when asked', async () => {
    const fixture = useFixture()
    const light = await top(fixture, {
      attendees: ['bruno'],
      count: TIP_POOL,
      unseen: true,
      moods: ['leve'],
      onlyMoods: ['leve'],
    })
    const shows = await top(fixture, {
      attendees: ['bruno'],
      count: TIP_POOL,
      unseen: true,
      kind: 'show',
    })

    const mood = await fixture.ok(tip({ person: 'bruno', mood: 'Leve' }))
    const show = await fixture.ok(tip({ person: 'bruno', kind: 'show' }))

    expect(light.length).toBeGreaterThan(0)
    expect(light).toContain(mood.film?.id)
    expect(shows).toContain(show.film?.id)
  })

  test('an unknown Clima is refused', async () => {
    const out = await useFixture().run(tip({ person: 'bruno', mood: 'azul' }))

    expect(out).toMatchObject({ exitCode: 2 })
  })
})

describe('the Dica, its Motivo’s title (#1348)', () => {
  test('says "gosta de" only through a link that lets it, else the link alone', async () => {
    const fixture = useFixture()
    const draws = await fixture.ok(drawAll({ person: 'bruno' }))
    const titles = new Map(draws.map((d) => [d.reason?.name, d.reasonTitle]))

    // A director she loves; a writer is a link capped below strong.
    expect(titles.get('Helena Prado')).toBe('Porque você gosta de Helena Prado')
    expect(titles.get('Ana Ruiz')).toBe('Escrito por Ana Ruiz')
    expect(titles.get('Fronteira (2008)')).toBe(
      'Porque você gostou de Fronteira (2008)',
    )
  })
})
