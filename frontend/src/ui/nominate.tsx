import type { FilmMatch } from '@filmes/engine'
import { useState } from 'react'
import {
  NOMINATE_POST,
  YOUR_NOMINATION,
  type LinkNominateReply,
} from '#/content/nominate-address'
import { readNominateCheck } from '#/content/nominate-check'
import { readNominateSearch } from '#/content/session-link'
import type { SearchAnswer } from '#/platform/catalog-search'
import { buttonVariants } from './session-actions'
import { useHydrated } from './kit/fetch-form'
import { FIELD } from './kit/field'
import { useLiveSearch } from './kit/live-search'
import { Alert } from './kit/status'
import { NOMINATE } from './nominate.copy'
import {
  NominateButton,
  NominateResults,
  useNominationCheck,
  type CheckNominations,
  type NominateRefusals,
} from './nominate-results'
import { foundTitle } from './search-items'

// The Indicação of the Link da Sessão (#506): a Presente searches the
// Catálogo and puts one film forward. A plain GET search and a POST per
// film, so it works before the JavaScript. The films that would not enter
// say why before anyone taps (#1077), in the same rows as the Cartaz's
// sheet (`nominate-results.tsx`); with the JavaScript, the search runs as
// she types and a refusal answers on the page, without a reload.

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

/** The invitation on the link's film list: a question, then the way in;
 * once her Indicação is in (`yours`, its title), what another one does
 * (#1298). */
export function NominateInvite({
  href,
  yours,
}: {
  href: string
  yours?: string
}) {
  return (
    <section className="flex flex-col gap-sm">
      <p className="max-w-[60ch] text-pretty text-fg-2">
        {yours === undefined
          ? NOMINATE.inviteLead
          : NOMINATE.invitedLead(yours)}
      </p>
      <a
        href={href}
        className={buttonVariants({
          variant: 'option',
          className: 'self-start',
        })}
      >
        {yours === undefined ? NOMINATE.invite : NOMINATE.inviteAgain}
      </a>
    </section>
  )
}

/** One film's Indicar before the JavaScript: a form that posts it with
 * the link; off on a film the check refused. */
