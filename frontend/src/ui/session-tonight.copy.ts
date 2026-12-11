// Hoje é este (#398): the words of tonight's film on the Cartaz and on the
// Link da Sessão.

/** "Iara", "Iara e Teo", "Iara, Teo e Rosa". */
const andNames = (names: readonly string[]) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

/** Who still owes her Votos: the Dono who looks (`you`) and the others
 * by name. */
export type Missing = {
  readonly you: boolean
  readonly others: readonly string[]
}

/** "Falta o seu Voto e os de Iara e Teo.", "Falta o Voto de Iara.",
 * "Faltam os Votos de Iara e Teo." (#966). */
const missingVotes = ({ you, others }: Missing) => {
  if (you)
    return others.length === 0
      ? 'Falta o seu Voto.'
      : `Falta o seu Voto e ${others.length === 1 ? 'o' : 'os'} de ${andNames(others)}.`
  return others.length === 1
    ? `Falta o Voto de ${andNames(others)}.`
    : `Faltam os Votos de ${andNames(others)}.`
}

export const TONIGHT = {
  /** The suggestion, still to confirm. */
  suggested: 'Hoje é este?',
  /** A Dono confirmed it. */
  confirmed: 'Hoje é este',
  /** The Votos' match confirmed it (#1511): the caption over its title. */
  match: 'Deu match',
  /** The mark beside it, once confirmed (#1359). */
  confirmedMark: 'Confirmado',
  first: 'O que teve mais sins',
  /** Why it comes first, each part its own sentence (#1649): "O que teve
   * mais sins. Porque você gosta de Rui Tavares." */
  why: (parts: readonly string[]) =>
    parts.map((part) => (/[.!?]$/u.test(part) ? part : `${part}.`)).join(' '),
  /** The Cartaz section title of one film, in the singular: "Ligados a
   * X" is "Ligado a X" here (#1043). The Aposta's title, a bare word
   * under the film, says what the bet is (#1298). */
  reason: (title: string) =>
    title === 'Aposta'
      ? 'Uma aposta: quem tem gosto parecido deu nota alta'
      : title
          .replace(/^Ligados a /, 'Ligado a ')
          .replace(/^Parecidos com /, 'Parecido com '),
  /** Who has not sent her Votos yet, with the suggestion of the Votos so
   * far shown. */
  sofar: (missing: Missing) =>
    `Com os Votos de agora. ${missingVotes(missing)}`,
  /** Who has not sent her Votos yet, before the Dono asks. */
  waiting: (missing: Missing) => missingVotes(missing),
  ask: 'Sugerir com os Votos de agora',
  confirm: 'Confirmar',
  confirming: 'Salvando…',
  /** Whoever cannot confirm: the Dono who opened it, by name when the
   * screen knows it (#1238). */
  ownerConfirms: (owner: string | null = null) =>
    owner ? `${owner} confirma o filme.` : 'Quem abriu a Sessão confirma.',
  /** On the link, a Dona who did not open the Session: she confirms on
   * the Cartaz, logged in (#1238). */
  confirmOnCartaz: 'Confirmar no Cartaz',
  closed: 'Os Votos fecharam.',
  /** MCP Apps: the chat's message once a Dono confirmed on the Cartaz. */
  told: (title: string) => `Hoje é este: ${title}.`,
  /** MCP Apps: the confirmation did not go. */
  failed: 'Não deu para confirmar. Tente de novo ou diga no chat.',
  after: 'Depois do filme, conte como foi.',
  tell: 'Contar como foi',
  /** Todos toparam (#647): a film every Presente sent a yes to. */
  allYes: (title: string) => `Todos toparam ${title}`,
  /** Hoje é este when it is the film Todos toparam (#1036): one card. */
  allYesTonight: 'Todos toparam: hoje é este?',
} as const

/** Surpreenda-me (#652): a film drawn from the Session's list. */
export const SURPRISE = {
  ask: 'Surpreenda-me',
  heading: 'Surpresa',
  how: 'Sorteado entre os filmes da lista: os primeiros têm mais chance.',
  /** Accepting the drawn film (#935). */
  accept: 'Hoje é este',
  other: 'Outro',
  drop: 'Deixa pra lá',
  done: 'Todos os filmes da lista já saíram no sorteio.',
  again: 'Sortear de novo',
  /** For the reader while the draw comes (#1041). */
  drawing: 'Sorteando…',
} as const
