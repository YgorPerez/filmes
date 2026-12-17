import type { LineLink } from '@filmes/engine/line-link'
import { reactionLine } from './session-actions'
import type { Billboard, BillboardDropped } from '@filmes/engine'
import type {
  ProgramAnswer,
  ProgramSaveRefusal,
} from '#/content/gallery-search'
import { REQUEST_READING_MAX_LENGTH } from '@filmes/engine/reading-limits'
import type { ReplyRefusal, SessionNotice } from '#/content/owner'
import type {
  SessionRequestRefusal,
  SessionEditRefusal,
} from '#/content/session-request'

// The Cartaz's words (#111).

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

/** "a", "a e b", "a, b e c". */
const joinList = (items: readonly string[], conjunction: 'e' | 'ou' = 'e') =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} ${conjunction} ${items.at(-1)}`

/** Each run of words in quotes: “nada de animação”, “xpto”. */
const quoted = (words: readonly string[]) =>
  words.map((w) => `“${w}”`).join(', ')

/** "Painel: Desconhecido · Até 1999", or "Painel: tudo no padrão". */
const BILLBOARD_PANEL_CHOSEN = (steps: readonly string[]) =>
  `Painel: ${steps.length > 0 ? steps.join(' · ') : 'tudo no padrão'}`

/** A section's title cut to its elo (#1644): "Por Helena Prado". */
const SHORT: Record<LineLink, (name: string) => string> = {
  director: (name) => `Por ${name}`,
  series: (name) => `Da série ${name}`,
  tmdbCollection: (name) => `Da coleção ${name}`,
  creator: (name) => `Criada por ${name}`,
  writer: (name) => `Roteiro de ${name}`,
  cast: (name) => `Com ${name}`,
  cinematography: (name) => `Fotografia de ${name}`,
  producer: (name) => `Produção de ${name}`,
  genre: (name) => `Do gênero ${name}`,
}

/** The shapes of the engine's entity titles, each with the name last. */
const TITLE_NAME = [
  /^Porque .+? gostam? de (.+)$/u,
  /^(?:Dirigido por|Da série|Da coleção|Criada por|Escrito por|Com fotografia de|Produzido por|Do gênero) (.+)$/u,
  /^Com (.+?)(?:, de .+)?$/u,
]

/** The entity an entity section's title names, or null. */
const sectionName = (title: string): string | null => {
  for (const shape of TITLE_NAME) {
    const name = shape.exec(title)?.[1]
    if (name !== undefined) return name
  }
  return null
}

/** What the Cartaz's titles are: films, or Séries de TV in a show Sessão (#804). */
export type TitleKind = 'film' | 'show'

/** The kind of a Cartaz: films unless its model says `show`. */
export const titleKind = (model: { readonly kind?: 'show' }): TitleKind =>
  model.kind ?? 'film'

/** A title of the Cartaz's kind, in each form its words take. */
const NOUN = {
  film: {
    one: 'filme',
    many: 'filmes',
    the: 'o filme',
    this: 'este filme',
    these: 'estes filmes',
    none: 'Nenhum filme',
    chosen: 'Filme escolhido',
    list: 'Os filmes do Cartaz',
  },
  show: {
    one: 'série',
    many: 'séries',
    the: 'a série',
    this: 'esta série',
    these: 'estas séries',
    none: 'Nenhuma série',
    chosen: 'Série escolhida',
    list: 'As séries do Cartaz',
  },
} as const satisfies Record<TitleKind, Record<string, string>>

/** "Filme escolhido" or "Série escolhida". */
const chosenTitle = (kind: TitleKind = 'film') => NOUN[kind].chosen

export const BILLBOARD = {
  label: 'Cartaz',
  dropped: 'Saiu da prateleira:',
  /** The one line a redone Cartaz opens with: "Refeito: 2 saíram, 2 novos.", and the button that shows why each one left. */
  redone: (left: number, arrived: number) =>
    `Refeito: ${
      [
        left > 0 && plural(left, 'saiu', 'saíram'),
        arrived > 0 && plural(arrived, 'novo', 'novos'),
      ]
        .filter(Boolean)
        .join(', ') || 'mesma lista'
    }.`,
  redoneWhy: 'por quê',
  /** The Força key, behind its "?" (#272). */
  legend: 'O que querem dizer os pontos',
  legendLead: 'Os pontos antes de cada motivo dizem a Força da Evidência.',
  /** The mark of an Evidência against the film (#272), and its key. */
  against: 'pesa contra',
  againstLegend: (kind: TitleKind = 'film') =>
    `a Evidência fala contra ${NOUN[kind].the}, como um Já visto.`,
  /** The Evidência every film of a section shares, said once under its title (#272), folded behind one line (#1589). */
  shared: 'Fatos de cada um',
  sharedCount: (n: number) => `Fatos de cada um · ${n}`,
  /** The lines of a film's sheet by elo (#1591): "Elenco · 2". */
  elo: {
    director: 'Direção',
    series: 'Série',
    creator: 'Criação',
    writer: 'Roteiro',
    cast: 'Elenco',
    cinematography: 'Fotografia',
    producer: 'Produção',
    genre: 'Gênero',
    tmdbCollection: 'Coleção',
  },
  eloCount: (label: string, n: number) => `${label} · ${n}`,
  /** What an elo's fold keeps: "Mais 2 em elenco". */
  eloMore: (n: number, label: string) =>
    `Mais ${n} em ${label.toLocaleLowerCase('pt-BR')}`,
  /** The lines through no elo, past the first few. */
  more: (n: number) => `Mais ${plural(n, 'motivo', 'motivos')}`,
  /** Who has no Fato about any film of the section, said there once. */
  sharedWithoutFact: (names: string, kind: TitleKind = 'film') =>
    `${names}: sem fato sobre ${NOUN[kind].these}`,
  empty: (kind: TitleKind = 'film') =>
    `${NOUN[kind].none} passou nas Restrições. Abra outra Sessão com menos limites.`,
  strength: { strong: 'forte', moderate: 'moderada', weak: 'fraca' },
  /** Who an Evidência or a Nota prevista is about, in the Cartaz's names (#277): "Você e Iara", "Iara e você". */
  names: (people: readonly { label: string; owner: boolean }[]) =>
    joinList(
      people.map((p, i) =>
        p.owner && i > 0 ? p.label.toLowerCase() : p.label,
      ),
    ),

  /** After the Falta, when cards came in from outside the request (#1229). */
  shortfallMarked: 'Cada um está marcado como fora do pedido.',
  card: {
    poster: (title: string) => `Capa de ${title}`,
    bet: 'aposta',
    betHint:
      'Aposta: pouca Evidência, mas quem tem gosto parecido deu nota alta',
    /** A film the Falta let in from outside the request (#1229): "Fora do pedido: de 1951". */
    outsideRequest: (why: string) => `Fora do pedido: ${why}`,
    imdb: (rating: string | null, votes: string) =>
      rating === null
        ? `IMDb · ${votes} votos`
        : `${rating} IMDb · ${votes} votos`,
    /** The link to the film's trailer on YouTube (#289). */
    trailer: 'trailer',
    /** The Nota prevista line under "Por que" (#326): "previsto · Ana 8,3 · Iara 7,1". */
    predicted: 'previsto',
    /** The hint of a name in it, when the version kept how many taste neighbours back it. */
    predictedHint: (raters: number) =>
      `pela nota de ${plural(raters, 'pessoa', 'pessoas')} de gosto parecido`,
    predictedLabel: (name: string, hint: string) => `${name}: ${hint}`,
    /** An Aposta no Presente has a Nota prevista for (#1349): said once, in place of the line of who has no Fato. */
    betNone: 'Ninguém de gosto parecido viu ainda: é uma Aposta.',
    why: 'Por que cada um vai gostar',
    /** The same, with one Presente (#1405). */
    whyAlone: 'Por que você vai gostar',
    /** The same block once the Session was told (#272). */
    whyClosed: 'Por que estava na lista',
    withoutFact: (names: string, kind: TitleKind = 'film') =>
      `${names}: sem fato sobre ${NOUN[kind].this}`,
    /** What the Dono gave it in this Session (#272). */
    notes: 'Você marcou',
    notesStars: (n: number) => `${n} de 5 estrelas`,
    /** Beside the stars given, so they never read as a Nota (#272). */
    notesStarsText: (n: number) => `${n} de 5`,
    /** Once the Session takes marks, only her comments stay in this line: the stars are back in their controls (#272). */
    notesComments: 'Você comentou',
    swapStamp: 'Trocar',
    seenStamp: 'Já vi',
    /** Who marked Já vi, for a screen reader, when not every Presente did (#272): the stamp shows their initials. */
    seenStampWho: (names: readonly string[]) => `Já vi: ${joinList(names)}`,
    /** A Já visto the engine knows, with no Já vi marked here (#272). */
    seenBeforeStamp: 'Visto antes',
    seenBeforeStampWho: (names: readonly string[]) =>
      `Visto antes: ${joinList(names)}`,
  },

  section: {
    /** The section's title cut to its elo (#1644), so it fits one display line: "Porque você e Iara gostam de Helena Prado"
     * and "Dirigido por Helena Prado" are "Por Helena Prado" when every reason line goes through the director. Any other
     * title stays as the engine says it. */
    short: (title: string, link: LineLink | null) => {
      const name = link === null ? null : sectionName(title)
      if (link === null || name === null) return title
      return SHORT[link](name)
    },
    /** A Motivo that comes back after another (#346): "Também porque você gostou de X", "Mais escolhas", never a title that
     * ends in "de novo" (#966). */
    again: (title: string, kind: string) =>
      kind === 'other'
        ? 'Mais escolhas'
        : `Também ${title.charAt(0).toLowerCase()}${title.slice(1)}`,
  },

  marks: {
    seen: 'Já vi',
    seenGroup: (n: number, kind: TitleKind = 'film') =>
      `Já vi ${NOUN[kind].the} ${n}`,
    all: 'Todos',
    ratingLabel: (who: string, n: number, kind: TitleKind = 'film') =>
      `nota de ${who} para ${NOUN[kind].the} ${n}, de 1 a 10`,
    note: (name: string | null) =>
      name === null ? 'Sua nota' : `Nota de ${name}`,
    /** Over the scale while her Já vi has no Nota (#1542). */
    needsRating: (who: string) =>
      who === 'você'
        ? 'Dê a sua nota: sem ela, o Já vi não vale.'
        : `Dê a nota de ${who}: sem ela, o Já vi não vale.`,
    /** The Já vi note's field: "o que Iara achou (opcional)". */
    thought: (who: string) => `o que ${who} achou (opcional)`,
    thoughtLabel: (who: string, n: number, kind: TitleKind = 'film') =>
      `o que ${who} achou ${kind === 'show' ? 'da série' : 'do filme'} ${n}`,
    swap: 'Trocar',
    /** Why the Trocar came on by itself (#326): "Trocar marcado: você já viu", "Trocar marcado: 2 estrelas". */
    swapWhy: {
      seen: (who: readonly string[]) =>
        `Trocar marcado: ${joinList(who)} ${who.length === 1 ? 'já viu' : 'já viram'}`,
      stars: (n: number) =>
        `Trocar marcado: ${plural(n, 'estrela', 'estrelas')}`,
    },
    /** The stars are no Nota (1 to 10): how the suggestion landed (#1043). */
    stars: 'o que achou da sugestão',
    /** The face of "Já vi ▾" (#1409): how many are marked. */
    seenCount: (n: number) => (n === 0 ? 'Já vi' : `Já vi · ${n}`),
    /** The Já vi sheet's title (#1409). */
    seenSheet: (title: string) => `Quem já viu ${title}?`,
    /** "Fatos de cada um" of a card, for a screen reader (#1533). */
    factsOf: (title: string) => `Fatos de cada um sobre ${title}`,
    star: (value: number) => `${value} de 5`,
    comment: 'comentário',
    openComment: 'Comentar',
    commentLabel: (n: number, kind: TitleKind = 'film') =>
      `comentário sobre ${NOUN[kind].the} ${n}`,
  },

  reply: {
    bar: 'O que você marcou',
    /** The Climas chosen, in bold in the bar: "Clima: leve, pra rir". */
    moodsChosen: (moods: readonly string[]) =>
      `Clima: ${moods.length > 0 ? moods.join(', ') : 'nenhum'}`,
    /** The Painel chosen, in bold in the bar: "Painel: Desconhecido". */
    panelChosen: (steps: readonly string[]) => BILLBOARD_PANEL_CHOSEN(steps),
    send: 'Enviar',
    /** After a mark, in each card, only while focused: the bar's Enviar without the rest of the list (#1091). */
    skipToSend: 'Ir para Enviar',
    sending: 'Enviando…',
    /** The status line while a reply that redoes the list runs: the old
     * list stays on screen until the new one comes (#1084). */
    redoing: 'Refazendo a lista…',
    nothing: 'Nada marcado ainda.',
    /** The bar's left side before any mark: only what each card shows (#966; the stars are in its fold). */
    hint: 'Marque Já vi ou Trocar',
    /** The acrescentar's words the reading did not take (#272): the Cartaz is not redone until the Dono decides. */
    unread: (words: readonly string[]) =>
      `Não entendi ${quoted(words)}. Se enviar assim, fica só como anotação.`,
    /** The acrescentar's list filters (#1073): it does not apply them, Editar o pedido does, filled with them (#1221). The
     * words it did not take follow. Only what is true, and where to change it (#1352). */
    unreadFilters: (
      filters: readonly string[],
      words: readonly string[] = [],
    ) =>
      [
        `${quoted(filters)} ${filters.length === 1 ? 'é um filtro' : 'são filtros'}: mude em Editar o pedido.`,
        words.length > 0 && `Não entendi ${quoted(words)}.`,
        'Se enviar assim, fica só como anotação.',
      ]
        .filter((part): part is string => typeof part === 'string')
        .join(' '),
    /** The acrescentar's only unread part is an exclusion the app understood (#1411): the button applies it. */
    understoodFilters: (filters: readonly string[]) =>
      `Entendi ${quoted(filters)}.`,
    applyExclusion: (names: readonly string[]) =>
      `Tirar ${joinList(names)} e refazer`,
    editRequest: 'Editar o pedido',
    sendAnyway: 'Enviar assim',
    edit: 'Corrigir',
    /** What was marked, in a sentence: "2 trocados, 1 nunca mais e 1 já visto" (#1409), "2 filmes com estrelas": each part a
     * number and its noun (#1449). Empty with nothing marked. */
    summary: (
      counts: {
        swap: number
        never: number
        seen: number
        rewatch?: number
        stars: number
        comments: number
        addition: boolean
        mood: boolean
        bringBack?: number
      },
      kind: TitleKind = 'film',
    ) =>
      joinList(
        [
          counts.swap > 0 && plural(counts.swap, 'trocado', 'trocados'),
          counts.never > 0 && `${counts.never} nunca mais`,
          counts.seen > 0 && plural(counts.seen, 'já visto', 'já vistos'),
          (counts.rewatch ?? 0) > 0 && `${counts.rewatch} Reveria`,
          counts.stars > 0 &&
            `${plural(counts.stars, NOUN[kind].one, NOUN[kind].many)} com estrelas`,
          counts.comments > 0 &&
            plural(counts.comments, 'comentário', 'comentários'),
          counts.addition && '1 acréscimo ao pedido',
          counts.mood && '1 Clima novo',
          (counts.bringBack ?? 0) > 0 && `${counts.bringBack} Trazer de volta`,
        ].filter((item): item is string => typeof item === 'string'),
      ),
  },
} as const

// The words of the chosen film on a closed Cartaz (#264): what each Presente was predicted to give beside how she
// received it, both on the 1 to 10 scale of the Já vi (#272).

export const CHOSEN = {
  /** "Filme escolhido", or "Série escolhida" in a show Sessão (#804). */
  title: chosenTitle,
  /** The chosen film without a card: "Curta da Madrugada (2010)". */
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  /** Her comment in the Feedback, quoted (#272). */
  comment: (text: string) => `“${text}”`,
  /** The Presentes with no Reação, in one muted line (#272). */
  noReaction: (names: string) => `${names}: sem reação`,
  reactionLine,
} as const

// The words of Nada agradou? (#549): after two versions with every film Trocado or Já vi, the Cartaz asks for a new
// request above the list.

export const ASK = {
  title: 'Nada agradou? O que vocês querem hoje?',
  lead: 'Nenhum filme ficou nas duas últimas listas. Diga o que vocês querem e o Cartaz refaz a lista.',
  moods: 'Clima',
  moodsHint: 'outro Clima refaz a lista inteira',
  presets: 'Programa',
  request: 'Pedido',
  requestHint: '“algo leve pra rir”, “só 1h30”, “nada de terror”',
} as const

/** The box with the Programa's name in it, or out of it. */
export function withPreset(text: string, preset: string, on: boolean) {
  const without = text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '' && part !== preset)
  return (on ? [...without, preset] : without).join(', ')
}

// What "Refeito" counts (#1092): since the version the Dono's own reply answered, not only since the version before
// this one. Two Donas who send at once make two versions; each, back on the Cartaz, sees all that changed since the
// list she answered.

type Redone = {
  /** How many films of her list are gone. */
  readonly left: number
  /** Why each one left, where a version says it, in her list's order. */
  readonly dropped: ReadonlyArray<BillboardDropped>
  /** How many films came in. */
  readonly arrived: number
}

/** Nothing changed: her reply made no new version (#1286). */
const UNCHANGED: Redone = { left: 0, dropped: [], arrived: 0 }

/** What changed since version `since` (the one she replied to); without it, or when it is the version before, what this
 * version changed. When it is this very version ("Enviar assim", a comment that redid nothing), nothing did: the Refeito of
 * the last redo is not said again (#1286). */
export const redoneSince = (billboard: Billboard, since?: number): Redone => {
  if (since !== undefined && since >= billboard.version) return UNCHANGED
  const earlier = billboard.earlier ?? []
  const base =
    since === undefined || since >= billboard.version - 1
      ? undefined
      : earlier.find((v) => v.version === since)
  if (!base)
    return {
      left: billboard.dropped.length,
      dropped: billboard.dropped,
      arrived: billboard.films.filter((film) => film.new).length,
    }
  const now = new Set(billboard.films.map((film) => film.id))
  const before = new Set(base.films)
  // The later drop of a film says why it left last.
  const why = new Map(
    [
      ...earlier
        .filter((v) => v.version > base.version)
        .flatMap((v) => v.dropped),
      ...billboard.dropped,
    ].map((drop) => [drop.id, drop]),
  )
  const gone = base.films.filter((id) => !now.has(id))
  return {
    left: gone.length,
    dropped: gone.flatMap((id) => why.get(id) ?? []),
    arrived: billboard.films.filter((film) => !before.has(film.id)).length,
  }
}

// The request on the Cartaz's shelf label: what the Dono asked for. The engine's reading (`request.parts`) also carries the
// IMDb floor, which holds for every Recomendação (docs/decisions/recommendation.md, Nota mínima): it is no limit of this
// night, so the label and the empty Cartaz leave it out (#277). A Nota mínima she asked is hers, and the label says it (#1092).

/** A time as the engine writes it: "20min", "2h", "1h30". */
const TIME = String.raw`\d+h(?:\d{2})?|\d+min`
const MOST = new RegExp(`^até (${TIME})$`, 'u')
const LEAST = new RegExp(`^pelo menos (${TIME})$`, 'u')
const BOTH = new RegExp(`^de (?:${TIME}) a (?:${TIME})$`, 'u')

/** The duration limit ("até 20min", "pelo menos 1h30", "de 1h30 a 2h"), not a year's ("até 1999"). */
const isDuration = (part: string) =>
  MOST.test(part) || LEAST.test(part) || BOTH.test(part)

/** The two ends of the duration said once (#1298): "até 2h" and "pelo
 * menos 1h30" are "de 1h30 a 2h", as the bar by Recomendar says them. */
export const joinDurations = (parts: readonly string[]): string[] => {
  const most = parts.map((p) => MOST.exec(p)?.[1]).find(Boolean)
  const least = parts.map((p) => LEAST.exec(p)?.[1]).find(Boolean)
  if (!most || !least) return [...parts]
  return parts.flatMap((part) => {
    if (MOST.test(part)) return [`de ${least} a ${most}`]
    return LEAST.test(part) ? [] : [part]
  })
}

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()

/** An acrescentar the label already says (#1352): its words are one of the label's items ("leve"), or each time in it ("mais
 * curto, até 1h40") is in a duration item ("até 1h40"), so the label would say it twice. */
export const echoes = (words: string, items: readonly string[]): boolean => {
  if (items.map(fold).includes(fold(words))) return true
  const times = fold(words).match(new RegExp(TIME, 'gu')) ?? []
  const durations = items.filter(isDuration).map(fold)
  return (
    times.length > 0 &&
    times.every((time) =>
      durations.some((item) => item.split(/\s+/u).includes(time)),
    )
  )
}

/** Words a request says around what it asks: no fact of the night. */
const FILLER = new Set([
  'a',
  'o',
  'um',
  'uma',
  'algo',
  'alguma',
  'coisa',
  'filme',
  'filmes',
  'serie',
  'de',
  'do',
  'da',
  'pra',
  'para',
  'e',
  'com',
  'hoje',
  'que',
  'seja',
  'quero',
  'queremos',
  'ver',
])

/** What she wrote, when the label already says all of it (#1407): each word but the filler is a word of the label, or it
 * echoes it. Then the label says the night once, and her note does not repeat it. */
export const repeatsLabel = (
  words: string,
  items: readonly string[],
): boolean => {
  if (echoes(words, items)) return true
  const label = new Set(fold(items.join(' ')).split(/[^\p{L}\p{N}]+/u))
  const said = fold(words)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '' && !FILLER.has(word))
  return said.length > 0 && said.every((word) => label.has(word))
}

/** The parts of the request the Dono asked for, in order: all but the floor (`floor`), the duration said once. */
export const askedParts = (request: {
  readonly parts: readonly string[]
  readonly floor?: string
}) => joinDurations(request.parts.filter((part) => part !== request.floor))

const IN_WORDS = [
  '',
  '',
  'dois',
  'três',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
  'dez',
]

/** The shelf label of a Session outside the Cartaz (Contar), the same as the Cartaz's (#272): who, as the engine's
 * `requestWho` says it ("Você", "Iara", "Vocês quatro"), the duration, the Climas, the other Restrições. `constraints` are
 * the Session's labels, the duration first. */
export const sessionLabel = (s: {
  attendees: readonly { name: string; owner: boolean }[]
  moods: readonly string[]
  constraints: readonly string[]
}): string[] => {
  const [only] = s.attendees
  const who =
    s.attendees.length === 1 && only
      ? only.owner
        ? 'Você'
        : only.name
      : `Vocês ${IN_WORDS[s.attendees.length] ?? s.attendees.length}`
  const constraints = joinDurations(s.constraints)
  return [
    who,
    ...constraints.filter(isDuration),
    ...s.moods,
    ...constraints.filter((c) => !isDuration(c)),
  ]
}

export const SESSION_SHEET = {
  /** Over each Presente's tab: what the app knows of each one. */
  people: 'Fatos de cada um',
  /** The name of one Presente's list of lines, for a screen reader. */
  why: 'Por que',
  /** The tabs' name, for a screen reader. */
  tabs: 'De quem',
  /** A Presente with no Fato about the film. */
  noFact: (name: string) => `${name}: sem fato sobre este filme`,
  /** A Presente's tab with nothing to say: no line, no Nota prevista. */
  nothing: 'Nada a dizer sobre este filme ainda.',
} as const

// The Link da Sessão's words: the Dono's share button on the Session's page and the Presente's pages (#180, #275).
// The Presente has no login and may not know the app: no jargon on her side.

/** "Bruno" when the link knows who opened the Session, else "quem te mandou o link". */
const who = (owner: string | null) => owner ?? 'quem te mandou o link'

export const PARTICIPATION = {
  share: 'Link para os Presentes',
  /** What Compartilhar sends with the link (#655). */
  shareTitle: 'Filme de hoje',
  shareText: 'Vem escolher o filme de hoje:',
  /** The link's tab and its preview in a chat. */
  preview: (owner: string | null, names: readonly string[]) => ({
    title: owner
      ? `${owner} chamou você pra escolher o filme`
      : 'Escolha o filme da noite',
    description: `Escolha o filme com ${listed(names)}. Sem login: é só tocar no seu nome.`,
  }),
  /** Under the posters of the link's preview card (#1997). */
  cardCount: (films: number) =>
    films === 1 ? '1 filme na lista' : `${films} filmes na lista`,
  /** Before the day, which the screen sets on one line (#1359). */
  invited: (owner: string | null) =>
    owner
      ? `${owner} chamou você pra escolher o filme · `
      : 'Escolha o filme da noite · ',
  pick: 'Quem é você?',
  opened: 'abriu a Sessão',
  noLogin: 'Não precisa de conta. Toque no seu nome para votar.',
  unavailable: {
    broken: 'Esse link não abre',
    brokenLead:
      'O link pode ter vindo cortado ou ser de outra Sessão. Peça um novo pra quem te mandou.',
    closed: 'Essa Sessão já fechou',
    deleted: 'Esta Sessão foi excluída',
    deletedLead: 'O link deixou de aceitar votos e respostas.',
    /** What the night ended with: the chosen film, when the Feedback named one. */
    closedLead: (chosen: string | null) =>
      chosen
        ? `Vocês viram ${chosen}. A votação acabou; na próxima, peça o link novo pra quem te mandou.`
        : 'A Sessão terminou sem filme escolhido, e a votação acabou. Na próxima, peça o link novo pra quem te mandou.',
  },
  unknownPerson: 'Esse nome não está nesta Sessão. Toque no seu nome abaixo.',
  as: 'Você entrou como',
  notYou: 'Não é você?',
  /** The opener's way back, in place of "Não é você?" (#376). */
  toCartaz: 'Voltar ao Cartaz',
  films: 'Filmes da Sessão',
  /** The count is the list shown; an Indicação (#506) adds to what the filmes picked, and says so (#939). */
  lead: (n: number, nominated = 0) =>
    nominated > 0
      ? `Os ${n} filmes da noite: ${n - nominated === 1 ? '1 recomendado' : `${n - nominated} recomendados`} e ${nominated === 1 ? '1 indicado' : `${nominated} indicados`} por quem está na Sessão.`
      : n === 1
        ? 'O filme recomendado pra noite.'
        : `Os ${n} filmes recomendados pra noite, do primeiro ao último da ordem.`,
  /** To a child (#1222): what to do, in her words, no "ordem". */
  childLead: (n: number) =>
    n === 1
      ? 'O filme de hoje. Toque em Votar e diga se quer ver.'
      : `Os ${n} filmes de hoje. Toque em Votar e diga quais você quer ver.`,
  empty: 'A Sessão ainda não tem filmes.',
  vote: 'Votar nos filmes',
  /** Films that came in after her Votos: an extra she may skip, never a new to-do (#939). */
  voteNew: (n: number) =>
    n === 1 ? 'Votar no que chegou' : `Votar nos ${n} que chegaram`,
  /** After her Votos, what she may still do, rows of one weight (#1355). */
  optional: 'Se quiser',
  questionsTitle: 'Quer ajudar a acertar da próxima?',
  /** A Dona decides for herself: no one else to name (#1214). */
  questionsLead: (owner: string | null, dona = false) =>
    dona
      ? 'Perguntas rápidas sobre filmes que você já viu.'
      : `Perguntas rápidas sobre filmes que você já viu. ${owner ?? 'Quem abriu a Sessão'} decide se elas entram no seu gosto.`,
  mine: (vote: 'yes' | 'no') =>
    vote === 'yes' ? 'Você topou' : 'Você recusou',
  /** A film that came in after her Votos, on a list where she voted the rest: a quiet tag on its row (#1413); the "Se
   * quiser" row to vote on it says the rest, once (#1457). */
  arrived: 'novo',
  /** What her não and her "vi" took out, each said apart (#1288). */
  leftNo: (titles: readonly string[]) =>
    `${titles.length === 1 ? 'Saiu' : 'Saíram'} da noite pelo seu não: ${titles.join(', ')}.`,
  leftSeen: (titles: readonly string[]) =>
    `${titles.length === 1 ? 'Saiu' : 'Saíram'} da noite porque você já viu: ${titles.join(', ')}.`,
  /** The IMDb chip, with its votes as the Cartaz's (#1288). */
  imdb: (rating: string, votes: string) => `${rating} IMDb · ${votes} votos`,
  who,
} as const

/** "Chamar" on the Cartaz (#396, #1509): the Dono's words, the code's page read by the room. */
export const SESSION_QR = {
  /** The head's one way in (#1509): it opens the QR, the code and Compartilhar. */
  call: 'Chamar',
  title: 'Entrem pelo celular',
  lead: 'Aponte a câmera para o código: cada um toca no seu nome e vota nos filmes.',
  image: 'QR code do link para os Presentes',
  close: 'Fechar',
  /** Under the QR (#646): where to type the code, on a TV browser or a phone without a camera. */
  codeLead: (where: string) => `Sem câmera? Abra ${where} e digite o código:`,
  code: 'Código da Sessão',
} as const

/** "Bruno, Iara e Quim". */
function listed(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`
}

