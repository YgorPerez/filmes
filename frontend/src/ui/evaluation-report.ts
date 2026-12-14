import type { OperationsRefusal } from '#/content/operations'
import { shortDate } from './dates'
import type { EvaluationJob } from '#/platform/operations'

const commits = (n: number) => (n === 1 ? '1 commit' : `${n} commits`)

const count = (n: number) => n.toLocaleString('pt-BR')

const decimal = (n: number) =>
  n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })

const percent = (value: number | null) =>
  value === null
    ? '—'
    : `${(value * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`

/** "20 nov 2026, 22:54", in Brasília's time, as every date of the page. */
const time = (iso: string) => {
  const local = new Date(iso).toLocaleString('sv-SE', {
    timeZone: 'America/Sao_Paulo',
  })
  return `${shortDate(local)}, ${local.slice(11, 16)}`
}

/** What each weight of the grid is called on the page, by its section and
 * key in `config/weights.toml`. */
const WEIGHT_NAMES: Readonly<Record<string, string>> = {
  'path.weight.director': 'diretor',
  'path.weight.writer': 'roteiro',
  'path.weight.series': 'série',
  'path.weight.cast': 'elenco',
  'path.weight.genre': 'gênero',
  'path.weight.cinematography': 'fotografia',
  'path.weight.producer': 'produtor',
  'path.weight.creator': 'criação',
  'strength.multiplier.strong': 'Força forte',
  'strength.multiplier.moderate': 'Força moderada',
  'strength.multiplier.weak': 'Força fraca',
  'strength.multiplier.guess': 'palpite',
  'utility.decay': 'retorno decrescente das Evidências',
  'rating_decay.half_life_years': 'meia-vida da Nota (anos)',
}

type Change = { section: string; key: string; from: number | null; to: number }

