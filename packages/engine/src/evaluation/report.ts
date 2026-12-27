import { compareTuple, pyRepr, pyFixed } from '../compat/text.ts'
import { createHash, randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import type {
  StrengthCalibration,
  Measures,
  PredictedRatingError,
} from './evaluate.ts'
import type { Satisfaction } from '../sessions/shortfall.ts'
import { MIN_PEOPLE, type SignalMeasure, type SignalResult } from './signals.ts'

// The YAML blocks of the evaluation report, laid out as PyYAML's `safe_dump(value, allow_unicode=True,
// sort_keys=True)` (block style, indentless sequences, keys in code point order, plain scalars folded at column
// 80). Only what the report holds: mappings, lists, text, numbers, booleans and null. A JavaScript number has no
// int/float type: integral numbers come out as ints.

export type ReportValue =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<ReportValue>
  | { readonly [key: string]: ReportValue }

const WIDTH = 80
const INDENT = 2

const NULL = /^(?:~|null|Null|NULL|)$/
const BOOL =
  /^(?:yes|Yes|YES|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$/
const INT =
  /^(?:[-+]?0b[0-1_]+|[-+]?0[0-7_]+|[-+]?(?:0|[1-9][0-9_]*)|[-+]?0x[0-9a-fA-F_]+|[-+]?[1-9][0-9_]*(?::[0-5]?[0-9])+)$/
const FLOAT =
  /^(?:[-+]?(?:[0-9][0-9_]*)\.[0-9_]*(?:[eE][-+][0-9]+)?|\.[0-9][0-9_]*(?:[eE][-+][0-9]+)?|[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/
const TIMESTAMP =
  /^(?:[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:[Tt]|[ \t]+)[0-9]{1,2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]*)?(?:[ \t]*(?:Z|[-+][0-9]{1,2}(?::[0-9]{2})?))?)$/

/** Whether a plain scalar would read back as something else, or cannot be
 * plain at all (PyYAML's resolver and `analyze_scalar`, for one line of
 * printable text). */
const needsQuotes = (text: string): boolean => {
  if (NULL.test(text) || BOOL.test(text) || INT.test(text) || FLOAT.test(text))
    return true
  if (TIMESTAMP.test(text) || text === '<<' || text === '=') return true
  if (/^[\s]|[\s]$/.test(text)) return true
  if (/^[#,[\]{}&*!|>'"%@`]/.test(text)) return true
  if (/^[-?:](?:\s|$)/.test(text)) return true
  if (/:(?:\s|$)| #/.test(text)) return true
  if (/^---|^\.\.\./.test(text)) return true
  return /[^\x20-\x7e\x85\xa0-\u{d7ff}\u{e000}-\u{fffd}\u{10000}-\u{10ffff}]/u.test(
    text,
  )
}

/** Writes a scalar from `column`, breaking at a single space past the
 * width (PyYAML's `write_plain` / `write_single_quoted` with `split`). */
const folded = (
  text: string,
  column: number,
  indent: number,
  split: boolean,
): string => {
  if (!split) return text
  let out = ''
  let col = column
  const words = text.split(' ')
  words.forEach((word, i) => {
    if (i > 0) {
      const single = word !== '' && words[i - 1] !== ''
      if (single && col > WIDTH) {
        out += `\n${' '.repeat(indent)}`
        col = indent
      } else {
        out += ' '
        col += 1
      }
    }
    out += word
    col += Array.from(word).length
  })
  return out
}

const scalar = (
  value: string | number | boolean | null,
  column: number,
  indent: number,
  split: boolean,
): string => {
  if (value === null) return 'null'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return '.nan'
    if (!Number.isFinite(value)) return value > 0 ? '.inf' : '-.inf'
    if (Number.isInteger(value)) return String(value)
    const repr = pyRepr(value).toLowerCase()
    return !repr.includes('.') && repr.includes('e')
      ? repr.replace('e', '.0e')
      : repr
  }
  // PyYAML folds a line break into a quoted block; no report has one.
  if (/[\n\r\x85\u2028\u2029]/.test(value))
    throw new RangeError('quebra de linha no YAML do relatório')
  if (!needsQuotes(value)) return folded(value, column, indent, split)
  return `'${folded(value.replaceAll("'", "''"), column + 1, indent, split)}'`
}

const isCollection = (
  value: ReportValue,
): value is
  | ReadonlyArray<ReportValue>
  | { readonly [key: string]: ReportValue } =>
  typeof value === 'object' && value !== null

const isEmpty = (value: ReportValue) =>
  isCollection(value) &&
  (Array.isArray(value) ? value.length === 0 : Object.keys(value).length === 0)

const emptyText = (value: ReportValue) => (Array.isArray(value) ? '[]' : '{}')

/** The lines of `value` as a block node whose first line starts at
 * `column` (after "key: " or "- ") and whose other lines start at
 * `indent`. */
const block = (value: ReportValue, indent: number, column: number): string => {
  if (!isCollection(value)) return scalar(value, column, indent + INDENT, true)
  if (isEmpty(value)) return emptyText(value)
  const lines: string[] = []
  if (Array.isArray(value)) {
    for (const item of value as ReadonlyArray<ReportValue>) {
      const at = indent + 2
      const prefix = `${' '.repeat(indent)}- `
      const text = isCollection(item)
        ? block(item, at, at).replace(/^ +/, '')
        : scalar(item, at, at, true)
      lines.push(prefix + text)
    }
  } else {
    const entries = Object.entries(value).sort(([a], [b]) =>
      compareTuple([a], [b]),
    )
    for (const [key, item] of entries) {
      // PyYAML writes a key it cannot keep simple (empty, or 128
      // characters or more) as `? key`; no report has one.
      if (key === '' || Array.from(key).length >= 128)
        throw new RangeError(
          `chave longa ou vazia no YAML do relatório: ${key.slice(0, 40)}`,
        )
      const head = `${' '.repeat(indent)}${scalar(key, indent, indent, false)}:`
      if (isCollection(item) && !isEmpty(item)) {
        const childIndent = Array.isArray(item) ? indent : indent + INDENT
        lines.push(`${head}\n${block(item, childIndent, childIndent)}`)
      } else {
        const text = isCollection(item)
          ? emptyText(item)
          : scalar(item, Array.from(head).length + 1, indent + INDENT, true)
        lines.push(`${head} ${text}`)
      }
    }
  }
  const out = lines.join('\n')
  // The first line is written where the caller already is.
  return column === indent ? out : out.slice(indent)
}

/** `yaml.safe_dump(value, allow_unicode=True, sort_keys=True)`. */
export const dumpYaml = (value: ReportValue): string => {
  if (!isCollection(value) || isEmpty(value)) {
    const text = isCollection(value)
      ? emptyText(value)
      : scalar(value, 0, 0, true)
    return isCollection(value) ? `${text}\n` : `${text}\n...\n`
  }
  return `${block(value, 0, 0)}\n`
}

// The data versions and the dated report of an evaluation (`avaliacao/relatorio.py`). The prose stays Portuguese;
// the YAML blocks hold the result's sections with the output's English keys (the Python report dumped its
// Portuguese dict).

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

const sha256 = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex')

/** `versoes`: the sha256 of each Catalog CSV (and of the MovieLens files),
 * by path inside the Catalog; with the dumps (no `filmes.csv`), the pinned
 * manifest too. */
export const dataVersions = (
  catalog: string,
  manifest: string,
): Readonly<Record<string, unknown>> => {
  const files = [
    ...(existsSync(catalog) && statSync(catalog).isDirectory()
      ? readdirSync(catalog).filter((name) => name.endsWith('.csv'))
      : []),
    ...['links.csv', 'ratings.csv', 'tags.csv'].map((name) => `ml-32m/${name}`),
  ]
  const out: Record<string, unknown> = {}
  for (const file of files.sort())
    if (isFile(join(catalog, file))) out[file] = sha256(join(catalog, file))
  if (!isFile(join(catalog, 'filmes.csv')) && isFile(manifest))
    out['manifest'] = JSON.parse(readFileSync(manifest, 'utf8')) as unknown
  return out
}

/** What the report shows, the output's fields. */
interface ReportContent {
  readonly date: string
  readonly offline: { readonly people: Measures; readonly movielens: Measures }
  readonly online: {
    readonly sessions: number
    readonly withFilm: number
    readonly rateTop5: number | null
    readonly meanReaction: number | null
    readonly satisfaction: Satisfaction
  }
  readonly priority: string
  readonly weights: ReportValue
  readonly versions: ReportValue
  readonly movielensSample: { readonly seed: number; readonly users: number }
  readonly grid?: { readonly combinations: number; readonly best: ReportValue }
  readonly signals?: {
    readonly movielens: ReadonlyArray<SignalResult>
    readonly people: ReadonlyArray<SignalResult>
  }
  readonly warnings: ReadonlyArray<string>
}

/** `_taxa`: `f"{valor:.1%}"`, or a dash. */
const rate = (value: number | null) =>
  value === null ? '—' : `${pyFixed(value * 100, 1)}%`

/** A similarity or a reaction, both from 0 to 1, or a dash. */
const fraction = (value: number | null) =>
  value === null ? '—' : pyFixed(value, 3)

const RISES = { true: 'sim', false: 'não', null: '—' } as const

/** One row of the calibration table. */
const calibrationRow = (name: string, c: StrengthCalibration) =>
  `| ${name} | ${(['weak', 'moderate', 'strong', 'none'] as const)
    .map((b) => `${rate(c[b].hitRate)} (${c[b].hits}/${c[b].heldOut})`)
    .join(' | ')} | ${RISES[`${c.rises}`]} |`

const yamlBlock = (value: ReportValue) => '```yaml\n' + dumpYaml(value) + '```'

/** The offline table, the calibration and the predicted rating. */
const offlineLines = (r: ReportContent): string[] => {
  const lines = [
    '## Offline',
    '',
    '| Amostra | Pessoas | Recall@50 | Cobertura no top 5 |',
    '| --- | ---: | ---: | ---: |',
  ]
  for (const [name, m] of [
    ['Pessoas', r.offline.people],
    ['MovieLens', r.offline.movielens],
  ] as const)
    lines.push(
      `| ${name} | ${m.people} | ${rate(m.recall50)} ` +
        `(${m.retrieved}/${m.heldOut4Plus}) | ${rate(m.coverageTop5)} ` +
        `(${m.withEvidence}/${m.filmsTop5}) |`,
    )
  lines.push(
    '',
    `Parecença média no top 5 (quanto menor, mais variada a lista): Pessoas ${fraction(r.offline.people.similarityTop5)}, MovieLens ${fraction(r.offline.movielens.similarityTop5)}.`,
    '',
    'O corte retém os 20% mais recentes do histórico de cada Pessoa e de cada usuário sorteado.',
    `A amostra do MovieLens usou a semente ${r.movielensSample.seed} e sorteou ${r.movielensSample.users} usuários.`,
    '',
    '## Calibração da Força',
    '',
    'Quanto das Notas retidas foi 4 ou mais, pela Força mais alta a favor do filme no dia do corte. Uma Força calibrada acerta mais que as mais fracas.',
    '',
    '| Quem | Fraca | Moderada | Forte | Nada a favor | Sobe? |',
    '| --- | ---: | ---: | ---: | ---: | :---: |',
    calibrationRow('Pessoas', r.offline.people.calibration.overall),
    calibrationRow('MovieLens', r.offline.movielens.calibration.overall),
    ...Object.entries(r.offline.people.calibration.people).map(([person, c]) =>
      calibrationRow(person, c),
    ),
    '',
    '## Nota prevista',
    '',
    ...(['people', 'movielens'] as const).map((sample) => {
      const { films, meanAbsoluteError, rawMeanAbsoluteError } =
        r.offline[sample].predictedRatingError
      const name = sample === 'people' ? 'Pessoas' : 'MovieLens'
      return meanAbsoluteError === null || rawMeanAbsoluteError === null
        ? `- Erro médio (${name}): ausente, nenhum filme retido tem Nota prevista.`
        : `- Erro médio (${name}): ${pyFixed(meanAbsoluteError, 2)} em ${films} filmes, de 1 a 10; sem a Calibração, ${pyFixed(rawMeanAbsoluteError, 2)}.`
    }),
    ...(['people', 'movielens'] as const).flatMap((sample) =>
      confidenceLine(
        sample === 'people' ? 'Pessoas' : 'MovieLens',
        r.offline[sample].predictedRatingError,
      ),
    ),
  )
  return lines
}

/** The confidence and the safe score (#1702), when some held-out film has
 * a Nota prevista. */
const confidenceLine = (
  name: string,
  { confidence }: PredictedRatingError,
): string[] => {
  if (confidence === undefined) return []
  const { mean, withinMargin, pairsInOrder } = confidence
  const percent = (x: number) => `${pyFixed(100 * x, 0)}%`
  const order =
    pairsInOrder.predicted === null || pairsInOrder.safe === null
      ? ''
      : ` Pares na ordem das Notas: ${percent(pairsInOrder.safe)} pela nota segura, ${percent(pairsInOrder.predicted)} pela prevista.`
  return [
    `- Confiança (${name}): ${percent(mean)} em média; ${percent(withinMargin)} das Notas ficaram na margem.${order}`,
  ]
}

const SIGNAL_MEASURES: Readonly<Record<SignalMeasure, string>> = {
  place: 'Lugar',
  recall50: 'Recall@50',
  coverageTop5: 'Cobertura no top 5',
  strengthOrder: 'Força na ordem',
  similarityTop5: 'Parecença no top 5',
}

const NOT_MEASURED = {
  few_people: 'não medido: fala das Notas retidas de poucas pessoas',
  own_word: 'não medido: é o que a Pessoa diz ou faz no app',
  request: 'não medido: só entra quando o pedido o traz',
  on_demand: 'não medido: vem de uma fonte sob demanda',
} as const

const signed = (value: number) =>
  `${value > 0 ? '+' : ''}${pyFixed(value * 100, 2)}`

const signalRow = (s: SignalResult): string => {
  const names = Object.keys(SIGNAL_MEASURES) as SignalMeasure[]
  if (s.status === 'not_measured')
    return `| ${s.signal} | — | ${names.map(() => '—').join(' | ')} | ${NOT_MEASURED[s.reason]} |`
  const worse = s.worse.map((name) => SIGNAL_MEASURES[name]).join(', ')
  const verdict =
    (s.status === 'gain' ? 'ganho' : 'sem ganho') +
    (worse ? ` (piora: ${worse})` : '')
  return `| ${s.signal} | ${s.people} | ${names
    .map((name) => {
      const { change, margin } = s.changes[name]
      return `${signed(change)} ± ${pyFixed(margin * 100, 2)}`
    })
    .join(' | ')} | ${verdict} |`
}

/** What each signal adds (#3822), a table by sample. */
const signalLines = (
  signals: NonNullable<ReportContent['signals']>,
): string[] => [
  '## Sinais',
  '',
  'Cada linha sai sozinha do motor; os sinais unidos por + saem juntos. O número é a medida com o que saiu menos a medida sem ele, em pontos de 0 a 100, com a margem de erro de 95%.',
  'O Lugar diz se os filmes retidos de nota 4 ou mais estão no topo da ordem dos filmes que ela não viu (NDCG). Na Parecença, menos é mais variado.',
  'Há ganho quando o Lugar melhora mais que a margem e nenhuma das outras medidas que decidem (Recall@50, cobertura no top 5, Força na ordem) piora mais que a dela. A Parecença aparece e não decide.',
  `Um sinal que fala das Notas retidas de menos de ${MIN_PEOPLE} pessoas fica como não medido. O erro da Nota prevista não lê os sinais e não muda.`,
  ...(['movielens', 'people'] as const).flatMap((sample) => [
    '',
    `### ${sample === 'people' ? 'Pessoas' : 'MovieLens'}`,
    '',
    `| Sinal | Pessoas | ${Object.values(SIGNAL_MEASURES).join(' | ')} | Resultado |`,
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
    ...signals[sample].map(signalRow),
  ]),
  '',
]

/** The online measures. */
const onlineLines = (r: ReportContent): string[] => {
  const online = r.online
  return [
    '## Online',
    '',
    `- Sessões com Feedback na janela: ${online.sessions}`,
    `- Sessões em que viram um filme: ${online.withFilm}`,
    `- Filme escolhido no top 5: ${rate(online.rateTop5)}`,
    `- Reação média: ${online.meanReaction !== null ? pyRepr(online.meanReaction) : '—'}`,
    `- Sessões em grupo com reações: ${online.satisfaction.groupSessions}`,
    `- Satisfação mínima: ${fraction(online.satisfaction.minimum)}`,
    `- Discordância: ${fraction(online.satisfaction.disagreement)}`,
    ...Object.entries(online.satisfaction.people).map(
      ([person, p]) =>
        `- Satisfação de ${person}: ${pyFixed(p.satisfaction, 3)} em ${p.sessions} Sessões`,
    ),
    `- Medida que decide: ${r.priority}`,
  ]
}

/** The report's Markdown text (`gravar`, before the file). */
const reportText = (r: ReportContent): string => {
  const lines = [
    `# Avaliação de ${r.date}`,
    '',
    ...offlineLines(r),
    '',
    ...(r.signals ? signalLines(r.signals) : []),
    ...onlineLines(r),
    '',
    '## Pesos',
    '',
    yamlBlock(r.weights),
    '',
    '## Versões dos dados',
    '',
    yamlBlock(r.versions),
  ]
  if (r.grid)
    lines.push(
      '',
      '## Grade de pesos',
      '',
      `Foram testados ${r.grid.combinations} conjuntos. A ordem usa a média do Recall@50 ` +
        'entre as amostras. No empate, vale a cobertura no top 5 e depois o menor número ' +
        'de mudanças nos pesos.',
      '',
      yamlBlock(r.grid.best),
    )
  if (r.warnings.length > 0)
    lines.push('', '## Avisos', '', ...r.warnings.map((w) => `- ${w}`))
  return lines.join('\n') + '\n'
}

/** Writes `<folder>/<date>.md` atomically (temp file and rename) and gives
 * its path. */
export const writeReport = (folder: string, content: ReportContent): string => {
  mkdirSync(folder, { recursive: true })
  const target = join(folder, `${content.date}.md`)
  const temporary = join(
    folder,
    `.${content.date}.${randomBytes(6).toString('hex')}.tmp`,
  )
  try {
    writeFileSync(temporary, reportText(content))
    renameSync(temporary, target)
  } finally {
    rmSync(temporary, { force: true })
  }
  return target
}
