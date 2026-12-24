// The Casa pages (#487) over the build, on the fixture copy. The two
// projects run at once on the same copy, so each one makes a Casa of its
// own, named by the project. The phone runs at 360px, the narrowest the
// pages are made for. `E2E_SCREENSHOTS=<folder>` saves a capture of each
// screen there.

import {
  householdDeeplKey,
  listSessions,
  nameDevice,
  openDevice,
  pairTv,
  setHouseholdOpenSubtitles,
  tvDebrid,
} from '@filmes/engine'
import type { Page } from '@playwright/test'
import {
  ageLogin,
  callPresente,
  engineRun,
  letPlay,
  expect,
  loginAs,
  loginAsBruno,
  newCasa,
  notice,
  openTechnical,
  openVia,
  reactHydrated,
  recommendNew,
  snap,
  tab,
  test,
  unfold,
  pastSignUpStep,
  velvets,
} from './support'

const heading = (page: Page) => page.getByRole('heading', { level: 1 })

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'mobile')
    await page.setViewportSize({ width: 360, height: 780 })
})

test('a Dono creates a Casa with two Pessoas, renames it, takes one out and deletes it', async ({
  page,
}, info) => {
  const name = `Casa ${info.project.name}`
  await loginAsBruno(page)
  // The Casas are under Você (#987).
  await openVia(page, 'Você', 'Casa')
  await expect(page).toHaveURL(/\/casas$/)
  await expect(tab(page, 'Você')).toHaveAttribute('aria-current', 'page')
  await snap(page, info, 'casas')

  await page.getByRole('link', { name: 'Nova Casa' }).click()
  await page.getByRole('textbox', { name: /Nome da Casa/ }).fill(name)
  await callPresente(page, 'Iara')
  await callPresente(page, 'Quim')
  await snap(page, info, 'casa-nova')
  await page.getByRole('button', { name: 'Criar Casa' }).click()

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  await expect(notice(page)).toHaveText('Casa criada.')
  const members = page.getByRole('region', { name: 'Quem está' })
  await expect(members.getByRole('listitem')).toHaveCount(3)
  await snap(page, info, 'casa')

  // Renomear and Excluir wait in the ⋯ by the name (#1461).
  const menu = page.getByLabel('Renomear ou excluir a Casa')
  await menu.click()
  await page.getByText('Renomear', { exact: true }).click()
  await page.getByRole('textbox', { name: 'Nome da Casa' }).fill(`${name} 2`)
  await page.getByRole('button', { name: 'Salvar nome' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${name} 2`)

  // Editing is one tap away (#2988); the row's × asks, and its confirmation
  // removes (#1428).
  await unfold(members)
  await members
    .getByRole('listitem')
    .filter({ hasText: 'Quim' })
    .locator('summary')
    .click()
  await page.getByRole('button', { name: 'Tirar Quim da Casa' }).click()
  await expect(notice(page)).toHaveText('Pessoa tirada da Casa.')
  await expect(members.getByRole('listitem')).toHaveCount(2)
  await expect(members.getByRole('list')).not.toContainText('Quim')

  await menu.click()
  await page.getByText('Excluir Casa', { exact: true }).click()
  await page.getByRole('button', { name: `Excluir “${name} 2” de vez` }).click()
  await expect(page).toHaveURL(/\/casas\?feito=excluida$/)
  await expect(notice(page)).toContainText('Casa excluída')
  await expect(page.getByRole('link', { name: new RegExp(name) })).toHaveCount(
    0,
  )
})

// A login of more than five minutes ago (#3203): the Casa's changes go
// through, and only its end asks for Google again.
test(
  'an older login changes the Casa at once and asks for Google only to delete it',
  { tag: '@layout' },
  async ({ page }, info) => {
    const name = `Antiga ${info.project.name}${info.retry > 0 ? ` ${info.retry}` : ''}`
    await newCasa(page, name)
    await ageLogin(page)

    const menu = page.getByLabel('Renomear ou excluir a Casa')
    await menu.click()
    await page.getByText('Renomear', { exact: true }).click()
    await page.getByRole('textbox', { name: 'Nome da Casa' }).fill(`${name} 2`)
    await page.getByRole('button', { name: 'Salvar nome' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      `${name} 2`,
    )
    await page.reload()
    await reactHydrated(menu)

    await menu.click()
    await page.getByText('Excluir Casa', { exact: true }).click()
    await page
      .getByRole('button', { name: `Excluir “${name} 2” de vez` })
      .click()
    const title = page.getByRole('heading', { level: 1 })
    const google = page.getByRole('button', { name: 'Confirmar com o Google' })
    await expect(page).toHaveURL(/\/confirmar$/)
    await expect(title).toHaveText(`Excluir “${name} 2”?`)
    await snap(page, info, 'confirmar')
    // No other site draws it in a frame.
    const headers = (await page.request.get('/confirmar')).headers()
    expect(headers['x-frame-options']).toBe('DENY')
    expect(headers['content-security-policy']).toBe("frame-ancestors 'none'")
    expect(headers['cache-control']).toContain('no-store')

    // Another Conta on Google: nothing changes, and it still waits.
    await google.click()
    await page.getByLabel('E-mail').fill('vera@example.org')
    await page.getByRole('button', { name: 'Continuar' }).click()
    await expect(page.getByRole('alert')).toContainText('Nada foi alterado')
    await snap(page, info, 'confirmar-outra-conta')

    await google.click()
    await page.getByLabel('E-mail').fill('bruno@example.org')
    await page.getByRole('button', { name: 'Continuar' }).click()
    await expect(page).toHaveURL(/\/casas\?feito=excluida$/)
    await expect(notice(page)).toContainText('Casa excluída')
    await page.reload()
    await expect(
      page.getByRole('link', { name: new RegExp(name) }),
    ).toHaveCount(0)
    await page.goto('/confirmar')
    await expect(title).toHaveText('Este pedido não vale mais')
    await snap(page, info, 'confirmar-terminado')
  },
)

test('a Dono who is not in a Casa gets the lost page for it', async ({
  page,
}, info) => {
  await loginAs(page, 'vera@example.org')
  const response = await page.goto('/casas/casa-do-bruno')
  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Não achamos esta Casa',
  )
  await expect(page.getByRole('link', { name: 'Ver as Casas' })).toBeVisible()
  await snap(page, info, 'casa-perdida')
})

test('a Casa keeps its debrid key write-only and lets a Dono replace or remove it', async ({
  page,
}, info) => {
  const slug = await newCasa(
    page,
    `Debrid ${info.project.name}${info.retry > 0 ? ` ${info.retry}` : ''}`,
    [],
  )
  await openTechnical(page)
  await expect(page.getByText('Quem pode mudar: você.')).toBeVisible()
  await expect(page.getByLabel('Chave do serviço')).toHaveCount(0)
  await snap(page, info, 'casa-tecnicos-desligados')
  await page.getByRole('link', { name: 'Adicionar Real-Debrid' }).click()
  await expect(heading(page)).toHaveText('Real-Debrid')
  const section = page.getByRole('main')
  await reactHydrated(section.getByLabel('Chave do serviço'))
  await section
    .getByRole('combobox', { name: 'Serviço' })
    .selectOption('torbox')
  await section.getByLabel('Chave do serviço').fill('fake-tv-debrid-token')
  await section.getByRole('button', { name: 'Salvar serviço e chave' }).click()
  await expect(notice(page)).toHaveText('Serviço de debrid salvo.')
  await expect(heading(page)).toHaveText('TorBox')
  await expect(section).toContainText('TorBox configurado em')
  // TorBox took the key on save, and its badge fills in after the page (#2134).
  await expect(section.locator('[data-service-status]')).toHaveText(
    'TorBox ativo: conta casa-e2e, premium até 20 fev 2027.',
  )
  await expect(section).not.toContainText('fake-tv-debrid-token')
  await snap(page, info, 'casa-debrid-configurado')
  // Opened again, the form waits to be asked for, picks the saved service,
  // and its link follows.
  await page.reload()
  await expect(section.getByLabel('Chave do serviço')).toBeHidden()
  await section.getByText('Trocar serviço ou chave').click()
  await expect(section.getByLabel('Chave do serviço')).toHaveValue('')
  await expect(section.getByRole('combobox', { name: 'Serviço' })).toHaveValue(
    'torbox',
  )
  await expect(
    section.getByRole('link', { name: 'Pegar a chave no TorBox' }),
  ).toBeVisible()

  // Only a TV paired with the Casa gets the key back, once the Casa plays.
  letPlay(slug)
  const tv = await engineRun((engine) =>
    engine.run(pairTv(slug), { owner: 'bruno' }),
  )
  const credential = await engineRun(
    (engine) => engine.run(tvDebrid(tv.deviceToken)),
    { FILMES_DEBRID_CHAVE: 'e2e-debrid-encryption-key' },
  )
  expect(credential).toEqual({
    debrid: { service: 'torbox', key: 'fake-tv-debrid-token' },
  })

  await section.getByRole('button', { name: 'Remover chave' }).click()
  await expect(notice(page)).toHaveText('Chave do serviço removida.')
  // Removed, it is a line of the list again.
  await expect(heading(page)).toHaveText('Ajustes técnicos')
  await page.getByRole('link', { name: 'Adicionar Real-Debrid' }).click()
  await reactHydrated(section.getByLabel('Chave do serviço'))
  await section.getByLabel('Chave do serviço').fill('fixture-token')
  await section.getByRole('button', { name: 'Salvar serviço e chave' }).click()
  await expect(section).toContainText('Falta verificar')
  await snap(page, info, 'casa-debrid-verificar', section)
  // A check inside its page, never the Casa's velvet (#2731).
  await expect(
    section.getByRole('button', {
      name: 'Verificar chave e ativar o Real-Debrid',
    }),
  ).not.toHaveClass(/\bbg-brand\b/)
  expect(await velvets(page).count()).toBeLessThanOrEqual(1)
  await page.route('**/api/tv/verificar', (route) =>
    route.fulfill({ json: { status: 'valid' } }),
  )
  await section
    .getByRole('button', { name: 'Verificar chave e ativar o Real-Debrid' })
    .click()
  await expect(section).toContainText('Conta Premium confirmada')
  await expect(section).not.toContainText('fixture-token')
  await expect(
    section.getByRole('button', { name: 'Desativar o Real-Debrid' }),
  ).toBeVisible()
  await snap(page, info, 'real-debrid', section)
})

test('a Casa’s Padrões fill Nova Sessão, and the Session opens from the Casa', async ({
  page,
}, info) => {
  // Each project its own Casa and Presente: they run at once on one copy.
  // A retry runs on the same copy, where the first attempt's Casa stays.
  const name = `Padrões ${info.project.name}${info.retry > 0 ? ` ${info.retry}` : ''}`
  const other = info.project.name === 'desktop' ? 'Iara' : 'Teo'
  const slug = await newCasa(page, name, [other])

  const defaults = page.getByRole('region', { name: 'Padrões' })
  await expect(defaults).toContainText('Sem padrões')
  await defaults.getByText('Mudar os padrões', { exact: true }).click()
  // One row of three-state chips (#1040): a tap starts the Session with it.
  const leve = defaults
    .getByRole('group', { name: 'Clima' })
    .getByRole('button', { name: /^leve/ })
  await leve.click()
  await expect(leve).toHaveAttribute('data-state', 'include')
  await defaults.getByRole('checkbox', { name: 'Nada triste' }).check()
  await defaults.getByLabel('Duração máxima', { exact: false }).fill('100')
  await snap(page, info, 'casa-padroes-form')
  await defaults.getByRole('button', { name: 'Salvar padrões' }).click()
  await expect(defaults.getByRole('status')).toHaveText('Padrões salvos.')
  await expect(defaults).toContainText('leve · até 1h40 · nada triste')
  await snap(page, info, 'casa-padroes')

  await page.goto('/sessoes/nova')
  await reactHydrated(page.getByRole('form', { name: 'O que assistir?' }))
  // The Casa is at the top of "Quem vai assistir?" (#1156).
  const casa = page
    .getByRole('region', { name: 'Quem vai assistir?' })
    .getByRole('group', { name: 'Casa' })
  // The chip fills the form in the browser (#1578): no post of the form,
  // and the address stays.
  const posts: string[] = []
  page.on('request', (request) => {
    if (
      request.isNavigationRequest() ||
      (request.method() === 'POST' &&
        request.postData()?.includes('recomendar'))
    )
      posts.push(request.url())
  })
  await casa.getByRole('button', { name }).click()
  // A Casa fills the form and stays on Quem (#1504), saying so.
  await expect(
    page.getByRole('heading', { name: 'Quem vai assistir?' }),
  ).toBeVisible()
  await expect(
    page.getByText(`${name} preencheu o pedido.`, { exact: false }),
  ).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: 'Quem vai assistir?' })
      .getByText(`Começando da ${name} · leve · até 1h40`, { exact: false }),
  ).toBeVisible()
  await expect(page.getByRole('checkbox', { name: other })).toBeChecked()
  await expect(
    // The Clima puxa: the step's hidden box (#1580).
    page.locator('#pedir-clima input[name="climas"][value="leve"]'),
  ).toBeChecked()
  await expect(
    page.getByRole('checkbox', { name: 'Nada triste', includeHidden: true }),
  ).toBeChecked()
  await expect(page.getByLabel('Duração máxima', { exact: false })).toHaveValue(
    '1h40',
  )
  await expect(casa.getByRole('button', { name })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page).toHaveURL(/\/sessoes\/nova$/)
  expect(posts).toEqual([])
  await snap(page, info, 'sessoes-nova-casa')

  await recommendNew(page)
  await expect(page).toHaveURL(/\/sessoes\/[^/?]+\?feito=aberta/)
  const id = decodeURIComponent(
    new URL(page.url()).pathname.split('/').at(-1) ?? '',
  )
  const opened = (
    await engineRun((engine) => engine.run(listSessions))
  ).sessions.find((s) => s.id === id)
  expect(opened?.attendees).toEqual(['bruno', other.toLowerCase()])
  expect(opened?.household?.household).toBe(slug)
  expect(opened?.moods).toEqual(['leve'])

  await page.goto('/sessoes')
  await expect(
    page.getByRole('listitem').filter({ hasText: name }),
  ).toHaveCount(1)
  await snap(page, info, 'sessoes-casa')
})

test('a Casa with no Sessão says why and opens Nova Sessão from the Casa', async ({
  page,
}, info) => {
  // A Session of the same people opened without the Casa is not one of
  // hers (#492): the empty section says so and leads to one (#973).
  const name = `Vazia ${info.project.name}${info.retry > 0 ? ` ${info.retry}` : ''}`
  const other = info.project.name === 'desktop' ? 'Iara' : 'Teo'
  const slug = await newCasa(page, name, [other])
  const history = page.getByRole('region', { name: 'Sessões da Casa' })
  await expect(history).toContainText(
    'só aparece aqui se você marcar a Casa em “O que assistir?”',
  )
  await snap(page, info, 'casa-sem-sessoes')
  await history.getByRole('link', { name: 'O que assistir?' }).click()
  await expect(page).toHaveURL(new RegExp(`/sessoes/nova\\?casa=${slug}$`))
  // Filled from the Casa, the page opens on the summary (#1480).
  await expect(
    page.getByRole('checkbox', { name: other, includeHidden: true }),
  ).toBeChecked()
  await expect(
    page
      .getByRole('group', { name: 'Casa', includeHidden: true })
      .getByRole('button', { name, includeHidden: true }),
  ).toHaveAttribute('aria-pressed', 'true')
})

test('a Dono marks two of the Casa’s Serviços and sees them saved', async ({
  page,
}, info) => {
  const name = `Serviços ${info.project.name}`
  await newCasa(page, name)

  const services = page.getByRole('region', { name: 'Serviços' })
  await unfold(services)
  await services.getByRole('checkbox', { name: 'Netflix' }).check()
  await services.getByRole('searchbox', { name: /Outro serviço/ }).fill('look')
  await services.getByRole('checkbox', { name: 'Looke' }).check()
  await snap(page, info, 'casa-servicos')
  await services.getByRole('button', { name: 'Salvar serviços' }).click()
  await expect(notice(page)).toHaveText('Serviços salvos.')

  await page.reload()
  // Its logos and names are the page's; the form is one tap away.
  await expect(services.getByRole('listitem')).toHaveText([/Netflix/, /Looke/])
  await unfold(services)
  await expect(
    services.getByRole('checkbox', { name: 'Netflix' }),
  ).toBeChecked()
  await expect(services.getByRole('checkbox', { name: 'Looke' })).toBeChecked()
  await expect(
    services.getByRole('checkbox', { name: 'Max' }),
  ).not.toBeChecked()
  await snap(page, info, 'casa-servicos-gravados')
})

test('the TV QR survives Google login and the Casa can disconnect the TV', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', 'One grant on the shared Casa')
  const start = await page.request.post('/api/tv/codigo')
  expect(start.status()).toBe(200)
  const { code, url, pollToken } = (await start.json()) as {
    code: string
    url: string
    pollToken: string
  }
  await page.goto(url)
  await expect(page).toHaveURL(new RegExp('/entrar.*' + code))
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await pastSignUpStep(page)
  await expect(page.getByLabel('Código da TV')).toHaveValue(code)
  await expect(
    page.getByRole('checkbox', { name: 'É uma Android TV ou Fire TV Stick' }),
  ).toBeChecked()
  await page
    .getByRole('combobox', { name: 'Casa' })
    .selectOption('casa-do-bruno')
  await snap(page, info, 'tv')
  await page.getByRole('button', { name: 'Conectar TV' }).click()
  await expect(notice(page)).toHaveText('TV conectada.')
  const grant = await page.request.post('/api/tv/token', {
    headers: { Authorization: 'Bearer ' + pollToken },
  })
  expect(grant.status()).toBe(200)
  const { deviceToken } = (await grant.json()) as { deviceToken: string }
  const profiles = () =>
    page.request.get('/api/tv/perfis', {
      headers: { Authorization: 'Bearer ' + deviceToken },
    })
  expect((await profiles()).status()).toBe(200)
  await snap(page, info, 'tv-connected')
  await page
    .getByRole('region', { name: 'Aparelhos' })
    .getByRole('link', { name: /^Aparelho/ })
    .click()
  await page.getByRole('button', { name: 'Desconectar', exact: true }).click()
  await expect(notice(page)).toHaveText('Aparelho desconectado.')
  expect((await profiles()).status()).toBe(401)
})

test(
  'the manual TV code fits on the phone and an unknown code can be corrected',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/tv')
    const code = page.getByLabel('Código da TV')
    await reactHydrated(code)
    await code.fill('00000000')
    await page
      .getByRole('combobox', { name: 'Casa' })
      .selectOption('casa-do-bruno')
    expect(
      await code.evaluate((input) => input.clientWidth >= input.scrollWidth),
    ).toBe(true)
    await snap(page, info, 'manual-tv')
    await page.getByRole('button', { name: 'Conectar TV' }).click()
    await expect(page.getByRole('alert')).toContainText(
      'O código não vale mais',
    )
  },
)

test('a Casa keeps its DeepL key write-only and lets a Dono remove it (#1944)', async ({
  page,
}, info) => {
  const slug = await newCasa(
    page,
    `DeepL ${info.project.name}${info.retry > 0 ? ` ${info.retry}` : ''}`,
    [],
  )
  await openTechnical(page)
  await page.getByRole('link', { name: 'Adicionar DeepL' }).click()
  const section = page.getByRole('main')
  const key = section.getByLabel('Chave do DeepL (API Free)')
  await reactHydrated(key)
  await key.fill('wrong-key:fx')
  await section.getByRole('button', { name: 'Salvar chave do DeepL' }).click()
  // A key DeepL refuses is not kept (#2133), and its form stays, with why.
  await expect(page.getByRole('alert')).toContainText(
    'O DeepL recusou essa chave.',
  )
  await expect(heading(page)).toHaveText('DeepL')
  await expect(section).not.toContainText('Chave do DeepL salva em')
  await snap(page, info, 'casa-deepl-recusado')
  await key.fill('fake-e2e-deepl-key:fx')
  await section.getByRole('button', { name: 'Salvar chave do DeepL' }).click()
  await expect(notice(page)).toHaveText('Chave do DeepL salva.')
  await expect(section).toContainText('Chave do DeepL salva em')
  await expect(section.locator('[data-service-status]')).toHaveText(
    'Chave ativa: 1.234 de 500.000 caracteres usados neste mês.',
  )
  await expect(section).not.toContainText('fake-e2e-deepl-key')
  await expect(key).toBeHidden()
  await expect(key).toHaveValue('')
  await snap(page, info, 'casa-deepl-configurado')
  expect(
    await engineRun((engine) => engine.run(householdDeeplKey(slug)), {
      FILMES_DEBRID_CHAVE: 'e2e-debrid-encryption-key',
    }),
  ).toBe('fake-e2e-deepl-key:fx')

  await section.getByRole('button', { name: 'Remover chave do DeepL' }).click()
  await expect(notice(page)).toHaveText('Chave do DeepL removida.')
  await expect(
    page.getByRole('link', { name: 'Adicionar DeepL' }),
  ).toBeVisible()
})

test('a Dono links the Casa OpenSubtitles account and unlinks it; a login that cannot be checked is not kept', async ({
  page,
}, info) => {
  const slug = await newCasa(
    page,
    `Legendas ${info.project.name}${info.retry > 0 ? ` ${info.retry}` : ''}`,
    [],
  )
  await openTechnical(page)
  await page.getByRole('link', { name: 'Adicionar OpenSubtitles' }).click()
  const section = page.getByRole('main')
  const username = section.getByLabel('Usuário do OpenSubtitles')
  await reactHydrated(username)
  await username.fill('casa-e2e')
  await section.getByLabel('Senha').fill('fake-e2e-password')
  await section.getByRole('button', { name: 'Ligar conta' }).click()
  // The e2e server has no OpenSubtitles key, so the login cannot be checked:
  // the form stays, with why and the name she typed, never the password.
  await expect(page.getByRole('alert')).toContainText(
    'O OpenSubtitles não respondeu agora.',
  )
  await expect(username).toHaveValue('casa-e2e')
  await expect(section.getByLabel('Senha')).toHaveValue('')
  await expect(section).not.toContainText('ligada em')

  await engineRun(
    (engine) =>
      engine.run(
        setHouseholdOpenSubtitles({
          household: slug,
          username: 'casa-e2e',
          password: 'fake-e2e-password',
        }),
        { owner: 'bruno' },
      ),
    { FILMES_DEBRID_CHAVE: 'e2e-debrid-encryption-key' },
  )
  // The service's old address, on the list and on the Casa's first page.
  for (const old of ['?ajustes=tecnicos#opensubtitles', '#opensubtitles']) {
    await page.goto(`/casas/${slug}${old}`)
    await expect(page).toHaveURL(`/casas/${slug}?ajustes=opensubtitles`)
  }
  await expect(section).toContainText('Conta casa-e2e ligada em')
  await expect(section).not.toContainText('fake-e2e-password')
  // The live status fills in after the page opens (#2132); with no
  // OpenSubtitles key here, it is the badge of a service that did not answer.
  await expect(section.locator('[data-service-status]')).toHaveText(
    'Não deu para conferir agora: o serviço não respondeu.',
  )
  await snap(page, info, 'casa-opensubtitles-ligada')
  await section.getByRole('button', { name: 'Desligar conta' }).click()
  await expect(notice(page)).toHaveText('Conta do OpenSubtitles desligada.')
  await expect(
    page.getByRole('link', { name: 'Adicionar OpenSubtitles' }),
  ).toBeVisible()
})

test('Limpar lists the devices unused for 30 days, then disconnects those alone', async ({
  page,
}, info) => {
  const slug = await newCasa(
    page,
    `Limpar ${info.project.name}${info.retry > 0 ? ` ${info.retry}` : ''}`,
    [],
  )
  const pair = (name: string, day: string) =>
    engineRun(
      async (engine) => {
        const paired = await engine.run(pairTv(slug), { owner: 'bruno' })
        if (paired.exitCode !== 0) return paired
        const { deviceToken } = paired.output
        await engine.run(nameDevice(deviceToken, name))
        await engine.run(openDevice(deviceToken))
        return paired
      },
      { FILMES_HOJE: day },
    )
  await pair('Celular antigo', '2026-10-01')
  await pair('Celular novo', '2026-11-19')
  await openTechnical(page)
  const devices = page.getByRole('region', { name: 'Aparelhos' })
  await expect(devices.getByRole('link', { name: /^Celular/ })).toHaveCount(2)
  await devices.getByText('Limpar').click()
  await expect(devices.locator('details')).toContainText('Celular antigo')
  await expect(devices.locator('details')).not.toContainText('Celular novo')
  await snap(page, info, 'casa-limpar')
  await devices.getByRole('button', { name: 'Desconectar 1 aparelho' }).click()
  await expect(notice(page)).toHaveText('Aparelhos sem uso desconectados.')
  await expect(devices.getByRole('link', { name: /^Celular/ })).toHaveText(
    /Celular novo/,
  )
  await expect(devices.getByText('Limpar')).toHaveCount(0)
})

test('each service links to its own site, and the debrid link follows the service picked (#2131)', async ({
  page,
}, info) => {
  const slug = await newCasa(
    page,
    `Links ${info.project.name}${info.retry > 0 ? ` ${info.retry}` : ''}`,
    [],
  )
  const outside = async (name: string, href: string | RegExp) => {
    const link = page.getByRole('main').getByRole('link', { name })
    await expect(link).toHaveAttribute('href', href)
    await expect(link).toHaveAttribute('target', '_blank')
  }
  const open = (service: string) =>
    page.goto(`/casas/${slug}?ajustes=${service}`)
  await open('opensubtitles')
  await outside(
    'Criar conta no OpenSubtitles.com',
    /^https:\/\/www\.opensubtitles\.com\//,
  )
  await open('deepl')
  await outside('Criar conta no DeepL API Free', /^https:\/\/www\.deepl\.com\//)
  await outside('Ver sua chave no DeepL', /^https:\/\/www\.deepl\.com\//)
  await open('debrid')
  await outside(
    'Pegar a chave no Real-Debrid',
    'https://real-debrid.com/apitoken',
  )
  const service = page.getByRole('combobox', { name: 'Serviço' })
  await reactHydrated(service)
  await service.selectOption('torbox')
  await outside('Pegar a chave no TorBox', /^https:\/\/torbox\.app\//)
})
