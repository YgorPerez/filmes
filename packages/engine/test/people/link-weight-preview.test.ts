// The preview of an elo weight (#544, #1300): the Pessoa's solo top list
// now and with the new weight, the films that enter or leave marked, and
// nothing written.
//
// In the fixture (see its LEIAME), Voo Noturno reaches Bruno only through
// Rita Lobo in the cast; it is 13th in her solo list, and without the cast
// it falls behind the films nobody has a Fact on.

import { describe, expect, test } from 'vite-plus/test'
import {
  choiceSettings,
  choiceSettingsSet,
  previewLinkWeight,
  type LinkWeightPreview,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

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
