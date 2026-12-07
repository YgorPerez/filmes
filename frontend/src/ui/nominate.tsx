import type { FilmMatch } from '@filmes/engine'
import { useState } from 'react'
import { readNominateSearch } from '#/content/session-link'
import type { SearchAnswer } from '#/platform/catalog-search'
import { CatalogCombobox } from './catalog-combobox'
import { filmOptions } from './search-items'
import { buttonVariants } from './session-actions'
import { useHydrated } from './kit/fetch-form'
import { FIELD } from './kit/field'
import { useSearchCovers } from './kit/search-covers'
import { Alert } from './kit/status'
import { NOMINATE } from './nominate.copy'
import { filmItem, foundTitle } from './search-items'
import { SearchResultRow } from './search-result-row'

// The Indicação of the Link da Sessão (#506): a Presente searches the
// Catálogo and puts one film forward. A plain GET search and a POST per
// film, so it works before the JavaScript. The engine says whether the
// film entered; a refusal comes back with its reason.

/** The link the page posts with. */
export interface NominateLink {
  readonly session: string
  readonly token: string
  readonly person: string
}

/** The link's hidden fields. */
function LinkFields({ link }: { link: NominateLink }) {
  return (
    <>
      <input type="hidden" name="sessao" value={link.session} />
      <input type="hidden" name="chave" value={link.token} />
      <input type="hidden" name="presente" value={link.person} />
    </>
  )
}

/** Why the film did not enter, as the engine said it. */
export function NominateRefusal({ reason }: { reason: string }) {
  return <Alert>{NOMINATE.refused(reason)}</Alert>
}

/** The invitation on the link's film list and the Cartaz. */
export function NominateInvite({ href }: { href: string }) {
  return (
    <section className="flex flex-col gap-sm">
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {NOMINATE.inviteLead}
      </p>
      <a
        href={href}
        className={buttonVariants({
          variant: 'option',
          className: 'self-start',
        })}
      >
        {NOMINATE.invite}
      </a>
    </section>
  )
}

/** The films of the search, each with its Indicar. */
function NominateResults({
  answer,
  link,
}: {
  answer: SearchAnswer
  link: NominateLink
}) {
  if ('refused' in answer)
    return (
      <Alert>
        {answer.refused === 'curta' ? NOMINATE.short : NOMINATE.unavailable}
      </Alert>
    )
  return <FoundFilms films={answer.found.films} link={link} />
}

/** The films a search found, each with its Indicar. */
function FoundFilms({
  films,
  link,
}: {
  films: readonly FilmMatch[]
  link: NominateLink
}) {
  const covers = useSearchCovers(films.map((f) => f.id))
  if (films.length === 0) return <p className="text-fg-2">{NOMINATE.none}</p>
  return (
    <ul className="flex flex-col gap-sm">
      {films.map((film) => (
        <li key={film.id}>
          <form
            method="post"
            action="/participar/indicar/enviar"
            className="flex flex-wrap items-center justify-between gap-sm"
          >
            <LinkFields link={link} />
            <input type="hidden" name="filme" value={film.id} />
            <SearchResultRow
              item={filmItem(film)}
              poster={covers[film.id] ?? null}
            />
            <button
              type="submit"
              aria-label={NOMINATE.nominateFilm(foundTitle(film).title)}
              className={buttonVariants({ variant: 'commit' })}
            >
              {NOMINATE.nominate}
            </button>
          </form>
        </li>
      ))}
    </ul>
  )
}

/** The Catálogo search of the Indicação, with the link's fields. */
function NominateSearch({
  link,
  query,
}: {
  link: NominateLink
  query: string
}) {
  return (
    <form
      method="get"
      action="/participar/indicar"
      role="search"
      aria-label={NOMINATE.title}
      className="flex flex-wrap items-end gap-sm"
    >
      <LinkFields link={link} />
      <label className="flex min-w-0 flex-1 basis-[220px] flex-col gap-xs">
        <span className="text-control-s">{NOMINATE.label}</span>
        <input
          type="search"
          name="buscar"
          defaultValue={query}
          required
          autoComplete="off"
          className={`${FIELD} w-full`}
        />
      </label>
      <button type="submit" className={buttonVariants({ variant: 'commit' })}>
        {NOMINATE.submit}
      </button>
    </form>
  )
}

/** The search with the JavaScript: the Catálogo combobox, then the film
 * picked with its Indicar. */
function LiveNominate({
  link,
  query,
  answer,
}: {
  link: NominateLink
  query: string
  answer: SearchAnswer | null
}) {
  const [picked, setPicked] = useState<FilmMatch | null>(null)
  const covers = useSearchCovers(picked ? [picked.id] : [])
  return (
    <div className="flex flex-col gap-lg">
      <CatalogCombobox
        label={NOMINATE.label}
        initial={answer}
        initialQuery={query}
        search={(text) =>
          readNominateSearch({
            data: {
              sessao: link.session,
              chave: link.token,
              presente: link.person,
              buscar: text,
            },
          })
        }
        optionsOf={filmOptions}
        onPick={setPicked}
      />
      {picked && (
        <form
          method="post"
          action="/participar/indicar/enviar"
          className="flex flex-wrap items-center justify-between gap-sm rounded-md border border-line bg-raised p-lg"
        >
          <LinkFields link={link} />
          <input type="hidden" name="filme" value={picked.id} />
          <SearchResultRow
            item={filmItem(picked)}
            poster={covers[picked.id] ?? null}
          />
          <button
            type="submit"
            aria-label={NOMINATE.nominateFilm(foundTitle(picked).title)}
            className={buttonVariants({ variant: 'commit' })}
          >
            {NOMINATE.nominate}
          </button>
        </form>
      )}
    </div>
  )
}

/** The page: the search, its films, and what the last nomination said. */
export function NominatePage({
  link,
  query,
  answer,
  refusal,
  failed,
  back,
}: {
  link: NominateLink
  query: string
  answer: SearchAnswer | null
  /** The engine's reason for the last film, when it did not enter. */
  refusal: string | null
  failed: boolean
  back: string
}) {
  const live = useHydrated()
  return (
    <section aria-labelledby="indicar" className="flex flex-col gap-lg">
      <h1
        id="indicar"
        className="text-display font-stretch-condensed text-balance"
      >
        {NOMINATE.title}
      </h1>
      <p className="max-w-[60ch] text-pretty text-fg-2">{NOMINATE.lead}</p>
      {refusal !== null && <NominateRefusal reason={refusal} />}
      {failed && <Alert>{NOMINATE.failed}</Alert>}
      {live ? (
        <LiveNominate link={link} query={query} answer={answer} />
      ) : (
        <>
          <NominateSearch link={link} query={query} />
          {answer && <NominateResults answer={answer} link={link} />}
        </>
      )}
      <a
        href={back}
        className={buttonVariants({
          variant: 'option',
          className: 'self-start',
        })}
      >
        {NOMINATE.back}
      </a>
    </section>
  )
}
