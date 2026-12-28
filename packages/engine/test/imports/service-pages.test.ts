import { expect, test } from 'vite-plus/test'
import {
  filmPage,
  forgetService,
  makeEngine,
  simklService,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { SimklLogins, SimklSite } from '../sources/simkl-site.ts'

test('a title page shows only her service link and drops it on disconnect', async () => {
  const f = useFixture()
  const logins = new SimklLogins(new SimklSite(), 'teo')
  const engine = makeEngine(f.vars, {
    services: [simklService(logins.connection, 0)],
  })
  const entry = {
    key: 'simkl:601',
    via: 'account',
    kind: 'film',
    ids: { simkl: '601' },
    watched: [],
    since: '2026-11-01',
    title: 'tt9000202',
    as: 'film',
  }
  f.docs.write('connected-services/teo/simkl.json', JSON.stringify([entry]))
  const pages = (viewer: string) =>
    engine.run(filmPage({ id: 'tt9000202', viewer }))
  try {
    expect(await pages('teo')).toMatchObject({
      output: {
        viewer: {
          services: [{ name: 'Simkl', page: 'https://simkl.com/movies/601/' }],
        },
      },
    })
    expect(await pages('bruno')).toMatchObject({
      output: { viewer: { services: [] } },
    })
    logins.people.delete('teo')
    expect(
      await engine.run(forgetService({ person: 'teo', service: 'simkl' })),
    ).toMatchObject({ exitCode: 0 })
    expect(await pages('teo')).toMatchObject({
      output: { viewer: { services: [] } },
    })
  } finally {
    await engine.dispose()
  }
})
