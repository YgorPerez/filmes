import { rootPreview, SITE, type Meta } from '#/ui/link-preview'

// A link to a page behind login, previewed (#2058, map #2059). The Dono gate sends a visitor to `/entrar`, and a
// link-preview bot, which has no login, stops at that redirect and shows only the domain. So a bot that would be sent
// there gets the site's default preview instead; a person still gets the redirect. Search engines are not on the
// list: they keep the redirect.

/** The link-preview fetchers, by user agent. */
const PREVIEW_BOT =
  /WhatsApp|facebookexternalhit|Facebot|Twitterbot|TelegramBot|Slackbot|Discordbot|LinkedInBot|Pinterest|Skype/i

const escape = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')

const tag = (meta: Meta) =>
  'title' in meta
    ? `<title>${escape(meta.title)}</title>`
    : 'name' in meta
      ? `<meta name="${escape(meta.name)}" content="${escape(meta.content)}">`
      : `<meta property="${escape(meta.property)}" content="${escape(meta.content)}">`

/** `response` as the app answered `request`, or, when a link-preview bot's
 * GET is sent to `/entrar`, the default preview of the page it asked for.
 * `origin` is the site's configured address (`APP_ORIGIN`); without it,
 * the request's. */
export const previewForBot = (
  request: Request,
  response: Response,
  origin: string | undefined,
): Response => {
  const location = response.headers.get('Location')
  if (
    request.method !== 'GET' ||
    location === null ||
    response.status < 300 ||
    response.status >= 400 ||
    !PREVIEW_BOT.test(request.headers.get('User-Agent') ?? '') ||
    new URL(location, request.url).pathname !== '/entrar'
  )
    return response
  const meta: readonly Meta[] = [
    { title: SITE.name },
    { property: 'og:title', content: SITE.name },
    { property: 'og:description', content: SITE.tagline },
    ...rootPreview(
      origin ?? new URL(request.url).origin,
      new URL(request.url).pathname,
    ),
    { name: 'robots', content: 'noindex' },
  ]
  return new Response(
    `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">${meta.map(tag).join('')}</head><body></body></html>`,
    {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
        Vary: 'User-Agent',
        'X-Robots-Tag': 'noindex',
      },
    },
  )
}
