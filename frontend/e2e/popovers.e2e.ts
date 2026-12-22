// Every popover closes the same four ways (#2712, spec #2709): a second tap on
// what opened it, a tap outside it, Esc, and Back, which closes it before it
// leaves the page. Explorar's chip menus stand for the shadcn menus and
// popovers (the poster's ⋯, a row's ⋯, the Cartaz's "?" and the avatar menu
// share their behaviour, `ds/popover.tsx`, and the Back of `ds/dismiss.ts`);
// "Chamar mais alguém" stands for the comboboxes.

import { type Locator, type Page } from '@playwright/test'
import { expect, loginAsBruno, reactHydrated, test, toStep } from './support'

/** A tap on a phone, a click on the desktop. */
const press = (target: Locator, isMobile: boolean) =>
  isMobile ? target.tap() : target.click()

/** Explorar's Década chip and its menu (on the phone, Gênero opens its
 * full screen, #2717). */
function decadeMenu(page: Page) {
  const chip = page
    .getByRole('button', { name: /^Década/ })
    .filter({ visible: true })
  const menu = page.getByRole('menu', { name: 'Década' })
  return { chip, menu }
}

/** Somewhere on the page that is no control, above the menu: the page's
 * margin beside the search row (#2715: the heading is the screen reader's
 * alone). */
async function pressBlank(page: Page, isMobile: boolean) {
  const row = await page.getByRole('search').boundingBox()
  if (!row) throw new Error('no search row')
  const [x, y] = [Math.max(2, row.x / 2), row.y + row.height / 2]
  await (isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
}

test(
  "an Explorar chip's menu closes from its chip, a tap outside and Back",
  { tag: '@layout' },
  async ({ page, isMobile }) => {
    await loginAsBruno(page)
    await page.goto('/sessoes')
    await page.goto('/explorar')
    const { chip, menu } = decadeMenu(page)
    await reactHydrated(chip)

    await press(chip, isMobile)
    await expect(menu).toBeVisible()
    await press(chip, isMobile)
    await expect(menu).toBeHidden()

    await press(chip, isMobile)
    await expect(menu).toBeVisible()
    await pressBlank(page, isMobile)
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
  const { chip, menu } = decadeMenu(page)
  await reactHydrated(chip)
  await chip.click()
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem').first().focus()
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
      // The open list hides the page from a screen reader (Base UI).
      page.getByRole('heading', {
        name: 'Quem vai assistir?',
        includeHidden: true,
      }),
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

test(
  "a link chosen in a menu leaves no entry of the menu's behind it",
  { tag: '@layout' },
  async ({ page, isMobile }) => {
    await loginAsBruno(page)
    await page.goto('/sessoes')
    await page.goto('/explorar')
    const more = page.getByRole('button', { name: /^Opções: / }).first()
    await reactHydrated(more)
    await press(more, isMobile)
    const open = page.getByRole('dialog').getByRole('link', {
      name: 'Ver detalhes',
    })
    await press(open, isMobile)
    await expect(page).not.toHaveURL(/\/explorar$/)

    // One Back per page: the film, then Explorar, then Sessões.
    await page.goBack()
    await expect(page).toHaveURL(/\/explorar$/)
    await expect(more).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/\/sessoes$/)
  },
)

test(
  'a choice that moves the page by code leaves no entry of the menu behind it',
  { tag: '@layout' },
  async ({ page, isMobile }) => {
    await loginAsBruno(page)
    await page.goto('/explorar')
    const { chip, menu } = decadeMenu(page)
    await reactHydrated(chip)
    const entries = () => page.evaluate(() => window.history.length)
    const before = await entries()
    await press(chip, isMobile)
    await press(menu.getByRole('menuitem').nth(1), isMobile)
    await expect(menu).toBeHidden()
    await expect(page).toHaveURL(/\/explorar\?/)

    // The choice's address is the one entry it adds: the menu's went
    // first. (Back to a bare Explorar would bring the saved filters back.)
    await expect.poll(entries).toBe(before + 1)
  },
)
