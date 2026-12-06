import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import {
  stremioAction,
  stremioInstall,
  stremioManifest,
  tokenOfHash,
  type StremioAnswer,
} from '#/content/stremio'
import type { StremioPanel, StremioQuestions } from '#/platform/stremio'
import { shortDate } from './dates'
import { buttonVariants } from './kit/button-variants'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { useFetchForm } from './kit/fetch-form'
import { Alert, Notice } from './kit/status'
import { Button } from './shadcn/button'
import { STREMIO, STREMIO_ANSWERS, STREMIO_DONE } from './stremio.copy'

// The Stremio add-on (#698): her ficha, which connects, makes a new link or
// disconnects, and the Perguntas do Stremio ("Você viu X ontem?"), on her
// page and on the home.

/** What the last post did. */
function Answer({ answer }: { answer?: StremioAnswer }) {
  if (answer === undefined) return null
  return STREMIO_DONE.has(answer) ? (
    <Notice>{STREMIO_ANSWERS[answer]}</Notice>
  ) : (
    <Alert>{STREMIO_ANSWERS[answer]}</Alert>
  )
}

/** The day before `today`, both `YYYY-MM-DD`. */
const yesterdayOf = (today: string) =>
  new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10)

/** One question: a Nota from 1 to 10, or "Não vi". */
function Question({
  slug,
  film,
  title,
  when,
  back,
}: {
  slug: string
  film: string
  title: string
  when: string
  back: 'inicio' | 'pagina'
}) {
  const { question } = STREMIO
  const { onSubmit, busy } = useFetchForm()
  return (
    <li className="flex flex-col gap-sm border-rule py-sm not-first:border-t">
      <p>
        <span className="font-semibold">{question.ask(title, when)}</span>{' '}
        {question.rate}
      </p>
      <form
        method="post"
        action={stremioAction(slug)}
        aria-label={question.formLabel(title)}
        onSubmit={onSubmit}
        className="flex flex-wrap items-end gap-sm"
      >
        <input type="hidden" name="acao" value="responder" />
        <input type="hidden" name="filme" value={film} />
        <input type="hidden" name="voltar" value={back} />
        <FieldLabel label={question.rating}>
          <select name="nota" defaultValue="8" className={`${FIELD} w-24`}>
            {Array.from({ length: 10 }, (_, i) => String(10 - i)).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </FieldLabel>
        <Button type="submit" variant="primary" disabled={busy !== null}>
          {question.submit}
        </Button>
        <Button
          type="submit"
          variant="option"
          name="nao-vi"
          value="sim"
          disabled={busy !== null}
        >
          {question.notSeen}
        </Button>
      </form>
    </li>
  )
}

/** Her open Perguntas do Stremio, the latest first; nothing without one.
 * `back`: where the answer comes back to. */
function StremioQuestionList({
  slug,
  questions,
  back,
}: {
  slug: string
  questions: StremioQuestions
  back: 'inicio' | 'pagina'
}) {
  if (questions.list.length === 0) return null
  const yesterday = yesterdayOf(questions.today)
  const year = Number(questions.today.slice(0, 4))
  return (
    <ul className="flex flex-col">
      {questions.list.map((q) => (
        <Question
          key={`${q.film}-${q.date}`}
          slug={slug}
          film={q.film}
          title={q.year === null ? q.title : `${q.title} (${q.year})`}
          when={
            q.date === yesterday
              ? STREMIO.question.yesterday
              : STREMIO.question.on(shortDate(q.date, year))
          }
          back={back}
        />
      ))}
    </ul>
  )
}

/** The home's card of her Perguntas do Stremio; nothing without one. */
export function StremioReminder({
  slug,
  questions,
  answer,
}: {
  slug: string
  questions: StremioQuestions
  answer?: StremioAnswer
}) {
  if (questions.list.length === 0 && answer === undefined) return null
  return (
    <section
      id="stremio"
      aria-labelledby="stremio-perguntas"
      className="flex scroll-mt-2xl flex-col gap-md rounded-card border border-rule bg-surface p-xl"
    >
      <h2 id="stremio-perguntas" className="font-display text-title">
        {STREMIO.question.title}
      </h2>
      <Answer answer={answer} />
      <StremioQuestionList slug={slug} questions={questions} back="inicio" />
    </section>
  )
}

type NewLinkValue = { readonly origin: string; readonly token: string }

/** The last token a page's fragment brought: the page then puts the
 * fragment back to `#stremio`, and the link stays on screen. */
let fragmentLink: NewLinkValue | null = null

const newLink = (): NewLinkValue | null => {
  const token = tokenOfHash(window.location.hash)
  if (token !== null && token !== fragmentLink?.token)
    fragmentLink = { origin: window.location.origin, token }
  return fragmentLink
}

const noSubscription = () => () => {}

/** The link the connect just made, from the page's fragment: shown once,
 * then the fragment goes back to `#stremio`. Before the JavaScript, a line
 * that asks for it. */
function NewLink({ fresh }: { fresh: boolean }) {
  const stored = useSyncExternalStore(noSubscription, newLink, () => null)
  // Only on the answer of a connect (`?stremio=conectado`).
  const link = fresh ? stored : null
  useEffect(() => {
    if (link === null) return
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}#stremio`,
    )
  }, [link])
  if (link === null)
    return fresh ? (
      <noscript>
        <p className="text-meta text-ink-2">{STREMIO.link.noScript}</p>
      </noscript>
    ) : null
  const manifest = stremioManifest(link.origin, link.token)
  return (
    <div className="flex flex-col gap-sm rounded-rail bg-surface-2 p-md">
      <p className="font-display text-field-label">{STREMIO.link.title}</p>
      <a
        href={stremioInstall(link.origin, link.token)}
        className={buttonVariants({
          variant: 'primary',
          className: 'self-start',
        })}
      >
        {STREMIO.link.install}
      </a>
      <FieldLabel label={STREMIO.link.copyLabel}>
        <input
          readOnly
          value={manifest}
          className={`${FIELD} w-full`}
          onFocus={(event) => event.currentTarget.select()}
        />
      </FieldLabel>
      <p className="text-meta text-ink-2">{STREMIO.link.once}</p>
    </div>
  )
}

