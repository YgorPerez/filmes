// The film page (#472), over the build and on the fixture copy: an id out
// of the Catálogo is the film's 404; Bruno rates a film from its page (#473) and
// sees the Nota there and on Meu gosto → Notas. "Amigos que viram" (#600):
// a Dona follows another, who marked a public watch of the film,
// sees it on the film's page and goes to her Nota of the film from
// there. Opened from a Cartaz, the way back names the Sessão (#1087).
// Logged out (#1175), the page shows the Catálogo's part, `noindex`, with
// the share link; an action leads to Entrar and back.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { recommendSession } from '@filmes/engine'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  youTab,
  reactHydrated,
  snap,
  test,
  writeWatch,
  pastSignUpStep,
} from './support'

/** The two Donas of the project: who follows, and whom. */
const donasOf = (project: string) =>
  project === 'desktop'
    ? [
        { name: 'Telma', slug: 'telma', email: 'telma@example.org' },
        { name: 'Úrsula', slug: 'ursula', email: 'ursula@example.org' },
      ]
    : [
        { name: 'Valéria', slug: 'valeria', email: 'valeria@example.org' },
        { name: 'Wilma', slug: 'wilma', email: 'wilma@example.org' },
      ]

const FILM = 'tt9000102'
const WRITEUP = 'Vi duas vezes e ainda penso no final.'

