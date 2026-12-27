// The film page (#472), over the build and on the fixture copy: an id out
// of the Catálogo is the film's 404; Bruno rates a film from its page (#473) and
// sees the Nota there and on Meu gosto → Notas. "Amigos que viram" (#600):
// a Dona follows another, who marked a public watch of the film,
// sees it on the film's page and goes to her Nota of the film from
// there. Opened from a Cartaz, the way back names the Sessão (#1087).
// Logged out (#1175), the page shows the Catálogo's part, `noindex`, with
// the share link; an action leads to Entrar and back.
// Its tabs (#2975): they stay at the top, and Back finds the tab and the place.
// Its poster opens over the whole screen (#3495), and Back closes it.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { recommendSession } from '@filmes/engine'
import type { Locator, Page } from '@playwright/test'
import {
  addOwner,
  brunoLovesHelena,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  openFilmRow,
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
  context,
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
  // The film's row opens its reasons (#2957), Ver detalhes the film sheet
  // (#1533), and its "Abrir página" the film's page.
  const film = await openFilmRow(page.getByRole('article').first())
  await film.getByRole('button', { name: 'Ver detalhes' }).click()
  const open = page
    .getByRole('dialog', { name: 'Filme' })
    .getByRole('link', { name: 'Abrir página' })
  await expect(open).toBeVisible()
  // The page's reads wait, so its skeleton shows: the way back is the same
  // there (#3531).
  const held = Promise.withResolvers<void>()
  await context.route('**/_serverFn/**', async (route) => {
    await held.promise
    await route.continue()
  })
  await open.click()
  await expect(page).toHaveURL(/\/filme\/tt/)

  // React keeps the Sessão in the document, hidden, under the skeleton.
  const back = page.locator('a[data-back]').filter({ visible: true })
  const skeleton = page.getByRole('status').getByText('Carregando a página…')
  await expect(skeleton).toBeVisible()
  await expect(back).toHaveText(/^Sessão de /)
  held.resolve()
  await expect(skeleton).toHaveCount(0)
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
    page.getByRole('heading', { name: 'Não achamos este título' }),
  ).toBeVisible()
})

