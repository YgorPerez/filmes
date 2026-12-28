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
  number,
  small,
  name,
}: {
  picture: ReactNode
  /** A meter's, over it: the one part of the drawing that is read. */
  number?: string
  small: string
  name: string
}) => (
  <li
    className="flex flex-col items-center gap-1 text-center"
    style={{ width: '6.5rem' }}
  >
    <div className="flex h-16 w-full flex-col items-center justify-center gap-1">
      {number && <span className="text-title-l tabular-nums">{number}</span>}
      <div aria-hidden className="w-full px-2">
        {picture}
      </div>
    </div>
    <span className="text-caption text-fg-2">{small}</span>
    <span className="text-control-s text-balance">{name}</span>
  </li>
)

// Styles, since no other screen has these sizes.
const MEDAL = { width: '3.25rem', height: '3.25rem' }
const TAIL = { width: '0.75rem', rotate: '16deg' }
const OTHER_TAIL = { width: '0.75rem', rotate: '-16deg' }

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
      <div className="absolute flex gap-1" style={{ top: '2.25rem' }}>
        <span className="h-6 bg-line-strong" style={TAIL} />
        <span className="h-6 bg-line-strong" style={OTHER_TAIL} />
      </div>
    )}
    <div
      className={`relative flex items-center justify-center ${FRAMES[kind]}`}
      style={MEDAL}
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
          <Tile
            key={source}
            number={number}
            picture={<Meter score={score} />}
            small={scale}
            name={source}
          />
        ))}
      </ul>
    </section>
  )
}