export const OPERATIONS = {
  title: 'Operações',
  refusals: {
    'em-andamento':
      'Já tem uma avaliação em andamento. Espere terminar para iniciar outra.',
    'sem-pasta':
      'Configure a pasta de relatórios no servidor para rodar a avaliação.',
    pedido: 'Esse pedido não veio desta tela. Use o botão da ação.',
    indisponivel:
      'Não deu para rodar a ação agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para rodar a ação. O erro ficou registrado.',
  } satisfies Record<OperationsRefusal, string>,
  percent,
  copied: 'Copiado.',
  copyManual: 'Não deu para copiar: selecione o texto e copie à mão.',
  push: {
    title: 'Envio dos dados',
    lead: 'Os commits do filmes-dados vão para o GitHub.',
    upToDate: (at: string | null) =>
      at === null ? 'Em dia.' : `Em dia. Último envio em ${time(at)}.`,
    unavailable: 'Não deu para carregar a fila de envio. Recarregue a página.',
    off: 'O envio está desligado neste servidor. Os commits ficam só aqui, sem ir para o GitHub.',
    remoteSetting: 'FILMES_DATA_REMOTE',
    pending: (n: number) => `${commits(n)} na fila.`,
    /** The queue line over its list, while pushes fail. */
    pendingList: (total: number, shown: number) =>
      shown < total
        ? `${commits(total)} na fila. Os ${shown} mais recentes:`
        : `${commits(total)} na fila:`,
    failing: 'O envio dos dados está falhando',
    nextStep:
      'Tente enviar agora. Se continuar falhando, confira a deploy key do filmes-dados na VPS e o último erro do Git, abaixo.',
    failures: (n: number) =>
      n === 1 ? '1 falha seguida.' : `${n} falhas seguidas.`,
    since: (iso: string) => `A primeira falha foi em ${time(iso)}.`,
    lastError: 'Último erro do Git',
    retry: 'Tentar enviar agora',
    sending: 'Enviando…',
  },
  notifications: {
    title: 'Avisos do dia',
    lead: 'Todo dia ao meio-dia, os Lembretes vão para os aparelhos inscritos.',
    never: 'Nenhum envio ainda.',
    last: (iso: string) => `Último envio em ${time(iso)}.`,
    counts: (sent: number, dropped: number, failed: number) =>
      [
        sent === 1 ? '1 enviado' : `${count(sent)} enviados`,
        dropped === 1
          ? '1 aparelho tirado'
          : `${count(dropped)} aparelhos tirados`,
        failed === 1 ? '1 falha' : `${count(failed)} falhas`,
      ].join(' · '),
    unfinished: (iso: string) =>
      `O envio de ${time(iso)} começou e não terminou. O de amanhã tenta de novo.`,
  },
  evaluation: {
    title: 'Avaliar a Recomendação',
    lead: 'Compara as Recomendações com as Notas e com o Feedback das últimas Sessões. O relatório fica salvo com a data de hoje, e outro no mesmo dia o substitui.',
    unavailable:
      'Não deu para carregar a configuração da avaliação. Recarregue a página.',
    folderSetting: 'FILMES_AVALIACOES',
    grid: 'Testar outras combinações de pesos',
    gridHint:
      'Roda a avaliação para cada combinação e diz quais pesos se saíram melhor. Leva bem mais tempo.',
    run: 'Avaliar',
    running: 'Avaliando…',
    startedBy: (by: string, at: string, grid: boolean) =>
      `${by} iniciou ${grid ? 'a comparação de pesos' : 'a avaliação'} em ${time(at)}. ${grid ? 'Com a comparação de pesos, leva alguns minutos.' : 'Leva cerca de 1 minuto.'}`,
    progress: 'Progresso da avaliação',
    refresh: 'Atualizar progresso',
    done: (at: string) => `Terminou em ${time(at)}.`,
    verdict: (recall: number | null, people: number) =>
      recall === null
        ? `Sem medida: nenhuma Nota alta reservada entre ${people === 1 ? '1 Pessoa' : `${people} Pessoas`}.`
        : `A lista acerta ${percent(recall)} das Notas altas reservadas, com ${people === 1 ? '1 Pessoa' : `${people} Pessoas`}.`,
    delta: (now: number, before: number, date: string) => {
      const points = Math.round((now - before) * 100)
      const since = shortDate(date)
      if (points === 0) return `Igual à de ${since}.`
      return `${points > 0 ? '+' : '−'}${Math.abs(points)} ${Math.abs(points) === 1 ? 'ponto' : 'pontos'} desde ${since}.`
    },
    smallSample:
      'Amostra pequena: com menos de 10 Pessoas, a medida muda muito de uma avaliação para outra.',
    legend:
      'Recall@50: das Notas altas que o teste esconde, quantas voltam entre os 50 primeiros da lista. Cobertura no top 5: quanto dos 5 primeiros tem alguma Evidência.',
    noMovielens: 'sem dados: falta o ml-32m no Catálogo',
    noSample: 'sem dados',
    failed: 'A avaliação parou. Tente rodar de novo.',
    measures: 'Teste com Notas reservadas',
    sample: 'Amostra',
    people: 'Pessoas',
    /** The column of how many people each sample has. */
    count: 'Quantas',
    movielens: 'MovieLens',
    recall: 'Recall@50',
    coverage: 'Cobertura no top 5',
    online: (sessions: number, rate: number | null) => {
      if (sessions === 0) return 'Nenhuma Sessão com Feedback.'
      const count = sessions === 1 ? '1 Sessão' : `${sessions} Sessões`
      return rate === null
        ? `Feedback de ${count}. Sem taxa de escolha no top 5.`
        : `Feedback de ${count}. O filme escolhido estava no top 5 em ${percent(rate)} delas.`
    },
    onlineTitle: 'Feedback das Sessões',
    priority: (priority: 'online' | 'offline') =>
      priority === 'online'
        ? 'Já há Sessões suficientes com Feedback, e ele vale mais que o teste com Notas.'
        : 'Ainda há poucas Sessões com Feedback. Vale mais o teste com Notas.',
    best: 'Combinações com melhor resultado',
    /** Above the grid's table: whether any combination beats today's
     * weights. `current`: the rank of today's weights among the best (0
     * first), -1 when they are not among them. */
    gridVerdict: (tried: number | null, current: number, shown: number) => {
      const among =
        tried === null
          ? 'das combinações testadas'
          : `das ${count(tried)} combinações testadas`
      if (current === 0) return `Nenhuma ${among} supera os pesos de hoje.`
      if (current < 0)
        return shown === 1
          ? `A melhor ${among} supera os pesos de hoje.`
          : `As ${shown} melhores ${among} superam os pesos de hoje.`
      return current === 1
        ? `Só a 1ª ${among} supera os pesos de hoje.`
        : `As ${current} primeiras ${among} superam os pesos de hoje.`
    },
    bestHint:
      'A ordem é pelo Recall@50. No empate, pela cobertura no top 5 e depois pela que muda menos pesos. Para usar uma, copie os pesos para o config/weights.toml.',
    noGain: 'sem ganho',
    gridFile: 'As medidas de cada combinação ficam no arquivo do relatório.',
    rank: 'Posição',
    bestRow: (n: number) => `${n}º`,
    changes: 'O que muda',
    current: 'os pesos de hoje',
    currentTag: 'atual',
    tie: 'empate',
    change: ({ section, key, from, to }: Change) =>
      `${WEIGHT_NAMES[`${section}.${key}`] ?? `${section}.${key}`} ${from === null ? '—' : decimal(from)} → ${decimal(to)}`,
    toml: (changes: readonly Change[]) =>
      Object.entries(Object.groupBy(changes, (change) => change.section))
        .map(
          ([section, list]) =>
            `[${section}]\n${(list ?? []).map((c) => `${c.key} = ${c.to}`).join('\n')}`,
        )
        .join('\n\n'),
    copyWeights: 'Copiar pesos',
    copyWeightsOf: (n: number) => `Copiar os pesos da ${n}ª combinação`,
    report: (date: string) => `Relatório de ${shortDate(date)}`,
    download: 'Baixar relatório (.md)',
    copyToml: 'Copiar como TOML',
    /** A report row with no held-out Nota in any column. */
    noRatingsRow: 'sem Notas nesse corte',
    /** A report cell with no held-out Nota. */
    noRatingsCell: 'sem Notas',
    shortHashes:
      'Os hashes vão encurtados. Os inteiros estão no arquivo do relatório.',
    noReport: 'Ainda não há relatório.',
  },
  consult: {
    title: 'Consultar o banco',
    lead: 'Rode um SELECT por vez. A consulta só lê o banco.',
    label: 'SQL',
    placeholder: 'SELECT titulo FROM filmes LIMIT 5',
    run: 'Consultar',
    results: 'Resultado da consulta',
    rows: (total: number, shown: number) =>
      shown < total
        ? `Mostrando as primeiras ${count(shown)} de ${count(total)} linhas. Use LIMIT e OFFSET para ver o resto.`
        : total === 1
          ? '1 linha.'
          : `${count(total)} linhas.`,
    empty: 'A consulta retornou 0 linhas.',
    sideways: (columns: number) =>
      `${count(columns)} colunas. Role a tabela para o lado.`,
    tables: (n: number) => `Tabelas e visões (${n})`,
    tablesHint: 'Escolha um nome para ver as primeiras 20 linhas.',
    view: 'visão',
    saved: 'Consultas prontas',
    queries: [
      {
        name: 'Notas mais recentes',
        sql: 'SELECT n.pessoa, f.titulo, n.nota, n.data, n.fonte\nFROM notas_vigentes n LEFT JOIN filmes f ON f.id = n.filme_id\nORDER BY n.data DESC LIMIT 20',
      },
      {
        name: 'Sessões abertas',
        sql: 'SELECT id, data, regra, pedido FROM sessoes\nWHERE feedback_em IS NULL ORDER BY data DESC',
      },
      {
        name: 'Notas por Fonte',
        sql: 'SELECT fonte, count(*) AS notas FROM notas\nGROUP BY fonte ORDER BY notas DESC',
      },
      {
        name: 'Fatos por elo',
        sql: 'SELECT predicado, count(*) AS fatos FROM arestas\nGROUP BY predicado ORDER BY fatos DESC',
      },
      {
        name: 'Todas as Pessoas',
        sql: 'SELECT * FROM pessoas',
      },
    ],
    errors: {
      read_only: 'O console só lê o banco. Use um SELECT.',
      invalid_sql:
        'O banco recusou o SQL. Confira a instrução e tente de novo.',
    } as Record<string, string>,
    other: 'Não deu para consultar o banco agora. Tente de novo daqui a pouco.',
    null: 'NULL',
  },
  replay: {
    title: 'Repetir as Sessões',
    lead: 'Refaz o primeiro pedido de cada Sessão com o motor de hoje, só com o que se sabia no dia dela, e compara o top 5 com o que a Sessão recusou. Não grava nada.',
    run: 'Repetir as Sessões',
    again: 'Repetir de novo',
    sending: 'Pedindo…',
    running: 'Repetindo as Sessões…',
    startedBy: (by: string, at: string) =>
      `${by} pediu em ${time(at)}. Leva alguns minutos; o resto do site continua respondendo.`,
    refresh: 'Atualizar',
    done: (by: string, at: string) => `${by} pediu; terminou em ${time(at)}.`,
    none: 'Nenhuma Sessão com filmes para repetir.',
    failed:
      'Não deu para repetir as Sessões agora. Tente de novo daqui a pouco.',
    summary: 'Média das Sessões',
    sessions: (n: number) => (n === 1 ? '1 Sessão' : `${count(n)} Sessões`),
    refused: 'Já vi ou Trocado no top 5',
    votes: 'Votos no IMDb (média do top 5)',
    old: 'Do top 5 antes de 1970',
    session: 'Sessão',
    table: 'Cada Sessão repetida',
    number: (value: number | null) => (value === null ? '—' : decimal(value)),
    votesOf: (value: number | null) =>
      value === null ? '—' : count(Math.round(value)),
    percent,
  },
} as const

