// The Feedback screen over the build, on the fixture copy (never the real
// filmes-dados). The Sessions are opened with the engine, as the Sessions
// screen (W1) will. The tests run at once on the same copy, so the one that
// reads the satisfaction has a group of its own, Bruno, Rosa and Quim, and
// the others Bruno, Teo and Iara (the satisfaction only counts Sessions
// shared with today's Presentes). `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import {
  openSessions,
  recommendSession,
  recordedFeedback,
  recordFeedback,
} from '@filmes/engine'
import { type Page } from '@playwright/test'
import { engineRun, expect, loginAsBruno, openVia, snap, test } from './support'

/** Opens a Session for `attendees`, as Bruno; gives its id. */
const openSession = async (attendees: string[]) =>
  (
    await engineRun((engine) =>
      engine.run(recommendSession({ attendees, count: 3 }), {
        owner: 'bruno',
      }),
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
async function rate(page: Page, name: string, n: string) {
  const reaction = reactionOf(page, name)
  // The shared 1–10 scale (#923): each radio is "Nota N".
  await reaction.getByRole('radio', { name: `Nota ${n}`, exact: true }).check()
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
  const first = await openSession(['dono', 'rosa', 'quim'])
  await loginAsBruno(page)
  await snap(page, info, 'inicio')

  // Sessões leads to its Feedback (the home shows only the latest, and the
  // other project opens its own at the same time).
  await openVia(page, 'Hoje', 'Sessões')
  await page.getByRole('link', { name: 'Para contar', exact: true }).click()
  await expect(page).toHaveURL(/\/sessoes\?filtro=para-contar$/)
  await page
    .getByRole('listitem')
    .filter({
      has: page.locator(`a[href="/sessoes/${first}"]`),
    })
    .getByRole('link', { name: 'Contar como foi' })
    .click()
  await expect(page).toHaveURL(new RegExp(`/sessoes/${first}/contar$`))
  await expect(satisfaction(page)).toContainText(
    'Ninguém deste grupo está atrás dos outros',
  )
  await snap(page, info, 'feedback-form')

  // Bruno and Quim loved the first film; Rosa did not.
  await page.locator('input[name="filme"]').first().check()
  await rate(page, 'Você', '10')
  await rate(page, 'Quim', '9')
  await commentOn(page, 'Quim', 'quero ver de novo')
  await rate(page, 'Rosa', '2')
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
  ).toContainText('Você: deu 10 de 10')
  await snap(page, info, 'feedback-gravado')
  expect(await stillOpen(first)).toBe(false)
  // "Pedir filme de novo com essa turma" opens Nova Sessão with the group
  // (#272): the search survives the server's round-trip.
  await page
    .getByRole('link', { name: 'Pedir filme de novo com essa turma' })
    .click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?presentes=/)
  await expect(page.getByRole('checkbox', { name: 'Rosa' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Quim' })).toBeChecked()
  await page.goto('/feedback')
  await expect(page).toHaveURL(/\/sessoes\?filtro=para-contar$/)
  await expect(page.locator(`a[href="/sessoes/${first}"]`)).toHaveCount(0)
  await page.getByRole('link', { name: 'Todas' }).click()
  await expect(page.locator(`a[href="/sessoes/${first}"]`)).toBeVisible()

  // The same group again: Rosa left the first Session the least satisfied.
  const next = await openSession(['dono', 'rosa', 'quim'])
  await page.goto(`/sessoes/${next}/contar`)
  await expect(satisfaction(page)).toContainText('Rosa')
  await expect(satisfaction(page)).toContainText(
    /Nas últimas noites, Rosa gostou menos \(deu 2 de 10 a .+\)\. A escolha puxa para o lado de Rosa\./,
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

  // The combobox takes the film in place (#924): its title shows, and the
  // form sends its id.
  const field = page.getByRole('combobox', { name: /^Título ou ID do IMDb/ })
  await page.getByLabel('Outro filme').check()
  await field.fill('fronteira (2012)')
  await page.getByRole('option', { name: /^Fronteira II/ }).click()
  await expect(page.locator('input[type="hidden"][name="busca"]')).toHaveValue(
    'tt9001903',
  )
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
  await expect(page.locator('input[type="hidden"][name="busca"]')).toHaveValue(
    'tt9001903',
  )
  await snap(page, info, 'feedback-recusa')
  expect(await stillOpen(id)).toBe(true)

  // Typed over, the field is a title again.
  await page.getByLabel('Comentário: Teo').fill('')
  await field.fill('Café Amargo')
  await rate(page, 'Você', '8')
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
  await rate(page, 'Você', '6')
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

test('the home asks how a Session from before today went; "Não vimos nada" removes it (#546)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one stale Session for both')
  const { id } = (
    await engineRun(
      (engine) =>
        engine.run(recommendSession({ attendees: ['dono'], count: 3 }), {
          owner: 'bruno',
        }),
      { FILMES_HOJE: '2026-11-19' },
    )
  ).session
  await loginAsBruno(page)

  const asked = page.getByRole('region', { name: 'Sessões para contar' })
  const card = asked
    .getByRole('article')
    .filter({ has: page.locator(`a[href="/sessoes/${id}/contar"]`) })
  await expect(card.getByRole('heading')).toHaveText(
    'Como foi a Sessão de ontem?',
  )
  await snap(page, info, 'inicio-como-foi')
  await card.getByRole('button', { name: 'Não vimos nada' }).click()

  await expect(page).toHaveURL(/\/$/)
  await expect(card).toHaveCount(0)
  expect(await stillOpen(id)).toBe(false)
})

test.describe('without the JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('the plain post comes back with the refusal', async ({ page }) => {
    const id = await openSession(['dono'])
    await loginAsBruno(page)
    await page.goto(`/sessoes/${id}/contar`)

    // No dialog before the JavaScript: the button posts (#936).
    await page.getByRole('button', { name: 'Gravar e fechar a Sessão' }).click()
    await expect(page).toHaveURL(
      new RegExp(`/sessoes/${id}/contar\\?erro=filme$`),
    )
    await expect(page.getByRole('alert')).toContainText(
      'Escolha o filme que vocês viram',
    )
    expect(await stillOpen(id)).toBe(true)
  })
})
