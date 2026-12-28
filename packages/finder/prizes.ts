// "Prêmios e crítica" on a title's page (#4526), for the site, the phone and
// the TV: a seal for each prize or list and a meter for each critics' score.
// seals.json holds the drawings, all ours and none a brand's own mark: each is
// a list of strokes on one grid. finder-assets.ts draws them into the APK.
import drawn from './seals.json' with { type: 'json' }

/** A prize the title won or was nominated for, or a list it is on. `id` is
 * its Wikidata's. */
export type TitlePrize = {
  readonly id: string
  readonly name: string
  readonly kind: 'win' | 'nomination' | 'list'
}

/** A critics' score, from 0 to 100. */
export type TitleScore = {
  /** "Rotten Tomatoes", "Metacritic". */
  readonly source: string
  readonly score: number
}

type Named = { readonly id: string; readonly name: string }

/** The prizes of the engine's page, then its lists. */
export const titlePrizes = (page: {
  readonly awards: readonly (Named & { readonly won: boolean })[]
  readonly curatedLists: readonly Named[]
}): TitlePrize[] => [
  ...page.awards.map(({ id, name, won }) => ({
    id,
    name,
    kind: won ? ('win' as const) : ('nomination' as const),
  })),
  ...page.curatedLists.map(({ id, name }) => ({
    id,
    name,
    kind: 'list' as const,
  })),
]

export const titleScores = (page: {
  readonly critics: readonly TitleScore[]
}): TitleScore[] => page.critics.map(({ source, score }) => ({ source, score }))

export type SealName = keyof typeof drawn.seals

export const sealNames = Object.keys(drawn.seals) as SealName[]

const OWN: Readonly<Record<string, string>> = drawn.prizes

/** The drawing of a prize or a list; one with none of its own takes the
 * star. */
export const sealOf = (id: string) => (OWN[id] ?? 'star') as SealName

export const SEAL_BOX = `0 0 ${drawn.size} ${drawn.size}`
export const SEAL_STROKE = drawn.stroke
export const sealPaths = (seal: SealName): readonly string[] =>
  drawn.seals[seal]

/** The seal as a white picture, for the APK's assets. */
export const sealSvg = (seal: SealName) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SEAL_BOX}" fill="none" stroke="white" stroke-width="${SEAL_STROKE}" stroke-linecap="round" stroke-linejoin="round">` +
  sealPaths(seal)
    .map((d) => `<path d="${d}"/>`)
    .join('') +
  '</svg>'

const KINDS: Readonly<Record<TitlePrize['kind'], string>> = {
  win: 'Venceu',
  nomination: 'Indicação',
  list: 'Lista',
}

const sealView = ({ id, name, kind }: TitlePrize) => ({
  id,
  name,
  kind,
  seal: sealOf(id),
  /** Over the name: a win, a nomination and a list differ in words too. */
  words: KINDS[kind],
  /** What a screen reader hears. */
  spoken: `${KINDS[kind]}: ${name}`,
})

/** Rotten Tomatoes' score is a share of the critics, Metacritic's a mean. */
function meterView({ source, score }: TitleScore) {
  const unit = source === 'Rotten Tomatoes' ? '%' : ''
  const number = `${score}${unit}`
  const scale = `de 0 a 100${unit}`
  return {
    source,
    score,
    number,
    scale,
    spoken: `${source}: ${number}, ${scale}`,
  }
}

export type SealView = ReturnType<typeof sealView>
export type MeterView = ReturnType<typeof meterView>

function titleOf(prizes: number, scores: number) {
  if (prizes && scores) return 'Prêmios e crítica'
  if (prizes) return 'Prêmios e listas'
  return scores ? 'Crítica' : undefined
}

/** The strip's words; without a title, the page has no strip. */
export const prizesStrip = (
  prizes: readonly TitlePrize[] = [],
  scores: readonly TitleScore[] = [],
) => ({
  title: titleOf(prizes.length, scores.length),
  seals: prizes.map(sealView),
  meters: scores.map(meterView),
})