// The evaluation run's key, for Operações (`operations.tsx`). Code, not a
// component: it stays out of the component files, as Fast Refresh needs.

/** A key that changes with each run, so a page loaded after a new run
 * starts from the loader's panel. */
export const jobKey = (job: EvaluationJob) =>
  job.state === 'idle' ? 'idle' : job.startedAt

// The evaluation's report (`packages/engine/src/evaluation/report.ts`) read
// for the page (#276): its `##` sections, each with its tables, lists,
// paragraphs and YAML blocks, so Operações shows them as folds and real
// tables instead of the Markdown as text. Only what the engine writes is
// read: no inline Markdown, no nesting. Code, not a component.

type Align = 'left' | 'right' | 'center'

export type ReportBlock =
  | { kind: 'table'; head: string[]; align: Align[]; rows: string[][] }
  | { kind: 'code'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'paragraph'; text: string }

type ReportSection = { title: string; blocks: ReportBlock[] }

/** A decimal number written by the engine ("80.0", "0.28"), not part of a
 * word, a file name, a hash or a version. */
const DECIMAL = /(?<![\w.])-?\d+\.\d+(?![\w.]\w|\w)/g

/** The engine's words for the measure that decides, as the page says them. */
const PRIORITY: Readonly<Record<string, string>> = {
  offline: 'o teste com Notas reservadas',
  online: 'o Feedback das Sessões',
}

