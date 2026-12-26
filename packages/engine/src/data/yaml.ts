import {
  Document,
  isAlias,
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  Scalar,
  YAMLMap,
  YAMLSeq,
  type Node,
  type ScalarTag,
  type Tags,
  type ToStringOptions,
} from 'yaml'
import {
  pyFloat,
  pyInt,
  pyStr,
  type PyFloat,
  type PyInt,
  pyRepr,
  pythonError,
  pyReprStr,
  pyFormatG,
  pyParseFloat,
  pyStrip,
} from '../compat/text.ts'
import { Effect, Clock, Layer, Schema } from 'effect'
import {
  engineError,
  type EngineError,
  Environment,
} from '../runtime/EngineError.ts'
import {
  DataStore,
  accountByPerson,
  readAccounts,
  type DataStoreShape,
} from './DataStore.ts'
import { type Access, AccountAccess } from '../runtime/Run.ts'
import type { DatabaseSync } from 'node:sqlite'

// YAML 1.1 as PyYAML's `safe_load` reads it and `safe_dump` writes it, the format of every filmes-dados frontmatter
// (R6 of the port inventory).
//
// The `yaml` package parses; the tags here replace its 1.1 schema with PyYAML's resolvers: `y` and `n` stay text,
// `1e3` is text (a float needs a dot), `09` is text, `0o10` is text. A value keeps its Python type: an int is a
// `PyInt`, a float a `PyFloat`, and a date or a timestamp becomes the text of its Python `str()` ("2026-11-20",
// "2026-11-20 10:00:00+00:00"), which is how the Python engine used every date it read. A date the engine writes is
// a `PyDate` (`pyDate("2026-11-20")`), written plain.

/** A date the engine writes (`2026-11-20`, plain, as PyYAML writes a
 * Python `date`). Reading gives the text instead: see the header. */
export interface PyDate {
  readonly isoDate: string
}

export const pyDate = (isoDate: string): PyDate => ({ isoDate })

export const isPyDate = (value: unknown): value is PyDate =>
  typeof value === 'object' && value !== null && 'isoDate' in value

export type YamlScalar = string | boolean | null | PyInt | PyFloat | PyDate

/** A YAML value with Python's types. A mapping is a `Map` (insertion order,
 * a repeated key keeps its first place and its last value, as a dict); its
 * keys are the `str()` of the YAML keys. */
export type YamlValue = YamlScalar | readonly YamlValue[] | YamlMapping

export type YamlMapping = ReadonlyMap<string, YamlValue>

export const isPyInt = (value: unknown): value is PyInt =>
  typeof value === 'object' && value !== null && 'int' in value

export const isPyFloat = (value: unknown): value is PyFloat =>
  typeof value === 'object' && value !== null && 'float' in value

export const isMapping = (value: YamlValue | undefined): value is YamlMapping =>
  value instanceof Map

export const isSequence = (
  value: YamlValue | undefined,
): value is readonly YamlValue[] => Array.isArray(value)

/** PyYAML's int: `int()` after the underscores go, in base 2, 8, 10, 16 or
 * 60. */
const constructInt = (text: string): PyInt => {
  let value = text.replaceAll('_', '')
  const sign = value.startsWith('-') ? -1n : 1n
  if (value.startsWith('-') || value.startsWith('+')) value = value.slice(1)
  const parse = (digits: string, radix: number, prefix: string): bigint => {
    if (digits === '')
      throw pythonError(
        'ValueError',
        `invalid literal for int() with base ${radix}: ''`,
      )
    return BigInt(prefix + digits)
  }
  let n: bigint
  if (value === '0') n = 0n
  else if (value.startsWith('0b')) n = parse(value.slice(2), 2, '0b')
  else if (value.startsWith('0x')) n = parse(value.slice(2), 16, '0x')
  else if (value.startsWith('0')) n = parse(value.slice(1), 8, '0o')
  else if (value.includes(':'))
    n = value.split(':').reduce((total, part) => total * 60n + BigInt(part), 0n)
  else n = BigInt(value)
  const int = sign * n
  return pyInt(Number.isSafeInteger(Number(int)) ? Number(int) : int)
}

/** PyYAML's float, base 60 included. */
const constructFloat = (text: string): PyFloat => {
  let value = text.replaceAll('_', '').toLowerCase()
  const sign = value.startsWith('-') ? -1 : 1
  if (value.startsWith('-') || value.startsWith('+')) value = value.slice(1)
  if (value === '.inf') return pyFloat(sign * Number.POSITIVE_INFINITY)
  if (value === '.nan') return pyFloat(Number.NaN)
  if (value.includes(':'))
    return pyFloat(
      sign *
        value.split(':').reduce((total, part) => total * 60 + Number(part), 0),
    )
  return pyFloat(sign * Number(value))
}

const TIMESTAMP =
  /^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:[Tt]|[ \t]+)([0-9]{1,2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]*))?(?:[ \t]*(Z|([-+])([0-9]{1,2})(?::([0-9]{2}))?))?)?$/

const two = (n: number) => String(n).padStart(2, '0')

const isLeap = (year: number) =>
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)

const daysIn = (year: number, month: number) =>
  month === 2
    ? isLeap(year)
      ? 29
      : 28
    : [4, 6, 9, 11].includes(month)
      ? 30
      : 31

/** PyYAML's `date` or `datetime`, as its `str()`. Out of range is the
 * `ValueError` Python's constructors raise. */
