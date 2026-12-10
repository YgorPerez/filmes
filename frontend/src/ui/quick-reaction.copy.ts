// The Como foi page's words (#581): one Presente gives her Nota in one
// tap, often from a notification and without an account. No jargon.
import { ratingText } from './ds/nota'

export const QUICK_REACTION = {
  ask: (film: string, name: string) => `Como foi ${film}, ${name}?`,
  lead: 'Toque na sua nota, de 1 a 10.',
  notSeen: 'Não vi',
  rated: (n: number) => `Anotado: ${ratingText(n)}`,
  notSeenDone: 'Anotado: você não viu.',
  change: 'Mudar',
  session: 'Ver a Sessão',
  failed: 'Não deu para anotar agora. Tente de novo daqui a pouco.',
  expired: 'Este link expirou',
  expiredLead:
    'Peça um novo pra quem te mandou, ou dê a nota pela Sessão no filmes.',
  /** The way out of an expired link (#1239): the home, or the login. */
  expiredHome: 'Abrir o filmes',
  noFilm: 'Ainda não sabemos o que vocês viram',
  noFilmLead: 'Volte quando alguém contar como foi a Sessão.',
  /** The way back to the Link da Sessão, while it is open (#939). */
  toLink: 'Ver os filmes da Sessão',
  tell: 'O que vocês viram?',
  tellLead: 'Conte como foi a Sessão, e cada um dá a nota depois.',
  tellLink: 'Contar como foi',
  /** Contar como foi's "copiar link" for each other Presente. */
  share: {
    title: 'Cada um dá a nota',
    lead: 'Mande o link: cada um dá a nota em 1 toque, sem conta.',
    copy: (name: string) => `Copiar link de ${name}`,
    pasted: (name: string) => `Copiado. Agora mande para ${name}.`,
  },
} as const
