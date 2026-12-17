import { useId, type ReactNode } from 'react'
import { SpinnerIcon } from '@videojs/react/icons'
import type { ClassIndRating } from '@filmes/engine'
import { InlineIcon } from './ds/icons'
import { ratingText } from './ds/nota'
import { AgeRating } from './film-details'
import './finder-player.css'

// The player's side panel (#1939, map #1932): what a button of the bottom row opens (#1972), in one column at the right
// of the picture, as on the Android player: audio and subtitles, the details, or the options (source and speed). It sits inside the player's container, so it stays on screen in fullscreen. It only draws:
// the skin hands it the choices and what each one does.

export type PanelChoice = {
  value: string
  label: string
  /** A line under the label, such as "atual" for the source in play. */
  note?: string
}

export type PanelGroup = {
  label: string
  value: string
  choices: readonly PanelChoice[]
  /** What the group says when it has nothing to choose. */
  empty: string
  choose: (value: string) => void
}

function Group({ group, disabled }: { group: PanelGroup; disabled: boolean }) {
  const name = useId()
  return (
    <fieldset className="flex flex-col gap-1" disabled={disabled}>
      <legend className="mb-2 text-title-s">{group.label}</legend>
      {group.choices.length ? (
        group.choices.map((choice) => (
          <label
            key={choice.value}
            className="relative flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-2 text-body-m hover:bg-lifted has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-fg"
          >
            <input
              type="radio"
              name={name}
              value={choice.value}
              checked={choice.value === group.value}
              onChange={() => group.choose(choice.value)}
              className="peer absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
            />
            <InlineIcon
              name="check"
              className="size-[18px] opacity-0 peer-checked:opacity-100"
            />
            <span className="flex flex-col">
              {choice.label}
              {choice.note && (
                <span className="text-caption text-fg-2">{choice.note}</span>
              )}
            </span>
          </label>
        ))
      ) : (
        <p className="text-body-m text-fg-2">{group.empty}</p>
      )}
    </fieldset>
  )
}

export function PlayerPanel({
  title,
  groups,
  busy = false,
  onClose,
  footer,
}: {
  title: string
  groups: readonly PanelGroup[]
  /** A source is loading: the choices wait for it. */
  busy?: boolean
  onClose: () => void
  footer?: ReactNode
}) {
  const heading = useId()
  return (
    <dialog
      open
      aria-labelledby={heading}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onClose()
      }}
      className="absolute inset-y-0 right-0 left-auto z-20 m-0 flex h-full max-h-none w-full max-w-80 flex-col gap-6 overflow-y-auto border-l border-line bg-raised p-4 text-fg"
    >
      <div className="flex items-center justify-between">
        <h2 id={heading} className="text-title-m">
          {title}
        </h2>
        <button
          type="button"
          autoFocus
          aria-label="Fechar"
          onClick={onClose}
          className="grid size-11 place-items-center rounded-full hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg"
        >
          <InlineIcon name="close" className="size-5" />
        </button>
      </div>
      {groups.map((group) => (
        <Group key={group.label} group={group} disabled={busy} />
      ))}
      {footer}
    </dialog>
  )
}

/** What the paused picture says once it has sat still about 5 s (#2050),
 * as a streaming service's: on a gradient from the left that leaves the
 * frame in sight, what is playing, its facts, the Nota, the synopsis and who
 * made it. */
export function PauseScreen({
  title,
  episode,
  facts = [],
  ageRating,
  genres = [],
  score,
  synopsis,
  directors = [],
  cast = [],
}: {
  title: string
  episode?: string
  /** Year and duration. */
  facts?: readonly (string | number | null | undefined)[]
  ageRating?: ClassIndRating | null
  genres?: readonly string[]
  /** Her Nota, else her Nota prevista. */
  score?: { predicted: boolean; text: string } | null
  synopsis?: string | null
  directors?: readonly { name: string }[]
  cast?: readonly { name: string }[]
}) {
  const heading = useId()
  const line = facts.filter(Boolean).join(' · ')
  return (
    <section
      aria-labelledby={heading}
      className="pointer-events-none absolute inset-y-0 left-0 z-10 flex w-full flex-col justify-center bg-linear-to-r from-canvas/90 via-canvas/60 via-55% to-transparent p-4 pr-16 text-fg transition-opacity duration-700 starting:opacity-0 @lg:w-2/3 @lg:p-12 @lg:pr-24"
    >
      <div className="flex max-w-[36rem] flex-col gap-1 @lg:gap-2">
        <p id={heading} className="text-caption text-fg-2">
          Você está assistindo
        </p>
        <p className="line-clamp-2 text-title-m @lg:text-display">{title}</p>
        {episode && <p className="text-title-s">{episode}</p>}
        {(line || ageRating) && (
          <p className="flex items-center gap-2 text-body-m text-fg-2">
            {line}
            {ageRating && <AgeRating rating={ageRating} />}
          </p>
        )}
        {genres.length > 0 && (
          <p className="text-body-m text-fg-2">{genres.join(', ')}</p>
        )}
        {score && (
          <p className="text-body-m">
            {score.predicted ? 'Nota prevista: ' : 'Sua nota: '}
            <span className="font-semibold">{ratingText(score.text)}</span>
          </p>
        )}
        <PauseAbout synopsis={synopsis} directors={directors} cast={cast} />
      </div>
    </section>
  )
}

