import { starsLabel } from '@filmes/finder/stars'
import { editSessionAttendees } from '@filmes/engine'
import type { Browser, Page, TestInfo } from '@playwright/test'
import {
  callPresente,
  engineRun,
  expect,
  loginAs,
  openSessionMenu,
  ownName,
  reactHydrated,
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

function participantPage(browser: Browser, page: Page, info: TestInfo) {
  const { isMobile, hasTouch, userAgent, deviceScaleFactor } = info.project.use
  return browser.newPage({
    viewport: page.viewportSize(),
    isMobile,
    hasTouch,
    userAgent,
    deviceScaleFactor,
  })
}

async function acceptDeck(page: Page) {
  await pastTutorial(page)
  for (const [index, name] of ['Quero', 'Topo', 'Topo'].entries()) {
    await expect(
      page.getByText(`Título ${index + 1} de 3`, { exact: true }).first(),
    ).toBeVisible()
    await page.getByRole('button', { name, exact: true }).click()
  }
}

test(
  'mixed voting keeps the attendee ballot private and attributes the evening to the right people',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    const host = await ownOwner('Noite')
    const attendee = await ownPerson('Visita', host.person)
    await loginAs(page, host.email)
    await page.goto('/sessoes/nova')
    await callPresente(page, attendee.name)
    await toStep(page, 'ajuste')
    await page.getByLabel('Quantos títulos').fill('3')
    await recommendNew(page)

    const link = await sessionLinkOn(page)
    await page.getByRole('link', { name: 'Votar', exact: true }).click()
    await phoneSwipe(page)
      .getByRole('button', { name: 'Votar por link' })
      .click()
    await acceptDeck(page)
    await expect(
      page.getByRole('heading', {
        name: 'Passe o celular para ' + attendee.name,
      }),
    ).toBeVisible()
    await snap(page, info, 'evening-handoff', phoneSwipe(page))
    const participant = await participantPage(browser, page, info)
    try {
      await participant.goto(link)
      await expect(
        participant.getByRole('heading', { name: 'Quem é você?' }),
      ).toBeVisible()
      await expect(
        participant.getByRole('link', { name: host.name }),
      ).toHaveCount(0)
      await participant
        .getByRole('link', { name: attendee.name, exact: true })
        .click()
      await participant.getByRole('link', { name: 'Votar nos títulos' }).click()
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
        [attendee.name, 8],
      ] as const) {
        await page
          .getByRole('group', { name: new RegExp('^' + name) })
          .getByRole('radio', { name: starsLabel(rating), exact: true })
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
      await expect(receipt).toContainText('Você: deu 4,5')
      await page.reload()
      await expect(receipt).toContainText(attendee.name + ': deu 4')
      await snap(page, info, 'mixed-receipt', receipt)
      await participant.reload()
      await expect(
        participant.getByRole('link', { name: 'Votar nos títulos' }),
      ).toHaveCount(0)
      await expect(participant.locator('body')).not.toContainText('deu 4,5')
      await expect(
        participant.getByRole('heading', { name: 'Essa Sessão já fechou' }),
      ).toBeVisible()
      await snap(participant, info, 'mixed-return')
    } finally {
      await participant.close()
    }
  },
)

async function joinGuest(page: Page, link: string, name: string) {
  await page.goto(link)
  await page.getByText('Não estou na lista').click()
  const field = page.getByRole('textbox', { name: /Seu nome/ })
  await reactHydrated(field)
  await field.fill(name)
  await page.getByRole('button', { name: 'Entrar na noite' }).click()
  await page.getByRole('link', { name: 'Pular', exact: true }).click()
  await page.getByRole('link', { name: 'Voltar à lista' }).click()
  await expect(page.getByText('Você entrou como ' + name)).toBeVisible()
  await expect(
    page.getByRole('list', { name: 'Títulos da Sessão' }),
  ).toBeVisible()
}

