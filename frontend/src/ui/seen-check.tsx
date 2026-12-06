import { useState } from 'react'
import type { SeenCheckFilm, SeenCheckPerson } from '@filmes/engine'
import { buttonVariants } from './kit/button-variants'
import { FilmCover } from './kit/film-cover'
import { PostForm } from './kit/post-form'
import { Alert } from './kit/status'
import { SEEN_CHECK } from './seen-check.copy'

const RATINGS = Array.from({ length: 10 }, (_, i) => i + 1)

/** One film: a checkbox over its cover and title, the whole tile its
 * label; marked, it takes the `ink` outline of an Opção (DESIGN.md) and
 * offers her Nota, 1 to 10, or none. */
function FilmToggle({
  film,
  onToggle,
}: {
  film: SeenCheckFilm
  onToggle: (checked: boolean) => void
}) {
  const [checked, setChecked] = useState(false)
  const title = SEEN_CHECK.film(film.title, film.year)
  return (
    <li className="flex min-w-0 flex-col gap-2xs">
      <label className="flex cursor-pointer flex-col gap-2xs rounded-card border-(length:--border-width-stroke) border-rule bg-surface p-xs has-checked:border-2 has-checked:border-ink has-checked:bg-surface-2">
        <FilmCover
          poster={film.poster}
          title={film.title}
          sizes="(min-width: 560px) 120px, 31vw"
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
            className="mt-[2px] size-4 shrink-0 accent-ink"
          />
          <span className="text-label text-balance text-ink-2">{title}</span>
        </span>
      </label>
      {checked && (
        <select
          name={`nota-${film.id}`}
          aria-label={SEEN_CHECK.rating(title)}
          defaultValue=""
          className="min-h-touch rounded-field border border-rule bg-surface px-xs text-meta text-ink"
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
}: {
  person: SeenCheckPerson
  action: string
  fields: Readonly<Record<string, string>>
  named: boolean
  open: boolean
}) {
  const [marked, setMarked] = useState(0)
  const count = person.films.length
  return (
    <details
      open={open}
      className="group rounded-card border border-rule bg-surface-2 px-md py-sm"
    >
      <summary className="flex min-h-touch cursor-pointer items-center gap-sm font-display font-bold text-ink">
        {named
          ? SEEN_CHECK.summary(person.name, count)
          : SEEN_CHECK.showOwn(count)}
      </summary>
      <PersonForm
        person={person}
        action={action}
        fields={fields}
        marked={marked}
        onToggle={(on) => setMarked((n) => n + (on ? 1 : -1))}
      />
    </details>
  )
}

/** The grid's form: the marks and "Pronto". */
function PersonForm({
  person,
  action,
  fields,
  marked,
  onToggle,
}: {
  person: SeenCheckPerson
  action: string
  fields: Readonly<Record<string, string>>
  marked: number
  onToggle: (checked: boolean) => void
}) {
  return (
    <PostForm
      action={action}
      label={SEEN_CHECK.legend(person.name)}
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
              {SEEN_CHECK.legend(person.name)}
            </legend>
            <ul className="grid grid-cols-3 gap-sm min-[560px]:grid-cols-5">
              {person.films.map((film) => (
                <FilmToggle key={film.id} film={film} onToggle={onToggle} />
              ))}
            </ul>
          </fieldset>
          <div className="flex flex-wrap items-center gap-sm">
            <button type="submit" disabled={busy} className={buttonVariants()}>
              {SEEN_CHECK.send}
            </button>
            <span
              aria-live="polite"
              className="text-meta font-bold text-ink tabular-nums"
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
 * when no one has films to mark. */
export function SeenCheck({
  people,
  action,
  fields = {},
  self = false,
  failed = false,
}: {
  people: ReadonlyArray<SeenCheckPerson>
  action: string
  fields?: Readonly<Record<string, string>>
  self?: boolean
  failed?: boolean
}) {
  const asked = people.filter((p) => p.films.length > 0)
  if (asked.length === 0) return null
  return (
    <section
      aria-labelledby="quem-ja-viu"
      className="flex flex-col gap-lg rounded-card border border-rule bg-surface p-xl max-[480px]:p-lg"
    >
      <h2 id="quem-ja-viu" className="font-display text-step-title">
        {SEEN_CHECK.title}
      </h2>
      <p className="max-w-[60ch] text-pretty text-ink-2">
        {SEEN_CHECK.lead(self)}
      </p>
      {failed && <Alert>{SEEN_CHECK.failed}</Alert>}
      {asked.map((person) => (
        <PersonGrid
          key={person.person}
          person={person}
          action={action}
          fields={fields}
          named={!self}
          open={failed}
        />
      ))}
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
      <p role="status" className="text-ink">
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
