// Two Donos (#131) over the build, on the fixture copy (never the real
// filmes-dados): Bruno and Vera each log in through the stand-in Google,
// open a Session with Lara (a Pessoa of this file alone), are "Você" on its
// Cartaz, record its Feedback speaking for themselves, and write taste on
// their own page; Bruno tells a Relato about Vera (#138). Only the desktop
// runs it (the projects share the copy).
//
// A Dono who just arrived (#143) sees the home's setup guide. Each project
// logs in as a Dona of its own, created here, since the skip writes to her
// Pessoa file; the skip holds after a reload.
//
// An admin (Bruno, made admin as in `operations.e2e.ts`) gives a Pessoa of
// this file alone her Acesso (#166), she logs in, and once it is taken
// away her next request goes to the login. Only the desktop runs it.

import {
  consult,
  personRate,
  programSave,
  recommendSession,
} from '@filmes/engine'
import { type Page } from '@playwright/test'
import {
  addOwner,
  addPerson,
  callPresente,
  pastPhoneSwipe,
  phoneSwipe,
  engineRun,
  expect,
  openFilmRow,
  expectSignedInAs,
  loginAs,
  makeBrunoAdmin,
  notice,
  openSessionMenu,
  reactHydrated,
  recommendNew,
  sentence,
  section,
  sessionLinkOn,
  snap,
  test,
  toStep,
} from './support'

const DONOS = [
  { slug: 'vera', name: 'Vera', other: 'Bruno' },
  { slug: 'bruno', name: 'Bruno', other: 'Vera' },
] as const

/** Each Nota of the Session's Feedback: who, and 1 when it was relayed. */
const ratings = async (session: string) =>
  (
    await engineRun((engine) =>
      engine.run(
        consult(
          `SELECT pessoa, fonte LIKE '%repassado%' AS relayed FROM notas WHERE sessao = '${session}' ORDER BY pessoa`,
        ),
      ),
    )
  ).rows

type Dono = (typeof DONOS)[number]

/** Opens a Session with Lara from the form; gives its id. */
async function openSessionWithLara(page: Page, dono: Dono) {
  // The form checks her, and only her, as the Dono.
  await page.goto('/sessoes/nova')
  await expect(
    page.getByRole('checkbox', { name: new RegExp(`^${dono.name}`) }),
  ).toBeChecked()
  // The other Dono is no chip: she waits in the combobox (#1156).
  await expect(
    page.getByRole('checkbox', { name: dono.other, exact: true }),
  ).toHaveCount(0)
  await callPresente(page, 'Lara')
  await toStep(page, 'ajuste')
  await page.getByLabel('Quantos títulos', { exact: false }).fill('3')
  // The Dono is a Presente here. React commits the dialog after the
  // session marker has been consumed, so wait for the actual deck.
  await recommendNew(page, { swipe: true })
  await expect(phoneSwipe(page)).toBeVisible()
  await pastPhoneSwipe(page)
  await expect(page).toHaveURL(/\/sessoes\/2026-11-20-lara[^/]*\?feito=aberta$/)
  return decodeURIComponent(
    new URL(page.url()).pathname.split('/').at(-1) ?? '',
  )
}

async function feedbackSpeakingForHerself(page: Page, dono: Dono, id: string) {
  // The Feedback: her Nota is hers; Lara's she relays.
  await page.goto(`/sessoes/${id}/contar`)
  const reaction = (slug: string, value: string) =>
    page.locator(`input[name="reacao.${slug}"][value${value}]`)
  await expect(reaction(dono.slug, '^="relato:"')).toHaveCount(0)
  await expect(reaction('lara', '^="relato:"')).not.toHaveCount(0)
  const poster = page
    .getByRole('region', { name: 'O que vocês viram?' })
    .getByRole('listitem')
    .first()
    .getByRole('button')
  // The form takes no tap before it hydrates.
  await reactHydrated(poster)
  await poster.click()
  await reaction(dono.slug, '="nota:10"').check()
  await reaction('lara', '="nota:8"').check()
  const send = page.getByRole('button', { name: 'Gravar e fechar a Sessão' })
  await send.click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Sim, gravar e fechar' })
    .click()
  await expect(page).toHaveURL(new RegExp(`/sessoes/${id}\\?feito=contada$`))
  expect(await ratings(id)).toEqual(
    [
      [dono.slug, 0],
      ['lara', 1],
    ].toSorted(([a], [b]) => String(a).localeCompare(String(b))),
  )
}

