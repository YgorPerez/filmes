// O que assistir? as the site, the phone and the TV say it (#2956, map #2937 D28; #3191, spec #3166): what the screen
// asks open, a line each, and the rows that open the rest, in one order for the three. Client-safe.

/** What the screen asks open, a line each, in order. */
export const ASK_LINES = [
  'quem',
  'tipo',
  'clima',
  'tempo',
  'parecido',
  'genero',
  'onde',
] as const

/** The rows under them, in order: each opens its own page. */
export const ASK_ROWS = [
  'limites',
  'origem',
  'tags',
  'ajuste',
  'frase',
] as const

export type AskLine = (typeof ASK_LINES)[number]
export type AskRow = (typeof ASK_ROWS)[number]

const LINES = {
  quem: 'Quem vai assistir?',
  tipo: 'O que vai ser?',
  clima: 'Qual o clima de hoje?',
  tempo: 'Quanto tempo vocês têm?',
  parecido: 'Parecido com',
  genero: 'Gênero',
  onde: 'Onde assistir',
} as const satisfies Record<AskLine, string>

const ROWS = {
  limites: 'Limites',
  origem: 'Época, origem e prêmios',
  tags: 'Tags',
  ajuste: 'Ajuste fino da lista',
  frase: 'Frase ou Programa',
} as const satisfies Record<AskRow, string>

export const ASK_FILM = {
  title: 'O que assistir?',
  lines: LINES,
  rows: ROWS,
  /** The second choice, once Anime is chosen (#3190). */
  animeKind: 'Anime em série ou em filme?',
  moodHint: 'Toque uma vez para querer, duas para evitar, três para limpar.',
  /** The TV's: its remote presses OK. */
  moodRemoteHint: 'OK uma vez para querer, duas para evitar, três para limpar.',
  words: 'Em uma frase',
  /** The chip that opens the minutes field. */
  otherTime: 'outra',
  otherTimeField: 'Outra duração máxima',
  otherTimeHint: 'ex.: 1h40 ou 100 minutos',
  /** Parecido com's way to its page, where the search is. */
  search: 'Buscar',
  /** The heading of the rows. */
  more: 'Mais ajustes',
  /** What the Ajuste fino da lista holds. */
  tuning: { panel: 'Painel', group: 'Como o grupo escolhe' },
  submit: 'Recomendar',
  submitting: 'Abrindo…',
} as const

/** What the list is of (#512, #3190), by its value in the form's `tipo`:
 * all films, all Séries de TV, or only the Anime of one of them. */
export const ASK_KINDS = [
  { value: 'filme', label: 'Filme' },
  { value: 'serie', label: 'Série' },
  { value: 'anime', label: 'Anime' },
] as const

/** With Anime, the form's `anime`: it starts at Série. */
export const ANIME_KINDS = [ASK_KINDS[1], ASK_KINDS[0]] as const

/** The kind as the engine's request says it; films need no field. */
export type AskedKind = { kind?: 'film' | 'show'; anime?: boolean }

/** The fields `tipo` and `anime` as the request says them. */
export const kindOfFields = (
  tipo?: string,
  anime?: string,
): { kind?: 'show'; anime?: true } => ({
  ...((tipo === 'serie' || (tipo === 'anime' && anime !== 'filme')) && {
    kind: 'show',
  }),
  ...(tipo === 'anime' && { anime: true }),
})

/** And back: the fields of the kind `asked`. */
export const kindFields = ({
  kind,
  anime,
}: AskedKind): { tipo: string; anime?: string } => {
  const own = kind === 'show' ? 'serie' : 'filme'
  return anime ? { tipo: 'anime', anime: own } : { tipo: own }
}

/** "Filme", "Série", "Anime, série". */
export const kindLine = ({ kind, anime }: AskedKind) => {
  const own = kind === 'show' ? 'Série' : 'Filme'
  return anime ? `Anime, ${own.toLowerCase()}` : own
}

/** Editar o pedido (#2980): the same screen, filled with the current
 * request of an open Sessão. */
