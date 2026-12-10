import { useHydrated } from '@tanstack/react-router'
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  sectionOfSpot,
  type FieldProblem,
  type PersonNotice,
  type PersonRefusal,
} from '#/content/person-action'
import {
  imdbCsvPath,
  letterboxdCsvPath,
  importsPath,
  QUEUE_PATH,
  DIARY_PATH,
  RATINGS_PATH,
  statsPath,
} from '#/content/paths'
import { ratingModeFor } from '#/content/gallery-rating'
import { sessionPath } from '#/content/session-paths'
import { TRAKT_PATH } from '#/content/trakt-form'
import type { PushSettingsView } from '#/platform/push'
import type { PersonPage } from '#/platform/people'
import type { ShowDone } from '#/content/show-progress'
import type { ShowsView } from '#/platform/show-progress'
import { ShowProgress } from './show-progress'
import type { TasteSummary } from '@filmes/engine'
import { KitIcon as Icon } from './kit/icon'
import { OwnerTag } from './kit/owner-tag'
import { FoldRow } from './kit/fold-row'
import { Panel } from './ds/panel'
import { ScreenBackLink } from './ds/screen'
import { YOU_BACK } from './tab-landings.copy'
import {
  ActionForm,
  ActionForms,
  Alert,
  Item,
  Items,
  Meta,
  PlainNotice,
  RemoveForm,
  SelectField,
  Submit,
  TextField,
  useRefusedInPlace,
} from './person-parts'
import { RatingScale } from './rating-scale'
import { TargetField, type Target } from './film-lookup'
import { ClaimLinkRow } from './claim-link'
import { MyDataDownload } from './my-data'
import { MyStartSections, type MyStart } from './my-start'
import { usePreviewedPick } from './adjustment-preview'
import {
  AdjustmentPreviewer,
  type PreviewAdjustment,
} from './adjustment-previewer'
import { DeleteAccountLink } from './account-deletion'
import { ACCOUNT_DELETION_PAGE } from '#/content/account-deletion-form'
import { CHOICE_PATH } from '#/content/choice-settings'
import { CompatibilitySection } from './person-compatibility'
import { KeepersFold } from './person-keepers'
import { FavoritesSlip } from './person-favorites'
import { StrengthMark } from './ds/evidence-line'
import { TasteAnalysisSlip } from './person-taste-analysis'
import { PushSettings } from './push-settings'
import { NameSlip } from './person-name'
import { ChildAgeSlip } from './person-child-age'
import { MyTasteTabs } from './my-taste-tabs'
import { myTastePath, type MyTasteTab } from '#/content/my-taste-tabs'
import { PERSON } from './person.copy'
import { buttonClass } from './ds/button-class'
import { shortDate, weekdayDate } from './dates'
import { FilmTitle } from './kit/film-title'

type Statement = PersonPage['stated'][number]
type Reaction = keyof typeof PERSON.reactions

const REACTION_OPTIONS = [
  { value: '', label: PERSON.noReaction },
  ...Object.entries(PERSON.reactions).map(([value, label]) => ({
    value,
    label,
  })),
]

/** What the last form did and where (#273): the ficha that posted says it
 * inside, where the Dono's eyes are, not under the h1. */
type Posted = {
  spot?: string
  notice?: PersonNotice
  refusal?: PersonRefusal
  problem?: FieldProblem
  name: string
  own: boolean
}

const PostedAt = createContext<Posted>({ name: '', own: false })

/** The field the server refused in the form of ficha `id`, when it came
 * back refused there. */
function useRefusedField(id: string): FieldProblem | null {
  const { spot, refusal, problem } = useContext(PostedAt)
  return spot !== undefined &&
    sectionOfSpot(spot) === id &&
    refusal === 'pedido' &&
    problem
    ? problem
    : null
}

/** What a save or a Tirar did, by the ficha that posted it: "Veto
 * gravado.". */
const noticeIn = (
  spot: string | undefined,
  notice: PersonNotice,
): string | undefined => {
  if (spot === undefined) return undefined
  const words: Partial<Record<string, Partial<Record<PersonNotice, string>>>> =
    PERSON.savedIn
  return words[sectionOfSpot(spot)]?.[notice]
}

/** The hint of a form's Fonte: on her own page, what she says counts as
 * said by her (#274). */
function useSourceHint(fallback: string) {
  const { own } = useContext(PostedAt)
  return own ? PERSON.ownSourceHint : PERSON.sourceHint(fallback)
}

/** The words of a notice or a refusal, for her. */
function useAnswerText() {
  const { name, spot, problem } = useContext(PostedAt)
  return {
    notice: (notice: PersonNotice) =>
      noticeIn(spot, notice) ?? PERSON.notices(name)[notice],
    refusal: (refusal: PersonRefusal) =>
      refusal === 'pedido' && problem
        ? PERSON.fieldProblem(problem)
        : PERSON.refusals(name)[refusal],
  }
}

/** What the last form did, inside the ficha `id` that posted it. An
 * Ajuste says it beside its own row instead. */
function SpotStatus({ id }: { id: string }) {
  const { spot, notice, refusal } = useContext(PostedAt)
  const stale = useRefusedInPlace()
  const text = useAnswerText()
  const { saved } = useContext(Editing)
  if (stale || spot === undefined || sectionOfSpot(spot) !== id) return null
  if (spot.startsWith('ajuste-') && !refusal) return null
  // An edit says it beside its item (#330).
  if (notice === 'editado' && saved !== undefined && !refusal) return null
  if (refusal) return <Alert>{text.refusal(refusal)}</Alert>
  return notice ? <PlainNotice>{text.notice(notice)}</PlainNotice> : null
}

/** Her Trakt connection, as Meu gosto's Notas say it (#274). */
type TraktState = 'connected' | 'disconnected' | null

type PersonScreenProps = {
  slug: string
  page: PersonPage | 'unknown' | null
  notice?: PersonNotice
  refusal?: PersonRefusal
  spot?: string
  problem?: FieldProblem
  /** Meu gosto's part of the setup guide; only on her own page. */
  start?: MyStart
  /** On Meu gosto, her Trakt connection; null when the server has no
   * Trakt. */
  trakt?: TraktState
  /** On Meu gosto, the films of her imports that wait in the queue. */
  pending?: number
  /** On Meu gosto, her genres and directors. */
  taste?: TasteSummary | null
  /** On Meu gosto, the switch of her Perfil (#594); none without a Conta. */
  profile?: ReactNode
  /** Meu gosto's "Seus dados" with what the page adds (#642). */
  myData?: ReactNode
  /** On Meu gosto, "Avisos neste aparelho" (#582): her browsers, null
   * when the engine could not read them. */
  push?: PushSettingsView | null
  /** Before the JavaScript, the item open for editing (`?editar=`). */
  editing?: string
  /** The item an edit just saved (`?item=`), marked in its place. */
  saved?: string
  /** Her shows in progress and finished (#520); null when the engine
   * cannot say. */
  shows?: ShowsView | null
  /** What the last marking of an episode did. */
  showDone?: ShowDone
  /** On Meu gosto, her own Programas (#635). */
  programs?: ReactNode
  /** Her Stremio ficha (#698). */
  stremio?: ReactNode
  /** What other screens add on top of Meu gosto: the notice of her
   * hidden Perfil (#604). */
  banner?: ReactNode
  /** What other screens add at the foot of Meu gosto: Bloqueados (#604). */
  children?: ReactNode
  /** With the JavaScript, the preview of an Ajuste before it is saved
   * (#544). */
  previewAdjustment?: PreviewAdjustment
  /** On Meu gosto, the tab open (#926). */
  tab?: MyTasteTab
}

/** `/pessoas/<slug>`, or Meu gosto for the Dono's own. Another Pessoa's
 * opens with how much the filmes knows of her and the one next step
 * (#273); then her Sessões and Notas on the left, and on the right what
 * the Dono acts on: the open questions, the Vetos, and "Afinar" folded
 * (Ajustes, Declarados, Relatos, Acesso). Meu gosto opens with its
 * glance and the setup guide's leftovers (`start`). Every form is a plain
 * POST that comes back to the ficha that posted it (`spot`, `#<spot>`),
 * which says what happened (`notice`, `refusal`, the refused field in
 * `problem`); with the JavaScript, it goes by `fetch` and reloads the
 * page in place (`ActionForm`). `page` is null when the engine cannot run
 * on this server. */
