import { type Page } from '@playwright/test'
import {
  callPresente,
  expect,
  loginAs,
  ownOwner,
  ownPerson,
  pastTutorial,
  phoneSwipe,
  recommendNew,
  sessionLinkOn,
  snap,
  test,
  toStep,
} from './support'

async function acceptDeck(page: Page) {
  await pastTutorial(page)
  for (const [index, name] of ['Quero', 'Topo', 'Topo'].entries()) {
    await expect(
      page.getByText(`Filme ${index + 1} de 3`, { exact: true }).first(),
    ).toBeVisible()
    await page.getByRole('button', { name, exact: true }).click()
  }
}

test(
  'mixed voting keeps the guest ballot private and attributes the evening to the right people',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    const host = await ownOwner('Noite')
    const guest = await ownPerson('Visita', host.person)
    await loginAs(page, host.email)
    await page.goto('/sessoes/nova')
    await callPresente(page, guest.name)
    await toStep(page, 'grupo')
    await page.getByLabel('Quantos filmes').fill('3')
    await recommendNew(page)

    const link = await sessionLinkOn(page)
    await page.getByRole('link', { name: 'Votar', exact: true }).click()
    await phoneSwipe(page)
      .getByRole('button', { name: 'Votar por link' })
      .click()
    await acceptDeck(page)
    await expect(
      page.getByRole('heading', { name: 'Passe o celular para ' + guest.name }),
    ).toBeVisible()
    await snap(page, info, 'evening-handoff', phoneSwipe(page))
    const participant = await browser.newPage({ viewport: page.viewportSize() })
    try {
      await participant.goto(link)
      await expect(
        participant.getByRole('heading', { name: 'Quem é você?' }),
      ).toBeVisible()
      await expect(
        participant.getByRole('link', { name: host.name }),
      ).toHaveCount(0)
      await participant
        .getByRole('link', { name: guest.name, exact: true })
        .click()
      await participant.getByRole('link', { name: 'Votar nos filmes' }).click()
      // The first unanimous yes ends this mixed round immediately.
      await pastTutorial(participant)
      await expect(participant.getByRole('article')).not.toContainText(
        host.name,
      )
      await participant
        .getByRole('button', {
          name: info.project.name === 'mobile' ? 'Quero' : 'Topo',
          exact: true,
        })
        .click()
      await expect(participant.getByText('Os Votos fecharam.')).toBeVisible()
      await participant.reload()
      await expect(participant.getByText('Os Votos fecharam.')).toBeVisible()
      await expect(participant.getByText('Sua nota será mantida')).toHaveCount(
        0,
      )
      await expect(
        participant.getByText('Você topou', { exact: true }),
      ).toHaveCount(1)
      await snap(participant, info, 'mixed-closed')

      await page.reload()
      await page.getByRole('link', { name: 'Contar como foi' }).click()
      for (const [name, rating] of [
        ['Você', 9],
        [guest.name, 8],
      ] as const) {
        await page
          .getByRole('group', { name: new RegExp('^' + name) })
          .getByRole('radio', { name: 'Nota ' + rating, exact: true })
          .check()
      }
      await page
        .getByRole('button', { name: 'Gravar e fechar a Sessão' })
        .click()
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Sim, gravar e fechar' })
        .click()
      const receipt = page.getByRole('region', { name: 'Sessão contada' })
      await expect(receipt).toContainText('Você: deu 9 de 10')
      await page.reload()
      await expect(receipt).toContainText(guest.name + ': deu 8 de 10')
      await snap(page, info, 'mixed-receipt', receipt)
      await participant.reload()
      await expect(
        participant.getByRole('link', { name: 'Votar nos filmes' }),
      ).toHaveCount(0)
      await expect(participant.locator('body')).not.toContainText('deu 9 de 10')
      await expect(
        participant.getByRole('heading', { name: 'Essa Sessão já fechou' }),
      ).toBeVisible()
      await snap(participant, info, 'mixed-return')
    } finally {
      await participant.close()
    }
  },
)
