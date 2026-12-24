import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import css from '../ui/app.css?url'
import { AppReturn, AppSignIn } from '#/ui/app-sign-in'

// The pages of the app's sign-in with her Conta (#3198), which `/oauth/authorize` and `/oauth/app` (`owners.ts`) answer
// with. Drawn here and sent whole: they need no script, and their policy allows none. Server only.

const page = (title: string, referrer: string, body: ReactElement) =>
  new Response(
    `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<title>${title} · Finder</title>` +
      `<link rel="stylesheet" href="/fonts/fonts.css">` +
      `<link rel="stylesheet" href="${css}">` +
      `</head><body>${renderToStaticMarkup(body)}</body></html>`,
    {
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

export const appSignInPage = (
  { name, person }: { name: string; person: string },
  address: string,
) =>
  // `no-referrer` would send the form with `Origin: null`, which its POST refuses from a browser without
  // Sec-Fetch-Site.
  page(
    'Entrar no app',
    'same-origin',
    createElement(AppSignIn, { name, person, address }),
  )

/** Its address holds the code, which goes nowhere from here. */
export const appReturnPage = () =>
  page('Volte ao Finder', 'no-referrer', createElement(AppReturn))
