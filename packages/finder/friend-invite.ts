// The Convite de amizade (#3201, spec #3166, D27): the words, the link and the rules the site, the phone and the TV
// share. The link is her Perfil with the code after the `#`. A browser keeps that part to itself: the code never
// reaches a server's log, a proxy, a Referer or whoever draws a link preview. Whoever opens it, on the site, is the one
// who sends the code back, in the body of a POST.

/** Her invite, as Adicionar shows it. */
export type FriendInviteView = {
  /** Only an open Perfil invites; `hidden`: an admin hid hers. */
  readonly profile: 'open' | 'closed' | 'hidden'
  readonly live: {
    readonly url: string
    /** The last day it works, ISO. */
    readonly lastDay: string
  } | null
}

const PREFIX = '#convite='
const KEY = /^[\w-]{43}\.[\w-]{43}$/

/** Whether `value` has the form of a code the site issues. */
export const isInviteKey = (value: unknown): value is string =>
  typeof value === 'string' && KEY.test(value)

/** The path of the invite of `handle`. */
export const friendInvitePath = (handle: string, key: string) =>
  `/u/${encodeURIComponent(handle)}#convite=${key}`

/** The code in an address's `hash`, or null. */
export const inviteKeyOf = (hash: string) => {
  const key = hash.startsWith(PREFIX) ? hash.slice(PREFIX.length) : null
  return isInviteKey(key) ? key : null
}

/** The path and the code of her invite's address, for the device to draw. */
export const invitePathOf = (url: string) => {
  const { pathname, hash } = new URL(url)
  return pathname + hash
}

const day = (iso: string) => {
  const [year, month, date] = iso.split('-')
  return `${date}/${month}/${year}`
}

export const FRIEND_INVITE = {
  title: 'Seu convite',
  send: 'Mandar meu convite',
  showQr: 'Mostrar meu QR',
  hideQr: 'Esconder QR',
  lead: 'Quem aceitar passa a seguir você, e você a ele. Vale por 7 dias, para quantas pessoas você quiser.',
  until: (lastDay: string) =>
    `Vale até ${day(lastDay)}, para quantas pessoas você quiser.`,
  cancel: 'Cancelar convite',
  cancelled: 'Convite cancelado. O link agora só abre seu Perfil.',
  failed: 'Não deu para fazer isso agora. Tente de novo.',
  /** Her invite did not come, inside a page that opened (#3169, #3170). */
  notOpened: 'Seu convite não abriu.',
  copied: 'Link copiado.',
  manual: 'Copie o link abaixo.',
  link: 'Link do convite',
  shareTitle: 'Convite do Finder',
  shareText: 'Aceite meu convite no Finder, e a gente passa a se seguir:',
  closed: {
    title: 'Seu Perfil está fechado',
    text: 'O convite só funciona com o Perfil aberto. Aberto, qualquer pessoa vê seu nome, seus Favoritos, suas Listas públicas e, se você o mostra, seu Diário.',
    open: 'Abrir meu Perfil e continuar',
    later: 'Agora não',
    /** The TV opens no Perfil: it is her Conta that does. */
    elsewhere:
      'O convite só funciona com o Perfil aberto. Abra o seu no site, em Meu gosto, na aba Conta. Depois volte aqui.',
    opened: 'Já abri',
  },
  hidden:
    'Um admin ocultou seu Perfil. Enquanto ele estiver oculto, você não consegue convidar.',
  qr: {
    title: 'Aponte a câmera para o código',
    image: 'QR do seu convite',
    close: 'Fechar',
  },
  accept: {
    title: (name: string) => `${name} convidou você`,
    lead: (name: string) =>
      `Se você aceitar, você e ${name} passam a se seguir.`,
    button: 'Aceitar',
    done: (name: string) => `Você e ${name} agora se seguem.`,
    /** Her own Perfil is closed: she opens it, or follows alone. */
    closed: {
      lead: (name: string) =>
        `Seu Perfil está fechado. Se você abrir, você e ${name} passam a se seguir, e qualquer pessoa vê seu nome, seus Favoritos, suas Listas públicas e, se você o mostra, seu Diário. Com ele fechado, só você segue ${name}.`,
      open: 'Abrir meu Perfil e aceitar',
      keep: 'Aceitar com ele fechado',
      done: (name: string) => `Você agora segue ${name}.`,
    },
    ended: 'Este convite não vale mais.',
    notOpened: 'O convite não abriu.',
    failed: 'Não deu para aceitar agora. Tente de novo.',
  },
} as const
