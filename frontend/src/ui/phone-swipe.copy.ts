// The same-phone swipe's words (#1482). The hand-off says whose turn it
// is and nothing of what the others voted.

/** "Bruno, Iara e Teo". */
const and = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

export const PHONE_SWIPE = {
  /** The dialogs' name for a screen reader. */
  title: 'Escolher no celular',
  handoff: {
    title: (name: string) => `Passe o celular para ${name}`,
    lead: 'Os votos de quem já passou ficam escondidos.',
    start: (name: string) => `Sou ${name}, começar`,
    away: (name: string) => `${name} não está aqui`,
    awayNote: (name: string) =>
      `${name} fica fora do match de hoje e pode votar depois pelo link da Sessão, no Cartaz.`,
  },
  match: {
    title: 'Deu match!',
    alone: 'Hoje é este!',
    who: (names: readonly string[]) => `${and(names)} toparam.`,
    /** The match ends the voting (#1511). */
    closed:
      'É o filme de hoje: os Votos fecharam. No Cartaz, um Dono desfaz pelo ⋯.',
  },
  loading: {
    title: 'Sim ou não, um de cada vez',
    lead: 'Trazendo os filmes da Sessão…',
  },
  more: {
    title: 'Guardando os votos',
    lead: 'Trazendo os filmes para a próxima vez…',
  },
  /** Every deck ran out with no match (#1511): the Ordem is the
   * fallback. */
  empty: {
    title: 'Nenhum filme teve o sim de todos',
    lead: 'No Cartaz, cada um põe os filmes a que deu sim na ordem pelo link da Sessão, ou mude o pedido.',
  },
  cartaz: 'Ver o Cartaz',
  failed: 'Não deu para guardar os votos. Tente de novo pelo Cartaz.',
  /** What a screen reader hears on a card: her name and where she is. */
  card: (name: string, title: string, n: number, total: number) =>
    `${name}: ${title}, filme ${n} de ${total}`,
} as const
