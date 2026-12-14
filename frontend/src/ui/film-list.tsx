import { MutationForm } from '#/ui/kit/mutation-form'
import { AppLink } from '#/ui/app-link'
import type { FilmListJson } from '@filmes/engine'
import type { ReactNode } from 'react'
import { LIST_ACTIONS, listEditorPath } from '#/content/list-form'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import { Icon } from './ds/icons'
import { Poster } from './ds/poster'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { buttonVariants } from './kit/button-variants'
import { useBack } from './came-from'
import { FILM_LIST } from './film-list.copy'
import { SocialPage } from './social-page'
import { filmPath } from '#/content/releases-address'

// A Lista (#596, map #459; on the design system in #993, map #985) as
// anyone sees it, at `/u/<handle>/lista/<id>`, under the way back to her
// Perfil:
// the posters in her order, with the place when she numbered it and her
// note under each film. Another logged-in Pessoa may copy it ("Copiar para
// mim", a plain form); she gets "Editar esta Lista" instead. Its Curtidas
// and comments (#602) come last, in the `reactions` slot. For whoever is
// logged in, each poster and title opens the film's page (#1039); a
// visitor has none to open, `/filme` being behind the login. What the engine
// gives is already what the viewer may see (the Visibilidade).
//
// `ListShelf` is a Pessoa's Listas in short, a link each: all of hers at
// `/listas`, which keeps the old look until Você moves (#994). The Perfil
// lists hers with `ProfileLists` (`profile.tsx`).

const filmYear = (item: { title: string; year: number | null }) =>
  item.year === null ? item.title : `${item.title} (${item.year})`

