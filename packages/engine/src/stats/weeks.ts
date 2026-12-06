// ISO weeks of the Estatísticas' calendar (#614): a week runs Monday to
// Sunday and belongs to the year of its Thursday, as Letterboxd counts its
// streaks.

const DAY = 86_400_000

const utc = (date: string): number => Date.parse(`${date}T00:00:00Z`)

/** 0 for Monday to 6 for Sunday. */
export const weekday = (date: string): number =>
  (new Date(utc(date)).getUTCDay() + 6) % 7

/** The Monday of the day's week, in ms since the epoch. */
export const mondayOf = (date: string): number =>
  utc(date) - weekday(date) * DAY

/** Whether `next` is the week right after `previous`, both Mondays. */
export const followsWeek = (previous: number, next: number): boolean =>
  next - previous === 7 * DAY

/** `2024-W01` for 2024-01-01. */
export const isoWeek = (date: string): string => {
  const thursday = new Date(mondayOf(date) + 3 * DAY)
  const year = thursday.getUTCFullYear()
  const jan4 = `${year}-01-04`
  const week = (mondayOf(date) - mondayOf(jan4)) / (7 * DAY) + 1
  return `${year}-W${String(week).padStart(2, '0')}`
}
