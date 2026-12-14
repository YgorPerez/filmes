import { AppLink } from '#/ui/app-link'
import type { ListsWithFilm } from '@filmes/engine'
import { titleListsPath, titlePath } from '#/content/paths'
import { useBack } from './came-from'
import { EmptyState } from './ds/empty-state'
import { FILM_PAGE } from './film-page.copy'
import { FilmListRows } from './film-social'
import { FILM_SOCIAL } from './film-social.copy'
import { SocialPage } from './social-page'

// `/filme/<id>/listas` and `/serie/<id>/listas` (#1174, map #1173): every
// public Lista with the title that she may see, the ones of whom she
// follows first, 50 a page, each a row to the Lista's page. The way back
// goes to the title's page. The pages are links, so they work before the
// JavaScript.

const PAGE_LINK =
  'inline-flex min-h-11 items-center text-control-s text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

/** The page, or the block that says the engine failed (`null`). */
export function FilmListsScreen({ lists }: { lists: ListsWithFilm | null }) {
  const back = useBack(
    lists === null
      ? { href: '/', label: FILM_PAGE.unknown.home }
      : { href: titlePath(lists.film, lists.kind), label: lists.title ?? '' },
  )
  if (lists === null)
    return (
      <SocialPage title={FILM_PAGE.unavailableTitle} back={back}>
        <EmptyState icon="alert" title={FILM_PAGE.unavailableTitle}>
          {FILM_PAGE.unavailable}
        </EmptyState>
      </SocialPage>
    )
  const { page } = FILM_SOCIAL
  return (
    <SocialPage
      title={page.title(lists.title ?? '')}
      lead={page.total(lists.total)}
      back={back}
    >
      {lists.lists.length === 0 ? (
        <EmptyState icon="film" title={page.empty}>
          {page.emptyHint}
        </EmptyState>
      ) : (
        <FilmListRows lists={lists.lists} />
      )}
      {(lists.page > 1 || lists.more) && (
        <nav aria-label={page.pages} className="flex justify-between gap-4">
          {lists.page > 1 ? (
            <AppLink
              href={titleListsPath(lists.film, lists.kind, lists.page - 1)}
              className={PAGE_LINK}
            >
              {page.previous}
            </AppLink>
          ) : (
            <span />
          )}
          {lists.more && (
            <AppLink
              href={titleListsPath(lists.film, lists.kind, lists.page + 1)}
              className={PAGE_LINK}
            >
              {page.next}
            </AppLink>
          )}
        </nav>
      )}
    </SocialPage>
  )
}
