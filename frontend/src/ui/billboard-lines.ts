import type { LineLink } from '@filmes/engine/line-link'
import type { BillboardReaction } from '@filmes/engine'
import { ratingText } from './ds/nota'

// The Cartaz's words (#111).

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

/** "a", "a e b", "a, b e c". */
const andList = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

/** "Painel: Desconhecido · Até 1999", or "Painel: tudo no padrão". */
/** Each run of words in quotes: “nada de animação”, “xpto”. */
const quoted = (words: readonly string[]) =>
  words.map((w) => `“${w}”`).join(', ')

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

/** What the Cartaz's titles are: films, or Séries de TV in a show
 * Sessão (#804). */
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
  /** The one line a redone Cartaz opens with: "Refeito: 2 saíram, 2
   * novos.", and the button that shows why each one left. */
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
  /** The Evidência every film of a section shares, said once under its
   * title (#272), folded behind one line (#1589). */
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
  /** Who an Evidência or a Nota prevista is about, in the Cartaz's names
   * (#277): "Você e Iara", "Iara e você". */
  names: (people: readonly { label: string; owner: boolean }[]) =>
    andList(
      people.map((p, i) =>
        p.owner && i > 0 ? p.label.toLowerCase() : p.label,
      ),
    ),

  /** After the Falta, when cards came in from outside the request
   * (#1229). */
  shortfallMarked: 'Cada um está marcado como fora do pedido.',
  card: {
    poster: (title: string) => `Capa de ${title}`,
    bet: 'aposta',
    betHint:
      'Aposta: pouca Evidência, mas quem tem gosto parecido deu nota alta',
    /** A film the Falta let in from outside the request (#1229): "Fora
     * do pedido: de 1951". */
    outsideRequest: (why: string) => `Fora do pedido: ${why}`,
    imdb: (rating: string | null, votes: string) =>
      rating === null
        ? `IMDb · ${votes} votos`
        : `${rating} IMDb · ${votes} votos`,
    /** The link to the film's trailer on YouTube (#289). */
    trailer: 'trailer',
    /** The Nota prevista line under "Por que" (#326): "previsto · Ana 8,3
     * · Iara 7,1". */
    predicted: 'previsto',
    /** The hint of a name in it, when the version kept how many taste
     * neighbours back it. */
    predictedHint: (raters: number) =>
      `pela nota de ${plural(raters, 'pessoa', 'pessoas')} de gosto parecido`,
    predictedLabel: (name: string, hint: string) => `${name}: ${hint}`,
    /** An Aposta no Presente has a Nota prevista for (#1349): said once,
     * in place of the line of who has no Fato. */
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
    /** Once the Session takes marks, only her comments stay in this line:
     * the stars are back in their controls (#272). */
    notesComments: 'Você comentou',
    swapStamp: 'Trocar',
    seenStamp: 'Já vi',
    /** Who marked Já vi, for a screen reader, when not every Presente did
     * (#272): the stamp shows their initials. */
    seenStampWho: (names: readonly string[]) => `Já vi: ${andList(names)}`,
    /** A Já visto the engine knows, with no Já vi marked here (#272). */
    seenBeforeStamp: 'Visto antes',
    seenBeforeStampWho: (names: readonly string[]) =>
      `Visto antes: ${andList(names)}`,
  },

  section: {
    /** The section's title cut to its elo (#1644), so it fits one display
     * line: "Porque você e Iara gostam de Helena Prado" and "Dirigido por
     * Helena Prado" are "Por Helena Prado" when every reason line goes
     * through the director. Any other title stays as the engine says it. */
    short: (title: string, link: LineLink | null) => {
      const name = link === null ? null : sectionName(title)
      if (link === null || name === null) return title
      return SHORT[link](name)
    },
    /** A Motivo that comes back after another (#346): "Também porque
     * você gostou de X", "Mais escolhas", never a title that ends in "de
     * novo" (#966). */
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
    /** Why the Trocar came on by itself (#326): "Trocar marcado: você já
     * viu", "Trocar marcado: 2 estrelas". */
    swapWhy: {
      seen: (who: readonly string[]) =>
        `Trocar marcado: ${andList(who)} ${who.length === 1 ? 'já viu' : 'já viram'}`,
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
    /** After a mark, in each card, only while focused: the bar's Enviar
     * without the rest of the list (#1091). */
    skipToSend: 'Ir para Enviar',
    sending: 'Enviando…',
    /** The status line while a reply that redoes the list runs: the old
     * list stays on screen until the new one comes (#1084). */
    redoing: 'Refazendo a lista…',
    nothing: 'Nada marcado ainda.',
    /** The bar's left side before any mark: only what each card shows
     * (#966; the stars are in its fold). */
    hint: 'Marque Já vi ou Trocar',
    /** The acrescentar's words the reading did not take (#272): the
     * Cartaz is not redone until the Dono decides. */
    unread: (words: readonly string[]) =>
      `Não entendi ${quoted(words)}. Se enviar assim, fica só como anotação.`,
    /** The acrescentar's list filters (#1073): it does not apply them, Editar
     * o pedido does, filled with them (#1221). The words it did not take
     * follow. Only what is true, and where to change it (#1352). */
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
    /** The acrescentar's only unread part is an exclusion the app
     * understood (#1411): the button applies it. */
    understoodFilters: (filters: readonly string[]) =>
      `Entendi ${quoted(filters)}.`,
    applyExclusion: (names: readonly string[]) =>
      `Tirar ${andList(names)} e refazer`,
    editRequest: 'Editar o pedido',
    sendAnyway: 'Enviar assim',
    edit: 'Corrigir',
    /** What was marked, in a sentence: "2 trocados, 1 nunca mais e 1 já
     * visto" (#1409), "2 filmes com estrelas": each part a number and its
     * noun (#1449). Empty with nothing marked. */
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
      andList(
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

// The words of the chosen film on a closed Cartaz (#264): what each
// Presente was predicted to give beside how she received it, both on the
// 1 to 10 scale of the Já vi (#272).

export const CHOSEN = {
  /** "Filme escolhido", or "Série escolhida" in a show Sessão (#804). */
  title: chosenTitle,
  /** The chosen film without a card: "Curta da Madrugada (2010)". */
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  predicted: (rating: string) => `previsto ${rating}`,
  /** Her Nota on the Já vi's scale, said with it (#272). */
  rating: (rating: string) => `deu ${ratingText(rating)}`,
  reaction: { liked: 'gostou', neutral: 'neutro', disliked: 'não gostou' },
  /** Her comment in the Feedback, quoted (#272). */
  comment: (text: string) => `“${text}”`,
  /** The Presentes with no Reação, in one muted line (#272). */
  noReaction: (names: string) => `${names}: sem reação`,
  line: (name: string, parts: readonly string[]) =>
    `${name}: ${parts.join(' · ')}`,
  /** One Presente's line: her name, then what was predicted and what
   * came ("Bruno: previsto 8,3 · deu 6 de 10"). The Cartaz and the home's
   * last Sessão say it the same (#1459). */
  reactionLine: (name: string, reaction: BillboardReaction): string =>
    CHOSEN.line(
      name,
      [
        reaction.predicted !== null && CHOSEN.predicted(reaction.predicted),
        reaction.rating !== null && CHOSEN.rating(reaction.rating),
        reaction.reaction !== null && CHOSEN.reaction[reaction.reaction],
      ].filter((part): part is string => typeof part === 'string'),
    ),
} as const
