// What a link preview reads (#1994, map #1993, ADR 0015): WhatsApp, Telegram, iMessage and Slack fetch a shared
// link without running JavaScript and without a login, and read the `<meta>` the server wrote. The root writes the
// site's defaults, with the default card (`rootPreview`); a page that has its own card writes its title, description
// and card over them (`linkPreview`), from what its loader read as a visitor. The tags are code, not a component, so
// the root's chunk stays small.

/** What every preview says of the site. */
export const SITE = {
  name: 'Finder',
  /** `/entrar`'s first line (#921), the site's description. */
  tagline:
    'O Finder escolhe o filme da noite para quem vai assistir junto, e diz por que cada um vai gostar.',
} as const

/** The browser's bar, the case's colour (`--color-case` of `ui/tokens.css`,
 * the manifest's `theme_color`), which the build writes in. */
export const THEME_COLOR = import.meta.env.FINDER_THEME_COLOR

/** A card's address: its route's path and what it shows. The path takes
 * `?v=` with a hash of what it shows, so the image changes when the card
 * does and an unchanged one is served from cache (`platform/card-image.ts`). */
export type CardImage = {
  /** The card route's path (`/cartao/...`). */
  readonly path: string
  /** Everything the card draws, as plain data: its hash is the `v`. A new
   * drawing of the same data bumps a `revision` in it. */
  readonly shows: unknown
}

/** What the default card shows: the tagline, under the brand. */
export const DEFAULT_CARD = {
  path: '/cartao/finder.jpg',
  shows: { revision: 1, tagline: SITE.tagline },
} as const satisfies CardImage

/** A short hash of `text` (cyrb53): the same on the server and in the
 * browser, which has no `node:crypto` in the page. Not a secret. */
const hash = (text: string) => {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** The `v` of a card that shows `shows`. */
export const cardVersion = (shows: unknown) => hash(JSON.stringify(shows))

/** The card's path with its `v`. */
const cardPath = (card: CardImage) =>
  `${card.path}?v=${cardVersion(card.shows)}`

/** A `<meta>` of the router's `head`. */
export type Meta =
  | { readonly title: string }
  | { readonly name: string; readonly content: string }
  | { readonly property: string; readonly content: string }

/** `path` on the site; `origin` is the site's address (`siteOrigin`). */
const whole = (origin: string, path: string) =>
  `${origin.replace(/\/$/, '')}${path}`

/** The card's tags: the image, its type, size and what it says. */
const cardTags = (
  origin: string,
  card: CardImage,
  alt: string,
): readonly Meta[] => [
  { property: 'og:image', content: whole(origin, cardPath(card)) },
  { property: 'og:image:type', content: 'image/jpeg' },
  { property: 'og:image:width', content: '1200' },
  { property: 'og:image:height', content: '630' },
  { property: 'og:image:alt', content: alt },
]

/** The site's preview, on every page (the root's `head`): a page with a
 * card of its own writes over each of these. `path` is the page's. */
export const rootPreview = (origin: string, path: string): readonly Meta[] => [
  { name: 'description', content: SITE.tagline },
  { name: 'theme-color', content: THEME_COLOR },
  { property: 'og:type', content: 'website' },
  { property: 'og:locale', content: 'pt_BR' },
  { property: 'og:site_name', content: SITE.name },
  // An index route's match ends in "/" (`/filme/tt1/`); the page's address
  // does not.
  { property: 'og:url', content: whole(origin, path.replace(/(.)\/$/, '$1')) },
  ...cardTags(origin, DEFAULT_CARD, `${SITE.name}: ${SITE.tagline}`),
  { name: 'twitter:card', content: 'summary_large_image' },
]

/** One page's preview, for its `head` (`head: ({ match, loaderData }) =>
 * ({ meta: [...linkPreview({ origin: match.context.origin, ... })] })`).
 * Only what a visitor with no Conta may see goes in: the bot that reads it
 * is one (ADR 0015). */
export const linkPreview = ({
  origin,
  path,
  title,
  description,
  card = DEFAULT_CARD,
  tab,
}: {
  /** The site's address, the root's `origin` in the route's context. */
  readonly origin: string
  /** The page's path, for `og:url`. */
  readonly path: string
  /** The card's title, without the app's name. */
  readonly title: string
  readonly description: string
  /** The page's card; the default card without one. */
  readonly card?: CardImage
  /** The tab's title, when the page's (`ui/page-pending.ts`) is not it. */
  readonly tab?: string
}): readonly Meta[] => [
  ...(tab === undefined ? [] : [{ title: tab }]),
  { name: 'description', content: description },
  { property: 'og:title', content: title },
  { property: 'og:description', content: description },
  { property: 'og:url', content: whole(origin, path) },
  ...cardTags(origin, card, `${title}: ${description}`),
]

/** The `<meta>` that keeps a page out of the search engines. */
const NOINDEX = { name: 'robots', content: 'noindex' } as const

/** The `head` of a page out of the search engines: one function for every
 * such page, so each costs the entry chunk a name, not a copy (#1995). */
export const noindexHead = () => ({ meta: [NOINDEX] })

/** What a loader that built its page's preview (`meta`) gives its `head`. */
type PreviewData = { readonly loaderData?: { readonly meta?: readonly Meta[] } }

/** The `head` of a page whose loader built its preview: the work stays in
 * the loader's chunk, out of the entry every page loads (#1995). */
export const previewHead = ({ loaderData }: PreviewData) => ({
  meta: [...(loaderData?.meta ?? [])],
})

/** `previewHead` for a page out of the search engines, also on its 404. */
export const noindexPreviewHead = ({ loaderData }: PreviewData) => ({
  meta: [NOINDEX, ...(loaderData?.meta ?? [])],
})
