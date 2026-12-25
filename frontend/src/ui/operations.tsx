import { useQuery } from '@tanstack/react-query'
import { readFailed } from '@filmes/finder/failure-report'
import { Checkbox } from './shadcn/checkbox'
import { EvidenceText } from './ds/film-header'
import { Textarea } from './shadcn/textarea'
import { SessionButton } from './session-button'
import { FLAG_REASON_LABELS } from '@filmes/finder/social-views'
import type {
  OperationsRefusal,
  OperationsNotice,
  PlatformKeyRefusal,
} from '#/content/operations'
import { dateTime, shortDate, SETTINGS_BACK } from './dates'
import { QUICK_REACTION } from './quick-reaction-labels'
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
import { cx } from './ds/cx'
import { Button, AppLink, BusyLabel } from './ds/button'
import { moderationActionSubmit } from '#/content/lists'
import type {
  FlagView,
  ConsultValue,
  SchemaTable,
  NotificationRun,
  PushStatus,
  SessionsReplay,
} from '@filmes/engine'
import { MODERATION_ACTION, profilePath } from '#/content/person-action'
import { buttonClass } from './ds/button-class'
import { ValidatedForm, useHydrated } from './post-form'
import {
  Alert,
  Disclosure,
  Submit,
  PostFailed,
  SelectField,
  ActionTextField,
} from './person-parts'
import { Section, Item, Items } from './section-parts'
import { MODERATION, targetLabel } from './account-labels'
import {
  operationsActionSubmit,
  feedbackActionSubmit,
  quickReactionSubmit,
} from '#/content/session-mutations'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { FieldLabel } from './ds/chip'
import { InlineIcon } from './ds/icons'
import { PAGE_TITLE } from './ds/page-title'
import { Screen } from './ds/page-head'
import { MutationForm } from '#/ui/post-form'
import {
  REPORT_CHOICES,
  isFeedbackRefusal,
  type FeedbackDraft,
  type FeedbackRefusal,
} from '#/content/session-request'
import { feedbackPath, sessionPath, NOT_SEEN } from '#/content/paths'
import type {
  FeedbackAttendee,
  FeedbackPage,
  QuickLink,
} from '#/platform/sessions'
import { FEEDBACK } from './request-summary'
import { CopyAddress } from './home-guide'
import {
  SessionFrame,
  Avatars,
  SessionDate,
  PersonAvatar,
} from './session-frame'
import {
  useMutationSubmit,
  refusalOn,
  useRefusalInPlace,
} from './mutation-submit'
import { buttonVariants } from './session-actions'
import { Option } from './ds/option'
import { StarScale } from './ds/star-scale'
import { names } from './billboard-lines'
import { NOTHING, shelfOf, useFilmPick } from './film-pick'
import { FilmChoice } from './tell-film'
import { Sheet } from './ds/sheet'
import { Notice, Alert as QuickReactionAlert } from './ds/notice'
import type { QuickReactionView } from '#/platform/imports'
import { Poster } from './ds/poster'
import { GuestTasteInvite } from './guest-link'
import { GUEST_IMPORT } from './import-status'

const commits = (n: number) => (n === 1 ? '1 commit' : `${n} commits`)

const count = (n: number) => n.toLocaleString('pt-BR')

const decimal = (n: number) =>
  n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })

const percent = (value: number | null) =>
  value === null
    ? '—'
    : `${(value * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`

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

/** The refusals said at the top; the others, by their own section. */
type PageRefusal = Exclude<OperationsRefusal, PlatformKeyRefusal>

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
  } satisfies Record<PageRefusal, string>,
  percent,
  copied: 'Copiado.',
  copyManual: 'Não deu para copiar: selecione o texto e copie à mão.',
  push: {
    title: 'Envio dos dados',
    lead: 'Os commits do filmes-dados vão para o GitHub.',
    upToDate: (at: string | null) =>
      at === null ? 'Em dia.' : `Em dia. Último envio em ${dateTime(at)}.`,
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
    since: (iso: string) => `A primeira falha foi em ${dateTime(iso)}.`,
    lastError: 'Último erro do Git',
    retry: 'Tentar enviar agora',
    sending: 'Enviando…',
  },
  notifications: {
    title: 'Avisos do dia',
    lead: 'Todo dia ao meio-dia, os Lembretes vão para os aparelhos inscritos.',
    never: 'Nenhum envio ainda.',
    last: (iso: string) => `Último envio em ${dateTime(iso)}.`,
    counts: (sent: number, dropped: number, failed: number) =>
      [
        sent === 1 ? '1 enviado' : `${count(sent)} enviados`,
        dropped === 1
          ? '1 aparelho tirado'
          : `${count(dropped)} aparelhos tirados`,
        failed === 1 ? '1 falha' : `${count(failed)} falhas`,
      ].join(' · '),
    unfinished: (iso: string) =>
      `O envio de ${dateTime(iso)} começou e não terminou. O de amanhã tenta de novo.`,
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
      `${by} iniciou ${grid ? 'a comparação de pesos' : 'a avaliação'} em ${dateTime(at)}. ${grid ? 'Com a comparação de pesos, leva alguns minutos.' : 'Leva cerca de 1 minuto.'}`,
    progress: 'Progresso da avaliação',
    refresh: 'Atualizar progresso',
    done: (at: string) => `Terminou em ${dateTime(at)}.`,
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
      `${by} pediu em ${dateTime(at)}. Leva alguns minutos; o resto do site continua respondendo.`,
    refresh: 'Atualizar',
    done: (by: string, at: string) =>
      `${by} pediu; terminou em ${dateTime(at)}.`,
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

// Denúncias, in Operações (#604, map #459): the open ones, oldest first, each with the item, who reported, the reason
// and the text, and the admin's three answers. A Denúncia of a Perfil has no separate Ocultar: hiding the Perfil is
// hiding the item.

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
          <Button type="submit" variant="secondary" disabled={busy}>
            <BusyLabel
              busy={busy}
              label={LABELS[answer]}
              pending={MODERATION.queue.sending}
            />
          </Button>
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
      className="flex flex-col gap-2 rounded-md border border-line p-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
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
        <span className="text-caption text-fg-2">
          {MODERATION.queue.by(flag.reporterName, shortDate(flag.on))}
        </span>
      </div>
      <p>
        <span className="font-semibold">{FLAG_REASON_LABELS[flag.reason]}</span>
        {flag.text !== '' && (
          <span className="text-fg-2"> · “{flag.text}”</span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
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
        <p className="text-fg-2">{queue.none}</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {flags.map((flag) => (
            <FlagItem key={flag.id} flag={flag} />
          ))}
        </ul>
      )}
    </Section>
  )
}

