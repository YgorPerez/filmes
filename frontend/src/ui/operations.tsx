import type { OperationsRefusal, OperationsNotice } from '#/content/operations'
import { shortDate } from './dates'
import type {
  EvaluationJob,
  ConsultAnswer,
  EvaluationReport,
  EvaluationPanel,
  EvaluationSummary,
  GridBest,
  PreviousMeasure,
  ReplayAnswer,
  ReplayJob,
  OperationsPage,
} from '#/platform/operations'
import { AppLink } from './ds/button'
import { moderationActionSubmit } from '#/content/social-mutations'
import type {
  FlagView,
  ConsultValue,
  SchemaTable,
  NotificationRun,
  PushStatus,
  SessionsReplay,
} from '@filmes/engine'
import {
  FLAG_REASON_LABELS,
  MODERATION_ACTION,
  profilePath,
} from '#/content/moderation-form'
import { buttonClass } from './ds/button-class'
import { ValidatedForm } from './post-form'
import { Alert, Section, Disclosure, Submit } from './person-parts'
import { MODERATION, targetLabel } from './flag-reasons'
import { BusyLabel } from './ds/busy-label'
import { operationsActionSubmit } from '#/content/session-mutations'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { InlineIcon } from './ds/icons'
import { Screen } from './ds/screen'
import { YOU_BACK } from './navigation'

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