/** The report's prose as the rest of the page writes it: decimals in
 * pt-BR, at most two of them ("80.0%" is "80%", "0.27708" is "0,28"), and
 * the measure that decides in words. The YAML blocks keep the engine's
 * text: they copy back to `config/weights.toml`. */
export const localize = (text: string) =>
  text
    .replace(DECIMAL, (n) =>
      Number(n).toLocaleString('pt-BR', {
        maximumFractionDigits: 2,
        useGrouping: false,
      }),
    )
    .replace(
      /^(Medida que decide: )(offline|online)$/,
      (_, label: string, value: string) => `${label}${PRIORITY[value]}`,
    )

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => localize(cell.trim()))

const alignOf = (cell: string): Align =>
  cell.startsWith(':') && cell.endsWith(':')
    ? 'center'
    : cell.endsWith(':')
      ? 'right'
      : 'left'

/** The blocks of one section's lines. */
function blocksOf(lines: readonly string[]): ReportBlock[] {
  const blocks: ReportBlock[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    if (line.trim() === '') {
      i += 1
    } else if (line.startsWith('```')) {
      const end = lines.findIndex((l, j) => j > i && l.startsWith('```'))
      const stop = end === -1 ? lines.length : end
      blocks.push({ kind: 'code', text: lines.slice(i + 1, stop).join('\n') })
      i = stop + 1
    } else if (line.startsWith('|')) {
      const table: string[] = []
      while (i < lines.length && lines[i]!.startsWith('|'))
        table.push(lines[i++]!)
      const [head = '', rule = '', ...rows] = table
      blocks.push({
        kind: 'table',
        head: cells(head),
        align: cells(rule).map(alignOf),
        rows: rows.map(cells),
      })
    } else if (line.startsWith('- ')) {
      const items: string[] = []
      while (i < lines.length && lines[i]!.startsWith('- '))
        items.push(localize(lines[i++]!.slice(2)))
      blocks.push({ kind: 'list', items })
    } else {
      const text: string[] = []
      while (
        i < lines.length &&
        lines[i]!.trim() !== '' &&
        !/^(```|\||- )/.test(lines[i]!)
      )
        text.push(lines[i++]!)
      blocks.push({ kind: 'paragraph', text: localize(text.join(' ')) })
    }
  }
  return blocks
}

/** The report's `##` sections, in order; the `#` title line is left out
 * (the page says whose report it is). */
export function parseReport(text: string): ReportSection[] {
  const sections: { title: string; lines: string[] }[] = []
  for (const line of text.split('\n')) {
    if (line.startsWith('## '))
      sections.push({ title: line.slice(3).trim(), lines: [] })
    else if (!line.startsWith('# ')) sections.at(-1)?.lines.push(line)
  }
  return sections.map(({ title, lines }) => ({
    title,
    blocks: blocksOf(lines),
  }))
}

const snakeCase = (name: string) =>
  name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

/** A YAML scalar as TOML: numbers and booleans as they are, text quoted. */
const tomlValue = (value: string) =>
  /^(-?\d+(\.\d+)?|true|false)$/.test(value)
    ? value
    : JSON.stringify(value.replace(/^'(.*)'$/, '$1'))

/** The report's weights (YAML of mappings with camelCased keys) as the
 * `config/weights.toml` they came from, to paste back; null for a shape
 * this does not read (a list). */
export function weightsToml(yaml: string): string | null {
  const path: string[] = []
  const tables = new Map<string, string[]>()
  for (const line of yaml.split('\n')) {
    if (line.trim() === '') continue
    const match = /^( *)([\w.-]+):(?: (.*))?$/.exec(line)
    if (!match) return null
    const [, indent = '', key = '', value] = match
    const depth = indent.length / 2
    path.length = depth
    if (value === undefined) {
      path.push(snakeCase(key))
      continue
    }
    const table = path.join('.')
    const entries = tables.get(table) ?? []
    entries.push(`${snakeCase(key)} = ${tomlValue(value)}`)
    tables.set(table, entries)
  }
  return [...tables]
    .map(([table, entries]) =>
      [...(table ? [`[${table}]`] : []), ...entries].join('\n'),
    )
    .join('\n\n')
}

/** The section of the data versions, whose hashes the page shortens. */
const VERSIONS_SECTION = 'Versões dos dados'

/** A cell with no held-out Nota ("— (0/0)"), or no measure at all. */
const EMPTY_CELL = /^(— \(0\/0\)|—|0)$/

/** The sample whose rows say why they are empty, when the Catálogo lacks
 * its dump. */
const MOVIELENS = 'MovieLens'

/** The warning that the MovieLens dump is missing: the MovieLens rows
 * already give it as their cause. */
const NO_MOVIELENS = /ml-32m/

/** A hash of the data versions, longer than the page needs to tell two
 * apart. */
const LONG_HASH = /\b([0-9a-f]{12})[0-9a-f]{4,}\b/g

/** A satisfaction line of the Online section, which names the Pessoa by
 * her slug. */
const SATISFACTION = /^(Satisfação de )(\S+)(:.*)$/

/** The grid's count, in the engine's word for a set of weights; the page
 * calls each one a "combinação", as its checkbox and verdict do. */
const GRID_COUNT = /\bForam testados (\d+) conjuntos\b/

/** The section of the grid of weights. */
const GRID_SECTION = 'Grade de pesos'

/** The name of the Pessoa `slug`; the slug itself for anyone else. */
const nameOf = (names: Readonly<Record<string, string>>, slug: string) =>
  Object.hasOwn(names, slug) ? names[slug]! : slug

/** A table row as the page shows it: the Pessoa by her name, and a row
 * with nothing measured in one cell that says why; on a row with numbers,
 * an empty cell says "sem Notas". */
function tidyRow(
  row: string[],
  names: Readonly<Record<string, string>>,
  noMovielens: boolean,
): string[] {
  const [first = '', ...rest] = row
  const name = nameOf(names, first)
  if (rest.length > 0 && rest.every((cell) => EMPTY_CELL.test(cell)))
    return [
      name,
      name === MOVIELENS && noMovielens
        ? OPERATIONS.evaluation.noMovielens
        : OPERATIONS.evaluation.noRatingsRow,
    ]
  return [
    name,
    ...rest.map((cell) =>
      cell === '— (0/0)' ? OPERATIONS.evaluation.noRatingsCell : cell,
    ),
  ]
}

function tidyBlock(
  block: ReportBlock,
  title: string,
  names: Readonly<Record<string, string>>,
  noMovielens: boolean,
): ReportBlock | null {
  switch (block.kind) {
    case 'table':
      return {
        ...block,
        rows: block.rows.map((row) => tidyRow(row, names, noMovielens)),
      }
    case 'list': {
      const items = block.items
        .filter((item) => !(noMovielens && NO_MOVIELENS.test(item)))
        .map((item) =>
          item.replace(
            SATISFACTION,
            (_, lead: string, slug: string, tail: string) =>
              `${lead}${nameOf(names, slug)}${tail}`,
          ),
        )
      return items.length === 0 ? null : { ...block, items }
    }
    case 'code':
      return title === VERSIONS_SECTION
        ? { ...block, text: block.text.replace(LONG_HASH, '$1…') }
        : block
    case 'paragraph':
      return title === GRID_SECTION
        ? {
            ...block,
            text: block.text.replace(
              GRID_COUNT,
              (_, count: string) => `Foram testadas ${count} combinações`,
            ),
          }
        : block
    default:
      return block
  }
}

/** The report's sections as the page shows them (#276): each Pessoa by
 * her name, not her slug; the grid's sets of weights as "combinações"; a row with nothing measured in one line that
 * says why (for MovieLens without its dump, the missing dump, which then
 * leaves the warnings); the data versions' hashes shortened, with a line
 * that says the whole ones are in the file. A section left with nothing
 * is dropped. */
export function tidyReport(
  sections: readonly ReportSection[],
  names: Readonly<Record<string, string>>,
): ReportSection[] {
  const noMovielens = sections.some((section) =>
    section.blocks.some(
      (block) =>
        block.kind === 'list' &&
        block.items.some((item) => NO_MOVIELENS.test(item)),
    ),
  )
  return sections.flatMap((section) => {
    const blocks = section.blocks.flatMap((block) => {
      const tidy = tidyBlock(block, section.title, names, noMovielens)
      return tidy === null ? [] : [tidy]
    })
    const shortened =
      section.title === VERSIONS_SECTION &&
      section.blocks.some(
        (block) => block.kind === 'code' && block.text.search(LONG_HASH) >= 0,
      )
    if (shortened)
      blocks.push({
        kind: 'paragraph',
        text: OPERATIONS.evaluation.shortHashes,
      })
    return blocks.length === 0 ? [] : [{ title: section.title, blocks }]
  })
}