// The Presentes' names in one line, beside their avatars (`session-parts.tsx`). Code, not a component: it stays out
// of the component files, as Fast Refresh needs.

/** "Bruno, Vera, Teo". */
export const names = (people: readonly { readonly name: string }[]) =>
  people.map((p) => p.name).join(', ')

export const REWATCH = {
  label: 'Já vi, mas reveria',
  group: (n: number, show = false) =>
    `Já vi, mas reveria ${show ? 'a série' : 'o filme'} ${n}`,
  /** The link the row is folded behind. */
  open: 'Já vi, mas reveria…',
  /** A Presente's pill, which shows only her name. */
  person: (name: string) => `${name} reveria`,
  /** The film sheet's button, pressed or not. */
  sheet: 'Já vi, mas reveria',
  /** Under the film sheet's button, once pressed. */
  sheetOn: 'Vai junto com o seu voto: o filme fica na lista.',
  /** A guest's reveria in the Dono's list of answers that wait. */
  waiting: (film: string) => `Já viu ${film}, mas reveria`,
} as const

/** The Dono's Programas (#635): saving one from a session form, and Meu
 * gosto's list, with the ones the app comes with (#1154). */
export const PROGRAMS = {
  /** The tag before an own Programa's summary, on the form's chips. */
  own: 'seu',
  save: {
    summary: 'Salvar como Programa',
    lead: 'Guarda com um nome os Climas e as Restrições marcados, para marcar tudo de novo com um toque.',
    name: 'Nome do Programa',
    nameHint: 'até 40 letras, diferente dos seus outros Programas',
    submit: 'Salvar Programa',
    saved:
      'Programa salvo. Ele aparece depois dos Programas que já vêm no app.',
  },
  list: {
    title: 'Programas',
    lead: 'Os que já vêm no app e os seus, como aparecem em Nova Sessão. O que você muda ou exclui aqui vale só para você.',
    empty:
      'Nenhum Programa. Em Nova Sessão, marque os Climas e as Restrições e toque em Salvar como Programa.',
    /** Whose each one is, before what it marks. */
    fixed: 'do app',
    changed: 'do app, mudado por você',
    edit: 'Editar',
    editLabel: (name: string) => `Editar o Programa ${name}`,
    name: 'Nome',
    editSubmit: 'Salvar Programa',
    editSubmitting: 'Salvando…',
    remove: 'Excluir',
    removeLabel: (name: string) => `Excluir o Programa ${name}`,
    restoreLead:
      'Você mudou ou excluiu Programas do app. Restaurar traz todos de volta como vieram; os que você criou ficam.',
    restore: 'Restaurar padrões',
  },
  refusals: {
    'programa-nome': 'Dê ao Programa um nome de até 40 letras.',
    'programa-usado':
      'Já existe um Programa com esse nome. Escolha outro nome.',
    'programa-vazio':
      'Marque pelo menos um Clima ou uma Restrição para salvar o Programa.',
  } satisfies Record<ProgramSaveRefusal, string>,
}

