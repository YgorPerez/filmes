// The Progresso da Casa (#526) over the build, on the fixture copy: a Casa
// that stopped at T1E1 of Vila Serena shows T1E2 next on its page; "Vimos"
// marks it for the Casa, and the undo takes it back. The two projects run
// at once on the same copy, so each one makes a Casa of its own.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen there.

import { createHousehold, markHouseholdEpisodes } from '@filmes/engine'
import { engineRun, expect, loginAsBruno, snap, test } from './support'

const VILA = 'tt9050701'

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'mobile')
    await page.setViewportSize({ width: 360, height: 780 })
})

test('a Casa marks the next episode of a show with "Vimos", and undoes it', async ({
  page,
}, info) => {
  const as = { owner: 'bruno' }
  const casa = await engineRun((engine) =>
    engine.run(
      createHousehold({
        name: `Séries ${info.project.name}`,
        members: ['iara'],
      }),
      as,
    ),
  )
  await engineRun((engine) =>
    engine.run(
      markHouseholdEpisodes({
        household: casa.household,
        show: VILA,
        upTo: 'tt9050711',
      }),
      as,
    ),
  )
  await loginAsBruno(page)
  await page.goto(`/casas/${casa.household}`)

  const shows = page.getByRole('region', { name: 'Continuar assistindo' })
  await expect(shows.getByText('T1E2 a seguir')).toBeVisible()
  await snap(page, info, 'casa-continuar-assistindo')

  await shows.getByRole('button', { name: 'Vimos T1E2 de Vila Serena' }).click()
  const status = shows.getByRole('status')
  await expect(status).toContainText('Vila Serena: 1 episódio marcado.')
  await expect(shows.getByText('T2E1 a seguir')).toBeVisible()
  await snap(page, info, 'casa-vimos')

  await status
    .getByRole('button', { name: 'Desfazer o que marquei em Vila Serena' })
    .click()
  await expect(shows.getByRole('status')).toContainText(
    'Vila Serena: desfeito.',
  )
  await expect(shows.getByText('T1E2 a seguir')).toBeVisible()
})