export function PersonScreen({
  slug,
  page,
  notice,
  refusal,
  spot,
  problem,
  start,
  trakt = null,
  pending = 0,
  taste = null,
  profile,
  myData,
  push,
  editing,
  saved,
  shows = null,
  showDone,
  programs,
  stremio,
  banner,
  children,
  previewAdjustment,
  tab = 'gosto',
}: PersonScreenProps) {
  if (page === 'unknown') return <UnknownPerson />
  const own = page !== null && page.person === page.viewer.person
  return (
    // Meu gosto is one column at every width (#926): two columns of
    // fichas of different heights never ended together.
    <main
      className={`ds-bridge mx-auto flex max-w-page flex-col gap-6 bg-canvas px-4 pt-2 pb-10 font-ui text-fg min-[900px]:pt-6 ${own ? '' : 'min-[900px]:max-w-wide'}`}
    >
      {banner}
      <ScreenBackLink
        back={own ? YOU_BACK : { href: '/pessoas', label: PERSON.back }}
      />
      {page === null ? (
        <Alert>{PERSON.unavailable}</Alert>
      ) : (
        <PostedAt.Provider
          value={{ spot, notice, refusal, problem, name: page.name, own }}
        >
          <ActionForms name={page.name}>
            <AdjustmentPreviewer.Provider value={previewAdjustment}>
              <EditingItem initial={editing} saved={saved}>
                <PersonHeader slug={slug} page={page} own={own} />
                {own && <MyTasteTabs current={tab} />}
                <PersonColumns
                  slug={slug}
                  page={page}
                  own={own}
                  tab={tab}
                  start={start}
                  trakt={trakt}
                  pending={pending}
                  taste={taste}
                  shows={
                    shows && (
                      <ShowProgress
                        shows={shows}
                        where="pessoa"
                        done={showDone}
                        finished
                        slip={own}
                      />
                    )
                  }
                  programs={programs}
                  stremio={stremio}
                  profile={profile}
                  myData={myData}
                  push={push}
                >
                  {own && children}
                </PersonColumns>
              </EditingItem>
            </AdjustmentPreviewer.Provider>
          </ActionForms>
        </PostedAt.Provider>
      )}
      {!own && children}
    </main>
  )
}

type PersonColumnsProps = {
  slug: string
  page: PersonPage
  own: boolean
  start?: MyStart
  trakt: TraktState
  pending: number
  taste: TasteSummary | null
  /** Continuar assistindo (#520). */
  shows: ReactNode
  programs?: ReactNode
  stremio?: ReactNode
  profile?: ReactNode
  /** Meu gosto's "Seus dados" with what the page adds (#642). */
  myData?: ReactNode
  push?: PushSettingsView | null
  /** Meu gosto's tab (#926). */
  tab: MyTasteTab
  /** What Meu gosto's route adds to Conta: Bloqueados (#604). */
  children?: ReactNode
}

/** Another Pessoa's page from 900px: two columns in the order a phone
 * reads them (#273), what the Dono acts on at the left (her Favoritos, the
 * open questions, the Vetos, the Já vistos) and her Sessões and Notas at
 * the right, her Compatibilidade (#403) after the Notas. Then, the whole
 * width, "Afinar", the claim link and "Remover Pessoa": the DOM, the focus
 * and the screen go the same way at every width. Meu gosto is one column,
 * split in tabs (#926): `OwnTab`. */
function PersonColumns({
  slug,
  page,
  own,
  start,
  trakt,
  pending,
  taste,
  shows,
  programs,
  stremio,
  profile,
  myData,
  push,
  tab,
  children,
}: PersonColumnsProps) {
  const { spot } = useContext(PostedAt)
  const posted = spot === undefined ? undefined : sectionOfSpot(spot)
  const favorites = (
    <FavoritesSlip
      slug={slug}
      favorites={page.favorites}
      own={own}
      open={posted === 'favoritos' || undefined}
      status={<SpotStatus id="favoritos" />}
    />
  )
  const notes = (
    <NotesAndCompatibility
      slug={slug}
      page={page}
      own={own}
      pending={pending}
      trakt={trakt}
    />
  )
  if (own)
    return (
      <OwnTab
        tab={tab}
        slug={slug}
        page={page}
        start={start}
        pending={pending}
        taste={taste}
        favorites={favorites}
        notes={notes}
        shows={shows}
        programs={programs}
        stremio={stremio}
        profile={profile}
        myData={myData}
        push={push}
        keepers={
          page.keepers && (
            <KeepersFold
              slug={slug}
              keepers={page.keepers}
              open={posted === 'cuidam' || undefined}
              status={<SpotStatus id="cuidam" />}
            />
          )
        }
      >
        {children}
      </OwnTab>
    )
  return (
    <>
      <div className="grid gap-2xl min-[900px]:grid-cols-2 min-[900px]:items-start">
        <div className={column}>
          {favorites}
          {!page.owner && (
            <ChildAgeSlip
              slug={slug}
              name={page.name}
              birthYear={page.birthYear}
              age={page.childAge}
              status={<SpotStatus id="idade" />}
            />
          )}
          <Taste slug={slug} page={page} />
          {stremio}
        </div>
        <div className={column}>
          {shows}
          <SessionsWith page={page} />
          {notes}
        </div>
      </div>
      <Refine
        slug={slug}
        page={page}
        open={posted !== undefined && REFINE.has(posted)}
      />
      {!page.owner && <ClaimLinkRow slug={slug} name={page.name} />}
      <RemovePerson slug={slug} page={page} />
    </>
  )
}

const column = 'flex min-w-0 flex-col gap-2xl'

type OwnTabProps = {
  tab: MyTasteTab
  slug: string
  page: PersonPage
  start?: MyStart
  pending: number
  taste: TasteSummary | null
  favorites: ReactNode
  notes: ReactNode
  shows: ReactNode
  programs?: ReactNode
  stremio?: ReactNode
  profile?: ReactNode
  /** Meu gosto's "Seus dados" with what the page adds (#642). */
  myData?: ReactNode
  push?: PushSettingsView | null
  keepers: ReactNode
  children?: ReactNode
}

/** Meu gosto's tab (#926), one column. Gosto: the glance, the contents,
 * her Favoritos, her shows, her Notas, what she said, then her Programas.
 * Ajustes: her Ajustes, Declarados and Relatos, open (#1044). Dados e apps: the connector and the steps she skipped, Stremio
 * and her package. Avisos: her browsers. Conta: her name, her Perfil, who
 * keeps her, whom she blocks, and last, apart, Excluir minha conta. */
function OwnTab(props: OwnTabProps) {
  const { tab, slug, page, start, stremio, myData, push } = props
  switch (tab) {
    case 'gosto':
      return <TasteTab {...props} />
    case 'afinar':
      return (
        <div className={column}>
          <RefineParts slug={slug} page={page} />
        </div>
      )
    case 'dados':
      return (
        <div className={column}>
          {start && <MyStartSections start={start} person={slug} />}
          {stremio}
          {myData ?? <MyDataDownload />}
        </div>
      )
    case 'avisos':
      return (
        <div className={column}>
          {push !== undefined && <PushSettings initial={push} />}
        </div>
      )
    case 'conta':
      return <AccountTab {...props} name={page.name} />
  }
}

/** Meu gosto's Gosto (#926). */
function TasteTab({
  slug,
  page,
  pending,
  taste,
  favorites,
  notes,
  shows,
  programs,
}: OwnTabProps) {
  return (
    <div className={column}>
      <Glance page={page} pending={pending} taste={taste} />
      <Contents page={page} />
      {favorites}
      {shows}
      {notes}
      <Taste slug={slug} page={page} />
      {programs}
    </div>
  )
}

/** Meu gosto's Conta (#926): Excluir minha conta closes it, apart. */
function AccountTab({
  slug,
  name,
  profile,
  keepers,
  children,
}: OwnTabProps & { name: string }) {
  const problem = useRefusedField('nome')
  return (
    <div className={column}>
      <NameSlip
        slug={slug}
        name={name}
        status={<SpotStatus id="nome" />}
        problem={problem}
      />
      {profile}
      {keepers}
      {children}
      <DeleteAccountLink href={ACCOUNT_DELETION_PAGE} />
    </div>
  )
}

/** Her Notas, the reading of her taste, then her Compatibilidade
 * (#403). */
function NotesAndCompatibility({
  slug,
  page,
  own,
  pending,
  trakt,
}: {
  slug: string
  page: PersonPage
  own: boolean
  pending: number
  trakt: TraktState
}) {
  return (
    <>
      <Notes
        slug={slug}
        own={own}
        page={page}
        pending={own ? pending : 0}
        trakt={own ? trakt : null}
      />
      {page.tasteAnalysis && (
        <TasteAnalysisSlip
          analysis={page.tasteAnalysis}
          own={own}
          name={page.name}
        />
      )}
      {page.compatibility && (
        <CompatibilitySection
          name={page.name}
          viewer={page.viewer.person}
          compatibility={page.compatibility}
        />
      )}
    </>
  )
}

/** Meu gosto's line of her Trakt connection, in the Notas (#274): whether
 * it is connected, and the way to the connection. */
function TraktStatus({ state }: { state: 'connected' | 'disconnected' }) {
  const { trakt } = PERSON.notes
  return (
    <p className="text-meta text-ink-2">
      {trakt.state(state === 'connected')} ·{' '}
      <a href={TRAKT_PATH} className="text-ink underline underline-offset-3">
        {trakt.link(state === 'connected')}
      </a>
    </p>
  )
}

/** No Pessoa has the address's slug (#273): the route's 404. */
export function UnknownPerson() {
  const { unknown } = PERSON
  return (
    // The Pessoa route is `wide`, so the bar is: the block takes its
    // column too (#273).
    <main className="mx-auto flex max-w-[720px] flex-col gap-xl px-2xl py-3xl min-[900px]:max-w-[1040px]">
      <div className="flex flex-col gap-xs">
        <h1 className="font-display text-page-title">{unknown.title}</h1>
        <p className="max-w-[60ch] text-ink-2">{unknown.lead}</p>
      </div>
      <a
        href="/pessoas"
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {unknown.back}
      </a>
    </main>
  )
}

