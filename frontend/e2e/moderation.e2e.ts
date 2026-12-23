// Moderação (#604, map #459) over the build, on the fixture copy: Nina,
// Otto, Rui and Lia sign up with their own Contas (open sign-up), so each has a public
// Perfil. Nina reports Otto's Perfil; Bruno, made admin on this copy, hides
// it from Operações' Denúncias; Nina no longer sees it, and Otto sees the
// notice on Meu gosto and on his Perfil. Rui blocks Lia: neither sees the
// other, Lia shows in Bloqueados, and Desbloquear undoes it. Only the
// desktop runs it (the projects share the copy).

import { type Browser, type Page } from '@playwright/test'
import {
  expect,
  loginAs,
  makeBrunoAdmin,
  openVia,
  section,
  snap,
  test,
} from './support'

/** A browser of her own, logged in with `email` (a new Conta the first
 * time). */
async function as(browser: Browser, email: string): Promise<Page> {
  const page = await browser.newPage()
  await loginAs(page, email)
  return page
}

/** Whether `page` finds the Perfil at `handle`: its page, or the 404. */
async function sees(page: Page, handle: string) {
  const response = await page.goto(`/u/${handle}`)
  return response?.status() === 200
}

/** The "⋯" of a Perfil opens its actions; a tap before the page hydrates opens
 * nothing, so it taps again until they are there. */
async function openMore(page: Page, name: string) {
  await expect(async () => {
    await page.getByRole('button', { name: `Mais sobre ${name}` }).click()
    await expect(page.getByRole('button', { name: 'Denunciar' })).toBeVisible({
      timeout: 1000,
    })
  }).toPass()
}

test('a Denúncia reaches the admins, who hide the Perfil; its author sees the notice', async ({
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the projects share the copy')
  makeBrunoAdmin()
  const otto = await as(browser, 'otto@example.org')
  const nina = await as(browser, 'nina@example.org')

  // Nina reports Otto's Perfil.
  await nina.goto('/u/otto')
  await expect(nina.getByRole('heading', { name: 'otto' })).toBeVisible()
  await openMore(nina, 'otto')
  await nina.getByRole('button', { name: 'Denunciar' }).click()
  const dialog = nina.getByRole('dialog', {
    name: 'Denunciar o Perfil de otto?',
  })
  await dialog.getByRole('radio', { name: 'Assédio' }).check()
  await dialog
    .getByRole('textbox', { name: 'O que aconteceu' })
    .fill('xinga quem comenta')
  await snap(nina, info, 'moderation-flag-dialog')
  await dialog.getByRole('button', { name: 'Enviar denúncia' }).click()
  await expect(nina.getByRole('status')).toHaveText(
    'Denúncia enviada. Os admins vão olhar.',
  )

  // Bruno, an admin, finds it in Operações and hides the Perfil.
  const bruno = await as(browser, 'bruno@example.org')
  await bruno.goto('/operacoes')
  const queue = section(bruno, 'Denúncias')
  const item = queue.getByRole('listitem', { name: 'Perfil de otto' })
  // The name from the e-mail is capitalized (#1109).
  await expect(item).toContainText('denunciado por Nina')
  await expect(item).toContainText('xinga quem comenta')
  await snap(bruno, info, 'moderation-queue', queue)
  await item.getByRole('button', { name: 'Ocultar perfil' }).click()
  await expect(queue).toContainText('Nenhuma denúncia aberta.')
  await expect(bruno.getByRole('status')).toContainText('Perfil ocultado')
  // The admin still sees it, with the notice.
  await bruno.goto('/u/otto')
  await expect(bruno.getByRole('alert')).toContainText(
    'Perfil oculto por um admin',
  )

  // Nina no longer sees it; Otto does, with the notice.
  expect(await sees(nina, 'otto')).toBe(false)
  await otto.goto('/meu-gosto')
  await expect(otto.getByRole('alert').first()).toContainText(
    'Um admin ocultou seu Perfil em 20 nov 2026: Assédio.',
  )
  await snap(otto, info, 'moderation-hidden-notice')
  expect(await sees(otto, 'otto')).toBe(true)
  for (const page of [nina, otto, bruno]) await page.close()
})

test('a Bloqueio hides both ways until Desbloquear', async ({
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the projects share the copy')
  const lia = await as(browser, 'lia@example.org')
  const rui = await as(browser, 'rui@example.org')

  await rui.goto('/u/lia')
  await openMore(rui, 'lia')
  await rui.getByRole('button', { name: 'Bloquear' }).click()
  const dialog = rui.getByRole('dialog', { name: 'Bloquear lia?' })
  await snap(rui, info, 'moderation-block-dialog')
  await dialog.getByRole('button', { name: 'Bloquear' }).click()

  // Bloqueados is its own screen under Amigos (#993).
  await expect(rui).toHaveURL(/\/amigos\/bloqueados\?moderacao=bloqueado$/)
  await expect(rui.getByRole('status')).toHaveText('Perfil bloqueado.')
  await expect(rui.getByRole('list', { name: 'Bloqueados' })).toContainText(
    'Lia',
  )
  await snap(rui, info, 'moderation-blocked')
  expect(await sees(rui, 'lia')).toBe(false)
  expect(await sees(lia, 'rui')).toBe(false)

  await openVia(rui, 'Amigos', 'Bloqueados')
  await rui.getByRole('button', { name: 'Desbloquear lia' }).click()
  await expect(rui.getByRole('status')).toHaveText('Perfil desbloqueado.')
  await expect(
    rui.getByRole('heading', { name: 'Você não bloqueou ninguém.' }),
  ).toBeVisible()
  expect(await sees(rui, 'lia')).toBe(true)
  expect(await sees(lia, 'rui')).toBe(true)
  for (const page of [rui, lia]) await page.close()
})
