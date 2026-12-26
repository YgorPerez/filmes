// Catalog selections belong to the current request. Looking up a film
// must not send the session or discard a reaction already typed.
import { recommendSession } from '@filmes/engine'
import { type Page } from '@playwright/test'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  recommendNew,
  toStep,
  section,
  snap,
  test,
} from './support'

const lookup = (page: Page) =>
  section(page, 'Buscar no Catálogo').getByRole('combobox')

/** The box of a form, once it takes what is typed: until the page
 * hydrates its form is inert, and takes neither the focus nor a key. */
async function readyLookup(page: Page) {
  await reactHydrated(lookup(page))
  return lookup(page)
}

async function openFeedback(page: Page) {
  const { session } = await engineRun((engine) =>
    engine.run(recommendSession({ attendees: ['dono'], count: 2 }), {
      owner: 'bruno',
    }),
  )
  await loginAsBruno(page)
  await page.goto(`/sessoes/${encodeURIComponent(session.id)}/contar`)
}

async function openOther(page: Page) {
  const other = page.getByRole('button', { name: 'Outro título' })
  await reactHydrated(other)
  await other.click()
}

test('Nova Sessão picks a similar film from the catalog', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await toStep(page, 'parecido')
  await (await readyLookup(page)).fill('farol')
  await page
    .getByRole('option', { name: /^O Farol de Areia/u })
    .first()
    .click()
  await expect(
    page.getByRole('button', { name: 'Desmarcar O Farol de Areia (2012)' }),
  ).toBeVisible()
  await snap(page, info, 'busca-nova-sessao')
})

test('Feedback takes another film by title and year', async ({
  page,
}, info) => {
  await openFeedback(page)
  await openOther(page)
  await (await readyLookup(page)).fill('fronteira (2012)')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('option', { name: /^Fronteira II/u }).click()
  await expect(
    page.getByRole('paragraph').filter({ hasText: 'Fronteira II (2012)' }),
  ).toBeVisible()
  await snap(page, info, 'busca-feedback')
})

test('Enter in Feedback keeps the reaction and comment', async ({ page }) => {
  await openFeedback(page)
  const poster = page.getByRole('listitem').getByRole('button').first()
  await reactHydrated(poster)
  await poster.click()
  const nine = page.getByRole('radio', {
    name: '4,5 de 5 estrelas',
    exact: true,
  })
  await nine.check()
  await page.getByText('comentar', { exact: true }).click()
  await page.getByLabel('Seu comentário').fill('vale rever')
  await page.getByRole('button', { name: 'Trocar', exact: true }).click()
  await openOther(page)
  await (await readyLookup(page)).fill('fronteira (2012)')
  await lookup(page).press('Enter')
  await expect(
    page.getByRole('paragraph').filter({ hasText: 'Fronteira II (2012)' }),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/contar$/u)
  await expect(nine).toBeChecked()
  await expect(page.getByLabel('Seu comentário')).toHaveValue('vale rever')
})

test('Enter in Nova Sessão selects a film without recommending', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await toStep(page, 'parecido')
  await (await readyLookup(page)).fill('O Farol de Areia')
  await lookup(page).press('Enter')
  await expect(
    page.getByRole('button', { name: 'Desmarcar O Farol de Areia (2012)' }),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/sessoes\/nova$/u)
})

test('genre exclusions and tags reach the recommendation', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  const genres = await toStep(page, 'genero')
  const drama = genres.getByRole('button', { name: /^(só )?Drama/u })
  await drama.click()
  await drama.click()
  await recommendNew(page)
  await expect(
    page.getByText('sem Drama', { exact: false }).first(),
  ).toBeVisible()
  await page.goto('/sessoes/nova')
  await toStep(page, 'tags')
  await page.getByRole('button', { name: 'Pôr escritores' }).click()
  await recommendNew(page)
  await expect(
    page.getByText('tag writers', { exact: false }).first(),
  ).toBeVisible()
})

test.describe('before the page hydrates', () => {
  // A service worker would answer the scripts from its cache, unheld.
  test.use({ serviceWorkers: 'block' })

  test('the box out of a form keeps what she types, and searches it', async ({
    page,
  }) => {
    await loginAsBruno(page)
    let hydrate = () => {}
    const held = new Promise<void>((resolve) => {
      hydrate = resolve
    })
    await page.route('**/assets/*.js', async (route) => {
      await held
      await route.continue()
    })
    await page.goto('/meu-gosto/notas?filme=tt9000101', { waitUntil: 'commit' })
    const box = lookup(page)
    // A tap and keys, as a hand does: `fill` would skip what stops them.
    await box.click()
    await page.keyboard.type('farol')
    await page.keyboard.press('Enter')
    await expect(box).toHaveValue('farol')
    hydrate()
    await expect(
      page.getByRole('option', { name: /^O Farol de Areia/u }).first(),
    ).toBeVisible()
    await expect(box).toHaveValue('farol')
    await expect(box).toBeFocused()
    // The field is hers to go on typing in.
    await page.keyboard.type(' de areia')
    await expect(box).toHaveValue('farol de areia')
    await expect(page.getByRole('option')).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('option')).toHaveCount(0)
  })
})
