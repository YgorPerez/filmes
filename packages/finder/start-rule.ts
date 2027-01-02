// Which file a play starts with (#6240, #6247, #6248). A ready file as high as the
// play needs starts at once, whatever a higher one still does. A lower one waits
// while a file that high may still open, until the deadline of the tap: slow does
// not mean absent. Only files in the play's own language count, and nobody waits
// for one that the network does not carry. The app has the same rule in
// StartRule.kt, and start-rule-golden.json tells both. The page of the TV runs this
// on Chromium 68, which has no `flat` nor `flatMap`.

/** The height that is enough for a play where nobody asked for more. */
export const ENOUGH_HEIGHT = 1080

export type StartFile = {
  /** `waiting`: it may still open, begun or not. */
  state: 'ready' | 'waiting' | 'failed'
  /** 0 when nobody knows it: never high enough by itself. */
  height: number
  /** Known to speak the language that the play looks for. */
  hers: boolean
  /** More than the network carries. */
  heavy?: boolean
}

/** The height a play needs: the one she `picked`, or what is enough within its
 * `limits` (the device's, the profile's). The height that played last is none. */
export const neededHeight = (
  picked: number | undefined,
  ...limits: (number | undefined)[]
) =>
  picked ||
  Math.min(ENOUGH_HEIGHT, ...limits.filter((limit) => !!limit).map(Number))

/** The place, among `files` in their ranking, of the one that starts now. None
 * while the play still waits, or when only a heavy file or one in another
 * language is ready: each player keeps its own wait for those. `left`: the time
 * until the deadline of the tap. */
export function startsNow(
  files: readonly StartFile[],
  needed: number,
  left: number,
): number | undefined {
  const fits = ({ hers, heavy }: StartFile) => hers && !heavy
  const isHigh = ({ height }: StartFile) => height >= needed
  const starts = (file: StartFile) => file.state === 'ready' && fits(file)
  const high = files.findIndex((file) => starts(file) && isHigh(file))
  if (high >= 0) return high
  const mayRise = files.some(
    (file) => file.state === 'waiting' && fits(file) && isHigh(file),
  )
  const ready = files.findIndex(starts)
  return (mayRise && left > 0) || ready < 0 ? undefined : ready
}
