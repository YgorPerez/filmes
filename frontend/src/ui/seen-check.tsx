import { useState, type ReactNode } from 'react'
import type { SeenCheckFilm, SeenCheckPerson } from '@filmes/engine'
import { buttonVariants } from './session-actions'
import { FilmCover } from './session-marks'
import { PostForm } from './kit/post-form'
import { Alert } from './kit/status'
import { KitIcon as Icon } from './kit/icon'
import type { TitleKind } from './billboard.copy'
import { SEEN_CHECK, VOCE } from './seen-check.copy'
import { RatingScale } from './rating-scale'
import { BusyLabel } from './kit/busy-label'
import { CHOSEN_CHECKED } from './ds/chosen'
import { Notice } from './ds/notice'

/** One film: a checkbox over its cover and title, the whole tile its
 * label; marked, it takes the chosen look (`ds/chosen.ts`, #1283), and
 * her Nota waits under the grid (`MarkedRatings`). */
function FilmToggle({
  film,
  onToggle,
  dense,
}: {
  film: SeenCheckFilm
  onToggle: (id: string, checked: boolean) => void
  dense: boolean
}) {
  return (
    <li className="flex min-w-0 flex-col gap-2xs">
      <label
        className={`group/tile flex min-w-0 cursor-pointer flex-col gap-2xs rounded-md border-(length:--border-width-stroke) border-transparent p-2xs ${CHOSEN_CHECKED}`}
      >
        <FilmCover
          poster={film.poster}
          title={film.title}
          sizes={
            dense
              ? '(min-width: 560px) 96px, 30vw'
              : '(min-width: 560px) 120px, 45vw'
          }
          className="w-full"
        />
        <span className="flex items-start gap-xs">
          <input
            type="checkbox"
            name="filme"
            value={film.id}
            onChange={(e) => onToggle(film.id, e.target.checked)}
            className="mt-[2px] size-4 shrink-0 accent-on-brand"
          />
          {/* No letter spacing, two lines at most (#934): a long title
           * never spills past its poster. */}
          <span className="line-clamp-2 min-w-0 text-caption break-words text-fg-2 group-has-checked/tile:text-on-brand">
            {SEEN_CHECK.film(film.title, film.year)}
          </span>
        </span>
      </label>
    </li>
  )
}

/** The marked films' Notas, after the grid: the shared Escala de nota
 * (#923), "Sem nota" chosen, one per film, in the grid's order (#1226).
 * A tile is too narrow for ten 44px cells. */
function MarkedRatings({ films }: { films: ReadonlyArray<SeenCheckFilm> }) {
  if (films.length === 0) return null
  return (
    <div className="flex flex-col gap-lg">
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {SEEN_CHECK.ratingsLead}
      </p>
      {films.map((film) => (
        <RatingScale
          key={film.id}
          name={`nota-${film.id}`}
          label={SEEN_CHECK.rating(SEEN_CHECK.film(film.title, film.year))}
          none={SEEN_CHECK.noRating}
          ends={false}
        />
      ))}
    </div>
  )
}

/** One Presente's grid, a form to `action` with her slug and `fields`
 * (the link's key, on the link), folded under a line with her name (or,
 * on the link, "Mostrar os filmes"): the grid is 30 posters, and the
 * Cartaz, the answers waiting for the Dono and the swipe stay in view
 * until someone opens it. Open when the last post failed. */
function PersonGrid({
  person,
  action,
  fields,
  named,
  open,
  kind,
}: {
  person: SeenCheckPerson
  action: string
  fields: Readonly<Record<string, string>>
  /** The Cartaz names whose grid it is; the link's is her own, and
   * denser (#967). */
  named: boolean
  open: boolean
  kind: TitleKind
}) {
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set())
  const count = person.films.length
  return (
    <details open={open} className="group border-t border-line">
      <summary className="flex min-h-touch cursor-pointer items-center gap-sm font-bold text-fg">
        {named
          ? SEEN_CHECK.summary(person.name, count, kind)
          : SEEN_CHECK.showOwn(count, kind)}
      </summary>
      <PersonForm
        person={person}
        action={action}
        fields={fields}
        kind={kind}
        dense={!named}
        marked={marked}
        onToggle={(id, on) =>
          setMarked((was) => {
            const next = new Set(was)
            if (on) next.add(id)
            else next.delete(id)
            return next
          })
        }
      />
    </details>
  )
}