const constructTimestamp = (text: string): string => {
  const match = TIMESTAMP.exec(text)
  if (!match) throw pythonError('ValueError', `not a timestamp: ${text}`)
  const [, y, mo, d, h, mi, s, fraction, tz, tzSign, tzHour, tzMinute] = match
  const year = Number(y)
  const month = Number(mo)
  const day = Number(d)
  if (year < 1) throw pythonError('ValueError', `year ${year} is out of range`)
  if (month < 1 || month > 12)
    throw pythonError('ValueError', 'month must be in 1..12')
  if (day < 1 || day > daysIn(year, month))
    throw pythonError('ValueError', 'day is out of range for month')
  const date = `${y}-${two(month)}-${two(day)}`
  if (h === undefined) return date
  const [hour, minute, second] = [Number(h), Number(mi), Number(s)]
  if (hour > 23) throw pythonError('ValueError', 'hour must be in 0..23')
  if (minute > 59) throw pythonError('ValueError', 'minute must be in 0..59')
  if (second > 59) throw pythonError('ValueError', 'second must be in 0..59')
  const micro = fraction ? fraction.slice(0, 6).padEnd(6, '0') : '000000'
  let offset = ''
  if (tzSign !== undefined) {
    const minutes = Number(tzHour) * 60 + Number(tzMinute ?? 0)
    if (minutes >= 24 * 60)
      throw pythonError(
        'ValueError',
        'offset must be a timedelta strictly between -timedelta(hours=24) and timedelta(hours=24)',
      )
    const sign = tzSign === '-' && minutes > 0 ? '-' : '+'
    offset = `${sign}${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`
  } else if (tz === 'Z') offset = '+00:00'
  const time = `${two(hour)}:${two(minute)}:${two(second)}`
  return `${date} ${time}${micro === '000000' ? '' : `.${micro}`}${offset}`
}

/** PyYAML's `represent_float`. */
const representFloat = (x: number): string => {
  if (Number.isNaN(x)) return '.nan'
  if (x === Number.POSITIVE_INFINITY) return '.inf'
  if (x === Number.NEGATIVE_INFINITY) return '-.inf'
  const value = pyRepr(x).toLowerCase()
  return !value.includes('.') && value.includes('e')
    ? value.replace('e', '.0e')
    : value
}

const tag = (
  name: string,
  test: RegExp,
  resolve: ScalarTag['resolve'],
  identify: (value: unknown) => boolean,
  stringify: (value: unknown) => string,
): ScalarTag => ({
  tag: `tag:yaml.org,2002:${name}`,
  default: true,
  test,
  resolve,
  identify,
  stringify: (item) => stringify(item.value),
})

const never = () => false

/** A plain `<<`: PyYAML's merge key, only meaningful as a key. */
const MERGE_KEY = Symbol('merge')