test('Bruno wants a film from its page, rates it, and Meu gosto → Notas has it', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  // Porão Escuro: a film Bruno never saw.
  await page.goto('/filme/tt9001801')

  const you = page.getByRole('region', { name: 'Você e este título' })
  const seen = you.getByRole('button', { name: 'Já vi' })
  await expect(seen).toHaveAttribute('aria-pressed', 'false')
  const list = you.getByRole('button', { name: 'Minha lista' })
  await reactHydrated(list)
  await list.click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Na sua lista para ver.' }),
  ).toBeVisible()
  await expect(list).toHaveAttribute('aria-pressed', 'true')
  // What is rare is in the ⋯ at the top (#2948).
  const veto = page.getByRole('button', { name: 'Nunca mais' })
  await expect(veto).toBeHidden()
  await page.getByRole('button', { name: 'Mais opções' }).click()
  await expect(veto).toBeVisible()
  await expect(page.getByRole('button', { name: 'Compartilhar' })).toBeVisible()
  // It is over the Parecidos (#2978).
  await expect(page.getByText(/^O que assistir parecido/)).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(veto).toBeHidden()

  const actions = page.getByRole('region', {
    name: 'O que fazer com este título',
  })
  await actions
    .getByRole('button', { name: '3,5 de 5 estrelas', exact: true })
    .click()

  await expect(
    page.getByRole('status').filter({ hasText: 'Nota salva.' }),
  ).toBeVisible()
  await expect(seen).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/Sua nota: 3,5 de 5 estrelas/)).toBeVisible()
  await expect(
    actions.getByRole('button', { name: '3,5 de 5 estrelas', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await snap(page, info, 'filme-com-nota')

  await page.goto('/meu-gosto/notas?buscar=Porão Escuro')
  await expect(page.getByText('sua nota 3,5 de 5 estrelas')).toBeVisible()
})

test('Não vi: Já vi taps off a seen film, and Desfazer brings it back', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  // A Volta do Mar: a film Bruno never saw.
  await page.goto('/filme/tt9000403')
  const you = page.getByRole('region', { name: 'Você e este título' })
  const actions = page.getByRole('region', {
    name: 'O que fazer com este título',
  })
  const vi = you.getByRole('button', { name: 'Já vi' })
  await reactHydrated(vi)
  await actions
    .getByRole('button', { name: '3 de 5 estrelas', exact: true })
    .click()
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
  await expect(vi).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/Sua nota: 3 de 5 estrelas/)).toBeVisible()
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
    .getByRole('region', { name: 'Você e este título' })
    .getByRole('button', { name: 'Já vi' })
  await expect(page.getByText(/Você viu por Letterboxd do Bruno/)).toBeVisible()
  await expect(vi).toHaveAttribute('aria-pressed', 'true')
  await expect(vi).toBeDisabled()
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
  await expect(friends.getByText('4 de 5 estrelas')).toBeVisible()
  await snap(page, info, 'filme-amigos')

  const vi = page.getByRole('button', { name: 'Já vi', exact: true })
  await reactHydrated(vi)
  await page.getByText('Registrar no diário', { exact: true }).click()
  const diary = page.getByRole('form', {
    name: 'Quando você viu e o que achou',
  })
  await expect(diary).toHaveAttribute('action', `/filme/${FILM}/acao`)
  await diary.getByLabel('O que achou').fill('Uma tarde no cinema.')
  await diary.getByRole('button', { name: 'Salvar' }).click()
  await expect(vi).toHaveAttribute('aria-pressed', 'true')
  await page.goto('/diario')
  const poster = page
    .getByRole('main')
    .getByRole('listitem')
    .getByRole('button')
  await expect(poster).toHaveCount(1)
  await reactHydrated(poster)
  await poster.click()
  const entry = page.getByRole('dialog')
  await expect(entry.locator(`a[href="/filme/${FILM}"]`)).toBeVisible()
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
  await sheet.getByRole('button', { name: 'Minha lista' }).click()
  await expect(sheet.getByRole('status')).toHaveText('Na sua lista para ver.')
  await sheet.getByRole('link', { name: 'Abrir página' }).click()

  await expect(page).toHaveURL(/\/filme\/tt9000601$/)
  const you = page.getByRole('region', { name: 'Você e este título' })
  await expect(
    you.getByRole('button', { name: 'Minha lista' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await snap(page, info, 'filme-depois-da-folha')

  const back = page.locator('a[data-back]')
  await expect(back).toHaveText('Explorar')
  await back.click()
  await expect(page).toHaveURL(/\/explorar$/)
})

/** The row of tabs in the page, or in the sheet over it. */
const tabsIn = (within: Page | Locator) =>
  within.getByRole('tablist', { name: 'Partes da página' })

const topOf = (it: Locator) =>
  it.evaluate((node) => Math.round(node.getBoundingClientRect().top))

/** A computer's bar is over the page; a phone has none at the top (#3685). */
const underBar = (project: string) => (project === 'desktop' ? 64 : 0)

/** The fixture's film with four people in its cast. */
const FICHA = 'tt9055801'

test(
  'the tabs stay at the top as she reads, and Back returns to hers, where she was',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    // A short window: the fixture's cast fits a taller one.
    await page.setViewportSize({
      width: page.viewportSize()!.width,
      height: 440,
    })
    await page.goto(`/filme/${FICHA}`)
    const tabs = tabsIn(page)
    const about = tabs.getByRole('tab', { name: 'Sobre' })
    const cast = tabs.getByRole('tab', { name: 'Elenco' })
    await expect(about).toHaveAttribute('aria-selected', 'true')
    await reactHydrated(about)
    const top = underBar(info.project.name)

    await page.locator('#ficha').scrollIntoViewIfNeeded()
    await page.locator('#ficha').evaluate((node) => node.scrollIntoView())
    await expect.poll(() => topOf(tabs)).toBe(top)

    // Another part starts at its own beginning, under the tabs.
    await cast.click()
    await expect(page).toHaveURL(new RegExp(`/filme/${FICHA}#elenco$`))
    await expect(page.locator('#ficha')).toBeHidden()
    expect(await topOf(tabs)).toBe(top)
    const person = page.locator('#elenco').getByRole('link').first()
    await expect(person).toBeInViewport()

    // Clear of the tabs: Back brings into view the name she followed.
    await page.evaluate(() => window.scrollBy(0, 5))
    const place = await page.evaluate(() => window.scrollY)
    await person.click()
    await expect(page).toHaveURL(/\/nome\//)
    await page.goBack()
    await expect(cast).toHaveAttribute('aria-selected', 'true')
    await expect(person).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place)

    // Changing tabs is not a page: one more Back leaves the film.
    await about.click()
    await expect(page).toHaveURL(new RegExp(`/filme/${FICHA}$`))
    await cast.click()
    await page.goBack()
    await expect(page).not.toHaveURL(new RegExp(FICHA))
  },
)

