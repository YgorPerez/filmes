// Quem já viu?'s words (#543): the grid of the films most likely to reach
// the Session's list, for each Presente with few Notas, on the Session's
// page (the Dono marks for each one) and on the Link da Sessão (she marks
// her own). A Session of Séries de TV says séries (#934, as #804).
import type { TitleKind } from './billboard.copy'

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
      ? `${tap} que ${one === VOCE ? 'você' : one} já viu. ${w.them} da lista desta Sessão; a nota é opcional.`
      : `Quem tem poucas notas: ${tap.toLowerCase()} que cada um já viu. ${w.them} da lista, e o resto fica no lugar. A nota é opcional.`
  },
  /** The Cartaz's one line over every grid (#1036): "Teo tem filmes
   * para marcar", "Teo e Iara têm séries para marcar"; the Dono who looks
   * comes first, as "Você" (#1096). */
  folded: (names: readonly string[], kind: TitleKind = 'film') => {
    const who =
      names.length <= 1
        ? names.join('')
        : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`
    return `${who} ${names.length === 1 ? 'tem' : 'têm'} ${WORDS[kind].many} para marcar`
  },
  /** The folded grid's line, on the Session's page and on the link. */
  summary: (name: string, count: number, kind: TitleKind = 'film') =>
    `${name}: ${count === 1 ? `1 ${WORDS[kind].one}` : `${count} ${WORDS[kind].many}`} para marcar`,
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
  noRating: 'Sem nota',
  /** Under a marked tile, the way to its Nota under the grid (#1291). */
  tileRating: (rating: string | undefined) =>
    rating === undefined
      ? 'Dar nota'
      : rating === ''
        ? 'Sem nota · mudar'
        : `Nota ${rating} · mudar`,
  /** Over the marked films' Notas, under the grid (#1226). */
  ratingsLead: 'Quer dar nota aos que marcou? É opcional.',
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
   * many of the marked films were on it; on the link they are hers
   * (`self`, "2 filmes saíram: você já viu.", #1354, #1425), on the
   * Cartaz the Dono's marks for anyone (#1291). */
  done: (left?: number, self = true) =>
    left === undefined
      ? 'Já vistos salvos. A lista foi refeita sem eles.'
      : left === 0
        ? 'Já vistos salvos. Nenhum deles estava na lista desta Sessão, que fica como estava.'
        : !self
          ? `Já vistos salvos. ${left === 1 ? '1 saiu' : `${left} saíram`} da lista.`
          : `${left === 1 ? '1 filme saiu' : `${left} filmes saíram`}: você já viu.`,
} as const
