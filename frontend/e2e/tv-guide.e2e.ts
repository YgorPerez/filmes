// Finder na sua TV (#4021): read with no login, the short address a TV's
// Downloader types, and the way in after joining a Casa (#4027).
import { createHousehold, setHouseholdLogin } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'

test('a visitor reads how to put Finder on a Fire TV', async ({ page }) => {
  await page.goto('/na-tv')
  const fireTv = page.getByRole('link', { name: /^Fire TV/ })
  await reactHydrated(fireTv)
  await fireTv.click()
  await page.getByRole('link', { name: /^Aparece “Fire OS”/ }).click()
  await expect(page).toHaveURL(/\/na-tv\?tv=fire-os$/)
  await expect(
    page.getByRole('heading', { name: 'Fire TV com Fire OS' }),
  ).toBeVisible()
  await expect(page.getByText('finder.temestudo.cloud/apk')).toBeVisible()
  // No title was watched whole on one in the fixture (#4028).
  await expect(page.getByText('Em teste', { exact: true })).toBeVisible()
  await page.goBack()
  await expect(
    page.getByRole('heading', { name: 'Qual é o sistema da sua Fire TV?' }),
  ).toBeVisible()
})

test('the short address leads to the stable APK with no login', async ({
  request,
}) => {
  const answer = await request.get('/apk', { maxRedirects: 0 })
  expect(answer.status()).toBe(302)
  expect(answer.headers()['location']).toBe('/android/estavel/Finder.apk')
  expect(answer.headers()['cache-control']).toBe('no-store')
})

test('who joins a Casa by its link is offered the guide once, and goes on to the profiles', async ({
  page,
  browser,
  baseURL,
}, info) => {
  const casa = await engineRun(async (engine) => {
    const as = { owner: 'bruno' }
    const made = await engine.run(createHousehold({ name: 'Sítio' }), as)
    if (made.exitCode !== 0) return made
    const { household } = made.output as { household: string }
    await engine.run(
      setHouseholdLogin(household, 'sitio-guia', 'uma senha da fixture'),
      as,
    )
    return made
  })
  await loginAsBruno(page)
  const shared = await page.request.post('/api/casa/compartilhar', {
    headers: { origin: baseURL! },
    data: { casa: casa.household },
  })
  expect(shared.status()).toBe(200)
  const { hash } = new URL(((await shared.json()) as { url: string }).url)

  const guest = await browser.newContext({ baseURL })
  const phone = await guest.newPage()
  const join = async () => {
    await phone.goto('/entrar-na-casa' + hash)
    const enter = phone.getByRole('button', { name: 'Entrar na Casa' })
    await reactHydrated(enter)
    await enter.click()
    await expect(offer).toBeVisible()
  }
  const offer = phone.getByRole('heading', { name: 'Quer o Finder na sua TV?' })
  const who = phone.getByRole('heading', { name: 'Quem vai assistir?' })
  try {
    await join()
    await snap(phone, info, 'convite-tv')
    await phone
      .getByRole('link', { name: 'Como colocar o Finder na TV' })
      .click()
    await expect(phone).toHaveURL(/\/na-tv$/)
    await expect(
      phone.getByRole('heading', { name: 'Finder na sua TV', exact: true }),
    ).toBeVisible()
    // The step came once: Back goes on to where joining leads.
    await phone.goBack()
    await expect(who).toBeVisible()

    await phone.goto('about:blank')
    await join()
    await phone.getByRole('button', { name: 'Agora não' }).click()
    await expect(who).toBeVisible()
  } finally {
    await guest.close()
  }
})
