// The fields of O que assistir? and of Editar o pedido, in the words of the
// site, the phone and the TV (#3191, #3192): each field's name and choices,
// and how the request says what it holds (`ask-lines.ts`). Client-safe.
import { listed } from './words.ts'

/** The Notas mínimas offered (#648). */
export const MIN_RATINGS = [7.5, 8, 8.5, 9, 9.5] as const

/** The vote counts offered (#648). */
export const MIN_VOTES = [10_000, 50_000, 100_000, 500_000] as const

/** The highest age the child's limit takes. */
export const MAX_CHILD_AGE = 17

/** The list a Sessão gives with no size asked. */
export const DEFAULT_SIZE = 5

/** The offers that count when none is chosen (#1531). */
export const DEFAULT_OFFERS = 'assinatura,gratis'

/** What says that "Só o que ninguém viu" was on the form: unmarked, seen
 * films may come too (#996). */
export const UNSEEN_SHOWN = 'sem-ja-visto-campo'

/** The box "por causa de" (#1116): the youngest child present. */
export const PRESENT_CHILD = 'crianca-presente'

/** Each field's name and choices. */
export const REQUEST_FIELDS = {
  wordsPlaceholder: 'algo leve, até 2h',
  /** Parecido com's search of the Catálogo. */
  searchLabel: 'Buscar um título',
  searchHint: 'Ex.: Central do Brasil (1998)',
  rule: 'Regra de escolha',
  rules: {
    padrao: 'Padrão, favorece quem gostou menos nas últimas Sessões',
    media: 'Média dos Presentes',
    de: 'O gosto de uma Pessoa',
  },
  /** One Presente's taste as a Regra of its own, in the app. */
  byOne: (name: string) => `O gosto de ${name}`,
  by: 'De quem',
  byHint: 'se a Regra for pelo gosto de uma Pessoa',
  byNone: 'ninguém',
  count: 'Quantos títulos',
  countHint: 'deixe em branco para usar o padrão',
  /** The bar's who while only the Dono is checked (#272). */
  alone: 'Só você',
  /** "Para vocês dois", "Para vocês três": the bar's who (#272), as a phrase, not a stray caption (#1298). */
  together: (n: number) =>
    `Para vocês ${['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis'][n] ?? n}`,
  /** "Para Iara": one Presente who is not the Dono (#1298). */
  forOne: (name: string) => `Para ${name}`,
  /** The bar's Restrições, as the Cartaz's label says them (#272). */
  night: {
    noMoods: (names: readonly string[]) => `nada ${names.join(' nem ')}`,
    onlyMoods: (names: readonly string[]) => `só ${names.join(' ou ')}`,
    /** "nota 8+", "nota 7,5+" (#648). */
    minRating: (rating: number) => `nota ${String(rating).replace('.', ',')}+`,
    noSlow: 'nada lento',
    noViolence: 'nada violento',
    noSad: 'nada triste',
    unseen: 'ninguém viu',
    /** "Só o que ninguém viu" turned off (#996). */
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
  duration: 'Duração máxima',
  /** The Duração mínima (#540). */
  minDuration: 'Duração mínima',
  durationHint: 'em minutos',
  since: 'Lançado desde',
  until: 'Lançado até',
  yearHint: 'ano',
  exactYear: 'Ano exato',
  language: 'Idioma original',
  languageHint: 'ex.: português',
  child: 'Criança',
  childNone: 'sem criança',
  childNoAge: 'com criança, só títulos livres',
  childAge: (age: number) => (age === 1 ? '1 ano' : `${age} anos`),
  triggers: 'Gatilhos a evitar',
  /** The Does the Dog Die topics, which come in English (#1296). */
  triggersHint:
    'Temas do Does the Dog Die, em inglês e separados por vírgula, como a dog dies, jump scares.',
  unseen: 'Só o que ninguém viu',
  noSlow: 'Nada lento',
  noViolence: 'Nada violento',
  noSad: 'Nada triste',
  /** Only films on some Presente's watchlist (#504). */
  watchlistOnly: 'Só das nossas listas',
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
} as const

/** The Galeria's filters of Onde assistir and Época (#1531). */
export const OFFER_WORDS = {
  offers: 'O que conta no serviço',
  offersHint:
    'Vale para os serviços escolhidos acima. Sem escolher, contam assinatura e grátis.',
  offerNames: {
    assinatura: 'Assinatura',
    gratis: 'Grátis ou com anúncios',
    aluguel: 'Aluguel',
    compra: 'Compra',
  },
  offersLine: (offers: readonly string[]) => {
    const words: Readonly<Record<string, string>> = {
      assinatura: 'assinatura',
      gratis: 'grátis',
      aluguel: 'aluguel',
      compra: 'compra',
    }
    const said = offers.map((offer) => words[offer] ?? offer)
    return `conta ${listed(said)}`
  },
  topRated: 'Só os 250 de maior nota no IMDb',
  topRatedLine: 'os 250 de maior nota',
  ageRating: 'Classificação indicativa',
  ageRatingHint: 'Título sem classificação fica de fora.',
  ageRatingAny: 'Tanto faz',
  ageRatingOf: (badge: string) =>
    badge === 'L' ? 'Livre' : `Até ${badge} anos`,
  ageRatingLine: (badge: string) =>
    badge === 'L' ? 'só livres' : `classificação até ${badge}`,
} as const
export const ADJUST = {
  /** A value the filters take out. */
  excluded: (label: string) => `sem ${label}`,
  /** What the Grupo holds that the bar's night does not say: how
   * many films, the Regra and the Série na ordem, off their defaults. */
  listOf: (n: number) => `lista de ${n}`,
  rules: { media: 'pela média', de: 'pelo gosto de uma Pessoa' },
  seriesOrders: {
    todos: 'série: só com todos os anteriores vistos',
    'tanto-faz': 'série em qualquer ordem',
  },
  /** The people's group. */
  people: 'Com um diretor ou ator?',
  /** The services' group, under Só o que temos (#1645): not the step's
   * question again. */
  services: 'Só nestes serviços',
  /** Over groups whose chips only mark and unmark. */
  includeHint: 'Um toque marca, outro desmarca.',
} as const

/** The tag picker's words (#588): the tags' names come from the engine. */
export const TAG_PICKER = {
  label: 'Subgênero ou tag',
  placeholder: 'assalto, loop temporal, distopia…',
  /** Under the field: what a tag picked here does. */
  hint: 'Puxa a ordem.',
  /** In O que assistir?'s Tags (#1556), over the Tag group of the list
   * filters, which keeps only a tag or takes one out. */
  stepHint:
    'Puxa a ordem. Para ficar só com uma tag, ou tirar uma, toque nela em Tag, logo abaixo.',
  /** The TV's: its remote presses OK. */
  remoteStepHint:
    'Puxa a ordem. Para ficar só com uma tag, ou tirar uma, aperte OK nela em Tag, logo abaixo.',
  popular: 'Populares',
  searching: 'buscando…',
  none: 'Nenhuma tag com esse nome.',
  short: 'Digite pelo menos 2 letras.',
  failed: 'Não deu para buscar as tags agora. Tente de novo daqui a pouco.',
  add: (label: string) => `Pôr ${label}`,
  remove: (label: string) => `Tirar ${label}`,
} as const

/** Só o que temos on the forms (#500). */
/** Só o que temos, in the request and its form. */
export const ONLY_OURS_FIELD = 'so-o-que-temos'

export const ONLY_OURS_WORDS = {
  chip: 'Só o que temos',
  /** Over what Só o que temos holds, only while it is on (#1645). */
  lead: 'Só entra o que esses serviços têm.',
  /** Under the chip, with no Casa that has services. */
  pickLead: 'Marque os serviços que vocês têm. Vale só para esta Sessão.',
  picker: 'Serviços desta Sessão',
} as const

/** The Clima's page: the switch that keeps only the Climas that puxam. */
export const ONLY_MOODS = {
  title: 'Só esses climas',
  hint: (moods: readonly string[]) =>
    `Fica só o que for ${listed(moods, 'ou')}.`,
} as const

/** The Painel's words by its sliders. */
export const PANEL_WORDS = {
  /** The mark under the default step. */
  defaultStep: 'padrão',
  /** A step of Conhecido do gosto ↔ Descoberta in the list's titles
   * (#1424): "Arriscar: 2 de 5 títulos". */
  risk: (bets: number, size: number) =>
    `Arriscar: ${bets} de ${size} ${size === 1 ? 'título' : 'títulos'}`,
} as const

/** What Editar o pedido changes (#1166): what goes in and what comes out of
 * the request, against the one it opened with. */
export const changedLine = (
  now: readonly string[],
  before: readonly string[],
) => {
  const [asked, had] = [new Set(now), new Set(before)]
  const added = now.filter((item) => !had.has(item))
  const removed = before.filter((item) => !asked.has(item))
  if (added.length + removed.length === 0) return 'Nada mudou ainda.'
  return [
    ...(added.length > 0 ? [`Entra: ${added.join(' · ')}.`] : []),
    ...(removed.length > 0 ? [`Sai: ${removed.join(' · ')}.`] : []),
  ].join(' ')
}