type PersonFormProps = {
  person: SeenCheckPerson
  action: string
  fields: Readonly<Record<string, string>>
  dense: boolean
  marked: ReadonlySet<string>
  onToggle: (id: string, checked: boolean) => void
  kind: TitleKind
}

/** "N marcados · Pronto", stuck to the screen's foot while the grid
 * scrolls by (#1226): 30 posters put Pronto thousands of pixels down. On
 * the link, the Votar bar lets go of the foot while it is open; on the
 * Cartaz (not `dense`), above the phone's tabs. The bleed matches the box
 * around it. */
function SendBar({
  busy,
  marked,
  dense,
}: {
  busy: boolean
  marked: number
  dense: boolean
}) {
  return (
    <div
      data-seen-bar=""
      className={`sticky z-20 flex flex-wrap items-center justify-between gap-sm border-t border-line bg-raised pt-sm ${
        dense
          ? 'bottom-0 -mx-xl px-xl pb-tab-safe max-[480px]:-mx-lg max-[480px]:px-lg'
          : 'bottom-tab-room -mx-lg px-lg pb-sm min-[900px]:bottom-0'
      }`}
    >
      <span
        aria-live="polite"
        className="text-caption font-bold text-fg tabular-nums"
      >
        <BusyLabel
          busy={busy}
          label={SEEN_CHECK.marked(marked)}
          pending={SEEN_CHECK.sending}
        />
      </span>
      <button type="submit" disabled={busy} className={buttonVariants()}>
        {SEEN_CHECK.send}
      </button>
    </div>
  )
}

