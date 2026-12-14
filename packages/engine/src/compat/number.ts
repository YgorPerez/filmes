// Python's arithmetic and number formatting, where JavaScript's differs.
// A `number` stands for a Python float and a `bigint` for a Python int.
import {
  exactDecimal,
  negative,
  pyExponent,
  roundHalfEven,
  shortestDigits,
} from './exact.ts'
import { pythonError } from './python-error.ts'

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