/** The implicit resolvers of PyYAML's `Resolver`, in its order. */
const PYYAML_TAGS: ScalarTag[] = [
  tag(
    'null',
    /^(?:~|null|Null|NULL|)$/,
    () => null,
    (value) => value === null,
    () => 'null',
  ),
  tag(
    'bool',
    /^(?:yes|Yes|YES|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$/,
    (text) => /^(?:yes|true|on)$/i.test(text),
    (value) => typeof value === 'boolean',
    (value) => (value ? 'true' : 'false'),
  ),
  tag(
    'float',
    /^(?:[-+]?(?:[0-9][0-9_]*)\.[0-9_]*(?:[eE][-+][0-9]+)?|\.[0-9][0-9_]*(?:[eE][-+][0-9]+)?|[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/,
    constructFloat,
    isPyFloat,
    (value) => representFloat((value as PyFloat).float),
  ),
  tag(
    'int',
    /^(?:[-+]?0b[0-1_]+|[-+]?0[0-7_]+|[-+]?(?:0|[1-9][0-9_]*)|[-+]?0x[0-9a-fA-F_]+|[-+]?[1-9][0-9_]*(?::[0-5]?[0-9])+)$/,
    constructInt,
    isPyInt,
    (value) => BigInt((value as PyInt).int).toString(),
  ),
  tag(
    'timestamp',
    /^(?:[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:[Tt]|[ \t]+)[0-9]{1,2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]*)?(?:[ \t]*(?:Z|[-+][0-9]{1,2}(?::[0-9]{2})?))?)$/,
    constructTimestamp,
    isPyDate,
    (value) => (value as PyDate).isoDate,
  ),
  tag('merge', /^<<$/, () => MERGE_KEY, never, String),
  // PyYAML resolves a plain `=` and has no constructor for it.
  tag(
    'value',
    /^=$/,
    () => {
      throw new YamlError(
        "could not determine a constructor for the tag 'tag:yaml.org,2002:value'",
      )
    },
    never,
    String,
  ),
]

const BREAK = '\n\x85\u{2028}\u{2029}'
const WHITESPACE = `\0 \t\r${BREAK}`

/** The indicators of `analyze_scalar`: whether one keeps the text from
 * going plain in flow and in block context. */
const indicators = (text: string, chars: readonly string[]) => {
  let block = text.startsWith('---') || text.startsWith('...')
  let flow = block
  chars.forEach((ch, i) => {
    const before = i === 0 || WHITESPACE.includes(chars[i - 1] ?? '')
    const after =
      i + 1 >= chars.length || WHITESPACE.includes(chars[i + 1] ?? '')
    if (i === 0) {
      if ('#,[]{}&*!|>\'"%@`'.includes(ch)) flow = block = true
      if ('?:'.includes(ch)) {
        flow = true
        if (after) block = true
      }
      if (ch === '-' && after) flow = block = true
    } else {
      if (',?[]{}'.includes(ch)) flow = true
      if (ch === ':') {
        flow = true
        if (after) block = true
      }
      if (ch === '#' && before) flow = block = true
    }
  })
  return { flow, block }
}

/** The spaces, breaks and special characters of `analyze_scalar`. */
const spacing = (chars: readonly string[]) => {
  let lineBreaks = false
  let special = false
  let edges = false
  let breakSpace = false
  let spaceBreak = false
  let previousSpace = false
  let previousBreak = false
  chars.forEach((ch, i) => {
    if (BREAK.includes(ch)) lineBreaks = true
    const unicode = PRINTABLE_UNICODE.test(ch) && ch !== FEFF && ch !== LAST
    if (!(ch === '\n' || (ch >= ' ' && ch <= '~')) && !unicode) special = true
    const edge = i === 0 || i === chars.length - 1
    if (ch === ' ') {
      if (edge) edges = true
      if (previousBreak) breakSpace = true
      previousSpace = true
      previousBreak = false
    } else if (BREAK.includes(ch)) {
      if (edge) edges = true
      if (previousSpace) spaceBreak = true
      previousSpace = false
      previousBreak = true
    } else {
      previousSpace = false
      previousBreak = false
    }
  })
  return { lineBreaks, special, edges, breakSpace, spaceBreak }
}

/** PyYAML's `Emitter.analyze_scalar`, reduced to what `choose_scalar_style`
 * needs: whether the text may go plain in block and in flow context, and
 * whether it may go single-quoted. */
const analyze = (text: string) => {
  const chars = Array.from(text)
  if (chars.length === 0)
    return {
      empty: true,
      multiline: false,
      flowPlain: false,
      blockPlain: true,
      single: true,
    }
  const { flow, block } = indicators(text, chars)
  const { lineBreaks, special, edges, breakSpace, spaceBreak } = spacing(chars)
  const noPlain = edges || breakSpace || spaceBreak || special || lineBreaks
  return {
    empty: false,
    multiline: lineBreaks,
    flowPlain: !noPlain && !flow,
    blockPlain: !noPlain && !block,
    single: !(breakSpace || spaceBreak || special),
  }
}

/** The non-ASCII PyYAML writes as is with `allow_unicode=True`. */
const PRINTABLE_UNICODE =
  /^[\x85\xa0-\u{d7ff}\u{e000}-\u{fffd}\u{10000}-\u{10ffff}]$/u
const FEFF = '\u{feff}'
const LAST = '\u{10ffff}'

const ESCAPES: Readonly<Record<string, string>> = {
  '\0': '0',
  '\x07': 'a',
  '\x08': 'b',
  '\t': 't',
  '\n': 'n',
  '\v': 'v',
  '\f': 'f',
  '\r': 'r',
  '\x1b': 'e',
  '"': '"',
  '\\': '\\',
  '\x85': 'N',
  '\xa0': '_',
  '\u{2028}': 'L',
  '\u{2029}': 'P',
}

const DOUBLE_RAW = /^[\x20-\x7e\xa0-\u{d7ff}\u{e000}-\u{fffd}]$/u

/** PyYAML's `write_double_quoted`, on one line. */
const doubleQuoted = (text: string): string => {
  let out = '"'
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0
    const escape = ESCAPES[ch]
    if (escape !== undefined && ch !== '\xa0') out += `\\${escape}`
    else if (ch !== FEFF && DOUBLE_RAW.test(ch)) out += ch
    else if (cp <= 0xff)
      out += `\\x${cp.toString(16).toUpperCase().padStart(2, '0')}`
    else if (cp <= 0xffff)
      out += `\\u${cp.toString(16).toUpperCase().padStart(4, '0')}`
    else out += `\\U${cp.toString(16).toUpperCase().padStart(8, '0')}`
  }
  return `${out}"`
}

/** Whether PyYAML reads the text, written plain, as this same text. */
const resolvesToText = (text: string): boolean =>
  !PYYAML_TAGS.some((t) => t.test?.test(text))

/** PyYAML's `choose_scalar_style` for a str: plain when it may, else single
 * quotes, else double. A text with a line break goes double-quoted with
 * `\n`, where PyYAML folds it over lines: both read back the same. */
const stringifyText = (text: string, inFlow: boolean, key: boolean): string => {
  const a = analyze(text)
  const plain = inFlow ? a.flowPlain : a.blockPlain
  if (resolvesToText(text) && !(key && (a.empty || a.multiline)) && plain)
    return text
  if (a.single && !a.multiline) return `'${text.replaceAll("'", "''")}'`
  return doubleQuoted(text)
}

const TEXT_TAG: ScalarTag = {
  tag: 'tag:yaml.org,2002:str',
  default: true,
  identify: (value) => typeof value === 'string',
  resolve: (text) => text,
  stringify: (item, ctx) =>
    stringifyText(
      String(item.value),
      ctx.inFlow === true,
      ctx.implicitKey === true,
    ),
}

/** The map and the sequence of the `yaml` package, then PyYAML's str and
 * implicit types. No `!!binary`, `!!set`, `!!omap` or `!!pairs`: filmes
 * never wrote them, and an unknown tag is an error. */
const customTags = (tags: Tags): Tags => [
  ...tags.filter(
    (t) =>
      typeof t !== 'string' &&
      ['map', 'seq'].some((n) => t.tag === `tag:yaml.org,2002:${n}`),
  ),
  TEXT_TAG,
  ...PYYAML_TAGS,
]

/** What PyYAML's reader takes (`Reader.NON_PRINTABLE`), as regex
 * escapes; anything else anywhere in the stream is refused. */
const PRINTABLE =
  '\\t\\n\\r\\x20-\\x7e\\x85\\xa0-\\u{d7ff}\\u{e000}-\\u{fffd}\\u{10000}-\\u{10ffff}'
const NON_PRINTABLE = new RegExp(`[^${PRINTABLE}]`, 'u')

/** A YAML text that PyYAML would refuse. */
export class YamlError extends Error {
  override readonly name = 'YamlError'
}

/** The Python value of a node. A plain `<<` key merges a mapping (or a list
 * of them) in, before the node's own keys, as PyYAML's `flatten_mapping`. */
const toValue = (node: unknown, doc: Document.Parsed): YamlValue => {
  if (isAlias(node)) return toValue(node.resolve(doc), doc)
  if (isScalar(node)) {
    if (node.value === MERGE_KEY)
      throw new YamlError(
        "could not determine a constructor for the tag 'tag:yaml.org,2002:merge'",
      )
    return node.value as YamlScalar
  }
  if (isSeq(node)) return node.items.map((item) => toValue(item, doc))
  if (isMap(node)) {
    const merged: Array<[string, YamlValue]> = []
    const own: Array<[string, YamlValue]> = []
    for (const pair of node.items) {
      const value = toValue(pair.value, doc)
      if (isScalar(pair.key) && pair.key.value === MERGE_KEY) {
        const sources = isSequence(value) ? [...value].reverse() : [value]
        for (const source of sources) {
          if (!isMapping(source))
            throw new YamlError(
              'expected a mapping or list of mappings for merging',
            )
          merged.push(...source)
        }
      } else own.push([keyText(toValue(pair.key, doc)), value])
    }
    return new Map([...merged, ...own])
  }
  if (node === null || node === undefined) return null
  throw new YamlError('unexpected YAML node')
}

const keyText = (key: YamlValue): string => {
  if (isSequence(key) || isMapping(key))
    throw new YamlError('found unhashable key')
  return pyStrValue(key)
}

/** `yaml.safe_load(text)`. A text PyYAML refuses throws a `YamlError`. */
export const parseYaml = (text: string): YamlValue => {
  if (/[\u{2028}\u{2029}]/u.test(text))
    throw new YamlError(
      'a raw U+2028 or U+2029, which YAML 1.1 reads as a line break; write it escaped (\\L, \\P)',
    )
  const unacceptable = NON_PRINTABLE.exec(text)
  if (unacceptable)
    throw new YamlError(
      `unacceptable character #x${(unacceptable[0].codePointAt(0) ?? 0).toString(16).padStart(4, '0')}: special characters are not allowed`,
    )
  // A raw U+0085 is a line break in YAML 1.1, read as "\n" everywhere.
  const doc = parseDocument(text.replaceAll('\x85', '\n'), {
    version: '1.1',
    customTags,
    merge: false,
    uniqueKeys: false,
    prettyErrors: false,
  })
  const problem = doc.errors[0] ?? doc.warnings[0]
  if (problem) throw new YamlError(problem.message)
  return toValue(doc.contents, doc)
}

const isScalarValue = (value: YamlValue): value is YamlScalar =>
  !isSequence(value) && !isMapping(value)

/** A node for `value`: a mapping or a list of scalars only (or an empty one)
 * goes in flow style, as PyYAML's `default_flow_style=None`. */
const toNode = (value: YamlValue): Node => {
  if (isSequence(value)) {
    const seq = new YAMLSeq()
    seq.items = value.map(toNode)
    seq.flow = value.every(isScalarValue)
    return seq
  }
  if (isMapping(value)) {
    const map = new YAMLMap()
    for (const [key, item] of value) map.set(new Scalar(key), toNode(item))
    map.flow = [...value.values()].every(isScalarValue)
    return map
  }
  return new Scalar(value)
}

const OPTIONS: ToStringOptions = {
  blockQuote: false,
  defaultStringType: 'PLAIN',
  directives: false,
  flowCollectionPadding: false,
  indentSeq: false,
  lineWidth: 0,
  singleQuote: true,
}

/** The YAML text of `value`, as PyYAML's `safe_dump(value,
 * allow_unicode=True, sort_keys=False, default_flow_style=None)` would
 * read it back. The layout is the `yaml` package's: one flow collection per
 * line, never wrapped. */
export const stringifyYaml = (value: YamlValue): string => {
  const doc = new Document(null, { version: '1.1', customTags })
  doc.contents = toNode(value) as typeof doc.contents
  return doc.toString(OPTIONS)
}

// --- Python's view of a value --------------------------------------------

/** Python's truth value: empty text, 0, 0.0, None, False and an empty list
 * or dict are false. */
export const pyTruthy = (value: YamlValue | undefined): boolean => {
  if (value === undefined || value === null) return false
  if (typeof value === 'string' || typeof value === 'boolean')
    return Boolean(value)
  if (isPyInt(value)) return BigInt(value.int) !== 0n
  if (isPyFloat(value)) return value.float !== 0
  if (isPyDate(value)) return true
  if (isSequence(value)) return value.length > 0
  return value.size > 0
}

/** Python's `repr()` of a value read from YAML. */
export const pyReprValue = (value: YamlValue): string => {
  if (typeof value === 'string') return pyReprStr(value)
  if (isSequence(value)) return `[${value.map(pyReprValue).join(', ')}]`
  if (isMapping(value))
    return `{${[...value].map(([k, v]) => `${pyReprStr(k)}: ${pyReprValue(v)}`).join(', ')}}`
  if (isPyDate(value))
    return `datetime.date(${value.isoDate
      .split('-')
      .map((part) => Number(part))
      .join(', ')})`
  return pyStr(value)
}

/** Python's `str()` of a value read from YAML. */
export const pyStrValue = (value: YamlValue): string =>
  isSequence(value) || isMapping(value)
    ? pyReprValue(value)
    : isPyDate(value)
      ? value.isoDate
      : pyStr(value)

/** What a Python `for` over the value yields: the items of a list, the
 * keys of a dict, the characters of a str. Anything else is the
 * `TypeError` Python raises. */
export const pyIterate = (value: YamlValue): readonly YamlValue[] => {
  if (isSequence(value)) return value
  if (isMapping(value)) return [...value.keys()]
  if (typeof value === 'string') return Array.from(value)
  throw pythonError('TypeError', `${typeName(value)} object is not iterable`)
}

const typeName = (value: YamlScalar): string =>
  value === null
    ? "'NoneType'"
    : typeof value === 'boolean'
      ? "'bool'"
      : isPyInt(value)
        ? "'int'"
        : isPyDate(value)
          ? "'datetime.date'"
          : "'float'"

/** What `json.dumps` writes for a value read from YAML: a dict as an
 * object in its order, an int or a float as a number. */
export const yamlToJson = (value: YamlValue): unknown => {
  if (isSequence(value)) return value.map(yamlToJson)
  if (isMapping(value))
    return Object.fromEntries(
      [...value].map(([key, item]) => [key, yamlToJson(item)]),
    )
  if (isPyInt(value)) return Number(value.int)
  if (isPyFloat(value)) return value.float
  if (isPyDate(value)) return value.isoDate
  return value
}

// Markdown with YAML frontmatter, the format of every filmes-dados file (`filmes/dados/markdown.py`). The
// frontmatter is what sits between the opening "---" line and the next "\n---"; the body is the rest, with its
// leading blank lines dropped.

export interface Markdown {
  /** `yaml.safe_load(...) or {}`: a falsy frontmatter is an empty mapping;
   * a list or a scalar stays what it is. */
  readonly frontmatter: YamlValue
  readonly body: string
}

/** Python's `read_text(encoding="utf-8")` after the strict decode: the
 * BOM kept, and "\r\n" and "\r" read as "\n". */
const newlines = (text: string): string => text.replace(/\r\n?/g, '\n')

/** The texts parsed last, by path (#1059): a Recomendação reads every
 * Session's file for the Satisfação, the Aposta's history and the Trocados
 * recentes, and the YAML of a few big files cost more than the rest of a
 * Quem já viu?. A path whose text is the same gives back what it gave
 * before; the frontmatter is read-only (`YamlMapping`), and whoever
 * changes a document copies it first, as `readSessionFile` does. At most
 * `PARSED_TEXT` characters of text are kept, the least recently used
 * leaving first. */
const parsed = new Map<
  string,
  { readonly text: string; readonly markdown: Markdown }
>()

/** How many characters of text `parsed` keeps. */
const PARSED_TEXT = 16_000_000

let parsedText = 0

const keepParsed = (path: string, text: string, markdown: Markdown) => {
  forgetParsed(path)
  if (text.length > PARSED_TEXT / 4) return
  parsed.set(path, { text, markdown })
  parsedText += text.length
  for (const [old, entry] of parsed) {
    if (parsedText <= PARSED_TEXT) break
    parsed.delete(old)
    parsedText -= entry.text.length
  }
}

const forgetParsed = (path: string) => {
  const entry = parsed.get(path)
  if (entry === undefined) return
  parsed.delete(path)
  parsedText -= entry.text.length
}

/** Frontmatter and body of a text, as `markdown.ler` splits them. `path`
 * only names the file in the errors. The same text at the same path is
 * parsed once (`parsed`). */
export const parseMarkdown = (
  path: string,
  text: string,
): Effect.Effect<Markdown, EngineError> =>
  Effect.suspend(() => {
    const known = parsed.get(path)
    if (known !== undefined && known.text === text) {
      // The most recently used goes last.
      parsed.delete(path)
      parsed.set(path, known)
      return Effect.succeed(known.markdown)
    }
    return Effect.tap(splitMarkdown(path, text), (markdown) =>
      Effect.sync(() => keepParsed(path, text, markdown)),
    )
  })

const splitMarkdown = (
  path: string,
  text: string,
): Effect.Effect<Markdown, EngineError> =>
  Effect.suspend(() => {
    if (!text.startsWith('---\n'))
      return Effect.succeed({ frontmatter: new Map(), body: text })
    const end = text.indexOf('\n---', 4)
    if (end === -1)
      return Effect.fail(
        engineError(
          'invalid_data',
          `${path}: frontmatter sem o '---' de fechamento`,
        ),
      )
    let frontmatter: YamlValue
    try {
      frontmatter = parseYaml(text.slice(4, end))
    } catch (error) {
      if (!(error instanceof YamlError)) throw error
      return Effect.fail(
        engineError(
          'invalid_data',
          `${path}: frontmatter inválido: ${error.message}`,
        ),
      )
    }
    return Effect.succeed({
      frontmatter: pyTruthy(frontmatter) ? frontmatter : new Map(),
      body: text.slice(end + 4).replace(/^\n+/, ''),
    })
  })

/** `markdown.ler`: the frontmatter and body of the document at `path`
 * (relative to filmes-dados), which must be there; the errors name its
 * file. */
export const readMarkdown = (
  path: string,
): Effect.Effect<Markdown, EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const file = yield* store.locate(path)
    const text = yield* store.read(path)
    if (text === null)
      return yield* engineError(
        'invalid_data',
        `${file}: arquivo não encontrado`,
      )
    return yield* parseMarkdown(file, newlines(text))
  })

