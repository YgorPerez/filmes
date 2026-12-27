import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import { personState, recommend, type Vars } from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { linkedFilms } from './recommendation/support.ts'

// What a reason about her taste weighs comes from its own numbers (#3828, ADR 0023), and what she says keeps the
// weight of its Força.

const NOVA = ['Q9382501', 'Nina Sol'] as const
/** A title Bruno has no Nota for. */
const TITLE = 'tt9000601'
const LIKED = ['tt9000101', 'tt9000102', 'tt9000103']
const DISLIKED = ['tt9000501', 'tt9000503']

/** Bruno's utility and Evidência on TITLE. */
const onTitle = async (fixture: Fixture, vars: Vars) => {
  const out = await fixture.ok(
    recommend({ attendees: ['bruno'], count: 200 }),
    vars,
  )
  const film = out.films.find(({ id }) => id === TITLE)!
  return { utility: film.utility['bruno'], lines: film.evidence['bruno']! }
}

/** `[strength.multiplier]` with strong, moderate and weak all at 0,1. */
const flatStrength = (fixture: Fixture): Vars => {
  const text = readFileSync(join(fixture.config, 'weights.toml'), 'utf8')
  const file = join(fixture.root, 'flat-weights.toml')
  writeFileSync(
    file,
    text.replace(/^(strong|moderate|weak) = (1\.0|0\.6|0\.3)$/gmu, '$1 = 0.1'),
  )
  return { FILMES_PESOS: file }
}

describe('what a reason weighs', () => {
  test('the Força does not change it on the series and the cast', async () => {
    const fixture = useFixture()
    const vars = await linkedFilms(fixture, 'elenco', NOVA, [TITLE, ...LIKED])

    const today = await onTitle(fixture, vars)
    const flat = await onTitle(fixture, { ...vars, ...flatStrength(fixture) })

    expect(today.utility).toBeGreaterThan(0.5)
    expect(flat.utility).toBe(today.utility)
  })

  test('the Força still weighs what she says', async () => {
    const fixture = useFixture()
    const vars = await linkedFilms(fixture, 'elenco', NOVA, [TITLE])
    await fixture.ok(
      personState({
        person: 'bruno',
        text: 'adoro a Nina Sol',
        target: NOVA[0],
        reaction: 'love',
      }),
      vars,
    )

    const today = await onTitle(fixture, vars)
    const flat = await onTitle(fixture, { ...vars, ...flatStrength(fixture) })

    expect(today.lines[0]?.contribution).toBe(1)
    expect(flat.lines[0]?.contribution).toBe(0.1)
  })

  test('a series weighs more than an actor', async () => {
    const cast = useFixture()
    const series = useFixture()
    const films = [TITLE, ...LIKED]

    const byCast = await onTitle(
      cast,
      await linkedFilms(cast, 'elenco', NOVA, films),
    )
    const bySeries = await onTitle(
      series,
      await linkedFilms(series, 'serie', NOVA, films),
    )

    expect(bySeries.utility).toBeGreaterThan(byCast.utility!)
  })

  test('low Notas say nothing for it or against it', async () => {
    const fixture = useFixture()
    const vars = await linkedFilms(fixture, 'serie', NOVA, [TITLE, ...DISLIKED])

    expect(await onTitle(fixture, vars)).toEqual({ utility: 0.5, lines: [] })
  })
})
