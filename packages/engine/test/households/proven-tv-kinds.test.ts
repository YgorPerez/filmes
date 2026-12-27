import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import { proveTvKind, provenTvKinds } from '../../src/index.ts'
import { engineUsersDb, useFixture } from '../fixture.ts'

// "Em teste" (#4028, spec #4020): a kind of TV is proven once, for good.

test('a kind is proven once, with the first day and nothing else', async () => {
  const f = useFixture()
  expect(await f.ok(provenTvKinds)).toEqual([])
  await f.ok(proveTvKind('vega-os'))
  await f.ok(proveTvKind('vega-os'), { FILMES_HOJE: '2026-11-25' })
  await f.ok(proveTvKind('chromecast'), { FILMES_HOJE: '2026-11-25' })
  expect(await f.ok(provenTvKinds)).toEqual(['chromecast', 'vega-os'])

  // What the guide never shows: that nothing else is kept.
  const db = new DatabaseSync(engineUsersDb(f), { readOnly: true })
  const kept = db.prepare('SELECT * FROM proven_tv_kinds ORDER BY kind').all()
  db.close()
  expect(kept.map((row) => ({ ...row }))).toEqual([
    { kind: 'chromecast', proven_on: '2026-11-25' },
    { kind: 'vega-os', proven_on: '2026-11-20' },
  ])
})

test('a kind outside the list is refused and kept nowhere', async () => {
  const f = useFixture()
  for (const kind of ['other', 'roku', 'fire-tv', '', null, { kind: 'x' }]) {
    const refused = await f.run(proveTvKind(kind))
    expect(refused).toMatchObject({
      output: { error: { code: 'invalid_usage' } },
    })
  }
  expect(await f.ok(provenTvKinds)).toEqual([])
})
