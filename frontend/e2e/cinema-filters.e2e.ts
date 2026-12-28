import {
  expect,
  loginAs,
  loginAsBruno,
  reactHydrated,
  snapSizes,
  test,
} from './support'

test(
  'compare local days, inclusive start times and per-person prices',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/cinemas')
    await reactHydrated(page.getByRole('main'))
    await snapSizes(page, info, 'cinemas')
    await page.getByRole('button', { name: '20/11/2026' }).click()
    await expect(page.getByText('Navegantes')).toHaveCount(0)
    await page.getByRole('button', { name: '23/11/2026' }).click()
    await expect(page.getByText('Navegantes')).toBeVisible()
    await expect(page.getByText('Contos de Inverno')).toHaveCount(0)
    await page.getByLabel('Início a partir de').fill('13:10')
    await page.getByLabel('Início até').fill('13:10')
    await expect(page.getByRole('link', { name: /17:20/ })).toHaveCount(0)
    await expect(
      page.getByText(/R\$\s*39,90 por pessoa.*taxas não informadas/).first(),
    ).toBeVisible()
    await expect(
      page.getByText('Dia não selecionado (1)', { exact: false }),
    ).toBeVisible()
    await expect(
      page.getByText('Fora do intervalo (1)', { exact: false }),
    ).toBeVisible()
    await expect(page.getByText('2 horários ficaram fora')).toBeVisible()
    await page.getByLabel('Início a partir de').fill('13:11')
    await expect(page.getByRole('alert')).toContainText('intervalo')
    await expect(page.getByRole('article')).toHaveCount(0)
  },
)

test(
  'distinguish missing checks, preferences and exclusions per owner',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    await loginAsBruno(page)
    await page.goto('/cinemas')
    await reactHydrated(page.getByRole('main'))
    await page.getByRole('searchbox', { name: 'Buscar filme' }).fill('órbita')
    await expect(
      page.getByText('Idioma, formato, sala e assento'),
    ).toBeVisible()
    await page.getByText('Idioma, formato, sala e assento').click()
    const dubbed = page.getByLabel('Dublado', { exact: true })
    const dubbedLink = page.getByRole('link', { name: /13:10/ })
    const subtitledLink = page.getByRole('link', { name: /17:20/ })
    await page
      .getByLabel('Legendado', { exact: true })
      .selectOption({ label: 'Prefiro' })
    await expect(
      page.getByRole('article').getByRole('link').first(),
    ).toHaveText('17:20')
    await dubbed.selectOption({ label: 'Exijo' })
    await expect(subtitledLink).toHaveCount(0)
    await expect(page.getByText(/1 horário.*fora/)).toBeVisible()
    await expect(page.getByText(/Falta Dublado/)).toBeVisible()
    await page
      .getByLabel('3D', { exact: true })
      .selectOption({ label: 'Exijo' })
    await expect(dubbedLink).toHaveCount(0)
    await expect(page.getByText(/Falta 3D/)).toBeVisible()
    await page
      .getByLabel('3D', { exact: true })
      .selectOption({ label: 'Tanto faz' })
    await page
      .getByLabel('XD', { exact: true })
      .selectOption({ label: 'Exijo' })
    const seat = page.getByLabel('D-BOX', { exact: true })
    await seat.selectOption({ label: 'Excluir' })
    await expect(dubbedLink).toBeVisible()
    await expect(
      page.getByText(/Conferir.*XD.*assento sem D-BOX/),
    ).toBeVisible()
    await snapSizes(page, info, 'preferencias')
    await page.getByLabel('Início até').fill('12:00')
    await page.reload()
    await reactHydrated(page.getByRole('main'))
    await page.getByText('Idioma, formato, sala e assento').click()
    await expect(dubbed).toHaveValue('required')
    await expect(seat).toHaveValue('excluded')
    await expect(page.getByLabel('Início até')).toHaveValue('')
    await context.clearCookies()
    await loginAs(page, 'vera@example.org')
    await page.goto('/cinemas')
    await reactHydrated(page.getByRole('main'))
    await page.getByText('Idioma, formato, sala e assento').click()
    await expect(dubbed).toHaveValue('indifferent')
    await expect(seat).toHaveValue('indifferent')
    await expect(subtitledLink).toBeVisible()
  },
)

test(
  'a national film conflicts with other languages while missing audio still needs checking',
  { tag: '@layout' },
  async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/cinemas')
    await reactHydrated(page.getByRole('main'))
    await page.getByText('Idioma, formato, sala e assento').click()
    const national = page.getByLabel('Nacional', { exact: true })
    await expect(national).toBeVisible()
    await national.selectOption('required')
    await expect(page.getByText('Reprise')).toBeVisible()
    await expect(page.getByText('Órbita de Vidro')).toHaveCount(0)
    await expect(page.getByText('As Horas Lentas')).toBeVisible()
    await expect(page.getByText('Conferir: com Nacional')).toBeVisible()
    await national.selectOption('indifferent')
    await page.getByLabel('Dublado', { exact: true }).selectOption('required')
    await expect(page.getByText('Reprise')).toHaveCount(0)
  },
)
