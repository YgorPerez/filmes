import { useState, type ReactNode } from 'react'
import type { SeenCheckFilm, SeenCheckPerson } from '@filmes/engine'
import { buttonVariants } from './session-actions'
import { FilmCover } from './session-marks'
import { PostForm } from './kit/post-form'
import { Alert } from './kit/status'
import { KitIcon as Icon } from './kit/icon'
import type { TitleKind } from './billboard.copy'
import { SEEN_CHECK, VOCE } from './seen-check.copy'

const RATINGS = Array.from({ length: 10 }, (_, i) => i + 1)

/** One film: a checkbox over its cover and title, the whole tile its
 * label; marked, it takes the `ink` outline of an Opção (DESIGN.md) and
 * offers her Nota, 1 to 10, or none. */
function FilmToggle({
  film,
  onToggle,
  dense,
}: {
  film: SeenCheckFilm
  onToggle: (checked: boolean) => void
  dense: boolean
}) {
  const [checked, setChecked] = useState(false)
  const title = SEEN_CHECK.film(film.title, film.year)
  return (
    <li className="flex min-w-0 flex-col gap-2xs">
      <label className="flex min-w-0 cursor-pointer flex-col gap-2xs rounded-md p-2xs outline-offset-2 has-checked:outline-2 has-checked:outline-ink has-checked:bg-sunken">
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
            onChange={(e) => {
              setChecked(e.target.checked)
              onToggle(e.target.checked)
            }}
            className="mt-[2px] size-4 shrink-0 accent-brand"
          />
          {/* No letter spacing, two lines at most (#934): a long title
           * never spills past its poster. */}
          <span className="line-clamp-2 min-w-0 text-caption break-words text-fg-2">
            {title}
          </span>
        </span>
      </label>
      {checked && (
        <select
          name={`nota-${film.id}`}
          aria-label={SEEN_CHECK.rating(title)}
          defaultValue=""
          className="min-h-touch rounded-md border border-line bg-raised px-xs text-caption text-fg"
        >
          <option value="">{SEEN_CHECK.noRating}</option>
          {RATINGS.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      )}
    </li>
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
  const [marked, setMarked] = useState(0)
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
        onToggle={(on) => setMarked((n) => n + (on ? 1 : -1))}
      />
    </details>
  )
}

type PersonFormProps = {
  person: SeenCheckPerson
  action: string
  fields: Readonly<Record<string, string>>
  dense: boolean
  marked: number
  onToggle: (checked: boolean) => void
  kind: TitleKind
}

/** The grid's form: the marks and "Pronto". */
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
          <div className="flex flex-wrap items-center gap-sm">
            <button type="submit" disabled={busy} className={buttonVariants()}>
              {SEEN_CHECK.send}
            </button>
            <span
              aria-live="polite"
              className="text-caption font-bold text-fg tabular-nums"
            >
              {busy ? SEEN_CHECK.sending : SEEN_CHECK.marked(marked)}
            </span>
          </div>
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
 * `feito`), only what happened. */
export function LinkSeenCheck({
  person,
  link,
  answered,
}: {
  person: SeenCheckPerson | null
  link: { sessao: string; chave: string }
  answered?: 'feito' | 'erro'
}) {
  if (answered === 'feito')
    return (
      <p role="status" className="text-fg">
        {SEEN_CHECK.done}
      </p>
    )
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