// The form every Operações action posts: `/operacoes/acao`, with the action in `acao`. The Operações screens take the
// alert, the fold, the section and the submit button of the Dono screens from here, with the rest of their parts,
// which keeps person-parts under fallow's coupling threshold (its fan-in at most the project's p95), as person-parts
// does for ds/status.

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
  /** The page's velvet button (the push's retry while pushes fail). */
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
    <small className="mt-1.5 block text-caption wrap-anywhere text-fg-2">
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
  if (value === null) return <span className="text-fg-2">{COPY.null}</span>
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
    <div className="flex flex-col gap-1.5 border-t border-line pt-3.5">
      <h3 id="resultado-consulta" className="text-title-s">
        {COPY.results}
      </h3>
      <p role="status" className="text-caption text-fg-2">
        {answer.total === 0
          ? COPY.empty
          : COPY.rows(answer.total, answer.rows.length)}
      </p>
      {wide && (
        <p className="text-caption text-fg-2">
          {COPY.sideways(answer.columns.length)}
        </p>
      )}
      {answer.columns.length > 0 && (
        <div
          ref={box}
          role="region"
          aria-labelledby="resultado-consulta"
          tabIndex={0}
          className="max-h-[60vh] overflow-auto rounded-md border border-line min-[900px]:max-h-[50vh]"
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
    <table className="w-max min-w-full text-left text-caption tabular-nums">
      <thead className="sticky top-0 bg-sunken font-bold">
        <tr>
          {answer.columns.map((column) => (
            <th
              key={column.key}
              scope="col"
              className="px-2.5 py-1.5 whitespace-nowrap"
            >
              {column.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {answer.rows.map((row) => (
          <tr key={row.key} className="border-t border-line">
            {row.cells.map((cell) => (
              <td
                key={cell.key}
                className="px-2.5 py-2 align-top whitespace-nowrap"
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
      <p className="mb-2.5 text-body-m text-fg-2">{COPY.tablesHint}</p>
      <ul className="flex flex-col gap-2">
        {schema.map((table) => (
          <li key={table.name} className="flex flex-col">
            <span className="flex flex-wrap items-baseline gap-2">
              <AppLink
                href={consultHref(`SELECT * FROM ${table.name} LIMIT 20`)}
                className="inline-flex min-h-control items-center font-mono font-semibold text-fg underline underline-offset-3"
              >
                {table.name}
              </AppLink>
              {table.kind === 'view' && (
                <span className="text-caption text-fg-2">{COPY.view}</span>
              )}
            </span>
            <span className="font-mono text-caption text-fg-2">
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
    <nav aria-label={COPY.saved} className="flex flex-col gap-1.5">
      <p className="text-overline text-fg-2 uppercase">{COPY.saved}</p>
      <ul className="flex flex-wrap gap-1.5">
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
 * the address. Inert until the page hydrates, as the forms that post: React
 * puts the last query back in the field then, over what she typed (#3066).
 * Consultar is the page's velvet button, except while pushes fail (`quiet`):
 * then the push's retry is. */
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
      <form
        inert={!useHydrated()}
        method="get"
        action="/operacoes"
        className="flex flex-col gap-3.5"
      >
        <FieldLabel label={COPY.label}>
          <Textarea
            name="sql"
            required
            rows={5}
            spellCheck={false}
            defaultValue={answer?.sql}
            placeholder={COPY.placeholder}
            mono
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
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        type="button"
        onClick={copy}
        aria-label={name}
        variant="secondary"
        className="whitespace-nowrap"
      >
        <InlineIcon name="copy" className="size-4" />
        {label}
      </Button>
      <span role="status" className="text-caption text-fg-2 empty:hidden">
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
  'w-full text-caption tabular-nums',
  '[&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2 [&_th]:py-1.5',
  'max-sm:block max-sm:[&_tbody]:block max-sm:[&_thead]:sr-only',
  'max-sm:[&_tr]:block max-sm:[&_tr]:py-1.5 max-sm:[&_th]:block max-sm:[&_th]:px-0',
  'max-sm:[&_td]:flex max-sm:[&_td]:justify-between max-sm:[&_td]:gap-2.5 max-sm:[&_td]:px-0 max-sm:[&_td]:py-1 max-sm:[&_td]:text-right',
  'max-sm:[&_td]:before:text-left max-sm:[&_td]:before:text-fg-2 max-sm:[&_td]:before:content-[attr(data-label)]',
].join(' ')

function Block({ block, weights }: { block: ReportBlock; weights: boolean }) {
  switch (block.kind) {
    case 'table':
      return (
        <div className="scrollbar-pointer overflow-x-auto">
          <table className={REPORT_TABLE}>
            <thead>
              <tr className="border-b border-line">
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
                <tr key={row.join('|')} className="border-b border-line">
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
                        className="text-left text-fg-2 max-sm:block! max-sm:text-left!"
                      >
                        {cell}
                      </td>
                    ) : (
                      <td
                        key={block.head[i] ?? cell}
                        data-label={block.head[i]}
                        className={`sm:whitespace-nowrap ${ALIGN[block.align[i] ?? 'left']} ${cell === OPERATIONS_REPORT_COPY.noRatingsCell ? 'text-fg-2 max-sm:hidden!' : ''}`}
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
        <div className="flex flex-col gap-2">
          {toml && (
            <CopyButton text={toml} label={OPERATIONS_REPORT_COPY.copyToml} />
          )}
          <pre
            className={`max-h-[50vh] overflow-auto rounded-md bg-sunken p-2.5 font-mono text-caption ${toml ? '' : 'wrap-anywhere whitespace-pre-wrap'}`}
          >
            {toml ?? block.text}
          </pre>
        </div>
      )
    }
    case 'list':
      return (
        <ul className="flex list-disc flex-col gap-1.5 pl-3.5 text-caption">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )
    case 'paragraph':
      return <p className="text-caption text-pretty">{block.text}</p>
  }
}

/** The latest report: its day, a download of the file, and each section
 * in a fold of its own, all closed: the summary above is the answer, the
 * report the reference. */
function Report({ report }: { report: EvaluationReport | null }) {
  if (report === null)
    return (
      <p className="text-body-m text-fg-2">{OPERATIONS_REPORT_COPY.noReport}</p>
    )
  const sections = tidyReport(parseReport(report.text), report.names)
  const file = `/operacoes/relatorio.md?data=${report.date}`
  return (
    <div className="flex flex-col gap-2.5 border-t border-line pt-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-title-s">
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
          <div className="flex flex-col gap-2.5">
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
              <p className="text-caption">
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
    <div className="flex flex-col gap-2 rounded-md bg-sunken p-3">
      <div
        ref={status}
        tabIndex={-1}
        aria-live="polite"
        className="flex justify-between gap-3 font-semibold"
      >
        <p>{job.message || EVALUATION_COPY.running}</p>
        <p className="tabular-nums">{Math.floor(job.progress)}%</p>
      </div>
      <progress
        aria-label={EVALUATION_COPY.progress}
        max={100}
        value={job.progress}
        className="h-2.5 w-full appearance-none overflow-hidden rounded-full bg-raised [&::-moz-progress-bar]:bg-fg [&::-webkit-progress-bar]:bg-raised [&::-webkit-progress-value]:bg-fg"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-fg-2">
        <p>{EVALUATION_COPY.startedBy(job.by, job.startedAt, job.grid)}</p>
        <AppLink
          href="/operacoes#avaliar"
          className="inline-flex min-h-control items-center text-fg underline underline-offset-3"
        >
          {EVALUATION_COPY.refresh}
        </AppLink>
      </div>
    </div>
  )
}

const TABLE =
  'w-full text-left text-caption tabular-nums [&_td]:py-1.5 [&_td]:pr-2.5 [&_th]:py-1.5 [&_th]:pr-2.5'

const CAPTION = 'pb-1.5 text-left text-overline text-fg-2 uppercase'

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
    <div className="flex flex-col gap-1.5">
      <table className={TABLE}>
        <caption className={CAPTION}>{EVALUATION_COPY.measures}</caption>
        <thead>
          <tr className="border-b border-line">
            <th scope="col">{EVALUATION_COPY.sample}</th>
            <th scope="col">{EVALUATION_COPY.count}</th>
            <th scope="col">{EVALUATION_COPY.recall}</th>
            <th scope="col">{EVALUATION_COPY.coverage}</th>
          </tr>
        </thead>
        <tbody>
          {samples.map(([name, m, empty]) => (
            <tr key={name} className="border-b border-line">
              <th scope="row">{name}</th>
              <td>{m.people}</td>
              {m.people === 0 ? (
                <td colSpan={2} className="text-fg-2">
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
      <p className="text-body-m text-fg-2">{EVALUATION_COPY.legend}</p>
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
    <tr className="border-b border-line align-top">
      <th scope="row" className="whitespace-nowrap">
        {EVALUATION_COPY.bestRow(rank)}
      </th>
      <td className="min-w-[16ch]">
        <span className="flex flex-col items-start gap-1">
          {current ? (
            <span className="text-fg-2">{EVALUATION_COPY.current}</span>
          ) : (
            entry.changes.map((change) => (
              <span key={`${change.section}.${change.key}`}>
                {EVALUATION_COPY.change(change)}
              </span>
            ))
          )}
          {(current || tie || noGain) && (
            <span className="flex flex-wrap gap-1.5">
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
    <span className="rounded-full border border-line px-2 text-overline text-fg-2 uppercase">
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
    <div className="flex flex-col gap-1.5">
      <p className="font-semibold text-pretty">
        {EVALUATION_COPY.gridVerdict(combinations, current, best.length)}
      </p>
      <div className="scrollbar-pointer overflow-x-auto">
        <table className={TABLE}>
          <caption className={CAPTION}>{EVALUATION_COPY.best}</caption>
          <thead>
            <tr className="border-b border-line">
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
      <p className="text-body-m text-fg-2">{EVALUATION_COPY.bestHint}</p>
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
    <div className="flex flex-col gap-1.5">
      <p ref={line} tabIndex={-1} className="text-title-s text-pretty">
        {EVALUATION_COPY.verdict(people.recall50, people.people)}
        {delta && <span className="text-fg-2"> {delta}</span>}
      </p>
      <p className="text-caption text-fg-2">
        {EVALUATION_COPY.priority(result.priority)}
      </p>
      {people.people < SMALL_SAMPLE && (
        <p className="flex items-start gap-2 text-caption">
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
    <div className="flex flex-col gap-3.5">
      <p role="status" className="text-caption text-fg-2">
        {EVALUATION_COPY.done(job.finishedAt)}
      </p>
      <Verdict result={result} previous={previous} settled={settled} />
      <div className="grid gap-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] sm:items-start">
        <Measures result={result} />
        <div className="flex flex-col">
          <h3 className={CAPTION}>{EVALUATION_COPY.onlineTitle}</h3>
          <p className="text-caption">
            {EVALUATION_COPY.online(
              result.online.sessions,
              result.online.rateTop5,
            )}
          </p>
        </div>
      </div>
      {warnings.length > 0 && (
        <ul className="flex list-disc flex-col gap-1.5 pl-4 text-caption text-fg-2">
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
      className="flex flex-wrap items-center gap-3.5 border-t border-line pt-3.5"
      submitClassName="sm:ml-auto"
    >
      <label className="flex min-h-control cursor-pointer items-center gap-2.5">
        <Checkbox
          name="grade"
          value="sim"
          aria-labelledby="avaliar-pesos"
          aria-describedby="avaliar-pesos-ajuda"
        />
        <span>
          <span id="avaliar-pesos" className="block font-semibold">
            {EVALUATION_COPY.grid}
          </span>
          <span
            id="avaliar-pesos-ajuda"
            className="block text-caption text-fg-2"
          >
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

/** A run in the admin worker, from what the page came with: asked again
 * every `every` ms while it goes on, and not with the page hidden or left.
 * `settled`: a run this page watched has ended. The page asks only while a
 * run goes on, so an answer with no run going on is its end. */
function useRun<T>(
  key: string,
  initialData: T,
  queryFn: () => Promise<T>,
  runs: (now: T) => boolean,
  every: number,
) {
  const { data = initialData, isFetchedAfterMount } = useQuery({
    queryKey: ['operacoes', key],
    queryFn: () => queryFn().catch(readFailed),
    initialData,
    refetchInterval: ({ state }) =>
      state.data !== undefined && runs(state.data) && every,
    // The page brings the state itself: nothing else asks, or stays.
    staleTime: 'static',
    gcTime: 0,
  })
  return { data, settled: isFetchedAfterMount && !runs(data) }
}

/** `evaluate` with its live progress: while a run goes on, the panel asks
 * `read` again every `POLL_MS`; it stops when the run ends. Without
 * JavaScript, "Atualizar" reloads the page. `started`: the page came back
 * from Avaliar, and the progress takes the focus; when a run the page
 * watched ends, the verdict (or why it stopped) takes it. */
function EvaluationSection({
  initial,
  read,
  started = false,
}: {
  initial: EvaluationPanel
  read: () => Promise<EvaluationPanel>
  started?: boolean
}) {
  const { data: panel, settled } = useRun(
    `avaliar-${jobKey(initial.job)}`,
    initial,
    read,
    ({ job }) => job.state === 'running',
    POLL_MS,
  )
  const running = panel.job.state === 'running'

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
        <p className="text-body-m text-fg-2">
          {OPERATIONS_NOTIFICATIONS_COPY.never}
        </p>
      ) : run.finished_at === null ? (
        <Alert>
          {OPERATIONS_NOTIFICATIONS_COPY.unfinished(run.started_at)}
        </Alert>
      ) : (
        <div className="flex flex-col gap-1">
          <p className="text-caption text-fg-2">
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
    <ul className="flex list-disc flex-col gap-1 pl-3.5 text-caption">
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
          <pre className="text-caption break-words whitespace-pre-wrap">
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
          : 'text-caption text-fg-2 tabular-nums'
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
        <p className="text-caption text-fg-2">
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
    <dl className="grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-1.5 text-caption tabular-nums">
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
      className="max-h-[60vh] overflow-auto rounded-md border border-line"
    >
      <table className="w-max min-w-full text-left text-caption tabular-nums">
        <thead className="sticky top-0 bg-sunken font-bold">
          <tr>
            {[
              OPERATIONS_REPLAY_COPY.session,
              OPERATIONS_REPLAY_COPY.refused,
              OPERATIONS_REPLAY_COPY.votes,
              OPERATIONS_REPLAY_COPY.old,
            ].map((name) => (
              <th key={name} scope="col" className="px-2.5 py-1.5">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {replay.sessions.map((s) => (
            <tr key={s.session} className="border-t border-line">
              <th scope="row" className="px-2.5 py-1.5 font-normal">
                <code className="font-mono">{s.session}</code>
              </th>
              <td className="px-2.5 py-1.5">{s.refusedTop5}</td>
              <td className="px-2.5 py-1.5">
                {OPERATIONS_REPLAY_COPY.votesOf(s.meanVotesTop5)}
              </td>
              <td className="px-2.5 py-1.5">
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
      className="flex flex-col gap-2 rounded-md bg-sunken p-3"
    >
      <p className="font-semibold">{OPERATIONS_REPLAY_COPY.running}</p>
      <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-fg-2">
        <p>{OPERATIONS_REPLAY_COPY.startedBy(job.by, job.startedAt)}</p>
        <AppLink
          href="/operacoes#repetir"
          className="inline-flex min-h-control items-center text-fg underline underline-offset-3"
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
        <p className="text-body-m text-fg-2">{OPERATIONS_REPLAY_COPY.none}</p>
      ) : (
        <Sessions replay={replay} />
      )}
    </>
  )
}

const replayKey = (job: ReplayJob) =>
  `repetir-${job.state === 'idle' ? 'idle' : job.startedAt}`

/** The replay of the Sessions (#553), which runs in the admin worker
 * (#1032): a button that starts it (it writes nothing), the run while it
 * goes (the page asks again on its own) and, after, the averages and each Session. */
function ReplaySection({
  initial,
  read,
}: {
  initial: ReplayJob
  read: () => Promise<ReplayJob>
}) {
  const { data: job } = useRun(
    replayKey(initial),
    initial,
    read,
    ({ state }) => state === 'running',
    OPERATIONS_REPLAY_POLL_MS,
  )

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
          <p className="text-caption text-fg-2">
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
    refusal &&
    refusal in OPERATIONS.refusals &&
    (refusal !== 'sem-pasta' || page.evaluation.folder !== 'unset')
  const failing = (page.push?.failures ?? 0) > 0
  const push = <PushSection status={page.push} retried={notice === 'enviado'} />
  return (
    <Screen title={OPERATIONS.title} back={SETTINGS_BACK} wide>
      {showRefusal && (
        <Alert>{OPERATIONS.refusals[refusal as PageRefusal]}</Alert>
      )}
      {failing && push}
      <div
        className={`grid grid-cols-1 gap-section ${failing ? '' : 'min-[900px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] min-[900px]:items-start'}`}
      >
        <ConsultSection
          answer={page.consult}
          schema={page.schema}
          quiet={failing}
        />
        <div className="flex flex-col gap-section min-[900px]:sticky min-[900px]:top-3.5">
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
        key={replayKey(page.replay)}
        initial={page.replay}
        read={readReplay}
      />
      {children}
    </Screen>
  )
}

type FeedbackScreenProps = {
  session: string
  page: FeedbackPage | 'unknown' | null
  /** No open Session by that id, but a told one: what they saw (#272),
   * and whether the Dono looking was there to correct it (#344). */
  told?: { title: string | null; outside?: true; mine: boolean }
  /** The form corrects a told Session, filled with what was told (#344). */
  correcting?: boolean
  editAttendees?: boolean
  /** "Não vimos nada" comes marked: what the corrected Session told. */
  nothing?: boolean
  refusal?: FeedbackRefusal
  film?: string
  /** The episode told, in a correction of a Sessão of séries (#523). */
  upTo?: string
  draft?: FeedbackDraft | null
}

/** `feedbackPath(<sessao>)`: the form that records the Session's Feedback and
 * closes it, and the satisfaction of its Presentes now, posted to
 * `/feedback/<sessao>/enviar`. `page` is `'unknown'` when no open Session
 * has that id, null when the engine cannot run on this server. `film` and
 * `draft` are what a correction starts with: the film told, and each
 * Presente's reaction and comment. */
export function FeedbackScreen({
  session,
  page,
  refusal,
  film,
  upTo,
  draft = null,
  told,
  correcting = false,
  editAttendees = false,
  nothing = false,
}: FeedbackScreenProps) {
  return (
    <SessionFrame wide back={FEEDBACK.back} backTo={sessionPath(session)}>
      {page === null ? (
        <Alert>{FEEDBACK.unavailable}</Alert>
      ) : page === 'unknown' ? (
        <NotOpen session={session} told={told} />
      ) : (
        <div className="flex flex-col gap-section">
          <Heading page={page} correcting={correcting} />
          <FeedbackForm
            key={`${session} ${film ?? ''}`}
            session={session}
            page={page}
            film={film}
            upTo={upTo}
            draft={draft}
            refusal={refusal}
            correcting={correcting}
            editAttendees={editAttendees}
            nothing={nothing}
          />
        </div>
      )}
    </SessionFrame>
  )
}

/** No open Session to tell (#272): told already, with what they saw and
 * the way to it, or none by that id. */
function NotOpen({
  session,
  told,
}: {
  session: string
  told?: { title: string | null; outside?: true; mine: boolean }
}) {
  const { form } = FEEDBACK
  return (
    <section className="flex flex-col gap-3">
      <h1 className={PAGE_TITLE}>
        {told
          ? told.outside
            ? form.toldOutside
            : form.told(told.title)
          : form.unknown}
      </h1>
      {!told && <p className="text-fg-2">{form.unknownLead}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <AppLink
          href={told ? sessionPath(session) : '/sessoes'}
          className={buttonVariants({ variant: 'option' })}
        >
          {told ? form.toSession : form.toList}
        </AppLink>
        {told?.mine && (
          <AppLink
            href={`${feedbackPath(session)}?corrigir=sim`}
            className={buttonVariants({ variant: 'link' })}
          >
            {form.correct}
          </AppLink>
        )}
      </div>
    </section>
  )
}

/** The page's head: the title, then who was there and when. What the Dono
 * asked is on the Sessão, so the posters start higher (#2958). */
function Heading({
  page,
  correcting,
}: {
  page: FeedbackPage
  correcting: boolean
}) {
  const { form } = FEEDBACK
  return (
    <div className="flex flex-col gap-group">
      <h1 className={PAGE_TITLE}>
        {correcting ? form.correctTitle : form.title}
      </h1>
      <div className="flex items-center gap-3">
        <Avatars
          people={page.attendees.map((a) => ({ slug: a.person, name: a.name }))}
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-caption text-fg-2">
            <SessionDate date={page.date} />
          </span>
          {/* The Dono who looks is "Você", as the Cartaz says her (#1358). */}
          <span className="text-title-s">
            {names(
              page.attendees.map((a) => ({
                name: a.owner ? form.you : a.name,
              })),
            )}
          </span>
        </span>
      </div>
    </div>
  )
}

type FeedbackFormProps = {
  session: string
  page: FeedbackPage
  film?: string
  upTo?: string
  draft: FeedbackDraft | null
  refusal?: FeedbackRefusal
  correcting: boolean
  editAttendees: boolean
  nothing: boolean
}

// A rating already given in Como foi is shown as text. Keep it with the form's state while the reactions fieldset is
// enabled.
function ownRatings(page: FeedbackPage, draft: FeedbackDraft | null) {
  const theirOwn = new Set(page.theirOwn ?? [])
  const values: Record<string, string> = {}
  for (const { person } of page.attendees) {
    const value = draft?.[person]?.reaction ?? ''
    if (theirOwn.has(person) && keptRating(value) !== null)
      values[`reacao.${person}`] = value
  }
  return values
}

/** From 900px the film chosen stands beside what is told of it (#2982). */
const BESIDE_FILM =
  'min-[900px]:grid min-[900px]:grid-cols-[14rem_minmax(0,1fr)] min-[900px]:items-start min-[900px]:gap-x-12'

function FeedbackForm(props: FeedbackFormProps) {
  const { session, page, film, draft, refusal, correcting } = props
  const pick = useFilmPick(firstChoice(page, film, props.nothing))
  const { choice } = pick
  // The stars and the button wait for what they watched.
  const ready = choice !== undefined && !pick.picking
  const { refused, alert, onAnswer } = useRefusalInPlace(
    refusal,
    refusalOn(isFeedbackRefusal, feedbackPath(session)),
  )
  const { onSubmit, busy, failed } = useMutationSubmit(onAnswer)
  return (
    <MutationForm
      submit={feedbackActionSubmit}
      values={{
        ...(choice !== NOTHING && ownRatings(page, draft)),
        corrigir: correcting ? 'sim' : undefined,
        presentes: props.editAttendees
          ? page.attendees.map((a) => a.person)
          : undefined,
      }}
      action={`/feedback/${encodeURIComponent(session)}/enviar`}
      aria-label={FEEDBACK.form.label}
      className="flex flex-col gap-section"
      // Nothing chosen, nothing to record (#1358): Enter waits too, in the
      // Catálogo search as well.
      onSubmit={(event) => {
        if (ready) onSubmit(event)
        else event.preventDefault()
      }}
    >
      <button type="submit" hidden>
        {FEEDBACK.form.submit}
      </button>
      {refused && !(pick.touched && FILM_REFUSALS.has(refused)) && (
        <div ref={alert}>
          <Alert>{refusalText(page, refused)}</Alert>
        </div>
      )}
      <PostFailed failed={failed} />
      <div className={cx('flex flex-col gap-section', ready && BESIDE_FILM)}>
        <FilmChoice page={page} pick={pick} />
        <FilmTold {...props} pick={pick} ready={ready} busy={busy !== null} />
      </div>
    </MutationForm>
  )
}

/** What is told of the film chosen: the episode, the stars, the way out and
 * each one's link. Nothing until there is one. */
function FilmTold({
  page,
  upTo,
  draft,
  correcting,
  pick: { choice, found },
  ready,
  busy,
}: FeedbackFormProps & {
  pick: ReturnType<typeof useFilmPick>
  ready: boolean
  busy: boolean
}) {
  const watched = ready && choice !== NOTHING
  return (
    <div className="flex min-w-0 flex-col gap-section">
      {ready && <EpisodeChoice page={page} show={choice} upTo={upTo} />}
      <Reactions page={page} draft={draft} shown={watched} />
      {ready && (
        <>
          <SendButton
            busy={busy}
            correcting={correcting}
            drops={droppedNotes(page, draft, choice, found)}
          />
          {/* In a correction too, for whoever has no reaction yet (#936). */}
          {watched && !!page.quickLinks?.length && (
            <QuickLinks links={page.quickLinks} />
          )}
          {page.attendees.length > 1 && <Satisfaction page={page} />}
        </>
      )}
    </div>
  )
}

/** The reactions once a film is chosen; none for "não vimos nada". Hidden,
 * they keep what was given: Trocar takes nothing away. */
function Reactions({
  page,
  draft,
  shown,
}: {
  page: FeedbackPage
  draft: FeedbackDraft | null
  shown: boolean
}) {
  const { form } = FEEDBACK
  const alone = page.attendees.length === 1
  const theirOwn = new Set(page.theirOwn)
  return (
    <fieldset disabled={!shown} hidden={!shown} className="min-w-0">
      <PlainSection
        id="reacoes"
        title={form.reactions(alone)}
        lead={
          page.kind === 'show'
            ? FEEDBACK.show.reactionsLead
            : form.reactionsLead
        }
      >
        <div className="flex flex-col">
          {page.attendees.map((attendee) => (
            <Reaction
              key={attendee.person}
              attendee={attendee}
              group={page.attendees.map((a) => a.person)}
              kept={draft?.[attendee.person]}
              own={theirOwn.has(attendee.person)}
            />
          ))}
        </div>
      </PlainSection>
    </fieldset>
  )
}

/** A part of the screen on the page's own ground: its title and what it
 * holds (#2958). */
function PlainSection({
  id,
  title,
  lead,
  children,
}: {
  id: string
  title: string
  lead?: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-group">
      <div className="flex flex-col gap-1.5">
        <h2 id={id} className="text-title-m">
          {title}
        </h2>
        {lead && <p className="text-body-m text-fg-2">{lead}</p>}
      </div>
      {children}
    </section>
  )
}

type SendButtonProps = {
  busy: boolean
  correcting: boolean
  /** The Como foi Notas recording this choice drops (#1452). */
  drops: readonly string[]
}

/** Over a Feedback only Como foi wrote (#1074), with another film or
 * "não vimos nada" chosen, only the form counts: each Presente's own Nota
 * there goes, said before it does (#1452). */
function droppedNotes(
  page: FeedbackPage,
  draft: FeedbackDraft | null,
  choice: string | undefined,
  found: string | undefined,
): string[] {
  const { form } = FEEDBACK
  const film = page.partialFilm
  if (film === undefined || choice === undefined || choice === film) return []
  const shelf = shelfOf(page)
  const title = (id: string) => shelf.find((item) => item.id === id)?.title
  const chosen =
    choice === NOTHING
      ? `“${form.nothing(page.attendees.length === 1)}”`
      : (title(choice) ?? found ?? form.anotherFilm)
  const theirOwn = new Set(page.theirOwn)
  return page.attendees.flatMap((attendee) => {
    const rating = theirOwn.has(attendee.person)
      ? keptRating(draft?.[attendee.person]?.reaction ?? '')
      : null
    if (rating === null) return []
    const name = attendee.owner ? form.you : attendee.name
    return [form.dropsTheirOwn(name, rating, title(film) ?? null, chosen)]
  })
}

/** The Notas a choice drops, as a notice: above the bar's button and
 * again in the question before recording (#1452). */
function DropsNotice({ drops }: { drops: readonly string[] }) {
  if (drops.length === 0) return null
  return (
    <Notice as="div">
      {drops.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </Notice>
  )
}

/** The way out, after the stars and in the page (#2958): it records, or
 * records the correction (#344). It only asks first (#936), since recording
 * closes the Session, in the design system's sheet (`ds/sheet`, #1423). */
function SendButton({ busy, correcting, drops }: SendButtonProps) {
  const { form } = FEEDBACK
  const label = correcting ? form.correctSubmit : form.submit
  const [asking, setAsking] = useState(false)
  return (
    <>
      <div className="flex flex-col gap-group">
        <DropsNotice drops={drops} />
        <Button
          type="button"
          size="lg"
          disabled={busy}
          className="w-full min-[600px]:w-auto min-[600px]:self-start"
          onClick={() => setAsking(true)}
        >
          <BusyLabel busy={busy} label={label} pending={form.submitting} />
        </Button>
      </div>
      <Sheet
        open={asking}
        onClose={() => setAsking(false)}
        title={correcting ? form.confirmCorrect : form.confirm}
        description={correcting ? form.confirmCorrectLead : form.confirmLead}
        footer={
          <ConfirmButtons
            correcting={correcting}
            close={() => setAsking(false)}
          />
        }
      >
        <DropsNotice drops={drops} />
      </Sheet>
    </>
  )
}

/** Back, or send: both close the sheet. */
function ConfirmButtons({
  correcting,
  close,
}: {
  correcting: boolean
  close: () => void
}) {
  const { form } = FEEDBACK
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <SessionButton type="button" variant="option" onClick={close}>
        {form.confirmBack}
      </SessionButton>
      <SessionButton type="submit" variant="primary" onClick={close}>
        {correcting ? form.confirmCorrectSubmit : form.confirmSubmit}
      </SessionButton>
    </div>
  )
}

/** What starts chosen: "não vimos nada" when the corrected Session told it
 * (#344), the film told, or with none, the Hoje é este (#398), else none
 * (#936). */
const firstChoice = (
  page: FeedbackPage,
  film: string | undefined,
  nothing: boolean,
) => (nothing ? NOTHING : (film ?? tonightFilm(page)))

/** The film a Dono confirmed for tonight (Hoje é este, #398), if the
 * shelf showed it. Nothing else is guessed (#936): the stars of a film
 * the Dono Trocou made it the guess, and a wrong film was easy to record. */
function tonightFilm(page: FeedbackPage): string | undefined {
  return shelfOf(page).some((item) => item.id === page.tonight)
    ? page.tonight
    : undefined
}

/** A refusal as the page says it: of a show in a Sessão of séries
 * (#523). */
function refusalText(page: FeedbackPage, refused: FeedbackRefusal) {
  const show: Partial<Record<FeedbackRefusal, string>> = FEEDBACK.show.refusals
  return (page.kind === 'show' && show[refused]) || FEEDBACK.refusals[refused]
}

/** In a Sessão of séries, the episode they stopped at, for the show
 * chosen (#523): its episodes from the one the night starts at, that one
 * first marked, or the one told. */
function EpisodeChoice({
  page,
  show,
  upTo,
}: {
  page: FeedbackPage
  show: string | undefined
  upTo: string | undefined
}) {
  const episodes = show === undefined ? undefined : page.shows?.[show]
  if (show === undefined || episodes === undefined) return null
  const alone = page.attendees.length === 1
  const from = Math.max(
    0,
    episodes.episodes.findIndex((e) => e.episode === episodes.start),
  )
  const options = episodes.episodes.slice(from).map((e) => ({
    value: e.episode,
    label: FEEDBACK.show.episodeOption(e.code, e.title),
  }))
  if (options.length === 0) return null
  const told = options.some((o) => o.value === upTo) ? upTo : undefined
  return (
    <PlainSection
      id="episodio"
      title={FEEDBACK.show.episode(alone)}
      lead={FEEDBACK.show.episodeLead(alone)}
    >
      <SelectField
        key={show}
        name={`episodio.${show}`}
        label={FEEDBACK.show.episodeLabel}
        options={options}
        defaultValue={told ?? episodes.start ?? undefined}
      />
    </PlainSection>
  )
}

/** The refusals a film's choice answers. */
const FILM_REFUSALS: ReadonlySet<FeedbackRefusal> = new Set<FeedbackRefusal>([
  'filme',
  'nada',
])

/** The Nota a kept reaction holds, `nota:N`; none for the others. */
const keptRating = (value: string) => {
  const match = /^nota:(\d+)$/.exec(value)
  return match ? Number(match[1]) : null
}

/** One Presente's reaction (#272): her avatar in the Session's colour and
 * her name ("Você" for the Dono who looks, #346), the stars, then "sem nota" and, for the others, the Relato
 * (gostou, neutro, não gostou) inside "não sei a nota", which the Dono
 * does not give about herself; then "comentar". Every row has the same parts in the
 * same place. Filled with what the Catálogo search `kept`. */
function Reaction({
  attendee,
  group,
  kept,
  own,
}: {
  attendee: FeedbackAttendee
  /** The Presentes' slugs, for her colour among them. */
  group: readonly string[]
  kept?: FeedbackDraft[string]
  /** She gave it herself on Como foi (#1074): said as hers, with no
   * scale to change it; it posts as it is, and the engine keeps hers. */
  own: boolean
}) {
  const { form } = FEEDBACK
  const name = `reacao.${attendee.person}`
  const value = kept?.reaction ?? ''
  const hers = own ? keptRating(value) : null
  return (
    <fieldset className="group/reaction flex min-w-0 flex-col border-line py-3 first:pt-0 last:pb-0 not-first:border-t">
      <legend className="float-left w-full">
        <span className="flex items-center gap-2 text-title-s">
          <PersonAvatar
            person={{ slug: attendee.person, name: attendee.name }}
            people={group}
          />
          {attendee.owner ? form.you : attendee.name}
        </span>
      </legend>
      {hers === null ? (
        <ReactionStars attendee={attendee} name={name} value={value} />
      ) : (
        <p className="clear-left pt-2 text-body-m text-fg">
          {form.theirOwn(attendee.owner ? form.you : attendee.name, hers)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-2">
        {hers === null && (
          <ReactionPills attendee={attendee} name={name} value={value} />
        )}
        <ReactionComment attendee={attendee} comment={kept?.comment} />
      </div>
    </fieldset>
  )
}

/** The stars of a reaction the Dono gives. */
function ReactionStars({
  attendee,
  name,
  value,
}: {
  attendee: FeedbackAttendee
  name: string
  value: string
}) {
  const { form } = FEEDBACK
  return (
    <div className="clear-left pt-2">
      {/* "sem nota" is a pill below, on the same field. */}
      <StarScale
        name={name}
        formValue={(n) => `nota:${n}`}
        defaultValue={keptRating(value)}
        label={
          attendee.owner ? form.ownRatingLabel : form.ratingLabel(attendee.name)
        }
        showLabel={false}
      />
    </div>
  )
}

/** The same pill as `Option`, so what goes with the stars has one shape. */
const FOLD_PILL =
  'flex min-h-control w-fit cursor-pointer list-none items-center rounded-full border-(length:--border-width-stroke) border-line-strong bg-raised px-5.5 text-control-s text-fg select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden'

/** Under the stars, one line of what she may want and most nights does not:
 * the Relato of another Presente (gostou, neutro, não gostou, #272) in "não
 * sei a nota" (#1074), open when it was kept, and "sem nota" once there is
 * something to take off. A fold that opens takes the whole line. */
function ReactionPills({
  attendee,
  name,
  value,
}: {
  attendee: FeedbackAttendee
  name: string
  value: string
}) {
  const { form } = FEEDBACK
  return (
    <>
      {!attendee.owner && (
        <details open={value.startsWith('relato:')} className="open:basis-full">
          <summary className={FOLD_PILL}>{form.noRatingKnown}</summary>
          <div className="flex flex-wrap gap-2 pt-2">
            {Object.entries(REPORT_CHOICES).map(([report, label]) => (
              <Option
                key={report}
                type="radio"
                name={name}
                value={`relato:${report}`}
                defaultChecked={value === `relato:${report}`}
              >
                {label}
              </Option>
            ))}
          </div>
        </details>
      )}
      <div className="order-last group-has-[input[value='']:checked]/reaction:hidden">
        <Option type="radio" name={name} value="" defaultChecked={value === ''}>
          {attendee.owner ? form.noRating : form.none}
        </Option>
      </div>
    </>
  )
}

/** "comentar", open when a comment was kept; "Seu comentário" for the Dono
 * who looks (#346). */
function ReactionComment({
  attendee,
  comment,
}: {
  attendee: FeedbackAttendee
  comment?: string | undefined
}) {
  const { form } = FEEDBACK
  return (
    <details open={Boolean(comment)} className="open:basis-full">
      <summary className={FOLD_PILL}>{form.openComment}</summary>
      <div className="pt-2">
        <ActionTextField
          name={`comentario.${attendee.person}`}
          label={
            attendee.owner
              ? form.ownComment
              : `${form.comment}: ${attendee.name}`
          }
          defaultValue={comment}
        />
      </div>
    </details>
  )
}

function Satisfaction({ page }: { page: FeedbackPage }) {
  const { satisfaction } = FEEDBACK
  return (
    <PlainSection
      id="satisfacao"
      title={satisfaction.title}
      lead={satisfaction.lead}
    >
      <Items empty={satisfaction.empty}>
        {page.satisfaction.flatMap((c) =>
          c.line === null || c.satisfaction === null
            ? []
            : [
                <Item key={c.person}>
                  {/* Small, under the block's own lead (#272). */}
                  <span className="text-caption text-fg">
                    <EvidenceText text={c.line} />
                  </span>
                </Item>,
              ],
        )}
      </Items>
    </PlainSection>
  )
}

/** The Como foi link of each other Presente (#581), after the stars: copied and sent, it
 * gives her Nota in one tap, without push and without an account. */
function QuickLinks({ links }: { links: ReadonlyArray<QuickLink> }) {
  const { share } = QUICK_REACTION
  return (
    <PlainSection id="como-foi" title={share.title} lead={share.lead}>
      <ul className="flex flex-col gap-2.5">
        {links.map(({ person, name, url }) => (
          <li key={person} className="flex flex-wrap items-center gap-2">
            <CopyAddress
              url={url}
              label={share.copy(name)}
              pasted={share.pasted(name)}
            />
          </li>
        ))}
      </ul>
    </PlainSection>
  )
}

type QuickReactionProps = {
  view: QuickReactionView
  /** Where the tap posts. */
  action: string
  chave: string
  /** The page again with the buttons: "Mudar". */
  change: string
  /** Mudar was tapped: the buttons, even with her Nota. */
  changing?: boolean
  /** She tapped "Não vi" (nothing was written). */
  notSeen?: boolean
  failed?: boolean
}

/** The page without a film to rate: the link expired, or the film is not
 * known yet. */
function Unavailable({
  view,
}: {
  view: Exclude<QuickReactionView, { state: 'film' }>
}) {
  if (view.state === 'expired')
    return (
      <Message title={QUICK_REACTION.expired} lead={QUICK_REACTION.expiredLead}>
        <AppLink
          href="/"
          className={buttonVariants({
            variant: 'option',
            className: 'self-start',
          })}
        >
          {QUICK_REACTION.expiredHome}
        </AppLink>
      </Message>
    )
  return view.tell === null ? (
    <Message title={QUICK_REACTION.noFilm} lead={QUICK_REACTION.noFilmLead}>
      {view.link && (
        <AppLink
          href={view.link}
          className={buttonVariants({
            variant: 'option',
            className: 'self-start',
          })}
        >
          {QUICK_REACTION.toLink}
        </AppLink>
      )}
    </Message>
  ) : (
    <Message title={QUICK_REACTION.tell} lead={QUICK_REACTION.tellLead}>
      <AppLink
        href={view.tell}
        className={buttonVariants({ className: 'self-start' })}
      >
        {QUICK_REACTION.tellLink}
      </AppLink>
    </Message>
  )
}

/** Como foi's "Este link expirou", for its Trazer gosto page too (#1356). */
export function QuickReactionExpired() {
  return <Unavailable view={{ state: 'expired' }} />
}

/** The Como foi page (#581): the film's cover and "Como foi <filme>,
 * <nome>?", the stars, and "Não vi"; once
 * she answered, "Anotado: 4 de 5 estrelas" with Mudar and, for a Dono, the way to
 * the Session; for a guest, open Session or counted, Traga o seu gosto
 * (#1295, #1356). A refused key says the link expired, with the way to the
 * home (#1239); without a film yet, a
 * Dono goes to Contar como foi and anyone else waits, with the way back to
 * the Link da Sessão (#939). */
export function QuickReaction({
  view,
  action,
  chave,
  change,
  changing = false,
  notSeen = false,
  failed = false,
}: QuickReactionProps) {
  if (view.state !== 'film') return <Unavailable view={view} />
  const { film, name, rating, session, taste } = view
  const done = changing
    ? null
    : rating !== null
      ? QUICK_REACTION.rated(rating)
      : notSeen
        ? QUICK_REACTION.notSeenDone
        : null
  return (
    <div className="flex flex-col gap-6 font-ui text-fg">
      <div className="mx-auto w-[120px]">
        <Poster src={film.poster} title={film.title} sizes="120px" priority />
      </div>
      <h1 className="text-center text-display font-stretch-condensed text-balance">
        {QUICK_REACTION.ask(film.title, name)}
      </h1>
      {done === null ? (
        <Buttons
          action={action}
          chave={chave}
          failed={failed}
          current={changing ? rating : null}
        />
      ) : (
        <div className="flex flex-col items-center gap-3">
          <p role="status" className="text-title-m">
            {done}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <AppLink
              href={change}
              className={buttonVariants({ variant: 'option' })}
            >
              {QUICK_REACTION.change}
            </AppLink>
            {session !== null && (
              <AppLink
                href={session}
                className={buttonVariants({ variant: 'link' })}
              >
                {QUICK_REACTION.session}
              </AppLink>
            )}
          </div>
        </div>
      )}
      {done !== null && taste !== null && (
        <GuestTasteInvite href={taste} lead={GUEST_IMPORT.afterRatingLead} />
      )}
    </div>
  )
}

/** The stars, each half posting its
 * Nota, then "Não vi"; on Mudar, her saved Nota is marked (#1074). */
function Buttons({
  action,
  chave,
  failed,
  current,
}: {
  action: string
  chave: string
  failed: boolean
  current: number | null
}) {
  return (
    <ValidatedForm
      submit={quickReactionSubmit}
      values={{ chave: chave }}
      action={action}
      className="flex flex-col items-center gap-4"
    >
      {(busy) => (
        <>
          {failed && (
            <QuickReactionAlert>{QUICK_REACTION.failed}</QuickReactionAlert>
          )}

          <p className="text-body-m text-fg-2">{QUICK_REACTION.lead}</p>
          {/* The digits' room on the left too: the stars stand centred. */}
          <div className="w-full max-w-94 pl-12">
            <StarScale
              submit="nota"
              value={current}
              disabled={busy}
              showLabel={false}
            />
          </div>
          <SessionButton
            type="submit"
            name="nota"
            value={NOT_SEEN}
            disabled={busy}
            variant="link"
          >
            {QUICK_REACTION.notSeen}
          </SessionButton>
        </>
      )}
    </ValidatedForm>
  )
}

function Message({
  title,
  lead,
  children,
}: {
  title: string
  lead: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 font-ui text-fg">
      <h1 className="text-display font-stretch-condensed text-balance">
        {title}
      </h1>
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">{lead}</p>
      {children}
    </div>
  )
}