const OPERATIONS = {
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
const jobKey = (job: EvaluationJob) =>
  job.state === 'idle' ? 'idle' : job.startedAt

// The evaluation's report (`packages/engine/src/evaluation/report.ts`) read
// for the page (#276): its `##` sections, each with its tables, lists,
// paragraphs and YAML blocks, so Operações shows them as folds and real
// tables instead of the Markdown as text. Only what the engine writes is
// read: no inline Markdown, no nesting. Code, not a component.

type Align = 'left' | 'right' | 'center'

type ReportBlock =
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
const localize = (text: string) =>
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
function parseReport(text: string): ReportSection[] {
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
function weightsToml(yaml: string): string | null {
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
function tidyReport(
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

// Denúncias, in Operações (#604, map #459): the open ones, oldest first,
// each with the item, who reported, the reason and the text, and the
// admin's three answers. A Denúncia of a Perfil has no separate Ocultar:
// hiding the Perfil is hiding the item.

type Answer = 'ocultar' | 'manter' | 'ocultar-perfil'

const ANSWERS: readonly Answer[] = ['ocultar', 'ocultar-perfil', 'manter']

const LABELS: Readonly<Record<Answer, string>> = {
  ocultar: MODERATION.queue.hide,
  'ocultar-perfil': MODERATION.queue.hideProfile,
  manter: MODERATION.queue.keep,
}

const isProfile = (flag: FlagView) => flag.target.startsWith('profile:')

/** One answer to the Denúncia, its own form. */
function AnswerPost({ flag, answer }: { flag: FlagView; answer: Answer }) {
  return (
    <ValidatedForm
      submit={moderationActionSubmit}
      values={{ acao: answer, denuncia: flag.id, voltar: '/operacoes' }}
      action={MODERATION_ACTION}
    >
      {(busy) => (
        <>
          <button
            type="submit"
            className={buttonClass({
              variant: answer === 'manter' ? 'secondary' : 'secondary',
            })}
            disabled={busy}
          >
            <BusyLabel
              busy={busy}
              label={LABELS[answer]}
              pending={MODERATION.queue.sending}
            />
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

function FlagItem({ flag }: { flag: FlagView }) {
  const label = targetLabel(flag.target, flag.ownerName)
  const answers = ANSWERS.filter((a) => !(a === 'ocultar' && isProfile(flag)))
  return (
    <li
      aria-label={label}
      className="flex flex-col gap-sm rounded-field border border-rule p-lg"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-sm">
        {isProfile(flag) ? (
          <AppLink
            href={profilePath(flag.owner)}
            className="font-semibold underline"
          >
            {label}
          </AppLink>
        ) : (
          <span className="font-semibold">{label}</span>
        )}
        <span className="text-meta text-ink-2">
          {MODERATION.queue.by(flag.reporterName, shortDate(flag.on))}
        </span>
      </div>
      <p>
        <span className="font-semibold">{FLAG_REASON_LABELS[flag.reason]}</span>
        {flag.text !== '' && (
          <span className="text-ink-2"> · “{flag.text}”</span>
        )}
      </p>
      <div className="flex flex-wrap gap-sm">
        {answers.map((answer) => (
          <AnswerPost key={answer} flag={flag} answer={answer} />
        ))}
      </div>
    </li>
  )
}

/** The admins' queue; null `flags` when the engine could not say. */
export function FlagsQueue({ flags }: { flags: readonly FlagView[] | null }) {
  const { queue } = MODERATION
  return (
    <Section id="denuncias" title={queue.title} lead={queue.lead}>
      {flags === null ? (
        <Alert>{queue.unavailable}</Alert>
      ) : flags.length === 0 ? (
        <p className="text-ink-2">{queue.none}</p>
      ) : (
        <ul className="flex flex-col gap-md">
          {flags.map((flag) => (
            <FlagItem key={flag.id} flag={flag} />
          ))}
        </ul>
      )}
    </Section>
  )
}

// The form every Operações action posts: `/operacoes/acao`, with the
// action in `acao`. The Operações screens take the alert, the fold, the
// section and the submit button of the Dono screens from here, with the rest of their
// parts, which keeps person-parts under fallow's coupling threshold (its
// fan-in at most the project's p95), as person-parts does for ds/status.

function ActionPost({
  action,
  className,
  submitClassName,
  primary = false,
  label,
  children,
}: {
  action: 'avaliar' | 'repetir' | 'enviar'
  className?: string
  submitClassName?: string
  /** The page's orange button (the push's retry while pushes fail). */
  primary?: boolean
  /** The button's words, when not the action's own. */
  label?: string
  children?: ReactNode
}) {
  const { evaluation, replay, push } = OPERATIONS
  const [run, pending] = {
    avaliar: [evaluation.run, evaluation.running],
    repetir: [replay.run, replay.sending],
    enviar: [push.retry, push.sending],
  }[action]
  return (
    <ValidatedForm
      submit={operationsActionSubmit}
      values={{ acao: action }}
      action="/operacoes/acao"
      className={className}
    >
      {(sending) => (
        <>
          {children}
          <Submit
            variant={primary ? 'primary' : 'option'}
            className={submitClassName}
            disabled={sending}
          >
            {sending ? pending : (label ?? run)}
          </Submit>
        </>
      )}
    </ValidatedForm>
  )
}

/** The technical half of a message, under the plain sentence: the code or
 * the setting an admin looks up, smaller and in ink-2. */
function Detail({ children }: { children: ReactNode }) {
  return (
    <small className="mt-xs block text-meta wrap-anywhere text-ink-2">
      {children}
    </small>
  )
}

const COPY = OPERATIONS.consult

/** Past this many characters a cell wraps, at the words, within a column of
 * 32 characters: a long text never squeezes the other columns. */
const LONG_CELL = 40

/** The console's address for `sql`, back at the console. */
const consultHref = (sql: string) =>
  `/operacoes?sql=${encodeURIComponent(sql)}#consultar`

function Cell({ value }: { value: ConsultValue }) {
  if (value === null) return <span className="text-ink-2">{COPY.null}</span>
  const text = String(value)
  if (text.length <= LONG_CELL) return <>{text}</>
  return (
    <span className="block w-[32ch] whitespace-normal wrap-break-word">
      {text}
    </span>
  )
}

/** Whether the box's content runs past its right edge. False before the
 * JavaScript, and when everything fits. */
function useSideways<T extends HTMLElement>() {
  const box = useRef<T>(null)
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return undefined
    const measure = () => setWide(el.scrollWidth - el.clientWidth > 1)
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { box, wide }
}

/** The console's answer: the table (its header even with no row), or the
 * engine's refusal with its code. */
function ConsultResult({ answer }: { answer: ConsultAnswer }) {
  if ('error' in answer) return <ConsultRefusal answer={answer} />
  return <ConsultTable answer={answer} />
}

function ConsultRefusal({
  answer,
}: {
  answer: Extract<ConsultAnswer, { error: unknown }>
}) {
  const { code, message } = answer.error
  const known = COPY.errors[code]
  return (
    <Alert>
      {known ?? COPY.other}
      <Detail>
        <code>{code}</code>
        {code === 'invalid_sql' && <> ({message})</>}
      </Detail>
    </Alert>
  )
}

/** The answer's rows. A table wider than the card scrolls sideways, and
 * a line above it says so. */
function ConsultTable({
  answer,
}: {
  answer: Exclude<ConsultAnswer, { error: unknown }>
}) {
  const { box, wide } = useSideways<HTMLDivElement>()
  return (
    <div className="flex flex-col gap-xs border-t border-rule pt-xl">
      <h3 id="resultado-consulta" className="font-display text-step-title">
        {COPY.results}
      </h3>
      <p role="status" className="text-meta text-ink-2">
        {answer.total === 0
          ? COPY.empty
          : COPY.rows(answer.total, answer.rows.length)}
      </p>
      {wide && (
        <p className="text-meta text-ink-2">
          {COPY.sideways(answer.columns.length)}
        </p>
      )}
      {answer.columns.length > 0 && (
        <div
          ref={box}
          role="region"
          aria-labelledby="resultado-consulta"
          tabIndex={0}
          className="max-h-[60vh] overflow-auto rounded-field border border-rule min-[900px]:max-h-[50vh]"
        >
          <Rows answer={answer} />
        </div>
      )}
    </div>
  )
}

/** The answer's columns and rows. */
function Rows({
  answer,
}: {
  answer: Exclude<ConsultAnswer, { error: unknown }>
}) {
  return (
    <table className="w-max min-w-full text-left text-meta tabular-nums">
      <thead className="sticky top-0 bg-surface-2 font-display font-bold">
        <tr>
          {answer.columns.map((column) => (
            <th
              key={column.key}
              scope="col"
              className="px-md py-xs whitespace-nowrap"
            >
              {column.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {answer.rows.map((row) => (
          <tr key={row.key} className="border-t border-rule">
            {row.cells.map((cell) => (
              <td
                key={cell.key}
                className="px-md py-sm align-top whitespace-nowrap"
              >
                <Cell value={cell.value} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** The tables and views, each a link to its first rows, with its columns:
 * what to query without knowing the schema by heart. */
function Tables({ schema }: { schema: readonly SchemaTable[] }) {
  return (
    <Disclosure summary={COPY.tables(schema.length)}>
      <p className="mb-md text-meta text-ink-2">{COPY.tablesHint}</p>
      <ul className="flex flex-col gap-sm">
        {schema.map((table) => (
          <li key={table.name} className="flex flex-col">
            <span className="flex flex-wrap items-baseline gap-sm">
              <AppLink
                href={consultHref(`SELECT * FROM ${table.name} LIMIT 20`)}
                className="inline-flex min-h-touch items-center font-mono font-semibold text-ink underline underline-offset-3"
              >
                {table.name}
              </AppLink>
              {table.kind === 'view' && (
                <span className="text-meta text-ink-2">{COPY.view}</span>
              )}
            </span>
            <span className="font-mono text-meta text-ink-2">
              {table.columns.join(', ')}
            </span>
          </li>
        ))}
      </ul>
    </Disclosure>
  )
}

/** A few queries the admin runs often, as plain links. */
function SavedQueries() {
  return (
    <nav aria-label={COPY.saved} className="flex flex-col gap-xs">
      <p className="font-display text-label text-ink-2 uppercase">
        {COPY.saved}
      </p>
      <ul className="flex flex-wrap gap-xs">
        {COPY.queries.map((query) => (
          <li key={query.name}>
            <AppLink
              href={consultHref(query.sql)}
              className={buttonClass({ variant: 'secondary' })}
            >
              {query.name}
            </AppLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** The read-only SQL console: a plain GET of this page, so the query is in
 * the address and works before the JavaScript loads. Consultar is the
 * page's orange button, except while pushes fail (`quiet`): then the push's
 * retry is. */
function ConsultSection({
  answer,
  schema,
  quiet = false,
}: {
  answer: ConsultAnswer | null
  schema: readonly SchemaTable[] | null
  quiet?: boolean
}) {
  return (
    <Section id="consultar" title={COPY.title} lead={COPY.lead}>
      <form method="get" action="/operacoes" className="flex flex-col gap-xl">
        <FieldLabel label={COPY.label}>
          <textarea
            name="sql"
            required
            rows={5}
            spellCheck={false}
            defaultValue={answer?.sql}
            placeholder={COPY.placeholder}
            className={`${FIELD} resize-y font-mono`}
          />
        </FieldLabel>
        <Submit variant={quiet ? 'option' : 'primary'}>{COPY.run}</Submit>
      </form>
      {answer && <ConsultResult answer={answer} />}
      <SavedQueries />
      {schema && schema.length > 0 && <Tables schema={schema} />}
    </Section>
  )
}

const OPERATIONS_REPORT_COPY = OPERATIONS.evaluation

/** The section whose YAML is today's weights, shown and copied as the
 * TOML of `config/weights.toml`. */
const WEIGHTS_SECTION = 'Pesos'

/** The section whose YAML holds every measure of the grid's best sets:
 * the page keeps its sentence and leaves the YAML to the file. */
const OperationsGRID_SECTION = 'Grade de pesos'

/** A button that puts `text` on the clipboard and says it did; where the
 * browser refuses, it says to select the text by hand. */
function CopyButton({
  text,
  label,
  name,
}: {
  text: string
  label: string
  /** The accessible name, when the label alone is ambiguous on the page. */
  name?: string
}) {
  const [state, setState] = useState<'ready' | 'copied' | 'manual'>('ready')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('manual')
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-sm">
      <button
        type="button"
        onClick={copy}
        aria-label={name}
        className={buttonClass({
          variant: 'secondary',
          className: 'whitespace-nowrap',
        })}
      >
        <InlineIcon name="copy" className="size-4" />
        {label}
      </button>
      <span role="status" className="text-meta text-ink-2 empty:hidden">
        {state === 'copied' && OPERATIONS.copied}
        {state === 'manual' && OPERATIONS.copyManual}
      </span>
    </span>
  )
}

/** A block's key: its kind and how it begins (no two blocks of a section
 * begin alike). */
const blockKey = (block: ReportBlock) => {
  switch (block.kind) {
    case 'table':
      return `table:${block.head.join('|')}`
    case 'list':
      return `list:${block.items[0] ?? ''}`
    default:
      return `${block.kind}:${block.text.slice(0, 60)}`
  }
}

const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' }

/** A report table: a grid at 640px and up; on the phone, where its columns
 * do not fit, each row stacks as "column: value" lines under its name, so
 * the last column (the calibration's "Sobe?") is never past the edge, and
 * a cell with no Notas leaves the stack. */
const REPORT_TABLE = [
  'w-full text-meta tabular-nums',
  '[&_td]:px-sm [&_td]:py-xs [&_th]:px-sm [&_th]:py-xs',
  'max-sm:block max-sm:[&_tbody]:block max-sm:[&_thead]:sr-only',
  'max-sm:[&_tr]:block max-sm:[&_tr]:py-xs max-sm:[&_th]:block max-sm:[&_th]:px-0',
  'max-sm:[&_td]:flex max-sm:[&_td]:justify-between max-sm:[&_td]:gap-md max-sm:[&_td]:px-0 max-sm:[&_td]:py-2xs max-sm:[&_td]:text-right',
  'max-sm:[&_td]:before:text-left max-sm:[&_td]:before:text-ink-2 max-sm:[&_td]:before:content-[attr(data-label)]',
].join(' ')

function Block({ block, weights }: { block: ReportBlock; weights: boolean }) {
  switch (block.kind) {
    case 'table':
      return (
        <div className="scrollbar-pointer overflow-x-auto">
          <table className={REPORT_TABLE}>
            <thead>
              <tr className="border-b border-rule font-display">
                {block.head.map((cell, i) => (
                  <th
                    key={cell}
                    scope="col"
                    className={`whitespace-nowrap ${ALIGN[block.align[i] ?? 'left']}`}
                  >
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row) => (
                <tr key={row.join('|')} className="border-b border-rule">
                  {row.map((cell, i) =>
                    i === 0 ? (
                      <th
                        key={block.head[i] ?? cell}
                        scope="row"
                        className="text-left whitespace-nowrap"
                      >
                        {cell}
                      </th>
                    ) : i === row.length - 1 &&
                      row.length < block.head.length ? (
                      // A row with nothing measured: one line that says why.
                      <td
                        key="empty"
                        colSpan={block.head.length - i}
                        className="text-left text-ink-2 max-sm:block! max-sm:text-left!"
                      >
                        {cell}
                      </td>
                    ) : (
                      <td
                        key={block.head[i] ?? cell}
                        data-label={block.head[i]}
                        className={`sm:whitespace-nowrap ${ALIGN[block.align[i] ?? 'left']} ${cell === OPERATIONS_REPORT_COPY.noRatingsCell ? 'text-ink-2 max-sm:hidden!' : ''}`}
                      >
                        {cell}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'code': {
      const toml = weights ? weightsToml(block.text) : null
      return (
        <div className="flex flex-col gap-sm">
          {toml && (
            <CopyButton text={toml} label={OPERATIONS_REPORT_COPY.copyToml} />
          )}
          <pre
            className={`max-h-[50vh] overflow-auto rounded-field bg-surface-2 p-md font-mono text-meta ${toml ? '' : 'wrap-anywhere whitespace-pre-wrap'}`}
          >
            {toml ?? block.text}
          </pre>
        </div>
      )
    }
    case 'list':
      return (
        <ul className="list-disc space-y-xs pl-xl text-meta">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )
    case 'paragraph':
      return <p className="text-meta text-pretty">{block.text}</p>
  }
}

/** The latest report: its day, a download of the file, and each section
 * in a fold of its own, all closed: the summary above is the answer, the
 * report the reference. */
function Report({ report }: { report: EvaluationReport | null }) {
  if (report === null)
    return (
      <p className="text-meta text-ink-2">{OPERATIONS_REPORT_COPY.noReport}</p>
    )
  const sections = tidyReport(parseReport(report.text), report.names)
  const file = `/operacoes/relatorio.md?data=${report.date}`
  return (
    <div className="flex flex-col gap-md border-t border-rule pt-xl">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <h3 className="font-display text-step-title">
          {OPERATIONS_REPORT_COPY.report(report.date)}
        </h3>
        <AppLink
          href={file}
          download
          className={buttonClass({ variant: 'quiet' })}
        >
          {OPERATIONS_REPORT_COPY.download}
        </AppLink>
      </div>
      {sections.map((section) => (
        <Disclosure key={section.title} summary={section.title}>
          <div className="flex flex-col gap-md">
            {section.blocks
              .filter(
                (block) =>
                  section.title !== OperationsGRID_SECTION ||
                  block.kind !== 'code',
              )
              .map((block) => (
                <Block
                  key={blockKey(block)}
                  block={block}
                  weights={section.title === WEIGHTS_SECTION}
                />
              ))}
            {section.title === OperationsGRID_SECTION && (
              <p className="text-meta">
                {OPERATIONS_REPORT_COPY.gridFile}{' '}
                <AppLink
                  href={file}
                  download
                  className="underline underline-offset-3"
                >
                  {OPERATIONS_REPORT_COPY.download}
                </AppLink>
              </p>
            )}
          </div>
        </Disclosure>
      ))}
    </div>
  )
}

const EVALUATION_COPY = OPERATIONS.evaluation

/** How often the page asks for the progress while a run goes on. */
const POLL_MS = 1000

/** Fewer Pessoas than this, and the measure moves a lot between runs. */
const SMALL_SAMPLE = 10

/** The warning the engine gives without the MovieLens files, which the
 * MovieLens row says itself. */
const OperationsNO_MOVIELENS = /ml-32m/

/** A ref for what takes the focus when a run this page watched ends
 * (`settled`): the progress that had it is gone, and without this the
 * focus falls back to the page's body, the next Tab back at the top. It
 * moves only from the body: a focus the admin put elsewhere stays. */
function useSettledFocus<T extends HTMLElement>(settled: boolean) {
  const target = useRef<T>(null)
  useEffect(() => {
    const active = document.activeElement
    if (settled && (active === null || active === document.body))
      target.current?.focus()
  }, [settled])
  return target
}

function Running({
  job,
  focus,
}: {
  job: Extract<EvaluationJob, { state: 'running' }>
  focus: boolean
}) {
  // Just after Avaliar the page lands here: the status takes the focus, so
  // a screen reader says it and the keyboard goes on from it.
  const status = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focus) status.current?.focus()
  }, [focus])
  return (
    <div className="flex flex-col gap-sm rounded-field bg-surface-2 p-lg">
      <div
        ref={status}
        tabIndex={-1}
        aria-live="polite"
        className="flex justify-between gap-lg font-semibold"
      >
        <p>{job.message || EVALUATION_COPY.running}</p>
        <p className="tabular-nums">{Math.floor(job.progress)}%</p>
      </div>
      <progress
        aria-label={EVALUATION_COPY.progress}
        max={100}
        value={job.progress}
        className="h-2.5 w-full appearance-none overflow-hidden rounded-pill bg-surface [&::-moz-progress-bar]:bg-ink [&::-webkit-progress-bar]:bg-surface [&::-webkit-progress-value]:bg-ink"
      />
      <div className="flex flex-wrap items-center justify-between gap-sm text-meta text-ink-2">
        <p>{EVALUATION_COPY.startedBy(job.by, job.startedAt, job.grid)}</p>
        <AppLink
          href="/operacoes#avaliar"
          className="inline-flex min-h-touch items-center text-ink underline underline-offset-3"
        >
          {EVALUATION_COPY.refresh}
        </AppLink>
      </div>
    </div>
  )
}

const TABLE =
  'w-full text-left text-meta tabular-nums [&_td]:py-xs [&_td]:pr-md [&_th]:py-xs [&_th]:pr-md'

const CAPTION = 'pb-xs text-left font-display text-label text-ink-2 uppercase'

function Measures({ result }: { result: EvaluationSummary }) {
  const noMovielens = result.warnings.some((w) =>
    OperationsNO_MOVIELENS.test(w),
  )
  const samples = [
    [EVALUATION_COPY.people, result.offline.people, EVALUATION_COPY.noSample],
    [
      EVALUATION_COPY.movielens,
      result.offline.movielens,
      noMovielens ? EVALUATION_COPY.noMovielens : EVALUATION_COPY.noSample,
    ],
  ] as const
  return (
    <div className="flex flex-col gap-xs">
      <table className={TABLE}>
        <caption className={CAPTION}>{EVALUATION_COPY.measures}</caption>
        <thead>
          <tr className="border-b border-rule font-display">
            <th scope="col">{EVALUATION_COPY.sample}</th>
            <th scope="col">{EVALUATION_COPY.count}</th>
            <th scope="col">{EVALUATION_COPY.recall}</th>
            <th scope="col">{EVALUATION_COPY.coverage}</th>
          </tr>
        </thead>
        <tbody>
          {samples.map(([name, m, empty]) => (
            <tr key={name} className="border-b border-rule">
              <th scope="row">{name}</th>
              <td>{m.people}</td>
              {m.people === 0 ? (
                <td colSpan={2} className="text-ink-2">
                  {empty}
                </td>
              ) : (
                <>
                  <td>{OPERATIONS.percent(m.recall50)}</td>
                  <td>{OPERATIONS.percent(m.coverageTop5)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-meta text-ink-2">{EVALUATION_COPY.legend}</p>
    </div>
  )
}

/** One of the grid's best sets. `gain`: it measured better than today's
 * weights, the only case where copying its weights is worth it. One tag at
 * most: "atual", "sem ganho", or "empate" between sets that gain. */
function BestRow({
  entry,
  rank,
  gain,
}: {
  entry: GridBest
  rank: number
  gain: boolean
}) {
  const current = entry.changes.length === 0
  const noGain = !current && !gain
  // A tie says something only among the sets that beat today's weights:
  // today's ties only with sets that do not, which "sem ganho" says.
  const tie = gain && entry.tie
  return (
    <tr className="border-b border-rule align-top">
      <th scope="row" className="whitespace-nowrap">
        {EVALUATION_COPY.bestRow(rank)}
      </th>
      <td className="min-w-[16ch]">
        <span className="flex flex-col items-start gap-2xs">
          {current ? (
            <span className="text-ink-2">{EVALUATION_COPY.current}</span>
          ) : (
            entry.changes.map((change) => (
              <span key={`${change.section}.${change.key}`}>
                {EVALUATION_COPY.change(change)}
              </span>
            ))
          )}
          {(current || tie || noGain) && (
            <span className="flex flex-wrap gap-xs">
              {current && <Tag>{EVALUATION_COPY.currentTag}</Tag>}
              {tie && <Tag>{EVALUATION_COPY.tie}</Tag>}
              {noGain && <Tag>{EVALUATION_COPY.noGain}</Tag>}
            </span>
          )}
          {gain && (
            <CopyButton
              text={EVALUATION_COPY.toml(entry.changes)}
              label={EVALUATION_COPY.copyWeights}
              name={EVALUATION_COPY.copyWeightsOf(rank)}
            />
          )}
        </span>
      </td>
      <td>{OPERATIONS.percent(entry.recall50)}</td>
      <td>{OPERATIONS.percent(entry.coverageTop5)}</td>
    </tr>
  )
}

/** A word in a pill, after a row's name: "atual", "empate". */
function Tag({ children }: { children: string }) {
  return (
    <span className="rounded-pill border border-rule px-sm font-display text-label text-ink-2 uppercase">
      {children}
    </span>
  )
}

/** The grid's best sets, under the line that says whether any beats
 * today's weights. The engine orders them by Recall@50, then coverage, then
 * fewest changes, so with today's weights among them (no change), only the
 * rows above it measured better. */
function Best({
  best,
  combinations,
}: {
  best: GridBest[]
  combinations: number | null
}) {
  const current = best.findIndex((entry) => entry.changes.length === 0)
  return (
    <div className="flex flex-col gap-xs">
      <p className="font-semibold text-pretty">
        {EVALUATION_COPY.gridVerdict(combinations, current, best.length)}
      </p>
      <div className="scrollbar-pointer overflow-x-auto">
        <table className={TABLE}>
          <caption className={CAPTION}>{EVALUATION_COPY.best}</caption>
          <thead>
            <tr className="border-b border-rule font-display">
              <th scope="col" aria-label={EVALUATION_COPY.rank} />
              <th scope="col">{EVALUATION_COPY.changes}</th>
              <th scope="col">{EVALUATION_COPY.recall}</th>
              <th scope="col">{EVALUATION_COPY.coverage}</th>
            </tr>
          </thead>
          <tbody>
            {best.map((entry, i) => (
              <BestRow
                key={EVALUATION_COPY.bestRow(i + 1)}
                entry={entry}
                rank={i + 1}
                gain={current < 0 || i < current}
              />
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-meta text-ink-2">{EVALUATION_COPY.bestHint}</p>
    </div>
  )
}

/** What the run says, first: how much the list gets right, the change
 * since the report before, and whether to trust it. */
function Verdict({
  result,
  previous,
  settled,
}: {
  result: EvaluationSummary
  previous: PreviousMeasure | null
  settled: boolean
}) {
  const line = useSettledFocus<HTMLParagraphElement>(settled)
  const { people } = result.offline
  const delta =
    previous && people.recall50 !== null && previous.date !== result.date
      ? EVALUATION_COPY.delta(people.recall50, previous.recall50, previous.date)
      : null
  return (
    <div className="flex flex-col gap-xs">
      <p
        ref={line}
        tabIndex={-1}
        className="font-display text-step-title text-pretty"
      >
        {EVALUATION_COPY.verdict(people.recall50, people.people)}
        {delta && <span className="text-ink-2"> {delta}</span>}
      </p>
      <p className="text-meta text-ink-2">
        {EVALUATION_COPY.priority(result.priority)}
      </p>
      {people.people < SMALL_SAMPLE && (
        <p className="flex items-start gap-sm text-meta">
          <InlineIcon name="alert" className="mt-px size-[16px] shrink-0" />
          {EVALUATION_COPY.smallSample}
        </p>
      )}
    </div>
  )
}

function Done({
  job,
  previous,
  settled,
}: {
  job: Extract<EvaluationJob, { state: 'done' }>
  previous: PreviousMeasure | null
  settled: boolean
}) {
  const { result } = job
  const warnings = result.warnings.filter(
    (w) => !OperationsNO_MOVIELENS.test(w),
  )
  return (
    <div className="flex flex-col gap-xl">
      <p role="status" className="text-meta text-ink-2">
        {EVALUATION_COPY.done(job.finishedAt)}
      </p>
      <Verdict result={result} previous={previous} settled={settled} />
      <div className="grid gap-2xl sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] sm:items-start">
        <Measures result={result} />
        <div className="flex flex-col">
          <h3 className={CAPTION}>{EVALUATION_COPY.onlineTitle}</h3>
          <p className="text-meta">
            {EVALUATION_COPY.online(
              result.online.sessions,
              result.online.rateTop5,
            )}
          </p>
        </div>
      </div>
      {warnings.length > 0 && (
        <ul className="list-disc space-y-xs pl-2xl text-meta text-ink-2">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      {result.best && (
        <Best best={result.best} combinations={result.combinations} />
      )}
    </div>
  )
}

/** Why the run stopped. Like the verdict, it takes the focus when the
 * page watched the run end. */
function Failed({
  job,
  settled,
}: {
  job: Extract<EvaluationJob, { state: 'failed' }>
  settled: boolean
}) {
  const box = useSettledFocus<HTMLDivElement>(settled)
  return (
    <div ref={box} tabIndex={-1}>
      <Alert>
        {EVALUATION_COPY.failed}
        <Detail>
          <code>{job.error.code}</code> ({job.error.message})
        </Detail>
      </Alert>
    </div>
  )
}

function Job({
  job,
  previous,
  focus,
  settled,
}: {
  job: EvaluationJob
  previous: PreviousMeasure | null
  focus: boolean
  settled: boolean
}) {
  switch (job.state) {
    case 'running':
      return <Running job={job} focus={focus} />
    case 'done':
      return <Done job={job} previous={previous} settled={settled} />
    case 'failed':
      return <Failed job={job} settled={settled} />
    default:
      return null
  }
}

function RunForm() {
  return (
    <ActionPost
      action="avaliar"
      className="flex flex-wrap items-center gap-xl border-t border-rule pt-xl"
      submitClassName="sm:ml-auto"
    >
      <label className="flex min-h-touch cursor-pointer items-center gap-md">
        {/* Drawn, not the browser's: the native box looks disabled in the
            dark theme. A 2px ring, and an ink fill with the check when on. */}
        <span className="relative grid size-5 shrink-0 place-items-center">
          <input
            type="checkbox"
            name="grade"
            value="sim"
            aria-labelledby="avaliar-pesos"
            aria-describedby="avaliar-pesos-ajuda"
            className="peer size-5 cursor-pointer appearance-none rounded-note border-2 border-ink-2 bg-surface checked:border-ink checked:bg-ink"
          />
          <InlineIcon
            name="check"
            className="pointer-events-none absolute size-4 text-surface opacity-0 peer-checked:opacity-100"
          />
        </span>
        <span>
          <span id="avaliar-pesos" className="block font-semibold">
            {EVALUATION_COPY.grid}
          </span>
          <span id="avaliar-pesos-ajuda" className="block text-meta text-ink-2">
            {EVALUATION_COPY.gridHint}
          </span>
        </span>
      </label>
    </ActionPost>
  )
}

/** Why `evaluate` cannot run: no folder set, or one it cannot read. */
function FolderAlert({ folder }: { folder: EvaluationPanel['folder'] }) {
  if (folder === 'unset')
    return (
      <Alert>
        {OPERATIONS.refusals['sem-pasta']}
        <Detail>
          <code>{EVALUATION_COPY.folderSetting}</code>
        </Detail>
      </Alert>
    )
  return folder === 'unavailable' ? (
    <Alert>{EVALUATION_COPY.unavailable}</Alert>
  ) : null
}

/** `evaluate` with its live progress: while a run goes on, the panel asks
 * `read` again every `pollMs`; it stops when the run ends. Without
 * JavaScript, "Atualizar" reloads the page. `started`: the page came back
 * from Avaliar, and the progress takes the focus; when a run the page
 * watched ends, the verdict (or why it stopped) takes it. */
function EvaluationSection({
  initial,
  read,
  pollMs = POLL_MS,
  started = false,
}: {
  initial: EvaluationPanel
  read: () => Promise<EvaluationPanel>
  pollMs?: number
  started?: boolean
}) {
  // `settled`: a run this page watched has ended. The page asks only while
  // a run goes on, so an answer with no run going on is its end.
  const [{ panel, settled }, setState] = useState({
    panel: initial,
    settled: false,
  })
  const running = panel.job.state === 'running'
  // Each answer is a new job object, so the next ask follows it.
  const { job } = panel
  useEffect(() => {
    if (job.state !== 'running') return undefined
    let live = true
    const timer = setTimeout(() => {
      void read().then((next) => {
        if (live)
          setState({ panel: next, settled: next.job.state !== 'running' })
      })
    }, pollMs)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [job, read, pollMs])

  return (
    <Section
      id="avaliar"
      title={EVALUATION_COPY.title}
      lead={EVALUATION_COPY.lead}
    >
      <FolderAlert folder={panel.folder} />
      <Job
        job={panel.job}
        previous={panel.previous}
        focus={started}
        settled={settled}
      />
      {panel.folder === 'ready' && !running && (
        <>
          <Report report={panel.report} />
          <RunForm />
        </>
      )}
    </Section>
  )
}

const OPERATIONS_NOTIFICATIONS_COPY = OPERATIONS.notifications

/** The daily Avisos (#584): the last run, when it went and how many it
 * sent, dropped and failed; null before the first. */
function NotificationsSection({ run }: { run: NotificationRun | null }) {
  return (
    <Section
      id="avisos"
      title={OPERATIONS_NOTIFICATIONS_COPY.title}
      lead={OPERATIONS_NOTIFICATIONS_COPY.lead}
    >
      {run === null ? (
        <p className="text-meta text-ink-2">
          {OPERATIONS_NOTIFICATIONS_COPY.never}
        </p>
      ) : run.finished_at === null ? (
        <Alert>
          {OPERATIONS_NOTIFICATIONS_COPY.unfinished(run.started_at)}
        </Alert>
      ) : (
        <div className="flex flex-col gap-2xs">
          <p className="text-meta text-ink-2">
            {OPERATIONS_NOTIFICATIONS_COPY.last(run.started_at)}
          </p>
          <p
            className={`tabular-nums ${run.failed > 0 ? 'font-semibold' : ''}`}
          >
            {OPERATIONS_NOTIFICATIONS_COPY.counts(
              run.sent,
              run.dropped,
              run.failed,
            )}
          </p>
        </div>
      )}
    </Section>
  )
}

const OPERATIONS_PUSH_COPY = OPERATIONS.push

/** The commits waiting, newest first, by their subjects: the engine's
 * operation as it ran ("pessoa criar Lia"), so in code type. */
function Queued({ status }: { status: PushStatus }) {
  return (
    <ul className="list-disc space-y-2xs pl-xl text-meta">
      {status.queued.map((subject) => (
        <li key={subject} className="wrap-anywhere">
          <code className="font-mono">{subject}</code>
        </li>
      ))}
    </ul>
  )
}

/** The queue: in a word while it is fine; while pushes fail, the run of
 * failures with when it began, what to do, the commits waiting, git's last
 * error on demand and a push now. After a push now (`retried`), the queue
 * line is the status that says how it went. A last error with no failure
 * means the queue itself could not be read. */
function PushQueue({
  status,
  retried,
}: {
  status: PushStatus
  retried: boolean
}) {
  const failing = status.failures > 0
  const listed = failing && status.queued.length > 0
  return (
    <>
      {failing && <Failing status={status} />}
      <QueueLine status={status} retried={retried} />
      {listed && <Queued status={status} />}
      {failing && <p>{OPERATIONS_PUSH_COPY.nextStep}</p>}
      {status.lastError && (
        <Disclosure summary={OPERATIONS_PUSH_COPY.lastError}>
          <pre className="text-meta break-words whitespace-pre-wrap">
            {status.lastError}
          </pre>
        </Disclosure>
      )}
      {(status.pending > 0 || failing) && (
        <ActionPost action="enviar" primary={failing} />
      )}
    </>
  )
}

/** The run of failures and when it began. */
function Failing({ status }: { status: PushStatus }) {
  return (
    <Alert>
      <strong className="font-semibold">{OPERATIONS_PUSH_COPY.failing}</strong>
      <Detail>
        {OPERATIONS_PUSH_COPY.failures(status.failures)}{' '}
        {status.failingSince && OPERATIONS_PUSH_COPY.since(status.failingSince)}
      </Detail>
    </Alert>
  )
}

/** The queue in a line, or that it could not be read. */
function QueueLine({
  status,
  retried,
}: {
  status: PushStatus
  retried: boolean
}) {
  const failing = status.failures > 0
  if (!failing && status.lastError !== null)
    return <Alert>{OPERATIONS_PUSH_COPY.unavailable}</Alert>
  const fine = status.pending === 0 && !failing
  const listed = failing && status.queued.length > 0
  const queue = fine
    ? OPERATIONS_PUSH_COPY.upToDate(status.lastPushedAt)
    : listed
      ? OPERATIONS_PUSH_COPY.pendingList(status.pending, status.queued.length)
      : OPERATIONS_PUSH_COPY.pending(status.pending)
  return (
    <p
      role={retried ? 'status' : undefined}
      className={
        failing
          ? 'font-semibold tabular-nums'
          : 'text-meta text-ink-2 tabular-nums'
      }
    >
      {queue}
    </p>
  )
}

/** The push of filmes-dados (#121). `status` is null when the engine
 * cannot run here. */
function PushSection({
  status,
  retried,
}: {
  status: PushStatus | null
  retried: boolean
}) {
  return (
    <Section
      id="envio"
      title={OPERATIONS_PUSH_COPY.title}
      lead={OPERATIONS_PUSH_COPY.lead}
    >
      {status === null ? (
        <Alert>{OPERATIONS_PUSH_COPY.unavailable}</Alert>
      ) : status.enabled ? (
        <PushQueue status={status} retried={retried} />
      ) : (
        <p className="text-meta text-ink-2">
          {OPERATIONS_PUSH_COPY.off}
          <Detail>
            <code>{OPERATIONS_PUSH_COPY.remoteSetting}</code>
          </Detail>
        </p>
      )}
    </Section>
  )
}

const OPERATIONS_REPLAY_COPY = OPERATIONS.replay

/** The three averages, one line each. */
function Summary({ replay }: { replay: SessionsReplay }) {
  const { summary } = replay
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-xl gap-y-xs text-meta tabular-nums">
      <dt className="font-bold">{OPERATIONS_REPLAY_COPY.summary}</dt>
      <dd>{OPERATIONS_REPLAY_COPY.sessions(summary.sessions)}</dd>
      <dt>{OPERATIONS_REPLAY_COPY.refused}</dt>
      <dd>{OPERATIONS_REPLAY_COPY.number(summary.refusedTop5)}</dd>
      <dt>{OPERATIONS_REPLAY_COPY.votes}</dt>
      <dd>{OPERATIONS_REPLAY_COPY.votesOf(summary.meanVotesTop5)}</dd>
      <dt>{OPERATIONS_REPLAY_COPY.old}</dt>
      <dd>{OPERATIONS_REPLAY_COPY.percent(summary.before1970Top5)}</dd>
    </dl>
  )
}

/** One row per Session, oldest first. */
function Sessions({ replay }: { replay: SessionsReplay }) {
  return (
    <div
      role="region"
      aria-label={OPERATIONS_REPLAY_COPY.table}
      tabIndex={0}
      className="max-h-[60vh] overflow-auto rounded-field border border-rule"
    >
      <table className="w-max min-w-full text-left text-meta tabular-nums">
        <thead className="sticky top-0 bg-surface-2 font-display font-bold">
          <tr>
            {[
              OPERATIONS_REPLAY_COPY.session,
              OPERATIONS_REPLAY_COPY.refused,
              OPERATIONS_REPLAY_COPY.votes,
              OPERATIONS_REPLAY_COPY.old,
            ].map((name) => (
              <th key={name} scope="col" className="px-md py-xs">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {replay.sessions.map((s) => (
            <tr key={s.session} className="border-t border-rule">
              <th scope="row" className="px-md py-xs font-normal">
                <code className="font-mono">{s.session}</code>
              </th>
              <td className="px-md py-xs">{s.refusedTop5}</td>
              <td className="px-md py-xs">
                {OPERATIONS_REPLAY_COPY.votesOf(s.meanVotesTop5)}
              </td>
              <td className="px-md py-xs">
                {OPERATIONS_REPLAY_COPY.percent(s.before1970Top5)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** How often the page asks for the replay while it runs. */
const OPERATIONS_REPLAY_POLL_MS = 2000

function OperationsReplayRunning({
  job,
}: {
  job: Extract<ReplayJob, { state: 'running' }>
}) {
  return (
    <div
      aria-live="polite"
      className="flex flex-col gap-sm rounded-field bg-surface-2 p-lg"
    >
      <p className="font-semibold">{OPERATIONS_REPLAY_COPY.running}</p>
      <div className="flex flex-wrap items-center justify-between gap-sm text-meta text-ink-2">
        <p>{OPERATIONS_REPLAY_COPY.startedBy(job.by, job.startedAt)}</p>
        <AppLink
          href="/operacoes#repetir"
          className="inline-flex min-h-touch items-center text-ink underline underline-offset-3"
        >
          {OPERATIONS_REPLAY_COPY.refresh}
        </AppLink>
      </div>
    </div>
  )
}

function Result({ replay }: { replay: ReplayAnswer }) {
  if ('error' in replay) return <Alert>{OPERATIONS_REPLAY_COPY.failed}</Alert>
  return (
    <>
      <Summary replay={replay} />
      {replay.sessions.length === 0 ? (
        <p className="text-meta text-ink-2">{OPERATIONS_REPLAY_COPY.none}</p>
      ) : (
        <Sessions replay={replay} />
      )}
    </>
  )
}

/** The replay of the Sessions (#553), which runs in the admin worker
 * (#1032): a button that starts it (it writes nothing), the run while it
 * goes (the page asks again on its own; without JavaScript, a reload
 * shows it) and, after, the averages and each Session. */
function ReplaySection({
  initial,
  read,
  pollMs = OPERATIONS_REPLAY_POLL_MS,
}: {
  initial: ReplayJob
  read: () => Promise<ReplayJob>
  pollMs?: number
}) {
  const [job, setJob] = useState(initial)
  useEffect(() => {
    if (job.state !== 'running') return undefined
    let live = true
    const timer = setTimeout(() => {
      void read().then((next) => {
        if (live) setJob(next)
      })
    }, pollMs)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [job, read, pollMs])

  return (
    <Section
      id="repetir"
      title={OPERATIONS_REPLAY_COPY.title}
      lead={OPERATIONS_REPLAY_COPY.lead}
    >
      {job.state === 'running' ? (
        <OperationsReplayRunning job={job} />
      ) : (
        <ActionPost
          action="repetir"
          {...(job.state === 'done' && { label: OPERATIONS_REPLAY_COPY.again })}
        />
      )}
      {job.state === 'done' && (
        <>
          <p className="text-meta text-ink-2">
            {OPERATIONS_REPLAY_COPY.done(job.by, job.finishedAt)}
          </p>
          <Result replay={job.result} />
        </>
      )}
    </Section>
  )
}

/** `/operacoes`, for an admin: the push of filmes-dados, the daily Avisos,
 * `evaluate` with its progress, the console and the replay of the Sessions. While pushes fail, the push comes first,
 * across the column: it is what needs doing. */
export function Operations({
  page,
  notice,
  refusal,
  readEvaluation,
  readReplay,
  children,
}: {
  page: OperationsPage
  notice?: OperationsNotice
  refusal?: OperationsRefusal
  readEvaluation: () => Promise<EvaluationPanel>
  readReplay: () => Promise<ReplayJob>
  /** What other screens add at the foot: the Denúncias (#604). */
  children?: ReactNode
}) {
  const showRefusal =
    refusal && (refusal !== 'sem-pasta' || page.evaluation.folder !== 'unset')
  const failing = (page.push?.failures ?? 0) > 0
  const push = <PushSection status={page.push} retried={notice === 'enviado'} />
  return (
    <Screen title={OPERATIONS.title} back={YOU_BACK} wide>
      {showRefusal && <Alert>{OPERATIONS.refusals[refusal]}</Alert>}
      {failing && push}
      <div
        className={`grid grid-cols-1 gap-3xl ${failing ? '' : 'min-[900px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] min-[900px]:items-start'}`}
      >
        <ConsultSection
          answer={page.consult}
          schema={page.schema}
          quiet={failing}
        />
        <div className="flex flex-col gap-3xl min-[900px]:sticky min-[900px]:top-xl">
          {/* Beside a long console, the push stays in view. */}
          {!failing && push}
          <NotificationsSection run={page.notifications} />
        </div>
      </div>
      <EvaluationSection
        key={jobKey(page.evaluation.job)}
        initial={page.evaluation}
        read={readEvaluation}
        started={notice === 'avaliando'}
      />
      <ReplaySection
        key={`replay-${page.replay.state === 'idle' ? 'idle' : page.replay.startedAt}`}
        initial={page.replay}
        read={readReplay}
      />
      {children}
    </Screen>
  )
}
