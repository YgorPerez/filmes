import { FLAG_REASON_LABELS } from '@filmes/finder/social-views'
import type { OperationsRefusal, OperationsNotice } from '#/content/operations'
import { shortDate, YOU_BACK } from './dates'
import { QUICK_REACTION } from './social-labels'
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
import { AppLink, BusyLabel } from './ds/button'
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
import { buttonClass, FIELD } from './ds/button-class'
import { ValidatedForm, useHydrated } from './post-form'
import {
  Alert,
  Section,
  Disclosure,
  Submit,
  PostFailed,
  Item,
  Items,
  SelectField,
  ActionTextField,
} from './person-parts'
import { MODERATION, targetLabel } from './account-labels'
import {
  operationsActionSubmit,
  feedbackActionSubmit,
  quickReactionSubmit,
} from '#/content/session-mutations'
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useId,
  type ComponentProps,
} from 'react'
import { FieldLabel } from './ds/chip'
import { InlineIcon, InlineIcon as Icon } from './ds/icons'
import { Screen } from './ds/page-head'
import { MutationForm } from '#/ui/post-form'
import {
  REPORT_CHOICES,
  isFeedbackRefusal,
  type FeedbackDraft,
  type FeedbackRefusal,
} from '#/content/session-request'
import { feedbackPath, sessionPath, NOT_SEEN } from '#/content/paths'
import type { SearchAnswer } from '#/platform/people'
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
  NightRequest,
  PriceSticker,
} from './session-frame'
import {
  useMutationSubmit,
  refusalOn,
  useRefusalInPlace,
} from './mutation-submit'
import { buttonVariants } from './session-actions'
import { Option } from './ds/option'
import { SessionFilmLookup } from './film-lookup'
import { RatingScale } from './rating-scale'
import { names, sessionLabel } from './billboard-lines'
import { FilmTitle } from './ds/film-cover'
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
  search?: SearchAnswer | null
  film?: string
  /** The episode told, in a correction of a Sessão of séries (#523). */
  upTo?: string
  draft?: FeedbackDraft | null
  note?: string
}

/** `feedbackPath(<sessao>)`: the form that records the Session's Feedback and
 * closes it, and the satisfaction of its Presentes now. A plain POST to
 * `/feedback/<sessao>/enviar`: it works before the JavaScript. `page` is
 * `'unknown'` when no open Session has that id, null when the engine cannot
 * run on this server. The Catálogo search (`search`) comes first: its
 * "Usar" comes back with `film` chosen, from the list or as "Outro filme".
 * `draft` holds the reactions and comments the search kept, in the note
 * `note`: the form comes back with them, and "Usar" keeps them. */
export function FeedbackScreen({
  session,
  page,
  refusal,
  search = null,
  film,
  upTo,
  draft = null,
  note,
  told,
  correcting = false,
  editAttendees = false,
  nothing = false,
}: FeedbackScreenProps) {
  const pick = pickHref({
    session,
    search,
    note,
    correcting,
    attendees:
      editAttendees && page && page !== 'unknown' ? page.attendees : [],
  })
  return (
    <SessionFrame back={FEEDBACK.back} backTo={sessionPath(session)}>
      {page === null ? (
        <Alert>{FEEDBACK.unavailable}</Alert>
      ) : page === 'unknown' ? (
        <NotOpen session={session} told={told} />
      ) : (
        <>
          <Heading page={page} correcting={correcting} />
          <FeedbackForm
            key={`${session} ${film ?? ''} ${search?.query ?? ''} ${note ?? ''}`}
            session={session}
            page={page}
            film={film}
            upTo={upTo}
            search={search}
            draft={draft}
            pick={pick}
            refusal={refusal}
            correcting={correcting}
            editAttendees={editAttendees}
            nothing={nothing}
          />
        </>
      )}
    </SessionFrame>
  )
}

/** Where "Usar" goes with a film: the form again, with the search, the
 * note, the correction and the Presentes edited kept. */
