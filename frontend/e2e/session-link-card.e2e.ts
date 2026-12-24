// The Link da Sessão's preview (#1997, map #1993): a link-preview bot fetches the link with no session and runs no
// JavaScript. It reads the page's title and description and a card of tonight's posters, whose address carries a
// key that opens the card and nothing else; a redo draws a new card.

import { recommendSession } from '@filmes/engine'
import type { APIRequestContext, Page } from '@playwright/test'
import {
  engineRun,
  expect,
  loginAsBruno,
  ownPerson,
  sessionLinkOn,
  test,
} from './support'
import { BOT, jpegSize, metaOf } from './link-preview-tags'

/** Opens a Session of 3 films as Bruno with a Presente of this run and
 * gives its id, films and link, as the Cartaz's Chamar shares it. */
async function sharedSession(page: Page) {
  const { person } = await ownPerson('Cartão')
  const attendees = ['dono', person]
  const opened = await engineRun((engine) =>
    engine.run(recommendSession({ attendees, count: 3 }), { owner: 'bruno' }),
  )
  await loginAsBruno(page)
  await page.goto(`/sessoes/${opened.session.id}`)
  const link = new URL(await sessionLinkOn(page))
  return { person, attendees, opened, link }
}

/** The link's preview as a bot reads it, with no login. */
async function previewOf(request: APIRequestContext, link: URL) {
  const served = await request.get(`${link.pathname}${link.search}`, {
    headers: BOT,
  })
  expect(served.status()).toBe(200)
  expect(served.headers()['cache-control']).toMatch(/private, no-store/u)
  return metaOf(await served.text())
}

/** The card's address on the link's preview. */
const cardOf = async (request: APIRequestContext, link: URL) =>
  new URL((await previewOf(request, link)).get('og:image') ?? '')

test('a bot sees the Link da Sessão’s title, description and card', async ({
  page,
  request,
  baseURL,
}) => {
  const { opened, link } = await sharedSession(page)
  const meta = await previewOf(request, link)
  expect(meta.get('og:title')).toBe('Bruno chamou você pra escolher o que ver')
  expect(meta.get('og:description')).toMatch(
    /^Escolha com .* o que vocês vão ver/u,
  )
  expect(meta.get('og:url')).toBe(`${baseURL}/participar`)
  expect(meta.get('og:image:alt')).toMatch(
    /^Bruno chamou você pra escolher o que ver: /u,
  )
  const image = new URL(meta.get('og:image') ?? '')
  expect(image.pathname).toBe('/cartao/sessao.jpg')
  expect(image.searchParams.get('sessao')).toBe(opened.session.id)

  const card = await request.get(image.href)
  expect(card.status()).toBe(200)
  expect(card.headers()['content-type']).toBe('image/jpeg')
  expect(card.headers()['cache-control']).toMatch(/^private, /u)
  const jpeg = await card.body()
  expect(jpegSize(jpeg)).toEqual({ width: 1200, height: 630 })
  expect(jpeg.length).toBeLessThan(300_000)
})

test('the card’s key opens only the card, and the link’s key not the card', async ({
  page,
  request,
  baseURL,
}) => {
  const { person, opened, link } = await sharedSession(page)
  const voteKey = link.searchParams.get('chave') ?? ''
  const image = await cardOf(request, link)
  const cardKey = image.searchParams.get('chave') ?? ''
  expect(cardKey).not.toBe(voteKey)

  // A forged key differs from the card's in its last letter, whatever it is.
  const forged = `${cardKey.slice(0, -1)}${cardKey.endsWith('A') ? 'E' : 'A'}`
  for (const chave of [voteKey, forged, 'x']) {
    const wrong = new URL(image)
    wrong.searchParams.set('chave', chave)
    expect((await request.get(wrong.href)).status()).toBe(404)
  }

  // No vote and no Presente: the link with the card's key does not open.
  const asLink = new URL('/participar', baseURL)
  asLink.searchParams.set('sessao', opened.session.id)
  asLink.searchParams.set('chave', cardKey)
  asLink.searchParams.set('presente', person)
  const refused = await (
    await request.get(asLink.href, { headers: BOT })
  ).text()
  expect(refused).toContain('Esse link não abre')
  expect(metaOf(refused).get('og:image')).toMatch(/\/cartao\/finder\.jpg\?v=/u)
})

test('a redo that swaps a film draws a new card', async ({ page, request }) => {
  const { attendees, opened, link } = await sharedSession(page)
  const before = await cardOf(request, link)
  const [first, ...rest] = opened.films.map((film) => film.id)
  await engineRun((engine) =>
    engine.run(
      recommendSession({
        attendees,
        count: 3,
        session: opened.session.id,
        swap: [first ?? ''],
        keep: rest,
      }),
      { owner: 'bruno' },
    ),
  )
  const after = await cardOf(request, link)
  expect(after.searchParams.get('chave')).toBe(before.searchParams.get('chave'))
  expect(after.searchParams.get('v')).not.toBe(before.searchParams.get('v'))
  expect((await request.get(after.href)).status()).toBe(200)
})
