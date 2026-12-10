// The request on the Cartaz's shelf label: what the Dono asked for. The
// engine's reading (`request.parts`) also carries the IMDb floor, which
// holds for every Recomendação (AGENTS.md, Nota mínima): it is no limit
// of this night, so the label and the empty Cartaz leave it out (#277).
// A Nota mínima she asked is hers, and the label says it (#1092).

/** A time as the engine writes it: "20min", "2h", "1h30". */
const TIME = String.raw`\d+h(?:\d{2})?|\d+min`
const MOST = new RegExp(`^até (${TIME})$`, 'u')
const LEAST = new RegExp(`^pelo menos (${TIME})$`, 'u')
const BOTH = new RegExp(`^de (?:${TIME}) a (?:${TIME})$`, 'u')

/** The duration limit ("até 20min", "pelo menos 1h30", "de 1h30 a 2h"),
 * not a year's ("até 1999"). */
const isDuration = (part: string) =>
  MOST.test(part) || LEAST.test(part) || BOTH.test(part)

/** The two ends of the duration said once (#1298): "até 2h" and "pelo
 * menos 1h30" are "de 1h30 a 2h", as the bar by Recomendar says them. */
export const joinDurations = (parts: readonly string[]): string[] => {
  const most = parts.map((p) => MOST.exec(p)?.[1]).find(Boolean)
  const least = parts.map((p) => LEAST.exec(p)?.[1]).find(Boolean)
  if (!most || !least) return [...parts]
  return parts.flatMap((part) => {
    if (MOST.test(part)) return [`de ${least} a ${most}`]
    return LEAST.test(part) ? [] : [part]
  })
}

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()

/** An acrescentar the label already says (#1352): its words are one of
 * the label's items ("leve"), or each time in it ("mais curto, até 1h40")
 * is in a duration item ("até 1h40"), so the label would say it twice. */
export const echoes = (words: string, items: readonly string[]): boolean => {
  if (items.map(fold).includes(fold(words))) return true
  const times = fold(words).match(new RegExp(TIME, 'gu')) ?? []
  const durations = items.filter(isDuration).map(fold)
  return (
    times.length > 0 &&
    times.every((time) =>
      durations.some((item) => item.split(/\s+/u).includes(time)),
    )
  )
}

/** Words a request says around what it asks: no fact of the night. */
const FILLER = new Set([
  'a',
  'o',
  'um',
  'uma',
  'algo',
  'alguma',
  'coisa',
  'filme',
  'filmes',
  'serie',
  'de',
  'do',
  'da',
  'pra',
  'para',
  'e',
  'com',
  'hoje',
  'que',
  'seja',
  'quero',
  'queremos',
  'ver',
])

/** What she wrote, when the label already says all of it (#1407): each
 * word but the filler is a word of the label, or it echoes it. Then the
 * label says the night once, and her note does not repeat it. */
export const repeatsLabel = (
  words: string,
  items: readonly string[],
): boolean => {
  if (echoes(words, items)) return true
  const label = new Set(fold(items.join(' ')).split(/[^\p{L}\p{N}]+/u))
  const said = fold(words)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '' && !FILLER.has(word))
  return said.length > 0 && said.every((word) => label.has(word))
}

/** The parts of the request the Dono asked for, in order: all but the
 * floor (`floor`), the duration said once. */
export const askedParts = (request: {
  readonly parts: readonly string[]
  readonly floor?: string
}) => joinDurations(request.parts.filter((part) => part !== request.floor))

const IN_WORDS = [
  '',
  '',
  'dois',
  'três',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
  'dez',
]

/** The shelf label of a Session outside the Cartaz (Contar), the same as
 * the Cartaz's (#272): who, as the engine's `requestWho` says it ("Você",
 * "Iara", "Vocês quatro"), the duration, the Climas, the other
 * Restrições. `constraints` are the Session's labels, the duration
 * first. */
export const sessionLabel = (s: {
  attendees: readonly { name: string; owner: boolean }[]
  moods: readonly string[]
  constraints: readonly string[]
}): string[] => {
  const [only] = s.attendees
  const who =
    s.attendees.length === 1 && only
      ? only.owner
        ? 'Você'
        : only.name
      : `Vocês ${IN_WORDS[s.attendees.length] ?? s.attendees.length}`
  const constraints = joinDurations(s.constraints)
  return [
    who,
    ...constraints.filter(isDuration),
    ...s.moods,
    ...constraints.filter((c) => !isDuration(c)),
  ]
}
