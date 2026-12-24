// The Como foi page (#581) over the build, on the fixture copy: Bruno
// copies a Presente's link on Contar como foi, she opens it without an
// account and gives her Nota in one tap, and a tampered key is refused.
// Each project has its own Presente, on the same copy.

import {
  addReaction,
  confirmTonight,
  recommendSession,
  recordedFeedback,
  sessionTonight,
} from '@filmes/engine'
import { engineRun, expect, loginAsBruno, snap, test } from './support'

test('a Presente opens her signed link and gives her Nota in one tap', async ({
  page,
  context,
  browser,
}, info) => {
  const [person, name] =
    info.project.name === 'desktop' ? ['teo', 'Teo'] : ['iara', 'Iara']
  const session = await engineRun(async (engine) => {
    const opened = await engine.run(
      recommendSession({ attendees: ['dono', person], count: 2 }),
      { owner: 'bruno' },
    )
    if (opened.exitCode !== 0) return opened
    const id = opened.output.session.id
    const tonight = await engine.run(sessionTonight(id))
    if (tonight.exitCode !== 0) return tonight
    const confirmed = await engine.run(
      confirmTonight({ session: id, film: tonight.output!.film }),
      { owner: 'bruno' },
    )
    return confirmed.exitCode === 0
      ? { exitCode: 0 as const, output: id }
      : confirmed
  })

  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}/contar`)
  await page.getByRole('button', { name: `Copiar link de ${name}` }).click()
  await expect(
    page.getByText(`Copiado. Agora mande para ${name}.`),
  ).toBeVisible()
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(new URL(link).pathname).toBe(`/como-foi/${session}/${person}`)

  // She has no account: a context of her own.
  const guest = await browser.newContext()
  try {
    const her = await guest.newPage()
    await her.goto(link)
    await expect(
      her.getByRole('heading', {
        name: new RegExp(`^Como foi .+, ${name}\\?$`, 'u'),
      }),
    ).toBeVisible()
    await snap(her, info, 'como-foi')
    await her
      .getByRole('button', { name: '4 de 5 estrelas', exact: true })
      .click()
    await expect(her.getByRole('status')).toHaveText('Anotado: 4 de 5 estrelas')
    await snap(her, info, 'como-foi-anotado')
    const told = await engineRun((engine) =>
      engine.run(recordedFeedback(session)),
    )
    expect(told?.reactions).toEqual([
      expect.objectContaining({ person, rating: 8 }),
    ])

    // A tampered key is refused: gone for good, 410 with the same page
    // (#939).
    const tampered = new URL(link)
    const key = tampered.searchParams.get('chave')!
    tampered.searchParams.set(
      'chave',
      `${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`,
    )
    const refused = await her.goto(tampered.href)
    expect(refused?.status()).toBe(410)
    await expect(
      her.getByRole('heading', { name: 'Este link expirou' }),
    ).toBeVisible()
  } finally {
    await guest.close()
  }
})

test('Contar como foi left open merges with the Nota she gave meanwhile (#1074)', async ({
  page,
  context,
  browser,
}, info) => {
  const [person, name] =
    info.project.name === 'desktop' ? ['teo', 'Teo'] : ['iara', 'Iara']
  const session = await engineRun(async (engine) => {
    const opened = await engine.run(
      recommendSession({ attendees: ['dono', person], count: 2 }),
      { owner: 'bruno' },
    )
    if (opened.exitCode !== 0) return opened
    const id = opened.output.session.id
    const tonight = await engine.run(sessionTonight(id))
    if (tonight.exitCode !== 0) return tonight
    const confirmed = await engine.run(
      confirmTonight({ session: id, film: tonight.output!.film }),
      { owner: 'bruno' },
    )
    return confirmed.exitCode === 0
      ? { exitCode: 0 as const, output: id }
      : confirmed
  })

  // Bruno opens Contar como foi and copies her link (the page stays open).
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}/contar`)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: `Copiar link de ${name}` }).click()
  await expect(
    page.getByText(`Copiado. Agora mande para ${name}.`),
  ).toBeVisible()
  const link = await page.evaluate(() => navigator.clipboard.readText())
  const guest = await browser.newContext()
  try {
    const her = await guest.newPage()
    await her.goto(link)
    await her
      .getByRole('button', { name: '3,5 de 5 estrelas', exact: true })
      .click()
    await expect(her.getByRole('status')).toHaveText(
      'Anotado: 3,5 de 5 estrelas',
    )
    // Mudar marks the Nota she gave.
    await her.getByRole('link', { name: 'Mudar' }).click()
    await expect(
      her.getByRole('button', { name: '0,5 de 5 estrelas', exact: true }),
    ).toBeVisible()
    await snap(her, info, 'como-foi-mudar')
    await expect(
      her.getByRole('button', { name: '3,5 de 5 estrelas', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await guest.close()
  }

  // Bruno's form, still open, records and keeps her Nota.
  await page
    .getByRole('group', { name: /^Você(?:\s|$)/u })
    .getByRole('radio', { name: '4,5 de 5 estrelas', exact: true })
    .check()
  await page.getByRole('button', { name: 'Gravar e fechar a Sessão' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Sim, gravar e fechar' })
    .click()
  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${session}\\?feito=contada`),
  )
  const told = await engineRun((engine) =>
    engine.run(recordedFeedback(session)),
  )
  expect(told?.reactions).toEqual([
    expect.objectContaining({ person: 'bruno', rating: 9 }),
    expect.objectContaining({ person, rating: 7 }),
  ])
})

test('Contar como foi opened after her Como foi is the plain form, her Nota shown as hers (#1074)', async ({
  page,
}, info) => {
  const [person, name] =
    info.project.name === 'desktop' ? ['teo', 'Teo'] : ['iara', 'Iara']
  const session = await engineRun(async (engine) => {
    const opened = await engine.run(
      recommendSession({ attendees: ['dono', person], count: 2 }),
      { owner: 'bruno' },
    )
    if (opened.exitCode !== 0) return opened
    const id = opened.output.session.id
    const tonight = await engine.run(sessionTonight(id))
    if (tonight.exitCode !== 0) return tonight
    const film = tonight.output!.film
    const confirmed = await engine.run(confirmTonight({ session: id, film }), {
      owner: 'bruno',
    })
    if (confirmed.exitCode !== 0) return confirmed
    // She gives her Nota on Como foi before Bruno opens Contar.
    const rated = await engine.run(
      addReaction({ session: id, person, film, rating: 7 }),
    )
    return rated.exitCode === 0 ? { exitCode: 0 as const, output: id } : rated
  })

  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}/contar`)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Contar como foi' }),
  ).toBeVisible()
  await expect(
    page.getByText(`${name} deu 3,5 de 5 estrelas pelo Como foi.`),
  ).toBeVisible()
  await snap(page, info, 'contar-parcial')
  await page
    .getByRole('group', { name: /^Você(?:\s|$)/u })
    .getByRole('radio', { name: '4,5 de 5 estrelas', exact: true })
    .check()
  await page.getByRole('button', { name: 'Gravar e fechar a Sessão' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Sim, gravar e fechar' })
    .click()
  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${session}\\?feito=contada`),
  )
  const told = await engineRun((engine) =>
    engine.run(recordedFeedback(session)),
  )
  expect(told?.partial).toBeUndefined()
  expect(told?.reactions).toEqual([
    expect.objectContaining({ person: 'bruno', rating: 9 }),
    expect.objectContaining({ person, rating: 7 }),
  ])
})