async function writeOwnTaste(page: Page, dono: Dono) {
  // Taste on her own page, Meu gosto.
  await page.goto(`/pessoas/${dono.slug}`)
  await expect(page).toHaveURL(/\/meu-gosto$/)
  const area = section(page, 'O que você disse')
  await area.getByText('Dizer do que gosto', { exact: true }).click()
  const form = area.getByRole('form', { name: 'Dizer do que gosto' })
  // The form takes no text before it hydrates: a fill then is lost.
  await reactHydrated(form)
  await form.getByLabel('O que foi dito').fill(`a ${dono.name} gosta de drama`)
  await form.getByRole('button', { name: 'Salvar' }).click()
  // The notice shows in the section that posted; Meu gosto has other
  // statuses (the Avisos switch, #582).
  await expect(area.getByRole('status')).toHaveText('Declarado salvo.')
  await expect(area).toContainText(`a ${dono.name} gosta de drama`)
}

for (const dono of DONOS)
  test(`${dono.name}, one of two Donos, is the Dono on every screen`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'the projects share the copy')
    await addPerson('Lara')
    await loginAs(page, `${dono.slug}@example.org`)
    await expectSignedInAs(page, dono.name)
    const id = await openSessionWithLara(page, dono)

    // On the Cartaz she is "Você".
    // In the Já vi sheet (#1409): the Fato popover can name Lara too.
    const film = await openFilmRow(page.getByRole('article').first())
    await film.getByRole('button', { name: 'Já vi' }).click()
    const first = page.getByRole('group', { name: 'Já vi o filme 1' })
    await expect(first.getByRole('button', { name: 'Você' })).toBeVisible()
    await expect(first.getByRole('button', { name: 'Lara' })).toBeVisible()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Fechar' })
      .click()
    await snap(page, info, `donos-cartaz-${dono.slug}`)
    await feedbackSpeakingForHerself(page, dono, id)
    await writeOwnTaste(page, dono)
  })

test('a Dono among the Presentes, not the opener, votes, calls and nominates (#1076)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the projects share the copy')
  await addPerson('Lara')
  const { id } = (
    await engineRun((engine) =>
      engine.run(
        recommendSession({ attendees: ['bruno', 'vera', 'lara'], count: 3 }),
        {
          owner: 'bruno',
        },
      ),
    )
  ).session
  await loginAs(page, 'vera@example.org')
  await page.goto(`/sessoes/${id}`)

  // Votar opens the same-phone turns (#1530); its address is the swipe
  // as herself, not as Bruno.
  const vote = page.getByRole('link', { name: 'Votar', exact: true })
  await expect(vote).toHaveAttribute('href', /presente=vera(&|$)/u)
  // The Link para os Presentes, with its QR and code.
  expect(await sessionLinkOn(page)).toContain(`sessao=${id}`)
  // Indicar um título is in the ⋯ menu.
  await openSessionMenu(page)
  await expect(
    page.getByRole('link', { name: 'Indicar um título' }),
  ).toBeVisible()
  await snap(page, info, 'every-dono-votes-vera')
})

