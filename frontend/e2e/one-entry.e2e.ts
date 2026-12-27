// A work the IMDb lists twice (#3377) over the build: Vila Serena is found once, its page and its other release's link
// to each other, and what she watches in one shows in the other when the match is certain. `servers.ts` puts the
// release into this file's fixture copy.
// `E2E_SCREENSHOTS=<folder>` saves a capture.

import { markEpisodes } from '@filmes/engine'
import { ORIGINAL, PARTS, RELEASE } from '../../packages/engine/test/releases'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  section,
  snap,
  test,
} from './support'

test('a work listed twice is one entry, and each page links to the other', async ({
  page,
}, info) => {
  // It writes into the data the projects share.
  test.skip(info.project.name !== 'desktop')
  const email = 'uma-entrada@example.org'
  await addOwner('Uma Entrada', email)
  await engineRun((engine) =>
    engine.run(
      markEpisodes({
        person: 'uma-entrada',
        show: RELEASE,
        episodes: PARTS.slice(0, 3),
      }),
    ),
  )
  await loginAs(page, email)

  await page.goto('/explorar?tipo=serie&q=Vila%20Serena')
  await expect(page.getByRole('link', { name: /^Vila Serena/u })).toHaveCount(1)
  await snap(page, info, 'one-entry-explorar')

  await page.goto(`/serie/${ORIGINAL}`)
  await expect(page.getByText('Você parou em T1E2.')).toBeVisible()
  await page.getByRole('tab', { name: 'Sobre' }).click()
  const other = page.getByRole('link', {
    name: 'Outro lançamento: Vila Serena (2021)',
  })
  await expect(other).toBeVisible()
  await snap(page, info, 'one-entry-original')

  await other.click()
  await expect(page).toHaveURL(new RegExp(`/serie/${RELEASE}$`, 'u'))
  await expect(page.getByText('Você parou em T1E3.')).toBeVisible()
  await page.getByRole('tab', { name: 'Sobre' }).click()
  await expect(
    page.getByRole('link', { name: 'Lançamento original: Vila Serena (2019)' }),
  ).toBeVisible()
  await snap(page, info, 'one-entry-release')

  await page.goto('/')
  // Her progress has one entry. A new season can also be on the premieres shelf.
  const watching = section(page, 'Continuar assistindo')
  await expect(
    watching.getByRole('link', { name: /Vila Serena/u }),
  ).toHaveCount(1)
  await snap(page, info, 'one-entry-home')

  // Picked by the other release's id, it has the name of the one shown.
  await page.goto(`/sessoes/nova?parecido=${RELEASE}`)
  await expect(page.locator('[data-action-bar] p').last()).toContainText(
    'parecidos com Vila Serena',
  )
})
