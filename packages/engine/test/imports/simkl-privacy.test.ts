import { expect, test } from 'vite-plus/test'
import { exportMyData, importSimkl, previewImport } from '../../src/index.ts'
import { AUTHOR, signUp } from '../data/accounts.ts'
import { useFixture } from '../fixture.ts'
import { unzipStored, zipOf } from './zip.ts'

test.each(['json', 'zip'])(
  'a Simkl %s never exports adult rewatches',
  async (extension) => {
    const fixture = useFixture()
    const { account, person, as } = await signUp(fixture, 'ana-test', 'Ana')
    const json = JSON.stringify({
      shows: [
        {
          show: { ids: { simkl: 501, imdb: 'tt9050701' } },
          status: 'watching',
        },
        {
          show: { title: 'Shameful', ids: { simkl: 666, imdb: 'tt9000301' } },
          status: 'completed',
          is_rewatch: true,
        },
      ],
    })
    const op = importSimkl({
      person,
      original: 'SimklBackup.' + extension,
      content:
        extension === 'zip'
          ? zipOf([['SimklBackup.json', json]])
          : Buffer.from(json),
      author: AUTHOR,
    })
    const expected = { shows: 1, adult: 1, episodes: 0 }
    expect(await fixture.ok(previewImport(op), {}, as)).toMatchObject(expected)
    const saved = await fixture.ok(op, {}, as)
    expect(saved).toMatchObject(expected)
    const files = unzipStored(
      (await fixture.ok(exportMyData({ account }))).content,
    )
    expect(String(files.get(saved.file))).toContain('tt9050701')
    for (const bytes of files.values())
      expect(String(bytes)).not.toMatch(/Shameful|tt9000301/)
  },
)
