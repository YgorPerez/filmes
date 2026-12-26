// Throwaway: the pictures of PR #3641, before and after.
import { mkdirSync } from 'node:fs'
import { expect, loginAsBruno, reactHydrated, test } from './support'

test('pictures', async ({ page }, info) => {
  test.setTimeout(120_000)
  const folder = process.env.SHOTS!
  mkdirSync(folder, { recursive: true })
  const snap = async (name: string) => {
    await page.waitForTimeout(500)
    await page.screenshot({
      path: `${folder}/${process.env.OF}-${info.project.name}-${name}.png`,
    })
    const small = await page.screenshot({ type: 'jpeg', quality: 55, scale: 'css' })
    const text = small.toString('base64')
    for (let i = 0; i < text.length; i += 4000)
      console.log(`IMG ${process.env.OF}-${info.project.name}-${name} ${text.slice(i, i + 4000)}`)
  }
  await loginAsBruno(page)
  for (const [show, ids] of [
    ['tt9347101', 'tt9349'],
    ['tt9347401', 'tt9347'],
  ] as const) {
    await page.goto('/serie/' + show)
    const range = page.getByRole('button', { name: /^Escolher faixa/ })
    await reactHydrated(range)
    await range.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await snap(show + '-1-seletores')
    await range.click()
    await snap(show + '-2-faixas')
    await page.getByRole('button', { name: 'Episódios 1 a 100', exact: true }).click()
    const card = (n: number) =>
      page.locator(`[id="${ids}${show === 'tt9347101' ? '1' : '0'}${String(n).padStart(3, '0')}"]`)
    for (let n = 1; n <= 100; n += n === 97 ? 3 : 8) {
      const there = await card(n).count()
      console.log(process.env.OF, info.project.name, show, n, there, await page.locator('li[id^="tt934"]').count())
      if (!there) await page.waitForTimeout(1000)
      await page.evaluate((id) => {
        document.getElementById(id)?.scrollIntoView({ block: 'center' })
      }, `${ids}${show === 'tt9347101' ? '1' : '0'}${String(n).padStart(3, '0')}`)
      await page.waitForTimeout(150)
    }
    await page.mouse.wheel(0, 700)
    await snap(show + '-3-depois-do-100')
    console.log(show, info.project.name, 'cards', await page.locator('li[id^="tt934"]').count(), 'faixa', await range.textContent())
    if (process.env.OF === 'after') {
      await page.goto('/serie/' + show + '#' + (await card(show === 'tt9347101' ? 288 : 999).getAttribute('id', { timeout: 100 }).catch(() => ids + (show === 'tt9347101' ? '1288' : '1177'))))
      await reactHydrated(range)
      await page.mouse.wheel(0, 9000)
      await snap(show + '-4-fim')
    }
  }
  await expect(page).toHaveURL(/serie/)
})
