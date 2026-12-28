// Kitsu over the build (#4200), with Kitsu in the server's own process (`kitsu.ts`): she reads where her password goes, gets it
// wrong once, connects, and both sides end up the same. `E2E_SCREENSHOTS=<folder>` saves each screen there.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { markEpisodes, unmarkEpisodes, updateAnimeMap } from '@filmes/engine'
import {
  KitsuSite,
  type KitsuEntry,
} from '../../packages/engine/test/sources/kitsu-site.ts'
import { serverOf } from './servers'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'

const beside = (name: string) =>
  join(serverOf(import.meta.filename).engine, name)
const now = () =>
  existsSync(beside('kitsu-now.json'))
    ? (JSON.parse(readFileSync(beside('kitsu-now.json'), 'utf8')) as {
        entries: KitsuEntry[]
        logins: string[][]
      })
    : { entries: [], logins: [] }

test('she connects Kitsu with her password there, and nothing of it stays', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes her account')
  // Kitsu's own limit makes her wait between one thing and the next.
  test.setTimeout(120_000)
  writeFileSync(
    beside('kitsu.json'),
    JSON.stringify({ 701: { progress: 1, ratingTwenty: 15 } }),
  )
  await engineRun((engine) => engine.run(updateAnimeMap), {
    FILMES_GRAVACOES: '../tests/fixture/gravacoes',
  })
  // She saw the second episode in the Finder.
  await engineRun((engine) =>
    engine.run(
      markEpisodes({
        person: 'bruno',
        show: 'tt9050701',
        episodes: ['tt9050712'],
        source: 'Finder',
      }),
    ),
  )
  await loginAsBruno(page)
  await page.goto('/servicos?servico=kitsu')
  const kitsu = page.getByRole('region', { name: 'Kitsu' })
  const name = kitsu.getByLabel('E-mail ou nome de usuário do Kitsu')
  const secret = kitsu.getByLabel('Senha do Kitsu')
  const yes = kitsu.getByRole('checkbox')
  const connect = kitsu.getByRole('button', { name: 'Conectar o Kitsu' })
  await expect(
    kitsu.getByText('passa uma vez pelo servidor do Finder'),
  ).toBeVisible()
  await reactHydrated(yes)
  await snap(page, info, 'kitsu-antes')

  await name.fill(KitsuSite.login)
  await secret.fill('not-this-one')
  await yes.click()
  await connect.click()
  await expect(kitsu.getByRole('alert')).toContainText(
    'não aceitou esse usuário com essa senha',
  )
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('')
  await expect(secret).toHaveValue('')
  expect(page.url()).toMatch(/\/servicos\?servico=kitsu&erro=senha$/)
  expect(await page.content()).not.toContain('not-this-one')
  expect(JSON.stringify(await context.cookies())).not.toContain('not-this-one')
  await snap(page, info, 'kitsu-senha-errada')

  await name.fill(KitsuSite.login)
  await secret.fill('right')
  await reactHydrated(yes)
  await yes.click()
  await connect.click()
  await expect(kitsu.getByText(/Última sincronização/)).toBeVisible({
    timeout: 30_000,
  })
  await expect(kitsu.getByText('1 título do Kitsu no Finder')).toBeVisible()
  // Hers there and hers here, and her own score as it was.
  await expect
    .poll(() => now().entries, { timeout: 30_000 })
    .toMatchObject([
      { anime: 701, progress: 2, status: 'completed', ratingTwenty: 15 },
    ])
  await page.reload()
  await expect(
    kitsu.getByRole('button', { name: 'Desfazer o envio' }),
  ).toBeVisible()

  // The first of two cannot leave a count, and she reads so.
  await engineRun((engine) =>
    engine.run(unmarkEpisodes({ person: 'bruno', episodes: ['tt9050711'] })),
  )
  const sync = kitsu.getByRole('button', { name: 'Sincronizar agora' })
  await expect(sync).toBeVisible({ timeout: 40_000 })
  await reactHydrated(sync)
  await sync.click()
  await expect(
    kitsu.getByText(
      '1 episódio que você desmarcou aqui continua contado no Kitsu',
    ),
  ).toBeVisible({ timeout: 30_000 })
  // It is there again once the sync has ended.
  await expect(sync).toBeVisible({ timeout: 40_000 })
  await snap(page, info, 'kitsu-conectado')

  const undo = kitsu.getByRole('button', { name: 'Desfazer o envio' })
  await reactHydrated(undo)
  await undo.click()
  await page.getByRole('button', { name: 'Desfazer', exact: true }).click()
  // Kitsu takes few requests at a time: it ends after the page has answered.
  await expect
    .poll(() => now().entries, { timeout: 40_000 })
    .toMatchObject([{ progress: 1, status: 'current', ratingTwenty: 15 }])
  await expect(undo).toHaveCount(0)

  await kitsu.getByRole('button', { name: 'Desconectar o Kitsu' }).click()
  await expect(connect).toBeAttached()
  await expect(kitsu.getByText('Conectado', { exact: true })).toHaveCount(0)
  expect(now().logins.at(-1)?.[0]).toBe('revoke')
  expect(now().entries).toMatchObject([{ progress: 1, ratingTwenty: 15 }])
})

test(
  'the form of the password on the screen she has',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/servicos?servico=kitsu')
    const connect = page.getByRole('button', { name: 'Conectar o Kitsu' })
    await connect.scrollIntoViewIfNeeded()
    await expect(connect).toBeInViewport()
    // Nothing is wider than the screen.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0)
    await snap(page, info, 'kitsu-formulario')
  },
)