test('the keyboard walks the tabs, and what it focuses is never under them', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 440 })
  await page.goto(`/filme/${FICHA}`)
  const tabs = tabsIn(page)
  const about = tabs.getByRole('tab', { name: 'Sobre' })
  const cast = tabs.getByRole('tab', { name: 'Elenco' })
  await reactHydrated(about)
  await about.focus()
  await page.keyboard.press('ArrowRight')
  await expect(cast).toBeFocused()
  await expect(cast).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Tab')
  await expect(page.locator('#elenco').getByRole('link').first()).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('ArrowRight')
  await expect(about).toBeFocused()

  // Down to the end of the part and back up, a control at a time.
  const last = page.locator('#sobre').locator('a, button').last()
  await last.focus()
  const edge = underBar(info.project.name) + 48
  for (let at = 0; at < 12; at += 1) {
    await page.keyboard.press('Shift+Tab')
    const { top, part } = await page.evaluate(() => ({
      top: document.activeElement!.getBoundingClientRect().top,
      part: Boolean(document.activeElement!.closest('#sobre')),
    }))
    if (!part) break
    expect(Math.ceil(top)).toBeGreaterThanOrEqual(edge)
  }
})

test('a link to a section opens the tab it is in', async ({ page }, info) => {
  await loginAsBruno(page)
  const tab = (name: string) => tabsIn(page).getByRole('tab', { name })
  const stuck = underBar(info.project.name)
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 440 })

  await page.goto(`/filme/${FICHA}#elenco`)
  await expect(tab('Elenco')).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => topOf(tabsIn(page))).toBe(stuck)
  await expect(
    page.locator('#elenco').getByRole('link').first(),
  ).toBeInViewport()

  await page.goto('/creditos')
  await page.goto(`/filme/${FICHA}#ficha`)
  await expect(tab('Sobre')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('#ficha')).toBeInViewport()
  expect(await topOf(page.locator('#ficha'))).toBeGreaterThanOrEqual(stuck + 48)
})

