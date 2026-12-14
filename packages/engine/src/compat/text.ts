import { createHash } from 'node:crypto'

// Uppercasing expands ligatures and sharp s. Preserve dotless i and fold both forms of Greek sigma independent of
// their position in the word.
export const casefold = (text: string): string =>
  text
    .replaceAll('ẞ', 'ss')
    .split('ı')
    .map((part) => part.toUpperCase().toLowerCase())
    .join('ı')
    .replaceAll('ς', 'σ')

const ALNUM = /^[\p{L}\p{N}]+$/u

/** Python's `str.isalnum()`: not empty, and every code point a letter or a
 * number (any Unicode category L or N). */
export const isalnum = (text: string): boolean => ALNUM.test(text)

/** NFKD, then only ASCII, in lowercase, with each run of other characters
 * as one hyphen and none at the ends. */
const asciiSlug = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\P{ASCII}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/** The slug Letterboxd usually gives a film: apostrophes and backticks
 * vanish first, so "Noite d'Estreia" is "noite-destreia" and "Hit & Run" is
 * "hit-run" (`importar/zip_letterboxd.py`). */
export const letterboxdSlug = (name: string): string =>
  asciiSlug(name.replace(/['’‘`]/g, ''))

/** The slug of a Pessoa [Person] file name (`dados/pessoas.py` `slug_de`):
 * "Zé Ramalho" is "ze-ramalho". */
export const personSlug = (name: string): string => asciiSlug(name)

/** The code points of Python's `str.isspace()`. */
const SPACE =
  '\t\n\v\f\r\x1c\x1d\x1e\x1f \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000'
/** Python's `\s` in a str pattern, the same code points, for a character
 * class of a `u` regex. */
export const PY_SPACE_CLASS = SPACE

const STRIP = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, 'gu')
const STRIP_END = new RegExp(`[${SPACE}]+$`, 'u')

/** Python's `str.strip()`: its whitespace has the separators U+001C to
 * U+001F and U+0085, which `trim` keeps, and not U+FEFF, which `trim`
 * removes. */
export const pyStrip = (text: string): string => text.replace(STRIP, '')

const SPACES = new RegExp(`[${SPACE}]+`, 'u')

/** Python's `" ".join(text.split())`: the words, one space between them. */
export const pyJoinWords = (text: string): string =>
  pyStrip(text)
    .split(SPACES)
    .filter((word) => word !== '')
    .join(' ')

/** Python's `str.rstrip()`. */
export const pyRstrip = (text: string): string => text.replace(STRIP_END, '')

/** The breaks of `str.splitlines()`, as regex escapes. */
const BREAKS = '\\n\\v\\f\\r\\x1c\\x1d\\x1e\\x85\\u2028\\u2029'
const LINE_BREAK = new RegExp(`\\r\\n|[${BREAKS}]`, 'u')

/** Python's `str.splitlines()`: "\r\n" is one break, and so are "\v", "\f",
 * U+001C to U+001E, U+0085, U+2028 and U+2029; no empty last line. */
export const pySplitlines = (text: string): string[] => {
  const lines = text.split(LINE_BREAK)
  if (lines.at(-1) === '') lines.pop()
  return lines
}

/** What `str.isprintable()` refuses: control, format, surrogate, private
 * use, unassigned and separator code points, except the space. */
const NON_PRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u

const hex = (cp: number, width: number) => cp.toString(16).padStart(width, '0')

/** Python's `repr()` of a str: single quotes unless only they appear, and
 * the escapes of a code point Python does not print. */
export const pyReprStr = (text: string): string => {
  const quote = text.includes("'") && !text.includes('"') ? '"' : "'"
  let out = quote
  for (const char of text) {
    const cp = char.codePointAt(0) ?? 0
    if (char === quote || char === '\\') out += `\\${char}`
    else if (char === '\t') out += '\\t'
    else if (char === '\n') out += '\\n'
    else if (char === '\r') out += '\\r'
    else if (char === ' ' || !NON_PRINTABLE.test(char)) out += char
    else if (cp < 0x100) out += `\\x${hex(cp, 2)}`
    else if (cp < 0x10000) out += `\\u${hex(cp, 4)}`
    else out += `\\U${hex(cp, 8)}`
  }
  return out + quote
}

// The exact decimal value of a double, and rounding it half to even. Python rounds and formats on the exact binary
// value (`round(0.125, 2)` is 0.12, `f"{1.25:.1f}"` is "1.2"); JavaScript's `toFixed` rounds the tie up.

/** |x| as `digits × 10^exponent`, exactly, for a finite x. */
const exactDecimal = (
  x: number,
): { readonly digits: bigint; readonly exponent: number } => {
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, x)
  const bits = view.getBigUint64(0)
  const biased = Number((bits >> 52n) & 0x7ffn)
  const fraction = bits & 0xf_ffff_ffff_ffffn
  const mantissa = biased === 0 ? fraction : fraction | (1n << 52n)
  const power = biased === 0 ? -1074 : biased - 1075
  // m × 2^-k is m × 5^k / 10^k.
  return power >= 0
    ? { digits: mantissa << BigInt(power), exponent: 0 }
    : { digits: mantissa * 5n ** BigInt(-power), exponent: power }
}

/** `digits × 10^exponent` rounded to an integer, half to even. */
const roundHalfEven = (digits: bigint, exponent: number): bigint => {
  if (exponent >= 0) return digits * 10n ** BigInt(exponent)
  const unit = 10n ** BigInt(-exponent)
  const quotient = digits / unit
  const twice = (digits % unit) * 2n
  if (twice > unit || (twice === unit && quotient % 2n === 1n)) {
    return quotient + 1n
  }
  return quotient
}

/** Whether the sign bit is set: true for -0 and for every negative. */
const negative = (x: number): boolean => x < 0 || Object.is(x, -0)

/** The shortest digits that read back as |x| (no trailing zeros), and where
 * the point goes: |x| is `0.digits × 10^point`. Python's `repr` and
 * JavaScript's `String` pick the same digits; only the layout differs. */
const shortestDigits = (
  x: number,
): { readonly digits: string; readonly point: number } => {
  if (x === 0) return { digits: '0', point: 1 }
  const [mantissa = '', exponent = '0'] = Math.abs(x).toExponential().split('e')
  return {
    digits: mantissa.replace('.', ''),
    point: Number(exponent) + 1,
  }
}

/** Python's exponent: a sign and at least two digits ("e+06", "e-300"). */
const pyExponent = (exponent: number): string =>
  `e${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`

/** The exceptions the Python engine let through, and that the port throws
 * in the same places. The message starts with Python's name for it. */
type PythonException =
  | 'OverflowError'
  | 'ValueError'
  | 'TypeError'
  | 'InvalidOperation'
  | 'KeyError'
  | 'AttributeError'
  | 'IndexError'

export const pythonError = (
  name: PythonException,
  message: string,
): RangeError | TypeError =>
  name === 'TypeError'
    ? new TypeError(`${name}: ${message}`)
    : new RangeError(`${name}: ${message}`)

// Python's arithmetic and number formatting, where JavaScript's differs. A `number` stands for a Python float and a
// `bigint` for a Python int.

// Neumaier compensation keeps small contributions in ranking totals.
export const pySum = (items: Iterable<number>): number => {
  let total = 0
  let compensation = 0
  for (const item of items) {
    const next = total + item
    compensation +=
      Math.abs(total) >= Math.abs(item)
        ? total - next + item
        : item - next + total
    total = next
  }
  return Number.isFinite(compensation) ? total + compensation : total
}

const requireInteger = (n: number, what: string): void => {
  if (!Number.isSafeInteger(n)) {
    throw pythonError('TypeError', `${what} must be an integer, got ${n}`)
  }
}

/** Python's `round(x)`: the nearest integer, ties to even. */
export function pyRound(x: number): number
/** Python's `round(x, ndigits)`: ties to even on the exact binary value, so
 * `pyRound(0.125, 2)` is 0.12 and `pyRound(2.675, 2)` is 2.67. */
export function pyRound(x: number, ndigits: number): number
export function pyRound(x: number, ndigits?: number): number {
  if (ndigits === undefined) {
    if (Number.isNaN(x)) {
      throw pythonError('ValueError', 'cannot convert float NaN to integer')
    }
    if (!Number.isFinite(x)) {
      throw pythonError(
        'OverflowError',
        'cannot convert float infinity to integer',
      )
    }
    const { digits, exponent } = exactDecimal(x)
    const n = Number(roundHalfEven(digits, exponent))
    return n === 0 ? 0 : x < 0 ? -n : n
  }
  requireInteger(ndigits, 'ndigits')
  if (!Number.isFinite(x) || ndigits > 323) return x
  if (ndigits < -308) return negative(x) ? -0 : 0
  const { digits, exponent } = exactDecimal(x)
  const rounded = Number(
    `${roundHalfEven(digits, exponent + ndigits)}e${-ndigits}`,
  )
  if (!Number.isFinite(rounded)) {
    throw pythonError('OverflowError', 'rounded value too large to represent')
  }
  return negative(x) ? -rounded : rounded
}

const nonFinite = (x: number): string =>
  Number.isNaN(x) ? 'nan' : x > 0 ? 'inf' : '-inf'

/** `0.digits × 10^point` written out without an exponent. */
const positional = (digits: string, point: number): string => {
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`
  if (point >= digits.length) return digits + '0'.repeat(point - digits.length)
  return `${digits.slice(0, point)}.${digits.slice(point)}`
}

/** Python's `f"{x:.{decimals}f}"`: ties to even on the exact binary value,
 * so `pyFixed(1.25, 1)` is "1.2", and a negative that rounds to zero keeps
 * its sign ("-0.0"). */
export const pyFixed = (x: number, decimals: number): string => {
  requireInteger(decimals, 'precision')
  if (!Number.isFinite(x)) return nonFinite(x)
  const { digits, exponent } = exactDecimal(x)
  const text = roundHalfEven(digits, exponent + decimals)
    .toString()
    .padStart(decimals + 1, '0')
  const sign = negative(x) ? '-' : ''
  return decimals === 0
    ? sign + text
    : `${sign}${text.slice(0, -decimals)}.${text.slice(-decimals)}`
}

/** Python's `f"{x:g}"` (or `f"{x:.{precision}g}"`): `precision` significant
 * digits, ties to even, trailing zeros dropped, and the exponent form below
 * 1e-4 or from 10^precision up. `pyFormatG(4.5)` is "4.5"; `pyFormatG(5)`
 * is "5". */
export const pyFormatG = (x: number, precision = 6): string => {
  requireInteger(precision, 'precision')
  if (!Number.isFinite(x)) return nonFinite(x)
  const sign = negative(x) ? '-' : ''
  if (x === 0) return `${sign}0`
  const wanted = Math.max(precision, 1)
  const exact = exactDecimal(x)
  const all = exact.digits.toString()
  let point = all.length + exact.exponent
  let digits = all
  if (all.length > wanted) {
    digits = roundHalfEven(exact.digits, wanted - all.length).toString()
    if (digits.length > wanted) {
      // 9.9999995 to 6 digits is 10.0000: one more digit before the point.
      point += 1
      digits = digits.slice(0, wanted)
    }
  }
  digits = digits.replace(/0+$/, '')
  if (point <= -4 || point > wanted) {
    const fraction = digits.length > 1 ? `.${digits.slice(1)}` : ''
    return `${sign}${digits.slice(0, 1)}${fraction}${pyExponent(point - 1)}`
  }
  return sign + positional(digits, point)
}

/** Python's `repr(x)` (and `str(x)`) of a float: "4.0", "1e-05", "1e+16",
 * "0.1", "nan". */
export const pyRepr = (x: number): string => {
  if (!Number.isFinite(x)) return nonFinite(x)
  const sign = negative(x) ? '-' : ''
  const { digits, point } = shortestDigits(x)
  if (point <= -4 || point > 16) {
    const fraction = digits.length > 1 ? `.${digits.slice(1)}` : ''
    return `${sign}${digits.slice(0, 1)}${fraction}${pyExponent(point - 1)}`
  }
  const text = positional(digits, point)
  return sign + (text.includes('.') ? text : `${text}.0`)
}

/** Python's `f"{n:,}".replace(",", ".")`: 3104 is "3.104". */
export const thousandsDot = (n: number | bigint): string => {
  if (typeof n === 'number') requireInteger(n, 'thousandsDot')
  const value = BigInt(n)
  const sign = value < 0n ? '-' : ''
  const digits = (value < 0n ? -value : value).toString()
  return sign + digits.replace(/\B(?=(?:\d{3})+$)/g, '.')
}

/** Python's `str(Decimal(str(x)).quantize(Decimal("0.01"),
 * rounding=ROUND_DOWN)).replace(".", ",")`: two decimals, cut and not
 * rounded, so 0.799 is "0,79". Like Decimal, it refuses an infinity and a
 * result of more than 28 digits. */
export const truncate2 = (x: number): string => {
  if (Number.isNaN(x)) return 'NaN'
  if (!Number.isFinite(x)) {
    throw pythonError('InvalidOperation', 'quantize of an infinity')
  }
  const { digits, point } = shortestDigits(x)
  const shift = point - digits.length + 2
  const coefficient =
    shift >= 0
      ? BigInt(digits) * 10n ** BigInt(shift)
      : BigInt(digits) / 10n ** BigInt(-shift)
  const text = coefficient.toString().padStart(3, '0')
  if (coefficient.toString().length > 28) {
    throw pythonError('InvalidOperation', 'quantize result has too many digits')
  }
  return `${negative(x) ? '-' : ''}${text.slice(0, -2)},${text.slice(-2)}`
}

// The fato_id [factId] of a Fato: the table and a hash of Python's `str()` of each value. `str(4.0)` is "4.0" where
// `String(4)` is "4", and `node:sqlite` hands a REAL 4.0 back as 4, so every value says which Python type it had.

/** A Python int. */
export interface PyInt {
  readonly int: number | bigint
}

/** A Python float. */
export interface PyFloat {
  readonly float: number
}

/** A value as the Python engine had it: str (also a date, already as
 * "2026-11-20"), bool, None, int or float. A bare number is not allowed:
 * the call site says which one it was. */
export type PyValue = string | boolean | null | PyInt | PyFloat

export const pyInt = (int: number | bigint): PyInt => ({ int })
export const pyFloat = (float: number): PyFloat => ({ float })

/** Python's `str(value)`. */
export const pyStr = (value: PyValue): string => {
  if (value === null) return 'None'
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? 'True' : 'False'
  if ('float' in value) return pyRepr(value.float)
  if (typeof value.int === 'number' && !Number.isSafeInteger(value.int)) {
    throw pythonError('TypeError', `not an int: ${value.int}`)
  }
  return BigInt(value.int).toString()
}

/** The ID of a Fato, stable across rebuilds: the table and the first 12 hex
 * digits of the SHA-1 of the values' `str()`, joined by U+001F, with None
 * as empty (`banco/__init__.py` `fato_id`). */
export const factId = (
  table: string,
  ...values: readonly PyValue[]
): string => {
  const content = values
    .map((value) => (value === null ? '' : pyStr(value)))
    .join('\u001f')
  if (!content.isWellFormed()) {
    // Python's `encode()` refuses a lone surrogate; TextEncoder would hash
    // U+FFFD in its place.
    throw pythonError('ValueError', 'a fact value has a lone surrogate')
  }
  const hash = createHash('sha1').update(content, 'utf8').digest('hex')
  return `${table}:${hash.slice(0, 12)}`
}

// Python's parsers where JavaScript's accept other text: `float()` and `date.fromisoformat()`.

/** What `float()` strips: Python's whitespace, except U+001C to U+001F,
 * which it only takes as whitespace past ASCII. */
const FLOAT_SPACE =
  /^[\t\n\v\f\r \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\t\n\v\f\r \x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/gu

const DECIMAL_DIGIT = /\p{Nd}/u

/** A decimal digit of any script as its ASCII digit, as `float()` reads
 * it: the digits of a script come in runs of ten from zero. */
const asciiDigit = (char: string): string => {
  let cp = char.codePointAt(0) ?? 0
  const at = cp
  while (DECIMAL_DIGIT.test(String.fromCodePoint(cp - 1))) cp -= 1
  return String((at - cp) % 10)
}

const DIGITS = '[0-9](?:_?[0-9])*'
const FLOAT = new RegExp(
  `^[+-]?(?:(?:${DIGITS}(?:\\.(?:${DIGITS})?)?|\\.${DIGITS})(?:[eE][+-]?${DIGITS})?|inf(?:inity)?|nan)$`,
  'i',
)

/** Python's `float(text)` of a str: surrounding whitespace, digits of any
 * script, "_" between digits, "inf", "infinity" and "nan" in any case. A
 * text Python refuses throws its `ValueError`. */
export const pyParseFloat = (text: string): number => {
  const ascii = text
    .replace(FLOAT_SPACE, '')
    .replace(/\p{Nd}/gu, (d) => (/[0-9]/.test(d) ? d : asciiDigit(d)))
  if (!FLOAT.test(ascii))
    throw pythonError(
      'ValueError',
      `could not convert string to float: ${pyReprStr(text)}`,
    )
  const lower = ascii.toLowerCase().replaceAll('_', '')
  const sign = lower.startsWith('-') ? -1 : 1
  const unsigned = lower.replace(/^[+-]/, '')
  if (unsigned.startsWith('inf')) return sign * Number.POSITIVE_INFINITY
  if (unsigned === 'nan') return Number.NaN
  return Number(lower)
}

const INT = /^[+-]?[0-9](?:_?[0-9])*$/

/** Python's `int(text)` of a str in base 10 (whitespace around, digits of
 * any script, "_" between digits), or null where Python raises
 * ValueError. */
export const pyParseInt = (text: string): number | null => {
  const ascii = text
    .replace(FLOAT_SPACE, '')
    .replace(/\p{Nd}/gu, (d) => (/[0-9]/.test(d) ? d : asciiDigit(d)))
  return INT.test(ascii) ? Number(ascii.replaceAll('_', '')) : null
}

const isLeap = (year: number) =>
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)

/** A real date of the proleptic Gregorian calendar, years 1 to 9999, as
 * `datetime.date` takes it. */
export const isValidDate = (year: number, month: number, day: number) =>
  year >= 1 &&
  year <= 9999 &&
  month >= 1 &&
  month <= 12 &&
  day >= 1 &&
  day <= daysIn(year, month)

const daysIn = (year: number, month: number) =>
  month === 2
    ? isLeap(year)
      ? 29
      : 28
    : [4, 6, 9, 11].includes(month)
      ? 30
      : 31

/** Days from 1970-01-01 to a proleptic Gregorian date, and back (Howard
 * Hinnant's civil algorithms), free of `Date`'s two-digit years. */
const daysFromCivil = (year: number, month: number, day: number): number => {
  const y = month <= 2 ? year - 1 : year
  const era = Math.floor(y / 400)
  const yoe = y - era * 400
  const doy =
    Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146_097 + doe - 719_468
}

const civilFromDays = (days: number): [number, number, number] => {
  const z = days + 719_468
  const era = Math.floor(z / 146_097)
  const doe = z - era * 146_097
  const yoe = Math.floor(
    (doe -
      Math.floor(doe / 1460) +
      Math.floor(doe / 36_524) -
      Math.floor(doe / 146_096)) /
      365,
  )
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1
  const month = mp < 10 ? mp + 3 : mp - 9
  return [yoe + era * 400 + (month <= 2 ? 1 : 0), month, day]
}

/** Monday = 0, as `date.weekday()`; 1970-01-01 was a Thursday. */
const weekday = (days: number) => (((days + 3) % 7) + 7) % 7

/** The date of an ISO week date, or null when the week or the day is out
 * of range (CPython's `iso_to_ymd`). */
const fromIsoWeek = (
  year: number,
  week: number,
  day: number,
): [number, number, number] | null => {
  const first = daysFromCivil(year, 1, 1)
  const firstWeekday = weekday(first)
  if (week <= 0 || week >= 53) {
    const long = firstWeekday === 3 || (firstWeekday === 2 && isLeap(year))
    if (!(week === 53 && long)) return null
  }
  if (day <= 0 || day >= 8) return null
  const monday = first - firstWeekday + (firstWeekday > 3 ? 7 : 0)
  return civilFromDays(monday + (week - 1) * 7 + day - 1)
}

/** Whether Python 3.12's `date.fromisoformat(text)` takes it:
 * "2026-11-20", "20261120", "2026-W47" and "2026-W47-5" (with or without
 * the hyphens), of 7, 8 or 10 bytes, a valid date from year 1 to 9999.
 * Like CPython, it reads no further than the date it found, so
 * "20261120xx" passes. */
export const isIsoDate = (text: string): boolean => pyIsoDate(text) !== null

/** Python 3.12's `date.fromisoformat(text).isoformat()`: the date as
 * "2026-11-20", or null where Python raises ValueError ("20261120" and
 * "2026-W47-5" are 2026-11-20). */
export const pyIsoDate = (text: string): string | null => {
  const length = Buffer.byteLength(text, 'utf8')
  if (length !== 7 && length !== 8 && length !== 10) return null
  if (!text.isWellFormed()) return null
  const digits = (from: number, count: number): number | null => {
    const part = text.slice(from, from + count)
    return /^[0-9]+$/.test(part) && part.length === count ? Number(part) : null
  }
  let at = 0
  const year = digits(at, 4)
  if (year === null) return null
  at += 4
  const hyphens = text[at] === '-'
  if (hyphens) at += 1
  let ymd: [number, number, number] | null
  if (text[at] === 'W') {
    at += 1
    const week = digits(at, 2)
    if (week === null) return null
    at += 2
    let day = 1
    if (Buffer.byteLength(text.slice(0, at), 'utf8') < length) {
      if (hyphens && text[at++] !== '-') return null
      const read = digits(at, 1)
      if (read === null) return null
      day = read
    }
    ymd = fromIsoWeek(year, week, day)
  } else {
    const month = digits(at, 2)
    if (month === null) return null
    at += 2
    if (hyphens && text[at++] !== '-') return null
    const day = digits(at, 2)
    if (day === null) return null
    ymd = [year, month, day]
  }
  if (ymd === null) return null
  const [y, m, d] = ymd
  if (
    !(y >= 1 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m))
  )
    return null
  const pad = (n: number, width: number) => String(n).padStart(width, '0')
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`
}

// Python's ordering of tuples, for sort keys. A `number` stands for a float (or an int that fits one exactly), a
// `bigint` for any int, and a boolean for the int it is in Python.

export type PyOrderable =
  | number
  | bigint
  | string
  | boolean
  | null
  | readonly PyOrderable[]

type Numeric = number | bigint | boolean

const isNumeric = (value: PyOrderable): value is Numeric =>
  typeof value === 'number' ||
  typeof value === 'bigint' ||
  typeof value === 'boolean'

const asNumber = (value: Numeric): number | bigint =>
  typeof value === 'boolean' ? (value ? 1n : 0n) : value

/** -1, 0 or 1 for an int against a float, exactly; NaN for a NaN. */
const compareIntFloat = (int: bigint, float: number): number => {
  if (Number.isNaN(float)) return Number.NaN
  if (!Number.isFinite(float)) return float > 0 ? -1 : 1
  const floor = BigInt(Math.floor(float))
  if (int < floor) return -1
  if (int > floor) return 1
  return Number.isInteger(float) ? 0 : -1
}

/** Python's numeric comparison: NaN when unordered (a NaN). */
const compareNumbers = (a: Numeric, b: Numeric): number => {
  const x = asNumber(a)
  const y = asNumber(b)
  if (typeof x === 'bigint' && typeof y === 'bigint') {
    return x < y ? -1 : x > y ? 1 : 0
  }
  if (typeof x === 'bigint') return compareIntFloat(x, y as number)
  if (typeof y === 'bigint') return -compareIntFloat(y, x)
  if (Number.isNaN(x) || Number.isNaN(y)) return Number.NaN
  return x < y ? -1 : x > y ? 1 : 0
}

/** Strings by code point, as Python compares them. JavaScript's `<` compares
 * UTF-16 units, which puts U+10000 and up before U+E000–U+FFFF. */
const compareStrings = (a: string, b: string): number => {
  const length = Math.min(a.length, b.length)
  for (let i = 0; i < length; i++) {
    const x = a.charCodeAt(i)
    const y = b.charCodeAt(i)
    if (x !== y) {
      // A surrogate (D800–DFFF) belongs above E000–FFFF.
      const surrogateX = x >= 0xd800 && x <= 0xdfff
      const surrogateY = y >= 0xd800 && y <= 0xdfff
      if (surrogateX !== surrogateY) return surrogateX ? 1 : -1
      return x < y ? -1 : 1
    }
  }
  return a.length < b.length ? -1 : a.length > b.length ? 1 : 0
}

const isTuple = (value: PyOrderable): value is readonly PyOrderable[] =>
  Array.isArray(value)

const kind = (value: PyOrderable): string =>
  value === null
    ? 'NoneType'
    : isTuple(value)
      ? 'tuple'
      : isNumeric(value)
        ? 'number'
        : typeof value

/** Python's `a == b` for these values. */
const equal = (a: PyOrderable, b: PyOrderable): boolean => {
  if (isNumeric(a) && isNumeric(b)) return compareNumbers(a, b) === 0
  if (typeof a === 'string' && typeof b === 'string') return a === b
  if (a === null || b === null) return a === b
  if (isTuple(a) && isTuple(b)) {
    return a.length === b.length && a.every((x, i) => equal(x, b[i] ?? null))
  }
  return false
}

/** -1, 0 or 1 as Python orders two values: NaN when neither `<` nor `>` holds
 * (a NaN), a TypeError when Python refuses to order them. */
const order = (a: PyOrderable, b: PyOrderable): number => {
  if (isNumeric(a) && isNumeric(b)) return compareNumbers(a, b)
  if (typeof a === 'string' && typeof b === 'string') {
    return compareStrings(a, b)
  }
  if (isTuple(a) && isTuple(b)) {
    const length = Math.min(a.length, b.length)
    for (let i = 0; i < length; i++) {
      const x = a[i] ?? null
      const y = b[i] ?? null
      if (!equal(x, y)) return order(x, y)
    }
    return a.length < b.length ? -1 : a.length > b.length ? 1 : 0
  }
  throw pythonError(
    'TypeError',
    `'<' not supported between instances of '${kind(a)}' and '${kind(b)}'`,
  )
}

/**
 * Python's ordering of two tuples: -1, 0 or 1, as `(a > b) - (a < b)`. The
 * first pair that is not equal decides; a NaN there makes the tuples tie, as
 * in Python. Mixing a str and a number at the deciding index, or None with
 * anything else, throws Python's TypeError.
 *
 * For `sorted(..., key=..., reverse=True)`, sort with the comparator
 * inverted, never sort and then reverse: Python keeps ties in input order
 * both ways.
 */
export const compareTuple = (
  a: readonly PyOrderable[],
  b: readonly PyOrderable[],
): -1 | 0 | 1 => {
  const result = order(a, b)
  return result < 0 ? -1 : result > 0 ? 1 : 0
}

// The imports compare instants as fixed-width UTC text. Date handles the offset and day rollover, but the last
// three fractional digits matter too.
const instant =
  /^(\d{4}-?\d{2}-?\d{2}|\d{4}-?W\d{2}(?:-?\d)?)(?:[T ]([01]\d|2[0-3])(?::?([0-5]\d)(?::?([0-5]\d))?)?(?:[.,](\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/u

export const pyIsoInstantUtc = (text: string): string | null => {
  const match = instant.exec(text)
  if (!match) return null
  const [
    ,
    date,
    hour = '00',
    minute = '00',
    second = '00',
    digits = '',
    offset = 'Z',
  ] = match
  const day = pyIsoDate(date!)
  if (!day) return null
  const zone = offset.length === 3 ? offset + ':00' : offset
  const time = Date.parse(`${day}T${hour}:${minute}:${second}${zone}`)
  if (!Number.isFinite(time)) return null
  const utc = new Date(time).toISOString()
  if (utc.length !== 24 || utc.startsWith('0000')) return null
  return `${utc.slice(0, 19)}.${digits.slice(0, 6).padEnd(6, '0')}+00:00`
}

// RSS dates refer to the day in the feed's timezone, even near midnight.
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const timestamp =
  /^(?:[a-z]{3},?\s+)?(\d{1,2})[ -]([a-z]{3,})[ -](\d{2}|\d{4})\s+(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:\s*(?:[+-](?:[01]\d|2[0-3])[0-5]\d|[a-z]+))?$/iu

export const pyEmailDate = (text: string): string | null => {
  const match = timestamp.exec(text.trim())
  if (!match) return null
  const [, day, name, digits] = match
  const month = months.indexOf(name!.slice(0, 3).toLowerCase()) + 1
  let year = Number(digits)
  if (digits!.length === 2) year += year > 68 ? 1900 : 2000
  if (!isValidDate(year, month, Number(day))) return null
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${day!.padStart(2, '0')}`
}
