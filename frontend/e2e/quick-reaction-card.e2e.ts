// The Como foi link's preview (#1998, map #1993): a link-preview bot fetches a Presente's Como foi link with no
// session. With the night's film it reads "Como foi <filme>?" and a card of the film alone, whose address carries
// neither the link's key nor her name; without a film, or with a key that no longer opens, it reads the default card
// and no film. `/participar` with no Sessão previews "Tem um código de Sessão?".

import {
  confirmTonight,
  recommendSession,
  sessionTonight,
} from '@filmes/engine'
import type { APIRequestContext, BrowserContext, Page } from '@playwright/test'
import { BOT, jpegSize, metaOf } from './link-preview-tags'
import {
  engineRun,
  expect,
  loginAsBruno,
  ownPerson,
  reactHydrated,
  test,
} from './support'

/** A Session of Bruno's with a Presente of this run, its film confirmed or
 * not, and her Como foi link as Contar como foi copies it. */
async function comoFoiLink(
  page: Page,
  context: BrowserContext,
  confirmed: boolean,
) {
  const { person, name } = await ownPerson('Cartão Como foi')
  const opened = await engineRun((engine) =>
    engine.run(recommendSession({ attendees: ['dono', person], count: 2 }), {
      owner: 'bruno',
    }),
  )
  const session = opened.session.id
  const tonight = await engineRun((engine) =>
    engine.run(sessionTonight(session)),
  )
  const film = confirmed ? (tonight?.film ?? null) : null
  if (film)
    await engineRun((engine) =>
      engine.run(confirmTonight({ session, film }), { owner: 'bruno' }),
    )
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}/contar`)
  // The links wait for a film (#2982). One only picked is not yet written, so
  // whoever opens the link still sees none.
  if (!film) {
    const poster = page
      .getByRole('region', { name: 'O que vocês viram?' })
      .getByRole('listitem')
      .first()
      .getByRole('button')
    await reactHydrated(poster)
    await poster.click()
  }
  await page.getByRole('button', { name: `Copiar link de ${name}` }).click()
  await expect(
    page.getByText(`Copiado. Agora mande para ${name}.`),
  ).toBeVisible()
  const link = new URL(
    await page.evaluate(() => navigator.clipboard.readText()),
  )
  return { link, film, name }
}

/** The page's preview as a bot reads it, with no login. */
async function previewOf(request: APIRequestContext, link: URL) {
  const served = await request.get(`${link.pathname}${link.search}`, {
    headers: BOT,
  })
  return { status: served.status(), meta: metaOf(await served.text()) }
}

test('a bot sees the Como foi link’s film and its card', async ({
  page,
  context,
  request,
  baseURL,
}) => {
  const { link, film, name } = await comoFoiLink(page, context, true)
  const { status, meta } = await previewOf(request, link)
  expect(status).toBe(200)
  expect(meta.get('og:title')).toMatch(/^Como foi .+\?$/u)
  expect(meta.get('og:description')).toBe('Dá a nota em 1 toque')
  expect(meta.get('og:url')).toBe(`${baseURL}${link.pathname}`)
  expect(meta.get('og:image:alt')).toBe(
    `${meta.get('og:title')}: Dá a nota em 1 toque`,
  )
  const image = new URL(meta.get('og:image') ?? '')
  expect(image.pathname).toBe('/cartao/como-foi.jpg')
  expect(image.searchParams.get('filme')).toBe(film)
  // The card's address opens nothing: no key and no Presente in it.
  const key = link.searchParams.get('chave') ?? ''
  expect(image.href).not.toContain(key)
  expect(image.href).not.toContain(link.pathname.split('/').at(-1) ?? '')
  expect(meta.get('og:title')).not.toContain(name)

  const card = await request.get(image.href)
  expect(card.status()).toBe(200)
  expect(card.headers()['content-type']).toBe('image/jpeg')
  expect(card.headers()['cache-control']).toBe('public, max-age=86400')
  const jpeg = await card.body()
  expect(jpegSize(jpeg)).toEqual({ width: 1200, height: 630 })
  expect(jpeg.length).toBeLessThan(300_000)
})

/** The default card and no film named, as the root writes it. */
const expectDefault = (meta: Map<string, string>) => {
  expect(meta.get('og:image')).toMatch(/\/cartao\/finder\.jpg\?v=\w+$/u)
  expect(meta.get('og:title')).toBeUndefined()
  expect(meta.get('og:image:alt')).toMatch(/^Finder: /u)
}

test('a Como foi link without a film, or expired, gets the default card', async ({
  page,
  context,
  request,
}) => {
  const { link } = await comoFoiLink(page, context, false)
  const waiting = await previewOf(request, link)
  expect(waiting.status).toBe(200)
  expectDefault(waiting.meta)

  const tampered = new URL(link)
  const key = tampered.searchParams.get('chave') ?? ''
  tampered.searchParams.set(
    'chave',
    `${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`,
  )
  const expired = await previewOf(request, tampered)
  expect(expired.status).toBe(410)
  expectDefault(expired.meta)
})

test('a film the Catálogo lacks has no Como foi card', async ({ request }) => {
  const card = await request.get('/cartao/como-foi.jpg?filme=tt1')
  expect(card.status()).toBe(404)
})

test('/participar without a Sessão previews “Tem um código de Sessão?”', async ({
  request,
  baseURL,
}) => {
  const { meta } = await previewOf(request, new URL('/participar', baseURL))
  expect(meta.get('og:title')).toBe('Tem um código de Sessão?')
  expect(meta.get('og:description')).toMatch(/^Digite as 6 letras/u)
  expect(meta.get('og:url')).toBe(`${baseURL}/participar`)
  expect(meta.get('og:image')).toMatch(/\/cartao\/finder\.jpg\?v=\w+$/u)
})