export function FilmListScreen({
  list,
  name,
  covers,
  viewer,
  reactions,
}: {
  list: FilmListJson
  /** Her name. */
  name: string
  covers: Readonly<Record<string, string | null>>
  viewer: 'owner' | 'other' | 'visitor'
  /** `<Reactions>` of a public Lista. */
  reactions?: ReactNode
}) {
  // Where she came from (the Feed, a Perfil), else the dona's Perfil.
  const back = useBack({
    href: `/u/${encodeURIComponent(list.owner)}#listas`,
    label: FILM_LIST.back(viewer === 'owner' ? null : name),
  })
  return (
    <SocialPage
      title={list.title}
      lead={list.description ?? undefined}
      back={back}
    >
      <div className="flex flex-col gap-3">
        <ListMeta list={list} />
        <ListActions id={list.id} viewer={viewer} />
      </div>
      {list.items.length === 0 ? (
        <EmptyState icon="list" title={FILM_LIST.empty}>
          {FILM_LIST.emptyHint}
        </EmptyState>
      ) : (
        // The Galeria's scale (#924): 3 posters on a phone, 4 from 560px.
        <ol className="grid grid-cols-3 gap-x-3 gap-y-5 font-ui min-[560px]:grid-cols-4">
          {list.items.map((item, index) => (
            <li key={item.film} className="flex min-w-0 flex-col gap-1.5">
              <div className="relative">
                {viewer === 'visitor' ? (
                  <Poster
                    src={covers[item.film] ?? null}
                    title={item.title}
                    sizes="(min-width: 720px) 160px, (min-width: 560px) 22vw, 31vw"
                    priority={index === 0}
                  />
                ) : (
                  // The title below is the link a screen reader hears.
                  <AppLink
                    href={filmPath(item.film)}
                    tabIndex={-1}
                    aria-hidden="true"
                    className="block"
                  >
                    <Poster
                      src={covers[item.film] ?? null}
                      title={item.title}
                      sizes="(min-width: 720px) 160px, (min-width: 560px) 22vw, 31vw"
                      priority={index === 0}
                    />
                  </AppLink>
                )}
                {list.ranked && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 left-1.5 rounded-xs bg-excluded px-1.5 py-0.5 text-caption text-on-excluded tabular-nums"
                  >
                    {FILM_LIST.position(index + 1)}
                  </span>
                )}
              </div>
              <h2 className="text-control-s text-balance break-words">
                {list.ranked && (
                  <span className="sr-only">
                    {FILM_LIST.position(index + 1)}{' '}
                  </span>
                )}
                {viewer === 'visitor' ? (
                  filmYear(item)
                ) : (
                  <AppLink
                    href={filmPath(item.film)}
                    className="tap-target text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
                  >
                    {filmYear(item)}
                  </AppLink>
                )}
              </h2>
              {item.note !== null && (
                <p className="text-caption text-pretty break-words whitespace-pre-line text-fg-2">
                  {item.note}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
      {reactions}
    </SocialPage>
  )
}

/** How many films, numbered, private. */
function ListMeta({ list }: { list: FilmListJson }) {
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-1 font-ui text-caption text-fg-2 tabular-nums">
      <span>{FILM_LIST.films(list.items.length)}</span>
      {list.ranked && <span>{FILM_LIST.ranked}</span>}
      {list.visibility === 'private' && (
        <span className="inline-flex items-center gap-1">
          <Icon name="lock" size={14} />
          {FILM_LIST.private}
        </span>
      )}
    </p>
  )
}

/** "Editar esta Lista" for her, "Copiar para mim" for another Pessoa,
 * nothing for a visitor. */
function ListActions({
  id,
  viewer,
}: {
  id: string
  viewer: 'owner' | 'other' | 'visitor'
}) {
  if (viewer === 'owner')
    return (
      <AppLink
        href={listEditorPath(id)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {FILM_LIST.edit}
      </AppLink>
    )
  if (viewer === 'visitor') return null
  return (
    <MutationForm
      values={{ id: id }}

      action={LIST_ACTIONS.clone}
      className="flex flex-col items-start gap-1.5 font-ui"
    >
      <button type="submit" className={buttonClass({ variant: 'secondary' })}>
        {FILM_LIST.clone}
      </button>
      <span className="text-caption text-fg-2">{FILM_LIST.cloneLead}</span>
    </MutationForm>
  )
}

/** A Lista while it loads: the title, its line and six posters. */
export function FilmListSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="60%" />} busy>
      <SkeletonText width="35%" className="text-caption" />
      <div className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4">
        {[0, 1, 2, 3, 4, 5].map((film) => (
          <div key={film} className="flex flex-col gap-1.5">
            <Skeleton className="aspect-[2/3] w-full rounded-md" />
            <SkeletonText width="80%" />
          </div>
        ))}
      </div>
    </SocialPage>
  )
}

/** Her Listas in short: the title, how many films, whether numbered or
 * private, each a link to `href(list)`. */
export function ListShelf({
  lists,
  href,
  title = FILM_LIST.shelf.title,
  empty = FILM_LIST.shelf.empty,
  more,
}: {
  lists: readonly FilmListJson[]
  href: (list: FilmListJson) => string
  title?: string
  empty?: string
  /** A link after the title: "Suas Listas", to her. */
  more?: { href: string; text: string }
}) {
  return (
    <section aria-labelledby="listas" className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-baseline justify-between gap-md">
        <h2 id="listas" className="font-display text-title">
          {title}
        </h2>
        {more && (
          <AppLink
            href={more.href}
            className={buttonVariants({ variant: 'link' })}
          >
            {more.text}
          </AppLink>
        )}
      </div>
      {lists.length === 0 ? (
        <p className="text-ink-2">{empty}</p>
      ) : (
        <ul className="flex flex-col">
          {lists.map((list) => (
            <li
              key={list.id}
              className="flex flex-col gap-xs border-t border-rule py-lg"
            >
              <AppLink
                href={href(list)}
                className="font-display text-row-title text-balance underline-offset-3 hover:underline"
              >
                {list.title}
              </AppLink>
              <p className="flex flex-wrap gap-x-md text-meta text-ink-2 tabular-nums">
                <span>{FILM_LIST.films(list.items.length)}</span>
                {list.ranked && <span>{FILM_LIST.ranked}</span>}
                {list.visibility === 'private' && (
                  <span>{FILM_LIST.private}</span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
