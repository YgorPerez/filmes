// The page's rhythm (#2938): on a phone, every screen's last block ends where
// the frame's "Relatar problema" (#2928) starts, and that button ends one
// section gap above the tab bar, whatever the screen.

import { expect, loginAsBruno, snap, test } from './support'

const SCREENS = [
  '/',
  '/explorar',
  '/voce',
  '/voce/ajustes',
  '/voce/sobre',
  '/amigos',
  '/filme/tt9000101',
  '/sessoes',
  '/listas',
  '/diario',
  '/meu-gosto',
  '/casas',
  '/reproducao',
  '/notas',
  '/lancamentos',
  '/estatisticas',
  '/creditos',
]

test(
  'every screen ends at the report button, one section gap above the tab bar',
  { tag: '@layout' },
  async ({ page }, info) => {
    test.skip(info.project.name === 'desktop', 'the tab bar is at the top')
    await loginAsBruno(page)
    // Short enough for every screen to scroll to its end.
    await page.setViewportSize({ width: 412, height: 360 })
    const ends: Record<string, { page: number; button: number }> = {}
    for (const path of SCREENS) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      ends[path] = await page.evaluate(() => {
        scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })
        const bar = document.querySelector('[data-tab-bar] nav')!
        const report = document
          .querySelector('[data-app-frame] > [data-report]')!
          .getBoundingClientRect()
        // What is seen in the page: words, pictures, fields and boxes, and
        // the whole of a link or a button, which a finger takes.
        const seen = [...document.querySelectorAll('#conteudo *')].filter(
          (el) =>
            el.checkVisibility() &&
            !el.closest('.sr-only') &&
            (el.matches('a, button, img, svg, input') ||
              getComputedStyle(el).borderBottomWidth !== '0px' ||
              [...el.childNodes].some(
                (node) => node.nodeType === 3 && node.nodeValue?.trim(),
              )),
        )
        const last = Math.max(
          ...seen.map((el) => el.getBoundingClientRect().bottom),
        )
        return {
          page: Math.round(report.top - last),
          button: Math.round(bar.getBoundingClientRect().top - report.bottom),
        }
      })
      await snap(page, info, `end${path.replaceAll('/', '_')}`)
    }
    // The page's height is whole pixels and its text's is not, so an end can
    // round one off.
    const off = Object.entries(ends).filter(
      ([, { page, button }]) => Math.abs(page) > 1 || Math.abs(button - 32) > 1,
    )
    expect(off).toEqual([])
  },
)
