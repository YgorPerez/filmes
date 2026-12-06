// Few Notas (#654): whether a Pessoa still has fewer Notas of her own than
// `[rating_percentile] min_ratings`, the count her Escala reads. The home
// leaves her Prateleiras out then. Every fixture Pessoa has fewer than the
// 20 of `config/weights.toml`; Bruno has 11.
import { expect, test } from 'vite-plus/test'
import { fewRatings } from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'

test('Bruno, with 11 Notas, has few under the minimum of 20', async () => {
  const fixture = useFixture()

  expect(await fixture.ok(fewRatings({ person: 'bruno' }))).toBe(true)
})

test('with a minimum of 11, Bruno no longer has few', async () => {
  const fixture = useFixture()
  const minimum = weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 11')

  expect(await fixture.ok(fewRatings({ person: 'bruno' }), minimum)).toBe(false)
  expect(
    await fixture.ok(fewRatings({ person: 'dono' }), minimum, {
      owner: 'bruno',
    }),
  ).toBe(false)
})

test('a Pessoa the engine does not know is refused', async () => {
  const outcome = await useFixture().run(fewRatings({ person: 'ninguem' }))

  expect(outcome.exitCode).not.toBe(0)
})
