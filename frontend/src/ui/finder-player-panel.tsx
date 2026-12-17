import { useId, type ReactNode, type Ref } from 'react'
import { SpinnerIcon } from '@videojs/react/icons'
import type { ClassIndRating } from '@filmes/engine'
import { Icon, InlineIcon } from './ds/icons'
import { ratingText } from './ds/nota'
import { AgeRating } from './film-details'
import './finder-player.css'

// The player's side panel (#1939, map #1932): what a button of the bottom row opens (#1972), in one column at the right
// of the picture, as on the Android player: audio and subtitles, the details or the speed; Opções is a menu of submenus in
// the same frame (finder-player-menu.tsx, #2043). It sits inside the player's container, so it stays on screen in
// fullscreen. It only draws: the skin hands it the choices and what each one does.

export type PanelChoice = {
  value: string
  label: string
  /** A line under the label, such as "atual" for the source in play. */
  note?: string
  /** The heading it sits under, such as a subtitle's language (#2047). */
  section?: string
  /** Its section is under "Outros idiomas", closed until opened. */
  folded?: boolean
}

export type PanelGroup = {
  label: string
  value: string
  choices: readonly PanelChoice[]
  /** What the group says when it has nothing to choose. */
  empty: string
  choose: (value: string) => void
}

function ChoiceRow({
  choice,
  name,
  group,
}: {
  choice: PanelChoice
  name: string
  group: PanelGroup
}) {
  return (
    <label className="relative flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-2 text-body-m hover:bg-lifted has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-fg">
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
        className="size-[18px] shrink-0 opacity-0 peer-checked:opacity-100"
      />
      <span className="flex min-w-0 flex-col">
        {choice.label}
        {choice.note && (
          <span className="text-caption break-words text-fg-2">
            {choice.note}
          </span>
        )}
      </span>
    </label>
  )
}

/** The choices in order, each section under its heading. */
function Rows({
  choices,
  name,
  group,
}: {
  choices: readonly PanelChoice[]
  name: string
  group: PanelGroup
}) {
  return choices.map((choice, index) => (
    <div key={choice.value} className="contents">
      {choice.section && choice.section !== choices[index - 1]?.section && (
        <p className="mt-3 px-2 text-caption text-fg-2">{choice.section}</p>
      )}
      <ChoiceRow choice={choice} name={name} group={group} />
    </div>
  ))
}

/** A group's choices, one radio each; the legend names them unless the
 * panel's heading already does. Folded sections go under "Outros idiomas",
 * open when the choice in use is there. */
export function Choices({
  group,
  disabled = false,
  legend = true,
}: {
  group: PanelGroup
  disabled?: boolean
  legend?: boolean
}) {
  const name = useId()
  const open = group.choices.filter((choice) => !choice.folded)
  const folded = group.choices.filter((choice) => choice.folded)
  return (
    <fieldset
      className="flex flex-col gap-1"
      disabled={disabled}
      aria-label={legend ? undefined : group.label}
    >
      {legend && <legend className="mb-2 text-title-s">{group.label}</legend>}
      {!group.choices.length && (
        <p className="text-body-m text-fg-2">{group.empty}</p>
      )}
      <Rows choices={open} name={name} group={group} />
      {folded.length > 0 && (
        <details
          open={folded.some((choice) => choice.value === group.value)}
          className="group flex flex-col gap-1"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-sm px-2 text-body-m hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg">
            Outros idiomas
            <InlineIcon
              name="chevron"
              className="size-5 transition-transform group-open:rotate-180"
            />
          </summary>
          <Rows choices={folded} name={name} group={group} />
        </details>
      )}
    </fieldset>
  )
}

const round =
  'grid size-11 shrink-0 place-items-center rounded-full hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg'

/** The side panel's frame: a dialog at the right of the picture with its
 * heading, the way back when it shows a submenu (`onBack`), and Fechar. */
export function PanelFrame({
  title,
  onClose,
  onBack,
  frame,
  children,
}: {
  title: string
  onClose: () => void
  onBack?: () => void
  /** The dialog element, for a caller that moves focus inside it. */
  frame?: Ref<HTMLDialogElement>
  children: ReactNode
}) {
  const heading = useId()
  return (
    <dialog
      open
      ref={frame}
      aria-labelledby={heading}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onClose()
      }}
      className="absolute inset-y-0 right-0 left-auto z-20 m-0 flex h-full max-h-none w-full max-w-80 flex-col gap-6 overflow-y-auto border-l border-line bg-raised p-4 text-fg"
    >
      <div className="flex items-center gap-1">
        {onBack && (
          <button
            type="button"
            aria-label="Voltar ao menu"
            onClick={onBack}
            className={round + ' -ml-2'}
          >
            <Icon name="back" size={20} />
          </button>
        )}
        <h2 id={heading} className="flex-1 text-title-m">
          {title}
        </h2>
        <button
          type="button"
          autoFocus
          aria-label="Fechar"
          onClick={onClose}
          className={round}
        >
          <InlineIcon name="close" className="size-5" />
        </button>
      </div>
      {children}
    </dialog>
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
  return (
    <PanelFrame title={title} onClose={onClose}>
      {groups.map((group) => (
        <Choices
          key={group.label}
          group={group}
          disabled={busy}
          // One group under a heading of its name needs no legend.
          legend={groups.length > 1 || group.label !== title}
        />
      ))}
      {footer}
    </PanelFrame>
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