function pickHref({
  session,
  search,
  note,
  correcting,
  attendees,
}: {
  session: string
  search: SearchAnswer | null
  note: string | undefined
  correcting: boolean
  attendees: readonly FeedbackAttendee[]
}) {
  return (id: string) => {
    const params = new URLSearchParams({ filme: id })
    if (search) params.set('buscar', search.query)
    if (note) params.set('nota', note)
    if (correcting) params.set('corrigir', 'sim')
    for (const attendee of attendees)
      params.append('presentes', attendee.person)
    return `${feedbackPath(session)}?${params.toString()}`
  }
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
    <section className="flex flex-col gap-lg">
      <h1 className="text-display font-stretch-condensed">
        {told
          ? told.outside
            ? form.toldOutside
            : form.told(told.title)
          : form.unknown}
      </h1>
      {!told && <p className="text-fg-2">{form.unknownLead}</p>}
      <div className="flex flex-wrap items-center gap-lg">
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

/** The page's head: the title, then who was there and when, and what the
 * Dono asked in her words, on the yellow paper. */
function Heading({
  page,
  correcting,
}: {
  page: FeedbackPage
  correcting: boolean
}) {
  const { form } = FEEDBACK
  return (
    <div className="flex flex-col gap-lg">
      <h1 className="text-display font-stretch-condensed">
        {correcting ? form.correctTitle : form.title}
      </h1>
      {correcting && <p className="text-fg-2">{form.correctLead}</p>}
      <div className="flex items-center gap-lg">
        <Avatars
          people={page.attendees.map((a) => ({ slug: a.person, name: a.name }))}
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-caption text-fg-2">
            <SessionDate date={page.date} />
          </span>
          {/* The Dono who looks is "Você", as the Cartaz says her (#1358). */}
          <span className="text-title-m">
            {names(
              page.attendees.map((a) => ({
                name: a.owner ? form.you : a.name,
              })),
            )}
          </span>
        </span>
      </div>
      <NightRequest
        items={sessionLabel(page)}
        note={page.request}
        added={page.additions}
      />
    </div>
  )
}

type FeedbackFormProps = {
  session: string
  page: FeedbackPage
  film?: string
  upTo?: string
  search: SearchAnswer | null
  draft: FeedbackDraft | null
  pick: (id: string) => string
  refusal?: FeedbackRefusal
  correcting: boolean
  editAttendees: boolean
  nothing: boolean
}

/** The film chosen, from the page or the search, and whether it is one
 * off the shelf. */
function useChoice({
  page,
  film,
  search,
  nothing,
}: Pick<FeedbackFormProps, 'page' | 'film' | 'search' | 'nothing'>) {
  const listed = shelfOf(page).some((item) => item.id === film)
  const other = !listed && (film !== undefined || search !== null)
  const [choice, setChoice] = useState(() =>
    firstChoice(page, film, other, nothing),
  )
  // A refusal about the film goes once a film is chosen (#272).
  const [fixed, setFixed] = useState(false)
  const choose = (value: typeof choice) => {
    setChoice(value)
    setFixed(true)
  }
  return { other, choice, choose, fixed }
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

function FeedbackForm(props: FeedbackFormProps) {
  const { session, page, film, search, draft, pick, refusal, correcting } =
    props
  const { other, choice, choose, fixed } = useChoice(props)
  const { refused, alert, onAnswer } = useRefusalInPlace(
    refusal,
    refusalOn(isFeedbackRefusal, feedbackPath(session)),
  )
  const { onSubmit, busy, failed } = useMutationSubmit(onAnswer)
  return (
    <MutationForm
      submit={feedbackActionSubmit}
      values={{
        ...(choice !== 'nada' && ownRatings(page, draft)),
        corrigir: correcting ? 'sim' : undefined,
        presentes: props.editAttendees
          ? page.attendees.map((a) => a.person)
          : undefined,
      }}

      action={`/feedback/${encodeURIComponent(session)}/enviar`}
      aria-label={FEEDBACK.form.label}
      className="group/feedback flex flex-col gap-3xl"
      // Nothing marked, nothing to record (#1358): Enter waits too. The
      // Catálogo search lives under "Outro filme", a choice already.
      onSubmit={(event) => {
        if (choice === undefined) event.preventDefault()
        else onSubmit(event)
      }}
    >
      <button type="submit" name="tecla" value="enter" hidden>
        {FEEDBACK.form.submit}
      </button>
      {refused && !(fixed && FILM_REFUSALS.has(refused)) && (
        <div ref={alert}>
          <Alert>{refusalText(page, refused)}</Alert>
        </div>
      )}
      <PostFailed failed={failed} />
      <FilmChoice
        page={page}
        film={film}
        other={other}
        search={search}
        pick={pick}
        choice={choice}
        onChoose={choose}
      />
      <EpisodeChoice page={page} show={choice} upTo={props.upTo} />

      <Reactions page={page} draft={draft} none={choice === 'nada'} />

      {page.attendees.length > 1 && <Satisfaction page={page} />}
      {/* In a correction too, for whoever has no reaction yet (#936).
          Before the bar, which ends the page: a heading after it sat
          under the stuck bar (#1298). */}
      {page.quickLinks && page.quickLinks.length > 0 && (
        <QuickLinks links={page.quickLinks} />
      )}
      <SendBar
        busy={busy !== null}
        correcting={correcting}
        ready={choice !== undefined}
        alone={page.attendees.length === 1}
        drops={droppedNotes(page, draft, choice)}
      />
    </MutationForm>
  )
}

/** The reactions once a film is chosen, before the JavaScript too; none
 * for "não vimos nada". */
function Reactions({
  page,
  draft,
  none,
}: {
  page: FeedbackPage
  draft: FeedbackDraft | null
  none: boolean
}) {
  const { form } = FEEDBACK
  const alone = page.attendees.length === 1
  const theirOwn = new Set(page.theirOwn)
  return (
    <fieldset
      disabled={none}
      className="hidden min-w-0 group-has-[input[name=filme]:checked]/feedback:block group-has-[input[value=nada]:checked]/feedback:hidden"
    >
      <Section
        id="reacoes"
        title={form.reactions(alone)}
        lead={
          page.kind === 'show'
            ? FEEDBACK.show.reactionsLead(alone)
            : form.reactionsLead(alone)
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
      </Section>
    </fieldset>
  )
}

type SendBarProps = {
  busy: boolean
  correcting: boolean
  /** A film, another one or "não vimos nada" is marked (#1358). */
  ready: boolean
  alone: boolean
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
): string[] {
  const { form } = FEEDBACK
  const film = page.partialFilm
  if (film === undefined || choice === undefined || choice === film) return []
  const shelf = shelfOf(page)
  const title = (id: string) => shelf.find((item) => item.id === id)?.title
  const chosen =
    choice === 'nada'
      ? `“${form.nothing(page.attendees.length === 1)}”`
      : ((choice === 'outro' ? undefined : title(choice)) ?? form.anotherFilm)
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

/** The way out, a thumb away as the Cartaz's Enviar: it records, or
 * records the correction (#344). With the JavaScript, the bar's button
 * only asks first (#936): it sits where the thumb rests, and recording
 * closes the Session. The question is the design system's sheet
 * (`ds/sheet`, #1423), rising from the bottom as every other one, not a
 * card of its own in the middle. Before it, the button posts. While the
 * sheet is open the bar hides, so its velvet does not sit under the dialog's (The
 * One Velvet Rule, #1214). With nothing marked, the button stays off
 * and a line says why (#1358); before the JavaScript, the server's
 * refusal does. */
function SendBar({ busy, correcting, ready, alone, drops }: SendBarProps) {
  const { form } = FEEDBACK
  const live = useHydrated()
  const why = useId()
  const label = correcting ? form.correctSubmit : form.submit
  const [asking, setAsking] = useState(false)
  return (
    <>
      <div
        data-action-bar=""
        className={`sticky bottom-0 z-10 rounded-t-md border-x border-t border-line bg-raised px-lg pt-sm pb-bar-safe ${asking ? 'invisible' : ''}`}
      >
        {live && !ready && (
          <p id={why} className="pb-sm text-caption text-fg-2">
            {form.pickFirst(alone)}
          </p>
        )}
        {drops.length > 0 && (
          <div className="pb-sm">
            <DropsNotice drops={drops} />
          </div>
        )}
        {live ? (
          <button
            type="button"
            disabled={busy || !ready}
            aria-describedby={ready ? undefined : why}
            className={buttonVariants({
              variant: 'primary',
              className: 'w-full sm:w-auto',
            })}
            onClick={() => setAsking(true)}
          >
            <BusyLabel busy={busy} label={label} pending={form.submitting} />
          </button>
        ) : (
          <Submit
            variant="primary"
            disabled={busy}
            className="w-full sm:w-auto"
          >
            <BusyLabel busy={busy} label={label} pending={form.submitting} />
          </Submit>
        )}
      </div>
      {live && (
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
      )}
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
    <div className="flex flex-wrap justify-end gap-sm">
      <button
        type="button"
        className={buttonVariants({ variant: 'option' })}
        onClick={close}
      >
        {form.confirmBack}
      </button>
      <button
        type="submit"
        className={buttonVariants({ variant: 'primary' })}
        onClick={close}
      >
        {correcting ? form.confirmCorrectSubmit : form.confirmSubmit}
      </button>
    </div>
  )
}

/** The film radio marked first: "não vimos nada" when the corrected
 * Session told it (#344), a film of the list, `outro`, or with none asked,
 * the Hoje é este (#398), else none (#936). */
function firstChoice(
  page: FeedbackPage,
  film: string | undefined,
  other: boolean,
  nothing: boolean,
): string | undefined {
  if (nothing) return 'nada'
  if (shelfOf(page).some((item) => item.id === film)) return film
  return other ? 'outro' : tonightFilm(page)
}

/** Every film the Session showed: the current shelf, then the ones that
 * left it in a redo (#272). */
const shelfOf = (page: FeedbackPage) => [
  ...page.recommendation,
  ...page.earlier,
]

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
 * first marked, or the one told. Its field is the show's, so a show
 * chosen before the JavaScript posts only its own. */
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
    <Section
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
    </Section>
  )
}

/** The refusals a film's choice answers. */
const FILM_REFUSALS: ReadonlySet<FeedbackRefusal> = new Set<FeedbackRefusal>([
  'filme',
  'nada',
])

type FilmChoiceProps = {
  page: FeedbackPage
  film?: string
  other: boolean
  search: SearchAnswer | null
  pick: (id: string) => string
  choice?: string
  onChoose: (value: string) => void
}

/** The chosen film or a title to look up. `choice` is the radio marked.
 * With the JavaScript, "Usar" takes the film in place: its radio when the
 * list has it, else "Outro filme" with its id in the field; before it,
 * "Usar" is a link (`pick`). */
function FilmChoice({
  page,
  film,
  other,
  search,
  pick,
  choice,
  onChoose,
}: FilmChoiceProps) {
  const { form } = FEEDBACK
  const alone = page.attendees.length === 1
  const { title, setTitle, take } = useOtherFilm({
    page,
    film,
    other,
    search,
    onChoose,
  })
  const radio = (value: string) => ({
    type: 'radio' as const,
    shape: 'row' as const,
    name: 'filme',
    value,
    checked: choice === value,
    onChange: (checked: boolean) => {
      if (checked) onChoose(value)
    },
  })
  return (
    <Section id="filme" title={form.film(alone)}>
      {/* Named by the section's heading: one "O que vocês viram?" (#936). */}
      <fieldset
        aria-labelledby="filme"
        className="group/film flex min-w-0 flex-col gap-sm"
      >
        <ShelfOptions
          page={page}
          radio={radio}
          initialOpen={opensEarlier(page, choice)}
        />
        <Option {...radio('outro')}>
          {page.kind === 'show' ? FEEDBACK.show.other : form.other}
        </Option>
        <OtherFilm
          title={title}
          value={other ? (film ?? search?.query) : undefined}
          search={search}
          pick={pick}
          take={take}
          onType={() => setTitle(undefined)}
        />
        <Option {...radio('nada')}>{form.nothing(alone)}</Option>
      </fieldset>
    </Section>
  )
}

/** The title of the film the search field holds, until the Dono types
 * over it; a film picked off the shelf is chosen there. */
function useOtherFilm({
  page,
  film,
  other,
  search,
  onChoose,
}: {
  page: FeedbackPage
  film: string | undefined
  other: boolean
  search: SearchAnswer | null
  onChoose: (value: string) => void
}) {
  const selected =
    search && 'found' in search
      ? search.found.films.find((item) => item.id === film)
      : undefined
  const [title, setTitle] = useState(other ? selected?.title : undefined)
  const take = (picked: { id: string; label: string }) => {
    const inList = shelfOf(page).some((item) => item.id === picked.id)
    onChoose(inList ? picked.id : 'outro')
    setTitle(inList ? undefined : picked.label)
  }
  return { title, setTitle, take }
}

/** "Outro filme": the Catálogo search, under the title picked. */
function OtherFilm({
  title,
  value,
  search,
  pick,
  take,
  onType,
}: {
  title: string | undefined
  value: string | undefined
  search: SearchAnswer | null
  pick: (id: string) => string
  take: (picked: { id: string; label: string }) => void
  onType: () => void
}) {
  const live = useHydrated()
  return (
    <div className="hidden flex-col gap-sm rounded-md border border-line bg-sunken p-lg group-has-[input[value=outro]:checked]/film:flex">
      {title && <p className="font-semibold">{title}</p>}
      <SessionFilmLookup
        name="busca"
        label={FEEDBACK.form.search}
        value={value}
        answer={search}
        pick={pick}
        onPick={live ? take : undefined}
        fill
        onType={onType}
      />
    </div>
  )
}

/** The earlier versions' films start folded, unless the film marked is
 * one of them (#1036, #1452): open, a dozen of them sat under the stuck
 * bar, and the reactions came far below the list. */
const opensEarlier = (page: FeedbackPage, choice: string | undefined) =>
  page.earlier.some((item) => item.id === choice)

/** The films of the Cartaz, numbered, then the ones of earlier
 * versions, folded under their line unless `open` when the form
 * opened: marking one inside keeps the fold as it is, and the focus. */
function ShelfOptions({
  page,
  radio,
  initialOpen,
}: {
  page: FeedbackPage
  radio: (value: string) => Omit<ComponentProps<typeof Option>, 'children'>
  initialOpen: boolean
}) {
  const [startsOpen] = useState(() => initialOpen)
  const earlier = page.earlier.map((item) => (
    <Option key={item.id} {...radio(item.id)}>
      <span className="flex items-center gap-md">
        <FilmTitle title={item.title} titleClassName="text-title-s" />
        <Stars stars={page.stars[item.id]} />
      </span>
    </Option>
  ))
  return (
    <>
      {page.recommendation.map((item) => (
        <Option key={item.id} {...radio(item.id)}>
          <span className="flex items-center gap-md">
            <PriceSticker compact>{item.position}</PriceSticker>
            <FilmTitle title={item.title} titleClassName="text-title-s" />
            <Stars stars={page.stars[item.id]} />
          </span>
        </Option>
      ))}
      {page.earlier.length > 0 && (
        <details open={startsOpen} className="group/earlier flex flex-col">
          <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm text-caption font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
            {FEEDBACK.form.earlierFolded(page.earlier.length)}
            <Icon
              name="chevron"
              className="size-[18px] transition-[rotate] group-open/earlier:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="flex flex-col gap-sm pt-sm">{earlier}</div>
        </details>
      )}
    </>
  )
}

/** The stars the Cartaz gave a film, as a quiet note: "4 de 5 ★". */
function Stars({ stars }: { stars: number | undefined }) {
  if (!stars) return null
  return (
    <span className="shrink-0 text-caption font-normal text-fg-2">
      {FEEDBACK.form.stars(stars)}
    </span>
  )
}

/** The Nota a kept reaction holds, `nota:N`; none for the others. */
const keptRating = (value: string) => {
  const match = /^nota:(\d+)$/.exec(value)
  return match ? Number(match[1]) : null
}

/** One Presente's reaction (#272): her avatar in the Session's colour and
 * her name ("Você" for the Dono who looks, #346), the 1 to 10, then "sem nota" and, for the others, the Relato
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
    <fieldset className="flex min-w-0 flex-col border-line py-lg first:pt-0 not-first:border-t">
      <legend className="float-left w-full">
        <span className="flex items-center gap-sm text-title-s">
          <PersonAvatar
            person={{ slug: attendee.person, name: attendee.name }}
            people={group}
          />
          {attendee.owner ? form.you : attendee.name}
        </span>
      </legend>
      {hers === null ? (
        <ReactionChoice attendee={attendee} name={name} value={value} />
      ) : (
        <p className="clear-left pt-sm text-body text-fg">
          {form.theirOwn(attendee.owner ? form.you : attendee.name, hers)}
        </p>
      )}
      <ReactionComment attendee={attendee} comment={kept?.comment} />
    </fieldset>
  )
}

/** The 1 to 10 and the pills of a reaction the Dono gives. */
function ReactionChoice({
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
      <div className="clear-left pt-sm">
        {/* The one scale of a Nota (#923), with its anchors (#1215);
            "sem nota" is a pill below, on the same field. */}
        <RatingScale
          name={name}
          formValue={(n) => `nota:${n}`}
          defaultValue={keptRating(value)}
          label={
            attendee.owner
              ? form.ownRatingLabel
              : form.ratingLabel(attendee.name)
          }
          showLabel={false}
        />
      </div>
      <ReactionPills attendee={attendee} name={name} value={value} />
    </>
  )
}

/** "sem nota" and, for the others, the Relato (gostou, neutro, não
 * gostou, #272) folded in "não sei a nota", so each row shows one scale
 * (#1074); open when the kept reaction is a Relato. */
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
  const none = (
    <Option type="radio" name={name} value="" defaultChecked={value === ''}>
      {attendee.owner ? form.noRating : form.none}
    </Option>
  )
  // The links under the pills stack 44px apart, with no gap of their
  // own between "não sei a nota" and "comentar" (#1358).
  if (attendee.owner)
    return <div className="flex flex-wrap gap-sm pt-sm pb-xs">{none}</div>
  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap gap-sm pt-sm pb-xs">{none}</div>
      <details open={value.startsWith('relato:')} className="flex flex-col">
        <summary className="flex min-h-touch cursor-pointer list-none items-center text-caption font-semibold text-fg underline underline-offset-2 [&::-webkit-details-marker]:hidden">
          {form.noRatingKnown}
        </summary>
        <div className="flex flex-wrap gap-sm pb-sm">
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
    </div>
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
    <details open={Boolean(comment)} className="flex flex-col">
      <summary className="flex min-h-touch cursor-pointer list-none items-center text-caption font-semibold text-fg underline underline-offset-2 [&::-webkit-details-marker]:hidden">
        {form.openComment}
      </summary>
      <ActionTextField
        name={`comentario.${attendee.person}`}
        label={
          attendee.owner ? form.ownComment : `${form.comment}: ${attendee.name}`
        }
        defaultValue={comment}
      />
    </details>
  )
}

