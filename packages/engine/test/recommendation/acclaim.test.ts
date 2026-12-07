// The Painel's Aclamado ↔ Tanto faz slider (#1007, map #985): a multiplier
// on the film's own acclaim bonuses (IMDb rating, awards, curated lists,
// critics), never on the request's or anyone's utility. Step 5 ranks as if
// those bonuses weighed nothing, step 1 as if they weighed twice as much.

import { appendFileSync, cpSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  panelSliders,
  rebuild,
  recommendSession,
  type RecommendRequest,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { RECORDED } from '../sources/support.ts'
import { engineRecommendation, film, titles, weightsWith } from './support.ts'

const ask = (fixture: Fixture, request: Partial<RecommendRequest>, vars = {}) =>
  engineRecommendation(
    fixture,
    { attendees: ['dono'], count: 50, ...request },
    vars,
  )

/** `config/weights.toml` with the acclaim bonuses at `scale` times
 * theirs. */
const acclaimWeights = (fixture: Fixture, scale: number) =>
  weightsWith(
    fixture,
    '\nweight = 0.3\n\n[no_sad]',
    `\nweight = ${0.3 * scale}\n\n[no_sad]`,
    [
      ['[awards]\nweight = 0.1', `[awards]\nweight = ${0.1 * scale}`],
      [
        '[curated_lists]\nweight = 0.1',
        `[curated_lists]\nweight = ${0.1 * scale}`,
      ],
    ],
  )

const imdbLine = (out: Awaited<ReturnType<typeof ask>>, title: string) =>
  film(out, title).filmLines.find((l) => l.text.endsWith('no IMDb'))

describe('the slider Aclamado ↔ Tanto faz', () => {
  test('has 5 steps from the acclaim ×2 to nothing', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'acclaim')).toEqual({
      name: 'acclaim',
      label: 'Aclamado ↔ Tanto faz',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'bem aclamado', value: 2 },
        { step: 2, label: 'mais aclamado', value: 1.5 },
        { step: 3, label: 'normal', value: 1 },
        { step: 4, label: 'menos aclamado', value: 0.5 },
        { step: 5, label: 'tanto faz', value: 0 },
      ],
    })
  })

  test('the default step ranks as no panel at all', async () => {
    const fixture = useFixture()

    expect(await ask(fixture, { panel: { acclaim: 3 } })).toEqual(
      await ask(fixture, {}),
    )
  })

  test('scales the IMDb rating line', async () => {
    const fixture = useFixture()

    expect(imdbLine(await ask(fixture, {}), 'As Horas Lentas')).toMatchObject({
      text: 'nota 7,4 no IMDb',
      contribution: 0.04,
    })
    expect(
      imdbLine(
        await ask(fixture, { panel: { acclaim: 1 } }),
        'As Horas Lentas',
      ),
    ).toMatchObject({ contribution: 0.08 })
    expect(
      imdbLine(
        await ask(fixture, { panel: { acclaim: 5 } }),
        'As Horas Lentas',
      ),
    ).toMatchObject({ contribution: 0 })
  })

  test('step 5 orders as without the acclaim bonuses, step 1 as with them doubled', async () => {
    const fixture = useFixture()
    const plain = titles(await ask(fixture, {}))
    const none = titles(await ask(fixture, { panel: { acclaim: 5 } }))
    const twice = titles(await ask(fixture, { panel: { acclaim: 1 } }))

    expect(none).toEqual(
      titles(await ask(fixture, {}, acclaimWeights(fixture, 0))),
    )
    expect(twice).toEqual(
      titles(await ask(fixture, {}, acclaimWeights(fixture, 2))),
    )
    expect(none).not.toEqual(plain)
  })

  test("the critics' score goes with the slider", async () => {
    const fixture = useFixture()
    const catalog = join(fixture.root, 'catalog')
    cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
    const csv = readFileSync(
      join(ROOT, 'tests/fixture/critics/filmes.csv'),
      'utf8',
    )
    appendFileSync(
      join(catalog, 'filmes.csv'),
      csv.slice(csv.indexOf('\n') + 1),
    )
    await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
    const request = { attendees: ['teo'], since: 2025, count: 3 }
    const critics = (out: Awaited<ReturnType<typeof ask>>) =>
      film(out, 'Rua Larga')
        .filmLines.filter((l) => l.source === 'OMDb')
        .map((l) => l.contribution)

    const loud = await fixture.ok(
      recommendSession({ ...request, panel: { acclaim: 1 } }),
      RECORDED,
    )
    const quiet = await fixture.ok(
      recommendSession({ ...request, panel: { acclaim: 5 } }),
      RECORDED,
    )

    expect(critics(loud)).toEqual([0.093, 0.081])
    expect(titles(loud)[0]).toBe('Rua Larga')
    expect(critics(quiet)).toEqual([0, 0])
    expect(titles(quiet)).toEqual(['Meia-Luz', 'Os Telhados', 'Rua Larga'])
  })
})
