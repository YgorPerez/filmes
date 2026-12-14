import {
  type StremioAnswer,
  stremioAction,
  stremioInstall,
  stremioManifest,
  tokenOfHash,
} from '#/content/stremio'
import { stremioFormSubmit } from '#/content/people-mutations'
import { MutationForm } from '#/ui/post-form'
import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import type { StremioPanel, StremioQuestions } from '#/platform/stremio'
import { shortDate } from './dates'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { useMutationSubmit } from './mutation-submit'
import { FoldSection } from './ds/fold-section'
import { Panel } from './ds/panel'
import { Alert, PlainNotice } from './ds/status'

/** The Stremio add-on (#698): her ficha and the next-day question. */
const STREMIO = {
  title: 'Stremio',
  lead: 'Um add-on só seu. No Stremio aparecem os filmes que o filmes recomenda, os da Sessão de hoje e os da sua lista. Se abrir um filme por ali, no dia seguinte o filmes pergunta se você viu.',
  trakt:
    'Para não precisar responder, ligue o Trakt no Stremio (Configurações, Trakt) e conecte o mesmo Trakt aqui. O filmes vê no histórico o que você terminou.',
  /** On another Pessoa's page (#1101): the Dono reads about her, in the
   * third person, by her name. */
  of: {
    lead: (name: string) =>
      `Um add-on de ${name}. No Stremio aparecem os filmes que o filmes recomenda, os da Sessão de hoje e os da lista de ${name}. Se abrir um filme por ali, no dia seguinte o filmes pergunta se viu.`,
    trakt: (name: string) =>
      `Para ${name} não precisar responder, ligue o Trakt no Stremio de ${name} (Configurações, Trakt) e conecte o mesmo Trakt aqui. O filmes vê no histórico o que ${name} terminou.`,
    ask: (name: string, title: string, when: string) =>
      `${name} viu ${title} ${when}?`,
  },
  connected: (since: string) => `Conectado desde ${since}.`,
  disconnected: 'Ainda não conectado.',
  connect: 'Conectar ao Stremio',
  renew: 'Gerar um link novo',
  renewHint: 'O link antigo para de funcionar.',
  disconnect: 'Desconectar',
  otherOwner: 'Cada Dono conecta o próprio Stremio, em Meu gosto.',
  link: {
    title: 'Seu link do Stremio',
    install: 'Instalar no Stremio',
    copyLabel: 'Endereço do add-on',
    once: 'Este link só aparece agora. Guarde-o ou instale já; se perder, gere um novo.',
    noScript: 'Ative o JavaScript para ver o link.',
  },
  question: {
    title: 'Abriu no Stremio',
    ask: (title: string, when: string) => `Você viu ${title} ${when}?`,
    yesterday: 'ontem',
    on: (day: string) => `em ${day}`,
    rate: 'Dê uma nota',
    rating: 'Nota de 1 a 10',
    submit: 'Salvar',
    notSeen: 'Não vi',
    formLabel: (title: string) => `Se viu ${title}`,
  },
}

/** What the page says after a post (`?stremio=`). */
const STREMIO_ANSWERS = {
  conectado: 'Stremio conectado. Instale o add-on pelo link abaixo.',
  desconectado: 'Stremio desconectado. O link parou de funcionar.',
  respondido: 'Nota salva. O filme entrou nos Já vistos.',
  'nao-viu': 'Anotado. O filmes não pergunta mais desse filme.',
  'outra-dona': STREMIO.otherOwner,
  'sem-pergunta': 'Essa pergunta já foi respondida.',
  indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
  falha: 'Não deu para salvar. O erro ficou registrado.',
} satisfies Record<StremioAnswer, string>

/** The answers that are good news. */
const STREMIO_DONE: ReadonlySet<StremioAnswer> = new Set<StremioAnswer>([
  'conectado',
  'desconectado',
  'respondido',
  'nao-viu',
])

// The Stremio add-on (#698): her ficha, which connects, makes a new link or
// disconnects, and the Perguntas do Stremio ("Você viu X ontem?"), on her
// page and on the home.

/** What the last post did. */
function Answer({ answer }: { answer?: StremioAnswer }) {
  if (answer === undefined) return null
  return STREMIO_DONE.has(answer) ? (
    <PlainNotice>{STREMIO_ANSWERS[answer]}</PlainNotice>
  ) : (
    <Alert>{STREMIO_ANSWERS[answer]}</Alert>
  )
}

/** The day before `today`, both `YYYY-MM-DD`. */
const yesterdayOf = (today: string) =>
  new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10)

type QuestionProps = {
  slug: string
  name?: string
  film: string
  title: string
  when: string
  back: 'inicio' | 'pagina'
}