test(
  'in the sheet, the tabs stay under its header, and Back returns to hers',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.setViewportSize({
      width: page.viewportSize()!.width,
      height: 560,
    })
    await page.goto('/explorar?q=ficha')
    const poster = page.getByRole('link', { name: 'Ficha Completa (2019)' })
    await reactHydrated(poster)
    await poster.click()
    const sheet = page.getByRole('dialog')
    const tabs = tabsIn(sheet)
    await expect(tabs).toBeVisible()
    const body = sheet.locator('[data-sheet-body]')
    const gap = async () => (await topOf(tabs)) - (await topOf(body))
    // Once the sheet has slid in: a click on a tab that still moves is tried
    // again, and each try scrolls the sheet its own way.
    await tabs.getByRole('tab', { name: 'Elenco' }).click({ trial: true })
    await body.evaluate((node) => (node.scrollTop = node.scrollHeight))
    await expect.poll(gap).toBe(0)
    await snap(page, info, 'folha-abas-presas')

    await tabs.getByRole('tab', { name: 'Elenco' }).click()
    expect(await gap()).toBe(0)
    // The address is still Explorar's, with no tab in it.
    expect(new URL(page.url()).hash).toBe('')
    const person = sheet.locator('#elenco').getByRole('link').first()
    await expect(person).toBeInViewport()
    await person.click()
    await expect(page).toHaveURL(/\/nome\//)
    await page.goBack()
    await expect(tabs.getByRole('tab', { name: 'Elenco' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(person).toBeInViewport()
    await expect.poll(gap).toBe(0)
  },
)

// Escrever Cartas and what is most like it (tests/fixture/LEIAME.md, "Algo
// igual X").
const LETTERS = 'tt9006701'

test(
  'Parecidos has the Parecido in its order, and asks for a Sessão of more like it',
  { tag: '@layout' },
  async ({ page }, info) => {
    // A visitor reads them, and has no Sessão to ask for.
    await page.goto(`/filme/${LETTERS}`)
    const tab = tabsIn(page).getByRole('tab', { name: 'Parecidos' })
    await tab.click()
    const films = page.locator('#parecidos').getByRole('listitem')
    const order = [/Tinta e Papel/, /Mesa de Domingo/, /Rascunho/]
    await expect(films).toHaveText(order)
    const ask = page.getByRole('link', {
      name: 'O que assistir parecido com este?',
    })
    await expect(ask).toHaveCount(0)

    // A link to the tab lands on it, though it comes after the page.
    await loginAsBruno(page)
    await page.goto('/creditos')
    await page.goto(`/filme/${LETTERS}#parecidos`)
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await expect(films).toHaveText(order)
    await snap(page, info, 'filme-parecidos')

    // Back from one of them finds the tab again.
    await films.first().getByRole('link').first().click()
    await expect(page).toHaveURL(/\/filme\/tt9006716$/)
    await page.goBack()
    await expect(tab).toHaveAttribute('aria-selected', 'true')

    await ask.click()
    await expect(page).toHaveURL(`/sessoes/nova?parecido=${LETTERS}`)
  },
)

test('Parecidos marks what she saw, as any card does', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  await page.goto('/filme/tt9006712')
  const seen = page.getByRole('button', { name: 'Já vi' })
  await reactHydrated(seen)
  await seen.click()
  await expect(seen).toHaveAttribute('aria-pressed', 'true')
  await page.goto(`/filme/${LETTERS}#parecidos`)
  await expect(
    page.locator('#parecidos').getByRole('link', { name: /^Rascunho.*Já vi/ }),
  ).toBeVisible()
  await seen.click()
})

test('she reads the synopsis before Onde assistir', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000601')
  await expect(page.locator('#sobre')).toBeVisible()
  const order = await page
    .locator('#sobre [id]')
    .evaluateAll((nodes) => nodes.map((node) => node.id))
  const known = ['sinopse', 'por-que', 'onde-assistir', 'ficha']
  expect(order.filter((id) => known.includes(id))).toEqual(
    known.filter((id) => order.includes(id)),
  )
  expect(order).toContain('ficha')
})

test('a visitor reads the Catálogo’s part, and an action leads to Entrar and back', async ({
  page,
}, info) => {
  await brunoLovesHelena()
  const response = await page.goto('/filme/tt9000101')
  expect(response?.status()).toBe(200)
  expect(response?.headers()['x-robots-tag']).toBe('noindex')

  await expect(
    page.getByRole('heading', { level: 1, name: 'O Farol de Areia' }),
  ).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(
    0,
  )
  // The Parecidos come once the browser rests, and the tabs with them (its
  // fixture has no cast). What follows is of the page with all it will have.
  await expect(tabsIn(page).getByRole('tab')).toHaveText(['Sobre', 'Parecidos'])
  // Bruno rated it: nothing of his, nor of anyone's, is on the page.
  const html = await page.content()
  expect(html).toContain('<meta name="robots" content="noindex"')
  expect(html).not.toMatch(/bruno/i)
  await expect(page.getByText(/Sua nota|Nota prevista/)).toHaveCount(0)
  await expect(page.locator('#por-que')).toHaveCount(0)
  await expect(page.locator('#ficha')).toBeVisible()
  // The button is the hydrated page's; before it, the field with the link.
  await expect(page.getByRole('button', { name: 'Compartilhar' })).toBeVisible()
  await snap(page, info, 'filme-visitante')

  await page
    .getByRole('region', { name: 'Você e este título' })
    .getByRole('link', { name: 'Já vi', exact: true })
    .click()
  await expect(page).toHaveURL(/\/entrar\?voltar=%2Ffilme%2Ftt9000101$/)
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await pastSignUpStep(page)
  await expect(page).toHaveURL(/\/filme\/tt9000101$/)
  await expect(page.getByText(/Sua nota: 5 de 5 estrelas/)).toBeVisible()
  await expect(page.locator('#por-que')).toBeVisible()
})

test('a saved offline rating synchronizes on reconnect and survives reload', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one writer')
  await addOwner('Nadia', 'nadia@example.org')
  await loginAs(page, 'nadia@example.org')
  await page.goto('/filme/tt9000403')
  await reactHydrated(page.getByRole('button', { name: 'Já vi', exact: true }))
  await context.setOffline(true)
  await page
    .getByRole('button', { name: '4 de 5 estrelas', exact: true })
    .click()
  const retry = page.getByRole('button', { name: 'Enviar alteração' })
  await expect(retry).toBeVisible()
  await snap(page, info, 'nota-pendente')
  await context.setOffline(false)
  await expect(page.getByText('Alterações sincronizadas.')).toBeVisible()
  await page.reload()
  await expect(page.getByText(/Sua nota: 4 de 5 estrelas/)).toBeVisible()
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
  await reactHydrated(page.getByRole('button', { name: 'Já vi', exact: true }))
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

// #2948: what she came for is in the first screen of a phone, above the
// tab bar, whatever the length of the title.
for (const [kind, path, play] of [
  ['film', '/filme/tt9000101', /^(Assistir|Continuar)/],
  ['show', '/serie/tt9050703', /^(Assistir|Continuar)/],
] as const)
  test(
    `the first screen of a ${kind} at 390×844 holds the title, Assistir, Minha lista, Já vi and the stars`,
    { tag: '@layout' },
    async ({ page }, info) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await loginAsBruno(page)
      await page.goto(path)
      const title = page.getByRole('heading', { level: 1 })
      const stars = page.getByRole('group', { name: /^Sua nota/ })
      await reactHydrated(page.getByRole('button', { name: 'Já vi' }))
      const parts = [
        title,
        page.getByText(play).first(),
        page.getByRole('button', { name: 'Minha lista' }),
        page.getByRole('button', { name: 'Já vi' }),
        stars.getByRole('button', { name: '5 de 5 estrelas', exact: true }),
      ]
      const fold = () =>
        page
          .getByRole('navigation', { name: 'Principal' })
          .evaluate((bar) => bar.getBoundingClientRect().top)
      for (const [lines, name] of [
        [1, kind === 'film' ? 'O Farol de Areia' : 'Estação Norte'],
        [3, 'A Longa Noite em que Ninguém Viu a Luz'],
      ] as const) {
        // The Catálogo of the fixture has no title of three lines: the
        // heading's own words are swapped, in its own type and column.
        await title.evaluate((heading, text) => {
          const words = document
            .createTreeWalker(heading, NodeFilter.SHOW_TEXT)
            .nextNode()
          if (words) words.nodeValue = text
        }, name)
        expect(
          await title.evaluate((heading) => {
            const range = document.createRange()
            range.selectNodeContents(heading)
            return Math.round(
              range.getBoundingClientRect().height /
                Number.parseFloat(getComputedStyle(heading).lineHeight),
            )
          }),
        ).toBe(lines)
        expect(await page.evaluate(() => scrollY)).toBe(0)
        for (const part of parts) {
          await expect(part).toBeVisible()
          const box = await part.boundingBox()
          expect(box!.y).toBeGreaterThanOrEqual(0)
          expect(box!.y + box!.height).toBeLessThanOrEqual(await fold())
        }
        await snap(page, info, `primeira-tela-${kind}-${lines}`)
      }
    },
  )

/** Two fingers on the poster that part from its middle until they are twice
 * as far from each other. */
async function pinch(page: Page, poster: Locator) {
  const box = (await poster.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  const fingers = (side: number) => [
    { x: x - side, y },
    { x: x + side, y },
  ]
  const touch = await page.context().newCDPSession(page)
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: fingers(40),
  })
  for (const side of [50, 60, 70, 80])
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: fingers(side),
    })
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  })
  await touch.detach()
}

