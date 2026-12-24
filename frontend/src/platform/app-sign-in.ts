import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import css from '../ui/app.css?url'
import { AppReturn, AppSignIn, type SignInHouseholds } from '#/ui/app-sign-in'

// The pages of the app's sign-in with her Conta (#3198), which `/oauth/authorize` and `/oauth/voltar` (`owners.ts`)
// answer with. Drawn here and sent whole: they need no script, and their policy allows none. Server only.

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
  households: SignInHouseholds,
) =>
  // `no-referrer` would send the form with `Origin: null`, which its POST refuses from a browser without
  // Sec-Fetch-Site.
  page(
    'Entrar no app',
    'same-origin',
    createElement(AppSignIn, { name, person, address, households }),
  )

/** Where the browser shows the way back. The app claims only `SIGN_IN_RETURN` (`app.config.ts`), so Android leaves
 * this one in the browser. */
export const RETURN_PAGE = '/oauth/voltar'

/** From the address with the code to the page without it, so the code does not stay in the browser. It stays good:
 * the browser may load this behind the app that is trading it. */
export const leaveCode = (origin: string) =>
  new Response(null, {
    status: 303,
    headers: {
      location: origin + RETURN_PAGE,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    },
  })

export const appReturnPage = () =>
  page('Volte ao Finder', 'no-referrer', createElement(AppReturn))
