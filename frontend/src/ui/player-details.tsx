import { useId, type ReactNode } from 'react'
import type { FilmPlayerProps } from '@filmes/finder/web-player'
import {
  detailsPanel,
  type DetailsSection,
  type FilmLine,
  type NowPlaying,
} from '@filmes/finder/details-panel'
import { InlineIcon } from './ds/icons'
import { AgeRating } from './film-details'
import { episodeLine } from './player-loading'
import { SourceCardFace } from './source-card-face'

// Detalhes (#2055, #3760): the film, what plays as a card, and "Dados técnicos", closed. It only draws: the order, the
// words and the card are `detailsPanel`'s, the same in the app.

export type About = Pick<FilmPlayerProps, 'details' | 'episode'>

type Section<Is extends DetailsSection['is']> = Extract<
  DetailsSection,
  { is: Is }
>

const LOOKS = {
  title: 'text-title-m font-stretch-condensed',
  episode: 'text-title-s',
  synopsis: 'text-body-m text-fg-2',
}

function Line({ line }: { line: FilmLine }) {
  if (line.is === 'facts')
    return (
      <p className="flex items-center gap-2 text-caption text-fg-2">
        {line.text}
        {line.ageRating && <AgeRating rating={line.ageRating} />}
      </p>
    )
  if (line.is === 'ratings')
    return (
      <p className="text-body-m">
        {line.ratings.map(({ text, predicted }, i) => (
          // A Nota prevista in the app's light (DESIGN, Two Lights).
          <span key={text} className={predicted ? 'text-mark-ink' : ''}>
            {i > 0 && ' · '}
            {text}
          </span>
        ))}
      </p>
    )
  if (line.is === 'people')
    return (
      <p className="text-caption text-fg-2">
        {line.label}: <span className="text-fg">{line.text}</span>
      </p>
    )
  return <p className={LOOKS[line.is]}>{line.text}</p>
}

function Film({ lines }: Section<'film'>) {
  return (
    <div className="flex flex-col gap-2">
      {lines.map((line) => (
        <Line key={'label' in line ? line.label : line.is} line={line} />
      ))}
    </div>
  )
}

function Playing({ title, card }: Section<'playing'>) {
  const heading = useId()
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2">
      <h3 id={heading} className="text-title-s">
        {title}
      </h3>
      <div className="flex rounded-sm border border-line p-3">
        <span className="sr-only">{card.spoken}</span>
        <SourceCardFace card={card} />
      </div>
    </section>
  )
}

function Disclosure({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <details>
      <summary
        // Space opens it before the player can take it as pause.
        onKeyDownCapture={(event) => {
          if (event.key === ' ') event.stopPropagation()
        }}
        className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-sm text-title-s focus-visible:outline-2 focus-visible:outline-fg [&::-webkit-details-marker]:hidden"
      >
        {title}
        <InlineIcon
          name="chevron"
          className="size-[18px] shrink-0 text-fg-2 [details[open]>summary>&]:rotate-180"
        />
      </summary>
      {children}
    </details>
  )
}

export function SearchDetails({ reasons }: { reasons: string[] }) {
  if (!reasons.length) return null
  return (
    <Disclosure title="Detalhes da busca">
      <ul className="flex flex-col gap-1 text-body-m text-fg-2">
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </Disclosure>
  )
}

function Technical({ title, facts }: Section<'technical'>) {
  return (
    <Disclosure title={title}>
      <dl className="flex flex-col gap-3 pt-3">
        {facts.map(({ label, value, notes }) => (
          <div key={label} className="flex flex-col">
            <dt className="text-caption text-fg-2">{label}</dt>
            <dd className="text-body-m wrap-anywhere">{value}</dd>
            {notes.map((note) => (
              <dd key={note} className="text-caption wrap-anywhere text-fg-2">
                {note}
              </dd>
            ))}
          </div>
        ))}
      </dl>
    </Disclosure>
  )
}

/** Without `playing`, as while the title opens, only the film. */
export function DetailsBody({
  details,
  episode,
  playing,
  reasons,
}: About & { playing?: NowPlaying; reasons?: string[] }) {
  const film = details && {
    ...details,
    episode: episodeLine({ details, episode }),
  }
  return (
    <div className="flex flex-col gap-6">
      {detailsPanel({ film, playing }).map((section) =>
        section.is === 'film' ? (
          <Film key={section.is} {...section} />
        ) : section.is === 'playing' ? (
          <Playing key={section.is} {...section} />
        ) : (
          <Technical key={section.is} {...section} />
        ),
      )}
      {reasons && <SearchDetails reasons={reasons} />}
    </div>
  )
}