/** The text `markdown.escrever` writes. */
export const formatMarkdown = (frontmatter: YamlValue, body = ''): string =>
  `---\n${stringifyYaml(frontmatter)}---\n${body}`

/** `markdown.escrever`: writes the document at `path` (relative to
 * filmes-dados). */
export const writeMarkdown = (
  path: string,
  frontmatter: YamlValue,
  body = '',
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.write(path, formatMarkdown(frontmatter, body)),
  )

// The Nota [Rating] as the Dono writes it (`filmes/dados/nota.py`): "4", "4,5" and "4.5" are the scale of 0,5 to 5;
// "9/10" is the scale of 10, from 1 to 10, worth half.

export interface ReadRating {
  /** On the scale of 0,5 to 5. */
  readonly rating: number
  /** "9/10" when it came on the scale of 10, as it is shown back. */
  readonly tenScale: string | null
}

/** A Nota as the text shows it: 5 is "5", 4.5 is "4,5" (`texto.nota`). */
export const formatRating = (value: number): string =>
  pyFormatG(value).replace('.', ',')

const parse = (text: string): number | null => {
  try {
    return pyParseFloat(pyStrip(text).replaceAll(',', '.'))
  } catch {
    return null
  }
}

/** Reads a Nota the Dono wrote; anything else is `invalid_usage`. */
export const readRating = (
  text: string,
): Effect.Effect<ReadRating, EngineError> =>
  Effect.suspend((): Effect.Effect<ReadRating, EngineError> => {
    const stripped = pyStrip(text)
    const slash = stripped.indexOf('/')
    const number = slash === -1 ? stripped : stripped.slice(0, slash)
    const scale = slash === -1 ? null : stripped.slice(slash + 1)
    const value = parse(number)
    if (value === null || (scale !== null && pyStrip(scale) !== '10'))
      return Effect.fail(
        engineError(
          'invalid_usage',
          `nota inválida: ${pyReprStr(text)} (use de 0,5 a 5, ou de 1 a 10 com "/10")`,
        ),
      )
    if (scale !== null) {
      if (!(value >= 1 && value <= 10))
        return Effect.fail(
          engineError(
            'invalid_usage',
            `nota de 1 a 10 fora da escala: ${pyReprStr(text)}`,
          ),
        )
      return Effect.succeed({
        rating: value / 2,
        tenScale: `${formatRating(value)}/10`,
      })
    }
    if (!(value >= 0.5 && value <= 5)) {
      const hint =
        value >= 1 && value <= 10
          ? ` (se é de 1 a 10, escreva "${stripped}/10")`
          : ''
      return Effect.fail(
        engineError(
          'invalid_usage',
          `nota fora da escala de 0,5 a 5: ${pyReprStr(text)}${hint}`,
        ),
      )
    }
    return Effect.succeed({ rating: value, tenScale: null })
  })