/** No test reaches TMDB: a drawing stands in for each picture. */
const drawPosters = (page: Page) =>
  page.route('https://image.tmdb.org/**', (route) =>
    route.fulfill({ path: 'src/ui/fixture-posters/tt9000601.svg' }),
  )

const posterButton = (page: Page) =>
  page.getByRole('button', { name: /^Ampliar o pôster de / })

/** The film's poster over the whole screen, and the ways she opens and leaves
 * it with a finger or a mouse. */
function posterView(page: Page, isMobile: boolean) {
  const press = (target: Locator) => (isMobile ? target.tap() : target.click())
  const dialog = page.getByRole('dialog', { name: /^Pôster de / })
  const open = async () => {
    await press(posterButton(page))
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('img', { name: /^Pôster/ })).toBeFocused()
  }
  const { width, height } = page.viewportSize()!
  const leave = [
    () => page.keyboard.press('Escape'),
    () => press(dialog.getByRole('button', { name: 'Fechar' })),
    // Around the poster: under it on a phone, beside it on a desktop.
    () =>
      isMobile
        ? page.touchscreen.tap(width / 2, height - 10)
        : page.mouse.click(width - 10, height / 2),
  ]
  return { dialog, open, leave }
}

/** The picture comes closer by the pointer and by the keys, and goes back
 * whole. */