/** What Meu gosto says after a post (`?programa=`). */
export const PROGRAM_ANSWERS = {
  salvo: 'Programa salvo.',
  tirado: 'Programa excluído.',
  restaurado: 'Programas do app restaurados.',
  ...PROGRAMS.refusals,
  'programa-campos':
    'Confira a duração (em minutos), os anos (de 1870 a 2100) e a idade da criança (até 17).',
  'programa-sumiu':
    'Esse Programa não existe mais. Recarregue a página para ver os seus.',
  indisponivel:
    'Não deu para mexer nos Programas agora. Tente de novo daqui a pouco.',
  falha: 'Não deu para mexer nos Programas. O erro ficou registrado.',
} satisfies Record<ProgramAnswer, string>

/** The answers that are not refusals. */
export const PROGRAM_DONE: ReadonlySet<ProgramAnswer> = new Set<ProgramAnswer>([
  'salvo',
  'tirado',
  'restaurado',
])

const sessionCopyQuoted = (words: string) => `“${words}”`

/** A name or title a reading could not decide: “X” pode ser A ou B. */
const ambiguity = (words: string, candidates: readonly string[]) =>
  candidates.length === 0
    ? `${sessionCopyQuoted(words)} não está no Catálogo`
    : `${sessionCopyQuoted(words)} pode ser ${joinList(candidates, 'ou')}`