test('Bruno tells a Relato about Vera, and Vera sees it on her page', async ({
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the projects share the copy')
  const bruno = await browser.newPage()
  await loginAs(bruno, 'bruno@example.org')

  // On his own page, no Relato form: what he says of himself is Declarado.
  await bruno.goto('/meu-gosto')
  await expect(section(bruno, 'O que você disse')).toBeVisible()
  await expect(section(bruno, 'O que contaram de você')).toHaveCount(0)
  await snap(bruno, info, 'relato-bruno-own-page')

  // On Vera's, a Dono too, he tells what he saw her like.
  await bruno.goto('/pessoas/vera')
  // On another Pessoa's page, the Declarados and Relatos fold.
  await bruno.locator('#afinar > summary').click()
  const told = section(bruno, 'Relatos')
  await told.getByText('Acrescentar Relato', { exact: true }).click()
  const form = told.getByRole('form', { name: 'Acrescentar Relato' })
  await expect(form).toContainText('descrição de Bruno')
  await snap(bruno, info, 'relato-bruno-on-vera-form')
  await reactHydrated(form)
  await form.getByLabel('O que foi dito').fill('a Vera adora suspense')
  await form.getByRole('button', { name: 'Salvar' }).click()
  await expect(notice(bruno)).toHaveText('Relato salvo.')
  await expect(told).toContainText('a Vera adora suspense')
  await bruno.close()

  // Vera sees it on her page, told by Bruno, and cannot add one herself.
  const vera = await browser.newPage()
  await loginAs(vera, 'vera@example.org')
  await vera.goto('/pessoas/vera')
  const hers = section(vera, 'O que contaram de você')
  await expect(hers).toContainText('a Vera adora suspense')
  await expect(hers).toContainText('descrição de Bruno')
  await expect(hers.getByText('Acrescentar Relato')).toHaveCount(0)
  await snap(vera, info, 'relato-vera-own-page')
  await vera.close()
})

// The first visit's step is "Traga o seu gosto" (#1512, #1560).
const SKIP_TASTE = 'Pular: Traga o seu gosto'

test('a new Dono sees the setup guide, and a skipped step stays skipped', async ({
  page,
}, info) => {
  // A Dona of each run of the test: a retry finds her guide already skipped
  // (#1346).
  const run = `${info.project.name} ${info.repeatEachIndex} ${info.retry}`
  const email = `nova-${run.replaceAll(' ', '-')}@example.org`
  await addOwner(`Nova ${run}`, email)
  await loginAs(page, email)
  const guide = page.getByRole('region', { name: 'Para começar', exact: true })
  await expect(guide).toBeVisible()
  await expect(
    guide.getByRole('heading', { name: 'Traga o seu gosto' }),
  ).toBeVisible()
  const catalog = page.getByRole('region', { name: 'Filmes do catálogo' })
  await expect(catalog).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Para você', exact: true }),
  ).toHaveCount(0)
  await expect(guide.getByText('Conector no Claude')).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: 'O que assistir?' }),
  ).toBeVisible()
  await snap(page, info, 'home-first-visit')

  await page.locator('html').evaluate((root) => {
    root.dataset.setupGuide = 'open'
  })
  const { promise, resolve } = Promise.withResolvers<void>()
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await promise
    await route.continue()
  })
  const skip = guide.getByRole('button', { name: SKIP_TASTE })
  await reactHydrated(skip)
  try {
    await skip.click()
    await expect(guide.getByRole('button', { name: 'Pulando…' })).toBeDisabled()
    await snap(page, info, 'home-guide-pulando')
  } finally {
    resolve()
  }
  // Skipped with no Nota, the guide leaves the home
  // without a page load, and stays (#1109).
  await expect(guide).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: 'O que assistir?' }),
  ).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-setup-guide', 'open')
  await expect(page).toHaveURL(/\/$/)
  await page.reload()
  await expect(guide).toHaveCount(0)
  await expect(catalog).toBeVisible()
  await snap(page, info, 'home-set-up')
})

test('from her first Nota, the home has no guide and no connector (#1223)', async ({
  page,
}, info) => {
  const email = `nota-${info.project.name}@example.org`
  await addOwner(`Nota ${info.project.name}`, email)
  await loginAs(page, email)
  const guide = page.getByRole('region', { name: 'Para começar', exact: true })
  await expect(guide).toBeVisible()
  await engineRun((engine) =>
    engine.run(
      personRate({
        person: `nota-${info.project.name}`,
        ratings: [{ film: 'tt9000101', rating: 8 }],
      }),
    ),
  )
  await page.reload()
  await expect(
    page.getByRole('link', { name: 'O que assistir?' }),
  ).toBeVisible()
  await expect(guide).toHaveCount(0)
  await expect(page.getByText('Conector no Claude')).toHaveCount(0)
  // No Sessão yet, so no card for the last one (#2944).
  await expect(page.getByRole('region', { name: 'Última Sessão' })).toHaveCount(
    0,
  )
  await snap(page, info, 'home-after-first-nota')
})

