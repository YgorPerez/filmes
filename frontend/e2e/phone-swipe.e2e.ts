// The same-phone swipe (#1482) over the build: Recomendar, and the
// Cartaz's Votar (#1530), open it, one Presente at a time, a turn each,
// the others' sins first (#1529), and the first film everyone said yes to
// is the match, tonight's film at once (#1511). Leaving keeps the turns:
// the Cartaz says "Voltar à votação" (#1530). Each test opens its Session with Pessoas of its own
// (#1054), so the engine never reuses another test's (#547).

import { personCreate, recommendSession } from '@filmes/engine'
import { type Page } from '@playwright/test'
import {
  callPresente,
  engineRun,
  ownName,
  expect,
  loginAs,
  loginAsBruno,
  ownOwner,
  ownPerson,
  pastTutorial,
  phoneSwipe,
  recommendNew,
  snap,
  test,
  toStep,
} from './support'

/** Sends Nova Sessão with `count` films and keeps the swipe it opens. */
async function recommendWithSwipe(page: Page, count: string) {
  await toStep(page, 'grupo')
  await page.getByLabel('Quantos filmes', { exact: false }).fill(count)
  await recommendNew(page, { swipe: true })
  await expect(page).toHaveURL(/[?&]feito=aberta(&|$)/u)
  await expect(phoneSwipe(page)).toBeVisible()
}

/** Her answer on the card, once its buttons are on (they are off while
 * a card leaves). */
const answerButton = (page: Page, name: 'Sim' | 'Não') =>
  phoneSwipe(page).getByRole('button', { name, exact: true, disabled: false })

const vote = (page: Page, name: 'Sim' | 'Não') =>
  answerButton(page, name).click()

test('two Presentes pass the phone until a match', async ({ page }) => {
  const guest = await ownPerson('Sofá')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await callPresente(page, guest.name)
  await recommendWithSwipe(page, '3')
  await expect(page.getByText('Quem começa?')).toBeVisible()
  const start = phoneSwipe(page).getByRole('button', {
    name: 'Começar com Bruno',
  })
  if (test.info().project.name === 'mobile') await start.tap()
  else await start.press('Enter')
  await pastTutorial(page)
  await vote(page, 'Sim')
  await phoneSwipe(page).getByRole('button', { name: 'Passar a vez' }).click()
  await expect(
    page.getByRole('heading', { name: `Passe o celular para ${guest.name}` }),
  ).toBeVisible()
  await expect(page.getByText('1 filme em comum')).toBeVisible()
  await page.getByRole('button', { name: `Sou ${guest.name}, começar` }).click()
  // Only Bruno's accepted film reaches her.
  await vote(page, 'Sim')
  await expect(page.getByRole('heading', { name: 'Deu match!' })).toBeVisible()
  await expect(page.getByText(`Bruno e ${guest.name} toparam.`)).toBeVisible()
  await page.getByRole('button', { name: 'Ver o Cartaz' }).click()
  await expect(phoneSwipe(page)).toHaveCount(0)
  // The match is tonight's film: the Votos closed.
  await expect(
    page.getByRole('heading', { name: 'Deu match', exact: true }),
  ).toBeVisible()
})

test('one Presente alone gets "Hoje é este!"', async ({ page }) => {
  const dona = await ownOwner('Sozinha')
  await loginAs(page, dona.email)
  await page.goto('/sessoes/nova')
  await recommendWithSwipe(page, '3')
  await pastTutorial(page)
  await expect(page.getByText('Quem começa?')).toHaveCount(0)
  await vote(page, 'Não')
  await vote(page, 'Sim')
  await expect(
    page.getByRole('heading', { name: 'Hoje é este!' }),
  ).toBeVisible()
  await expect(page.getByText(/toparam\./u)).toHaveCount(0)
  await page.getByRole('button', { name: 'Ver o Cartaz' }).click()
  await expect(
    page.getByRole('heading', { name: 'Deu match', exact: true }),
  ).toBeVisible()
})

test('Votar opens the turns, and leaving them is Voltar à votação', async ({
  page,
}) => {
  const guest = await ownPerson('Poltrona')
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  await callPresente(page, guest.name)
  await recommendWithSwipe(page, '3')
  await expect(phoneSwipe(page).getByText(/votar pelo link/)).toBeVisible()
  await phoneSwipe(page).getByRole('button', { name: 'Votação normal' }).click()
  await pastTutorial(page)
  await vote(page, 'Sim')
  await expect(
    phoneSwipe(page).getByText('Filme 2 de 3', { exact: true }).first(),
  ).toBeVisible()
  await phoneSwipe(page)
    .getByRole('link', { name: 'Sair e ver a lista' })
    .click()
  await expect(phoneSwipe(page)).toHaveCount(0)
  // The Cartaz keeps the turns: back at the card where Bruno stopped.
  const back = page.getByRole('link', { name: 'Voltar à votação' })
  await expect(back).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Votar', exact: true }),
  ).toHaveCount(0)
  await back.click()
  await expect(
    phoneSwipe(page).getByText('Filme 2 de 3', { exact: true }).first(),
  ).toBeVisible()
  await vote(page, 'Não')
  await vote(page, 'Não')
  await expect(
    page.getByRole('heading', { name: `Passe o celular para ${guest.name}` }),
  ).toBeVisible()
})

