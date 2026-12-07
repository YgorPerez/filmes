import type { FilmListJson } from '@filmes/engine'
import type { ReactNode } from 'react'
import { LIST_ACTIONS, listEditorPath } from '#/content/list-form'
import { buttonVariants } from './kit/button-variants'
import { FilmCover } from './kit/film-cover'
import { PageHead } from './kit/page-head'
import { FILM_LIST } from './film-list.copy'

// A Lista (#596, map #459) as anyone sees it, at `/u/<handle>/lista/<id>`:
// the posters in her order, with the place when she numbered it and her
// note under each film. Another logged-in Pessoa may copy it ("Copiar para
// mim", a plain form); she gets "Editar esta Lista" instead. Its Curtidas
// and comments (#602) come last, in the `reactions` slot. What the engine
// gives is already what the viewer may see (the Visibilidade).
//
// `ListShelf` is a Pessoa's Listas in short, a link each: her public ones
// on her Perfil, all of hers at `/listas`.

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
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-3xl px-2xl py-3xl">
      <header className="flex flex-col gap-lg">
        <PageHead title={list.title} lead={list.description ?? undefined} />
        <ListMeta list={list} name={name} />
        <ListActions id={list.id} viewer={viewer} />
      </header>
      {list.items.length === 0 ? (
        <p className="text-ink-2">{FILM_LIST.empty}</p>
      ) : (
        // The Galeria's scale (#924): 3 tapes on a phone, 4 from 560px.
        <ol className="grid grid-cols-3 gap-x-lg gap-y-xl min-[560px]:grid-cols-4">
          {list.items.map((item, index) => (
            <li key={item.film} className="flex min-w-0 flex-col gap-sm">
              <FilmCover
                poster={covers[item.film] ?? null}
                title={item.title}
                sizes="(min-width: 720px) 160px, (min-width: 560px) 22vw, 31vw"
                load={index === 0 ? 'priority' : index < 6 ? 'eager' : 'lazy'}
                className="w-full"
              />
              <h2 className="flex gap-xs font-display text-meta-strong text-balance">
                {list.ranked && (
                  <span className="text-ink-2 tabular-nums">
                    {FILM_LIST.position(index + 1)}
                  </span>
                )}
                <span className="min-w-0 break-words">{filmYear(item)}</span>
              </h2>
              {item.note !== null && (
                <p className="text-evidence text-pretty break-words whitespace-pre-line">
                  {item.note}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
      {reactions}
    </main>
  )
}

/** Whose it is, how many films, numbered, private. */
function ListMeta({ list, name }: { list: FilmListJson; name: string }) {
  return (
    <p className="flex flex-wrap gap-x-xl gap-y-xs text-meta text-ink-2 tabular-nums">
      <span>
        {FILM_LIST.by}{' '}
        <a
          href={`/u/${encodeURIComponent(list.owner)}`}
          className="text-ink underline underline-offset-3"
        >
          {name}
        </a>
      </span>
      <span>{FILM_LIST.films(list.items.length)}</span>
      {list.ranked && <span>{FILM_LIST.ranked}</span>}
      {list.visibility === 'private' && <span>{FILM_LIST.private}</span>}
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
      <a
        href={listEditorPath(id)}
        className={`${buttonVariants({ variant: 'option' })} self-start`}
      >
        {FILM_LIST.edit}
      </a>
    )
  if (viewer === 'visitor') return null
  return (
    <form
      method="post"
      action={LIST_ACTIONS.clone}
      className="flex flex-col items-start gap-xs"
    >
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={buttonVariants({ variant: 'option' })}>
        {FILM_LIST.clone}
      </button>
      <span className="text-meta text-ink-2">{FILM_LIST.cloneLead}</span>
    </form>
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
          <a href={more.href} className={buttonVariants({ variant: 'link' })}>
            {more.text}
          </a>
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
              <a
                href={href(list)}
                className="font-display text-row-title text-balance underline-offset-3 hover:underline"
              >
                {list.title}
              </a>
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