// Write limits per Conta (#527, map #458): with open sign-up, one account or a script must not fill the store.
// Every store transaction of a run with a Conta (`AccountAccess`) takes a token from her bucket, before the write
// lock: the bucket holds `[writes] burst`, refills `per_minute` a minute, and no more than `per_minute` writes go
// in any minute. Over it the write is `rate_limited` and nothing is written. An admin (`admin: true` on her Pessoa)
// is never refused; a run with no Conta (a script, the start-up reload, the Session link) has no bucket.
//
// With `FILMES_MAINTENANCE=1` (the cutover to users.sqlite, #483) the same wrapper refuses every transaction, admin
// and script included, with `maintenance`: the store is being copied, and a write would be lost. The start-up
// reload writes only the derived database, so the app still comes up and serves reads.
//
// The buckets live in the process, by the clock (`Clock`, so a test runs on the TestClock): a restart, or the other
// container of a blue-green swap, starts them full. The quotas, which must survive both, are counted from the data
// (`people/quotas.ts`). Numbers in `config/limits.toml`.

const Positive = Schema.Int.check(Schema.isGreaterThan(0))
const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

/** `config/limits.toml`. */
const Limits = Schema.Struct({
  writes: Schema.Struct({ per_minute: Positive, burst: Positive }),
  quotas: Schema.Struct({
    people: Count,
    open_sessions: Count,
    imports_per_day: Count,
  }),
  sign_ups: Schema.Struct({ per_hour_per_ip: Positive }),
  failure_reports: Schema.Struct({
    new_failures_per_day: Positive,
    nameless_failures_per_day: Positive,
    nameless_pushes_per_day: Positive,
    kept: Positive,
    images_kept: Positive,
  }),
})

