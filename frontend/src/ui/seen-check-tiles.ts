import type { TitleKind } from './billboard-lines'
import type { SeenCheckFilm, SeenCheckSaga } from '@filmes/engine'

// The words of the Indicação (#506): the Link da Sessão's page where a
// Presente puts a film forward, its invitation, the Cartaz's sheet (#935)
// and the line on the film.

/** "Iara", "Iara e você", "Iara, Teo e você". */
const andNames = (names: readonly string[]) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

export const NOMINATE = {
  invite: 'Indicar um filme',
  /** The invitation asks; the page's one lead explains (#1298). */
  inviteLead: 'Tem um filme que você quer ver hoje?',
  /** Once hers is in (#1298): what another one does. */
  invitedLead: (title: string) =>
    `Você indicou ${title}. Outra indicação entra no lugar dela.`,
  inviteAgain: 'Trocar a indicação',
  title: 'Indicar um filme',
  /** The one lead of the Indicação, on the link's page and the Cartaz's
   * sheet (#1298), in one line (#1458): a film that would not enter says
   * why on its row, and the invitation says that a new one replaces hers. */
  lead: 'O filme entra na lista com o seu nome.',
  /** In her words, not the app's (#1357). */
  label: 'Título do filme',
  submit: 'Buscar',
  nominate: 'Indicar',
  /** The Indicar's words, and "Não entra" on a film the check refused
   * (#1425). */
  buttonLabel: (wontEnter: boolean) => (wontEnter ? 'Não entra' : 'Indicar'),
  /** The Indicar's name for the reader. */
  buttonName: (title: string, wontEnter: boolean) =>
    wontEnter ? `${title} não entra` : `Indicar ${title}`,
  none: 'Nenhum filme do Catálogo com esse título.',
  short: 'Digite pelo menos 2 letras.',
  unavailable: 'Não deu para buscar agora. Tente de novo daqui a pouco.',
  /** The engine's refusal, the same on every screen (#1077): "Não deu
   * para indicar Cais 3: Veto de Iara a terror." */
  refused: (reason: string) => `Não deu para indicar ${reason}.`,
  /** The film she nominated, in a search: its button, off (#1298, #1357). */
  yours: 'Indicado por você',
  failed: 'Não deu para indicar agora. Tente de novo daqui a pouco.',
  back: 'Voltar para a lista',
  year: (year: number | null) => (year === null ? '' : ` (${year})`),
  /** The film's line: "indicado por Iara", "indicado por você" (#935);
   * with the Climas the film is not, the Cartaz's "indicado por Iara, mas
   * não é leve" (#937). */
  by: (names: readonly string[], notMoods?: string) =>
    `indicado por ${andNames(names)}${notMoods ? `, mas não é ${notMoods}` : ''}`,
  /** After her Indicação went in (#935). */
  done: (title: string) => `Pronto: ${title} está na lista, indicado por você.`,
  searching: 'Buscando…',
  sending: 'Indicando…',
  close: 'Fechar',
}

// Quem já viu?'s words (#543): the grid of the films most likely to reach
// the Session's list, for a Presente with few Notas, on the Link da Sessão
// (she marks her own; the Cartaz has none since #1509). A Session of Séries de TV says séries (#934, as #804).

const WORDS = {
  film: {
    one: 'filme',
    many: 'filmes',
    the: 'os',
    them: 'Eles saem',
    Many: 'Filmes',
    showOne: 'Mostrar o filme',
  },
  show: {
    one: 'série',
    many: 'séries',
    the: 'as',
    them: 'Elas saem',
    Many: 'Séries',
    showOne: 'Mostrar a série',
  },
} as const

/** The Dono who looks, in place of her name (#1096). */
export const VOCE = 'Você'

