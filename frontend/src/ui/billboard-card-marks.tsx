import type { BillboardFilm, BillboardPerson } from '@filmes/engine'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { BILLBOARD } from './billboard.copy'
import { useTitleKind } from './billboard-kind'
import type { FilmMarks } from './billboard-marks'
import { CartazIcon } from './billboard-icons'
import { SkipToSend } from './billboard-reply'
import { RewatchMarks } from './billboard-rewatch'
import { buttonVariants } from './session-actions'
import { FIELD } from './kit/field'
import { MarkText, PRESSED_PILL } from './kit/option'
import { Avatar } from './kit/person'
import { NeverAgainToggle } from './never-again'
import { NEVER_AGAIN } from './never-again.copy'

// The marks of one film of the Cartaz (DESIGN.md, Opções, Escala de nota,
// Estrelas). On the closed card (#934): Trocar, "Todos" and Já vi per
// Presente, each Já vi opening her note (the 1 to 10 scale and what she
// thought) on the blue card stock. In the card's fold: Nunca mais and the
// stars; Já vi, mas reveria per Presente (`billboard-rewatch.tsx`, #401);
// last Comentar, whose field opens in its place, so a card carries no
// empty field. A Trocar that came on by
// itself (a Já vi with "Só filmes que ninguém viu", or 1 to 3 stars:
// `withSwap` in `billboard-marks.ts`) says why under the buttons (#326).
// In the fold, her Nunca mais (#400, `never-again.tsx`), which turns the
// Trocar on and says so the same way.

/** An option that stays pressed, with the ✓ before the word, the same
 * width pressed or not (`kit/option.tsx`): pressing never wraps the row. */
function Toggle({
  pressed,
  onChange,
  compact = false,
  children,
}: {
  pressed: boolean
  onChange: (pressed: boolean) => void
  /** The Trocar and Já vi row's tighter pill, 8px a side and the same
   * 16px of room for the smaller ✓ and its gap: Trocar, Todos and two
   * Presentes fit one line of a phone (#272, #277, #1093). */
  compact?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
      className={buttonVariants({
        variant: 'option',
        className: compact
          ? 'gap-0.5 px-sm aria-pressed:px-0'
          : `gap-sm ${PRESSED_PILL}`,
      })}
    >
      {pressed && (
        <CartazIcon
          name="check"
          className={`shrink-0 ${compact ? 'size-3.5' : 'size-4'}`}
        />
      )}
      <MarkText>{children}</MarkText>
    </button>
  )
}

/** Ten buttons; the chosen one is the orange circle. The same again takes
 * the Nota off. */
function Scale({
  value,
  label,
  onChange,
}: {
  value: string
  label: string
  onChange: (value: string) => void
}) {
  return (
    <div
      role="group"
      aria-label={label}
      // Two rows of 5 until the note itself is wide enough for ten
      // 44px cells (#277): the width of the note, not of the window.
      className="grid grid-cols-5 gap-0.75 @min-[470px]:grid-cols-10"
    >
      {Array.from({ length: 10 }, (_, i) => String(i + 1)).map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={value === n}
          onClick={() => onChange(value === n ? '' : n)}
          className="group grid h-touch min-w-0 cursor-pointer place-items-center rounded-sm border border-line-strong bg-transparent p-0 text-control-s text-fg tabular-nums aria-pressed:border-transparent"
        >
          <span className="grid size-7 place-items-center rounded-full group-aria-pressed:bg-brand group-aria-pressed:text-on-brand">
            {n}
          </span>
        </button>
      ))}
    </div>
  )
}

/** Her Nota and what she thought, once she marked Já vi. */
function SeenNote({
  person,
  position,
  marks,
  onChange,
}: {
  person: BillboardPerson
  position: number
  marks: FilmMarks
  onChange: (marks: FilmMarks) => void
}) {
  const { marks: copy } = BILLBOARD
  const kind = useTitleKind()
  const who = person.owner ? 'você' : person.name
  return (
    <div className="@container flex flex-col gap-sm rounded-md bg-raised px-lg py-md text-fg">
      <span className="flex items-center gap-sm text-control-s">
        <Avatar person={person} />
        {copy.note(person.owner ? null : person.name)}
      </span>
      <Scale
        label={copy.ratingLabel(who, position, kind)}
        value={marks.ratings[person.slug] ?? ''}
        onChange={(rating) =>
          onChange({
            ...marks,
            ratings: { ...marks.ratings, [person.slug]: rating },
          })
        }
      />
      <textarea
        rows={1}
        placeholder={copy.thought(who)}
        aria-label={copy.thoughtLabel(who, position, kind)}
        value={marks.thoughts[person.slug] ?? ''}
        onChange={(e) =>
          onChange({
            ...marks,
            thoughts: { ...marks.thoughts, [person.slug]: e.target.value },
          })
        }
        className={FIELD}
      />
    </div>
  )
}

