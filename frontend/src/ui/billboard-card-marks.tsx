import type { BillboardFilm, BillboardPerson } from '@filmes/engine'
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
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
import { RowMenu } from './kit/row-menu'
import { KitIcon } from './kit/icon'
import { MENU_ROW } from './ds/menu-row'
import { Sheet } from './ds/sheet'
import { RatingScale } from './rating-scale'
import { NEVER_AGAIN } from './never-again.copy'

// The marks of one film of the Cartaz (DESIGN.md, Opções, Escala de nota,
// Estrelas). On the closed card, one row (#934, #1409): Trocar, "Já vi ▾"
// (her own Já vi when she is alone; else a sheet with Todos and each
// Presente) and the ⋯, whose first item is her Nunca mais (#400). Each
// Já vi opens her note (the 1 to 10 scale and what she thought) under the
// row. In the card's fold: the stars; Já vi, mas reveria per Presente
// (`billboard-rewatch.tsx`, #401); last Comentar, whose field opens in its
// place, so a card carries no empty field. A Trocar that came on by itself
// (a Já vi with "Só filmes que ninguém viu", 1 to 3 stars or a Nunca mais:
// `withSwap` in `billboard-marks.ts`) says why under the row (#326).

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
  /** The Trocar and Já vi row's tighter pill, the same width pressed or
   * not: 16px a side, and pressed 8px a side around the smaller ✓ and
   * its gap, so the ✓ and the word never touch the outline (#272, #277,
   * #1093, #1238). */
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
          ? 'gap-0.5 px-2xl aria-pressed:px-sm'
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
  const rating = marks.ratings[person.slug] ?? ''
  return (
    <div className="flex flex-col gap-sm rounded-md bg-raised px-lg py-md text-fg">
      <span className="flex items-center gap-sm text-control-s">
        <Avatar person={person} />
        {copy.note(person.owner ? null : person.name)}
      </span>
      {/* The one Nota scale (#1215); the same again takes the Nota off. */}
      <RatingScale
        label={copy.ratingLabel(who, position, kind)}
        showLabel={false}
        value={rating === '' ? null : Number(rating)}
        onRate={(n) =>
          onChange({
            ...marks,
            ratings: {
              ...marks.ratings,
              [person.slug]: rating === String(n) ? '' : String(n),
            },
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

/** The stars, in the card's fold (#934); Nunca mais is in the ⋯
 * (#1409). */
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
    <Stars
      stars={marks.stars}
      before={film.notes?.stars ?? 0}
      onChange={(stars) => onChange({ ...marks, stars })}
    />
  )
}

type MarksProps = {
  film: BillboardFilm
  people: readonly BillboardPerson[]
  marks: FilmMarks
  onChange: (marks: FilmMarks) => void
}

/** Whether the page runs its script: before it hydrates (and with no
 * JavaScript) the Já vi picker is a `<details>` (#1409). */
const noStore = () => () => {}
const useScripted = () =>
  useSyncExternalStore(
    noStore,
    () => true,
    () => false,
  )

/** Todos, then each Presente, in the Já vi sheet (#1409). */
function SeenChoices({ film, people, marks, onChange }: MarksProps) {
  const { marks: copy } = BILLBOARD
  const kind = useTitleKind()
  const seen = new Set(marks.seen)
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
      className="flex flex-wrap items-center gap-sm"
    >
      <SeenEveryone people={people} marks={marks} onChange={onChange} />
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
    </div>
  )
}

/** The look of "Já vi ▾": an option, chosen once someone is marked. */
const SEEN_OPENER = buttonVariants({
  variant: 'option',
  className:
    'gap-xs px-xl data-chosen:border-brand data-chosen:bg-brand-tint data-chosen:font-bold data-chosen:text-fg [&::-webkit-details-marker]:hidden',
})

/** "Já vi ▾" (#1409): her own Já vi alone; with more Presentes, one
 * option that opens the sheet with Todos first and then each Presente, so
 * the card's actions stay in one row. Its face says how many are marked.
 * Without the JavaScript, a `<details>` with the same options. */
function SeenGroup(props: MarksProps) {
  const { film, people, marks, onChange } = props
  const { marks: copy } = BILLBOARD
  const scripted = useScripted()
  const [open, setOpen] = useState(false)
  const alone = people.length === 1 ? people[0] : undefined
  if (alone) {
    const on = marks.seen.includes(alone.slug)
    return (
      <Toggle
        compact
        pressed={on}
        onChange={(pressed) =>
          onChange({
            ...marks,
            seen: pressed ? [alone.slug] : [],
            rewatch: pressed ? [] : marks.rewatch,
          })
        }
      >
        {copy.seen}
      </Toggle>
    )
  }
  const n = marks.seen.length
  const face = (
    <>
      {n > 0 && <CartazIcon name="check" className="size-3.5 shrink-0" />}
      <span>{copy.seenCount(n)}</span>
      <KitIcon name="chevron" className="size-4 shrink-0 text-fg-2" />
    </>
  )
  if (!scripted)
    return (
      <details>
        <summary data-chosen={n > 0 || undefined} className={SEEN_OPENER}>
          {face}
        </summary>
        <div className="pt-sm">
          <SeenChoices {...props} />
        </div>
      </details>
    )
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-chosen={n > 0 || undefined}
        onClick={() => setOpen(true)}
        className={SEEN_OPENER}
      >
        {face}
      </button>
      {open && (
        <Sheet
          open
          onClose={() => setOpen(false)}
          title={copy.seenSheet(film.title)}
        >
          <SeenChoices
            film={film}
            people={people}
            marks={marks}
            onChange={onChange}
          />
        </Sheet>
      )}
    </>
  )
}

