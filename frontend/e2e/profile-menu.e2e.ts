// Changing profile from the face on the site signed in with a Conta (#3678): a
// tap, a PIN, and every way back to Vera's pages without hers.
import { setProfilePin } from '@filmes/engine'
import type { Page } from '@playwright/test'
import { expect, test } from './server-test'
import { engineRun, loginAsBruno, reactHydrated, snap } from './support'

const PIN = '0482'
const as = { owner: 'bruno' }
const pin = (person: string, value: string | null) =>
  engineRun((engine) => engine.run(setProfilePin(person, value), as))

const whose = (page: Page) => page.locator('html')
const isOf = (page: Page, person: string) =>
  expect(whose(page)).toHaveAttribute('data-profile', person)
const picker = (page: Page) =>
  page.getByRole('heading', { name: 'Quem vai assistir?', level: 1 })

/** Opens the menu of `name`'s face; what is in it. */
async function openMenu(page: Page, name: string) {
  const face = page.getByRole('button', {
    name: `Perfil de ${name}, trocar perfil`,
  })
  await reactHydrated(face)
  await face.click()
  return page.getByRole('dialog', { name: `${name} está assistindo` })
}

test.beforeEach(async () => {
  await pin('bruno', PIN)
})
test.afterEach(async () => {
  await pin('bruno', null)
  await pin('iara', null)
})

test(
  'a face opens with one tap, one with a PIN asks for it, and her own pages come back only with hers',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    await pin('iara', '1357')
    await loginAsBruno(page)
    await isOf(page, 'bruno')
    await page.goto('/voce')
    const second = await context.newPage()
    await second.goto('/diario')
    await isOf(second, 'bruno')

    const menu = await openMenu(page, 'Bruno')
    await expect(menu.getByRole('button', { name: /^Iara/ })).toBeVisible()
    await snap(page, info, 'profile-menu')
    await menu.getByRole('button', { name: /^Teo/ }).click()
    await expect(page).toHaveURL(/\/$/)
    await isOf(page, 'teo')
    // The other tab follows.
    await isOf(second, 'teo')

    const pinned = await openMenu(page, 'Teo')
    await pinned.getByRole('button', { name: /^Iara/ }).click()
    await expect(
      pinned.getByRole('button', { name: 'Esqueci o PIN' }),
    ).toHaveCount(0)
    await pinned.getByLabel('PIN de Iara').fill('0000')
    await pinned.getByRole('button', { name: 'Desbloquear' }).click()
    await expect(pinned.getByRole('alert')).toBeVisible()
    await isOf(page, 'teo')
    await pinned.getByLabel('PIN de Iara').fill('1357')
    await pinned.getByRole('button', { name: 'Desbloquear' }).click()
    await isOf(page, 'iara')
    await isOf(second, 'iara')

    // Back, a typed address, and a page kept for the offline reader.
    await page.goBack()
    await isOf(page, 'iara')
    await page.goto('/voce')
    await expect(page.getByText('bruno@example.org')).toHaveCount(0)
    expect(
      await page.evaluate(() => localStorage.getItem('finder.pages.v1')),
    ).toBeNull()
    // An Aviso's address asks to go back first.
    await page.goto('/voltar?ir=%2Fdiario')
    await expect(
      page.getByRole('heading', { name: 'Volte para o seu perfil' }),
    ).toBeVisible()
    await isOf(page, 'iara')
    await page.getByRole('button', { name: /^Bruno/ }).click()
    await snap(page, info, 'back-to-own')
    await page.getByLabel('PIN de Bruno').fill(PIN)
    await page.getByRole('button', { name: 'Desbloquear' }).click()
    await expect(page).toHaveURL(/\/diario$/)
    await isOf(page, 'bruno')
    await isOf(second, 'bruno')
  },
)

test('a browser opened again asks who watches when the last one has a PIN, and Google resets her own', async ({
  page,
  context,
}, info) => {
  await loginAsBruno(page)
  // The proof ends with the browser.
  await context.clearCookies({ name: /profile$/ })
  for (const path of ['/', '/voce', '/diario', '/filme/tt9000104']) {
    expect((await page.goto(path))?.status(), path).toBe(403)
    await expect(picker(page), path).toBeVisible()
    await expect(whose(page), path).not.toHaveAttribute('data-profile', /./)
  }
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
  const own = page.getByRole('button', { name: /^Bruno/ })
  await expect(own).toBeVisible()
  await snap(page, info, 'profile-picker')
  // Hers goes on where she was; the PIN she forgot, by Google.
  await own.click()
  await page.getByRole('button', { name: 'Esqueci o PIN' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page).toHaveURL(/\/voce\/perfil\?feito=google#pin$/)
  await isOf(page, 'bruno')
  await expect(page.getByText('Escolha um PIN novo.')).toBeVisible()
})

test('Sair leaves from the picker and from another profile', async ({
  page,
  context,
}) => {
  await loginAsBruno(page)
  await context.clearCookies({ name: /profile$/ })
  await page.goto('/')
  await reactHydrated(page.getByRole('button', { name: 'Sair' }))
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL(/\/entrar$/)
  await loginAsBruno(page)
  const menu = await openMenu(page, 'Bruno')
  await menu.getByRole('button', { name: /^Teo/ }).click()
  await isOf(page, 'teo')
  await page.goto('/voce')
  await reactHydrated(page.getByRole('button', { name: 'Sair' }))
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL(/\/entrar$/)
})
