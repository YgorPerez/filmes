// The Feedback screen over the build, on the fixture copy (never the real
// filmes-dados). The Sessions are opened with the engine, as the Sessions
// screen (W1) will. The tests run at once on the same copy, so the one that
// reads the satisfaction has a group of its own, Bruno, Rosa and Quim, and
// the others Bruno, Teo and Iara (the satisfaction only counts Sessions
// shared with today's Presentes). `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { starsLabel } from '@filmes/finder/stars'
import {
  openSessions,
  recommendSession,
  recordedFeedback,
  recordFeedback,
} from '@filmes/engine'
import { type Page } from '@playwright/test'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  reactHydrated,
  tab,
  snap,
  test,
} from './support'

/** Opens a Session for `attendees`, as Bruno, today or on `day`; gives its
 * id. */
const openSession = async (attendees: string[], day = '2026-11-20') =>
  (
    await engineRun(
      (engine) =>
        engine.run(recommendSession({ attendees, count: 3 }), {
          owner: 'bruno',
        }),
      { FILMES_HOJE: day },
    )
  ).session.id

const stillOpen = async (id: string) =>
  (await engineRun((engine) => engine.run(openSessions))).sessions.some(
    (s) => s.id === id,
  )

const satisfaction = (page: Page) =>
  page.getByRole('region', { name: 'Satisfação' })

/** One Presente's reaction, by her name (#272), "Você" for Bruno (#346).
 * The name ends at a space or the end: `\b` is ASCII-only and never follows
 * the "ê" of "Você". */
const reactionOf = (page: Page, name: string) =>
  page.getByRole('group', { name: new RegExp(`^${name}(?:\\s|$)`) })

/** Her Nota of 1 to 10, open in every row (#272). */
async function rate(page: Page, name: string, n: number) {
  const reaction = reactionOf(page, name)
  // The shared scale (#923): each radio is "N de 5 estrelas".
  await reaction
    .getByRole('radio', { name: starsLabel(n), exact: true })
    .check()
}

/** Taps the first poster: the posters fold into that film (#2958). */
async function pickFirstFilm(page: Page) {
  const films = page.getByRole('region', { name: 'O que vocês viram?' })
  const poster = films.getByRole('listitem').first().getByRole('button')
  await reactHydrated(poster)
  await poster.click()
  await expect(films.getByRole('button', { name: 'Trocar' })).toBeFocused()
}

/** Her comment, under "comentar". */
async function commentOn(page: Page, name: string, text: string) {
  await reactionOf(page, name).getByText('comentar', { exact: true }).click()
  await page.getByLabel(`Comentário: ${name}`).fill(text)
}

