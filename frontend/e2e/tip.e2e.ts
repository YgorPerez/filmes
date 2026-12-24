// The Dica (#1179) has no page any more (#1481, map #1209): an old link
// opens Nova Sessão, the Dica of Séries de TV with "Série" chosen. The
// engine's `tip` stays, for the MCP.

import { expect, loginAsBruno, test } from './support'

test('Dica: the old link opens O que assistir?', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto('/dica')
  await expect(page).toHaveURL(/\/sessoes\/nova$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'O que assistir?' }),
  ).toBeVisible()

  await page.goto('/dica?tipo=serie&clima=tanto-faz')
  await expect(page).toHaveURL(/\/sessoes\/nova\?tipo=serie$/)
})