async function comesCloser(page: Page, picture: Locator, isMobile: boolean) {
  const width = async () => (await picture.boundingBox())!.width
  const whole = await width()
  if (isMobile) await pinch(page, picture)
  else {
    await picture.hover()
    await page.mouse.wheel(0, -200)
  }
  await expect.poll(width).toBeGreaterThan(whole * 1.7)
  await page.keyboard.press('0')
  await expect.poll(width).toBeCloseTo(whole, 0)
  await page.keyboard.press('+')
  await expect.poll(width).toBeCloseTo(whole * 1.5, 0)
}

test(
  'the poster opens over the whole screen, comes closer, and Back returns to the same place',
  { tag: '@layout' },
  async ({ page, isMobile }, info) => {
    const asked: string[] = []
    page.on('request', (request) => asked.push(request.url()))
    await drawPosters(page)
    await loginAsBruno(page)
    await page.goto('/diario')
    await page.goto('/filme/tt9000601')
    const poster = posterButton(page)
    await reactHydrated(poster)
    const place = () => page.evaluate(() => window.scrollY)
    await page.evaluate(() => window.scrollTo(0, 40))
    const before = await place()
    const view = () => asked.filter((url) => url.includes('/poster-view-'))
    expect(view()).toEqual([])

    const { dialog, open, leave } = posterView(page, Boolean(isMobile))
    const picture = dialog.locator('img')

    await open()
    expect(view()).toHaveLength(1)
    // The largest the site serves.
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.currentSrc))
      .toContain('/w780/')
    await snap(page, info, 'poster-tela-cheia', dialog)
    await comesCloser(page, picture, Boolean(isMobile))
    // A key with no use here does not move the page under it.
    await page.keyboard.press('PageDown')
    expect(await place()).toBe(before)

    await page.goBack()
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL(/\/filme\/tt9000601$/)
    await expect(poster).toBeFocused()
    expect(await place()).toBe(before)

    for (const close of leave) {
      await open()
      await close()
      await expect(dialog).toHaveCount(0)
      await expect(poster).toBeFocused()
    }

    // Closed, it leaves nothing behind: Back leaves the page. Its own entry goes
    // a moment after it, and a Back asked for in between would only take that.
    await expect
      .poll(() =>
        page.evaluate(() => 'filmesPopover' in (history.state as object)),
      )
      .toBe(false)
    await page.goBack()
    await expect(page).toHaveURL(/\/diario$/)
  },
)

test('the poster comes closer at once for who asked for less motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await drawPosters(page)
  await page.goto('/filme/tt9000601')
  const poster = posterButton(page)
  await reactHydrated(poster)
  await poster.press('Enter')
  const stage = page.getByRole('img', { name: /^Pôster de / })
  await expect(stage).toBeFocused()
  // The size right after the key, in the same task.
  const [before, after] = await stage.evaluate((el) => {
    const size = () => el.querySelector('img')!.getBoundingClientRect().width
    const whole = size()
    el.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }))
    return [whole, size()]
  })
  expect(after / before).toBeCloseTo(1.5, 2)
})

test('a title with no poster offers nothing to open', async ({ page }) => {
  await page.goto('/filme/tt9001801')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Porão Escuro',
  )
  await expect(page.getByRole('button', { name: /pôster/ })).toHaveCount(0)
})