test(
  'two guests join and give separate feedback after the draw',
  { tag: '@layout' },
  async ({ page, browser, context }, info) => {
    test.setTimeout(90000)
    const host = await ownOwner('Cinema')
    const attendee = await ownPerson('Sala', host.person)
    await loginAs(page, host.email)
    await page.goto('/sessoes/nova')
    await callPresente(page, attendee.name)
    await recommendNew(page)
    const link = await sessionLinkOn(page)
    const guests = []
    try {
      for (const [base, rating] of [
        ['Lia', 7],
        ['Bia', 8],
      ] as const) {
        const guest = await participantPage(browser, page, info)
        const name = ownName(base)
        guests.push({ guest, name, rating })
        await joinGuest(guest, link, name)
      }
      await page.reload()
      await (
        await openSessionMenu(page)
      )
        .getByRole('link', { name: 'Surpreenda-me' })
        .click()
      await page
        .getByRole('dialog', { name: 'Surpresa' })
        .getByRole('button', { name: 'Hoje é este' })
        .click()
      await expect(
        page.getByRole('region', { name: 'Hoje é este', exact: true }),
      ).toBeVisible()
      await page.getByRole('link', { name: 'Contar como foi' }).click()
      await context.grantPermissions(['clipboard-read', 'clipboard-write'])
      for (const { guest, name, rating } of guests) {
        await page.bringToFront()
        await page
          .getByRole('button', { name: 'Copiar link de ' + name })
          .click()
        await expect(
          page.getByText('Copiado. Agora mande para ' + name + '.'),
        ).toBeVisible()
        const personal = await page.evaluate(() =>
          navigator.clipboard.readText(),
        )
        await guest.goto(personal)
        await expect(guest.getByRole('heading', { level: 1 })).toContainText(
          name,
        )
        await guest
          .getByRole('button', { name: starsLabel(rating), exact: true })
          .click()
        await expect(guest.getByRole('status')).toHaveText(
          'Anotado: ' + starsLabel(rating),
        )
      }
      for (const { guest, rating } of guests) {
        await guest.getByRole('link', { name: 'Mudar' }).click()
        await expect(
          guest.getByRole('button', { name: starsLabel(rating), exact: true }),
        ).toHaveAttribute('aria-pressed', 'true')
      }
      await page.reload()
      for (const { name, rating } of guests)
        await expect(
          page.getByText(
            name + ' deu ' + starsLabel(rating) + ' pelo Como foi.',
          ),
        ).toBeVisible()
      await snap(page, info, 'guest-feedback')
    } finally {
      for (const { guest } of guests) await guest.close()
    }
  },
)

test(
  'removing an attendee invalidates the selection while the Session stays open',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    const host = await ownOwner('Equipe')
    const removed = await ownPerson('Rosa', host.person)
    const remaining = await ownPerson('Ana', host.person)
    await loginAs(page, host.email)
    await page.goto('/sessoes/nova')
    await callPresente(page, removed.name)
    await callPresente(page, remaining.name)
    await recommendNew(page)
    const link = await sessionLinkOn(page)
    const participant = await participantPage(browser, page, info)
    try {
      await participant.goto(link)
      await participant
        .getByRole('link', { name: removed.name, exact: true })
        .click()
      const vote = participant.getByRole('link', { name: 'Votar nos títulos' })
      await expect(vote).toBeVisible()
      const session = new URL(link).searchParams.get('sessao')!
      await engineRun((engine) =>
        engine.run(
          editSessionAttendees(session, [host.person, remaining.person]),
          { owner: host.person },
        ),
      )
      await participant.reload()
      await expect(
        participant.getByRole('heading', { name: 'Quem é você?' }),
      ).toBeVisible()
      await expect(vote).toHaveCount(0)
      await expect(
        participant.getByRole('link', { name: removed.name, exact: true }),
      ).toHaveCount(0)
      await participant
        .getByRole('link', { name: remaining.name, exact: true })
        .click()
      await expect(vote).toBeVisible()
    } finally {
      await participant.close()
    }
  },
)