function NominateForm({
  film,
  link,
  wontEnter,
}: {
  film: FilmMatch
  link: NominateLink
  wontEnter: boolean
}) {
  return (
    <form method="post" action={NOMINATE_POST}>
      <LinkFields link={link} />
      <input type="hidden" name="filme" value={film.id} />
      <button
        type="submit"
        disabled={wontEnter}
        aria-label={NOMINATE.buttonName(foundTitle(film).title, wontEnter)}
        className={buttonVariants({ variant: 'commit' })}
      >
        {NOMINATE.buttonLabel(wontEnter)}
      </button>
    </form>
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
      // No English bubble before the JavaScript (#1236): an empty search
      // only opens the page again.
      noValidate
      className="flex flex-wrap items-end gap-sm"
    >
      <LinkFields link={link} />
      <label className="flex min-w-0 flex-1 basis-[220px] flex-col gap-xs">
        <span className="text-control-s">{NOMINATE.label}</span>
        <input
          type="search"
          name="buscar"
          defaultValue={query}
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

/** What the page's script sends: the link's fields and the film. */
export type SendLinkNominate = (form: FormData) => Promise<LinkNominateReply>

/** The app's: the form to `NOMINATE_POST`, asking for JSON back. */
const postLinkNominate: SendLinkNominate = (form) =>
  fetch(NOMINATE_POST, {
    method: 'POST',
    body: form,
    headers: { Accept: 'application/json' },
  })
    .then((response) =>
      response.ok ? (response.json() as Promise<LinkNominateReply>) : null,
    )
    .catch(() => null)
    .then((reply) => reply ?? { error: true })

/** The search with the JavaScript (#1077): it runs as she types, the films
 * are marked with why they would not enter, and Indicar posts in the
 * background: a refusal stays on the page, the film that went in goes to
 * the film list. */
function LiveNominate({
  link,
  query,
  answer,
  refusals,
  search,
  check,
  send,
  go,
}: {
  link: NominateLink
  query: string
  answer: SearchAnswer | null
  refusals: NominateRefusals | undefined
  search: (text: string) => Promise<SearchAnswer | null>
  check: CheckNominations
  send: SendLinkNominate
  go: (href: string) => void
}) {
  const { refusals: marks, hear } = useNominationCheck(check, refusals)
  const live = useLiveSearch(true, query, answer, search, hear)
  const [busy, setBusy] = useState<string | null>(null)
  const [reply, setReply] = useState<string | null>(null)

  const nominate = async (film: FilmMatch) => {
    const form = new FormData()
    form.append('sessao', link.session)
    form.append('chave', link.token)
    form.append('presente', link.person)
    form.append('filme', film.id)
    setBusy(film.id)
    setReply(null)
    const sent = await send(form)
    if ('next' in sent) {
      go(sent.next)
      return
    }
    setBusy(null)
    setReply(
      'refused' in sent ? NOMINATE.refused(sent.refused) : NOMINATE.failed,
    )
  }

  return (
    <div className="flex flex-col gap-lg">
      <label className="flex flex-col gap-xs">
        <span className="text-control-s">{NOMINATE.label}</span>
        <input
          type="search"
          value={live.query}
          onChange={(event) => live.setQuery(event.target.value)}
          autoComplete="off"
          className={`${FIELD} w-full`}
        />
      </label>
      {reply !== null && <Alert>{reply}</Alert>}
      <div aria-live="polite" className="flex flex-col gap-sm">
        {live.searching && <p className="text-fg-2">{NOMINATE.searching}</p>}
        {live.answer && (
          <NominateResults
            answer={live.answer}
            refusals={marks}
            action={(film, wontEnter) => (
              <NominateButton
                film={film}
                busy={busy}
                wontEnter={wontEnter}
                onNominate={nominate}
              />
            )}
          />
        )}
      </div>
    </div>
  )
}

/** The app's way to the film list once the film went in. */
const goTo = (href: string) => window.location.assign(href)

/** The page: the search, its films, and what the last nomination said.
 * `search`, `check`, `send` and `go` are the app's unless a story or a
 * test gives its own. */
export function NominatePage({
  link,
  query,
  answer,
  refusals: checked,
  yours = null,
  refusal,
  failed,
  back,
  search,
  check,
  send = postLinkNominate,
  go = goTo,
}: {
  link: NominateLink
  query: string
  answer: SearchAnswer | null
  /** What the check said of `answer`'s films, on the server. */
  refusals?: NominateRefusals
  /** The film of her Indicação, already on the list: its row says so
   * whatever the check of a search said (#1357). */
  yours?: string | null
  /** The engine's reason for the last film, when it did not enter. */
  refusal: string | null
  failed: boolean
  back: string
  search?: (text: string) => Promise<SearchAnswer | null>
  check?: CheckNominations
  send?: SendLinkNominate
  go?: (href: string) => void
}) {
  const hydrated = useHydrated()
  const [apps] = useState(() => linkCalls(link))
  const refusals =
    yours === null ? checked : { ...checked, [yours]: YOUR_NOMINATION }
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
      {hydrated ? (
        <LiveNominate
          link={link}
          query={query}
          answer={answer}
          refusals={refusals}
          search={search ?? apps.search}
          check={check ?? apps.check}
          send={send}
          go={go}
        />
      ) : (
        <>
          <NominateSearch link={link} query={query} />
          {answer && (
            <NominateResults
              answer={answer}
              refusals={refusals ?? {}}
              action={(film, wontEnter) => (
                <NominateForm film={film} link={link} wontEnter={wontEnter} />
              )}
            />
          )}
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

/** The app's search and check for the link. */
const linkCalls = (link: NominateLink) => {
  const fields = {
    sessao: link.session,
    chave: link.token,
    presente: link.person,
  }
  return {
    search: (text: string) =>
      readNominateSearch({ data: { ...fields, buscar: text } }),
    check: ((films) =>
      readNominateCheck({
        data: { ...fields, filmes: [...films] },
      })) satisfies CheckNominations,
  }
}