/** Five stars. Those the Dono gave in an earlier version show until she
 * gives others (#272): the card never shows the stars twice. */
function Stars({
  stars,
  before,
  onChange,
}: {
  stars: number
  before: number
  onChange: (stars: number) => void
}) {
  const { marks: copy } = BILLBOARD
  const shown = stars > 0 ? stars : before
  const id = useId()
  return (
    <div className="flex flex-col gap-2xs">
      {/* Not a Nota (1 to 10): how the suggestion landed (#1043). */}
      <span id={id} className={label}>
        {copy.stars}
      </span>
      <div role="group" aria-labelledby={id} className="inline-flex">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            aria-label={copy.star(value)}
            aria-pressed={shown === value}
            // The same star again takes the stars off.
            onClick={() => onChange(stars === value ? 0 : value)}
            className={`grid size-touch cursor-pointer place-items-center ${
              value <= shown
                ? 'text-mark-ink [&_svg]:fill-current'
                : 'text-fg-2/45'
            }`}
          >
            <CartazIcon name="star" className="size-6" />
          </button>
        ))}
      </div>
    </div>
  )
}

const label = 'text-control-s text-fg-2 uppercase'

/** The comment's field, at the end of the card's marks; opened by a tap
 * on Comentar it takes the typing. */
function Comment({
  position,
  comment,
  opened,
  onChange,
}: {
  position: number
  comment: string
  opened: boolean
  onChange: (comment: string) => void
}) {
  const { marks: copy } = BILLBOARD
  const kind = useTitleKind()
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (opened) field.current?.focus()
  }, [opened])
  return (
    <textarea
      ref={field}
      rows={1}
      placeholder={copy.comment}
      aria-label={copy.commentLabel(position, kind)}
      value={comment}
      onChange={(e) => onChange(e.target.value)}
      className={FIELD}
    />
  )
}

/** Why the Trocar came on by itself, or nothing. */
function SwapWhy({
  marks,
  people,
}: {
  marks: FilmMarks
  people: readonly BillboardPerson[]
}) {
  const { swapWhy } = BILLBOARD.marks
  if (!marks.swap) return null
  const seen = new Set(marks.seen)
  const why =
    marks.swapWhy === 'never'
      ? NEVER_AGAIN.why
      : marks.swapWhy === 'stars'
        ? swapWhy.stars(marks.stars)
        : marks.swapWhy === 'seen'
          ? swapWhy.seen(
              people
                .filter((p) => seen.has(p.slug))
                .map((p) => (p.owner ? 'você' : p.name)),
            )
          : null
  return why && <p className="text-caption text-fg-2">{why}</p>
}

/** Her Nunca mais (#400), with what it records, and the stars, in the
 * card's fold (#934). */
function MoreRow({
  film,
  marks,
  onChange,
}: {
  film: BillboardFilm
  marks: FilmMarks
  onChange: (marks: FilmMarks) => void
}) {
  return (
    <div className="flex flex-col gap-md">
      {/* What Nunca mais records is said before the tap (#1043). */}
      <div className="flex flex-col items-start gap-2xs">
        <NeverAgainToggle
          pressed={marks.never}
          onChange={(never) => onChange({ ...marks, never })}
        />
        {!marks.never && (
          <p className="text-caption text-fg-2">{NEVER_AGAIN.before}</p>
        )}
      </div>
      <Stars
        stars={marks.stars}
        before={film.notes?.stars ?? 0}
        onChange={(stars) => onChange({ ...marks, stars })}
      />
    </div>
  )
}

type MarksProps = {
  film: BillboardFilm
  people: readonly BillboardPerson[]
  marks: FilmMarks
  onChange: (marks: FilmMarks) => void
}

/** The Já vi of each Presente, with Todos. Many Presentes make a long row
 * of Já vi: it opens from one option, and stays open once someone is
 * marked (#277). Alone, her one option says the verb, "Já vi", not her
 * name after a label (#1218). */
