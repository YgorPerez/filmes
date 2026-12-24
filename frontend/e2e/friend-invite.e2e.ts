// The Convite de amizade (#3201) over the build: she makes the link on
// Adicionar, a friend opens it signed out, signs in, comes back to it and
// accepts, and they follow each other. She cancels it, and it only opens her
// Perfil. No address the browser asks for carries the code.

import {
  addOwner,
  expect,
  googleLogin,
  loginAs,
  notice,
  ownName,
  snap,
  test,
} from './support'
import type { Page } from '@playwright/test'

const slugOf = (name: string) => name.toLowerCase().replaceAll(' ', '-')
const emailOf = (name: string) => `${slugOf(name)}@example.org`

/** Her link, as the QR's page has it. */
async function linkOn(page: Page) {
  await page.getByRole('button', { name: 'Mostrar meu QR' }).click()
  const dialog = page.getByRole('dialog')
  await expect(
    dialog.getByRole('img', { name: 'QR do seu convite' }),
  ).toBeVisible()
  const link = await dialog
    .getByRole('link', { name: 'Abrir o link' })
    .getAttribute('href')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  return link ?? ''
}

const sheetOf = (page: Page, name: string) =>
  page.getByRole('dialog', { name: `${name} convidou você` })

test('a friend opens her link, signs in, accepts, and they follow each other', async ({
  page,
  browser,
}, info) => {
  const inviter = ownName('Marta')
  const friend = ownName('Nuno')
  await addOwner(inviter, emailOf(inviter))
  await addOwner(friend, emailOf(friend))

  await loginAs(page, emailOf(inviter))
  await page.goto('/amigos?pessoa=')
  const link = await linkOn(page)
  expect(link).toContain(`/u/${slugOf(inviter)}#convite=`)
  const code = link.split('#convite=')[1] ?? ''
  await snap(page, info, 'convite-feito')

  const other = await browser.newContext()
  try {
    const guest = await other.newPage()
    const asked: string[] = []
    guest.on('request', (request) => {
      asked.push(request.url(), request.headers().referer ?? '')
    })
    await guest.goto(link)
    const sheet = sheetOf(guest, inviter)
    await expect(sheet).toBeVisible()
    await snap(guest, info, 'convite-aberto')
    await sheet.getByRole('button', { name: 'Aceitar' }).click()
    await expect(guest).toHaveURL(
      new RegExp(`/entrar\\?voltar=%2Fu%2F${slugOf(inviter)}$`),
    )
    await googleLogin(guest, emailOf(friend))
    await expect(guest).toHaveURL(new RegExp(`/u/${slugOf(inviter)}$`))
    await sheet.getByRole('button', { name: 'Aceitar' }).click()
    await expect(notice(guest)).toContainText(
      `Você e ${inviter} agora se seguem.`,
    )
    await expect(
      guest.getByRole('button', { name: 'Deixar de seguir' }),
    ).toBeVisible()
    await expect(sheet).toHaveCount(0)
    await snap(guest, info, 'convite-aceito')
    expect(asked.filter((text) => text.includes(code))).toEqual([])

    // She sees who accepted among her followers, and follows them.
    await page.goto(`/u/${slugOf(friend)}`)
    await expect(
      page.getByRole('button', { name: 'Deixar de seguir' }),
    ).toBeVisible()

    // Cancelled, the link only opens her Perfil.
    await page.goto('/amigos?pessoa=')
    await page.getByRole('button', { name: 'Cancelar convite' }).click()
    await expect(page.getByText(/^Convite cancelado/)).toBeVisible()
    const late = await other.browser()!.newContext()
    try {
      const stranger = await late.newPage()
      const read = stranger.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          response.url().includes('/_serverFn/'),
      )
      await stranger.goto(link)
      await read
      await expect(
        stranger.getByRole('heading', { level: 1, name: inviter }),
      ).toBeVisible()
      await expect(sheetOf(stranger, inviter)).toHaveCount(0)
    } finally {
      await late.close()
    }
  } finally {
    await other.close()
  }
})

test('who has a closed Perfil opens it to accept, or follows alone', async ({
  page,
  browser,
}, info) => {
  const inviter = ownName('Olga')
  const friend = ownName('Pedro')
  await addOwner(inviter, emailOf(inviter))
  await addOwner(friend, emailOf(friend))
  await loginAs(page, emailOf(inviter))
  await page.goto('/amigos?pessoa=')
  const link = await linkOn(page)

  const other = await browser.newContext()
  try {
    const guest = await other.newPage()
    await loginAs(guest, emailOf(friend))
    await guest.goto('/meu-gosto/conta')
    const toggle = guest.getByRole('switch', { name: 'Perfil público' })
    await toggle.click()
    await expect(toggle).not.toBeChecked()

    await guest.goto(link)
    const sheet = sheetOf(guest, inviter)
    await expect(sheet).toContainText('Seu Perfil está fechado.')
    await expect(
      sheet.getByRole('button', { name: 'Abrir meu Perfil e aceitar' }),
    ).toBeVisible()
    await snap(guest, info, 'convite-perfil-fechado')
    await sheet.getByRole('button', { name: 'Aceitar com ele fechado' }).click()
    await expect(notice(guest)).toContainText(`Você agora segue ${inviter}.`)
    await expect(
      guest.getByRole('button', { name: 'Deixar de seguir' }),
    ).toBeVisible()

    // A new invite, accepted by opening her Perfil.
    await page.goto('/amigos?pessoa=')
    await page.getByRole('button', { name: 'Cancelar convite' }).click()
    await expect(page.getByText(/^Convite cancelado/)).toBeVisible()
    await guest.goto('/')
    await guest.goto(await linkOn(page))
    await sheet
      .getByRole('button', { name: 'Abrir meu Perfil e aceitar' })
      .click()
    await expect(notice(guest)).toContainText(
      `Você e ${inviter} agora se seguem.`,
    )
    await page.goto(`/u/${slugOf(friend)}`)
    await expect(
      page.getByRole('button', { name: 'Deixar de seguir' }),
    ).toBeVisible()
  } finally {
    await other.close()
  }
})
