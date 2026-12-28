import type { HomeSessions } from '@filmes/finder/home-sessions'
import { sessionPath } from '#/content/paths'
import { AppLink } from './ds/button'
import { buttonClass, PAGE_ACTION } from './ds/button-class'
import { Poster } from './ds/poster'
import { HOME } from './home-setup'

/** The small cover that starts a film's line, here and on the visitor's
 * Início. */
export function LinePoster({
  src = null,
  title,
}: {
  src?: string | null
  title: string
}) {
  return (
    <Poster
      src={src}
      title={title}
      sizes="56px"
      className="w-14 shrink-0 self-start rounded-sm"
    />
  )
}

/** Tonight's open Sessão she is in (#1417), first on the page: the day,
 * who is in it, its first titles and the way back, the screen's one
 * velvet button. A Dono who opened it an hour ago comes back to it, not
 * to a second request. */
export function TonightSession({
  session: s,
}: {
  session: NonNullable<HomeSessions['tonight']>
}) {
  const { tonight } = HOME
  return (
    <section
      aria-labelledby="sessao-de-hoje"
      className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4"
    >
      <div className="flex flex-col">
        <h2 id="sessao-de-hoje" className="text-title-m">
          {tonight.title}
        </h2>
        <span className="text-caption text-fg-2">
          {tonight.people(s.people)}
        </span>
      </div>
      {s.films.length > 0 && (
        <ol
          aria-label={tonight.films}
          className="flex flex-col gap-2 text-body-m min-[900px]:flex-row min-[900px]:gap-8"
        >
          {s.films.map((title, i) => (
            <li key={title} className="flex min-w-0 items-center gap-3">
              <LinePoster src={s.posters?.[i]} title={title} />
              <span className="min-w-0">{title}</span>
            </li>
          ))}
        </ol>
      )}
      <AppLink
        href={sessionPath(s.id)}
        className={buttonClass({ size: 'lg', className: PAGE_ACTION })}
      >
        {tonight.back}
      </AppLink>
    </section>
  )
}
