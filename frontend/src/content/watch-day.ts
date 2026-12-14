// The day of a watch as its forms write it (#923): dd/mm/aaaa, whatever the
// browser's language, not the browser's own date field. Shared by the
// pages and the server, so nothing here imports the engine.

const DAY = /^\d{4}-\d{2}-\d{2}$/
const BR_DAY = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/

/** A day of the calendar, `YYYY-MM-DD`, from dd/mm/aaaa or ISO; undefined
 * when it is neither or no such day (31/02). */
export function dayOf(text: string): string | undefined {
  const br = BR_DAY.exec(text)
  const iso = br
    ? `${br[3]}-${br[2]?.padStart(2, '0')}-${br[1]?.padStart(2, '0')}`
    : text
  if (!DAY.test(iso)) return undefined
  const date = new Date(`${iso}T00:00:00Z`)
  return date.toISOString().slice(0, 10) === iso ? iso : undefined
}

/** `YYYY-MM-DD` as the form shows it: dd/mm/aaaa. */
export const brDay = (iso: string): string => {
  const [year, month, day] = iso.split('-')
  return `${day}/${month}/${year}`
}
