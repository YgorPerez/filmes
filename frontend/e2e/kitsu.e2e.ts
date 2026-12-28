// Kitsu over the build (#4200), with Kitsu in the server's own process (`kitsu.ts`): she reads where her password goes, gets it
// wrong once, connects, and both sides end up the same. `E2E_SCREENSHOTS=<folder>` saves each screen there.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { markEpisodes, updateAnimeMap } from '@filmes/engine'
import {
  LOGIN,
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

  await name.fill(LOGIN)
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

  await name.fill(LOGIN)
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
  await snap(page, info, 'kitsu-conectado')

  await kitsu.getByRole('button', { name: 'Desconectar o Kitsu' }).click()
  await expect(connect).toBeAttached()
  await expect(kitsu.getByText('Conectado', { exact: true })).toHaveCount(0)
  expect(now().logins.at(-1)?.[0]).toBe('revoke')
  expect(now().entries).toMatchObject([{ progress: 2, ratingTwenty: 15 }])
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
