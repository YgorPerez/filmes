// The preview of an Ajuste (#544): the Pessoa's solo top list now and with
// the new level, the films that enter or leave marked, and nothing written.
//
// In the fixture (see its LEIAME), Voo Noturno reaches Bruno only through
// Rita Lobo in the cast; it is 13th in her solo list, and without the cast
// it falls behind the films nobody has a Fact on.

import { describe, expect, test } from 'vite-plus/test'
import {
  personAdjust,
  previewAdjustment,
  type AdjustmentPreview,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

const titles = (films: AdjustmentPreview['now']) => films.map((f) => f.title)

describe('previewing an Ajuste', () => {
  test('cast → none drops a film carried only by a cast link', async () => {
    const fixture = useFixture()
    const preview = await fixture.ok(
      previewAdjustment({
        person: 'bruno',
        link: 'cast',
        level: 'none',
        count: 13,
      }),
    )

    expect(preview).toMatchObject({
      person: 'bruno',
      link: 'cast',
      from: 'normal',
      level: 'none',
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

  test('writes nothing: the Ajuste stays as it was', async () => {
    const fixture = useFixture()
    await fixture.ok(
      previewAdjustment({ person: 'bruno', link: 'cast', level: 'none' }),
    )

    // Recording `none` now is a new Ajuste, so the preview did not.
    expect(
      await fixture.ok(
        personAdjust({ person: 'bruno', link: 'cast', level: 'none' }),
      ),
    ).toMatchObject({ new: true })
  })

  test('a solo top 10 by default', async () => {
    const preview = await useFixture().ok(
      previewAdjustment({ person: 'bruno', link: 'cast', level: 'high' }),
    )

    expect(preview.now).toHaveLength(10)
    expect(preview.after).toHaveLength(10)
  })

  test('the level she already has changes nothing', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personAdjust({ person: 'bruno', link: 'cast', level: 'low' }),
    )
    const preview = await fixture.ok(
      previewAdjustment({ person: 'bruno', link: 'cast', level: 'low' }),
    )

    expect(preview.from).toBe('low')
    expect(titles(preview.after)).toEqual(titles(preview.now))
    expect(
      [...preview.now, ...preview.after].every((f) => f.change === null),
    ).toBe(true)
  })
})
