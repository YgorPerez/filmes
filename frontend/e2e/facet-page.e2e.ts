// The page of a studio, a country or an original language (#3817), over the
// build and on the fixture copy: the way in from the Ficha técnica, the
// address that keeps the filters and the scroll, the grid that reads on, and
// the 404. What it shows is the story's
// (`src/ui/screens/estudio-pais-idioma.stories.tsx`).

import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import {
  engineRoot,
  expect,
  inventFacets,
  loginAsBruno,
  pastSignUpStep,
  reactHydrated,
  test,
} from './support'

const grid = (page: Page) => page.getByRole('list', { name: 'Títulos' })

const INVENTED = 'Q9381701'

/** A language that most of the Catálogo has, for a page longer than one read. */
function inventLanguage() {
  const db = new DatabaseSync(join(engineRoot(), 'filmes.sqlite'), {
    timeout: 5000,
  })
  db.prepare(
    `INSERT OR IGNORE INTO idiomas_originais (fato_id, filme_id, idioma_id, codigo, rotulo, fonte, data)
     SELECT 'e2e-' || id, id, ?, NULL, 'invenção', 'Wikidata', '2026-11-20' FROM filmes`,
  ).run(INVENTED)
  db.close()
}

test('a country in the Ficha técnica opens its page, with no login', async ({
  page,
}) => {
  await page.goto('/filme/tt9000102')
  await page.getByRole('link', { name: 'Brasil', exact: true }).first().click()

  await expect(page).toHaveURL('/pais/Q9055401')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Brasil' }),
  ).toBeVisible()
  await expect(page.getByText('3 filmes', { exact: true })).toBeVisible()
  await expect(page.getByText(/visto/)).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: 'Ver no Explorar' }),
  ).toHaveAttribute('href', '/explorar?pais=Q9055401')

  const direct = await page.goto('/pais/Q9055401')
  expect(direct?.headers()['x-robots-tag']).toBe('noindex')
  await expect(page.locator('meta[name=robots]')).toHaveAttribute(
    'content',
    'noindex',
  )
})

test('the grid reads on, and Back finds the filters and the scroll', async ({
  page,
}) => {
  inventLanguage()
  await loginAsBruno(page)
  await page.goto(`/idioma/${INVENTED}`)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Invenção' }),
  ).toBeVisible()
  const said = page.getByText(/^\d+ títulos, \d+% vistos$/)
  const whole = await said.textContent()

  // A filter narrows the grid, not what the page says of itself.
  const unseen = page.getByRole('link', { name: 'Já vi', exact: true })
  await reactHydrated(unseen)
  await unseen.click()
  await expect(page).toHaveURL(`/idioma/${INVENTED}?visto=sim`)
  await page.getByRole('link', { name: /^Já vi/ }).click()
  await expect(page).toHaveURL(`/idioma/${INVENTED}?visto=nao`)
  await expect(said).toHaveText(whole!)

  // Past the first read of 24 titles.
  const past = grid(page).locator('#filme-31 a')
  await expect(async () => {
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    )
    await expect(past).toBeAttached({ timeout: 500 })
  }).toPass()
  await past.scrollIntoViewIfNeeded()
  const name = await past.getAttribute('aria-label')
  await past.click()
  await expect(page).toHaveURL(/\/(filme|serie)\/tt\d+$/)

  await page.goBack()
  await expect(page).toHaveURL(`/idioma/${INVENTED}?visto=nao`)
  await expect(
    grid(page).getByRole('link', { name: name!, exact: true }),
  ).toBeInViewport()
})

test('out of a vote, Back finds the sheet the page was opened from', async ({
  page,
}) => {
  inventFacets('tt9000102')
  await loginAsBruno(page)
  await page.goto('/explorar?q=mar%C3%A9+baixa')
  const poster = page.getByRole('link', { name: /^Maré Baixa/ })
  await reactHydrated(poster)
  await poster.click()
  const sheet = page.getByRole('dialog', { name: 'Filme' })
  for (const path of ['/pais/', '/idioma/', '/estudio/']) {
    await sheet.locator(`a[href^="${path}"]`).first().click()
    await expect(page).toHaveURL(new RegExp(`${path}Q\\d+$`))
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Voltar à votação' }),
    ).toHaveCount(0)
    await page.goBack()
    await expect(
      sheet.getByRole('heading', { name: 'Maré Baixa' }),
    ).toBeVisible()
  }
})

test('Entrar brings a visitor back to the filters she had on', async ({
  page,
}) => {
  await page.goto('/pais/Q9055401?genero=Drama')
  await page.getByRole('link', { name: 'Entrar', exact: true }).click()
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await pastSignUpStep(page)
  await expect(page).toHaveURL('/pais/Q9055401?genero=Drama')
})

test('an id that is no country’s is a 404 in Portuguese', async ({ page }) => {
  const response = await page.goto('/pais/Q0000000')

  expect(response?.status()).toBe(404)
  await expect(
    page.getByRole('heading', { name: 'Esse país não está no Catálogo' }),
  ).toBeVisible()
})
