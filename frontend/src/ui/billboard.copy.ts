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
export const chosenTitle = (kind: TitleKind = 'film') => NOUN[kind].chosen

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
  /** What "motivo para 1 de 2" counts, in the key (#1093, #1405). */
  coverageLegend: (kind: TitleKind = 'film') =>
    `"motivo para 1 de 2": quantos Presentes têm um motivo a favor de cada ${NOUN[kind].one}; o que pesa contra não conta.`,
  /** The mark of an Evidência against the film (#272), and its key. */
  against: 'pesa contra',
  againstLegend: (kind: TitleKind = 'film') =>
    `a Evidência fala contra ${NOUN[kind].the}, como um Já visto.`,
  /** The Evidência every film of a section shares, said once under its
   * title (#272). */
  shared: 'Vale para todos desta seção',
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
    /** How many Presentes the card's lines give a reason (#1405): "motivo
     * para 2 de 3". */
    reasons: (n: number, of: number) =>
      n === 0 ? `motivo para nenhum dos ${of}` : `motivo para ${n} de ${of}`,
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
    /** The card's ⋯, for a screen reader (#1409). */
    moreMenu: (title: string) => `Mais opções para ${title}`,
    /** Under a pressed Nunca mais in the ⋯ (#1409). */
    neverUndo: 'Toque de novo para desfazer.',
    /** The ⋯'s way to the card's fold (#1409). */
    starsOrComment: 'Dar estrelas ou comentar',
    star: (value: number) => `${value} de 5`,
    comment: 'comentário',
    openComment: 'Comentar',
    /** The fold under a card's Trocar and Já vi (#934): the synopsis, the
     * Ficha, the trailer, where to watch, every reason and the other
     * marks. */
    more: (kind: TitleKind = 'film') =>
      kind === 'show'
        ? 'Mais sobre a série e opções'
        : 'Mais sobre o filme e opções',
    commentLabel: (n: number, kind: TitleKind = 'film') =>
      `comentário sobre ${NOUN[kind].the} ${n}`,
  },

  reply: {
    title: 'Responder',
    bar: 'O que você marcou',
    addition: 'Acrescentar',
    additionHint: 'contexto da noite ou gosto: “chegou a Ana”, “só 1h30”',
    moods: 'Clima',
    moodsHint: 'outro Clima refaz a lista inteira',
    /** The fold the Clima chips sit in (#277). */
    moodsOpen: 'Mudar o Clima (refaz a lista)',
    /** The Climas chosen, in bold in the bar: "Clima: leve, pra rir". */
    moodsChosen: (moods: readonly string[]) =>
      `Clima: ${moods.length > 0 ? moods.join(', ') : 'nenhum'}`,
    /** The fold the Painel sits in (#495). */
    panelOpen: 'Mexer no Painel (refaz a lista)',
    panelHint: 'outro Painel refaz a lista inteira',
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
    kept: 'Suas marcas ficam salvas neste navegador até você enviar.',
    noScript: 'Para enviar as marcações, ative o JavaScript.',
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