export const SEEN_CHECK = {
  title: 'Quem já viu?',
  /** Who marks: one Presente is "você" (`VOCE`, her own grid or the Dono
   * alone) or her name, never "cada um" (#1354); several are "cada um". */
  lead: (names: readonly string[], kind: TitleKind = 'film') => {
    const w = WORDS[kind]
    const tap = `Toque ${kind === 'show' ? 'nas' : 'nos'} ${w.many}`
    const [one] = names
    return names.length === 1 && one !== undefined
      ? `${tap} que ${one === VOCE ? 'você' : one} já viu e dê a nota. ${w.them} da lista desta Sessão.`
      : `Quem tem poucas notas: ${tap.toLowerCase()} que cada um já viu e dê a nota. ${w.them} da lista, e o resto fica no lugar.`
  },
  /** Her grid as a row of the link's "Se quiser" (#1413). */
  markOwn: (count: number, kind: TitleKind = 'film') =>
    `Marcar o que já vi (${count === 1 ? `1 ${WORDS[kind].one}` : `${count} ${WORDS[kind].many}`})`,
  showOwn: (count: number, kind: TitleKind = 'film') =>
    count === 1
      ? WORDS[kind].showOne
      : `Mostrar ${WORDS[kind].the} ${count} ${WORDS[kind].many}`,
  /** The link's open line flips to fold it again (#1291). */
  hideOwn: (count: number, kind: TitleKind = 'film') =>
    count === 1
      ? `Esconder ${kind === 'show' ? 'a série' : 'o filme'}`
      : `Esconder ${WORDS[kind].the} ${WORDS[kind].many}`,
  legend: (name: string, kind: TitleKind = 'film') =>
    `${WORDS[kind].Many} que ${name === VOCE ? 'você' : name} já viu`,
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  rating: (title: string) => `Nota para ${title}`,
  /** Under a marked tile, the way to its Nota under the grid (#1291). */
  tileRating: (rating: string | undefined) =>
    rating === undefined || rating === ''
      ? 'Dar nota'
      : `Nota ${rating} · mudar`,
  /** Over the marked films' Notas, under the grid (#1226): a film goes
   * with its Nota only (#1542). */
  ratingsLead: 'Dê a nota de cada um que marcou: sem nota, o filme não vai.',
  marked: (n: number) =>
    n === 0 ? 'Nenhum marcado' : n === 1 ? '1 marcado' : `${n} marcados`,
  /** A saga's one cover in the grid (#1491): "Saga Trilogia do Cais: 4
   * filmes", all its films, not only the grid's. */
  saga: (label: string, count: number) =>
    `Saga ${label}: ${count === 1 ? '1 filme' : `${count} filmes`}`,
  /** Under a marked saga cover, the way to its list under the grid. */
  sagaTile: (checked: number, of: number) => `${checked} de ${of} · mudar`,
  /** Over a marked saga's list: all checked, she unchecks what she missed. */
  sagaLead: (label: string) => `${label}: desmarque o que não viu.`,
  /** A saga's film she already has a Já visto of: checked, not posted. */
  sagaSeen: 'já visto',
  send: 'Pronto',
  sending: 'Salvando…',
  failed: 'Não deu para salvar. Confira as notas e tente de novo.',
  /** After Pronto: what left the list (#1226), when the post said how
   * many of her marked films were on it ("2 filmes saíram: você já viu.",
   * #1354, #1425). */
  done: (left?: number) =>
    left === undefined
      ? 'Já vistos salvos. A lista foi refeita sem eles.'
      : left === 0
        ? 'Já vistos salvos. Nenhum deles estava na lista desta Sessão, que fica como estava.'
        : `${left === 1 ? '1 filme saiu' : `${left} filmes saíram`}: você já viu.`,
} as const

type Tile =
  | { kind: 'film'; film: SeenCheckFilm }
  | { kind: 'saga'; saga: SeenCheckSaga; cover: SeenCheckFilm }

/** The grid's tiles in order: a film, or the saga cover in the place of
 * its first film there; its other films go under the cover. */
export function gridTiles(
  films: ReadonlyArray<SeenCheckFilm>,
  sagas: ReadonlyArray<SeenCheckSaga>,
): Tile[] {
  const sagaOf = new Map(
    sagas.flatMap((saga) => saga.listed.map((id) => [id, saga] as const)),
  )
  const shown = new Set<string>()
  return films.flatMap((film): Tile[] => {
    const saga = sagaOf.get(film.id)
    if (saga === undefined) return [{ kind: 'film', film }]
    if (shown.has(saga.id)) return []
    shown.add(saga.id)
    return [{ kind: 'saga', saga, cover: film }]
  })
}