function SeenGroup({ film, people, marks, onChange }: MarksProps) {
  const { marks: copy } = BILLBOARD
  const kind = useTitleKind()
  const seen = new Set(marks.seen)
  const [unfolded, setUnfolded] = useState(false)
  const folded = people.length > copy.seenFolded && !unfolded && seen.size === 0
  const alone = people.length === 1 ? people[0] : undefined
  const mark = (slug: string, on: boolean) => {
    const next = new Set(seen)
    if (on) next.add(slug)
    else next.delete(slug)
    onChange({
      ...marks,
      seen: people.map((p) => p.slug).filter((s) => next.has(s)),
      rewatch: marks.rewatch.filter((s) => !next.has(s)),
    })
  }
  return (
    <div
      role="group"
      aria-label={copy.seenGroup(film.position, kind)}
      className="flex flex-wrap items-center gap-x-2xs gap-y-sm"
    >
      {/* The label, Todos, then each name (#272); names that don't fit
       * wrap under it, none clipped (#1218). */}
      {alone ? (
        <Toggle
          compact
          pressed={seen.has(alone.slug)}
          onChange={(on) => mark(alone.slug, on)}
        >
          {copy.seen}
        </Toggle>
      ) : folded ? (
        <button
          type="button"
          aria-expanded={false}
          onClick={() => setUnfolded(true)}
          className={buttonVariants({ variant: 'option' })}
        >
          {copy.seenMore}
        </button>
      ) : (
        <>
          <span className={`${label} mx-2xs`}>{copy.seen}</span>
          {people.length > 1 && (
            <SeenEveryone people={people} marks={marks} onChange={onChange} />
          )}
          {people.map((p) => (
            <Toggle
              key={p.slug}
              compact
              pressed={seen.has(p.slug)}
              onChange={(on) => mark(p.slug, on)}
            >
              {p.label}
            </Toggle>
          ))}
        </>
      )}
    </div>
  )
}

function SeenEveryone({ people, marks, onChange }: Omit<MarksProps, 'film'>) {
  return (
    <Toggle
      compact
      pressed={marks.seen.length === people.length}
      onChange={(on) =>
        onChange(
          on
            ? { ...marks, seen: people.map((p) => p.slug), rewatch: [] }
            : { ...marks, seen: [] },
        )
      }
    >
      {BILLBOARD.marks.all}
    </Toggle>
  )
}

/** The comment, behind a link until it is opened or has text. */
function CommentField({ film, marks, onChange }: Omit<MarksProps, 'people'>) {
  const [opened, setOpened] = useState(false)
  if (!opened && marks.comment === '')
    return (
      <button
        type="button"
        aria-expanded={false}
        onClick={() => setOpened(true)}
        className={buttonVariants({
          variant: 'link',
          className: 'self-start',
        })}
      >
        {BILLBOARD.marks.openComment}
      </button>
    )
  return (
    <Comment
      position={film.position}
      comment={marks.comment}
      opened={opened}
      onChange={(comment) => onChange({ ...marks, comment })}
    />
  )
}

/** The marks a closed card shows (#934): Trocar, the reason of a Trocar
 * the Cartaz turned on, then Já vi per Presente with each one's note. */
export function FilmMarksControls({
  film,
  people,
  marks,
  onChange,
}: MarksProps) {
  const seen = new Set(marks.seen)
  // Trocar, then the Já vi group beside it while it fits; a group that
  // doesn't fit takes the next line, and its names wrap there. The row
  // used to scroll sideways and clip names on a phone (#1093, #1218).
  return (
    <div className="col-span-2 flex flex-col gap-sm border-t border-dashed border-line pt-lg">
      <div className="flex flex-wrap items-center gap-x-2xs gap-y-sm">
        <Toggle
          compact
          pressed={marks.swap}
          onChange={(swap) => onChange({ ...marks, swap })}
        >
          {BILLBOARD.marks.swap}
        </Toggle>
        <SeenGroup
          film={film}
          people={people}
          marks={marks}
          onChange={onChange}
        />
      </div>
      <SwapWhy marks={marks} people={people} />
      {people
        .filter((p) => seen.has(p.slug))
        .map((p) => (
          <SeenNote
            key={p.slug}
            person={p}
            position={film.position}
            marks={marks}
            onChange={onChange}
          />
        ))}
      <SkipToSend />
    </div>
  )
}

/** The marks in the card's fold (#934): Nunca mais and the stars, Já vi,
 * mas reveria per Presente (#401) and last Comentar, whose field opens in
 * its place. */
export function FoldedMarksControls({
  film,
  people,
  marks,
  onChange,
}: MarksProps) {
  return (
    <div className="flex flex-col gap-sm">
      <MoreRow film={film} marks={marks} onChange={onChange} />
      <RewatchMarks
        film={film}
        people={people}
        marks={marks}
        onChange={onChange}
      />
      <CommentField film={film} marks={marks} onChange={onChange} />
    </div>
  )
}
