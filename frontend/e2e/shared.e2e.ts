import type { Page, TestInfo } from '@playwright/test'
import { createHousehold, pairTv, setHouseholdLogin } from '@filmes/engine'
import { engineRun, expect, notice, snap, test } from './support'

async function checkMembershipChanges(page: Page, info: TestInfo) {
  const roster = page.getByRole('region', { name: 'Quem está' })
  await roster
    .getByRole('listitem')
    .filter({ hasText: 'Iara' })
    .locator('summary')
    .click()
  await page.getByRole('button', { name: 'Tirar Iara da Casa' }).click()
  await expect(roster.getByRole('list')).not.toContainText('Iara')
  await snap(page, info, 'removed', roster)
  await roster.getByRole('combobox').selectOption('iara')
  await roster.getByRole('button', { name: 'Pôr na Casa' }).click()
  await expect(roster.getByRole('list')).toContainText('Iara')
}

async function checkGroupSelection(page: Page, info: TestInfo) {
  await expect(
    page.getByRole('button', { name: 'Assistir em grupo' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Assistir em grupo' }).click()
  const iara = page.getByRole('button', { name: 'Iara', exact: true })
  await iara.click()
  await page.getByRole('button', { name: 'Bruno', exact: true }).click()
  await iara.click()
  await expect(page.getByText('Continuar com 2 pessoas')).toHaveCount(0)
  await iara.click()
  await snap(page, info, 'group')
  await page.getByRole('link', { name: 'Continuar com 2 pessoas' }).click()
  await expect(
    page.getByRole('heading', { name: 'Sugestões para Bruno e Iara' }),
  ).toBeVisible()
  await expect(page.getByRole('listitem').first()).toBeVisible()
  await snap(page, info, 'recommendations')
  await page.getByRole('link', { name: 'Trocar quem vai assistir' }).click()
  await expect(
    page.getByRole('link', { name: 'Iara', exact: true }),
  ).toBeVisible()
}

async function configureCasa(page: Page, info: TestInfo) {
  const context = page.context()
  const slug =
    info.project.name === 'desktop'
      ? 'casa-do-bruno'
      : (
          await engineRun((engine) =>
            engine.run(
              createHousehold({
                name: 'Casa do Bruno no celular',
                members: ['iara', 'teo'],
              }),
              { owner: 'bruno' },
            ),
          )
        ).household
  const casa = '/casas/' + slug
  const identifier = 'sala-' + info.project.name
  const password = 'uma senha da fixture'
  await engineRun((engine) => engine.run(pairTv(slug), { owner: 'bruno' }))
  await page.goto(casa + '#membros')
  await snap(page, info, 'login')
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page).toHaveURL(casa + '#membros')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Bruno')
  await snap(page, info, 'household')
  await page.getByLabel('Identificador da Casa').fill(identifier)
  await page.getByLabel('Nova senha da Casa').fill(password)
  await page.getByRole('button', { name: 'Salvar acesso' }).click()
  await expect(notice(page)).toHaveText('Acesso compartilhado salvo.')
  expect(await page.content()).not.toContain(password)
  expect(await page.content()).not.toContain(identifier)

  await checkMembershipChanges(page, info)
  const signIn = await page.request.post('/api/casa/entrar', {
    headers: { origin: new URL(page.url()).origin },
    form: { identificador: identifier, senha: password },
  })
  expect(signIn.status()).toBe(403)

  // Leave real admin forms open. Each will post with only the shared cookie.
  const [members, services, devices] = await Promise.all(
    [1, 2, 3].map(async () => {
      const tab = await context.newPage()
      await tab.goto(casa)
      return tab
    }),
  )
  await context.clearCookies()

  return { slug, casa, identifier, password, members, services, devices }
}

async function expectManagementDenied(
  page: Page,
  setup: Awaited<ReturnType<typeof configureCasa>>,
) {
  const { slug, casa, identifier, password, members, services, devices } = setup
  const origin = new URL(page.url()).origin
  const refused = await page.request.post('/api/casa/salvar', {
    headers: { origin },
    form: { casa: slug, identificador: identifier, senha: password },
  })
  expect(refused.status()).toBe(403)
  for (const action of ['resolver', 'posicao', 'assistida']) {
    const playback = await page.request.post('/api/tv/' + action, {
      headers: { origin },
      data: {
        household: slug,
        film: 'tt9000102',
        person: 'bruno',
        position: 15000,
        viewers: [{ person: 'bruno' }],
      },
    })
    expect(playback.status()).toBe(401)
  }
  await members
    .getByRole('listitem')
    .filter({ hasText: 'Iara' })
    .locator('summary')
    .first()
    .click()
  await members.getByRole('button', { name: 'Tirar Iara da Casa' }).click()
  await expect(members).toHaveURL(/\/entrar/)
  await services.getByRole('checkbox', { name: 'Netflix' }).first().check()
  await services.getByRole('button', { name: 'Salvar serviços' }).click()
  await expect(services).toHaveURL(/\/entrar/)
  await devices.getByRole('button', { name: 'Desconectar TV' }).click()
  await expect(devices).toHaveURL(/\/entrar/)
  await page.goto(casa)
  await expect(page).toHaveURL(/\/entrar/)
}

async function signInDevice(
  page: Page,
  { identifier, password, slug }: Awaited<ReturnType<typeof configureCasa>>,
) {
  const installation = await page.request.post('/api/tv/entrar', {
    data: { identifier, password },
  })
  expect(installation.status()).toBe(200)
  const { deviceToken } = (await installation.json()) as {
    deviceToken: string
  }
  const headers = { authorization: 'Bearer ' + deviceToken }
  const profiles = () => page.request.get('/api/tv/perfis', { headers })
  expect((await profiles()).status()).toBe(200)
  const admin = await page.request.post('/api/casa/salvar', {
    headers: { ...headers, origin: new URL(page.url()).origin },
    form: { casa: slug, identificador: identifier, senha: password },
  })
  expect(admin.status()).toBe(403)
  return profiles
}

async function openCasaLogin(page: Page, info: TestInfo, identifier: string) {
  await page.goto('/entrar')
  await page.getByRole('link', { name: 'Entrar com uma Casa' }).click()
  await snap(page, info, 'sign-in')
  const enter = async (value: string) => {
    await page.getByLabel('Identificador da Casa').fill(identifier)
    await page.getByLabel('Senha da Casa').fill(value)
    await page.getByRole('button', { name: 'Entrar na Casa' }).click()
  }
  await enter('outra senha da fixture')
  await expect(page.getByRole('alert')).toContainText('Confira o identificador')
  return enter
}

test(
  'a shared browser signs in without a personal Conta',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    test.setTimeout(90000)
    const setup = await configureCasa(page, info)
    const { slug, identifier, password } = setup
    const profiles = await signInDevice(page, setup)
    const enter = await openCasaLogin(page, info, identifier)
    await enter(password)
    await expect(
      page.getByRole('heading', { name: 'Quem está assistindo?' }),
    ).toBeVisible()
    await snap(page, info, 'profiles')
    await page.getByRole('link', { name: 'Iara', exact: true }).click()
    await expect(
      page.getByRole('heading', { name: 'Prateleiras de Iara' }),
    ).toBeVisible()
    await expect(page.getByRole('listitem').first()).toBeVisible()
    await snap(page, info, 'shelves')
    await page.goBack()
    await expect(
      page.getByRole('heading', { name: 'Quem está assistindo?' }),
    ).toBeVisible()
    await checkGroupSelection(page, info)
    for (const selection of ['vera', 'bruno,vera', 'bruno,bruno']) {
      await page.goto('/perfis?pessoa=' + selection)
      await expect(
        page.getByRole('heading', { name: 'Quem está assistindo?' }),
      ).toBeVisible()
    }
    await expectManagementDenied(page, setup)
    await page.goto('/perfis')
    const shared = await context.cookies()
    await page.getByRole('button', { name: 'Sair da Casa' }).click()
    await expect(page).toHaveURL(/\/entrar$/)
    await context.addCookies(shared)
    await page.goto('/perfis?pessoa=iara')
    await expect(
      page.getByRole('button', { name: 'Entrar na Casa' }),
    ).toBeVisible()
    await enter(password)
    await expect(
      page.getByRole('link', { name: 'Iara', exact: true }),
    ).toBeVisible()
    await engineRun((engine) =>
      engine.run(setHouseholdLogin(slug, identifier, 'outra senha da Casa'), {
        owner: 'bruno',
      }),
    )
    expect((await profiles()).status()).toBe(401)
    await page.goto('/perfis?pessoa=iara')
    await expect(
      page.getByRole('button', { name: 'Entrar na Casa' }),
    ).toBeVisible()
  },
)