test('opened from a Cartaz, the way back is the Sessão, and his Nota shows once', async ({
  page,
}, info) => {
  // Only read: a Sessão of Bruno alone, another test's too (#547), serves.
  const { session } = await engineRun((engine) =>
    engine.run(recommendSession({ attendees: ['bruno'] }), {
      owner: 'bruno',
    }),
  )
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session.id}`)
  await expect(page).toHaveTitle(/^Sessão de .+ · Finder$/)
  const film = page.locator('article a[href^="/filme/"]').first()
  // A tap before the Cartaz hydrates can be lost (#984).
  await reactHydrated(film)
  // The title opens the film sheet (#1533), and its "Abrir página" the
  // film's page.
  await film.click()
  await page
    .getByRole('dialog', { name: 'Filme' })
    .getByRole('link', { name: 'Abrir página' })
    .click()
  await expect(page).toHaveURL(/\/filme\/tt/)

  const back = page.locator('a[data-back]')
  await expect(back).toHaveText(/^Sessão de /)
  await expect(back).toHaveAttribute('href', `/sessoes/${session.id}`)
  await snap(page, info, 'filme-do-cartaz')
  await back.click()
  await expect(page).toHaveURL(new RegExp(`/sessoes/${session.id}$`))
})

test('an id out of the Catálogo is a 404 in Portuguese', async ({ page }) => {
  await loginAsBruno(page)
  const response = await page.goto('/filme/tt0000000')

  expect(response?.status()).toBe(404)
  await expect(
    page.getByRole('heading', { name: 'Não achamos este filme' }),
  ).toBeVisible()
})

test('Bruno wants a film from its page, rates it under Vi, and Meu gosto → Notas has it', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  // Porão Escuro: a film Bruno never saw.
  await page.goto('/filme/tt9001801')

  const you = page.getByRole('region', { name: 'Você e este filme' })
  const vi = you.getByRole('button', { name: 'Vi', exact: true })
  await reactHydrated(vi)
  await expect(vi).toHaveAttribute('aria-pressed', 'false')
  await vi.click()
  await expect(you.getByRole('button', { name: 'Já vi' })).toBeVisible()
  await vi.click()
  await expect(vi).toHaveAttribute('aria-expanded', 'false')
  await page.reload()
  await expect(vi).toHaveAttribute('aria-pressed', 'false')
  await reactHydrated(vi)
  await you.getByRole('button', { name: 'Quero ver' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Na sua lista para ver.' }),
  ).toBeVisible()
  await expect(you.getByRole('button', { name: 'Quero ver' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  const similar = you.getByRole('link', {
    name: 'Nova Sessão parecida com este',
  })
  await expect(similar).toBeHidden()
  await you.getByRole('button', { name: 'Mais', exact: true }).click()
  await expect(similar).toBeVisible()

  const actions = page.getByRole('region', {
    name: 'O que fazer com este filme',
  })
  await vi.click()
  await actions.getByRole('button', { name: 'Nota 7', exact: true }).click()

  await expect(
    page.getByRole('status').filter({ hasText: 'Nota salva.' }),
  ).toBeVisible()
  await expect(
    you.getByRole('button', { name: /Vi .*Nota 7\/10/ }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/Sua nota: 7 de 10/)).toBeVisible()
  await expect(
    actions.getByRole('button', { name: 'Nota 7', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await snap(page, info, 'filme-com-nota')

  await page.goto('/meu-gosto/notas?buscar=Porão Escuro')
  await expect(page.getByText('sua nota 7 de 10')).toBeVisible()
})

test('Não vi: Vi taps off a seen film, and Desfazer brings it back', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  // A Volta do Mar: a film Bruno never saw.
  await page.goto('/filme/tt9000403')
  const you = page.getByRole('region', { name: 'Você e este filme' })
  const actions = page.getByRole('region', {
    name: 'O que fazer com este filme',
  })
  const vi = you.getByRole('button', { name: /^Vi/ })
  await reactHydrated(vi)
  await vi.click()
  await actions.getByRole('button', { name: 'Nota 6', exact: true }).click()
  await expect(vi).toHaveAttribute('aria-pressed', 'true')
  // After a Nota, "Quer dizer por quê?" opens in a sheet (#1542).
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await snap(page, info, 'filme-visto')

  await vi.click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Não vi:' }),
  ).toBeVisible()
  await expect(vi).toHaveAttribute('aria-pressed', 'false')
  await snap(page, info, 'filme-nao-vi')
  await page.getByRole('button', { name: 'Desfazer' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Desfeito' }),
  ).toBeVisible()
  await expect(
    you.getByRole('button', { name: /Vi .*Nota 6\/10/ }),
  ).toHaveAttribute('aria-pressed', 'true')
})

test('Não vi: Desfazer goes when the server’s hold does, not 10 seconds after the page', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.clock.install()
  // The server's hold ran out 2 seconds into its 10: the redirect says when.
  const until = (await page.evaluate(() => Date.now())) + 2_000
  await page.goto(`/filme/tt9000403?feito=nao-vi&ate=${until}`)
  const undo = page.getByRole('button', { name: 'Desfazer' })
  await reactHydrated(undo)
  await expect(undo).toBeVisible()

  await page.clock.fastForward(2_500)

  await expect(undo).toBeHidden()
})

test('Não vi: a Já visto from an import stays, and the page names it', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  // O Farol de Areia: Bruno's Letterboxd rated it.
  await page.goto('/filme/tt9000101')
  const vi = page
    .getByRole('region', { name: 'Você e este filme' })
    .getByRole('button', { name: /^Vi/ })
  await reactHydrated(vi)
  await expect(vi).toHaveAttribute('aria-expanded', 'false')
  await vi.click()
  await expect(page.getByText(/Você viu por Letterboxd do Bruno/)).toBeVisible()
  await expect(vi).toHaveAttribute('aria-pressed', 'true')
  await snap(page, info, 'filme-visto-fora')
})

test('she sees whom she follows on the film and logs that she saw it', async ({
  page,
  browser,
}, info) => {
  const [reader, writer] = donasOf(info.project.name)
  if (!reader || !writer) throw new Error('no Donas')
  for (const dona of [reader, writer]) await addOwner(dona.name, dona.email)
  // The writer's first login makes her Conta, and so her Perfil.
  const other = await browser.newContext()
  try {
    await loginAs(await other.newPage(), writer.email)
  } finally {
    await other.close()
  }
  // Her public watch, once: a retry finds it there.
  await writeWatch(writer.slug, { film: FILM, rating: 8, text: WRITEUP })
  await loginAs(page, reader.email)
  await page.goto(`/u/${writer.slug}`)
  const follow = page.getByRole('button', { name: 'Seguir', exact: true })
  if (await follow.isVisible()) await follow.click()
  await expect(page.getByText(`Você segue ${writer.name}.`)).toBeVisible()

  await page.goto(`/filme/${FILM}`)
  const friends = page.getByRole('region', { name: 'Amigos que viram' })
  await expect(
    friends.getByRole('link', { name: `${writer.name} viu` }),
  ).toHaveAttribute('href', new RegExp(`^/u/${writer.slug}/historico/[^/]+$`))
  await expect(friends.getByText(WRITEUP)).toBeVisible()
  await expect(friends.getByLabel('nota 8 de 10')).toBeVisible()
  await snap(page, info, 'filme-amigos')

  const vi = page.getByRole('button', { name: 'Vi', exact: true })
  await reactHydrated(vi)
  await vi.click()
  await page.getByText('Registrar no diário', { exact: true }).click()
  const diary = page.getByRole('form', {
    name: 'Quando você viu e o que achou',
  })
  await expect(diary).toHaveAttribute('action', `/filme/${FILM}/acao`)
  await diary.getByLabel('O que achou').fill('Uma tarde no cinema.')
  await diary.getByRole('button', { name: 'Salvar' }).click()
  await expect(vi).toHaveAttribute('aria-pressed', 'true')
  await page.goto('/historico')
  const entry = page
    .getByRole('list', { name: 'Histórico' })
    .getByRole('listitem')
  await expect(entry).toHaveCount(1)
  await expect(entry.locator(`a[href="/filme/${FILM}"]`).first()).toBeVisible()
  await expect(entry).toContainText('Uma tarde no cinema.')
})

// #1039: what she does in the Galeria's sheet is on the page "Abrir
// página" opens, though that page was read ahead while the sheet was up,
// and its way back says Explorar, the Galeria (#1478), and goes there.
test('an action in the Galeria sheet shows on the page it opens, which goes back to Explorar', async ({
  page,
}, info) => {
  const project = info.project.name
  const email = `folha-${project}@example.org`
  await addOwner(`Folha ${project}`, email)
  await loginAs(page, email)
  await page.goto('/explorar')
  await page
    .getByRole('link', { name: 'Pequenos Milagres (2019)' })
    .first()
    .click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('link', { name: 'Abrir página' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Quero ver' }).click()
  await expect(sheet.getByRole('status')).toHaveText('Na sua lista para ver.')
  await sheet.getByRole('link', { name: 'Abrir página' }).click()

  await expect(page).toHaveURL(/\/filme\/tt9000601$/)
  const you = page.getByRole('region', { name: 'Você e este filme' })
  await expect(you.getByRole('button', { name: 'Quero ver' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await snap(page, info, 'filme-depois-da-folha')

  const back = page.locator('a[data-back]')
  await expect(back).toHaveText('Explorar')
  await back.click()
  await expect(page).toHaveURL(/\/explorar$/)
})

test('a visitor reads the Catálogo’s part, and an action leads to Entrar and back', async ({
  page,
}, info) => {
  const response = await page.goto('/filme/tt9000101')
  expect(response?.status()).toBe(200)
  expect(response?.headers()['x-robots-tag']).toBe('noindex')

  await expect(
    page.getByRole('heading', { level: 1, name: 'O Farol de Areia' }),
  ).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(
    0,
  )
  // Bruno rated it: nothing of his, nor of anyone's, is on the page.
  const html = await page.content()
  expect(html).toContain('<meta name="robots" content="noindex"')
  expect(html).not.toMatch(/bruno/i)
  await expect(page.getByText(/Sua nota|Nota prevista/)).toHaveCount(0)
  await expect(
    page.getByRole('navigation', { name: 'Nesta página' }),
  ).toHaveCount(0)
  await expect(page.locator('#ficha')).toBeVisible()
  // The button is the hydrated page's; before it, the field with the link.
  await expect(page.getByRole('button', { name: 'Compartilhar' })).toBeVisible()
  await snap(page, info, 'filme-visitante')

  await page
    .getByRole('region', { name: 'Você e este filme' })
    .getByRole('link', { name: 'Vi', exact: true })
    .click()
  await expect(page).toHaveURL(/\/entrar\?voltar=%2Ffilme%2Ftt9000101$/)
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await pastSignUpStep(page)
  await expect(page).toHaveURL(/\/filme\/tt9000101$/)
  await expect(
    page.getByRole('button', { name: /Vi .*Nota 10\/10/ }),
  ).toBeVisible()
  await expect(page.locator('#por-que')).toBeVisible()
})

test('without JavaScript, a visitor has the link in a field and the shortcuts', async ({
  browser,
  page,
}, info) => {
  const context = await browser.newContext({
    viewport: page.viewportSize(),
    isMobile: info.project.name === 'mobile',
    javaScriptEnabled: false,
  })
  const plain = await context.newPage()
  try {
    await plain.goto('/serie/tt9050701')
    await expect(plain.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(
      plain.getByRole('textbox', { name: 'Link desta página, para copiar' }),
    ).toHaveValue(/^http.+\/serie\/tt9050701$/)
    await expect(
      plain.getByRole('region', { name: 'Você e esta série' }),
    ).toBeVisible()
  } finally {
    await context.close()
  }
})

test('a saved offline rating synchronizes on reconnect and survives reload', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one writer')
  await addOwner('Nadia', 'nadia@example.org')
  await loginAs(page, 'nadia@example.org')
  await page.goto('/filme/tt9000403')
  const vi = page.getByRole('button', { name: 'Vi', exact: true })
  await reactHydrated(vi)
  await vi.click()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Nota 8', exact: true }).click()
  const retry = page.getByRole('button', { name: 'Enviar alteração' })
  await expect(retry).toBeVisible()
  await snap(page, info, 'nota-pendente')
  await context.setOffline(false)
  await expect(page.getByText('Alterações sincronizadas.')).toBeVisible()
  await page.reload()
  await expect(page.getByText(/Sua nota: 8 de 10/)).toBeVisible()
  await expect(retry).toHaveCount(0)
})

test('logout lets her cancel or discard a pending watch', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one writer')
  await addOwner('Lucia', 'lucia@example.org')
  await loginAs(page, 'lucia@example.org')
  await page.goto('/filme/tt9000403')
  const vi = page.getByRole('button', { name: 'Vi', exact: true })
  await reactHydrated(vi)
  await vi.click()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Já vi', exact: true }).click()
  const pending = page.getByRole('complementary', {
    name: 'Alterações pendentes',
  })
  await expect(pending).toBeVisible()
  // Navigation works again, while the edit endpoint remains unavailable.
  await page.route('**/*', (route) =>
    route.request().method() === 'POST' &&
    !route.request().isNavigationRequest()
      ? route.abort()
      : route.continue(),
  )
  await context.setOffline(false)
  const you = await youTab(page)
  const leave = you.getByRole('button', { name: 'Sair', exact: true })
  await leave.click()
  await expect(
    pending.getByRole('button', { name: 'Enviar e sair' }),
  ).toBeVisible()
  await expect(pending).toContainText('conecte-se à internet')
  await snap(page, info, 'sair-pendente')
  await context.setOffline(true)
  page.once('dialog', (dialog) => dialog.accept())
  await pending.getByRole('button', { name: 'Enviar e sair' }).click()
  await expect(pending.getByText('Cancelar')).toBeEnabled()
  await context.setOffline(false)
  await pending.getByText('Cancelar').click()
  await expect(pending).toBeVisible()
  await leave.click()
  page.once('dialog', (dialog) => dialog.dismiss())
  await pending.getByText('Descartar e sair').click()
  await expect(
    pending.getByRole('button', { name: 'Enviar e sair' }),
  ).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await pending.getByText('Descartar e sair').click()
  await page.unroute('**/*')
  await expect(page).toHaveURL(/\/entrar$/)
  await loginAs(page, 'lucia@example.org')
  await expect(pending).toHaveCount(0)
})