const names = (people: readonly { name: string }[]) =>
  people.map((p) => p.name).join(', ')

/** The pause screen's synopsis and credits, left out on a small frame. */
function PauseAbout({
  synopsis,
  directors,
  cast,
}: {
  synopsis?: string | null
  directors: readonly { name: string }[]
  cast: readonly { name: string }[]
}) {
  return (
    <>
      {synopsis && (
        <p className="mt-1 hidden text-body-m text-fg-2 @md:line-clamp-3">
          {synopsis}
        </p>
      )}
      {directors.length > 0 && (
        <p className="hidden text-caption text-fg-2 @md:block">
          Direção: <span className="text-fg">{names(directors)}</span>
        </p>
      )}
      {cast.length > 0 && (
        <p className="hidden text-caption text-fg-2 @md:block">
          Elenco: <span className="text-fg">{names(cast.slice(0, 3))}</span>
        </p>
      )}
    </>
  )
}

/** The film or episode, as the Detalhes panel tells it. */
export function FilmFacts({
  title,
  episode,
  facts,
  synopsis,
}: {
  title: string
  episode?: string
  facts: readonly (string | number | null | undefined)[]
  synopsis?: string | null
}) {
  const line = facts.filter(Boolean).join(' · ')
  return (
    <div className="flex flex-col gap-2">
      <p className="text-title-m">{title}</p>
      {episode && <p className="text-title-s">{episode}</p>}
      {line && <p className="text-caption text-fg-2">{line}</p>}
      {synopsis && <p className="text-body-m text-fg-2">{synopsis}</p>}
    </div>
  )
}

/** While a source starts (#1972): the film's backdrop, dimmed, its title, a
 * spinner in the accent and the real step, "Procurando fonte", "Conectando"
 * or "Carregando 42%". */
export function LoadingScreen({
  title,
  backdrop,
  step,
}: {
  title?: string
  backdrop?: string | null
  step: string
}) {
  return (
    <div className="absolute inset-0 z-20 grid place-items-center overflow-hidden bg-canvas text-fg">
      {backdrop && (
        <img
          src={backdrop}
          alt=""
          className="absolute inset-0 size-full object-cover opacity-30"
        />
      )}
      <div className="relative flex max-w-full flex-col items-center gap-3 px-3 text-center">
        {title && (
          <p className="line-clamp-4 text-title-m @lg:text-display">{title}</p>
        )}
        <SpinnerIcon className="size-12 animate-spin text-brand" />
        <p role="status" className="text-body-m text-fg-2 tabular-nums">
          {step}
        </p>
      </div>
    </div>
  )
}

/** The subtitle delay (#1943), under the subtitles: − and + move it a tenth
 * of a second, and it is kept for the file on every device. */
export function DelayStepper({
  value,
  onLess,
  onMore,
  disabled = false,
}: {
  /** As it reads: "+0,3 s". */
  value: string
  onLess: () => void
  onMore: () => void
  disabled?: boolean
}) {
  const heading = useId()
  const step =
    'grid size-11 place-items-center rounded-full border border-line text-title-s hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg disabled:opacity-50'
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2">
      <h3 id={heading} className="text-title-s">
        Atraso da legenda
      </h3>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={step}
          aria-label="0,1 s antes"
          disabled={disabled}
          onClick={onLess}
        >
          −
        </button>
        <output
          aria-live="polite"
          className="min-w-16 text-center text-body-m tabular-nums"
        >
          {value}
        </output>
        <button
          type="button"
          className={step}
          aria-label="0,1 s depois"
          disabled={disabled}
          onClick={onMore}
        >
          +
        </button>
      </div>
      <p className="text-caption text-fg-2">
        Para mais tarde, +; para antes, −. Vale para este arquivo em todos os
        aparelhos.
      </p>
    </section>
  )
}
