import type { LoginRefusal } from '#/content/login-refusal'
import {
  TRAKT_CONNECT,
  TRAKT_DISCONNECT,
  type TraktError,
} from '#/content/trakt-form'
import { EXAMPLE_PATH, MY_TASTE } from '#/content/paths'
import { JOIN_PATH } from '#/content/join-code'
import { googleLoginPath } from '#/content/login-back'
import { LOGIN, TRAKT_SCREEN as TRAKT } from './login.copy'
import { Alert } from './kit/status'
import { buttonVariants } from './kit/button-variants'
import { SiteFooter } from './kit/site-footer'
import { Slip } from './kit/slip'
import { BrandBar } from './outside-shell'
import { ShadcnButton as Button } from './shadcn/button'
import { buttonClass } from './ds/button-class'

// The pages without a Dono, so outside the app shell: `/entrar`, and
// `/trakt` before the login (a Dono sees it in the shell).
//
// `/entrar`: the bar with "filmes", what filmes is (#921) and one raised
// card with the one brand button (#1035, the Sala de cinema system). The button is a link, since `/auth/google` answers a GET with the
// redirect to Google. When sign-in is off here the orange button says
// "Tentar de novo" (#345): the retry is the only thing to do there, and the
// same link lands on Google once the server has sign-in again, or back on
// this refusal. Both pages end with the footer that
// links the sources' credits. On `/entrar` the bar and the footer take the
// card's 464px, so "filmes" sits over the card's left edge.

/** Under the title: the refusal, the deleted Conta, or the lead. */
function LoginLead({
  refusal,
  deleted,
}: {
  refusal: LoginRefusal | undefined
  deleted: boolean
}) {
  if (refusal) return <Alert>{LOGIN.refusals[refusal]}</Alert>
  return deleted ? (
    <p role="status" className="text-balance">
      {LOGIN.deleted}
    </p>
  ) : (
    <p className="text-balance">{LOGIN.lead}</p>
  )
}

/** What filmes is, above the card (#921): one sentence, a small Cartaz,
 * the way to a whole one (#1178: "Ver um exemplo", a made-up night's
 * Cartaz on a page of its own, so its weight stays out of `/entrar`) and
 * the three steps of a night. The Cartaz is drawn, not a screenshot, so
 * `/entrar` loads no image. */
