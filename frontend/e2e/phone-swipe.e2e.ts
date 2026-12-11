// The same-phone swipe (#1482) over the build: Recomendar opens it over
// the new Cartaz, one Presente at a time on the same N films, and the
// first film everyone said yes to is the match, tonight's film at once
// (#1511). Each test opens its Session with Pessoas of its own
// (#1054), so the engine never reuses another test's (#547).

import { type Page } from '@playwright/test'
import {
  callPresente,
  expect,
  loginAs,
  loginAsBruno,
  ownOwner,
  ownPerson,
  pastTutorial,
  phoneSwipe,
  recommendNew,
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
  await pastTutorial(page)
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
  // Bruno: yes to the first film, no to the rest, then the hand-off.
  await vote(page, 'Sim')
  const handOff = page.getByRole('heading', {
    name: `Passe o celular para ${guest.name}`,
  })
  const no = answerButton(page, 'Não')
  for (let left = 0; left < 5; left++) {
    await expect(handOff.or(no)).toBeVisible()
    if (await handOff.isVisible()) break
    await no.click()
  }
  await expect(handOff).toBeVisible()
  await expect(
    page.getByRole('button', { name: `${guest.name} não está aqui` }),
  ).toBeVisible()
  await page.getByRole('button', { name: `Sou ${guest.name}, começar` }).click()
  // The same films, Bruno's yes first: hers on it is the match.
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
