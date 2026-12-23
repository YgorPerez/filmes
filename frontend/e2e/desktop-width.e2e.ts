// The desktop's width (#2962, map #2937 D36): at 1440 and 1920px a page has
// something in the right half of its column on most of its height, starts on
// the bar's left edge and never scrolls sideways.

import { createHousehold, follow, listCreate } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  test,
  writeWatch,
} from './support'

/** Every page is measured, also after one that is off. */
const expectAll = expect.configure({ soft: true })

const FILMS = ['tt9000101', 'tt9000102', 'tt9000103', 'tt9000201', 'tt9000202']

const PAGES = [
  '/',
  '/explorar',
  '/filme/tt9000101',
  '/filme/tt9055801',
  '/filme/tt9055801#elenco',
  '/serie/tt9050703',
  '/diario',
  '/amigos',
  '/listas',
  '/u/bruno',
  '/u/bruno/seguindo',
  '/voce',
  '/voce/ajustes',
  '/voce/perfil',
  '/voce/sobre',
  '/reproducao',
  '/meu-gosto',
  '/meu-gosto?aba=notas',
  '/meu-gosto/conta',
  '/meu-gosto/dados',
  '/meu-gosto/como-escolhe',
  '/meu-gosto/importar',
  '/pessoas',
  '/pessoas/bruno/comparar/quim',
  '/estatisticas?ano=tudo',
  '/casas',
  '/casas/casa-do-bruno',
  '/creditos',
  '/termos',
  '/privacidade',
]

type Box = { left: number; right: number; top: number; bottom: number }

/** Everything the page draws in its content, the left edge of its texts and
 * of the bar's logo, and how far it scrolls sideways. */
const drawn = () => {
  const content = [...document.querySelectorAll('#conteudo *')].filter(
    (el) => el.checkVisibility() && !el.closest('.sr-only'),
  )
  const texts = content
    .flatMap((el) => [...el.childNodes])
    .filter((node) => node.nodeType === 3 && node.nodeValue?.trim())
    .flatMap((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return [...range.getClientRects()]
    })
  const boxes = content
    .filter(
      (el) =>
        el.matches('img, svg, input, button') ||
        getComputedStyle(el).borderBottomWidth !== '0px',
    )
    .map((el) => el.getBoundingClientRect())
  const logo = [...document.querySelectorAll('svg')]
    .filter((svg) => !svg.closest('#conteudo') && svg.checkVisibility())
    .map((svg) => svg.getBoundingClientRect())
    .find((rect) => rect.width > 40)
  return {
    rects: [...texts, ...boxes].map((rect): Box => rect.toJSON()),
    left: Math.min(...texts.map((rect) => rect.left)),
    bar: logo?.left ?? 0,
    sideways: document.documentElement.scrollWidth - innerWidth,
  }
}

/** The share of the page's height with content that has some of it past the
 * middle of the window. */
function rightShare(rects: Box[], width: number): number {
  const end = Math.max(...rects.map((rect) => rect.bottom))
  const lines = Array.from({ length: Math.ceil(end / 8) }, (_, n) =>
    rects.filter((rect) => rect.top <= n * 8 && rect.bottom > n * 8),
  ).filter((line) => line.length > 0)
  const used = lines.filter((line) =>
    line.some((rect) => rect.right > width / 2 + 40),
  )
  return used.length / lines.length
}

test('no page leaves half of the desktop empty', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'the phone has one column')
  test.setTimeout(90_000)
  // Vera's first login gives her the Perfil that Bruno follows.
  await loginAs(page, 'vera@example.org')
  await page.context().clearCookies()
  await loginAsBruno(page)
  const bruno = { owner: 'bruno' }
  await engineRun((engine) => engine.run(follow({ handle: 'vera' }), bruno))
  for (const name of ['Casa da praia', 'Vôlei de domingo'])
    await engineRun((engine) => engine.run(createHousehold({ name }), bruno))
  for (const film of FILMS)
    await writeWatch('bruno', { film, watched: '2026-11-10', rating: 8 })
  for (const owner of ['bruno', 'vera'])
    for (const title of ['Domingo à tarde', 'Para ver com chuva', 'Clássicos'])
      await engineRun((engine) =>
        engine.run(
          listCreate({ title, items: FILMS.map((film) => ({ film })) }),
          { owner },
        ),
      )
  for (const path of PAGES) {
    await page.goto(path)
    for (const width of [1440, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      // The columns of a long list follow the window a frame later.
      await expectAll
        .poll(
          async () => rightShare((await page.evaluate(drawn)).rects, width),
          {
            message: `${path} at ${width}`,
            timeout: 3000,
          },
        )
        .toBeGreaterThanOrEqual(0.5)
      const { sideways, left, bar } = await page.evaluate(drawn)
      // Up to the padding of a card or an avatar's initial.
      expectAll(
        Math.abs(left - bar),
        `${path} at ${width}`,
      ).toBeLessThanOrEqual(20)
      expectAll(sideways, `${path} at ${width}`).toBeLessThanOrEqual(0)
    }
  }
})