// Give each layout run its own account and write allowance.
async function sharedGroup(page: Page, ...guests: string[]) {
  const host = await ownOwner('Dora')
  await loginAs(page, host.email)
  for (const name of guests)
    await engineRun((engine) =>
      engine.run(personCreate({ name }), { owner: host.person }),
    )
  await page.goto('/sessoes/nova')
  for (const name of guests) await callPresente(page, name)
  return host.name
}

test(
  'the second Presente starts and passes back to the host',
  { tag: '@layout' },
  async ({ page }) => {
    const guest = ownName('Primeira')
    const host = await sharedGroup(page, guest)
    await recommendWithSwipe(page, '1')
    await expect(
      page.getByText(/A primeira pessoa recebe 8 filmes/u),
    ).toBeVisible()
    await expect(
      phoneSwipe(page).getByRole('button', { name: 'Votação normal' }),
    ).toBeInViewport()
    await snap(page, test.info(), 'shared-entry', phoneSwipe(page))
    const start = phoneSwipe(page).getByRole('button', {
      name: 'Começar com ' + guest,
    })
    if (test.info().project.name === 'mobile') await start.tap()
    else await start.click()
    await pastTutorial(page)
    await vote(page, 'Não')
    await expect(
      phoneSwipe(page).getByText('Filme 2 de 8', { exact: true }).first(),
    ).toBeVisible()
    await vote(page, 'Sim')
    await expect(
      phoneSwipe(page).getByText(/1 de 3 aceites sugeridos · Passar agora/u),
    ).toBeVisible()
    await phoneSwipe(page).getByRole('button', { name: 'Passar a vez' }).click()
    await expect(
      page.getByRole('heading', { name: 'Passe o celular para ' + host }),
    ).toBeVisible()
    await page
      .getByRole('button', { name: 'Sou ' + host + ', começar' })
      .click()
    await vote(page, 'Sim')
    await expect(
      page.getByRole('heading', { name: 'Deu match!' }),
    ).toBeVisible()
  },
)
test(
  'an intermediate refusal pauses the shared vote after a reload',
  { tag: '@layout' },
  async ({ page }) => {
    const second = ownName('Meio')
    const host = await sharedGroup(page, second, ownName('Fim'))
    await recommendWithSwipe(page, '3')
    const dialog = phoneSwipe(page)
    const choose = async (name: string) => {
      const button = dialog.getByRole('button', {
        name,
        exact: !name.startsWith('Começar com '),
      })
      if (test.info().project.name === 'mobile') await button.tap()
      else await button.press('Enter')
    }
    await choose('Começar com ' + host)
    await pastTutorial(page)
    await choose('Sim')
    await expect(
      dialog.getByText('Filme 2 de 11', { exact: true }).first(),
    ).toBeVisible()
    await snap(page, test.info(), 'shared-pass', dialog)
    await choose('Passar a vez')
    await choose('Sou ' + second + ', começar')
    await expect(
      dialog.getByText('Filme 1 de 1', { exact: true }).first(),
    ).toBeVisible()
    await page.reload()
    if (!(await dialog.isVisible()))
      await page.getByRole('link', { name: 'Voltar à votação' }).click()
    await choose('Não')
    await expect(dialog.getByText('Nenhum filme em comum')).toBeVisible()
    await snap(page, test.info(), 'shared-pause', dialog)
    await choose('Ver o Cartaz')
    await expect(dialog).toHaveCount(0)
  },
)

test('large groups see the real supply and capped goal before starting', async ({
  page,
}) => {
  const host = await ownOwner('Sala')
  await loginAs(page, host.email)
  const owner = { owner: host.person }
  const attendees = [host.person]
  for (let i = 1; i < 9; i++) {
    const guest = await engineRun((engine) =>
      engine.run(personCreate({ name: ownName('Convidado ' + i) }), owner),
    )
    attendees.push(guest.person)
  }
  for (const [size, goal] of [
    [6, 6],
    [9, 8],
    [2, 3],
  ] as const) {
    const { session } = await engineRun((engine) =>
      engine.run(
        recommendSession({
          attendees: attendees.slice(0, size),
          count: 5,
          ...(size === 2 && { maxDuration: 86 }),
        }),
        owner,
      ),
    )
    await page.goto('/sessoes/' + session.id)
    await page.getByRole('link', { name: 'Votar', exact: true }).click()
    await expect(phoneSwipe(page)).toContainText(
      size === 2
        ? 'Só 1 filme atende ao pedido'
        : 'A primeira pessoa recebe 20 filmes.',
    )
    if (size > 2)
      await expect(phoneSwipe(page)).toContainText(
        'Sugestão: aceite ' + goal + '.',
      )
  }
})