/** Her name (on Meu gosto, the page's name, then the name the Sessões give
 * her) and aliases; on another Pessoa's, how much the filmes knows of her
 * and the next step. What the last form did shows here only when no ficha
 * posted it (a new Pessoa). */
function PersonHeader({
  slug,
  page,
  own,
}: {
  slug: string
  page: PersonPage
  own: boolean
}) {
  const { spot, notice, refusal } = useContext(PostedAt)
  const text = useAnswerText()
  // A form's refusal in place says what the last post did now.
  const stale = useRefusedInPlace()
  const here = spot === undefined && !stale
  return (
    <>
      <div className="flex flex-col gap-xs">
        {/* The sticker beside the h1, not in it: the heading is her name
            alone (#273). */}
        <div className="flex flex-wrap items-center gap-sm">
          <h1 className="text-display text-balance font-stretch-condensed min-[900px]:text-display-wide">
            {own ? PERSON.myTaste : page.name}
          </h1>
          {!own && page.owner && <OwnerTag />}
        </div>
        {own ? (
          <Meta parts={[PERSON.ownName(page.name, page.aliases)]} />
        ) : (
          <Summary slug={slug} page={page} />
        )}
      </div>
      {here && refusal && (
        <Alert>
          {text.refusal(refusal)}
          {refusal === 'exportar' && <DownloadAgain slug={slug} />}
        </Alert>
      )}
      {here && notice && <PlainNotice>{text.notice(notice)}</PlainNotice>}
    </>
  )
}

/** After a CSV that did not come, the two downloads again, inside the
 * alert that says so (#276). */
function DownloadAgain({ slug }: { slug: string }) {
  const { notes } = PERSON
  const link = 'text-ink underline underline-offset-3'
  return (
    <span className="mt-xs block">
      {notes.retry}{' '}
      <a href={imdbCsvPath(slug)} className={link}>
        {notes.retryImdb}
      </a>
      {' · '}
      <a href={letterboxdCsvPath(slug)} className={link}>
        {notes.retryLetterboxd}
      </a>
    </span>
  )
}

/** Another Pessoa at a glance (#273): "também Quinzinho · 4 Notas · 1
 * Veto", or "falta conhecer"; what her Notas say she likes; and the one
 * next step, the page's orange button: when she has no Nota, rating what
 * she saw if a Dono keeps her (#1101) or else her history; else the open
 * questions, else a first Veto, else a film with her. */
function Summary({ slug, page }: { slug: string; page: PersonPage }) {
  const { summary } = PERSON
  // Her scale's count, as Meu gosto and the Pessoas say it (#1230).
  const notes = page.progress?.rated ?? page.ratings?.length ?? 0
  const counts = [
    notes > 0 ? summary.notes(notes) : null,
    page.vetoes.length > 0 ? summary.vetoes(page.vetoes.length) : null,
    page.openQuestions.length > 0
      ? summary.questions(page.openQuestions.length)
      : null,
    page.sessions.total > 0 ? summary.sessions(page.sessions.total) : null,
  ].filter((part) => part !== null)
  const next = nextStep(slug, page)
  const likes = likesOf(page)
  return (
    <>
      <Meta
        parts={[
          page.aliases.length > 0 ? PERSON.aliases(page.aliases) : null,
          page.childAge == null ? null : summary.child(page.childAge),
          ...(counts.length > 0 ? counts : [summary.unknown]),
        ]}
      />
      {likes && <p className="max-w-[60ch]">{likes}</p>}
      {next && <NextStep step={next[0]} href={next[1]} />}
    </>
  )
}

/** The page's one next step (#273): its label, and the orange button. */
function NextStep({ step, href }: { step: string; href: string }) {
  return (
    <div className="mt-sm flex flex-col items-start gap-xs">
      <span className="font-display text-label text-ink-2 uppercase">
        {PERSON.summary.next}
      </span>
      <a href={href} className={buttonClass()}>
        {step}
      </a>
    </div>
  )
}

/** A Nota from 4 of 5 (8 of 10) on is a high one, as the engine's
 * `tasteSummary` reads it. */
const HIGH_NOTE = 4

/** What her Notas say she likes (#273): her genres and directors, or,
 * when the films she liked have none, the titles of her highest Notas;
 * null when no Nota is high. */
function likesOf(page: PersonPage): string | null {
  const { summary } = PERSON
  const { genres = [], directors = [] } = page.likes ?? {}
  if (genres.length + directors.length > 0)
    return summary.likes(page.name, genres, directors)
  const titles = (page.ratings ?? [])
    .filter((r) => r.rating >= HIGH_NOTE && r.title !== null)
    .toSorted((a, b) => b.rating - a.rating)
    .slice(0, 3)
    .map((r) => r.title ?? '')
  return titles.length > 0 ? summary.liked(page.name, titles) : null
}

/** Another Pessoa's next step and where it goes (#273), or none while
 * the open questions ask. A Veto is offered only while she has none: once
 * saved, the step moves on. */
function nextStep(slug: string, page: PersonPage): [string, string] | null {
  const { steps } = PERSON.summary
  // Without an account (no Dono) and without history (#1101): someone
  // keeps her, and rates what she saw for her.
  if (page.ratings?.length === 0 && page.ratingMode && !page.imported)
    return [
      steps.rate(page.name),
      ratingModeFor(slug, page.childAge ?? undefined),
    ]
  if (page.ratings?.length === 0)
    return [steps.import(page.name), importsPath(slug, false)]
  // The open questions are the first ficha right below, with their own
  // answers: a button to them would be a second call for the same thing.
  if (page.openQuestions.length > 0) return null
  if (page.vetoes.length === 0)
    return [steps.veto(page.name), '#acrescentar-veto']
  const attendees = new URLSearchParams({
    presentes: [page.viewer.person, slug].join(','),
  })
  return [steps.ask(page.name), `/sessoes/nova?${attendees.toString()}`]
}

/** The Sessões she was in (#273): her Satisfação in words, and the latest
 * three, each a link to its page. Only once there is one. */
