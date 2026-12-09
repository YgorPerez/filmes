import {
  listSessions,
  recommendSession,
  recordedFeedback,
  recordFeedback,
} from '@filmes/engine'
import type { Page } from '@playwright/test'
import {
  callPresente,
  engineRun,
  expect,
  loginAsBruno,
  snap,
  test,
} from './support'

test.describe.configure({ mode: 'default' })

const owner = { owner: 'bruno' }

async function openSession() {
  const opened = await engineRun((engine) =>
    engine.run(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      owner,
    ),
  )
  return opened.session.id
}

const sessionDetails = async (id: string) =>
  (await engineRun((engine) => engine.run(listSessions))).sessions.find(
    (session) => session.id === id,
  )

async function replaceIaraWithTeo(page: Page) {
  // In the head of an open Session, not repeated in the ⋯ menu (#934);
  // a told one has it in the menu.
  const head = page
    .locator('main header')
    .getByRole('link', { name: 'Pessoas' })
  if ((await head.count()) > 0) await head.click()
  else {
    await page.getByLabel('Mais ações da Sessão').click()
    await page.getByRole('link', { name: 'Editar Presentes' }).click()
  }
  await page.getByRole('checkbox', { name: 'Iara' }).uncheck()
  await callPresente(page, 'Teo')
}

test('editing the Presentes of an open Session makes a new version', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  const id = await openSession()
  await loginAsBruno(page)
  await page.goto(`/sessoes/${id}`)
  await snap(page, info, 'open-before')
  await replaceIaraWithTeo(page)
  await snap(page, info, 'edit-attendees')
  await page
    .getByRole('button', { name: 'Refazer com estes Presentes' })
    .click()

  await expect(page.locator('main header')).toContainText('Você e Teo')
  expect(await sessionDetails(id)).toMatchObject({
    attendees: ['bruno', 'teo'],
    version: 2,
  })
  await snap(page, info, 'open-after')
})

test('editing the Presentes of a told Session opens the correction', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  const id = await openSession()
  await engineRun((engine) =>
    engine.run(
      recordFeedback({
        session: id,
        film: 'Café Amargo',
        ratings: ['bruno=4', 'iara=4'],
      }),
      owner,
    ),
  )
  await loginAsBruno(page)
  await page.goto(`/sessoes/${id}`)
  await snap(page, info, 'told-before')
  await replaceIaraWithTeo(page)
  await page.getByRole('button', { name: 'Continuar para a correção' }).click()

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Corrigir o que contei',
  )
  await expect(page.getByRole('group', { name: /^Iara/ })).toHaveCount(0)
  expect(await sessionDetails(id)).toMatchObject({
    attendees: ['bruno', 'iara'],
  })
  await expect(
    page
      .getByRole('group', { name: /^Você/ })
      .getByRole('radio', { name: 'Nota 8', exact: true }),
  ).toBeChecked()
  await page
    .getByRole('group', { name: /^Teo/ })
    .getByRole('radio', { name: 'Nota 9', exact: true })
    .check()
  await snap(page, info, 'told-correction')
  await page.getByRole('button', { name: 'Gravar a correção' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Sim, gravar a correção' })
    .click()

  await expect(page.getByText('Correção salva')).toBeVisible()
  expect(await sessionDetails(id)).toMatchObject({
    attendees: ['bruno', 'teo'],
  })
  const feedback = await engineRun((engine) => engine.run(recordedFeedback(id)))
  expect(
    feedback?.reactions.map(({ person, rating }) => [person, rating]),
  ).toEqual([
    ['bruno', 8],
    ['teo', 9],
  ])
  await snap(page, info, 'told-after')
})

test.describe('the Cartaz head at 390px (#1090)', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('names every Presente whole, each a link to her page', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'one project is enough')
    const id = await openSession()
    await loginAsBruno(page)
    await page.goto(`/sessoes/${id}`)
    const head = page.locator('main header')
    const iara = head.getByRole('link', { name: 'Iara' })
    await expect(head.getByRole('link', { name: 'Você' })).toBeVisible()
    await expect(iara).toBeVisible()
    // Whole: the line wraps inside the phone, never cut.
    const line = iara.locator('xpath=ancestor::p[1]')
    expect(await line.evaluate((p) => p.scrollWidth <= p.clientWidth)).toBe(
      true,
    )
    await snap(page, info, 'head-390')
    await iara.click()
    await expect(page).toHaveURL(/\/pessoas\/iara$/u)
  })

  test.describe('without the JavaScript', () => {
    test.use({ javaScriptEnabled: false })

    test('Mostrar QR opens the Link da Sessão and Compartilhar shows it', async ({
      page,
    }, info) => {
      test.skip(info.project.name !== 'desktop', 'one project is enough')
      const id = await openSession()
      await loginAsBruno(page)
      await page.goto(`/sessoes/${id}`)
      await page.getByText('Compartilhar', { exact: true }).click()
      const field = page.getByRole('textbox', {
        name: 'Link para os Presentes',
      })
      await expect(field).toBeVisible()
      const link = await field.inputValue()
      expect(link).toContain('/participar')
      await expect(
        page.getByRole('link', { name: 'Mostrar QR' }),
      ).toHaveAttribute('href', link)
      await snap(page, info, 'head-390-nojs')
      await page.getByRole('link', { name: 'Mostrar QR' }).click()
      await expect(page).toHaveURL(/\/participar/u)
    })
  })
})
