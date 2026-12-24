// Chegou (#1176), a Destaque of Explorar since #2715, over the build, on the fixture copy: a film on
// the Lista of the Dono's Casa that the daily check recorded as arrived on
// Netflix shows under its day, and leads to the film's page; the Casa's
// Serviços link to it. The check itself is the engine's
// (`packages/engine/test/households/arrivals.test.ts`): here its record is
// written as it leaves it (`arrivals:` and `household-offers/`). The two
// projects run at once on the same copy, so each makes a Casa of its own.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  addToHouseholdList,
  createHousehold,
  setHouseholdServices,
} from '@filmes/engine'
import {
  engineRoot,
  engineRun,
  expect,
  loginAsBruno,
  openVia,
  reactHydrated,
  snap,
  test,
} from './support'

const SAL = 'tt9000105'
const BRUNO = { owner: 'bruno' }

/** A Casa of Bruno's with Netflix and Sal e Ferrugem on its list, which
 * the check of the 19th found on Netflix. Gives its slug. */
async function casaWithArrival(name: string): Promise<string> {
  const { household } = await engineRun((engine) =>
    engine.run(createHousehold({ name }), BRUNO),
  )
  await engineRun(
    (engine) =>
      engine.run(setHouseholdServices({ household, services: [8] }), BRUNO),
    {
      FILMES_TMDB_CHAVE: 'e2e',
      FILMES_GRAVACOES: join(
        import.meta.dirname,
        '../../tests/fixture/gravacoes',
      ),
    },
  )
  await engineRun((engine) =>
    engine.run(addToHouseholdList({ household, film: SAL }), BRUNO),
  )
  const data = join(engineRoot(), 'data')
  const casa = join(data, 'households', `${household}.md`)
  writeFileSync(
    casa,
    readFileSync(casa, 'utf8').replace(
      /\n---\n$/u,
      `\narrivals: {${SAL}: 2026-11-19}\n---\n`,
    ),
  )
  mkdirSync(join(data, 'household-offers'), { recursive: true })
  writeFileSync(
    join(data, 'household-offers', `${household}.json`),
    JSON.stringify({ [SAL]: { checked: '2026-11-19', services: [8] } }),
  )
  return household
}

test('Chegou: from Explorar to the film that arrived, and from the Casa', async ({
  page,
}, info) => {
  const name = `Chegou ${info.project.name}`
  const household = await casaWithArrival(name)
  await loginAsBruno(page)
  await openVia(page, 'Explorar', 'Chegou')

  await expect(page).toHaveURL(/\/explorar\?destaque=chegou$/)
  await expect(
    page.getByRole('heading', { name: '19 de novembro de 2026' }),
  ).toBeVisible()
  const row = page.getByRole('listitem').filter({ hasText: `em ${name}` })
  await expect(row.getByText('Chegou na Netflix')).toBeVisible()
  await expect(row.getByText(/Está na lista da Casa/)).toBeVisible()
  await snap(page, info, 'chegou')

  // Dar notas goes on over this same list (#3174): a tap gives the title its
  // Nota, and off, the tap opens it again.
  const rate = page.getByRole('link', { name: 'Dar notas', exact: true })
  const title = row.getByRole('link', { name: 'Sal e Ferrugem' })
  await reactHydrated(rate)
  await rate.click()
  await expect(page).toHaveURL('/explorar?avaliar=1&destaque=chegou')
  await title.click()
  await page
    .getByRole('dialog', { name: /^Nota de Sal e Ferrugem/ })
    .getByRole('button', { name: '4 de 5 estrelas', exact: true })
    .click()
  await expect(title).toHaveAccessibleName(/Já vi · 4 de 5 estrelas/)
  await snap(page, info, 'chegou-dar-notas')
  await rate.click()
  await expect(page).toHaveURL('/explorar?destaque=chegou')
  await expect(page.getByText('1 nota a gravar')).toBeVisible()
  page.once('dialog', (dialog) => void dialog.accept())
  await title.click()
  await expect(page).toHaveURL(new RegExp(`/filme/${SAL}$`))

  await page.goto(`/casas/${household}`)
  await page
    .getByRole('link', { name: 'Ver o que chegou nestes serviços' })
    .click()
  await expect(page).toHaveURL(/\/explorar\?destaque=chegou$/)
})
