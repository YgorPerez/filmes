// The pages a phone sees outside the app: how a device login ended (`owners.ts`) and the QR of Conectar celular.
// Server only.
import { createElement } from 'react'
import { sessionLinkHeaders } from '#/content/paths'
import { ConnectPhone, DeviceAnswer } from '#/ui/device-login'
import { isTvCode } from '@filmes/finder/tv-code'
import { drawnPage } from './drawn-page'

/** Where a phone's own camera lands on the QR of "Conectar celular" (#3035).
 * The app connects the phone; opening the page claims nothing. */
export function connectPhonePage(request: Request) {
  const typed = new URL(request.url).searchParams.get('codigo') ?? ''
  const code = isTvCode(typed) ? typed : null
  const page = drawnPage(
    'Conectar o celular à TV',
    createElement(ConnectPhone, { code }),
    { status: code ? 200 : 400 },
  )
  for (const [name, value] of Object.entries(sessionLinkHeaders))
    page.headers.set(name, value)
  return page
}

/** She confirmed a code that waited no more. */
export function deviceExpired() {
  const title = 'O código expirou'
  const words = 'Peça um novo código ao aplicativo e tente de novo.'
  return drawnPage(title, createElement(DeviceAnswer, { title, words }), {
    status: 400,
  })
}

/** The app that asked is in, as `person`. */
export function deviceConnected(person: string) {
  const title = 'Pronto, conectado'
  const words = `O aplicativo agora usa o Finder como ${person}. Feche esta página e volte a ele.`
  return drawnPage(title, createElement(DeviceAnswer, { title, words }))
}