test('the admin gives a Pessoa access and takes it away', async ({
  browser,
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the projects share the copy')
  makeBrunoAdmin()
  await addPerson('Odete')
  await loginAs(page, 'bruno@example.org')
  await page.goto('/pessoas/odete')
  // Acesso is in the Afinar fold (#273, #1044).
  await page.locator('#afinar > summary').click()
  const access = section(page, 'Acesso')
  await expect(access).toContainText('Sem acesso.')
  await snap(page, info, 'access-none')
  await reactHydrated(access.getByLabel('E-mail do Google'))
  await access.getByLabel('E-mail do Google').fill('odete@example.org')
  await access.getByRole('button', { name: 'Dar acesso' }).click()
  await expect(notice(page)).toContainText('Acesso dado')
  await expect(access).toContainText('Entra com odete@example.org.')
  await snap(page, info, 'access-owner')

  const odete = await browser.newPage()
  await loginAs(odete, 'odete@example.org')

  // It asks first.
  await access.getByText('Tirar acesso', { exact: true }).click()
  await access.getByRole('button', { name: 'Tirar o acesso de Odete' }).click()
  await expect(notice(page)).toContainText('Acesso tirado')
  await expect(access).toContainText('Sem acesso.')

  await odete.goto('/pessoas')
  await expect(odete).toHaveURL(/\/entrar/)
  await odete.close()
})

test("the admin's own page offers no way out", async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'the projects share the copy')
  makeBrunoAdmin()
  await loginAs(page, 'bruno@example.org')
  await page.goto('/pessoas/bruno')
  // Her own page has no Acesso at all (#273).
  await expect(section(page, 'O que você disse')).toBeVisible()
  await expect(section(page, 'Acesso')).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: /Tirar o acesso/ }),
  ).toHaveCount(0)
})

test('a Dono who is not admin sees no Acesso', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'the projects share the copy')
  // Vera keeps her, as when she adds a Pessoa herself (#516).
  await addPerson('Otília', 'vera')
  await loginAs(page, 'vera@example.org')
  await page.goto('/pessoas/otilia')
  await expect(page.getByRole('heading', { name: 'Otília' })).toBeVisible()
  await expect(section(page, 'Acesso')).toHaveCount(0)
  await snap(page, info, 'access-not-admin')
})