export type Limits = typeof Limits.Type

/** The limits as `config/limits.toml` has them, for the edges (the login
 * callback counts sign-ups by them). */
export const accountLimits: Effect.Effect<Limits, EngineError, Environment> =
  Effect.flatMap(Environment, (env) => env.readConfig('limits', Limits))

/** Whether the Pessoa is an admin, from her document. */
const isAdmin = (
  store: Pick<DataStoreShape, 'read'>,
  person: string,
): Effect.Effect<boolean, EngineError> =>
  Effect.gen(function* () {
    if (person === '') return false
    const path = `people/${person}.md`
    const text = yield* store.read(path)
    if (text === null) return false
    const { frontmatter } = yield* parseMarkdown(path, text)
    return isMapping(frontmatter) && pyTruthy(frontmatter.get('admin') ?? null)
  })

const MINUTE = 60_000

interface Bucket {
  tokens: number
  /** When `tokens` was counted. */
  at: number
  /** The writes of the last minute, oldest first. */
  recent: number[]
}

/** Buckets idle this long are full and forgotten. */
const FORGET_AFTER = 10 * MINUTE

/** Takes a token from the Conta's bucket, if there is one to take. */
const take = (
  buckets: Map<string, Bucket>,
  account: string,
  now: number,
  { per_minute, burst }: Limits['writes'],
): boolean => {
  const bucket = buckets.get(account) ?? { tokens: burst, at: now, recent: [] }
  bucket.tokens = Math.min(
    burst,
    bucket.tokens + ((now - bucket.at) * per_minute) / MINUTE,
  )
  bucket.at = now
  bucket.recent = bucket.recent.filter((time) => time > now - MINUTE)
  buckets.set(account, bucket)
  if (bucket.tokens < 1 || bucket.recent.length >= per_minute) return false
  bucket.tokens -= 1
  bucket.recent.push(now)
  if (buckets.size > 1000)
    for (const [key, other] of buckets)
      if (now - other.at > FORGET_AFTER) buckets.delete(key)
  return true
}

