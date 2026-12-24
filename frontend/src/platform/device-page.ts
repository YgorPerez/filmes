// The pages a phone sees outside the app: how a device login ended (`owners.ts`) and the QR of Conectar celular.
// Server only.
import { createElement } from 'react'
import { consentPath, sessionLinkHeaders } from '#/content/paths'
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

const ANSWERS = {
  unread: [
    503,
    'Não deu para entrar',
    'Não deu para ler a sua conta agora. Tente de novo daqui a pouco.',
  ],
  expired: [
    400,
    'O código expirou',
    'Peça um novo código ao aplicativo e tente de novo.',
  ],
  consent: [
    403,
    'Falta um passo no site',
    'Antes de conectar, entre no site, declare que tem 18 anos ou mais e aceite os Termos. Depois peça um novo código ao aplicativo.',
  ],
  limited: [
    429,
    'Muitas contas novas',
    'Muitas contas novas foram criadas da sua rede na última hora. Tente de novo daqui a uma hora.',
  ],
  claim: [
    403,
    'Esta Pessoa precisa ser reivindicada',
    'Uma Pessoa do Finder já tem o e-mail desta conta do Google. Entre no site para reivindicá-la e depois conecte o aplicativo de novo.',
  ],
} as const

/** Why the login of a device connected nothing. */
export function deviceAnswer(why: keyof typeof ANSWERS) {
  const [status, title, words] = ANSWERS[why]
  const next =
    why === 'consent'
      ? { href: consentPath(), label: 'Abrir o site' }
      : undefined
  return drawnPage(title, createElement(DeviceAnswer, { title, words, next }), {
    status,
  })
}

/** The app that asked is in, as `person`. */
export function deviceConnected(person: string) {
  const title = 'Pronto, conectado'
  const words = `O aplicativo agora usa o Finder como ${person}. Feche esta página e volte a ele.`
  return drawnPage(title, createElement(DeviceAnswer, { title, words }))
}
