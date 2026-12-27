import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { refreshReleases, watchlistAdd } from '@filmes/engine'
import {
  engineRoot,
  engineRun,
  expect,
  loginAsBruno,
  snap,
  test,
} from './support'

test.use({ timezoneId: 'America/Manaus' })

test('the next airing opens the show even across a week boundary', async ({
  page,
}, info) => {
  const film = 'tt9408201'
  const recordings = join(engineRoot(), 'broadcasts', info.project.name)
  const tmdb = join(recordings, 'tmdb')
  cpSync(
    join(import.meta.dirname, '../../tests/fixture/gravacoes'),
    recordings,
    {
      recursive: true,
    },
  )
  const season = join(tmdb, 'episodios-tv-65001-1.json')
  writeFileSync(
    season,
    readFileSync(season, 'utf8').replace('2026-11-19', '2026-11-23'),
  )
  await engineRun((engine) => engine.run(refreshReleases), {
    FILMES_TMDB_CHAVE: 'e2e',
    FILMES_GRAVACOES: recordings,
  })
  await engineRun((engine) =>
    engine.run(watchlistAdd({ person: 'bruno', film }), { owner: 'bruno' }),
  )
  await loginAsBruno(page)
  const row = page.getByRole('region', { name: 'Próximos episódios' })
  const show = row.getByRole('link', { name: /Luzes do Porto.*T1:E2, 23 nov/ })
  await expect(show.getByText('23 nov')).toBeVisible()
  await snap(page, info, 'home-episodes')
  await show.press('Enter')
  await expect(page).toHaveURL(/\/serie\/tt9408201$/)
})
