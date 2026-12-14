// The film page (#472), over the build and on the fixture copy: an id out
// of the Catálogo is the film's 404; Bruno rates a film from its page (#473) and
// sees the Nota there and on Meu gosto → Notas. "Amigos que viram" (#600):
// a Dona follows another, who wrote a public Diário entry of the film,
// sees it on the film's page and opens the Diário's form for the film from
// there. Opened from a Cartaz, the way back names the Sessão (#1087).
// Logged out (#1175), the page shows the Catálogo's part, `noindex`, with
// the shortcuts and the share link; an action leads to Entrar and back.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { diaryAdd, diaryList, recommendSession } from '@filmes/engine'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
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
  await expect(page).toHaveTitle(/^Sessão de .+ · filmes$/)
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

test('Bruno wants a film from its page, rates it in one tap, and Meu gosto → Notas has it', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  // Porão Escuro: a film Bruno never saw.
  await page.goto('/filme/tt9001801')

  // #970: a film he has not met opens with "Quero ver"; once on his list,
  // with a new Sessão like it.
  const you = page.getByRole('region', { name: 'Você e este filme' })
  await you.getByRole('button', { name: 'Quero ver' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Na sua lista para ver.' }),
  ).toBeVisible()
  await expect(
    you.getByRole('link', { name: 'Nova Sessão parecida com este' }).first(),
  ).toBeVisible()

  const actions = page.getByRole('region', {
    name: 'O que fazer com este filme',
  })
  await actions.getByRole('button', { name: 'Nota 7', exact: true }).click()

  await expect(
    page.getByRole('status').filter({ hasText: 'Nota salva.' }),
  ).toBeVisible()
  await expect(page.getByText(/Sua nota: 7 de 10/)).toBeVisible()
  await expect(
    actions.getByRole('button', { name: 'Nota 7', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await snap(page, info, 'filme-com-nota')

  await page.goto('/meu-gosto/notas?buscar=Porão Escuro')
  await expect(page.getByText('sua nota 7 de 10')).toBeVisible()
})

test('she sees whom she follows on the film and logs it in her Diário', async ({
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
  // Her public entry, once: a retry finds it there.
  const written = await engineRun((engine) =>
    engine.run(diaryList({ handle: writer.slug, viewer: writer.slug })),
  )
  if (written.total === 0)
    await engineRun((engine) =>
      engine.run(diaryAdd({ film: FILM, rating: 8, writeup: WRITEUP }), {
        owner: writer.slug,
      }),
    )
  await loginAs(page, reader.email)
  await page.goto(`/u/${writer.slug}`)
  const follow = page.getByRole('button', { name: 'Seguir', exact: true })
  if (await follow.isVisible()) await follow.click()
  await expect(page.getByText(`Você segue ${writer.name}.`)).toBeVisible()

  await page.goto(`/filme/${FILM}`)
  const friends = page.getByRole('region', { name: 'Amigos que viram' })
  await expect(
    friends.getByRole('link', { name: `${writer.name} viu` }),
  ).toHaveAttribute('href', new RegExp(`^/u/${writer.slug}/historico/`))
  await expect(friends.getByText(WRITEUP)).toBeVisible()
  await expect(friends.getByLabel('nota 8 de 10')).toBeVisible()
  await snap(page, info, 'filme-amigos')

  // The Diário gave way to the Histórico (#1743): logging the film is the
  // Nota with its day, on the same page.
  await page.getByRole('link', { name: 'Registrar no diário' }).click()
  await expect(page).toHaveURL(new RegExp(`/filme/${FILM}#sua-nota$`))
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
  await expect(
    you.getByRole('link', { name: 'Nova Sessão parecida com este' }).first(),
  ).toBeVisible()
  await expect(you.getByRole('button', { name: 'Quero ver' })).toHaveCount(0)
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
  const shortcuts = page.getByRole('navigation', { name: 'Nesta página' })
  await expect(shortcuts.getByRole('link', { name: 'Ficha' })).toHaveAttribute(
    'href',
    '#ficha',
  )
  await expect(shortcuts.getByRole('link', { name: 'Por que' })).toHaveCount(0)
  // The button is the hydrated page's; before it, the field with the link.
  await expect(page.getByRole('button', { name: 'Compartilhar' })).toBeVisible()
  await snap(page, info, 'filme-visitante')

  await page
    .getByRole('region', { name: 'Você e este filme' })
    .getByRole('link', { name: /Dar nota/ })
    .click()
  await expect(page).toHaveURL(/\/entrar\?voltar=%2Ffilme%2Ftt9000101$/)
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page).toHaveURL(/\/filme\/tt9000101$/)
  await expect(page.getByText(/Sua nota: 10 de 10/)).toBeVisible()
  await expect(
    page.getByRole('navigation', { name: 'Nesta página' }).getByRole('link', {
      name: 'Por que',
    }),
  ).toHaveAttribute('href', '#por-que')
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
