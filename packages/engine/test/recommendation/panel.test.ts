// The Painel [panel] (#481): sliders of 5 steps that nudge the Regra's
// score, from `config/panel.toml`. In the fixture, Pequenos Milagres has
// 80,000 votes, Maré Baixa 32,000, Dia de Feira 13,000 and Mar Aberto
// 1,000.

import { describe, expect, test } from 'vite-plus/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  panelSliders,
  recommend,
  type RecommendRequest,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, film, titles } from './support.ts'

describe('panelSliders', () => {
  test('gives each slider with its 5 steps, the number of each and the default', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'popularity')).toEqual({
      name: 'popularity',
      label: 'Conhecido ↔ Desconhecido',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'bem conhecido', value: 2 },
        { step: 2, label: 'conhecido', value: 1 },
        { step: 3, label: 'tanto faz', value: 0 },
        { step: 4, label: 'desconhecido', value: -1 },
        { step: 5, label: 'bem desconhecido', value: -2 },
      ],
    })
  })
})

describe('a broken panel.toml', () => {
  const PANEL = readFileSync(join(ROOT, 'config/panel.toml'), 'utf8')
  const POPULARITY = PANEL.slice(
    PANEL.indexOf('[popularity]'),
    PANEL.indexOf(
      ']\n',
      PANEL.indexOf('steps', PANEL.indexOf('[popularity]')),
    ) + 2,
  )

  const refusal = async (fixture: Fixture, text: string) => {
    writeFileSync(join(fixture.config, 'panel.toml'), text)
    const out = await fixture.run(panelSliders)
    expect(out.exitCode).not.toBe(0)
    return JSON.stringify(out)
  }

  test('refuses a slider the engine does not have', async () => {
    expect(
      await refusal(
        useFixture(),
        `${PANEL}\n[loudness]\nlabel = "x"\ndefault = 3\nsteps = []\n`,
      ),
    ).toContain("a régua 'loudness' não existe no motor")
  })

  test('refuses a missing slider', async () => {
    expect(
      await refusal(useFixture(), PANEL.replace(POPULARITY, '')),
    ).toContain("falta a régua 'popularity'")
  })

  test('refuses a slider without 5 steps', async () => {
    expect(
      await refusal(
        useFixture(),
        PANEL.replace(
          POPULARITY,
          POPULARITY.replace(/ {2}\{ label = "bem desconhecido".*\n/, ''),
        ),
      ),
    ).toContain("a régua 'popularity' precisa de 5 passos")
  })

  test('refuses a default step outside 1 to 5', async () => {
    expect(
      await refusal(
        useFixture(),
        PANEL.replace(
          POPULARITY,
          POPULARITY.replace('default = 3', 'default = 6'),
        ),
      ),
    ).toContain("o passo padrão de 'popularity' vai de 1 a 5")
  })
})

const ask = (fixture: Fixture, request: Partial<RecommendRequest>) =>
  engineRecommendation(fixture, { attendees: ['dono'], count: 100, ...request })

describe('the slider Conhecido ↔ Desconhecido', () => {
  test('step 1 pulls the films with many votes, step 5 those with few', async () => {
    const fixture = useFixture()
    const known = await ask(fixture, { panel: { popularity: 1 } })
    const unknown = await ask(fixture, { panel: { popularity: 5 } })

    // Pequenos Milagres has 80,000 votes, Mar Aberto 1,000.
    expect(film(known, 'Pequenos Milagres').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'Clima conhecido: 80.000 votos no IMDb',
        // (log10(80,000) − 3) / 3 = 0.6344; 2 × 0.6344 − 1 = 0.2687; × 0.1 × 2.
        contribution: 0.0537,
      }),
    )
    expect(film(unknown, 'Mar Aberto').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'Clima desconhecido: 1.000 votos no IMDb',
        contribution: 0.2,
      }),
    )
    expect(titles(known).sort()).toEqual(titles(unknown).sort())
    expect(titles(known).indexOf('Mar Aberto')).toBeGreaterThan(
      titles(unknown).indexOf('Mar Aberto'),
    )
  })

  test('the default step ranks as no panel at all', async () => {
    const fixture = useFixture()

    expect(await ask(fixture, { panel: { popularity: 3 } })).toEqual(
      await ask(fixture, {}),
    )
  })

  test('the Clima conhecido ranks as step 2, and desconhecido as step 4', async () => {
    const fixture = useFixture()

    expect(titles(await ask(fixture, { moods: ['conhecido'] }))).toEqual(
      titles(await ask(fixture, { panel: { popularity: 2 } })),
    )
    expect(titles(await ask(fixture, { moods: ['desconhecido'] }))).toEqual(
      titles(await ask(fixture, { panel: { popularity: 4 } })),
    )
  })

  test('with the Clima of the same end, the larger bonus counts, not the sum', async () => {
    const fixture = useFixture()
    const both = await ask(fixture, {
      moods: ['conhecido'],
      panel: { popularity: 1 },
    })

    expect(
      film(both, 'Pequenos Milagres').filmLines.filter((l) =>
        l.text.startsWith('Clima conhecido'),
      ),
    ).toMatchObject([{ contribution: 0.0537 }])
  })
})

describe('a panel the engine does not have', () => {
  test.each([
    [{ popularity: 0 }, "a régua 'popularity' vai de 1 a 5, não 0"],
    [{ popularity: 2.5 }, "a régua 'popularity' vai de 1 a 5, não 2.5"],
    [{ loudness: 2 }, "o Painel não tem a régua 'loudness'"],
  ])('%o is invalid usage', async (panel, message) => {
    const out = await useFixture().run(
      recommend({
        attendees: ['dono'],
        panel: panel as RecommendRequest['panel'],
      }),
    )

    expect(out).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage' } },
    })
    expect(JSON.stringify(out.output)).toContain(message)
  })
})