function LoginIntro() {
  const { intro } = LOGIN
  const spines = ['bg-brand', 'bg-line-strong', 'bg-fg-2']
  return (
    <div className="flex flex-col gap-4">
      <p className="text-title-m text-balance font-stretch-condensed">
        {intro.lead}
      </p>
      <ol
        role="img"
        aria-label={intro.picture}
        className="flex flex-col gap-2 rounded-lg border border-line bg-raised p-3"
      >
        {intro.films.map((film, index) => (
          <li
            key={film.title}
            className="flex items-stretch gap-3 rounded-md bg-sunken py-2 pr-3 pl-2"
          >
            <span className={`w-1.5 shrink-0 rounded-full ${spines[index]}`} />
            <span className="flex min-w-0 flex-col">
              <span className="text-title-s">{`${index + 1}. ${film.title}`}</span>
              <span className="text-caption text-pretty text-fg-2">
                {film.why}
              </span>
            </span>
          </li>
        ))}
      </ol>
      <a
        href={EXAMPLE_PATH}
        className={buttonClass({
          variant: 'quiet',
          className: '-mt-2 self-start',
        })}
      >
        {intro.example}
      </a>
      <ol
        aria-label={intro.stepsLabel}
        className="flex list-decimal flex-col gap-1 pl-6 text-body-m"
      >
        {intro.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
  )
}

/** `deleted`: she just deleted her Conta (#606), and the page says so.
 * `back`: the title's page the login comes back to (#1175). */
export function Login({
  refusal,
  deleted = false,
  back,
}: {
  refusal?: LoginRefusal
  deleted?: boolean
  back?: string
}) {
  const buttonLabel =
    refusal === 'reivindicar'
      ? LOGIN.otherAccount
      : refusal === 'indisponivel'
        ? LOGIN.retry
        : LOGIN.google

  return (
    <div className="flex min-h-dvh flex-col">
      <BrandBar column="max-w-[464px]" />
      <main className="mx-auto flex w-full max-w-[464px] flex-col gap-8 px-4 py-8 sm:pt-14">
        <LoginIntro />
        <section
          aria-labelledby="entrar"
          className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-6 text-fg"
        >
          <p className="text-overline text-fg-2">{LOGIN.taglineLabel}</p>
          <div className="flex flex-col gap-4">
            <h1
              id="entrar"
              className="text-display text-balance font-stretch-condensed"
            >
              {LOGIN.title}
            </h1>
            <LoginLead refusal={refusal} deleted={deleted} />
            <a
              href={googleLoginPath(back)}
              className={buttonClass({ className: 'sm:self-start' })}
            >
              {buttonLabel}
            </a>
            {/* Votar numa Sessão needs no account (#1037). */}
            <a
              href={JOIN_PATH}
              className={buttonClass({
                variant: 'quiet',
                className: 'sm:self-start',
              })}
            >
              {LOGIN.joinCode}
            </a>
            {refusal !== 'reivindicar' && (
              <p className="border-t border-line pt-4 text-caption text-pretty text-fg-2">
                {LOGIN.access}
              </p>
            )}
          </div>
        </section>
      </main>
      <SiteFooter width="card" />
    </div>
  )
}

// `/trakt` (#295): any Pessoa with an email signs in with Google, consents
// and connects her own Trakt, or disconnects it.

type TraktPage =
  | { status: 'unavailable' }
  | { status: 'login' }
  | { status: 'connected' | 'disconnected'; name: string }

export function TraktScreen({
  page,
  error,
  inApp = false,
}: {
  page: TraktPage
  error?: TraktError
  /** A Dono is logged in: the page sits in the app shell, with the way
   * back to Importar (#274). */
  inApp?: boolean
}) {
  const body = (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-xl px-2xl py-3xl">
      {inApp && (
        <a
          href={`${MY_TASTE}/importar`}
          className={buttonVariants({
            variant: 'option',
            className: 'self-start',
          })}
        >
          {TRAKT.back}
        </a>
      )}
      <h1 className="font-display text-counter-title">{TRAKT.heading}</h1>
      {error && <Alert>{TRAKT.errors[error]}</Alert>}
      <Slip id="trakt-history" title={TRAKT.title}>
        <div className="flex flex-col items-start gap-lg">
          <TraktBody page={page} />
        </div>
      </Slip>
      <p className="text-meta text-ink-2">{TRAKT.notEndorsed}</p>
    </main>
  )
  if (inApp) return body
  return (
    <div className="flex min-h-dvh flex-col">
      {body}
      <SiteFooter />
    </div>
  )
}

/** What the connection holds: sign in, consent and connect, or the
 * connected account and the way to disconnect it. */
function TraktBody({ page }: { page: TraktPage }) {
  if (page.status === 'unavailable') return <p>{TRAKT.unavailable}</p>
  if (page.status === 'login')
    return (
      <>
        <p>{TRAKT.login}</p>
        <a
          href="/auth/google"
          className={buttonVariants({ variant: 'primary' })}
        >
          {TRAKT.google}
        </a>
      </>
    )
  return (
    <>
      <p className="font-semibold">{page.name}</p>
      {page.status === 'connected' ? (
        <>
          <p>{TRAKT.connected}</p>
          <form action={TRAKT_DISCONNECT} method="post">
            <Button type="submit" variant="option">
              {TRAKT.disconnect}
            </Button>
          </form>
        </>
      ) : (
        <form
          action={TRAKT_CONNECT}
          method="post"
          className="flex w-full flex-col items-start gap-lg"
        >
          <TraktConsent />
          <label className="flex min-h-touch w-full cursor-pointer items-center gap-md rounded-field bg-surface-2 px-lg py-sm">
            <input
              type="checkbox"
              name="consentir"
              value="sim"
              required
              className="size-5 shrink-0 accent-ink"
            />
            <span>{TRAKT.consent}</span>
          </label>
          <Button type="submit">{TRAKT.connect}</Button>
          <p className="text-meta text-ink-2">{TRAKT.after}</p>
        </form>
      )}
    </>
  )
}

/** What the connection reads and what it sends, apart (#274). */
function TraktConsent() {
  return (
    <div className="flex flex-col gap-sm">
      {TRAKT.does.map(({ title, items }) => (
        <div key={title} className="flex flex-col gap-2xs">
          <p className="font-display text-field-label">{title}</p>
          <ul className="flex list-disc flex-col gap-2xs pl-2xl text-evidence">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
