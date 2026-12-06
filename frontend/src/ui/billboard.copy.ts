// The Cartaz's words, for the app and for the MCP Apps view (#111).

import { askedParts, isDuration } from './billboard-request'

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

/** "a", "a e b", "a, b e c". */
const andList = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

/** "Painel: Desconhecido · Até 1999", or "Painel: tudo no padrão". */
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
  strengthLabel: (name: string) => `Força ${name}`,
  /** Who an Evidência or a Nota prevista is about, in the Cartaz's names
   * (#277): "Você e Iara", "Iara e você". */
  names: (people: readonly { label: string; owner: boolean }[]) =>
    andList(
      people.map((p, i) =>
        p.owner && i > 0 ? p.label.toLowerCase() : p.label,
      ),
    ),

  card: {
    poster: (title: string) => `Capa de ${title}`,
    bet: 'aposta',
    betHint:
      'Aposta: pouca Evidência, mas quem tem gosto parecido deu nota alta',
    imdb: (rating: string | null, votes: string) =>
      rating === null
        ? `IMDb: sem nota · ${votes} votos`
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
    why: 'Por que cada um vai gostar',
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
    again: 'de novo',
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
    stars: 'quanto animou',
    /** More than this many Presentes: their Já vi options open from one
     * "Já vi…" (#277). */
    seenFolded: 4,
    seenMore: 'Já vi…',
    star: (value: number) => `${value} de 5`,
    comment: 'comentário',
    openComment: 'Comentar',
    commentLabel: (n: number, kind: TitleKind = 'film') =>
      `comentário sobre ${NOUN[kind].the} ${n}`,
  },

  reply: {
    title: 'Responder',
    /** What was marked, by name, one line per kind, for the inline card
     * (#277): "Trocar: Cais 2", "Já vi: Fronteira (Iara)". */
    marked: (m: {
      swap: readonly string[]
      never: readonly string[]
      seen: readonly { title: string; people: readonly string[] }[]
      rewatch?: readonly { title: string; people: readonly string[] }[]
      stars: readonly { title: string; stars: number }[]
      comments: readonly string[]
      addition: string
      moods: readonly string[] | null
      panel?: readonly string[] | null
      bringBack?: readonly string[]
    }) =>
      [
        m.swap.length > 0 && `Trocar: ${andList(m.swap)}`,
        m.never.length > 0 && `Nunca mais: ${andList(m.never)}`,
        m.seen.length > 0 &&
          `Já vi: ${m.seen.map((s) => `${s.title} (${andList(s.people)})`).join(', ')}`,
        m.rewatch?.length &&
          `Reveria: ${m.rewatch.map((s) => `${s.title} (${andList(s.people)})`).join(', ')}`,
        m.stars.length > 0 &&
          `Estrelas: ${m.stars.map((s) => `${s.title} ${s.stars}★`).join(', ')}`,
        m.comments.length > 0 && `Comentário: ${andList(m.comments)}`,
        m.addition !== '' && `Acrescentar: “${m.addition}”`,
        m.moods !== null &&
          `Clima: ${m.moods.length > 0 ? m.moods.join(', ') : 'nenhum'}`,
        m.panel != null && BILLBOARD_PANEL_CHOSEN(m.panel),
        m.bringBack?.length && `Trazer de volta: ${andList(m.bringBack)}`,
      ].filter((item): item is string => typeof item === 'string'),
    bar: 'O que você marcou',
    addition: 'Acrescentar',
    additionHint: 'contexto da noite ou gosto: “chegou a Ana”, “só 1h30”',
    moods: 'Clima',
    moodsHint: 'outro Clima refaz a lista inteira',
    /** The fold the Clima chips sit in (#277). */
    moodsOpen: 'Mudar o clima (refaz a lista)',
    /** The Climas chosen, in bold in the bar: "Clima: leve, pra rir". */
    moodsChosen: (moods: readonly string[]) =>
      `Clima: ${moods.length > 0 ? moods.join(', ') : 'nenhum'}`,
    /** The fold the Painel sits in (#495). */
    panelOpen: 'Mexer no Painel (refaz a lista)',
    panelHint: 'Outro Painel refaz a lista inteira',
    /** The Painel chosen, in bold in the bar: "Painel: Desconhecido". */
    panelChosen: (steps: readonly string[]) => BILLBOARD_PANEL_CHOSEN(steps),
    send: 'Enviar',
    /** Enviar once this very reply went: nothing new to send (#277). */
    sent: 'Enviado ✓',
    retry: 'Tentar de novo',
    clear: 'Limpar',
    copy: 'Copiar pro chat',
    output: 'texto pra colar no chat',
    nothing: 'Nada marcado ainda.',
    /** The bar's left side before any mark. */
    hint: 'Marque Já vi, Trocar ou estrelas',
    /** The acrescentar's words the reading did not take (#272): the
     * Cartaz is not redone until the Dono decides. */
    unread: (words: readonly string[]) =>
      `Não entendi ${words.map((w) => `“${w}”`).join(', ')}. Enviar assim deixa isso só como anotação.`,
    sendAnyway: 'Enviar assim',
    edit: 'Corrigir',
    copied: 'Copiado. Cole no chat.',
    select:
      'Não deu pra copiar sozinho: o texto está selecionado na caixa, copie e cole no chat.',
    kept: 'O que você marcar fica guardado neste navegador, mesmo trocando de aba.',
    noScript:
      'Sem JavaScript as marcações não saem daqui: responda no chat ou ative o JavaScript.',
    /** What was marked, in a sentence: "1 Trocar, 1 Já vi e estrelas em
     * 2 filmes". Empty with nothing marked. */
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
          counts.swap > 0 && `${counts.swap} Trocar`,
          counts.never > 0 && `${counts.never} Nunca mais`,
          counts.seen > 0 && `${counts.seen} Já vi`,
          (counts.rewatch ?? 0) > 0 && `${counts.rewatch} Reveria`,
          counts.stars > 0 &&
            `estrelas em ${plural(counts.stars, NOUN[kind].one, NOUN[kind].many)}`,
          counts.comments > 0 &&
            plural(counts.comments, 'comentário', 'comentários'),
          counts.addition && 'o acrescentar',
          counts.mood && 'outro Clima',
          (counts.bringBack ?? 0) > 0 && `${counts.bringBack} Trazer de volta`,
        ].filter((item): item is string => typeof item === 'string'),
      ),
  },

  // The MCP Apps view (`mcp-view/`): Enviar goes to `answer_billboard`
  // through the host, then asks the chat to follow up.
  view: {
    /** The legend's row of the Presentes, for a screen reader. */
    attendees: 'Presentes',
    loading: 'Montando o Cartaz…',
    /** The view's one h1, for a screen reader: "Cartaz: Vocês dois". */
    heading: (who: string) => `Cartaz: ${who}`,
    list: (kind: TitleKind = 'film') => NOUN[kind].list,
    mark: 'Marcar',
    open: 'Ver o Cartaz',
    markAgain: 'Marcar de novo',
    sentTitle: 'Enviado',
    /** The small tag at the end of an inline row (#277). */
    tag: { swap: 'Trocar', seen: 'Já vi', chosen: 'Escolhido' },
    /** A Session with its Feedback, on the inline card (#277). */
    closed: 'Sessão fechada',
    chosen: (kind: TitleKind = 'film') => `${NOUN[kind].chosen}:`,
    /** "v2" beside the label, from the second version on. */
    version: (n: number) => `v${n}`,
    /** What a regenerate changed, on the inline card: "Saiu: Cais 2
     * (trocado) · entrou: Fronteira". */
    changes: (
      dropped: readonly { title: string; reason: string }[],
      entered: readonly string[],
    ) =>
      [
        dropped.length > 0 &&
          `Saiu: ${dropped.map((d) => `${d.title} (${d.reason})`).join(', ')}`,
        entered.length > 0 && `entrou: ${andList(entered)}`,
      ]
        .filter(Boolean)
        .join(' · '),
    /** No film passed: the limits the Dono asked for, out of the request's
     * parts (none: the minimum IMDb rating alone), and what to say to
     * Claude (#277). */
    empty: (parts: readonly string[], kind: TitleKind = 'film') => {
      const limits = askedParts(parts)
      const passed =
        limits.length === 0
          ? `${NOUN[kind].none} passou neste pedido.`
          : limits.length === 1
            ? `${NOUN[kind].none} passou no limite ${limits[0]}.`
            : `${NOUN[kind].none} passou nos limites deste pedido (${limits.join(' · ')}).`
      const ask =
        limits.length === 0
          ? 'Peça outro no chat.'
          : limits.some(isDuration)
            ? 'Peça no chat com mais tempo ou menos limites.'
            : 'Peça no chat com menos limites.'
      return `${passed} ${ask}`
    },
    /** A host without fullscreen shows the Cartaz inline: it opens whole
     * from here (#277). */
    seeAll: 'Ver o Cartaz inteiro',
    sending: 'Enviando…',
    recorded: 'Anotado.',
    /** Enviar's tool call went and the engine refused it. */
    failed: (code: string | null) =>
      code === 'closed_session'
        ? 'Essa Sessão já foi fechada: não dá pra mandar marcações. Peça uma nova no chat.'
        : code === 'unknown_session'
          ? 'Não achei essa Sessão. Peça a lista de novo no chat.'
          : 'Não consegui enviar. Tente de novo ou copie pro chat.',
    /** The host cannot call the tool from here. */
    unavailable: 'Não dá pra enviar por aqui. Toque em Copiar e cole no chat.',
    /** The `billboard` result was an error: never the engine's own words,
     * which may carry the server's paths. */
    error: (code: string | null) =>
      code === 'unknown_session'
        ? 'Não achei essa Sessão. Peça a lista de novo no chat.'
        : 'Não consegui montar o Cartaz. Peça a lista de novo no chat.',
  },
} as const
