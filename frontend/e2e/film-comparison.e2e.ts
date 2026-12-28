import { expect, loginAsBruno, test } from './support'

test(
  'compare six times in one search without moving the chosen time',
  { tag: '@layout' },
  async ({ page }, info) => {
    if (info.project.name === 'mobile')
      await page.setViewportSize({ width: 390, height: 844 })
    await loginAsBruno(page)
    await page.clock.install()
    await page.goto('/filme/tt9000104#no-cinema')
    const panel = page.getByRole('tabpanel', { name: 'No cinema' })
    const button = (name: RegExp) => panel.getByRole('button', { name })
    for (let i = 0; i < 6; i++) await button(/Adicionar pessoa/).click()
    await button(/Filtros/).click()
    await panel.getByLabel('Fileira mínima').fill('3')
    await button(/Ver horários/).click()
    const compare = button(/Encontrar lugares juntos/)
    await expect(compare).toBeVisible()
    const held = Promise.withResolvers<void>()
    const lastPair = Promise.withResolvers<void>()
    let calls = 0
    await page.route('**/_serverFn/**', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      calls++
      if (calls <= 4) await held.promise
      if (calls === 9 || calls === 10) await lastPair.promise
      await route.continue()
    })
    await compare.click()
    await expect.poll(() => calls).toBe(2)
    await button(/Cancelar busca/).click()
    await expect(panel.getByText(/Busca cancelada/)).toBeVisible()
    await compare.click()
    await expect.poll(() => calls).toBe(4)
    await button(/Remover pessoa/).click()
    held.resolve()
    await expect(panel.getByText(/de 6 horários/)).toHaveCount(0)
    await button(/Adicionar pessoa/).click()
    await compare.click()
    await expect(panel.getByText(/4 de 6/)).toBeVisible()
    await expect(
      panel.getByText(/C1, C2, C3, C4, C5, C6, C7.*3ª fileira/).first(),
    ).toBeVisible()
    await expect.poll(() => calls).toBe(10)
    await expect(button(/Cancelar busca/)).toBeFocused()
    await expect(button(/Comprar/).first()).toContainText('15:10')
    const maps = panel.getByRole('img', {
      name: /7 assentos juntos na 3ª fileira/,
    })
    await expect(maps.first()).toBeInViewport({ ratio: 1 })
    await page.clock.fastForward(31_000)
    await expect(panel.getByText(/Consulta expirada/)).toHaveCount(3)
    lastPair.resolve()
    await expect(panel.getByText(/6 de 6/)).toBeVisible()
    await expect(panel.getByText(/Consulta expirada/)).toHaveCount(5)
    await expect(button(/Comprar/)).toHaveCount(0)
    expect(calls).toBe(10)
    await expect(compare).toBeFocused()
    const failed = button(/13:10.*Verificar assentos/)
    await failed.click()
    await expect(
      panel.getByRole('article').getByText(/Não foi possível verificar/),
    ).toBeVisible()
    await page.clock.fastForward(6_000)
    await expect(
      panel.getByText(/Não foi possível verificar/).last(),
    ).toBeInViewport()
    await expect(failed).toBeFocused()
    const chosen = button(/18:10.*Verificar assentos/)
    await chosen.click()
    const selected = panel.getByRole('article')
    await expect(
      selected.getByRole('img', { name: /7 assentos juntos/ }),
    ).toBeInViewport({ ratio: 1 })
    await expect(
      selected.getByRole('button', { name: /Comprar.*18:10/ }),
    ).toBeInViewport()
    await expect(chosen).toBeFocused()
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const y = await page.evaluate(() => scrollY)
    await page.clock.fastForward(31_000)
    await expect(button(/Comprar/)).toHaveCount(0)
    await expect(chosen).toBeFocused()
    expect(await page.evaluate(() => scrollY)).toBe(y)
  },
)
