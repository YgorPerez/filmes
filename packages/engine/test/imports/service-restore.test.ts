import { expect, test } from 'vite-plus/test'
import {
  deleteMyAccount,
  episodeHistory,
  exportMyData,
  restoreMyData,
} from '../../src/index.ts'
import { signUp } from '../data/accounts.ts'
import { onSqlite, useFixture } from '../fixture.ts'
import { unzipStored } from './zip.ts'

test('Restaurar counts the service files it skips and makes the restored watches and pauses hers', async () => {
  const f = useFixture()
  const ana = await signUp(f, 'ana', 'Ana')
  const beto = await signUp(f, 'beto', 'Beto')
  f.docs.write(`connected-services/${ana.person}/simkl.json`, '[]')
  f.docs.write(
    `connected-services/${ana.person}/simkl-limits.json`,
    JSON.stringify({ since: 1, account: 'signed-account', whole: true }),
  )
  f.docs.write(`unmatched/${ana.person}.json`, '[]')
  f.docs.write(
    `episodes/${ana.person}.md`,
    '- 2026-11-01 · Simkl de Ana · Vila Serena (tt9050701) · Chegada (tt9050711)\n',
  )
  f.docs.write(
    `show-states/${ana.person}.json`,
    JSON.stringify([
      {
        show: 'tt9050701',
        state: 'paused',
        date: '2026-11-02',
        at: 1,
        source: 'simkl',
      },
    ]),
  )
  const { content: zip } = await f.ok(
    exportMyData({ account: ana.account }),
    {},
    ana.as,
  )
  const limits = unzipStored(zip).get(
    `connected-services/${ana.person}/simkl-limits.json`,
  )
  expect(JSON.parse(String(limits))).toEqual({ since: 1, whole: true })
  for (const dryRun of [true, false]) {
    const report = await f.ok(
      restoreMyData({ account: beto.account, zip, dryRun }),
      {},
      beto.as,
    )
    expect(report.ignored).toMatchObject({ services: 3 })
    expect(report.added).toMatchObject({ episodes: 1, showStates: 1 })
  }
  expect(await f.ok(episodeHistory(beto.person), {}, beto.as)).toMatchObject([
    { seasons: [{ episodes: [{ episode: 'tt9050711', editable: true }] }] },
  ])
  const { content } = await f.ok(
    exportMyData({ account: beto.account }),
    {},
    beto.as,
  )
  const marks = unzipStored(content).get(`show-states/${beto.person}.json`)
  expect(JSON.parse(String(marks))).toEqual([
    { show: 'tt9050701', state: 'paused', date: '2026-11-02', at: 1 },
  ])
})

test.skipIf(!onSqlite)(
  'the record of what went to Trakt is in her export, no restore takes it, and it goes with her Conta',
  async () => {
    const f = useFixture()
    const ana = await signUp(f, 'ana', 'Ana')
    const beto = await signUp(f, 'beto', 'Beto')
    const plays = `connected-services/${ana.person}/trakt-plays.json`
    f.docs.write(plays, JSON.stringify({ sent: { tt9000101: 1 } }))
    const { content: zip } = await f.ok(
      exportMyData({ account: ana.account }),
      {},
      ana.as,
    )
    expect(String(unzipStored(zip).get(plays))).toContain('tt9000101')
    await f.ok(
      restoreMyData({ account: beto.account, zip, dryRun: false }),
      {},
      beto.as,
    )
    expect(f.docs.list(`connected-services/${beto.person}`)).toEqual([])
    await f.ok(deleteMyAccount({ confirm: 'ana' }), {}, ana.as)
    expect(f.docs.exists(plays)).toBe(false)
  },
)