/** The card's ⋯ (#1409): Nunca mais first, with what it records, then
 * the way to the stars and the comment, in the card's fold. */
function MoreMenu({
  film,
  marks,
  onChange,
  onMore,
}: Omit<MarksProps, 'people'> & { onMore: () => void }) {
  const { marks: copy } = BILLBOARD
  const close = (target: HTMLElement) => {
    const menu = target.closest('details')
    if (menu) menu.open = false
  }
  return (
    <div className="ml-auto">
      <RowMenu label={copy.moreMenu(film.title)}>
        <button
          type="button"
          aria-pressed={marks.never}
          onClick={(e) => {
            onChange({ ...marks, never: !marks.never })
            close(e.currentTarget)
          }}
          className={`${MENU_ROW} flex-col items-start gap-2xs`}
        >
          <span
            className={`inline-flex items-center gap-xs ${marks.never ? 'font-bold' : ''}`}
          >
            {marks.never && <CartazIcon name="check" className="size-4" />}
            {NEVER_AGAIN.label}
          </span>
          <span className="text-caption text-fg-2">
            {marks.never ? copy.neverUndo : NEVER_AGAIN.before}
          </span>
        </button>
        <button
          type="button"
          onClick={(e) => {
            close(e.currentTarget)
            onMore()
          }}
          className={MENU_ROW}
        >
          {copy.starsOrComment}
        </button>
      </RowMenu>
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

/** The marks a closed card shows (#934), in one row (#1409): Trocar,
 * Já vi ▾ and the ⋯ with Nunca mais; under it the reason of a Trocar the
 * Cartaz turned on, then each one's note. */
export function FilmMarksControls({
  film,
  people,
  marks,
  onChange,
  onMore,
}: MarksProps & {
  /** Opens the card's fold, from the ⋯. */
  onMore: () => void
}) {
  const seen = new Set(marks.seen)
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
        <MoreMenu
          film={film}
          marks={marks}
          onChange={onChange}
          onMore={onMore}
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

/** The marks in the card's fold (#934): the stars, Já vi,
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
