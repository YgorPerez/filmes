// The same-phone swipe's words (#1482, #1530). The hand-off says whose
// turn it is, how many films she votes on and that she gives at least one
// sim, and nothing of what the others voted.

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
    /** Her turn (#1529): the list's size, and at least one sim. */
    task: (films: number) =>
      films === 1
        ? 'Vote em 1 filme e dê um sim.'
        : `Vote em ${films} filmes e dê pelo menos um sim.`,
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
    /** The films ran out with no match (#1529): the most sins win. */
    most: 'O mais votado',
    mostLead: 'Nenhum filme teve o sim de todos. Fica o que teve mais sins.',
    /** The match ends the voting (#1511). */
    closed:
      'É o filme de hoje: os Votos fecharam. No Cartaz, um Dono desfaz pelo ⋯.',
  },
  loading: {
    title: 'Sim ou não, um de cada vez',
    lead: 'Trazendo os filmes da Sessão…',
    /** "Começar" tapped before her deck came (#1584): the hand-off never
     * waits, her cards do. */
    cards: {
      title: (name: string) => `Vez de ${name}`,
      lead: 'Trazendo os seus filmes…',
    },
  },
  /** Her turn had no sim (#1529): more films, in the same turn. */
  again: (films: number) =>
    `Nenhum sim ainda: mais ${films === 1 ? '1 filme' : `${films} filmes`}. Dê pelo menos um sim.`,
  /** Nobody here has a film left, and nobody said sim to any. */
  out: {
    title: 'Nenhum filme teve sim',
    lead: 'No Cartaz, mude o pedido para trazer outros filmes.',
  },
  /** Tonight's film is no longer open on this phone: the Votos closed. */
  closed: {
    title: 'A votação acabou',
    lead: 'O filme de hoje já foi escolhido. Veja no Cartaz.',
  },
  /** Nada agradou? while someone still waits for her turn (#1643): the
   * turn goes on, and the last one here asks for another list. */
  pass: {
    title: 'Nada agradou?',
    lead: (name: string) =>
      `Nenhum sim nos filmes que vieram. ${name} ainda vai votar: quem votar por último pode pedir outra lista.`,
    button: (name: string) => `Passar a vez para ${name}`,
  },
  cartaz: 'Ver o Cartaz',
  failed: 'Não deu para guardar os votos. Tente de novo pelo Cartaz.',
  /** What a screen reader hears on a card: her name and where she is. */
  card: (name: string, title: string, n: number, total: number) =>
    `${name}: ${title}, filme ${n} de ${total}`,
} as const