/** A plain POST of her ficha: the connect comes back with the link in
 * the fragment, which a page load reads. */
function PlainForm({
  slug,
  action,
  children,
}: {
  slug: string
  action: 'conectar' | 'desconectar'
  children: ReactNode
}) {
  return (
    <form method="post" action={stremioAction(slug)}>
      <input type="hidden" name="acao" value={action} />
      {children}
    </form>
  )
}

/** Her Stremio ficha on her page: whether she is connected, the link
 * right after connecting, "Conectar ao Stremio" or a new link and
 * "Desconectar", the Trakt help, and her questions. `panel` null: the
 * engine cannot run here, no ficha. */
export function StremioSection({
  slug,
  panel,
  answer,
}: {
  slug: string
  panel: StremioPanel | null
  answer?: StremioAnswer
}) {
  if (panel === null) return null
  const year =
    panel.since === null ? undefined : Number(panel.since.slice(0, 4))
  return (
    <section
      id="stremio"
      aria-labelledby="stremio-titulo"
      className="flex scroll-mt-2xl flex-col gap-xl rounded-card border border-rule bg-surface p-xl"
    >
      <div className="flex flex-col gap-xs">
        <h2 id="stremio-titulo" className="font-display text-title">
          {STREMIO.title}
        </h2>
        <p className="text-meta text-ink-2">{STREMIO.lead}</p>
      </div>
      <Answer answer={answer} />
      {panel.editable ? (
        <>
          <p>
            {panel.connected && panel.since !== null
              ? STREMIO.connected(shortDate(panel.since, year))
              : STREMIO.disconnected}
          </p>
          <NewLink fresh={answer === 'conectado'} />
          <div className="flex flex-wrap items-start gap-sm">
            <PlainForm slug={slug} action="conectar">
              <Button
                type="submit"
                variant={panel.connected ? 'option' : 'primary'}
                aria-describedby={
                  panel.connected ? 'stremio-renovar' : undefined
                }
              >
                {panel.connected ? STREMIO.renew : STREMIO.connect}
              </Button>
            </PlainForm>
            {panel.connected && (
              <PlainForm slug={slug} action="desconectar">
                <Button type="submit" variant="option">
                  {STREMIO.disconnect}
                </Button>
              </PlainForm>
            )}
          </div>
          {panel.connected && (
            <p id="stremio-renovar" className="text-meta text-ink-2">
              {STREMIO.renewHint}
            </p>
          )}
          <p className="text-meta text-ink-2">{STREMIO.trakt}</p>
          <StremioQuestionList
            slug={slug}
            questions={panel.questions}
            back="pagina"
          />
        </>
      ) : (
        <p className="text-ink-2">{STREMIO.otherOwner}</p>
      )}
    </section>
  )
}
