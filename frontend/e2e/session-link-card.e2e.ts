// The Link da Sessão's preview (#1997, map #1993): a link-preview bot fetches the link with no session and runs no
// JavaScript. It reads the page's title and description and a card of tonight's posters, whose address carries a
// key that opens the card and nothing else; a redo draws a new card.

import { recommendSession } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  ownPerson,
  sessionLinkOn,
  test,
} from './support'

/** The `<meta>` of the served HTML, by `property` or `name`. */
const metaOf = (html: string) => {
  const tags = new Map<string, string>()
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/g)) {
    const attrs = Object.fromEntries(
      [...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, key, value]) => [
        key,
        (value ?? '')
          .replaceAll('&quot;', '"')
          .replaceAll('&#x27;', "'")
          .replaceAll('&amp;', '&'),
      ]),
    )
    const key = attrs.property ?? attrs.name
    if (key && attrs.content !== undefined) tags.set(key, attrs.content)
  }
  return tags
}

/** A JPEG's width and height, from its frame header (SOF0 or SOF2). */
const jpegSize = (jpeg: Buffer) => {
  let at = 2
  while (at < jpeg.length) {
    const marker = jpeg.readUInt16BE(at)
    if (marker === 0xffc0 || marker === 0xffc2)
      return {
        width: jpeg.readUInt16BE(at + 7),
        height: jpeg.readUInt16BE(at + 5),
      }
    at += 2 + jpeg.readUInt16BE(at + 2)
  }
  return null
}

const BOT = { 'User-Agent': 'WhatsApp/2.23.20.0' }

test('a bot sees the Link da Sessão’s card, and its key opens nothing else', async ({
  page,
  request,
  baseURL,
}) => {
  const { person } = await ownPerson('Cartão')
  const attendees = ['dono', person]
  const opened = await engineRun((engine) =>
    engine.run(recommendSession({ attendees, count: 3 }), { owner: 'bruno' }),
  )
  await loginAsBruno(page)
  await page.goto(`/sessoes/${opened.session.id}`)
  const link = new URL(await sessionLinkOn(page))
  const voteKey = link.searchParams.get('chave') ?? ''

  /** The link's preview as a bot reads it, with no login. */
  const preview = async () => {
    const served = await request.get(`${link.pathname}${link.search}`, {
      headers: BOT,
    })
    expect(served.status()).toBe(200)
    expect(served.headers()['cache-control']).toMatch(/private, no-store/u)
    return metaOf(await served.text())
  }

  const meta = await preview()
  expect(meta.get('og:title')).toBe('Bruno chamou você pra escolher o filme')
  expect(meta.get('og:description')).toMatch(/^Escolha o filme com /u)
  expect(meta.get('og:url')).toBe(`${baseURL}/participar`)
  expect(meta.get('og:image:alt')).toMatch(
    /^Bruno chamou você pra escolher o filme: /u,
  )
  const image = new URL(meta.get('og:image') ?? '')
  expect(image.pathname).toBe('/cartao/sessao.jpg')
  expect(image.searchParams.get('sessao')).toBe(opened.session.id)
  const cardKey = image.searchParams.get('chave') ?? ''
  expect(cardKey).not.toBe(voteKey)

  const card = await request.get(image.href)
  expect(card.status()).toBe(200)
  expect(card.headers()['content-type']).toBe('image/jpeg')
  expect(card.headers()['cache-control']).toMatch(/^private, /u)
  const jpeg = await card.body()
  expect(jpegSize(jpeg)).toEqual({ width: 1200, height: 630 })
  expect(jpeg.length).toBeLessThan(300_000)

  // A forged key, or the voting link's, never opens the card.
  for (const chave of [voteKey, `${cardKey.slice(0, -1)}A`, 'x']) {
    const wrong = new URL(image)
    wrong.searchParams.set('chave', chave)
    expect((await request.get(wrong.href)).status()).toBe(404)
  }

  // The card's key opens no vote and no Presente: the link does not open.
  const asLink = new URL('/participar', baseURL)
  asLink.searchParams.set('sessao', opened.session.id)
  asLink.searchParams.set('chave', cardKey)
  asLink.searchParams.set('presente', person)
  const refused = await request.get(asLink.href, { headers: BOT })
  expect(await refused.text()).toContain('Esse link não abre')
  expect(metaOf(await refused.text()).get('og:image')).toMatch(
    /\/cartao\/finder\.jpg\?v=/u,
  )

  // A redo that swaps a film draws a new card.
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
  const redone = new URL((await preview()).get('og:image') ?? '')
  expect(redone.searchParams.get('chave')).toBe(cardKey)
  expect(redone.searchParams.get('v')).not.toBe(image.searchParams.get('v'))
  expect((await request.get(redone.href)).status()).toBe(200)
})