/** The grid's form: the marks, their Notas and "Pronto". */
function PersonForm({
  person,
  action,
  fields,
  marked,
  onToggle,
  kind,
  dense,
}: PersonFormProps) {
  return (
    <PostForm
      action={action}
      label={SEEN_CHECK.legend(person.name, kind)}
      className="flex flex-col gap-md pt-sm pb-xs"
    >
      {(busy) => (
        <>
          {Object.entries(fields).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <input type="hidden" name="presente" value={person.person} />
          <fieldset>
            <legend className="sr-only">
              {SEEN_CHECK.legend(person.name, kind)}
            </legend>
            {/* Two columns on a phone (#934), five from 560px; on the
                link, where she scrolls 30 films on a phone, three and six
                (#967). */}
            <ul
              className={
                dense
                  ? 'grid grid-cols-3 gap-xs min-[560px]:grid-cols-6'
                  : 'grid grid-cols-2 gap-sm min-[560px]:grid-cols-5'
              }
            >
              {person.films.map((film) => (
                <FilmToggle
                  key={film.id}
                  film={film}
                  onToggle={onToggle}
                  dense={dense}
                />
              ))}
            </ul>
          </fieldset>
          <MarkedRatings films={person.films.filter((f) => marked.has(f.id))} />
          <SendBar busy={busy} marked={marked.size} dense={dense} />
        </>
      )}
    </PostForm>
  )
}

/** Quem já viu? (#543): for each Presente with few Notas, the films most
 * likely to reach the Session's list as a poster grid, one tap per film
 * and an optional Nota; "Pronto" posts the marks to `action`, which
 * records them and redoes the Session keeping the Mantidos. On the Link
 * da Sessão (`self`) she marks her own, with the link's `fields`. Nothing
 * when no one has films to mark. On the Cartaz, the Dono who looks
 * (`viewer`) is "Você", first (#1096). */
export function SeenCheck({
  people,
  action,
  fields = {},
  self = false,
  failed = false,
  kind = 'film',
  viewer,
}: {
  people: ReadonlyArray<SeenCheckPerson>
  action: string
  fields?: Readonly<Record<string, string>>
  self?: boolean
  /** The slug of the Dono who looks, on the Cartaz. */
  viewer?: string
  failed?: boolean
  /** The Session's kind: séries says séries (#934). */
  kind?: TitleKind
}) {
  const asked = viewerFirst(
    people.filter((p) => p.films.length > 0),
    viewer,
  )
  if (asked.length === 0) return null
  const grids = asked.map((person) => (
    <PersonGrid
      key={person.person}
      person={person}
      action={action}
      fields={fields}
      named={!self}
      // Folded once already on the Cartaz: one Presente's grid opens with
      // the line (#1036).
      open={failed || (!self && asked.length === 1)}
      kind={kind}
    />
  ))
  if (!self)
    return (
      <FoldedSeenCheck
        asked={asked}
        failed={failed}
        kind={kind}
        grids={grids}
      />
    )
  return (
    <section
      aria-labelledby="quem-ja-viu"
      className="flex flex-col gap-lg rounded-md border border-line bg-raised p-xl max-[480px]:p-lg"
    >
      <h2 id="quem-ja-viu" className="text-title-m">
        {SEEN_CHECK.title}
      </h2>
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {SEEN_CHECK.lead(self, kind)}
      </p>
      {failed && <Alert>{SEEN_CHECK.failed}</Alert>}
      {grids}
    </section>
  )
}

/** The Dono who looks named "Você" and put first (#1096): "Você e Teo
 * têm filmes para marcar". */
const viewerFirst = (
  people: ReadonlyArray<SeenCheckPerson>,
  viewer: string | undefined,
): SeenCheckPerson[] => {
  const own = people.find((p) => p.person === viewer)
  return own
    ? [{ ...own, name: VOCE }, ...people.filter((p) => p !== own)]
    : [...people]
}

/** Quem já viu? on the Cartaz (#1036): one line above the films, "Quem já
 * viu? Teo e Iara têm filmes para marcar", that opens to the lead and each
 * Presente's grid. Open when the last post failed. */
function FoldedSeenCheck({
  asked,
  failed,
  kind,
  grids,
}: {
  asked: ReadonlyArray<SeenCheckPerson>
  failed: boolean
  kind: TitleKind
  grids: ReactNode
}) {
  return (
    <section aria-label={SEEN_CHECK.title}>
      <details
        open={failed}
        className="group/seen rounded-md border border-line bg-raised px-lg"
      >
        <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 text-pretty">
            <span className="font-bold text-fg">{SEEN_CHECK.title}</span>{' '}
            <span className="text-fg-2">
              {SEEN_CHECK.folded(
                asked.map((p) => p.name),
                kind,
              )}
            </span>
          </span>
          <Icon
            name="plus"
            className="size-[18px] shrink-0 text-fg-2 transition-transform group-open/seen:rotate-45 motion-reduce:transition-none"
          />
        </summary>
        <div className="flex flex-col gap-lg pb-lg">
          <p className="max-w-[60ch] text-pretty text-fg-2">
            {SEEN_CHECK.lead(false, kind)}
          </p>
          {failed && <Alert>{SEEN_CHECK.failed}</Alert>}
          {grids}
        </div>
      </details>
    </section>
  )
}

/** Quem já viu? on the Link da Sessão (#543): her own grid, posted with
 * the link to `/participar/vistos`; once she pressed Pronto (`answered`
 * `feito`), only what happened: how many of her films left the list. */
export function LinkSeenCheck({
  person,
  link,
  answered,
  left,
}: {
  person: SeenCheckPerson | null
  link: { sessao: string; chave: string }
  answered?: 'feito' | 'erro'
  /** How many films she marked were on the list and left it (#1226). */
  left?: number
}) {
  if (answered === 'feito')
    return <Notice tone="ok">{SEEN_CHECK.done(left)}</Notice>
  return (
    <SeenCheck
      people={person ? [person] : []}
      action="/participar/vistos"
      fields={link}
      self
      failed={answered === 'erro'}
    />
  )
}