// The Programas the app comes with are hers to change (#1154): Meu gosto
// leads to them with hers, a row opens to make her version of one, and Restaurar
// padrões brings it back as it came. Only her own have Excluir (#1364).
test('a Dona edits an app Programa and restores it, and excludes her own', async ({
  page,
}, info) => {
  // A Dona of each project: what she changes is hers alone.
  const name = `Programas ${info.project.name}`
  const email = `programas-${info.project.name}@example.org`
  await addOwner(name, email)
  await engineRun((engine) =>
    engine.run(
      programSave({ name: 'Sexta leve', fields: { moods: ['leve'] } }),
      {
        owner: `programas-${info.project.name}`,
      },
    ),
  ).catch((error: Error) => {
    // A repeat over the same copy: she has it already.
    if (!/program_name_taken/.test(error.message)) throw error
  })
  await loginAs(page, email)
  await page.goto('/meu-gosto')
  await page.getByRole('link', { name: 'Programas' }).click()
  await expect(page).toHaveURL(/\?aba=programas$/)
  const mine = page.getByRole('region', { name: 'Programas' })
  // A row by its Programa's name, and the line under the name that says
  // whose it is and what it marks (the row holds the edit form too).
  const row = (name: string) =>
    mine
      .getByRole('listitem')
      .filter({ has: page.getByText(name, { exact: true }) })
  const meta = (name: string) => row(name).getByText(/^do app/u)
  await expect(meta('Encontro')).toHaveText(/^do app · romântico/u)
  await expect(
    mine.getByRole('button', { name: 'Excluir o Programa Encontro' }),
  ).toHaveCount(0)
  await expect(
    mine.getByRole('button', { name: 'Restaurar padrões' }),
  ).toHaveCount(0)
  await snap(page, info, 'meu-gosto-programas-do-app')

  const edit = mine.getByRole('form', { name: 'Editar o Programa Encontro' })
  await row('Encontro').getByText('Encontro', { exact: true }).click()
  await reactHydrated(edit)
  await edit.getByLabel('Duração máxima', { exact: false }).fill('95')
  await snap(page, info, 'meu-gosto-programa-editar')
  await edit.getByRole('button', { name: 'Salvar Programa' }).click()
  await expect(mine.getByRole('status')).toHaveText('Programa salvo.')
  await expect(meta('Encontro')).toHaveText(
    /^do app, mudado por você · romântico.* · até 1h35/u,
  )
  // Changed, it still goes back by Restaurar padrões, never away.
  await expect(
    mine.getByRole('button', { name: 'Excluir o Programa Encontro' }),
  ).toHaveCount(0)
  await snap(page, info, 'meu-gosto-programas-mudados')

  // Nova Sessão's chips are her list: her Encontro among them.
  await page.goto('/sessoes/nova')
  await sentence(page)
  const chips = page.locator('#pagina-frase')
  await expect(chips.getByRole('button', { name: /^Encontro/u })).toBeVisible()

  await page.goto('/meu-gosto?aba=programas')
  await mine.getByRole('button', { name: 'Restaurar padrões' }).click()
  await expect(mine.getByRole('status')).toHaveText(
    'Programas do app restaurados.',
  )
  await expect(meta('Encontro')).toHaveText(/^do app · romântico/u)

  // Her own Programa has Excluir.
  await mine.getByText('Sexta leve', { exact: true }).click()
  await mine
    .getByRole('button', { name: 'Excluir o Programa Sexta leve' })
    .click()
  await expect(mine.getByRole('status')).toHaveText('Programa excluído.')
  await expect(mine.getByText('Sexta leve', { exact: true })).toHaveCount(0)
})

// Você and Meu gosto at 390px (#1098, #1230): Você names each place once
// (Programas and the Trakt live in Meu gosto, not in rows of their own),
// and Meu gosto is one page that scrolls no sideways, Importar one tap away
// (#2985).
test(
  'Você and Meu gosto fit a 390px phone',
  { tag: '@layout' },
  async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', 'a phone, read only')
    await page.setViewportSize({ width: 390, height: 844 })
    // A Dona of her own: Vera's first login would come before the desktop
    // adds Lara, and leave her without Acesso to Lara.
    const email = 'celular-390@example.org'
    await addOwner('Celular 390', email)
    await loginAs(page, email)
    await page.goto('/voce')
    await expect(page.getByRole('link', { name: /^Programas/u })).toHaveCount(0)
    // One door to her taste (#1456): Meu gosto holds Notas and Importar.
    await expect(page.getByRole('link', { name: /^Meu gosto/u })).toHaveCount(1)
    // No header: the page starts at the top, with who is watching (#3685).
    const title = page.getByRole('heading', { level: 1 })
    await expect(title).toHaveText('Quem está assistindo')
    expect((await title.boundingBox())!.y).toBeLessThan(57)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390)
    await snap(page, info, 'you-390')
    // Sair, the last of it, clears the tab bar.
    const leave = page.getByRole('button', { name: 'Sair' })
    await page.evaluate(() =>
      scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }),
    )
    const bar = await page.locator('[data-tab-bar] nav').boundingBox()
    const end = await leave.boundingBox()
    expect(end!.y + end!.height).toBeLessThanOrEqual(bar!.y)

    await page.goto('/meu-gosto')
    await expect(
      page.getByRole('link', { name: 'Importar e exportar' }),
    ).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('region', { name: 'Favoritos' })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Vetos' })).toBeVisible()
    const page390 = await page.evaluate(
      () => document.documentElement.scrollWidth,
    )
    expect(page390).toBeLessThanOrEqual(390)
    await snap(page, info, 'my-taste-390')
  },
)