const films = (n: number) =>
  n === 0 ? 'nenhum filme' : n === 1 ? '1 filme' : `${n} filmes`

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** A reading's item as a person says it (#272): "Presente: Iara" is
 * "Iara", and the logged-in Dono is "você"; "Clima: leve" is "leve". */
export const spoken = (label: string, owner?: string): string => {
  const person = /^Presente: (.+)$/.exec(label)?.[1]
  if (person !== undefined) return person === owner ? 'você' : person
  return label.replace(/^Clima: /, '')
}

export const SESSIONS = {
  /** The way back of a Hoje screen (#991). */
  today: 'Hoje',
  unavailable: 'Não deu para abrir as Sessões. O erro ficou registrado.',
  films,

  list: {
    title: 'Sessões',
    create: 'Nova Sessão',
    filters: 'Filtrar Sessões',
    all: 'Todas',
    pending: 'Para contar',
    /** After Excluir (#936). */
    deleted: 'Sessão excluída.',
    empty: 'Nenhuma Sessão ainda.',
    emptyLead:
      'Uma Sessão é uma noite de filme: você diz quem vai assistir, e a prateleira traz os filmes com o porquê de cada um.',
    emptyAction: 'Pedir filme',
    pendingEmpty: 'Nenhuma Sessão esperando o Como foi.',
    pendingEmptyLead: 'Depois de ver um filme, conte aqui como foi.',
    feedback: 'Contar como foi',
    /** "Viram <title>": the title set apart in italic (#1427). */
    saw: 'Viram',
    outside: 'Viram um filme fora do Catálogo',
    nothing: 'Não viram nada',
    /** A row's state (#272). */
    /** Her Sessions' Estatísticas (#623). */
    stats: 'Estatísticas',
    toTell: 'para contar',
    /** Open on the day it was opened: nothing to tell yet (#936). */
    open: 'aberta',
    told: 'contada',
    /** After the open Session's first three titles (#272). */
    more: (count: number) => ` e mais ${count}`,
    /** The row's caption: who watched, "Você" first (#1427). */
    who: (you: boolean, others: readonly string[]) =>
      joinList(you ? ['Você', ...others] : others),
  },

  session: {
    title: 'Sessão de',
    unknown: 'Não encontrei essa Sessão.',
    unknownLead: 'O endereço pode estar errado, ou a Sessão é de outro Dono.',
    toList: 'Ver Sessões',
    toNew: 'Pedir filme',
    /** The ⋯ menu of the page's head (#272). */
    menu: 'Mais ações da Sessão',
    /** The ⋯'s sheet, its title (#1533). */
    menuTitle: 'Sessão',
    /** Its group's Estatísticas (#623). */
    groupStats: 'Estatísticas deste grupo',
    /** The ⋯'s undo of tonight's film, the match too (#1511). */
    reopen: 'Desfazer o filme de hoje',
    /** The Dono's own swipe on the Link da Sessão (#376). */
    vote: 'Votar',
    /** Unfinished turns kept in this browser (#1530). */
    voteBack: 'Voltar à votação',
    /** Before the Presentes' names in the head, for the screen reader (#1090). */
    attendeesLabel: 'Presentes:',
    notices: {
      aberta: 'Sessão aberta.',
      regerada:
        'Recomendação refeita. No topo do Cartaz, o que saiu e quantos entraram.',
      anotada: 'Resposta salva na Sessão. A lista não mudou.',
      'perguntas-gravadas':
        'Respostas salvas. O escolhido de cada par ganhou uma Nota fraca e o outro ficou como Já visto.',
      'perguntas-descartadas': 'Respostas descartadas.',
      contada: 'Feedback salvo e Sessão fechada.',
      corrigida: 'Correção salva.',
      hoje: 'Filme de hoje confirmado. Os Votos fecharam.',
      reaberta: 'Match desfeito. Os Votos estão abertos de novo.',
      'ja-contada':
        'Esta Sessão já foi contada. Mude em Corrigir o que contei.',
    } satisfies Record<SessionNotice, string>,
    /** Right after Contar (#1358), the merge with a Como foi too: the film told, by its title, and that each Nota went in;
     * null is "não vimos nada", a null title a film outside the Catálogo. */
    toldNotice: (chosen: { title: string | null } | null, alone: boolean) =>
      chosen === null
        ? alone
          ? 'Gravado: você não viu nada.'
          : 'Gravado: vocês não viram nada.'
        : `Gravado: ${chosen.title ?? 'um filme fora do Catálogo'}, ${alone ? 'com a sua nota' : 'com a nota de cada um'}.`,
    /** Her Contar came after another Dono's (#1287): who told it, by the
     * head's label ("Você" when it was her, in another tab). */
    toldBy: (name: string) =>
      `${name} já contou esta Sessão. Mude em Corrigir o que contei.`,
    refusals: {
      nada: 'Nada marcado ainda.',
      leitura:
        'Não entendi parte do acrescentar, e nada foi salvo. Corrija o texto ou envie assim mesmo.',
      texto:
        'A resposta não bate com o Cartaz desta Sessão. Recarregue a página e marque de novo.',
      fechada: 'Esta Sessão já está fechada.',
      regerar:
        'A resposta ficou salva, mas não deu para refazer a Recomendação agora. Tente de novo daqui a pouco.',
      hoje: 'Esse filme saiu da lista. Veja a sugestão de novo.',
      'hoje-presente':
        'Só um Dono entre os Presentes confirma o filme de hoje.',
      indisponivel:
        'Não deu para salvar a resposta agora. Tente de novo daqui a pouco.',
      falha: 'Não deu para salvar. O erro ficou registrado.',
    } satisfies Record<ReplyRefusal, string>,
    addition: (text: string) =>
      `Anotei “${text}” nesta Sessão. Para guardar um gosto,`,
    additionLink: 'vá à página da Pessoa.',
    /** "Enviar assim" kept the acrescentar and redid nothing (#1293): only what happened. */
    additionNoted: (text: string) =>
      `${sessionCopyQuoted(text)} ficou como anotação; a lista não mudou.`,
    /** The acrescentar as the Leitura do pedido read it (#200). */
    additionRead: (text: string) => `Você acrescentou “${text}”.`,
    /** What the acrescentar put in the request, as it is now (#1352). */
    additionAdded: (labels: readonly string[]) =>
      `O pedido agora é ${labels.join(', ')}.`,
    /** The kept films a redo took out, under one heading (#1352). */
    keptLeft: 'Saíram da lista',
    /** Who the acrescentar brought in (#272): "Rosa entrou na Sessão." */
    additionPeople: (names: readonly string[]) =>
      names.length === 1
        ? `${capital(names[0] ?? '')} entrou na Sessão.`
        : `${capital(joinList(names))} entraram na Sessão.`,
    additionNotUnderstood: (words: readonly string[]) =>
      `Deixei ${quoted(words)} só como anotação.`,
    additionAmbiguous: (words: string, candidates: readonly string[]) =>
      candidates.length === 0
        ? `${ambiguity(words, candidates)}.`
        : `${ambiguity(words, candidates)}. Diga qual na próxima vez.`,
    additionTaste: 'Para guardar um gosto,',
    /** The sentence of Nova Sessão, read by Recomendar (#1071). */
    sentenceRead: (labels: readonly string[]) =>
      `Da sua frase, entendi: ${labels.join(', ')}.`,
    sentenceNothing: 'Não consegui tirar nada da sua frase para o pedido.',
    sentenceLeftOut: (words: readonly string[]) =>
      `Deixei ${quoted(words)} de fora.`,
    closed: 'Fechada',
    /** A told Session opens with what they saw (#272); plain words, no tape jargon (#1043). */
    returned: 'Sessão contada',
    returnedNothing: 'Não viram nada da prateleira.',
    /** The chosen film the Catálogo does not have (#1034). */
    outsideCatalog: 'Um filme fora do Catálogo',
    again: 'Pedir filme de novo com essa turma',
    /** A Dono who was there corrects a told Session (#344). */
    correct: 'Corrigir o que contei',
    diary: 'Dar a minha nota',
    /** The Cartaz's stars and comments on the film they saw (#272). */
    onCartaz: 'No Cartaz:',
    stars: (n: number) => `${n} de 5 ★`,
    others: (n: number) =>
      n === 1 ? 'O outro filme da prateleira' : `Os outros ${n} da prateleira`,
    shelf: 'A prateleira da noite',
  },

  editAttendees: {
    title: 'Editar Presentes',
    back: 'Voltar à Sessão',
    redo: 'Refazer com estes Presentes',
    correct: 'Continuar para a correção',
    /** While the redo runs, the page from before stays (#1084). */
    redoing: 'Refazendo a lista…',
    refusals: {
      vazio: 'Escolha pelo menos uma Pessoa.',
      falha:
        'Não deu para editar os Presentes agora. Tente de novo daqui a pouco.',
    },
  },
  form: {
    title: 'Nova Sessão',
    label: 'Nova Sessão',
    attendees: 'Quem vai assistir?',
    /** Under the Presentes, before the links to the rating mode of those below the ruler's minimum (#571, #933). */
    fewRatings: 'Poucas Notas, a lista acerta menos:',
    /** With more than one of them: the names follow, each a link. */
    fewRatingsMany: 'Poucas Notas, a lista acerta menos. Avaliar o que já viu:',
    /** The Dono herself, among those names. */
    ratingModeOwnShort: 'você',
    /** Under the Presentes of Nova Sessão (#971): a Pessoa made right there, by name, and checked. */
    addPerson: {
      label: 'Vai ver com alguém?',
      hint: 'Escreva o nome.',
      submit: 'Acrescentar',
      submitting: 'Salvando…',
      added: (name: string) => `Pronto: ${name} vai assistir.`,
    },
    /** Who is not a chip of "Quem vai assistir?" (#1156): whom she follows
     * and the Pessoas without a Conta she keeps, by name. */
    others: {
      label: 'Chamar mais alguém',
      hint: 'Quem você segue e as Pessoas de que você cuida.',
      placeholder: 'Buscar pelo nome',
      list: 'Pessoas para chamar',
      choose: 'Escolha',
      none: 'Ninguém com esse nome.',
      create: 'Criar pessoa nova',
      createNamed: (name: string) => `Criar pessoa nova: ${name}`,
    },
    ratingModeLabel: (name: string) => `Avaliar o que ${name} já viu`,
    ratingModeOwnLabel: 'Avaliar o que já vi',
    rule: 'Regra de escolha',
    rules: {
      padrao: 'Padrão, favorece quem gostou menos nas últimas Sessões',
      media: 'Média dos Presentes',
      de: 'O gosto de uma Pessoa',
    },
    /** Films or Séries de TV (#512). */
    kind: 'Filme ou série?',
    kinds: { filme: 'Filme', serie: 'Série' },
    by: 'De quem',
    byHint: 'se a Regra for pelo gosto de uma Pessoa',
    byNone: 'ninguém',
    moods: 'Clima',
    moodsLead: 'Puxa a lista para esse lado; não tira filme.',
    /** The card's name (#1166): the Programas (#402), the Climas and the time, a group each. */
    choices: 'Programa, Clima e tempo',
    choicesNoPrograms: 'Clima e tempo',
    presets: 'Programa',
    /** What a Programa marks, after its chip. */
    presetSummary: {
      since: (year: number) => `desde ${year}`,
      until: (year: number) => `até ${year}`,
      language: (code: string) => `idioma ${code}`,
    },
    count: 'Quantos filmes',
    countHint: 'deixe em branco para usar o padrão',
    words: 'Em uma frase',
    wordsHint: 'opcional. Ler preenche o pedido.',
    wordsPlaceholder: 'algo leve, até 2h',
    read: 'Ler',
    /** The bar's who while only the Dono is checked (#272). */
    alone: 'Só você',
    /** "Para vocês dois", "Para vocês três": the bar's who (#272), as a phrase, not a stray caption (#1298). */
    together: (n: number) =>
      `Para vocês ${['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis'][n] ?? n}`,
    /** "Para Iara": one Presente who is not the Dono (#1298). */
    forOne: (name: string) => `Para ${name}`,
    /** The bar's Restrições, as the Cartaz's label says them (#272). */
    night: {
      /** A Session of Séries de TV (#512). */
      show: 'série',
      noMoods: (names: readonly string[]) => `nada ${names.join(' nem ')}`,
      onlyMoods: (names: readonly string[]) => `só ${names.join(' ou ')}`,
      /** "nota 8+", "nota 7,5+" (#648). */
      minRating: (rating: number) =>
        `nota ${String(rating).replace('.', ',')}+`,
      noSlow: 'nada lento',
      noViolence: 'nada violento',
      noSad: 'nada triste',
      unseen: 'ninguém viu',
      /** "Só filmes que ninguém viu" turned off (#996). */
      seenToo: 'já vistos também',
      watchlistOnly: 'só das listas',
      /** As the Cartaz's top says it (#500). */
      onlyOurs: 'só no que vocês têm',
      child: (age: string) =>
        age === '0' ? 'com criança' : `com criança de ${age} anos`,
      /** The years, the language, the triggers and the votes, each as the Cartaz's label says it (#1103). */
      years: (since: number | null, until: number | null) =>
        until === null
          ? `de ${since} em diante`
          : since === null
            ? `até ${until}`
            : `entre ${since} e ${until}`,
      language: (code: string) => `idioma original: ${code}`,
      triggers: (themes: readonly string[]) =>
        `sem ${themes.map((t) => `“${t}”`).join(', ')}`,
      minVotes: (votes: number) =>
        `${votes.toLocaleString('pt-BR')}+ votos no IMDb`,
      /** The filter sheet's values but the Climas, counted (#1040): a genre she included is a filter, not a limit. */
      filters: (n: number) => `+ ${n} ${n === 1 ? 'filtro' : 'filtros'}`,
    },
    reading: {
      understood: (labels: readonly string[]) =>
        `Entendi: ${labels.join(', ')}.`,
      /** A title the Catálogo does not have, and the search for it. */
      missing: (words: string) =>
        `Não achei ${sessionCopyQuoted(words)} no Catálogo.`,
      missingSearch: 'Buscar em “Parecido com um filme?”',
      nothing: 'Não consegui preencher o pedido pela frase.',
      notUnderstood: (words: readonly string[]) =>
        `Deixei ${quoted(words)} de fora.`,
      ambiguous: (
        items: readonly { words: string; candidates: readonly string[] }[],
      ) =>
        `Confira no formulário. ${items.map(({ words, candidates }) => ambiguity(words, candidates)).join('. ')}.`,
      /** A title of several films: each with “Usar”, as the search. */
      similarAmbiguous: (words: string) =>
        `Qual destes filmes você quis dizer com ${sessionCopyQuoted(words)}?`,
      busy: 'Lendo…',
    },
    constraints: 'Restrições',
    constraintsLead: 'Marque só os limites desta noite.',
    /** The duration out of the fold (#272), under its own question. */
    time: 'Quanto tempo vocês têm?',
    duration: 'Duração máxima',
    /** The Duração mínima (#540). */
    minDuration: 'Duração mínima',
    durationHint: 'em minutos',
    /** Under the other maximum, which takes the time as the chips say it (#1424). */
    durationTyped: 'ex.: 1h40 ou 100 minutos',
    /** The chips' "no limit" (#1043). */
    /** The minutes field under the chips, for any other time. */
    durationOther: 'Outra duração máxima',
    /** The chip that opens it (#1157). */
    durationOtherChip: 'outra',
    since: 'Lançado desde',
    until: 'Lançado até',
    yearHint: 'ano',
    language: 'Idioma original',
    languageHint: 'ex.: português',
    child: 'Criança',
    /** Under a child Programa, as chips (#1103). */
    youngestAge: 'Idade da criança mais nova',
    youngestAgeLead: 'L: só filmes livres. 10 ou 12: até essa idade.',
    /** The lead when the chips start on a marked child's age (#1276). */
    youngestAgeOf: (name: string, age: number) =>
      age === 0
        ? `A de ${name}: só filmes livres. L, 10 e 12 trocam a classificação.`
        : `${age} anos, a idade de ${name}. L, 10 e 12 trocam a classificação.`,
    /** The chips' ages: "L" is 0, a child with no age (only "livre"). */
    youngestAges: [
      { value: 0, label: 'L' },
      { value: 10, label: '10' },
      { value: 12, label: '12' },
    ],
    childNone: 'sem criança',
    childNoAge: 'com criança, só filmes livres',
    childAge: (age: number) => (age === 1 ? '1 ano' : `${age} anos`),
    triggers: 'Gatilhos a evitar',
    /** The Does the Dog Die topics, which come in English (#1296). */
    triggersHint:
      'Temas do Does the Dog Die, em inglês e separados por vírgula, como a dog dies, jump scares.',
    similar: 'Parecido com',
    similarHint: 'IDs do IMDb (tt…), separados por vírgula',
    similarNone: 'Nenhum filme ainda. Busque acima e toque em Usar.',
    unseen: 'Só filmes que ninguém viu',
    /** The "Já vi?" of the Sessão's Filtros (#1294). */
    seenLabel: 'Já viram?',
    unseenOnly: 'Só o que ninguém viu',
    unseenToo: 'Também os já vistos',
    /** Nova Sessão's rating line: the age is the Presentes' (#1276). */
    ratingByChild:
      'Segue a criança mais nova: marque-a em Quem vai assistir, ou escolha um Programa com criança.',
    noSlow: 'Nada lento',
    noViolence: 'Nada violento',
    noSad: 'Nada triste',
    /** Only films on some Presente's watchlist (#504). */
    watchlistOnly: 'Só das nossas listas',
    /** The Climas turned away (#272): “nada de terror”. */
    noMoods: 'Nada de',
    /** Over the Climas' chips under “nada de” (#346). */
    noMoodsHint: 'tira os filmes dos Climas marcados',
    /** The only Climas (#444): “só terror”. */
    onlyMoods: 'Só de',
    /** Over the Climas' chips under “só de” (#444). */
    onlyMoodsHint: 'deixa só os filmes do gênero dos Climas marcados',
    /** The Nota mínima (#648): its select and choices ("8+"). */
    minRating: 'Nota mínima no IMDb',
    minRatingNone: 'Qualquer',
    minRatingChoice: (rating: number) => `${String(rating).replace('.', ',')}+`,
    /** The fewest IMDb votes (#648): "50.000+". */
    minVotes: 'Votos no IMDb',
    minVotesNone: 'Qualquer',
    minVotesChoice: (votes: number) => `${votes.toLocaleString('pt-BR')}+`,
    seriesOrder: 'Série na ordem',
    seriesOrderLead:
      'Na opção padrão, a continuação só entra se todo mundo viu o filme anterior. Vale para séries de filmes, não para franquias como Marvel ou Star Wars.',
    seriesOrders: {
      anterior: 'Só se viram o anterior',
      todos: 'Só se viram todos os anteriores',
      'tanto-faz': 'Tanto faz',
    },
    seriesOrderDefault: 'padrão',
    submit: 'Recomendar',
    submitting: 'Abrindo…',
    /** The open Session of today the Dono is in (#548), by the others' names and the hour it opened ("20h05"), so she knows
     * which one (#1037). */
    today: (others: readonly string[], at: string | null) => {
      const when = at ? ` às ${at}` : ''
      return others.length > 0
        ? `Você já abriu a Sessão de hoje com ${joinList(others)}${when}.`
        : `Você já abriu uma Sessão só sua hoje${when}.`
    },
    /** After it, once the Dono presses Recomendar (#933). */
    todayAsk: 'Continuar nela ou abrir outra?',
    continueToday: 'Continuar nela',
    another: 'Abrir outra',
    searchFold: 'Parecido com um filme?',
    searchLabel: 'Buscar um filme',
    details: 'Mais opções',
  },

  refusals: {
    frase: 'Escreva a frase antes de tocar em “Ler”.',
    'frase-longa': `A frase passa de ${REQUEST_READING_MAX_LENGTH} caracteres. Encurte e toque em “Ler” de novo.`,
    presentes: 'Marque pelo menos um Presente.',
    de: '“O gosto de uma Pessoa” precisa de uma Pessoa entre os Presentes.',
    quantos: 'Escolha de 1 a 50 filmes.',
    duracao: 'A duração máxima precisa ser de pelo menos um minuto.',
    'duracao-min': 'A duração mínima precisa ser de pelo menos um minuto.',
    anos: 'Use anos de quatro dígitos, do mais antigo para o mais recente.',
    crianca: 'A idade da criança vai de 0 a 17.',
    nota: 'Escolha a nota mínima na lista, de 7,5 a 9,5.',
    votos: 'Os votos mínimos vão de 1.000 a 1.000.000.',
    parecido:
      '“Parecido com” leva IDs do IMDb (tt…) de filmes do Catálogo, separados por vírgula.',
    servicos:
      'Marque pelo menos um serviço em “Só o que temos”, ou desligue o filtro.',
    com: '“Com” leva diretores, roteiristas ou atores com filme no Catálogo: escolha cada um na busca.',
    pessoa:
      'Alguém da lista saiu do cadastro. Recarregue a página e marque quem vai assistir.',
    pedido: 'Um valor do formulário não vale. Confira e peça de novo.',
    ...PROGRAMS.refusals,
    'limite-sessoes':
      'Sua conta já tem o máximo de Sessões abertas. Conte como foi ou exclua uma antes de abrir outra.',
    indisponivel: 'Não deu para recomendar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<SessionRequestRefusal, string>,
} as const

/** The edit form of an open Session (#372). */
export const SESSION_EDIT = {
  /** Nova Sessão's fields, the same here. */
  form: SESSIONS.form,
  unavailable: SESSIONS.unavailable,
  back: 'Voltar à Sessão',
  title: 'Editar o pedido',
  label: 'Editar o pedido da Sessão',
  lead: 'Os filmes que ainda valem ficam no lugar; os outros dão vaga a novos. Mudar o Clima troca a lista toda.',
  /** In the head's ⋯ menu of an open Session. */
  menu: 'Editar pedido',
  /** Come from the Cartaz's acrescentar with a list filter (#1221). */
  filled: (words: readonly string[]) =>
    `${words.map((w) => `“${w}”`).join(', ')}, do Cartaz, já ${words.length > 1 ? 'estão' : 'está'} nos Filtros. Para valer, toque em Salvar e refazer.`,
  words: 'O pedido',
  wordsHint: 'opcional. As palavras ficam guardadas com a Sessão.',
  submit: 'Salvar e refazer',
  /** The save bar's line (#1166): what this edit puts in and takes out of the request, against the form as it came. */
  changed: (added: readonly string[], removed: readonly string[]) =>
    added.length + removed.length === 0
      ? 'Nada mudou ainda.'
      : [
          added.length > 0 ? `Entra: ${added.join(' · ')}.` : null,
          removed.length > 0 ? `Sai: ${removed.join(' · ')}.` : null,
        ]
          .filter((part) => part !== null)
          .join(' '),
  unknown: 'Não encontrei essa Sessão.',
  closed:
    'Esta Sessão já foi contada: o pedido dela não muda mais. Para mudar quem estava, use Corrigir o que contei.',
  absent: 'Só quem estava na Sessão edita o pedido dela.',
  refusals: {
    ...SESSIONS.refusals,
    fechada:
      'Esta Sessão foi contada enquanto você editava: o pedido dela não muda mais.',
    ausente: 'Só quem estava na Sessão edita o pedido dela.',
  } satisfies Record<SessionEditRefusal, string>,
}

/** The fold of the earlier acrescentares on the request (#1092). */
export const EARLIER_ADDITIONS = 'pedido anterior'

/** An acrescentar on the request (#1352): her words as a quiet line, never
 * in a chip's shape, which reads as a filter that is on. */
export const ANNOTATION = (words: string) => `anotação: “${words}”`

// Hoje é este (#398): the words of tonight's film on the Cartaz and on the Link da Sessão.

/** Who still owes her Votos: the Dono who looks (`you`) and the others by name. */
export type Missing = {
  readonly you: boolean
  readonly others: readonly string[]
}

/** "Falta o seu Voto e os de Iara e Teo.", "Falta o Voto de Iara.", "Faltam os Votos de Iara e Teo." (#966). */
const missingVotes = ({ you, others }: Missing) => {
  if (you)
    return others.length === 0
      ? 'Falta o seu Voto.'
      : `Falta o seu Voto e ${others.length === 1 ? 'o' : 'os'} de ${joinList(others)}.`
  return others.length === 1
    ? `Falta o Voto de ${joinList(others)}.`
    : `Faltam os Votos de ${joinList(others)}.`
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
  /** Why it comes first, each part its own sentence (#1649): "O que teve mais sins. Porque você gosta de Rui Tavares." */
  why: (parts: readonly string[]) =>
    parts.map((part) => (/[.!?]$/u.test(part) ? part : `${part}.`)).join(' '),
  /** The Cartaz section title of one film, in the singular: "Ligados a X" is "Ligado a X" here (#1043). The Aposta's title,
   * a bare word under the film, says what the bet is (#1298). */
  reason: (title: string) =>
    title === 'Aposta'
      ? 'Uma aposta: quem tem gosto parecido deu nota alta'
      : title
          .replace(/^Ligados a /, 'Ligado a ')
          .replace(/^Parecidos com /, 'Parecido com '),
  /** Who has not sent her Votos yet, with the suggestion of the Votos so far shown. */
  sofar: (missing: Missing) =>
    `Com os Votos de agora. ${missingVotes(missing)}`,
  /** Who has not sent her Votos yet, before the Dono asks. */
  waiting: (missing: Missing) => missingVotes(missing),
  ask: 'Sugerir com os Votos de agora',
  confirm: 'Confirmar',
  confirming: 'Salvando…',
  /** Whoever cannot confirm: the Dono who opened it, by name when the screen knows it (#1238). */
  ownerConfirms: (owner: string | null = null) =>
    owner ? `${owner} confirma o filme.` : 'Quem abriu a Sessão confirma.',
  /** On the link, a Dona who did not open the Session: she confirms on the Cartaz, logged in (#1238). */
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
