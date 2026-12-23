// The pages a phone sees outside the app: the device flow (`owners.ts`) and
// the QR of Conectar celular. Server only.
import { sessionLinkHeaders } from '#/content/paths'
import { isTvCode } from '@filmes/finder/tv-code'

export const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]!,
  )

/** A small page of its own, outside the app: a phone reaches it
 * from another app, logged in or not, and it needs no script. */
export function devicePage(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="same-origin">
<title>${escapeHtml(title)} · Finder</title>
<style>
/* System colors, not the app's theme: this page is outside the app and
   follows the phone's light or dark mode by itself. */
:root { color-scheme: light dark; }
body { margin: 0; padding: 32px 16px; background: Canvas; color: CanvasText;
  font: 17px/1.5 system-ui, sans-serif; }
main { max-width: 26rem; margin: 0 auto; }
h1 { font-size: 1.4rem; margin: 0 0 1rem; }
.code { font: 600 1.8rem/1 ui-monospace, monospace; letter-spacing: .12em; }
label { display: block; margin-bottom: .75rem; }
input { display: block; width: 100%; box-sizing: border-box; margin-top: .25rem; padding: .6rem;
  font: 600 1.3rem ui-monospace, monospace; letter-spacing: .1em; text-transform: uppercase; }
button, .button { display: block; box-sizing: border-box; width: 100%; padding: .8rem; border: 0; border-radius: 8px; background: AccentColor;
  color: AccentColorText; font: inherit; font-weight: 600; text-align: center;
  text-decoration: none; }
summary { padding: .8rem 0; cursor: pointer; text-decoration: underline; }
</style>
</head>
<body><main><h1>${escapeHtml(title)}</h1>${body}</main></body>
</html>`,
    {
      status,
      headers: {
        'cache-control': 'no-store',
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy':
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'",
        'x-frame-options': 'DENY',
      },
    },
  )
}

/** Where a phone's own camera lands on the QR of "Conectar celular" (#3035).
 * The app connects the phone; opening the page claims nothing. */
export function connectPhonePage(request: Request) {
  const code = new URL(request.url).searchParams.get('codigo') ?? ''
  const page = isTvCode(code)
    ? devicePage(
        'Conectar o celular à TV',
        `<p>O celular controla a TV pelo app Finder, com a mesma Casa da TV. Abra o app para conectar.</p>
<p><a class="button" href="finder://controle?codigo=${code}">Abrir no Finder</a></p>
<details><summary>Não consigo abrir o Finder</summary>
<p>Entre no site, abra a página da Casa e, em Ajustes técnicos › Aparelhos, escolha Controlar TV. Digite este código:</p>
<p class="code">${code}</p></details>
<p>O código vale por poucos minutos e conecta um aparelho só.</p>`,
      )
    : devicePage(
        'Conectar o celular à TV',
        '<p>Este código não vale. Na TV, abra o menu, escolha Conectar celular e leia o QR de novo.</p>',
        400,
      )
  for (const [name, value] of Object.entries(sessionLinkHeaders))
    page.headers.set(name, value)
  return page
}
