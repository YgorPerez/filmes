import { isValidDate } from './parse.ts'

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