function SessionsWith({ page }: { page: PersonPage }) {
  const { sessions: copy } = PERSON
  const { total, recent, satisfaction } = page.sessions
  if (total === 0) return null
  return (
    <Panel
      id="sessoes"
      title={copy.title(page.name)}
      aside={String(total)}
      lead={
        satisfaction === null
          ? copy.noReaction(page.name)
          : copy.satisfaction(
              page.name,
              satisfaction.value,
              satisfaction.sessions,
            )
      }
    >
      <ul className="flex flex-col">
        {recent.map((s) => (
          <li key={s.id} className="border-rule not-first:border-t">
            <a
              href={sessionPath(s.id)}
              className="flex min-h-touch flex-col justify-center gap-0.5 py-sm text-ink no-underline hover:underline"
            >
              <span className="font-semibold">
                {s.chosen === null
                  ? copy.nothingChosen
                  : (s.chosen.title ?? copy.outsideCatalog)}
              </span>
              <Meta
                parts={[
                  weekdayDate(s.date),
                  s.chosen ? copy.reaction(s.reaction) : null,
                ]}
              />
            </a>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

type NotesProps = {
  slug: string
  own: boolean
  page: PersonPage
  pending: number
  trakt: TraktState
}

/** Her Notas and where they come and go: Dar notas (only on Meu gosto: the
 * screen writes for the Dono logged in), the rating mode for a Pessoa she
 * keeps below the ruler's minimum (#571), her import, and, folded, the CSVs
 * once she has a Nota. The list itself opens on demand: it can be long. */
function Notes({ slug, own, page, pending, trakt }: NotesProps) {
  const { notes } = PERSON
  const { ratings, predictionError } = page
  // The count is her scale's, as the glance and the Notas screen say it
  // (#923, #1044); the rest of her Notas in force say why they are apart.
  const scale = page.progress?.rated
  const apart =
    ratings === null || scale === undefined ? 0 : ratings.length - scale
  return (
    <Panel
      id="notas"
      title={notes.title}
      aside={ratings === null ? undefined : String(scale ?? ratings.length)}
      lead={
        apart > 0 && ratings !== null && scale !== undefined
          ? notes.apart(ratings.length, scale, own)
          : undefined
      }
    >
      {ratings === null && <p className="text-ink-2">{notes.noDatabase}</p>}
      {pending > 0 && <Pending pending={pending} />}
      {ratings?.length === 0 && (
        <p className="text-ink-2">{notes.empty(own, page.name)}</p>
      )}
      {predictionError && (
        <p className="text-meta text-ink-2">
          {notes.predictionError(
            predictionError.meanAbsoluteError,
            predictionError.films,
          )}
        </p>
      )}
      <NotesLinks slug={slug} own={own} page={page} />
      {trakt && <TraktStatus state={trakt} />}
      {ratings !== null && ratings.length > 0 && (
        <>
          <NotesList slug={slug} own={own} page={page} ratings={ratings} />
          <NotesMore slug={slug} own={own} page={page} />
        </>
      )}
    </Panel>
  )
}

/** Where her Notas come from and go: Dar notas, the rating mode, the
 * Diário, the import and her Estatísticas. */
function NotesLinks({
  slug,
  own,
  page,
}: {
  slug: string
  own: boolean
  page: PersonPage
}) {
  const { notes } = PERSON
  const option = buttonClass({ variant: 'secondary' })
  return (
    <div className="flex flex-wrap items-center gap-xs">
      {own && (
        // An option: the glance's next step is the page's orange button.
        <a href={RATINGS_PATH} className={option}>
          {notes.rate}
        </a>
      )}
      {!own && page.ratingMode && (
        <a
          href={ratingModeFor(slug, page.childAge ?? undefined)}
          className={option}
        >
          {notes.ratingMode(page.name)}
        </a>
      )}
      {own && (
        <a href={DIARY_PATH} className={option}>
          {notes.diary}
        </a>
      )}
      <a href={importsPath(slug, own)} className={option}>
        {notes.import}
      </a>
      <a href={statsPath(slug)} className={option}>
        {notes.stats}
      </a>
    </div>
  )
}

/** The films of her imports that wait in the queue, with the way there. */
function Pending({ pending }: { pending: number }) {
  const { notes } = PERSON
  return (
    <p className="flex flex-wrap items-center gap-x-sm">
      <span className="rounded-pill bg-sticker-orange px-sm font-display text-meta-strong text-on-sticker">
        {notes.pending(pending)}
      </span>
      <a href={QUEUE_PATH} className="text-ink underline underline-offset-3">
        {notes.resolve}
      </a>
    </p>
  )
}

/** Her Notas, folded: the list can be long. On Meu gosto each one can be
 * changed on Dar notas (a newer Nota is the one in force); one her file
 * holds (Dar notas, a Já visto with a Nota) can be taken out, and the one
 * it covered, if any, counts again. An imported one leaves with its
 * import (#274). */
function NotesList({
  slug,
  own,
  page,
  ratings,
}: {
  slug: string
  own: boolean
  page: PersonPage
  ratings: NonNullable<PersonPage['ratings']>
}) {
  const { notes } = PERSON
  const inFile = new Set(page.seen.map((s) => s.factId))
  return (
    <FoldRow summary={notes.list}>
      <ul className="flex flex-col">
        {ratings.map((r) => {
          const title = r.title ?? r.filmId
          return (
            <Item
              key={r.factId}
              actions={
                <span className="flex shrink-0 items-center gap-xs">
                  {own && (
                    <a
                      href={`${RATINGS_PATH}?filme=${encodeURIComponent(r.filmId)}`}
                      aria-label={notes.changeLabel(title)}
                      className={buttonClass({ variant: 'secondary' })}
                    >
                      {notes.change}
                    </a>
                  )}
                  {inFile.has(r.factId) && (
                    <RemoveForm
                      slug={slug}
                      what="seen"
                      id={r.factId}
                      label={notes.removeWhat(title)}
                    />
                  )}
                </span>
              }
            >
              <FilmTitle title={title} />
              <Meta
                parts={[
                  PERSON.ratingText(r.rating),
                  shortDate(r.date),
                  PERSON.ratingSource(r.rating, r.source, page.name),
                ]}
              />
            </Item>
          )
        })}
      </ul>
    </FoldRow>
  )
}

/** The CSVs of her Notas, as two links, and for an admin the MovieLens
 * word (#274). */
function NotesMore({
  slug,
  own,
  page,
}: {
  slug: string
  own: boolean
  page: PersonPage
}) {
  const { notes } = PERSON
  const link =
    'inline-flex min-h-touch items-center text-ink underline underline-offset-3'
  return (
    <div className="flex flex-col gap-2xs">
      <p className="flex flex-wrap items-center gap-x-sm text-meta text-ink-2">
        {notes.more}
        <a href={imdbCsvPath(slug)} className={link}>
          {notes.download}
        </a>
        <span aria-hidden="true">·</span>
        <a href={letterboxdCsvPath(slug)} className={link}>
          {notes.downloadLetterboxd}
        </a>
      </p>
      {page.viewer.admin && (
        <p className="text-meta text-ink-2">
          {notes.movielens(own, page.name)}
        </p>
      )}
    </div>
  )
}

/** A Nota of the rating screen is a Já visto too; the Notas list shows it,
 * so Já vistos leaves it out. The engine's `RATING_SCREEN_SOURCE`. A "Vi,
 * sem nota" of the Galeria's rating mode (#569) has no Nota: it stays. */
const SITE_RATINGS = 'notas no site'

/** The Já vistos her page lists: what she said she saw, not her Notas. */
const seenOf = (page: PersonPage) =>
  page.seen.filter((s) => s.source !== SITE_RATINGS || s.rating === null)

/** Relatos have a ficha where a form can add one or one was told: not on
 * the Dono's own page until another Dono tells something. */
const hasReports = (page: PersonPage) =>
  page.person !== page.viewer.person || page.reports.length > 0

/** The fichas of her taste with how many each holds: what Meu gosto's
 * glance and contents count. */
function tasteParts(page: PersonPage) {
  return [
    ['perguntas', PERSON.questions.title, page.openQuestions.length],
    ['vetos', PERSON.vetoes.title, page.vetoes.length],
    ['declarados', PERSON.stated.title, page.stated.length],
    ...(hasReports(page)
      ? [['relatos', PERSON.reports.title, page.reports.length] as const]
      : []),
    ['vistos', PERSON.seen.title, seenOf(page).length],
  ] as const
}

/** How many elos she moved off normal (the engine lists only those). */
const changedAdjustments = (page: PersonPage) => page.adjustments.length

/** The one next step of Meu gosto's opening ficha, and where it leads:
 * the queue, then Notas to the goal, then the open questions, else a
 * Sessão. The connector is not here (#1044): someone who comes to log
 * films would read it as the page's main step. Dados e apps offers it. */
function nextStepOf(
  page: PersonPage,
  pending: number,
  notes: number,
  goal: number | undefined,
): readonly [string, string] {
  const { steps } = PERSON.glance
  if (pending > 0) return [steps.queue(pending), QUEUE_PATH]
  if (goal !== undefined && notes < goal) return [steps.rate, RATINGS_PATH]
  if (page.openQuestions.length > 0) return [steps.questions, '#perguntas']
  return [steps.ask, '/sessoes/nova']
}

/** How many Notas she has, and how many to the goal while short of it. */
function NotesCount({ notes, goal }: { notes: number; goal?: number }) {
  const { glance } = PERSON
  return (
    <p className="font-display text-step-title">
      {glance.notes(notes)}
      {goal !== undefined && notes > 0 && notes < goal && (
        <span className="font-body text-meta font-normal text-ink-2">
          {' · '}
          {glance.toGoal(notes, goal)}
        </span>
      )}
    </p>
  )
}

/** Meu gosto's opening ficha: how many Notas (and how many to the goal), what
 * she said of her taste, and the one next step. */
function Glance({
  page,
  pending,
  taste,
}: {
  page: PersonPage
  pending: number
  taste: TasteSummary | null
}) {
  const { glance } = PERSON
  // The count of her scale, as every screen says it (#923).
  const notes = page.progress?.rated ?? page.ratings?.length ?? 0
  const goal = page.progress?.needed
  const said = tasteParts(page).flatMap(([id, , n]) =>
    n > 0 && id !== 'perguntas' ? [glance.saidPart(id, n)] : [],
  )
  const [step, href] = nextStepOf(page, pending, notes, goal)
  return (
    <Panel id="olhada" title={glance.title}>
      <NotesCount notes={notes} goal={goal} />
      {taste && taste.genres.length + taste.directors.length > 0 && (
        <p>{glance.likes(taste.genres, taste.directors)}</p>
      )}
      <p className="text-ink-2">
        {said.length === 0
          ? glance.nothingSaid
          : `${glance.said}: ${said.join(' · ')}`}
      </p>
      <NextStep step={step} href={href} />
    </Panel>
  )
}

/** Meu gosto's fichas that hold something, as a row of links with how
 * many: the page is long, and the Dono comes for one of them. The Ajustes,
 * Declarados and Relatos are in their own tab (#1044). */
function Contents({ page }: { page: PersonPage }) {
  const entries: readonly (readonly [string, string, number])[] = [
    ...tasteParts(page).filter(([, , n]) => n > 0),
    ['ajustes', PERSON.adjustments.title, changedAdjustments(page)] as const,
  ].filter(([, , n]) => n !== 0)
  if (entries.length === 0) return null
  return (
    <nav aria-label={PERSON.contents}>
      <ul className="flex flex-wrap gap-xs">
        {entries.map(([id, title, n]) => (
          <li key={id}>
            <a
              href={REFINE.has(id) ? myTastePath('afinar', id) : `#${id}`}
              className="inline-flex min-h-touch items-center gap-xs rounded-pill border-(length:--border-width-stroke) border-rule bg-surface px-lg font-display text-control text-ink no-underline hover:bg-surface-2"
            >
              {title} <span className="text-ink-2 tabular-nums">{n}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** The fichas the Afinar fold holds. */
const REFINE = new Set(['ajustes', 'declarados', 'relatos', 'acesso'])

/** What the Dono acts on, in that order (#273): the open questions (only
 * when there is one), the Vetos (always: the strongest thing she can say),
 * the Já vistos without a Nota. */
function Taste({ slug, page }: { slug: string; page: PersonPage }) {
  const { spot } = useContext(PostedAt)
  const posted = spot === undefined ? undefined : sectionOfSpot(spot)
  return (
    <>
      {/* Only with a question, or right after the last one left: it
          says so there. */}
      {(page.openQuestions.length > 0 || posted === 'perguntas') && (
        <OpenQuestions slug={slug} page={page} />
      )}
      <Vetoes slug={slug} page={page} />
      {/* A plain slip even while empty, like the Vetos: its add fold is
          the one step to a Já visto (#273). */}
      <Seen slug={slug} page={page} />
    </>
  )
}

/** "Afinar", folded: the Ajustes, Declarados, Relatos and Acesso, each
 * with how many it holds on the fold's summary. */
function Refine({
  slug,
  page,
  open,
}: {
  slug: string
  page: PersonPage
  open: boolean
}) {
  const own = page.person === page.viewer.person
  const access = !own && page.viewer.admin && page.access !== undefined
  const reports = hasReports(page)
  const refine: readonly (readonly [string, number])[] = [
    [PERSON.adjustments.title, changedAdjustments(page)],
    [PERSON.stated.title, page.stated.length],
    ...(reports ? [[PERSON.reports.title, page.reports.length] as const] : []),
    ...(access ? [[PERSON.access.title, 0] as const] : []),
  ]
  return (
    <FoldRow
      id="afinar"
      summary={PERSON.refine(
        refine.map(([title, n]) => (n > 0 ? `${title} (${n})` : title)),
      )}
      open={open || undefined}
    >
      <div className="grid gap-2xl min-[900px]:grid-cols-2 min-[900px]:items-start">
        <RefineParts slug={slug} page={page} />
      </div>
    </FoldRow>
  )
}

/** The Ajustes, then the Declarados, the Relatos and, for an admin on
 * another Pessoa's page, the Acesso: inside Afinar's fold there, and as
 * Meu gosto's Ajustes tab (#1044). */
function RefineParts({ slug, page }: Part) {
  const own = page.person === page.viewer.person
  const access = !own && page.viewer.admin && page.access !== undefined
  return (
    <>
      <Adjustments slug={slug} page={page} />
      <div className="flex min-w-0 flex-col gap-2xl">
        <Statements
          slug={slug}
          kind="stated"
          own={own}
          items={page.stated}
          source={PERSON.stated.source}
        />
        {hasReports(page) && (
          <Statements
            slug={slug}
            kind="report"
            own={own}
            items={page.reports}
            source={own ? null : PERSON.reports.source(page.viewer.name)}
          />
        )}
        {access && <Access slug={slug} page={page} />}
      </div>
    </>
  )
}

type Part = { slug: string; page: PersonPage }

/** How many a ficha holds, on its stub. */
const countOf = (items: readonly unknown[]) => String(items.length)

/** Each open question: one tap says whether she likes what it asks about
 * ("Curte", "Não curte"), which becomes a Declarado; "Pular" leaves it for
 * later; a longer answer opens in words. */
function OpenQuestions({ slug, page }: Part) {
  const { questions } = PERSON
  return (
    <Panel
      id="perguntas"
      title={questions.title}
      aside={countOf(page.openQuestions)}
    >
      <SpotStatus id="perguntas" />
      <Items empty={questions.empty}>
        {page.openQuestions.map((q) => (
          <Question key={q.factId} slug={slug} name={page.name} q={q} />
        ))}
      </Items>
    </Panel>
  )
}

type OpenQuestion = PersonPage['openQuestions'][number]

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** One tap's answer to a question: "Curte" or "Não curte". */
function QuickAnswer({
  slug,
  q,
  reaction,
}: {
  slug: string
  q: OpenQuestion
  reaction: 'like' | 'dislike'
}) {
  const { questions } = PERSON
  const about = q.label ?? null
  const like = reaction === 'like'
  return (
    <ActionForm
      slug={slug}
      action="responder"
      className="flex"
      label={`${like ? questions.likes : questions.dislikes}: ${q.text}`}
    >
      <input type="hidden" name="pergunta" value={q.factId} />
      <input
        type="hidden"
        name="texto"
        value={
          like ? questions.likesText(about) : questions.dislikesText(about)
        }
      />
      {q.subject?.startsWith('Q') === true && (
        <input type="hidden" name="reacao" value={reaction} />
      )}
      <Submit className="">
        {like ? questions.likes : questions.dislikes}
      </Submit>
    </ActionForm>
  )
}

/** An open question: the quick answers, "Pular" and, folded, the answer
 * in words. */
function Question({
  slug,
  name,
  q,
}: {
  slug: string
  name: string
  q: OpenQuestion
}) {
  const { questions } = PERSON
  return (
    <Item>
      {/* The engine words it as a phrase ("o Quim curte…?"): here it
          starts the line. */}
      <span>{sentence(q.text)}</span>
      <Meta parts={[questions.skips(q.skips), shortDate(q.date)]} />
      <div className="mt-sm flex flex-col gap-sm">
        <div className="flex flex-wrap gap-xs">
          <QuickAnswer slug={slug} q={q} reaction="like" />
          <QuickAnswer slug={slug} q={q} reaction="dislike" />
          <ActionForm
            slug={slug}
            action="pular"
            className="flex"
            busy={questions.skipping}
          >
            <input type="hidden" name="texto" value={q.text} />
            {q.subject && (
              <input type="hidden" name="assunto" value={q.subject} />
            )}
            <Submit className="" aria-label={`${questions.skip}: ${q.text}`}>
              {questions.skip}
            </Submit>
          </ActionForm>
        </div>
        <LongAnswer slug={slug} name={name} q={q} />
      </div>
    </Item>
  )
}

/** The answer in words, folded, with the reaction when the question is
 * about an entity. */
function LongAnswer({
  slug,
  name,
  q,
}: {
  slug: string
  name: string
  q: OpenQuestion
}) {
  const { questions } = PERSON
  return (
    <FoldRow summary={questions.answer}>
      <ActionForm
        slug={slug}
        action="responder"
        label={`${questions.answer}: ${q.text}`}
      >
        <input type="hidden" name="pergunta" value={q.factId} />
        <TextField name="texto" label={questions.answerText(name)} required />
        {q.subject?.startsWith('Q') === true && (
          <SelectField
            name="reacao"
            label={PERSON.reaction}
            hint={q.label ?? q.subject ?? undefined}
            options={REACTION_OPTIONS}
          />
        )}
        <Submit variant="commit">{PERSON.save}</Submit>
      </ActionForm>
    </FoldRow>
  )
}

function Vetoes({ slug, page }: Part) {
  const { vetoes } = PERSON
  const refused = useRefusedField('vetos')
  const editingIn = useEditingIn()
  return (
    <Panel id="vetos" title={vetoes.title} aside={countOf(page.vetoes)}>
      <SpotStatus id="vetos" />
      <Items empty={vetoes.empty}>
        {page.vetoes.map((v) => (
          <EditableItem
            key={v.factId}
            slug={slug}
            what="veto"
            id={v.factId}
            label={v.text}
            context={[PERSON.plainLabel(v.label), shortDate(v.date)]}
            form={<VetoFields v={v} groups={page.tagGroups} />}
          >
            <span>“{v.text}”</span>
            <Meta parts={[PERSON.plainLabel(v.label), ...dates(v)]} />
          </EditableItem>
        ))}
      </Items>
      {!editingIn(page.vetoes) && (
        <FoldRow
          id="acrescentar-veto"
          summary={vetoes.add}
          open={refused !== null || undefined}
        >
          <ActionForm
            slug={slug}
            action="vetar"
            label={vetoes.add}
            problem={refused}
          >
            <TextField
              name="texto"
              label={vetoes.text}
              hint={vetoes.textHint}
              placeholder={vetoes.placeholder}
            />
            <TargetField
              name="alvo"
              label={PERSON.target}
              scope="all"
              groups={page.tagGroups}
            />
            {/* Below a rule, apart from the group pills (#273). */}
            <div className="border-t border-rule pt-xl">
              <Submit variant="primary">{vetoes.save}</Submit>
            </div>
          </ActionForm>
        </FoldRow>
      )}
    </Panel>
  )
}

function Adjustments({ slug, page }: Part) {
  const { adjustments } = PERSON
  const own = page.person === page.viewer.person
  const levelOf = (link: string) =>
    page.adjustments.find((a) => a.link === link)
  const changed = changedAdjustments(page)
  return (
    <Panel
      id="ajustes"
      title={adjustments.title}
      aside={
        changed > 0 ? adjustments.changed(changed) : adjustments.noneChanged
      }
      lead={own ? adjustments.ownLead : adjustments.lead(page.name)}
    >
      <SpotStatus id="ajustes" />
      <p className="text-meta text-ink-2">{adjustments.levelsHint}</p>
      {own && (
        <p className="text-meta text-ink-2">
          {adjustments.choice.text}{' '}
          <a
            href={CHOICE_PATH}
            className="inline-flex min-h-touch items-center text-ink underline underline-offset-3"
          >
            {adjustments.choice.link}
          </a>
        </p>
      )}
      {(['people', 'film'] as const).map((group) => (
        <AdjustmentGroup
          key={group}
          group={group}
          slug={slug}
          levelOf={levelOf}
        />
      ))}
    </Panel>
  )
}

/** One group of Ajustes (the people, the film): a form for each link. */
function AdjustmentGroup({
  group,
  slug,
  levelOf,
}: {
  group: 'people' | 'film'
  slug: string
  levelOf: (link: string) => PersonPage['adjustments'][number] | undefined
}) {
  const { adjustments } = PERSON
  return (
    <section aria-labelledby={`ajustes-${group}`} className="flex flex-col">
      <h3
        id={`ajustes-${group}`}
        className="font-display text-label text-ink-2 uppercase"
      >
        {adjustments.groups[group]}
      </h3>
      <ul className="flex flex-col">
        {PERSON.linkGroups[group].map((link) => (
          <li
            key={link}
            id={`ajuste-${link}`}
            className="scroll-mt-2xl border-rule py-md not-first:border-t"
          >
            <AdjustmentForm
              slug={slug}
              link={link}
              legend={adjustments.level(PERSON.links[link])}
              current={levelOf(link)}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** One Ajuste: its four levels. With the JavaScript, a tap on a level
 * shows what it does to her top 10 first, and "Salvar" saves it (#544);
 * "gravado" then shows beside it. Before, "Mudar" posts the form. */
function AdjustmentForm({
  slug,
  link,
  legend,
  current,
}: {
  slug: string
  link: PersonPage['adjustments'][number]['link']
  legend: string
  current?: PersonPage['adjustments'][number]
}) {
  const hydrated = useHydrated()
  const level = current?.level ?? 'normal'
  const { pick, panel, shown } = usePreviewedPick(link, level, PERSON.levels)
  const { spot, notice } = useContext(PostedAt)
  const stale = useRefusedInPlace()
  const saved =
    !stale &&
    spot === `ajuste-${link}` &&
    (notice === 'ajustado' || notice === 'igual')
  return (
    <ActionForm
      slug={slug}
      action="ajustar"
      className="flex flex-wrap items-end gap-sm"
    >
      <input type="hidden" name="elo" value={link} />
      <LevelPicker
        legend={legend}
        saved={saved}
        level={shown}
        onPick={hydrated ? pick : undefined}
      />
      {!hydrated && <Submit className="">{PERSON.adjustments.change}</Submit>}
      {panel}
    </ActionForm>
  )
}

/** The four levels of an Ajuste side by side, one marked: radios, so the
 * form posts the marked one without JavaScript. 44px tall, the whole row
 * wide. */
function LevelPicker({
  legend,
  saved,
  level,
  onPick,
}: {
  legend: string
  saved: boolean
  level: string
  /** A level was tapped: the fieldset's form. */
  onPick?: (form: HTMLFormElement | null) => void
}) {
  return (
    <fieldset
      onChange={(event) => onPick?.(event.currentTarget.form)}
      className="flex min-w-0 flex-1 basis-[240px] flex-col gap-xs"
    >
      <legend className="mb-xs font-display text-field-label">
        {legend}
        {/* The tick stays on the label's line: no date beside it, which
            said nothing to the Dono there (#273). */}
        {saved && (
          <span className="ml-sm font-body font-normal whitespace-nowrap text-ink-2">
            <span aria-hidden="true">✓ </span>
            <span role="status">{PERSON.adjustments.saved}</span>
          </span>
        )}
      </legend>
      <div className="grid grid-cols-[repeat(4,minmax(max-content,1fr))] rounded-pill border-(length:--border-width-stroke) border-rule bg-surface p-0.75">
        {Object.entries(PERSON.levels).map(([value, label]) => (
          <label key={value} className="flex">
            <input
              type="radio"
              name="nivel"
              value={value}
              defaultChecked={value === level}
              className="peer sr-only"
            />
            <span className="flex min-h-touch flex-1 cursor-pointer items-center justify-center rounded-pill px-xs font-display text-control whitespace-nowrap text-ink-2 select-none peer-checked:bg-surface-2 peer-checked:font-bold peer-checked:text-ink peer-checked:ring-2 peer-checked:ring-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus">
              {label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Where a Declarado or Relato lives: her file, an import or a Feedback. */
function originOf(kind: 'stated' | 'report', s: Statement) {
  if (s.factId.startsWith(kind === 'stated' ? 'declarados:' : 'relatos:'))
    return 'file'
  return s.factId.startsWith('feedback:')
    ? PERSON.fromFeedback
    : PERSON.imported
}

/** What the Declarado is about, in words, its title the link to the film
 * or entity (the id stays behind it): "sobre O Farol de Areia", "ama
 * Lia Couto", "só menciona a tag “chuva”". */
function StatementTarget({ s }: { s: Statement }) {
  if (s.target === null) return null
  const reaction = s.reaction
    ? PERSON.reactions[s.reaction as Reaction]
    : PERSON.about
  // A film stays in the app; an entity leaves for the Wikidata.
  const away = !s.target.startsWith('tt')
  return (
    <span className="text-meta text-ink-2">
      {reaction}{' '}
      <a
        href={PERSON.targetUrl(s.target)}
        {...(away && { target: '_blank', rel: 'noreferrer' })}
        className="text-ink underline decoration-rule underline-offset-3 hover:decoration-ink"
      >
        {PERSON.plainLabel(s.label ?? s.target)}
      </a>
    </span>
  )
}

function Statements({
  slug,
  kind,
  own,
  items,
  source,
}: {
  slug: string
  kind: 'stated' | 'report'
  /** Meu gosto: the lead speaks to her. */
  own: boolean
  items: readonly Statement[]
  /** The source the engine writes when the form gives none; null for no
   * form. */
  source: string | null
}) {
  const { name } = useContext(PostedAt)
  const copy = kind === 'stated' ? PERSON.stated : PERSON.reports
  const id = kind === 'stated' ? 'declarados' : 'relatos'
  const refused = useRefusedField(id)
  const editingIn = useEditingIn()
  return (
    <Panel
      id={id}
      title={copy.title}
      aside={countOf(items)}
      lead={own ? copy.ownLead : copy.lead(name)}
    >
      <SpotStatus id={id} />
      <Items empty={copy.empty}>
        {items.map((s) => (
          <StatementItem key={s.factId} slug={slug} kind={kind} s={s} />
        ))}
      </Items>
      {source !== null && !editingIn(items) && (
        <AddStatement
          slug={slug}
          kind={kind}
          source={source}
          refused={refused}
        />
      )}
    </Panel>
  )
}

/** A Declarado or Relato: its text, Força, target and source; "Tirar"
 * when it came by a form, the file's word when it did not. */
function StatementItem({
  slug,
  kind,
  s,
}: {
  slug: string
  kind: 'stated' | 'report'
  s: Statement
}) {
  const origin = originOf(kind, s)
  const body = (
    <>
      <span>{PERSON.statementText(s.text)}</span>
      <span className="flex flex-wrap items-center gap-x-sm gap-y-2xs">
        <span className="inline-flex items-center gap-xs text-meta text-ink-2">
          <StrengthMark strength={s.strength} />
          <span aria-hidden="true">Força {PERSON.strengths[s.strength]}</span>
        </span>
        <StatementTarget s={s} />
        <Meta parts={[...dates(s), PERSON.sourceText(s.source)]} />
      </span>
    </>
  )
  if (origin !== 'file')
    return (
      <Item
        actions={
          <span className="flex shrink-0 flex-col items-end gap-2xs text-right">
            <span className="font-display text-label text-ink-2 uppercase">
              {origin}
            </span>
            <span className="text-meta text-ink-2">{PERSON.edit.readOnly}</span>
          </span>
        }
      >
        {body}
      </Item>
    )
  return (
    <EditableItem
      slug={slug}
      what={kind}
      id={s.factId}
      label={s.text}
      context={[statementAbout(s), shortDate(s.date)]}
      form={<StatementFields s={s} />}
    >
      {body}
    </EditableItem>
  )
}

/** The form that adds a Declarado or a Relato, folded. */
function AddStatement({
  slug,
  kind,
  source,
  refused,
}: {
  slug: string
  kind: 'stated' | 'report'
  source: string
  refused: FieldProblem | null
}) {
  const copy = kind === 'stated' ? PERSON.stated : PERSON.reports
  const hint = useSourceHint(source)
  return (
    <FoldRow summary={copy.add} open={refused !== null || undefined}>
      <ActionForm
        slug={slug}
        action={kind === 'stated' ? 'declarar' : 'relatar'}
        label={copy.add}
        problem={refused}
      >
        <TextField name="texto" label={PERSON.text} required />
        <TargetField
          name="alvo"
          label={PERSON.statementTarget}
          hint={PERSON.targetHint}
          scope="all"
        />
        <SelectField
          name="reacao"
          label={PERSON.reaction}
          options={REACTION_OPTIONS}
        />
        <TextField name="fonte" label={PERSON.source} hint={hint} />
        <Submit variant="commit">{PERSON.save}</Submit>
      </ActionForm>
    </FoldRow>
  )
}

function Seen({ slug, page }: Part) {
  const { seen } = PERSON
  const refused = useRefusedField('vistos')
  const editingIn = useEditingIn()
  const hint = useSourceHint(seen.source)
  const items = seenOf(page)
  return (
    <Panel id="vistos" title={seen.title} aside={countOf(items)}>
      <SpotStatus id="vistos" />
      <SeenFold items={items}>
        {items.map((s) => (
          <EditableItem
            key={s.factId}
            slug={slug}
            what="seen"
            id={s.factId}
            label={s.title}
            context={[s.title, shortDate(s.date)]}
            form={<SeenFields s={s} />}
          >
            <a
              href={PERSON.targetUrl(s.film)}
              className="text-ink underline decoration-rule underline-offset-3 hover:decoration-ink"
            >
              {s.title}
            </a>
            <Meta
              parts={[
                s.rating === null ? null : PERSON.ratingText(s.rating),
                ...dates(s),
                s.rating === null
                  ? PERSON.sourceText(s.source)
                  : PERSON.ratingSource(s.rating, s.source),
              ]}
            />
          </EditableItem>
        ))}
      </SeenFold>
      {!editingIn(items) && (
        <FoldRow summary={seen.add} open={refused !== null || undefined}>
          <ActionForm
            slug={slug}
            action="visto"
            label={seen.add}
            problem={refused}
          >
            <TargetField name="filme" label={PERSON.film} scope="films" />
            <RatingScale
              name="nota"
              formValue={(n) => `${n}/10`}
              none={PERSON.noRating}
            />
            <TextField name="fonte" label={PERSON.source} hint={hint} />
            <Submit variant="commit">{PERSON.save}</Submit>
          </ActionForm>
        </FoldRow>
      )}
    </Panel>
  )
}

/** Up to this many Já vistos show open; more fold behind one row, as the
 * Notas do (#1230): with each row's Editar and Tirar, hundreds of them ran
 * thousands of pixels before Programas. */
const SEEN_OPEN = 5

/** The Já vistos' list, folded when long, and open when one of them is
 * being edited or was just saved. */
function SeenFold({
  items,
  children,
}: {
  items: ReturnType<typeof seenOf>
  children: ReactNode[]
}) {
  const editingIn = useEditingIn()
  const { saved } = useContext(Editing)
  const { spot } = useContext(PostedAt)
  const list = <Items empty={PERSON.seen.empty}>{children}</Items>
  if (items.length <= SEEN_OPEN) return list
  const open =
    editingIn(items) ||
    items.some((s) => s.factId === saved) ||
    (spot !== undefined && sectionOfSpot(spot) === 'vistos')
  return (
    <FoldRow summary={PERSON.seen.list(items.length)} open={open || undefined}>
      {list}
    </FoldRow>
  )
}

/** A step that asks first (#273): the button opens what it does and the
 * confirm, as an import's Tirar. */
function Confirm({
  open,
  warning,
  children,
}: {
  open: string
  warning: string
  children: ReactNode
}) {
  return (
    <details className="group">
      <summary
        className={buttonClass({
          variant: 'secondary',
          className:
            'list-none group-open:border-2 group-open:border-ink group-open:bg-surface-2 [&::-webkit-details-marker]:hidden',
        })}
      >
        {open}
      </summary>
      <div className="mt-sm flex max-w-[360px] flex-col gap-sm rounded-field bg-surface-2 p-lg">
        <p className="text-meta">{warning}</p>
        {children}
      </div>
    </details>
  )
}

/** The Acesso section of a Pessoa's page (#166), for an admin only: give
 * her a Google e-mail and she is a Dono; take it away, after a confirm,
 * and her next request is refused. Not on Meu gosto: her own access never
 * leaves from here. */
function Access({ slug, page }: { slug: string; page: PersonPage }) {
  const { access } = page
  if (!page.viewer.admin || access === undefined) return null
  const copy = PERSON.access
  return (
    <Panel id="acesso" title={copy.title} lead={copy.lead(page.name)}>
      <SpotStatus id="acesso" />
      {page.owner ? (
        <>
          <p>{copy.owner(access.email)}</p>
          <Confirm open={copy.revoke} warning={copy.revokeWarning(page.name)}>
            <ActionForm
              slug={slug}
              action="tirar-acesso"
              label={copy.revoke}
              busy={copy.revoking}
            >
              <Submit>{copy.revokeConfirm(page.name)}</Submit>
            </ActionForm>
          </Confirm>
        </>
      ) : (
        <>
          <p>{copy.none}</p>
          <ActionForm slug={slug} action="dar-acesso" label={copy.grant}>
            <TextField
              type="email"
              name="email"
              label={copy.email}
              defaultValue={access.email ?? undefined}
              required
            />
            <p className="text-meta text-ink-2">{copy.testUsers}</p>
            <Submit>{copy.grant}</Submit>
          </ActionForm>
        </>
      )}
    </Panel>
  )
}

/** "Remover Pessoa" (#273), folded at the bottom of another Pessoa's
 * page: for one made by mistake, the fold says what goes and holds the
 * confirm. A Dono, a Pessoa in a Session or one with an import stays, and
 * the fold says why instead. */
function RemovePerson({ slug, page }: { slug: string; page: PersonPage }) {
  const copy = PERSON.removePerson
  const { spot } = useContext(PostedAt)
  const why = page.owner
    ? copy.owner(page.name)
    : page.sessions.total > 0
      ? copy.sessions(page.name, page.sessions.total)
      : page.imported
        ? copy.imported(page.name)
        : null
  return (
    <FoldRow
      id="remover-pessoa"
      summary={copy.title}
      open={spot === 'remover-pessoa' || undefined}
    >
      <div className="flex flex-col gap-md">
        <SpotStatus id="remover-pessoa" />
        {why === null ? (
          <>
            <p className="text-meta text-ink-2">
              {copy.lead(page.name)} {copy.warning(page.name)}
            </p>
            <ActionForm
              slug={slug}
              action="remover-pessoa"
              label={copy.open(page.name)}
              busy={copy.busy}
            >
              <Submit>{copy.confirm(page.name)}</Submit>
            </ActionForm>
          </>
        ) : (
          <p className="text-meta text-ink-2">{why}</p>
        )}
      </div>
    </FoldRow>
  )
}

// --- editing an item in place (#330) ------------------------------------------

type Editable = 'stated' | 'report' | 'veto' | 'seen'
type Veto = PersonPage['vetoes'][number]
type SeenItem = PersonPage['seen'][number]

const CLOSED = {
  open: null,
  closed: null,
  dirty: false,
  held: 0,
  warned: false,
} as const

type EditState = {
  /** The item open for editing: one at a time. */
  open: string | null
  /** The one just closed, whose "Editar" takes the focus back. */
  closed: string | null
  /** The open form has changes: leaving it would lose them. */
  dirty: boolean
  /** Bumped when leaving was refused for that: the form takes the focus
   * back. */
  held: number
  /** The form says why, until the next change in it. */
  warned: boolean
}

const Editing = createContext<{
  state: EditState
  /** The item an edit just saved (`?item=`). */
  saved?: string
  /** Opens an item; with changes in the open one, holds it instead. */
  open: (id: string) => void
  /** Closes the open item, changes or not (Cancelar, a post that went). */
  close: () => void
  /** Esc: closes the open item unless it has changes. */
  leave: () => void
  touch: () => void
  /** Whether another item may act now: not while the open one has
   * changes, which it says. */
  free: (id: string) => boolean
}>({
  state: CLOSED,
  open: () => {},
  close: () => {},
  leave: () => {},
  touch: () => {},
  free: () => true,
})

function EditingItem({
  initial,
  saved,
  children,
}: {
  initial?: string
  saved?: string
  children: ReactNode
}) {
  const [state, setState] = useState<EditState>({
    ...CLOSED,
    open: initial ?? null,
  })
  const close = () => setState((was) => ({ ...CLOSED, closed: was.open }))
  const hold = (was: EditState) => ({
    ...was,
    held: was.held + 1,
    warned: true,
  })
  const holding = (id: string) =>
    state.open !== null && state.dirty && state.open !== id
  return (
    <Editing.Provider
      value={{
        state,
        saved,
        open: (id) =>
          setState((was) =>
            was.open !== null && was.dirty && was.open !== id
              ? hold(was)
              : { ...CLOSED, open: id, closed: was.open },
          ),
        close,
        leave: () =>
          setState((was) =>
            was.dirty ? hold(was) : { ...CLOSED, closed: was.open },
          ),
        touch: () =>
          setState((was) =>
            was.dirty && !was.warned
              ? was
              : { ...was, dirty: true, warned: false },
          ),
        free: (id) => {
          if (!holding(id)) return true
          setState(hold)
          return false
        },
      }}
    >
      {children}
    </Editing.Provider>
  )
}

/** Whether one of a ficha's items is open for editing: its add form stays
 * out of the way meanwhile, not to read as the same form. */
function useEditingIn() {
  const { open } = useContext(Editing).state
  return (items: readonly { factId: string }[]) =>
    open !== null && items.some((item) => item.factId === open)
}

/** An item's date, and the day of its last edit when it has one. */
const dates = (item: { date: string; edited?: string }) => [
  unbroken(shortDate(item.date)),
  item.edited === undefined
    ? null
    : unbroken(PERSON.edit.on(shortDate(item.edited))),
]

/** A date that does not break across lines: "editado 27 nov 2026" whole. */
const unbroken = (text: string) => text.replaceAll(' ', '\u00a0')

const itemAnchor = (id: string) => `item-${id.replace(':', '-')}`

/** An item of her file: its lines with "Editar" and "Tirar" beside them,
 * or, open, the form that corrects it in its place. Just saved, it says so
 * beside its actions. */
function EditableItem({
  slug,
  what,
  id,
  label,
  context,
  form,
  children,
}: {
  slug: string
  what: Editable
  id: string
  label: string
  /** What the open form keeps of the item's line, under its heading. */
  context: readonly (string | null)[]
  /** The form's fields, filled with what the item says. */
  form: ReactNode
  children: ReactNode
}) {
  const editing = useContext(Editing)
  const [asking, setAsking] = useState(false)
  if (editing.state.open === id)
    return (
      <EditForm slug={slug} what={what} id={id} label={label} context={context}>
        {form}
      </EditForm>
    )
  return (
    <Item
      id={itemAnchor(id)}
      actions={
        <span className="flex shrink-0 flex-wrap items-center gap-xs">
          {editing.saved === id && !asking && (
            <span
              role="status"
              className="inline-flex items-center gap-2xs font-display text-row-title text-ink motion-safe:animate-stick"
            >
              <Icon name="check" className="size-[18px]" />
              {PERSON.edit.saved}
            </span>
          )}
          {!asking && <EditOpen id={id} label={label} />}
          <RemoveForm
            slug={slug}
            what={what}
            id={id}
            label={label}
            onAsking={setAsking}
            mayAsk={() => editing.free(id)}
          />
        </span>
      }
    >
      {children}
    </Item>
  )
}

/** The first field a person types in, in the open item. */
const firstField = (item: HTMLElement | null) =>
  // A scale's chosen radio, not its first one ("sem Nota").
  item?.querySelector<HTMLElement>(
    'input:not([type=hidden]):not([type=radio]), input[type=radio]:checked, select, textarea',
  ) ?? null

const OPTION = buttonClass({ variant: 'secondary' })
const LINK = buttonClass({ variant: 'quiet' })

/** "Editar": opens the item's form. Before the JavaScript, a link the
 * server opens it for (`?editar=`). */
function EditOpen({ id, label }: { id: string; label: string }) {
  const hydrated = useHydrated()
  const editing = useContext(Editing)
  const button = useRef<HTMLButtonElement>(null)
  const back = editing.state.closed === id && editing.state.open === null
  useEffect(() => {
    if (back) button.current?.focus()
  }, [back])
  if (!hydrated)
    return (
      <a
        href={`?editar=${encodeURIComponent(id)}#${itemAnchor(id)}`}
        aria-label={PERSON.edit.label(label)}
        className={OPTION}
      >
        {PERSON.edit.open}
      </a>
    )
  return (
    <button
      ref={button}
      type="button"
      aria-label={PERSON.edit.label(label)}
      onClick={() => editing.open(id)}
      className={OPTION}
    >
      {PERSON.edit.open}
    </button>
  )
}

/** The open item: which one it is, then its form, filled, with "Gravar"
 * and "Cancelar". The first field takes the focus, and takes it back when
 * leaving was held for its changes; Esc leaves a form without them. */
function EditForm({
  slug,
  what,
  id,
  label,
  context,
  children,
}: {
  slug: string
  what: Editable
  id: string
  label: string
  context: readonly (string | null)[]
  children: ReactNode
}) {
  const editing = useContext(Editing)
  const { held, warned } = editing.state
  const item = useRef<HTMLLIElement>(null)
  // Opened (held 0), and each time leaving was held: the first field.
  useEffect(() => {
    if (held >= 0) firstField(item.current)?.focus()
  }, [held])
  return (
    <li
      ref={item}
      id={itemAnchor(id)}
      className="scroll-mt-2xl border-rule py-sm not-first:border-t"
    >
      <ActionForm
        slug={slug}
        action="editar"
        label={PERSON.edit.label(label)}
        onDone={editing.close}
        className="flex flex-col gap-xl rounded-field border-2 border-ink p-lg min-[480px]:p-xl"
      >
        <div className="flex flex-col gap-2xs">
          <p className="font-display text-row-title">
            {PERSON.edit.heading(PERSON.edit.kinds[what])}
          </p>
          <Meta parts={context} />
        </div>
        {warned && <Alert>{PERSON.edit.held}</Alert>}
        <input type="hidden" name="tipo" value={what} />
        <input type="hidden" name="id" value={id} />
        <div
          className="flex flex-col gap-xl"
          onInput={editing.touch}
          onChange={editing.touch}
          onKeyDown={editKeys(editing.leave)}
        >
          {children}
        </div>
        <EditButtons id={id} close={editing.close} />
      </ActionForm>
    </li>
  )
}

/** Ctrl or ⌘ with Enter saves, from any field; Esc leaves, except in the
 * target search, where it closes the results. */
const editKeys = (leave: () => void) => (event: KeyboardEvent<HTMLElement>) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    event.currentTarget.closest('form')?.requestSubmit()
    return
  }
  if (event.key !== 'Escape') return
  const field = event.target
  if (field instanceof HTMLInputElement && field.type === 'search') return
  event.preventDefault()
  leave()
}

/** Salvar, and Cancelar: a button once hydrated, a link before. */
function EditButtons({ id, close }: { id: string; close: () => void }) {
  const hydrated = useHydrated()
  return (
    <span className="flex flex-wrap items-center gap-lg">
      <Submit variant="commit">{PERSON.save}</Submit>
      {hydrated ? (
        <button type="button" onClick={close} className={LINK}>
          {PERSON.edit.cancel}
        </button>
      ) : (
        <a href={`?#${itemAnchor(id)}`} className={LINK}>
          {PERSON.edit.cancel}
        </a>
      )}
    </span>
  )
}

/** What a Declarado is about, as its line says it: "ama Sofia Rangel". */
const statementAbout = (s: Statement) =>
  s.target === null
    ? null
    : `${s.reaction ? PERSON.reactions[s.reaction as Reaction] : PERSON.about} ${PERSON.plainLabel(s.label ?? s.target)}`

/** The target the search shows picked: the item's, with its label. */
const targetOf = (id: string | null, label: string | null): Target | null =>
  id === null ? null : { id, label: PERSON.plainLabel(label ?? id) }

/** A Declarado's or a Relato's fields, as the add form has them. */
function StatementFields({ s }: { s: Statement }) {
  return (
    <>
      <TextField
        name="texto"
        label={PERSON.text}
        required
        defaultValue={s.text}
      />
      <TargetField
        name="alvo"
        label={PERSON.statementTarget}
        hint={PERSON.targetHint}
        scope="all"
        initial={targetOf(s.target, s.label)}
      />
      <SelectField
        name="reacao"
        label={PERSON.reaction}
        options={REACTION_OPTIONS}
        defaultValue={s.reaction ?? ''}
      />
      <TextField
        name="fonte"
        label={PERSON.source}
        hint={PERSON.edit.sourceHint}
        defaultValue={s.source}
      />
    </>
  )
}

/** A Veto to an id or to a tag group, which the pills mark. */
const isId = (target: string) => /^(?:tt|Q)\d+$/.test(target)

function VetoFields({
  v,
  groups,
}: {
  v: Veto
  groups: PersonPage['tagGroups']
}) {
  const { vetoes } = PERSON
  return (
    <>
      <TextField
        name="texto"
        label={vetoes.text}
        hint={vetoes.textHint}
        defaultValue={v.text}
      />
      <TargetField
        name="alvo"
        label={PERSON.target}
        scope="all"
        groups={groups}
        initial={isId(v.target) ? targetOf(v.target, v.label) : null}
        initialGroup={isId(v.target) ? '' : v.target}
      />
    </>
  )
}

/** A Já visto's Nota and Fonte; its film stays, said above them. */
function SeenFields({ s }: { s: SeenItem }) {
  return (
    <>
      <p className="flex flex-col gap-2xs">
        <span className="font-display text-field-label">{PERSON.film}</span>
        <span>{s.title}</span>
        <span className="text-meta text-ink-2">{PERSON.edit.filmFixed}</span>
      </p>
      <RatingScale
        name="nota"
        formValue={(n) => `${n}/10`}
        defaultValue={s.rating === null ? null : Math.round(s.rating * 2)}
        none={PERSON.noRating}
      />
      <TextField
        name="fonte"
        label={PERSON.source}
        hint={PERSON.edit.sourceHint}
        defaultValue={s.source}
      />
    </>
  )
}