test('the Dono closes a Session and the next one shows the satisfaction', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  const first = await openSession(['dono', 'rosa', 'quim'], '2026-11-19')
  await loginAsBruno(page)
  await snap(page, info, 'inicio')

  // The notice over Sessões leads to the ones to tell, and a tap there to its
  // Feedback (#2981).
  await tab(page, 'Sessões').click()
  await expect(page.getByRole('list', { name: 'Sessões' })).toBeVisible()
  await snap(page, info, 'sessoes')
  await page
    .getByRole('link', { name: /^\d+ Sess(ão|ões) para contar$/ })
    .click()
  await expect(page).toHaveURL(/\/sessoes\?filtro=para-contar$/)
  await page.locator(`a[href="/sessoes/${first}/contar"]`).click()
  await expect(page).toHaveURL(new RegExp(`/sessoes/${first}/contar$`))
  await snap(page, info, 'feedback-form')

  // Bruno and Quim loved the first film; Rosa did not.
  await pickFirstFilm(page)
  await expect(satisfaction(page)).toContainText(
    'Ninguém deste grupo está atrás dos outros',
  )
  await rate(page, 'Você', 10)
  await rate(page, 'Quim', 9)
  await commentOn(page, 'Quim', 'quero ver de novo')
  await rate(page, 'Rosa', 2)
  await snap(page, info, 'feedback-preenchido')
  await page.getByRole('button', { name: 'Gravar e fechar a Sessão' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Sim, gravar e fechar' })
    .click()

  await expect(page).toHaveURL(new RegExp(`/sessoes/${first}\\?feito=contada$`))
  // The told Session opens with the tape given back (#272).
  await expect(
    page.getByRole('region', { name: 'Sessão contada' }),
  ).toContainText('Você: deu 5')
  await snap(page, info, 'feedback-gravado')
  expect(await stillOpen(first)).toBe(false)
  // "O que assistir com essa turma?" opens Nova Sessão with the group
  // (#272): the search survives the server's round-trip.
  await page
    .getByRole('link', { name: 'O que assistir com essa turma?' })
    .click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?presentes=/)
  await expect(page.getByRole('checkbox', { name: 'Rosa' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Quim' })).toBeChecked()
  await page.goto('/feedback')
  await expect(page).toHaveURL(/\/sessoes\?filtro=para-contar$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Para contar' }),
  ).toBeVisible()
  await expect(page.locator(`a[href="/sessoes/${first}/contar"]`)).toHaveCount(
    0,
  )
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Sessões', exact: true })
    .click()
  // The told one has everyone's stars.
  await expect(page.locator(`a[href="/sessoes/${first}"]`)).toContainText(
    'Quim',
  )
  await expect(
    page.locator(`a[href="/sessoes/${first}"]`).getByText(starsLabel(9)),
  ).toBeAttached()

  // The same group again: Rosa left the first Session the least satisfied.
  const next = await openSession(['dono', 'rosa', 'quim'])
  await page.goto(`/sessoes/${next}/contar`)
  await pickFirstFilm(page)
  await expect(satisfaction(page)).toContainText('Rosa')
  await expect(satisfaction(page)).toContainText(
    /Nas últimas noites, Rosa gostou menos \(deu 1 estrela a .+\)\. A escolha puxa para o lado de Rosa\./,
  )
  await snap(page, info, 'feedback-satisfacao')
})

test('a relayed Relato, a film by its title, and a refusal in place', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  const id = await openSession(['dono', 'teo', 'iara'])
  await loginAsBruno(page)
  // The old address still reaches the form.
  await page.goto(`/feedback/${id}`)
  await expect(page).toHaveURL(new RegExp(`/sessoes/${id}/contar$`))

  // The search takes the film in place (#924): the posters give way to it.
  const field = page.getByRole('combobox', { name: /^Título ou ID do IMDb/ })
  const other = page.getByRole('button', { name: 'Outro título' })
  // The form is inert, and takes no key, until the page hydrates.
  await reactHydrated(other)
  await other.click()
  await reactHydrated(field)
  await field.fill('fronteira (2012)')
  await page.getByRole('option', { name: /^Fronteira II/ }).click()
  await expect(
    page.getByRole('paragraph').filter({ hasText: 'Fronteira II (2012)' }),
  ).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/sessoes/${id}/contar$`))

  // A comment with no reaction is refused on top, in place, and the
  // Session stays open.
  await commentOn(page, 'Teo', 'dormiu')
  await page.getByRole('button', { name: 'Gravar e fechar a Sessão' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Sim, gravar e fechar' })
    .click()
  await expect(page.getByRole('alert')).toContainText(
    'O comentário vai junto da Nota ou do Relato',
  )
  await expect(page).toHaveURL(new RegExp(`/sessoes/${id}/contar$`))
  await expect(page.getByLabel('Comentário: Teo')).toHaveValue('dormiu')
  await expect(
    page.getByRole('paragraph').filter({ hasText: 'Fronteira II (2012)' }),
  ).toBeVisible()
  await snap(page, info, 'feedback-recusa')
  expect(await stillOpen(id)).toBe(true)

  // Trocar brings the posters back, and another film takes its place.
  await page.getByLabel('Comentário: Teo').fill('')
  await page.getByRole('button', { name: 'Trocar', exact: true }).click()
  await other.click()
  await field.fill('Café Amargo')
  await page.getByRole('option', { name: /^Café Amargo/ }).click()
  await rate(page, 'Você', 8)
  // The Relato is folded in "não sei a nota": one scale per row (#1074).
  await snap(page, info, 'feedback-linha', reactionOf(page, 'Iara'))
  await reactionOf(page, 'Iara')
    .getByText('não sei a nota', { exact: true })
    .click()
  await reactionOf(page, 'Iara')
    .getByRole('radio', { name: 'gostou', exact: true })
    .check()
  await commentOn(page, 'Iara', 'riu muito')
  await page.getByRole('button', { name: 'Gravar e fechar a Sessão' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Sim, gravar e fechar' })
    .click()
  await expect(page).toHaveURL(new RegExp(`/sessoes/${id}\\?feito=contada$`))
  expect(await stillOpen(id)).toBe(false)

  // The form of a told Session says so, and leads to it (#272).
  await page.goto(`/sessoes/${id}/contar`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Esta Sessão já foi contada',
  )
  await expect(page.getByRole('link', { name: 'Ver a Sessão' })).toBeVisible()
  await snap(page, info, 'feedback-contada')
})

test('the Dono corrects a told Session, from the tape given back (#344)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  const id = await openSession(['dono', 'teo', 'iara'])
  await engineRun((engine) =>
    engine.run(
      recordFeedback({
        session: id,
        film: 'Café Amargo',
        ratings: ['dono=4'],
        reports: ['iara=gostou'],
        comments: ['iara=riu muito'],
      }),
      { owner: 'bruno' },
    ),
  )
  await loginAsBruno(page)
  await page.goto(`/sessoes/${id}`)
  await page
    .getByRole('region', { name: 'Sessão contada' })
    .getByRole('link', { name: 'Corrigir o que contei' })
    .click()
  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${id}/contar\\?corrigir=sim$`),
  )

  // The form comes with what was told, and saving replaces it.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Corrigir o que contei',
  )
  const iara = reactionOf(page, 'Iara')
  await expect(
    iara.getByRole('radio', { name: 'gostou', exact: true }),
  ).toBeChecked()
  await expect(page.getByLabel('Comentário: Iara')).toHaveValue('riu muito')
  await snap(page, info, 'feedback-corrigir')
  await expect(
    page
      .getByRole('region', { name: 'O que vocês viram?' })
      .getByRole('paragraph')
      .filter({ hasText: 'Café Amargo' }),
  ).toBeVisible()
  await rate(page, 'Você', 6)
  await page.getByRole('button', { name: 'Gravar a correção' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Sim, gravar a correção' })
    .click()
  await expect(page).toHaveURL(new RegExp(`/sessoes/${id}\\?feito=corrigida$`))
  await expect(page.getByText('Correção salva')).toBeVisible()
  await snap(page, info, 'sessao-corrigida')
  const told = await engineRun((engine) => engine.run(recordedFeedback(id)))
  expect(told?.reactions.find((r) => r.person === 'bruno')?.rating).toBe(6)
})

test('the home ends in her last Session: Contar como foi, and Refazer in one tap (#2944)', async ({
  page,
}, info) => {
  const name = `Refaz ${info.project.name}`
  const email = `refaz-${info.project.name}@example.org`
  const person = `refaz-${info.project.name}`
  await addOwner(name, email)
  const { id } = (
    await engineRun(
      (engine) =>
        engine.run(
          recommendSession({ attendees: [person], moods: ['leve'], count: 3 }),
          { owner: person },
        ),
      { FILMES_HOJE: '2026-11-19' },
    )
  ).session
  await loginAs(page, email)

  const last = page.getByRole('region', { name: 'Última Sessão' })
  await expect(
    last.getByRole('link', { name: 'Contar como foi' }),
  ).toHaveAttribute('href', `/sessoes/${id}/contar`)
  await snap(page, info, 'inicio-ultima-sessao')
  const again = last.getByRole('button', { name: /^Refazer/ })
  await reactHydrated(again)
  await again.click()

  await expect(page).toHaveURL(/\/sessoes\/2026-11-20-/)
  await page.goto('/')
  await expect(
    page.getByRole('region', { name: 'Sessão de hoje' }),
  ).toBeVisible()
  await expect(last.getByRole('link', { name: /^Ver/ })).toHaveAttribute(
    'href',
    `/sessoes/${id}`,
  )
})

test.describe('feedback validation', () => {
  test('closing needs a film, or nothing seen', async ({ page }) => {
    const id = await openSession(['dono'])
    await loginAsBruno(page)
    await page.goto(`/sessoes/${id}/contar`)

    const save = page.getByRole('button', { name: 'Gravar e fechar a Sessão' })
    const nothing = page.getByRole('button', { name: 'Não vi nada' })
    await reactHydrated(nothing)
    await expect(save).toHaveCount(0)
    expect(await stillOpen(id)).toBe(true)

    await nothing.click()
    await save.click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Sim, gravar e fechar' })
      .click()
    await expect(page).toHaveURL(new RegExp(`/sessoes/${id}\\?feito=contada$`))
    const told = await engineRun((engine) => engine.run(recordedFeedback(id)))
    expect(told?.chosen).toBe(null)
  })
})
