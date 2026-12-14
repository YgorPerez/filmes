import { pyIsoDate } from './parse.ts'

// The imports compare instants as fixed-width UTC text. Date handles the
// offset and day rollover, but the last three fractional digits matter too.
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