function Satisfaction({ page }: { page: FeedbackPage }) {
  const { satisfaction } = FEEDBACK
  return (
    <Section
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
                  <span className="text-caption text-fg">{c.line}</span>
                </Item>,
              ],
        )}
      </Items>
    </Section>
  )
}

/** The Como foi link of each other Presente (#581): copied and sent, it
 * gives her Nota in one tap, without push and without an account. */
function QuickLinks({ links }: { links: ReadonlyArray<QuickLink> }) {
  const { share } = QUICK_REACTION
  return (
    <Section id="como-foi" title={share.title} lead={share.lead}>
      <ul className="flex flex-col gap-md">
        {links.map(({ person, name, url }) => (
          <li key={person} className="flex flex-wrap items-center gap-sm">
            <CopyAddress
              url={url}
              label={share.copy(name)}
              pasted={share.pasted(name)}
            />
          </li>
        ))}
      </ul>
    </Section>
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
 * <nome>?", the ten Notas in two rows of five, anchored at both ends, and "Não vi"; once
 * she answered, "Anotado: 8 de 10" with Mudar and, for a Dono, the way to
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

/** The one Nota scale (`rating-draft.ts`, #1215), each cell posting its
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
          <div className="w-full max-w-[360px]">
            <RatingScale
              submit="nota"
              value={current}
              disabled={busy}
              showLabel={false}
            />
          </div>
          <button
            type="submit"
            name="nota"
            value={NOT_SEEN}
            disabled={busy}
            className={buttonVariants({ variant: 'link' })}
          >
            {QUICK_REACTION.notSeen}
          </button>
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
