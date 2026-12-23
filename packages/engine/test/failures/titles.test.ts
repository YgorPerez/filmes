import { expect, test } from 'vite-plus/test'
import { failureReport, keepFailureReport } from '../../src/index.ts'
import { asAdmin } from '../data/accounts.ts'
import { useFixture } from '../fixture.ts'
import { titledCatalog } from '../titled-catalog.ts'

test('a report comes with every title of its film, for the routine to keep out of a public place', async () => {
  const f = useFixture()
  const vars = await titledCatalog(f, {
    originals: { tt9000301: 'Hanging Garden' },
    titles: [['tt9000301', 'Le Jardin', 'imdb']],
  })
  const admin = await asAdmin(f)
  const report = { client: 'site', operation: 'playback', code: 'no_source' }
  const titles = async (film: object) => {
    const { id } = await f.ok(
      keepFailureReport({ watchers: [], report: { ...report, ...film } }),
      vars,
    )
    return (await f.ok(failureReport(id), vars, admin))?.titles
  }
  expect(await titles({ film: 'tt9000301' })).toEqual([
    'Hanging Garden',
    'Jardim Suspenso',
    'Le Jardin',
  ])
  expect(await titles({})).toEqual([])
})
