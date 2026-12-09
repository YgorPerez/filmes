// The Dica's words (#1179), in PT-BR.

import type { TipFilm } from '#/platform/tip'

export const TIP = {
  title: 'Me dá uma dica',
  lead: 'Três toques e sai um filme para você. Nada fica gravado.',
  back: { href: '/', label: 'Hoje' },
  step: (n: number) => `${n} de 3`,
  kind: { title: 'Filme ou série?', film: 'Filme', show: 'Série' },
  mood: { title: 'Com que clima?' },
  where: {
    title: 'Onde você quer ver?',
    household: (name: string) => `No que a ${name} tem`,
    service: 'Num serviço só',
    noServices:
      'A lista de serviços não veio agora. Dá para seguir sem escolher um.',
  },
  any: 'Tanto faz',
  chosen: 'O que você pediu',
  restart: 'Começar de novo',
  other: 'Outra',
  want: 'Quero ver',
  session: 'Abrir uma Sessão com este',
  predicted: (nota: string) => `Nota prevista para você: ${nota}`,
  none: {
    title: 'Nenhum filme passou',
    text: 'Com esse clima e nesse lugar, não sobrou filme que você ainda não viu. Mude um dos três.',
  },
  done: {
    title: 'Acabaram as dicas de hoje',
    text: 'Você já viu todas as que eu tinha para esse pedido. Mude um dos três, ou volte amanhã.',
  },
  failed: 'Não deu para escolher um filme agora. Tente de novo daqui a pouco.',
} as const

/** The Motivo in words, for her alone. */
export function reasonText(reason: TipFilm['reason']): string | null {
  if (reason === null) return null
  if (reason.kind === 'taste') return 'Gente de gosto parecido com o seu gostou'
  if (reason.name === undefined) return null
  return reason.kind === 'film'
    ? `Porque você gostou de ${reason.name}`
    : `Porque você gosta de ${reason.name}`
}