/** One question: a Nota from 1 to 10, or "Não vi". */
function Question({ slug, name, film, title, when, back }: QuestionProps) {
  const { question } = STREMIO
  const { onSubmit, busy } = useMutationSubmit()
  return (
    <li className="flex flex-col gap-sm border-rule py-sm not-first:border-t">
      <p>
        <span className="font-semibold">
          {name === undefined
            ? question.ask(title, when)
            : STREMIO.of.ask(name, title, when)}
        </span>{' '}
        {question.rate}
      </p>
      <MutationForm
        submit={stremioFormSubmit}
        values={{ acao: 'responder', filme: film, voltar: back }}

        action={stremioAction(slug)}
        aria-label={question.formLabel(title)}
        onSubmit={onSubmit}
        className="flex flex-wrap items-end gap-sm"
      >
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
          variant="secondary"
          name="nao-vi"
          value="sim"
          disabled={busy !== null}
        >
          {question.notSeen}
        </Button>
      </MutationForm>
    </li>
  )
}

/** Her open Perguntas do Stremio, the latest first; nothing without one.
 * `back`: where the answer comes back to. */
function StremioQuestionList({
  slug,
  name,
  questions,
  back,
}: {
  slug: string
  name?: string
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
          name={name}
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
      <AppLink
        href={stremioInstall(link.origin, link.token)}
        className={buttonClass({
          variant: 'primary',
          className: 'self-start',
        })}
      >
        {STREMIO.link.install}
      </AppLink>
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
    <MutationForm
      submit={stremioFormSubmit}
      values={{ acao: action }}
      action={stremioAction(slug)}
    >
      {children}
    </MutationForm>
  )
}

type StremioSectionProps = {
  slug: string
  /** Her name on another Pessoa's page (#1101): the ficha talks about
   * her; absent on her own (Meu gosto), where it talks to her. */
  name?: string
  panel: StremioPanel | null
  answer?: StremioAnswer
  /** A child's page (#1299): the ficha folded while not connected, since
   * the add-on is seldom hers to set up. */
  folded?: boolean
}

/** Her own ficha's controls: whether she is connected, the link right
 * after connecting (`fresh`), Conectar or a new link and Desconectar, the
 * Trakt help and her questions. */
function StremioControls({
  slug,
  name,
  panel,
  fresh,
}: {
  slug: StremioSectionProps['slug']
  name: StremioSectionProps['name']
  panel: NonNullable<StremioSectionProps['panel']>
  fresh: boolean
}) {
  const year =
    panel.since === null ? undefined : Number(panel.since.slice(0, 4))
  return (
    <>
      <p>
        {panel.connected && panel.since !== null
          ? STREMIO.connected(shortDate(panel.since, year))
          : STREMIO.disconnected}
      </p>
      <NewLink fresh={fresh} />
      <div className="flex flex-wrap items-start gap-sm">
        <PlainForm slug={slug} action="conectar">
          {/* Secondary even before she connects: on another Pessoa's page
              the one velvet is the Próximo passo (The One Velvet Rule,
              #1214, #1350). */}
          <Button
            type="submit"
            variant="secondary"
            aria-describedby={panel.connected ? 'stremio-renovar' : undefined}
          >
            {panel.connected ? STREMIO.renew : STREMIO.connect}
          </Button>
        </PlainForm>
        {panel.connected && (
          <PlainForm slug={slug} action="desconectar">
            <Button type="submit" variant="secondary">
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
      <p className="text-meta text-ink-2">
        {name === undefined ? STREMIO.trakt : STREMIO.of.trakt(name)}
      </p>
      <StremioQuestionList
        slug={slug}
        name={name}
        questions={panel.questions}
        back="pagina"
      />
    </>
  )
}

/** Her Stremio ficha on her page: whether she is connected, the link
 * right after connecting, "Conectar ao Stremio" or a new link and
 * "Desconectar", the Trakt help, and her questions. `panel` null: the
 * engine cannot run here, no ficha. */
export function StremioSection({
  slug,
  name,
  panel,
  answer,
  folded = false,
}: StremioSectionProps) {
  if (panel === null) return null
  if (folded && !panel.connected && answer === undefined)
    return (
      <FoldSection
        id="stremio"
        title={STREMIO.title}
        summary={STREMIO.disconnected}
        open={false}
      >
        <StremioBody
          slug={slug}
          name={name}
          panel={panel}
          answer={answer}
          lead={name === undefined ? STREMIO.lead : STREMIO.of.lead(name)}
        />
      </FoldSection>
    )
  return (
    // The stub of every slip of Meu gosto (#926); its id is the page's
    // `#stremio`.
    <Panel
      id="stremio"
      title={STREMIO.title}
      lead={name === undefined ? STREMIO.lead : STREMIO.of.lead(name)}
    >
      <StremioBody slug={slug} name={name} panel={panel} answer={answer} />
    </Panel>
  )
}

/** What the ficha holds under its title, open or folded. */
function StremioBody({
  slug,
  name,
  panel,
  answer,
  lead,
}: Omit<StremioSectionProps, 'panel' | 'folded'> & {
  panel: StremioPanel
  /** In the fold, which has no lead of its own. */
  lead?: string
}) {
  return (
    <>
      {lead !== undefined && <p className="text-ink-2">{lead}</p>}
      <Answer answer={answer} />
      {panel.editable ? (
        <StremioControls
          slug={slug}
          name={name}
          panel={panel}
          fresh={answer === 'conectado'}
        />
      ) : (
        <p className="text-ink-2">{STREMIO.otherOwner}</p>
      )}
    </>
  )
}
