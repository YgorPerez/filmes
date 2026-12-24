import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import css from '../ui/app.css?url'

/** A page the server draws whole, in the site's look, for a browser sent here by an app: it has no script, and its
 * policy allows none. `referrer`: `no-referrer` would send a form with `Origin: null`, which our POSTs refuse from a
 * browser without Sec-Fetch-Site. Server only. */
export const drawnPage = (
  title: string,
  body: ReactElement,
  {
    referrer = 'same-origin',
    status = 200,
  }: { referrer?: string; status?: number } = {},
) =>
  new Response(
    `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<title>${title} · Finder</title>` +
      `<link rel="stylesheet" href="/fonts/fonts.css">` +
      `<link rel="stylesheet" href="${css}">` +
      `</head><body>${renderToStaticMarkup(body)}</body></html>`,
    {
      status,
      headers: {
        'cache-control': 'no-store',
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy':
          "default-src 'none'; style-src 'self'; font-src 'self'; form-action 'self' https://accounts.google.com; base-uri 'none'; frame-ancestors 'none'",
        'x-frame-options': 'DENY',
        'referrer-policy': referrer,
      },
    },
  )
