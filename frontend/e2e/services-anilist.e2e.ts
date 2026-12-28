// AniList's connection over the build (#4198), with an AniList in the server's own process (`anilist.ts`): she reads what her
// yes is to, connects, is asked again before the access ends, connects over it, and leaves.
// `E2E_SCREENSHOTS=<folder>` saves each screen there.
import { DatabaseSync } from 'node:sqlite'
import { serverOf } from './servers'
import { expect, loginAsBruno, reactHydrated, snap, test } from './support'

/** The limit on AniList spaces the requests of a sync. */
const SYNCED = { timeout: 30_000 }

test('she connects AniList, and again before its access ends', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes her account')
  // AniList asks her and says yes: the browser never leaves for it.
  await page.route('**/anilist/conectar', async (route) => {
    const sent = await route.fetch({ maxRedirects: 0 })
    const asked = new URL(String(sent.headers()['location']))
    expect(asked.hostname).toBe('anilist.co')
    expect(asked.href).not.toContain('e2e-secret')
    const back = new URL(String(asked.searchParams.get('redirect_uri')))
    back.search = new URLSearchParams({
      code: 'e2e',
      state: String(asked.searchParams.get('state')),
    }).toString()
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(back.href)})</script>`,
    })
  })
  await loginAsBruno(page)
  await page.goto('/servicos?servico=anilist')
  const aniList = page.getByRole('region', { name: 'AniList' })
  await expect(aniList.getByText('O Finder envia ao seu AniList')).toBeVisible()
  await expect(aniList.getByText('nada de título adulto')).toBeVisible()
  await reactHydrated(aniList.getByRole('checkbox'))
  await snap(page, info, 'anilist-antes')
  await aniList.getByRole('checkbox').click()
  await aniList.getByRole('button', { name: 'Conectar o AniList' }).click()

  await expect(aniList.getByText(/Última sincronização/)).toBeVisible(SYNCED)
  await expect(aniList.getByText(/pede uma nova autorização em/)).toBeVisible()
  // Its title has no place in the fixture, and the adult one is not said.
  const waiting = aniList.getByText('1 título sem lugar no Finder')
  await expect(waiting).toBeVisible()
  await snap(page, info, 'anilist-conectado')

  // Its last month.
  {
    using db = new DatabaseSync(serverOf(import.meta.filename).authDatabase)
    db.prepare('UPDATE service_grants SET expires_at = ?').run(
      Date.now() + 20 * 86_400_000,
    )
  }
  await page.goto('/meu-gosto/importar')
  await page.getByText('AniList', { exact: true }).click()
  await expect(page.getByText('Conecte de novo antes disso')).toBeVisible()
  await snap(page, info, 'anilist-importar')
  await page.goto('/servicos?servico=anilist')
  await expect(aniList.getByText('Conecte de novo antes disso')).toBeVisible()
  await snap(page, info, 'anilist-perto-do-fim')
  const again = 'Conectar o AniList de novo'
  await reactHydrated(aniList.locator('[role=checkbox]'))
  await aniList.getByText(again).first().click()
  await aniList.getByRole('checkbox').click()
  await snap(page, info, 'anilist-de-novo')
  await aniList.getByRole('button', { name: again }).click()
  await expect(aniList.getByText(/Última sincronização/)).toBeVisible(SYNCED)
  await expect(aniList.getByText('Conecte de novo antes disso')).toHaveCount(0)

  await aniList.getByRole('button', { name: 'Desconectar o AniList' }).click()
  await expect(aniList.getByText('Conectado', { exact: true })).toHaveCount(0)
  await expect(waiting).toHaveCount(0)
})

test(
  'the yes she gives to AniList fits the phone',
  { tag: '@layout' },
  async ({ page }, info) => {
    test.skip(info.project.name === 'desktop', 'the other test has it there')
    await loginAsBruno(page)
    await page.goto('/servicos?servico=anilist')
    const connect = page.getByRole('button', { name: 'Conectar o AniList' })
    await connect.scrollIntoViewIfNeeded()
    await expect(connect).toBeInViewport()
    // Nothing is wider than the screen.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0)
    await snap(page, info, 'anilist-antes')
  },
)
