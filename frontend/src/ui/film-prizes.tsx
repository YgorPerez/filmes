import {
  prizesStrip,
  SEAL_BOX,
  SEAL_STROKE,
  sealPaths,
  type MeterView,
  type SealView,
  type TitlePrize,
  type TitleScore,
} from '@filmes/finder/prizes'
import { useId, type ReactNode } from 'react'

// "Prêmios e crítica" on a title's page (#4526): one strip of tiles that wraps in the width it is given, a seal for each
// prize or list and a meter for each critics' score. The pictures are decoration: the words under each say the same. The
// app's is `packages/finder/title-prizes.tsx`.

const Tile = ({
  picture,
  small,
  name,
}: {
  picture: ReactNode
  small: string
  name: string
}) => (
  <li className="flex w-26 flex-col items-center gap-1 text-center">
    <div
      aria-hidden
      className="flex h-16 w-full flex-col items-center justify-center"
    >
      {picture}
    </div>
    <span className="text-caption text-fg-2">{small}</span>
    <span className="text-control-s text-balance">{name}</span>
  </li>
)

/** A win is a full medal with its ribbon, a nomination a ring, a list a
 * square. */
const FRAMES: Readonly<Record<SealView['kind'], string>> = {
  win: 'rounded-full bg-fg text-canvas',
  nomination: 'rounded-full border-2 border-line-strong',
  list: 'rounded-md bg-sunken',
}

const Seal = ({ kind, seal }: Pick<SealView, 'kind' | 'seal'>) => (
  <div data-kind={kind} className="relative flex justify-center">
    {kind === 'win' && (
      <div className="absolute top-9 flex gap-1">
        <span className="h-6 w-3 rotate-16 bg-line-strong" />
        <span className="h-6 w-3 -rotate-16 bg-line-strong" />
      </div>
    )}
    <div
      className={`relative flex size-13 items-center justify-center ${FRAMES[kind]}`}
    >
      <svg
        data-seal={seal}
        viewBox={SEAL_BOX}
        fill="none"
        stroke="currentColor"
        strokeWidth={SEAL_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-8"
      >
        {sealPaths(seal).map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </div>
  </div>
)

const Meter = ({ score }: Pick<MeterView, 'score'>) => (
  <div className="h-2.5 w-full overflow-hidden rounded-full border border-line-strong bg-sunken">
    <div className="h-full bg-fg" style={{ width: `${score}%` }} />
  </div>
)

export function TitlePrizes({
  prizes,
  scores,
}: {
  prizes: readonly TitlePrize[]
  scores: readonly TitleScore[]
}) {
  const heading = useId()
  const { title, seals, meters } = prizesStrip(prizes, scores)
  if (!title) return null
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2">
      <h2 id={heading} className="text-title-m">
        {title}
      </h2>
      <ul className="flex flex-wrap gap-x-2 gap-y-3">
        {seals.map(({ id, kind, seal, words, name }) => (
          <Tile
            key={id}
            picture={<Seal kind={kind} seal={seal} />}
            small={words}
            name={name}
          />
        ))}
        {meters.map(({ source, score, number, scale }) => (
          <li
            key={source}
            className="flex w-26 flex-col items-center gap-1 text-center"
          >
            <div className="flex h-16 w-full flex-col items-center justify-center gap-1 px-2">
              <span className="text-title-l tabular-nums">{number}</span>
              <Meter score={score} />
            </div>
            <span className="text-caption text-fg-2">{scale}</span>
            <span className="text-control-s">{source}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