export const EDIT_REQUEST = {
  open: 'Editar pedido',
  title: 'Editar o pedido',
  lead: 'Os títulos que ainda valem ficam no lugar; os outros dão vaga a novos. Mudar o Clima troca a lista toda.',
  /** After the kind: a redo keeps it (#512). */
  kindFixed: 'para trocar, abra outra Sessão',
  words: 'O pedido',
  submit: 'Salvar e refazer',
  submitting: 'Refazendo a lista…',
} as const

/** "3 ajustes" beside Mais ajustes; null with none set. */
export const moreSet = (n: number) =>
  n === 0 ? null : n === 1 ? '1 ajuste' : `${n} ajustes`

/** The longest time's common answers, a chip each. */
export const TIME_CHIPS: readonly { minutes: string; label: string }[] = [
  { minutes: '90', label: '1h30' },
  { minutes: '120', label: '2h' },
  { minutes: '150', label: '2h30' },
]

/** "2h", "1h50", "90min"; null with no minutes. */
export const timeOf = (minutes: number | undefined) => {
  if (minutes === undefined || !(minutes > 0)) return null
  const hours = Math.floor(minutes / 60)
  return hours > 0
    ? `${hours}h${minutes % 60 ? String(minutes % 60).padStart(2, '0') : ''}`
    : `${minutes}min`
}

/** The minutes a time typed says: "100", "1h40", "1h", "1:40", "45min";
 * null when it says none (#1424). */
export function minutesOf(text: string): number | null {
  const bare = text.toLowerCase().replace(/\s+/gu, '')
  const plain = /^(\d+)(?:min|m)?$/u.exec(bare)
  if (plain) return Number(plain[1])
  const hours = /^(\d+)(?:h|:)(?:(\d{1,2})(?:min|m)?)?$/u.exec(bare)
  return hours ? Number(hours[1]) * 60 + Number(hours[2] ?? 0) : null
}

/** Why a request did not go, for the refusals about a field. */
export const ASK_REFUSALS = {
  presentes: 'Marque pelo menos um Presente.',
  de: '“O gosto de uma Pessoa” precisa de uma Pessoa entre os Presentes.',
  quantos: 'Escolha de 1 a 50 títulos.',
  duracao: 'A duração máxima precisa ser de pelo menos um minuto.',
  'duracao-min': 'A duração mínima precisa ser de pelo menos um minuto.',
  anos: 'Use anos de quatro dígitos, do mais antigo para o mais recente.',
  crianca: 'A idade da criança vai de 0 a 17.',
  nota: 'Escolha a nota mínima na lista, de 7,5 a 9,5.',
  votos: 'Os votos mínimos vão de 1.000 a 1.000.000.',
  servicos:
    'Marque pelo menos um serviço em “Só o que temos”, ou desligue o filtro.',
} as const

/** Where a refusal is said: a line of the screen or a row, and the form's
 * name of the field it is about. */
export type AskPlace = AskLine | AskRow

const PLACES: Readonly<Record<string, { place: AskPlace; field: string }>> = {
  frase: { place: 'frase', field: 'pedido' },
  'programa-nome': { place: 'frase', field: 'programa-nome' },
  'programa-usado': { place: 'frase', field: 'programa-nome' },
  'programa-vazio': { place: 'frase', field: 'programa-nome' },
  'frase-longa': { place: 'frase', field: 'pedido' },
  presentes: { place: 'quem', field: 'presentes' },
  pessoa: { place: 'quem', field: 'presentes' },
  duracao: { place: 'tempo', field: 'duracao' },
  'duracao-min': { place: 'limites', field: 'duracao-min' },
  crianca: { place: 'limites', field: 'crianca' },
  nota: { place: 'limites', field: 'nota-minima' },
  votos: { place: 'limites', field: 'votos-minimos' },
  anos: { place: 'origem', field: 'desde' },
  servicos: { place: 'onde', field: 'servico' },
  parecido: { place: 'parecido', field: 'parecido' },
  com: { place: 'parecido', field: 'com' },
  quantos: { place: 'ajuste', field: 'quantos' },
  de: { place: 'ajuste', field: 'regra' },
}

/** The place of the refusal `code`; null for one about no field. */
export const askRefusal = (code: string) => PLACES[code] ?? null
