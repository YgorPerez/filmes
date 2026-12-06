// The slider Novo ↔ Clássico (#486): a bonus on the Regra's score for the
// film's year, never a filter. The fixture's films are all from 2001 on,
// so a test that needs a classic sets a film's year in its own copy.

import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import { panelSliders, type RecommendRequest } from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, film, titles } from './support.ts'

const ask = (fixture: Fixture, request: Partial<RecommendRequest>) =>
  engineRecommendation(fixture, { attendees: ['dono'], count: 100, ...request })

const setYear = (fixture: Fixture, title: string, year: number | null) => {
  const db = new DatabaseSync(fixture.database)
  db.prepare('UPDATE filmes SET ano = ? WHERE titulo = ?').run(year, title)
  db.close()
}

describe('the slider Novo ↔ Clássico', () => {
  test('panelSliders gives its steps with the years', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'era')).toEqual({
      name: 'era',
      label: 'Novo ↔ Clássico',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'de 2015 pra cá', value: 2 },
        { step: 2, label: 'de 2000 pra cá', value: 1 },
        { step: 3, label: 'tanto faz', value: 0 },
        { step: 4, label: 'até 1999', value: -1 },
        { step: 5, label: 'até 1979', value: -2 },
      ],
    })
  })

  test('the default step ranks as no panel at all', async () => {
    const fixture = useFixture()

    expect(await ask(fixture, { panel: { era: 3 } })).toEqual(
      await ask(fixture, {}),
    )
  })

  test('step 5 pulls a film up to 1979 and step 1 one from 2015 on', async () => {
    const fixture = useFixture()
    setYear(fixture, 'Inverno em Lisboa', 1975)
    const classic = await ask(fixture, { panel: { era: 5 } })
    const recent = await ask(fixture, { panel: { era: 1 } })
    const none = await ask(fixture, {})

    expect(film(classic, 'Inverno em Lisboa').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'de 1975, pedido clássico',
        contribution: 0.2,
      }),
    )
    // Not a Fato: a film "só palpites" stays so.
    expect(
      classic.films
        .filter((f) => f.onlyGuesses)
        .map((f) => f.title)
        .sort(),
    ).toEqual(
      none.films
        .filter((f) => f.onlyGuesses)
        .map((f) => f.title)
        .sort(),
    )
    expect(film(recent, 'Maré Baixa').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'de 2015, pedido novo',
        contribution: 0.2,
      }),
    )
    // 1975 is 1999 or before, and 2015 is 2000 or after.
    expect(film(classic, 'Maré Baixa').filmLines).not.toContainEqual(
      expect.objectContaining({ text: expect.stringMatching(/pedido/) }),
    )
    expect(titles(classic).sort()).toEqual(titles(none).sort())
    expect(titles(classic).indexOf('Inverno em Lisboa')).toBeLessThan(
      titles(none).indexOf('Inverno em Lisboa'),
    )
    expect(titles(recent).indexOf('Inverno em Lisboa')).toBeGreaterThanOrEqual(
      titles(none).indexOf('Inverno em Lisboa'),
    )
  })

  test('steps 2 and 4 give 0.1 from 2000 on and up to 1999', async () => {
    const fixture = useFixture()
    setYear(fixture, 'Inverno em Lisboa', 1995)
    const newer = await ask(fixture, { panel: { era: 2 } })
    const older = await ask(fixture, { panel: { era: 4 } })

    expect(film(newer, 'Fronteira').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'de 2008, pedido novo',
        contribution: 0.1,
      }),
    )
    expect(film(older, 'Inverno em Lisboa').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'de 1995, pedido clássico',
        contribution: 0.1,
      }),
    )
  })

  test('a film without a year gets nothing', async () => {
    const fixture = useFixture()
    setYear(fixture, 'Maré Baixa', null)
    const out = await ask(fixture, { panel: { era: 1 } })

    expect(
      film(out, 'Maré Baixa').filmLines.filter((l) =>
        l.text.includes('pedido'),
      ),
    ).toEqual([])
  })
})