const inMaintenance = engineError(
  'maintenance',
  'O Finder está em manutenção e não grava nada agora. Tente de novo em alguns minutos.',
)

const refused = (perMinute: number) =>
  engineError(
    'rate_limited',
    `Muitas gravações seguidas: o limite é de ${perMinute} por minuto. Espere um pouco e tente de novo.`,
  )

/** Whose bucket a run takes from: her Conta's, or its own for a profile with
 * none. */
const bucketOf = (access: Access) => access.account || `person:${access.self}`

/** The store underneath, with each transaction of a Conta admitted by her
 * bucket first, and none in maintenance. */
export const limitWrites: Layer.Layer<
  DataStore,
  never,
  DataStore | Environment
> = Layer.effect(
  DataStore,
  Effect.gen(function* () {
    const store = yield* DataStore
    const env = yield* Environment
    const buckets = new Map<string, Bucket>()
    const admit = Effect.gen(function* () {
      if (env.maintenance) return yield* inMaintenance
      const access = yield* AccountAccess
      if (access === null) return
      const { writes } = yield* env.readConfig('limits', Limits)
      const now = yield* Clock.currentTimeMillis
      if (take(buckets, bucketOf(access), now, writes)) return
      if (yield* isAdmin(store, access.self)) return
      return yield* refused(writes.per_minute)
    })
    return DataStore.of({
      ...store,
      transaction: (options, use) =>
        Effect.andThen(admit, store.transaction(options, use)),
      transactionFiles: (options, use) =>
        Effect.andThen(admit, store.transactionFiles(options, use)),
    })
  }),
)

// --- quotas ------------------------------------------------------------------
//
// Counted from the data when a Conta is about to go over, so a restart forgets nothing: the Pessoas she keeps
// (`person_access`, `keeper`), the Sessions whose Dono is her own Pessoa and that have no Feedback nor
// `deleted_on`, and the import files recorded today in the Pessoas she has Acesso to. Over one, `quota_exceeded`
// with a reason naming it.

/** Who a quota is counted for: a Conta and her own Pessoa. */
interface Holder {
  readonly account: string
  readonly self: string
}

type Quota = keyof Limits['quotas']

/** The quota's number for the holder, or null when she has none (no Conta,
 * or an admin). */
const quotaFor = (
  holder: Holder | null,
  quota: Quota,
): Effect.Effect<number | null, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    if (holder === null) return null
    if (yield* isAdmin(yield* DataStore, holder.self)) return null
    return (yield* accountLimits).quotas[quota]
  })

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

const MESSAGES: Record<Quota, (n: number) => string> = {
  people: (n) =>
    `Esta conta já cuida de ${plural(n, 'Pessoa', 'Pessoas')}, o limite. Tire uma antes de criar outra.`,
  open_sessions: (n) =>
    `Esta conta já tem ${plural(n, 'Sessão aberta', 'Sessões abertas')}, o limite. Conte como foi ou exclua uma antes de abrir outra.`,
  imports_per_day: (n) =>
    `Esta conta já fez ${plural(n, 'import', 'imports')} hoje, o limite. Tente de novo amanhã.`,
}

