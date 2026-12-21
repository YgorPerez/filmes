import {
  expect,
  loginAs,
  ownOwner,
  reactHydrated,
  test,
  youTab,
} from './support'

for (const system of ['light', 'dark'] as const) {
  test(
    'the viewer theme survives the catalog on a ' + system + ' device',
    { tag: '@layout' },
    async ({ page }) => {
      const { email } = await ownOwner('Tema')
      await page.emulateMedia({ colorScheme: system })
      await loginAs(page, email)
      const preferred = system === 'dark' ? 'light' : 'dark'
      const root = page.locator('html')
      await expect(root).toHaveCSS('color-scheme', 'dark')
      await page.goto('/reproducao')
      const theme = page.getByLabel('Tema no celular e na web')
      await reactHydrated(theme)
      await theme.selectOption(preferred)
      await page.getByRole('button', { name: 'Salvar preferências' }).click()
      await expect(page.getByText('Preferências salvas.')).toBeVisible()
      await expect(root).toHaveCSS('color-scheme', preferred)
      await page.goto('/explorar')
      await expect(root).toHaveCSS('color-scheme', 'dark')
      await page.goto('/filme/tt9000601')
      await expect(root).toHaveCSS('color-scheme', 'dark')
      await youTab(page)
      await expect(root).toHaveCSS('color-scheme', preferred)
    },
  )
}
