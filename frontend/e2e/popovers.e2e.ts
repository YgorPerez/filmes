// Every popover closes the same four ways (#2712, spec #2709): a second tap on
// what opened it, a tap outside it, Esc, and Back, which closes it before it
// leaves the page. Explorar's chip menus stand for the `<details>` menus (the
// poster's ⋯, a row's ⋯, the Cartaz's "?" and the avatar menu share their
// behaviour, `ds/dismiss.ts`); "Chamar mais alguém" stands for the comboboxes.

import { type Locator, type Page } from '@playwright/test'
import { expect, loginAsBruno, reactHydrated, test, toStep } from './support'

/** A tap on a phone, a click on the desktop. */
const press = (target: Locator, isMobile: boolean) =>
  isMobile ? target.tap() : target.click()

/** Explorar's Gênero chip and its menu. */
function genreMenu(page: Page) {
  const chip = page
    .locator('details[name="explorar-filtros"] > summary')
    .filter({ hasText: /^Gênero/ })
  const menu = page.getByRole('list', { name: 'Gênero' })
  return { chip, menu }
}

/** Somewhere on the page that is no control, above the menu: its heading. */
const blank = (page: Page) =>
  page.getByRole('heading', { level: 1, name: 'Explorar' })

test(
  "an Explorar chip's menu closes from its chip, a tap outside and Back",
  { tag: '@layout' },
  async ({ page, isMobile }) => {
    await loginAsBruno(page)
    await page.goto('/sessoes')
    await page.goto('/explorar')
    const { chip, menu } = genreMenu(page)
    await reactHydrated(chip)

    await press(chip, isMobile)
    await expect(menu).toBeVisible()
    await press(chip, isMobile)
    await expect(menu).toBeHidden()

    await press(chip, isMobile)
    await expect(menu).toBeVisible()
    await press(blank(page), isMobile)
    await expect(menu).toBeHidden()

    await press(chip, isMobile)
    await expect(menu).toBeVisible()
    await page.goBack()
    await expect(menu).toBeHidden()
    await expect(page).toHaveURL(/\/explorar$/)
    await expect(chip).toBeVisible()

    // Closed, the menu leaves nothing behind: Back leaves the page.
    await page.goBack()
    await expect(page).toHaveURL(/\/sessoes$/)
  },
)

test("Esc closes an Explorar chip's menu and gives the focus back to the chip", async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/explorar')
  const { chip, menu } = genreMenu(page)
  await reactHydrated(chip)
  await chip.click()
  await expect(menu).toBeVisible()
  await menu.getByRole('link').first().focus()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(chip).toBeFocused()
})

test(
  "a combobox's list closes from its field, a tap outside and Back",
  { tag: '@layout' },
  async ({ page, isMobile }) => {
    await loginAsBruno(page)
    await page.goto('/sessoes/nova')
    await toStep(page, 'quem')
    const field = page.getByRole('combobox', { name: /^Chamar mais alguém/ })
    const list = page.getByRole('listbox', { name: 'Pessoas para chamar' })
    await expect(field).toHaveJSProperty('tagName', 'INPUT')
    await reactHydrated(field)

    await press(field, isMobile)
    await expect(list).toBeVisible()
    await press(field, isMobile)
    await expect(list).toBeHidden()

    await press(field, isMobile)
    await expect(list).toBeVisible()
    await press(
      page.getByRole('heading', { name: 'Quem vai assistir?' }),
      isMobile,
    )
    await expect(list).toBeHidden()

    await press(field, isMobile)
    await expect(list).toBeVisible()
    const address = page.url()
    await page.goBack()
    await expect(list).toBeHidden()
    expect(page.url()).toBe(address)
    await expect(field).toBeVisible()
  },
)