const REASONS = {
  people: 'people_quota',
  open_sessions: 'sessions_quota',
  imports_per_day: 'imports_quota',
} as const

/** Fails when `count` (run only for a holder with a quota) reached it. */
const within = <R>(
  holder: Holder | null,
  quota: Quota,
  count: Effect.Effect<number, EngineError, R>,
): Effect.Effect<void, EngineError, R | DataStore | Environment> =>
  Effect.gen(function* () {
    const limit = yield* quotaFor(holder, quota)
    if (limit === null || (yield* count) < limit) return
    return yield* engineError(
      'quota_exceeded',
      MESSAGES[quota](limit),
      REASONS[quota],
    )
  })

/** The request's Conta, as a holder. */
const requestHolder: Effect.Effect<Holder | null> = Effect.map(
  AccountAccess,
  (access) =>
    access === null ? null : { account: access.account, self: access.self },
)

/** The Conta that is the Pessoa, if any. */
const holderOf = (person: string) =>
  readAccounts((db) => {
    const account = accountByPerson(db, person)
    return account === null ? null : { account: account.id, self: person }
  })

const keptCount = (holder: Holder) =>
  readAccounts((db) =>
    Number(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM person_access WHERE account = ? AND role = 'keeper'",
        )
        .get(holder.account)?.['n'] ?? 0,
    ),
  )

/** Refuses a new Pessoa the Conta would keep past `[quotas] people`: the
 * request's Conta, or, for a guest of the Session link, the Conta of
 * `owner`, the Session's Dono. */
export const checkPeopleQuota = (owner?: string | null) =>
  Effect.gen(function* () {
    const holder =
      owner === undefined
        ? yield* requestHolder
        : owner === null
          ? null
          : yield* holderOf(owner)
    yield* within(
      holder,
      'people',
      holder === null ? Effect.succeed(0) : keptCount(holder),
    )
  })

/** A document's frontmatter, or an empty mapping. */
const frontOf = (
  store: DataStoreShape,
  path: string,
): Effect.Effect<YamlMapping, EngineError> =>
  Effect.gen(function* () {
    const text = yield* store.read(path)
    if (text === null) return new Map()
    const { frontmatter } = yield* parseMarkdown(path, text)
    return isMapping(frontmatter) ? frontmatter : new Map()
  })

/** Refuses a new Session past `[quotas] open_sessions` of the request's
 * Conta. */
export const checkOpenSessionsQuota = Effect.gen(function* () {
  const holder = yield* requestHolder
  const store = yield* DataStore
  yield* within(
    holder,
    'open_sessions',
    Effect.gen(function* () {
      let open = 0
      for (const path of yield* store.list('sessions')) {
        if (!path.endsWith('.md')) continue
        const front = yield* frontOf(store, path)
        if (
          front.get('owner') === holder?.self &&
          !pyTruthy(front.get('feedback') ?? null) &&
          !pyTruthy(front.get('deleted_on') ?? null)
        )
          open += 1
      }
      return open
    }),
  )
})

/** The Pessoas `holder` has Acesso to; only herself, with no Conta. */
const peopleOf = (holder: Holder | null) =>
  holder?.account === ''
    ? Effect.succeed([holder.self])
    : readAccounts((db) =>
        db
          .prepare('SELECT person FROM person_access WHERE account = ?')
          .all(holder?.account ?? '')
          .map((row) => String(row['person'])),
      )

/** Refuses a new import file past `[quotas] imports_per_day` of the
 * request's Conta: the files recorded `today` in the Pessoas she has Acesso
 * to, but those of kind `skip` (a snapshot that replaces the last one). */
export const checkImportsQuota = (today: string, skip: string) =>
  Effect.gen(function* () {
    const holder = yield* requestHolder
    const store = yield* DataStore
    yield* within(
      holder,
      'imports_per_day',
      Effect.gen(function* () {
        let count = 0
        for (const person of yield* peopleOf(holder)) {
          const records = (yield* frontOf(store, `people/${person}.md`)).get(
            'imports',
          )
          if (!isSequence(records)) continue
          for (const record of records)
            if (
              isMapping(record) &&
              pyStrValue(record.get('date') ?? null) === today &&
              record.get('kind') !== skip
            )
              count += 1
        }
        return count
      }),
    )
  })

// The keepers of a Pessoa (#518): the `keeper` rows of `person_access`, by the Pessoa each keeping Conta is
// (`self`), which is how the app names a Conta without its id or e-mail.

/** The own Pessoa of each Conta that keeps `person`, by slug. */
export const keepersOf = (db: DatabaseSync, person: string): string[] =>
  db
    .prepare(
      `SELECT a.person FROM person_access pa JOIN accounts a ON a.id = pa.account
       WHERE pa.person = ? AND pa.role = 'keeper' ORDER BY a.person`,
    )
    .all(person)
    .map((row) => String(row['person']))

/** Takes the keeper Conta whose own Pessoa is `keeper` away from `person`;
 * whether it was there. */
export const dropKeeper = (
  db: DatabaseSync,
  person: string,
  keeper: string,
): boolean =>
  db
    .prepare(
      `DELETE FROM person_access WHERE person = ? AND role = 'keeper'
       AND account = (SELECT id FROM accounts WHERE person = ?)`,
    )
    .run(person, keeper).changes > 0
