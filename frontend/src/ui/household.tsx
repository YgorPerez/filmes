import { BORROWED_PROFILE } from '#/content/profile-reasons'
import { RefusedRoute } from './profile-refusals'
import { SAVE_REFUSALS } from '@filmes/finder/words'
import { Input } from './shadcn/input'
import { pairedPhoneLink, returnToPhone } from '@filmes/finder/handoff'
import { serviceGroups } from '@filmes/finder/service-ids'
import { MemberList } from '@filmes/finder/administration'
import {
  filmCount,
  HOUSEHOLD_PAGE,
  householdTechnicalPath,
  ENTER_WORDS,
  serviceName,
  technicalLine,
  type OwnedFilm,
  type WantedFilm,
} from '@filmes/finder/household-page'
import { PickField } from './household-field'
import { HouseholdForm } from './household-forms'
import { HouseholdTvs } from './household-devices'
import { TechnicalScreen, useOldAddress } from './household-technical'
import {
  type ReactNode,
  useEffect,
  useId,
  useState,
  useRef,
  type RefObject,
  type ComponentProps,
} from 'react'
import { buttonClass } from './ds/button-class'
import {
  type CollectionNotice,
  type CollectionRefusal,
  householdCollectionPath,
  type HouseholdDefaults,
  type HouseholdDefaultsRefusal,
  householdDefaultsPath,
  householdListPath,
  type HouseholdListNotice,
  householdActionPath,
  householdShowsPath,
  type HouseholdNotice,
  type HouseholdRefusal,
  NEW_HOUSEHOLD_PATH,
  NEW_HOUSEHOLD_POST,
  householdPath,
} from '#/content/session-request'
import { WATCH } from '@filmes/finder/watch-offers'
import type { ApprovalRequest } from './approval-request'
import { ServiceLogo } from './explore-tabs'
import {
  householdCollectionSubmit,
  tvConfirmSubmit,
  householdDefaultsSubmit,
  householdListSubmit,
  householdActionSubmit,
  householdCreateSubmit,
} from '#/content/lists'
import type {
  DefaultsChoices,
  HouseholdHistoryView,
  HouseholdReaction,
  HouseholdServices,
  HouseholdPage,
  HouseholdPerson,
  HouseholdEntry,
} from '#/platform/households'
import { FoldRow } from './ds/fold-row'
import { RowMenu } from './ds/row-menu'
import { LinkList } from './ds/link-list'
import { FoldSection } from './ds/fold-section'
import { Option } from './ds/option'
import { ValidatedForm, useHydrated } from './post-form'
import { Alert, PlainNotice } from './ds/notice'
import { TargetField, type Describe } from './film-lookup'
import { BusyLabel, AppLink, Button } from './ds/button'
import { useCasaSignIn } from './profile-follow'
import {
  HOUSEHOLD_DEFAULTS,
  HISTORY,
  HOUSEHOLDS,
  WANTED_COPY,
} from './household-settings'
import { PresetFieldsForm } from './preset-fields-form'
import { presetSummary } from './request-summary'
import {
  filmPath,
  householdYearInReviewPath,
  sessionPath,
} from '#/content/paths'
import { REVIEW } from '@filmes/finder/stats-review'
import { weekdayDate, shortDate, YOU_BACK } from './dates'
import { GroupStatsSections } from './stats-group'
import { ReviewYears, YearTabs } from './stats-years'
import {
  Alert as ProgramsAlert,
  PlainNotice as ProgramsPlainNotice,
  Submit,
  ActionTextField,
} from './person-parts'
import { Meta } from './meta-line'
import { OwnerTag } from './owner-tag'
import { Items } from './section-parts'
import type { HouseholdShowsView } from '#/platform/lists'
import type { StreamingService } from '@filmes/engine'
import { ARRIVALS_HREF } from '#/content/paths'
import { TextField } from './ds/field'
import { useMarkedAtHydration, useMutationSubmit } from './mutation-submit'
import type { ShowDone } from '#/content/person-action'
import { ShowListSection } from './stale-sessions'
import type { ShowFormTarget } from './show-form'
import { SHOW_PROGRESS } from './show-progress'
import type { GroupStatsPage } from '#/platform/stats'
import { personColors } from '@filmes/engine/person-colors'
import { Icon } from './ds/icons'
import { Screen } from './ds/page-head'
import { Panel } from './ds/panel'
import { Poster } from './ds/poster'
import { Avatar } from './ds/avatar'
import { RowArrow } from './ds/row-arrow'
import { programsSubmit } from '#/content/people-mutations'
import { MutationForm } from '#/ui/post-form'
import {
  PROGRAM_SAVE_REFUSALS,
  PROGRAMS_ACTION,
  type ProgramAnswer,
  type ProgramSaveRefusal,
} from '#/content/gallery-search'
import type { MyPrograms } from '#/platform/operations'
import type { SessionPreset } from '#/platform/sessions'
import { PROGRAM_ANSWERS, PROGRAM_DONE, PROGRAMS } from './billboard-lines'
import { Checkbox } from './shadcn/checkbox'
import { Label } from './shadcn/label'

// A list row's "Tirar" (#1428): a × that opens the confirmation under it, whose button is the danger one. Its word on
// every row of Quem está, the Coleção and Queremos ver was the same button twenty times (#2988).

function RemoveFold({
  label,
  what,
  children,
}: {
  /** What the × does: "Tirar". */
  label: string
  /** What it takes off: each row's × says which. */
  what: string
  /** The form with the danger button that removes. */
  children: ReactNode
}) {
  return (
    <details className="flex flex-col items-end open:basis-full">
      <summary className="flex size-11 cursor-pointer list-none items-center justify-center rounded-full text-fg-2 hover:bg-sunken hover:text-fg focus-visible:outline-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
        <Icon name="close" size={20} />
        <span className="sr-only">
          {label} {what}
        </span>
      </summary>
      <div className="flex justify-end pt-1.5">{children}</div>
    </details>
  )
}

/** A part of the Casa's first page (#2988): what it has, and the fold that
 * edits it. Open, the fold lists the same things with what changes them, so
 * the part's own drawing leaves. */
function EditablePart({
  id,
  title,
  aside,
  answer,
  edit,
  open,
  state,
  children,
}: {
  id: string
  title: string
  aside?: ReactNode
  /** What its form heard back. */
  answer?: ReactNode
  /** The fold's words: what it lets her change. */
  edit: string
  /** Its form came back refused. */
  open: boolean
  state: ReactNode
  /** The editing; null when it could not be read. */
  children: ReactNode
}) {
  return (
    <Panel id={id} title={title} aside={aside}>
      {answer}
      <div className="group/part -mb-2 flex flex-col gap-group">
        <div className="group-has-[details[open]]/part:hidden">{state}</div>
        {children !== null && (
          <FoldRow summary={edit} open={open}>
            {children}
          </FoldRow>
        )}
      </div>
    </Panel>
  )
}

/** The posters of a part, each the film's page; a line of words with none. */
function PosterStrip({
  label,
  films,
  empty,
}: {
  label: string
  films: readonly {
    film: string
    title: string
    year: number | null
    poster: string | null
  }[]
  empty: string
}) {
  if (films.length === 0)
    return <p className="text-body-m text-pretty text-fg-2">{empty}</p>
  return (
    <ul
      aria-label={label}
      className="-mx-4 flex gap-group overflow-x-auto scroll-px-4 px-4 py-1 [scrollbar-width:none]"
    >
      {films.map(({ film, title, year, poster }) => (
        <li key={film} className="w-20 shrink-0">
          <AppLink
            href={filmPath(film)}
            aria-label={COLLECTION.titled(title, year)}
            className="block rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            <Poster src={poster} title={title} sizes="80px" />
          </AppLink>
        </li>
      ))}
    </ul>
  )
}

/** A film of a part's editing: its poster, its title and a line, and the ×
 * that asks before it takes it off. */
function EditedFilm({
  film: { title, year, poster },
  line,
  children,
}: {
  film: { title: string; year: number | null; poster: string | null }
  line: string
  children: ReactNode
}) {
  return (
    <li className="flex min-h-control flex-wrap items-center gap-group border-line py-2 not-first:border-t">
      <Poster
        src={poster}
        title={title}
        sizes="40px"
        className="w-10 shrink-0"
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-title-s">{COLLECTION.titled(title, year)}</span>
        <span className="text-caption text-fg-2">{line}</span>
      </span>
      {children}
    </li>
  )
}

const COLLECTION = {
  title: HOUSEHOLD_PAGE.collection,
  empty:
    'Os títulos que a Casa tem em disco ou em arquivo. Com “Só o que temos”, eles entram mesmo fora dos streamings.',
  edit: 'Pôr ou tirar da Coleção',
  /** The Coleção could not be read: the page says so, without the forms. */
  unavailable:
    'Não deu para abrir a Coleção agora. Tente de novo daqui a pouco.',
  formats: HOUSEHOLD_PAGE.formats,
  format: 'Como a Casa tem',
  formatChoices: { disco: 'Em disco (DVD, Blu-ray)', arquivo: 'Em arquivo' },
  /** The search's field: the Casa's page has two (#924). */
  film: 'Título para a Coleção',
  add: 'Pôr na Coleção',
  adding: 'Salvando…',
  addLabel: 'Pôr um título na Coleção',
  remove: 'Tirar',
  removing: 'Salvando…',
  removeLabel: (title: string) => `Tirar ${title} da Coleção`,
  titled: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  notices: {
    posto: 'Título na Coleção.',
    tirado: 'Título fora da Coleção.',
  } satisfies Record<CollectionNotice, string>,
  refusals: {
    filme: 'Escolha um título da busca.',
    catalogo: 'Esse título não está no Catálogo.',
    formato: 'Diga se a Casa tem o título em disco ou em arquivo.',
    ...SAVE_REFUSALS,
  } satisfies Record<CollectionRefusal, string>,
} as const

const SERVICES = {
  title: HOUSEHOLD_PAGE.services,
  edit: 'Mudar os serviços',
  lead: 'Os streamings que a Casa tem. “Só o que temos” deixa só os títulos que um deles tem.',
  common: 'Os mais comuns',
  search: 'Outro serviço',
  searchHint: 'busque pelo nome',
  searchPlaceholder: 'ex.: Looke, Telecine',
  noMatch: (query: string) => `Nenhum serviço do Brasil com “${query}”.`,
  /** TMDB's list did not open: the Casa can drop a service, not gain one. */
  offline:
    'A lista de serviços do Brasil não abriu agora. Dá para tirar um serviço, mas não pôr.',
  none: 'A Casa ainda não tem nenhum serviço.',
  /** The way to the Chegou page (#1176). */
  arrivals: 'Ver o que chegou nestes serviços',
  save: 'Salvar serviços',
  saving: 'Salvando…',
  attribution: WATCH.attribution,
} as const

const HOUSEHOLD_STATS = {
  title: 'Estatísticas da Casa',
  /** The folded section's line (#938); with no Session there is no
   * section (#1461). */
  count: (sessions: number) =>
    sessions === 1 ? '1 Sessão' : `${sessions} Sessões`,
  unavailable:
    'Não deu para carregar as estatísticas da Casa agora. Tente de novo daqui a pouco.',
}

// A Casa's Coleção (#656), on its page after the Serviços: the films it has on disc or as a file, which Só o que
// temos lets through even with no streaming offer. Each film says how the Casa has it and has its "Tirar"; under them
// the Catálogo search and disco or arquivo put one more in (a film it has already only changes the format). Each form
// is a plain post to `/casas/<slug>/colecao`. The page shows the posters; the rest is one tap away (#2988).

/** One film: its title, how the Casa has it, and "Tirar". */
function FilmRow({ household, film }: { household: string; film: OwnedFilm }) {
  return (
    <EditedFilm film={film} line={COLLECTION.formats[film.format]}>
      <RemoveFold
        label={COLLECTION.remove}
        what={COLLECTION.titled(film.title, film.year)}
      >
        <ValidatedForm
          submit={householdCollectionSubmit}
          values={{ acao: 'tirar', filme: film.film }}
          action={householdCollectionPath(household)}
          label={COLLECTION.removeLabel(film.title)}
        >
          {(busy) => (
            <Button
              type="submit"
              disabled={busy}
              // The confirmation is the danger step (#1428).
              variant="danger"
            >
              <BusyLabel
                busy={busy}
                label={COLLECTION.removeLabel(film.title)}
                pending={COLLECTION.removing}
              />
            </Button>
          )}
        </ValidatedForm>
      </RemoveFold>
    </EditedFilm>
  )
}

/** The Catálogo search and the format: one more film. */
function AddForm({ household }: { household: string }) {
  return (
    <ValidatedForm
      submit={householdCollectionSubmit}
      values={{ acao: 'por' }}
      action={householdCollectionPath(household)}
      label={COLLECTION.addLabel}
      className="flex flex-col gap-3 border-t border-line pt-3"
    >
      {(busy) => (
        <>
          <TargetField name="filme" label={COLLECTION.film} scope="titles" />
          {/* The format and the button on one row (#1461): they wrap
              only where the row is too narrow for both. */}
          <div className="flex flex-wrap items-end justify-between gap-2.5">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-control-s">
                {COLLECTION.format}
              </legend>
              <div className="flex flex-wrap gap-2">
                {(['disco', 'arquivo'] as const).map((value) => (
                  <Option
                    key={value}
                    type="radio"
                    name="formato"
                    value={value}
                    defaultChecked={value === 'disco'}
                  >
                    {COLLECTION.formatChoices[value]}
                  </Option>
                ))}
              </div>
            </fieldset>
            <Button type="submit" disabled={busy} variant="secondary">
              <BusyLabel
                busy={busy}
                label={COLLECTION.add}
                pending={COLLECTION.adding}
              />
            </Button>
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

/** The Coleção of the Casa `household`. `films` is null when it could not
 * be read: the page says so, without the forms. */
function HouseholdCollectionSection({
  household,
  films,
  notice,
  refusal,
}: {
  household: string
  films: HouseholdPage['collection']
  /** What the last post of the section did. */
  notice?: CollectionNotice
  refusal?: CollectionRefusal
}) {
  return (
    <EditablePart
      id="colecao"
      title={COLLECTION.title}
      aside={films?.length ? filmCount(films) : undefined}
      answer={
        <>
          {notice && <PlainNotice>{COLLECTION.notices[notice]}</PlainNotice>}
          {refusal && <Alert>{COLLECTION.refusals[refusal]}</Alert>}
        </>
      }
      edit={COLLECTION.edit}
      open={refusal !== undefined}
      state={
        films === null ? (
          <Alert>{COLLECTION.unavailable}</Alert>
        ) : (
          <PosterStrip
            label={COLLECTION.title}
            films={films}
            empty={COLLECTION.empty}
          />
        )
      }
    >
      {films && (
        <>
          {films.length > 0 && (
            <ul aria-label={COLLECTION.title} className="flex flex-col">
              {films.map((film) => (
                <FilmRow key={film.film} household={household} film={film} />
              ))}
            </ul>
          )}
          {/* A changed Coleção draws a new form: the film just put in
              leaves the search, so it is not added twice (#1041). */}
          <AddForm
            key={films.map((f) => `${f.film}:${f.format}`).join(',')}
            household={household}
          />
        </>
      )}
    </EditablePart>
  )
}

// A Casa's Padrões (#489), a section of the Casa page: what a Session started from the Casa marks, in one line, and
// the form that changes it, folded (`PresetFieldsForm`, the fields of a Programa).

const copy = HOUSEHOLD_DEFAULTS

/** The Padrões of the Casa `slug`. `choices` is null when the engine
 * cannot give the Climas: the line stays, the form does not. */
function HouseholdDefaultsSection({
  slug,
  defaults,
  choices,
  hasServices = false,
  saved = false,
  refusal,
}: {
  slug: string
  defaults: HouseholdDefaults
  choices: DefaultsChoices | null
  /** The Casa has Serviços: Só o que temos can be a default (#500). */
  hasServices?: boolean
  saved?: boolean
  refusal?: HouseholdDefaultsRefusal
}) {
  const summary = presetSummary(defaults, choices?.sliders)
  return (
    <Panel
      id="padroes"
      title={copy.title}
      lead={summary ? undefined : copy.lead}
    >
      {saved && <PlainNotice>{copy.saved}</PlainNotice>}
      {refusal && <Alert>{copy.refusals[refusal]}</Alert>}
      <p className="font-medium text-pretty">{summary || copy.none}</p>
      {choices === null ? (
        <Alert>{copy.unavailable}</Alert>
      ) : (
        <FoldRow summary={copy.edit} open={refusal !== undefined}>
          <PresetFieldsForm
            mutation={householdDefaultsSubmit}
            id="padroes"
            action={householdDefaultsPath(slug)}
            label={copy.edit}
            defaults={defaults}
            choices={choices}
            hasServices={hasServices}
            submit={{ idle: copy.submit, busy: copy.submitting }}
          />
        </FoldRow>
      )}
    </Panel>
  )
}

// A Casa's Sessões (#492), on its page after the Serviços: the Satisfação of each member over the Casa's own
// Sessions, which is what a Session of the Casa weighs, and the Sessions that started from it, the latest first, each
// a link to its page with the film and what each one said.

/** What she said of the film, in words; null with no reaction. */
const reactionText = (r: HouseholdReaction): string | null =>
  r.rating !== null
    ? HISTORY.rating(r.name, r.rating)
    : r.report === null
      ? null
      : HISTORY.report[r.report](r.name)

/** What each member has of the Satisfação over the Casa's Sessões. */
function SatisfactionList({
  satisfaction,
}: {
  satisfaction: HouseholdHistoryView['satisfaction']
}) {
  return satisfaction.length === 0 ? (
    <p className="text-caption text-fg-2">{HISTORY.noSatisfaction}</p>
  ) : (
    <ul
      aria-label={HISTORY.satisfactionLabel}
      className="flex flex-col gap-1.5"
    >
      {satisfaction.map((m) => (
        <li key={m.person} className="text-body-m">
          {HISTORY.satisfaction(m.name, m.value, m.sessions)}
        </li>
      ))}
    </ul>
  )
}

type HouseholdHistorySectionProps = {
  /** The Casa's slug, for the links to its Retrospectivas (#625). */
  household: string
  history: HouseholdHistoryView | null
  year: number | null
}

/** The Casa's Sessões; `history` null when they did not open. */
function HouseholdHistorySection({
  household,
  history,
  year,
}: HouseholdHistorySectionProps) {
  const sessions =
    history?.sessions.filter(
      (s) => year === null || s.date.startsWith(year + '-'),
    ) ?? []
  return (
    <Panel id="ano-da-casa" title={HISTORY.title}>
      {history && (
        <HouseholdYears household={household} history={history} year={year} />
      )}
      {history === null ? (
        <Alert>{HISTORY.unavailable}</Alert>
      ) : year !== null && sessions.length === 0 ? (
        <p>{REVIEW.noSessions(year)}</p>
      ) : sessions.length === 0 ? (
        <div className="flex flex-col items-start gap-2.5">
          <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
            {HISTORY.none}
          </p>
          <AppLink
            href={`/sessoes/nova?${new URLSearchParams({ casa: household }).toString()}`}
            className={buttonClass()}
          >
            {HISTORY.start}
          </AppLink>
        </div>
      ) : (
        <HistorySessions
          history={{
            sessions,
            satisfaction: year === null ? history.satisfaction : [],
            reviewYears: history.reviewYears,
          }}
        />
      )}
    </Panel>
  )
}

function HouseholdYears({
  household,
  history,
  year,
}: HouseholdHistorySectionProps & { history: HouseholdHistoryView }) {
  const years = new Set([
    ...history.reviewYears,
    ...history.sessions.map((s) => Number(s.date.slice(0, 4))),
  ])
  if (year !== null) years.add(year)
  if (!years.size) return null
  return (
    <>
      <YearTabs
        tabs={[null, ...[...years].sort((a, b) => b - a)]}
        current={year}
        pathOf={(value) =>
          householdPath(household) +
          (value === null ? '' : '?ano=' + value) +
          '#ano-da-casa'
        }
      />
      <ReviewYears
        years={year === null ? history.reviewYears : [year]}
        pathOf={(y) => householdYearInReviewPath(household, y)}
      />
    </>
  )
}

function HistorySessions({ history }: { history: HouseholdHistoryView }) {
  return (
    <>
      <SatisfactionList satisfaction={history.satisfaction} />
      <ul aria-label={HISTORY.title} className="flex flex-col">
        {history.sessions.map((s) => (
          <li key={s.id} className="border-line not-first:border-t">
            <AppLink
              href={sessionPath(s.id)}
              className="flex min-h-control items-center gap-group py-2 text-fg no-underline hover:underline"
            >
              {s.film !== null && (
                <Poster
                  src={s.poster}
                  title={s.film}
                  sizes="40px"
                  className="w-10 shrink-0"
                />
              )}
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-semibold">
                  {s.open ? HISTORY.open : (s.film ?? HISTORY.nothingChosen)}
                </span>
                <Meta
                  parts={[
                    weekdayDate(s.date),
                    ...s.reactions.map(reactionText),
                  ]}
                />
              </span>
            </AppLink>
          </li>
        ))}
      </ul>
    </>
  )
}

// The Lista da Casa on the Casa's page (#502): the films the Casa wants to see, the latest first, each with who put
// it there and Tirar; under them the Catálogo search the Coleção has (#938: one search on the page, not a GET search
// of its own), whose film goes on the list.

const t = WANTED_COPY

/** A film's Tirar. */
function RemoveForm({
  household,
  film,
  title,
}: {
  household: string
  film: string
  title: string
}) {
  return (
    <RemoveFold label={t.remove} what={title}>
      <ValidatedForm
        submit={householdListSubmit}
        values={{ acao: 'tirar', filme: film }}
        action={householdListPath(household)}
        label={t.removeLabel(title)}
      >
        {(busy) => (
          <>
            <Button
              type="submit"
              disabled={busy}
              // The confirmation is the danger step (#1428).
              variant="danger"
            >
              <BusyLabel
                busy={busy}
                label={t.removeLabel(title)}
                pending={t.removing}
              />
            </Button>
          </>
        )}
      </ValidatedForm>
    </RemoveFold>
  )
}

/** The films on the list, each with who put it and Tirar. */
function ListedFilms({
  household,
  films,
}: {
  household: string
  films: readonly WantedFilm[]
}) {
  return (
    <ul aria-label={t.title} className="flex flex-col">
      {films.map((film) => (
        <EditedFilm
          key={film.film}
          film={film}
          line={t.added(film.addedByName, shortDate(film.addedOn))}
        >
          <RemoveForm
            household={household}
            film={film.film}
            title={film.title}
          />
        </EditedFilm>
      ))}
    </ul>
  )
}

/** The Catálogo search, the same as the Coleção's: one more film. "Pôr na
 * lista" is quiet until a film is picked, then the form's velvet (#1282). */
function HouseholdListAddForm({
  household,
  describe,
}: {
  household: string
  describe?: Describe
}) {
  const [picked, setPicked] = useState(false)
  return (
    <ValidatedForm
      submit={householdListSubmit}
      values={{ acao: 'por' }}
      action={householdListPath(household)}
      label={t.addForm}
      className="flex flex-col gap-3 border-t border-line pt-3"
    >
      {(busy) => (
        <>
          <TargetField
            name="filme"
            label={t.film}
            scope="titles"
            describe={describe}
            onPick={(target) => setPicked(target !== null)}
          />
          <Button
            type="submit"
            disabled={busy}
            variant={picked ? 'primary' : 'secondary'}
            className="self-start"
          >
            <BusyLabel busy={busy} label={t.add} pending={t.adding} />
          </Button>
        </>
      )}
    </ValidatedForm>
  )
}

/** The section. `films` is null when the engine could not read the list. */
function HouseholdListPanel({
  household,
  films,
  notice,
  describe,
}: {
  household: string
  films: HouseholdPage['wanted']
  notice?: HouseholdListNotice
  /** What the search says beside a film members saw (#1104). */
  describe?: Describe
}) {
  const refused = notice === 'falha' || notice === 'filme'
  return (
    <EditablePart
      id="lista"
      title={t.title}
      aside={films?.length ? filmCount(films) : undefined}
      answer={
        notice &&
        (refused ? (
          <Alert>{t.notices[notice]}</Alert>
        ) : (
          <PlainNotice>{t.notices[notice]}</PlainNotice>
        ))
      }
      edit={t.edit}
      open={refused}
      state={
        films === null ? (
          <Alert>{t.failedList}</Alert>
        ) : (
          <PosterStrip label={t.title} films={films} empty={t.lead} />
        )
      }
    >
      {films && (
        <>
          {films.length > 0 && (
            <ListedFilms household={household} films={films} />
          )}
          <HouseholdListAddForm household={household} describe={describe} />
        </>
      )}
    </EditablePart>
  )
}

// A Casa's Serviços (#494), on its page between "Quem está" and the bottom
// folds: the streaming services it has, which Só o que temos reads. The
// most common services of Brazil (TMDB's list, JustWatch's data, in its
// order) are logo toggles; the rest come up by name in a search under
// them. One form posts every marked one (`acao=servicos`, `servico` per
// id), and "dados: JustWatch" goes wherever its data shows. Without the
// list, the Casa's own are there to take out, and nothing to put in.
// With Serviços, a link leads to the Chegou page (#1176): what arrived on
// them. The page shows the logos it has; the form is one tap away (#2988).

/** At most this many search results show at once. */
const MATCHES = 8

/** Lower case without accents, for the search. */
const folded = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** One service as a toggle: its logo and name, marked when the Casa has
 * it. */
function Toggle({
  service,
  checked,
  onChange,
}: {
  service: { id: number; name: string | null; logo: string | null }
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const name = serviceName(service)
  return (
    <li className="flex">
      <label className="flex min-h-control w-full cursor-pointer items-center gap-2 rounded-md border-(length:--border-width-stroke) border-line bg-raised px-2 py-1.5 has-checked:border-2 has-checked:border-fg has-checked:bg-sunken has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-fg">
        <Checkbox
          name="servico"
          value={String(service.id)}
          checked={checked}
          onCheckedChange={onChange}
        />
        <ServiceLogo name={name} logo={service.logo} />
        <span className="min-w-0 text-control-s text-fg">{name}</span>
      </label>
    </li>
  )
}

const GRID = 'grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:grid-cols-3'

type OthersProps = {
  rest: readonly StreamingService[]
  picked: ReadonlySet<number>
  toggle: (id: number, on: boolean) => void
}

/** The services not among the common ones: the Casa's always, and the
 * ones whose name has what was typed. */
function Others({ rest, picked, toggle }: OthersProps) {
  const [query, setQuery] = useState('')
  // The search answers only with the JavaScript: until the page hydrates,
  // what is typed would be lost, so it waits disabled (#984).
  const live = useHydrated()
  // The Casa's, and each one toggled here, stay in place when unmarked.
  const [kept, setKept] = useState<ReadonlySet<number>>(
    () => new Set(rest.filter((s) => picked.has(s.id)).map((s) => s.id)),
  )
  const typed = folded(query.trim())
  const pattern = new RegExp(typed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const found =
    typed === '' ? [] : rest.filter((s) => pattern.test(folded(s.name)))
  const matches = found.filter((s) => !kept.has(s.id)).slice(0, MATCHES)
  const shown = [...rest.filter((s) => kept.has(s.id)), ...matches]
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <TextField
        label={SERVICES.search}
        hint={SERVICES.searchHint}
        type="search"
        value={query}
        disabled={!live}
        placeholder={SERVICES.searchPlaceholder}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.preventDefault()
        }}
        autoComplete="off"
        enterKeyHint="search"
      />
      {typed !== '' && found.length === 0 && (
        <p className="text-caption text-fg-2">
          {SERVICES.noMatch(query.trim())}
        </p>
      )}
      {shown.length > 0 && (
        <ul aria-label={SERVICES.search} className={GRID}>
          {shown.map((service) => (
            <Toggle
              key={service.id}
              service={service}
              checked={picked.has(service.id)}
              onChange={(on) => {
                setKept((now) => new Set(now).add(service.id))
                toggle(service.id, on)
              }}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

/** The Serviços picked on the form: the Casa's, then each pressed. A
 * service marked or unmarked before the page hydrates counts as the box
 * shows it, read under `boxes` (#984). */
function usePicked(
  services: HouseholdServices,
  boxes: RefObject<HTMLElement | null>,
) {
  const { marked, mark } = useMarkedAtHydration(boxes, () =>
    services.chosen.map((s) => String(s.id)),
  )
  const picked: ReadonlySet<number> = new Set([...marked].map(Number))
  const toggle = (id: number, on: boolean) => mark(String(id), on)
  return { picked, toggle }
}

/** The form's foot: Salvar, and the list's source when it came. */
function ServicesSubmit({ busy, listed }: { busy: boolean; listed: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <Button type="submit" disabled={busy} variant="secondary">
        <BusyLabel
          busy={busy}
          label={SERVICES.save}
          pending={SERVICES.saving}
        />
      </Button>
      {listed && (
        <span className="text-caption text-fg-2">{SERVICES.attribution}</span>
      )}
    </div>
  )
}

/** The services it has, by logo and name. */
function ChosenServices({ chosen }: Pick<HouseholdServices, 'chosen'>) {
  if (chosen.length === 0)
    return <p className="text-body-m text-pretty text-fg-2">{SERVICES.lead}</p>
  return (
    <div className="flex flex-col gap-1">
      <ul
        aria-label={SERVICES.title}
        className="flex flex-wrap gap-x-4 gap-y-group"
      >
        {chosen.map((service) => (
          <li key={service.id} className="flex items-center gap-2 text-body-m">
            <ServiceLogo name={serviceName(service)} logo={service.logo} />
            {serviceName(service)}
          </li>
        ))}
      </ul>
      <AppLink
        href={ARRIVALS_HREF}
        className="flex min-h-control items-center self-start text-body-m text-fg underline underline-offset-3"
      >
        {SERVICES.arrivals}
      </AppLink>
    </div>
  )
}

function HouseholdServicesSection({
  household,
  services,
  refused,
}: {
  /** The Casa's slug. */
  household: string
  services: HouseholdServices
  /** Its form came back refused. */
  refused: boolean
}) {
  return (
    <EditablePart
      id="servicos"
      title={SERVICES.title}
      edit={SERVICES.edit}
      open={refused}
      state={<ChosenServices chosen={services.chosen} />}
    >
      <ServicesForm household={household} services={services} />
    </EditablePart>
  )
}

function ServicesForm({
  household,
  services,
}: {
  household: string
  services: HouseholdServices
}) {
  const boxes = useRef<HTMLDivElement>(null)
  const { picked, toggle } = usePicked(services, boxes)
  const { offered, common, rest, unlisted } = serviceGroups(services)
  return (
    <ValidatedForm
      submit={householdActionSubmit}
      values={{ acao: 'servicos' }}
      action={householdActionPath(household)}
      label={SERVICES.title}
      className="flex flex-col gap-3"
    >
      {(busy) => (
        <>
          {offered === null && (
            <p className="text-body-m text-fg-2">
              {SERVICES.offline}
              {unlisted.length === 0 && ` ${SERVICES.none}`}
            </p>
          )}
          <div ref={boxes} className="flex flex-col gap-3">
            <ServiceChoices
              common={[...common, ...unlisted]}
              listed={offered !== null}
              rest={rest}
              picked={picked}
              toggle={toggle}
            />
          </div>
          <ServicesSubmit busy={busy} listed={offered !== null} />
        </>
      )}
    </ValidatedForm>
  )
}

function ServiceChoices({
  common,
  listed,
  rest,
  picked,
  toggle,
}: OthersProps & { common: HouseholdServices['chosen']; listed: boolean }) {
  return (
    <>
      {' '}
      {common.length > 0 && (
        <ul
          aria-label={!listed ? SERVICES.title : SERVICES.common}
          className={GRID}
        >
          {common.map((service) => (
            <Toggle
              key={service.id}
              service={service}
              checked={picked.has(service.id)}
              onChange={(on) => toggle(service.id, on)}
            />
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <Others rest={rest} picked={picked} toggle={toggle} />
      )}
    </>
  )
}

// The Progresso da Casa on a Casa's page (#526): Continuar assistindo with the Casa's shows, each with its next
// episode, "Vimos", the marking sheet and, after a marking, its undo; and the shows the Casa finished. The forms are
// a Pessoa's list's, posted to the Casa's address: a marking there marks each member too. Nothing when the Casa has
// no show.

/** Where the Casa's forms post. */
const householdTarget = (household: string): ShowFormTarget => ({
  household,
  action: householdShowsPath(household),
  fields: {},
  seen: SHOW_PROGRESS.seenTogether,
})

function HouseholdShows({
  shows,
  done,
}: {
  shows: HouseholdShowsView
  /** What the last form did (`?serie=&resultado=`). */
  done?: ShowDone
}) {
  if (shows.watching.length === 0 && shows.finished.length === 0 && !done)
    return null
  return (
    <div className="flex flex-col gap-2 rounded-md border border-line bg-raised p-4">
      <ShowListSection
        shows={shows}
        target={householdTarget(shows.household)}
        finished
        {...(done && { done })}
      />
      <p className="text-caption text-fg-2">{SHOW_PROGRESS.together}</p>
    </div>
  )
}

// A Casa's Estatísticas (#626, map #586), on its page after the Sessões: the group stats of its members over the
// Sessions that started from it, the same slips as the group's page (#623). Each member keeps the colour of her row
// in Membros, by her order in the Casa. It folds (#938) and starts open (#1044): the line under the title says how
// many Sessions it counts. With no Session yet it is not there (#1461): Sessões da Casa already says none came out of
// the Casa, and the same line twice was a whole empty section.

/** The Casa's Estatísticas; `stats` null when they did not open. */
function HouseholdStatsSection({
  stats,
  year,
}: {
  stats: GroupStatsPage | null
  year?: number
}) {
  if (stats !== null && stats.stats.sessions === 0) return null
  return (
    <FoldSection
      id="estatisticas"
      title={
        year === undefined
          ? HOUSEHOLD_STATS.title
          : HOUSEHOLD_STATS.title + ' · ' + year
      }
      summary={
        stats === null ? undefined : HOUSEHOLD_STATS.count(stats.stats.sessions)
      }
      boxed={false}
    >
      {stats === null ? (
        <Alert>{HOUSEHOLD_STATS.unavailable}</Alert>
      ) : (
        <GroupStatsSections page={stats} year={year ?? null} />
      )}
    </FoldSection>
  )
}

// A Casa's page (#487, `/casas/<slug>`). It opens on people and what the Casa has (#2988, map #2937, D35): Quem está,
// Serviços (#494), Coleção (#656) and Queremos ver (#502), each showing what it holds with its editing folded one tap
// away; then Padrões (#489), the way to Ajustes técnicos (`household-technical.tsx`), Continuar assistindo (#526),
// Sessões (#492) and Estatísticas (#626). No key, code or technical term is on it. Renomear and Excluir are in the
// head's ⋯: Excluir's fold is its confirmation.

const page = HOUSEHOLDS.page

/** The initial her avatar shows. */
const initialOf = (name: string) => name.trim().charAt(0).toUpperCase()

type MemberRowProps = {
  slug: string
  member: HouseholdPerson
  color: number
  self: boolean
  last: boolean
  /** The Casa has a password, and maybe a link. */
  entered: boolean
}

/** Her avatar and name, DONO when she is one, and "você". */
function MemberName({
  member,
  color,
  self,
  last = false,
}: Omit<MemberRowProps, 'slug' | 'last' | 'entered'> & { last?: boolean }) {
  return (
    <>
      <Avatar
        person={{ color, initial: initialOf(member.name), name: member.name }}
      />
      <span className="text-title-s">{member.name}</span>
      {member.owner && <OwnerTag />}
      {(self || last) && (
        <span className="text-caption text-fg-2">
          {[self ? page.you : null, last ? page.lastOwner : null]
            .filter(Boolean)
            .join(' · ')}
        </span>
      )}
    </>
  )
}

/** A member: her avatar and name, DONO when she is one, and "Tirar", but
 * for the last Dono, who stays (the engine refuses it too). Herself:
 * "Sair da Casa", which says what it does and asks first (#1044). */
function MemberRow({
  slug,
  member,
  color,
  self,
  last,
  entered,
}: MemberRowProps) {
  // She may know the password and have the link (#3205).
  const goOn = entered && member.owner && (
    <p className="text-body-m text-pretty text-fg-2">{ENTER_WORDS.goOn}</p>
  )
  return (
    <li className="flex min-h-control flex-wrap items-center justify-between gap-2 border-line py-1.5 not-first:border-t">
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <MemberName member={member} color={color} self={self} last={last} />
      </span>
      {!last && self && (
        <LeaveRow slug={slug} member={member}>
          {goOn}
        </LeaveRow>
      )}
      {!last && !self && (
        <RemoveFold label={page.remove} what={member.name}>
          <HouseholdForm
            values={{ pessoa: member.person }}
            slug={slug}
            action="tirar"
            label={page.removeLabel(member.name)}
          >
            {(busy) => (
              <>
                {goOn}
                <Button
                  type="submit"
                  disabled={busy}
                  // Takes her out of the Casa: the confirmation is the
                  // danger step, the row's Tirar is quiet (#1428).
                  variant="danger"
                >
                  <BusyLabel
                    busy={busy}
                    label={page.removeLabel(member.name)}
                    pending={page.removing}
                  />
                </Button>
              </>
            )}
          </HouseholdForm>
        </RemoveFold>
      )}
    </li>
  )
}

/** Leaving the Casa: a fold that says what leaving does, with the
 * button that leaves in it. */
function LeaveRow({
  slug,
  member,
  children,
}: {
  slug: string
  member: HouseholdPerson
  children: ReactNode
}) {
  return (
    <details className="w-full">
      <summary
        className={buttonClass({
          variant: 'danger',
          className: 'ml-auto w-fit cursor-pointer list-none',
        })}
      >
        {page.leave}
      </summary>
      <HouseholdForm
        values={{ pessoa: member.person }}
        slug={slug}
        action="tirar"
        label={page.leave}
        className="flex flex-col items-start gap-2 pt-2"
      >
        {(busy) => (
          <>
            <p className="text-body-m text-pretty text-fg-2">
              {page.leaveLead}
            </p>
            {children}

            <Button type="submit" disabled={busy} variant="danger">
              <BusyLabel
                busy={busy}
                label={page.leaveConfirm}
                pending={page.removing}
              />
            </Button>
          </>
        )}
      </HouseholdForm>
    </details>
  )
}

/** Who is in it: each one's face and name. */
function MemberFaces({
  household,
  self,
  colorOf,
}: {
  household: HouseholdPage
  self: string
  colorOf: (person: string) => number
}) {
  return (
    <ul
      aria-label={page.members}
      className="flex flex-wrap gap-x-6 gap-y-group"
    >
      {household.members.map((member) => (
        <li key={member.person} className="flex items-center gap-2">
          <MemberName
            member={member}
            color={colorOf(member.person)}
            self={member.person === self}
          />
        </li>
      ))}
    </ul>
  )
}

/** Who is in the Casa, and the editing: each one's "Tirar" and the form that
 * puts one more in. */
function Members({
  household,
  self,
  refused,
}: {
  household: HouseholdPage
  self: string
  /** Its form came back refused. */
  refused: boolean
}) {
  const colors = personColors(household.members.map((m) => m.person))
  const colorOf = (person: string) => colors.get(person) ?? 1
  return (
    <EditablePart
      id="membros"
      title={page.members}
      edit={page.editMembers}
      open={refused}
      state={
        <MemberFaces household={household} self={self} colorOf={colorOf} />
      }
    >
      {household.closed ? null : (
        <MemberEditing household={household} self={self} colorOf={colorOf} />
      )}
    </EditablePart>
  )
}

/** Each one's "Tirar", and who else may come in. */
function MemberEditing({
  household,
  self,
  colorOf,
}: {
  household: HouseholdPage
  self: string
  colorOf: (person: string) => number
}) {
  const { access } = household
  return (
    <>
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        Estas pessoas aparecem nos aparelhos da Casa. Tirar alguém daqui mantém
        o perfil e o histórico.
      </p>
      <ul aria-label={page.members} className="flex flex-col">
        <MemberList
          members={household.members}
          row={(member, last) => (
            <MemberRow
              key={member.person}
              slug={household.household}
              member={member}
              color={colorOf(member.person)}
              self={member.person === self}
              last={last}
              entered={access.opened && access.status !== null}
            />
          )}
        />
      </ul>
      {household.others === null ? (
        <NeedsOwnSignIn>
          Só quem está na Casa e entra com a própria conta põe alguém nela.
        </NeedsOwnSignIn>
      ) : household.others.length === 0 ? (
        <p className="text-caption text-fg-2">{page.everyone}</p>
      ) : (
        <AddMember household={household} others={household.others} />
      )}
    </>
  )
}

/** "Pôr na Casa": whom, among the Pessoas not in it. */
function AddMember({
  household,
  others,
}: {
  household: HouseholdPage
  others: readonly HouseholdPerson[]
}) {
  return (
    <HouseholdForm
      slug={household.household}
      action="por"
      label={page.add}
      className="flex flex-wrap items-end gap-2.5 border-t border-line pt-3"
    >
      {(busy) => (
        <>
          <PickField
            label={page.addLabel}
            choose={page.choose}
            name="pessoa"
            className="min-w-0 flex-1"
            options={others.map((p) => ({
              value: p.person,
              label: p.name,
            }))}
          />
          {/* As tall as the select, on its line (#2836). */}
          <Button
            type="submit"
            disabled={busy}
            variant="secondary"
            className="min-h-12"
          >
            <BusyLabel busy={busy} label={page.add} pending={page.adding} />
          </Button>
        </>
      )}
    </HouseholdForm>
  )
}

/** "Excluir a Casa", folded, with what it takes away. */
function DeleteRow({ household }: { household: HouseholdPage }) {
  return (
    <FoldRow id="excluir" name="casa-gerir" summary={page.delete}>
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        {page.deleteLead}
      </p>
      <HouseholdForm
        slug={household.household}
        action="excluir"
        label={page.delete}
      >
        {(busy) => (
          <Button
            type="submit"
            disabled={busy}
            // Deletes the Casa: danger and its bin (#1366).
            variant="danger"
            className="self-start"
          >
            <Icon name="trash" size={20} className="shrink-0" />
            <BusyLabel
              busy={busy}
              label={page.deleteConfirm(household.name)}
              pending={page.deleting}
            />
          </Button>
        )}
      </HouseholdForm>
    </FoldRow>
  )
}

/** Renaming and deleting, in the ⋯ of the head: rare, and the delete
 * asks first. The menu and the rename fold open when its name came back
 * refused. */
function Manage({
  household,
  refusal,
}: {
  household: HouseholdPage
  refusal?: HouseholdRefusal
}) {
  const nameRefused = refusal === 'nome' || refusal === 'nome-longo'
  return (
    <RowMenu
      label={page.menu}
      open={nameRefused}
      panelClassName="w-72 max-w-[calc(100vw-2rem)] px-3"
    >
      <FoldRow
        id="renomear"
        name="casa-gerir"
        summary={page.rename}
        open={nameRefused}
        rule={false}
      >
        <HouseholdForm
          slug={household.household}
          action="renomear"
          label={page.rename}
          className="flex flex-col gap-2.5"
        >
          {(busy) => (
            <>
              <TextField
                label={page.renameField}
                error={nameRefused ? HOUSEHOLDS.refusals[refusal] : undefined}
                name="nome"
                required
                maxLength={60}
                defaultValue={household.name}
                autoComplete="off"
              />
              <RenameSubmit busy={busy} />
            </>
          )}
        </HouseholdForm>
      </FoldRow>
      <DeleteRow household={household} />
    </RowMenu>
  )
}

function RenameSubmit({ busy }: { busy: boolean }) {
  return (
    <Button
      type="submit"
      disabled={busy}
      variant="secondary"
      className="self-start"
    >
      <BusyLabel
        busy={busy}
        label={page.renameSubmit}
        pending={page.renaming}
      />
    </Button>
  )
}

type HouseholdScreenProps = {
  household: HouseholdPage | null
  self: string
  notice?: HouseholdNotice
  refusal?: HouseholdRefusal
  /** What the QR of a device asks to approve (#3039). */
  approval?: ApprovalRequest
  /** The Padrões' Climas and what their form heard back (#489). */
  defaults?: Omit<
    ComponentProps<typeof HouseholdDefaultsSection>,
    'slug' | 'defaults' | 'hasServices'
  >
  /** What the Coleção's forms heard back (#656). */
  collection?: Omit<
    ComponentProps<typeof HouseholdCollectionSection>,
    'household' | 'films'
  >
  /** What the Lista da Casa's heard (#502), and who saw a film of its
   * search. */
  list?: Omit<ComponentProps<typeof HouseholdListPanel>, 'household' | 'films'>
  /** Ajustes técnicos (#2988), in the page's place: the list, or a service
   * or device of it (#3204). */
  technical?: string
  year?: number
  /** Its Estatísticas (#626), which its route reads apart; null when they
   * did not open. */
  stats?: GroupStatsPage | null
  /** Where the Casa stopped in each show (#526), which its route reads
   * apart; absent when the engine cannot say. */
  shows?: ComponentProps<typeof HouseholdShows>
}

/** The phone was connected in its browser: on Android the page hands it
 * back to the Finder app (#2099), which then sees the approval itself. */
function PairedPhoneReturn() {
  const hydrated = useHydrated()
  const href = hydrated ? pairedPhoneLink() : null
  useEffect(() => {
    if (href) returnToPhone(href)
  }, [href])
  if (!hydrated) return null
  return href ? (
    <a href={href} className={buttonClass({ className: 'self-start' })}>
      Voltar ao app Finder
    </a>
  ) : (
    <p>Volte ao app Finder.</p>
  )
}

/** What the Casa's last form heard back (the name and the rest are the
 * screen's head). */
function HouseholdHead({
  notice,
  refusal,
}: {
  notice?: HouseholdNotice
  refusal?: HouseholdRefusal
}) {
  const nameRefused = refusal === 'nome' || refusal === 'nome-longo'
  return (
    <>
      {notice && <PlainNotice>{HOUSEHOLDS.notices[notice]}</PlainNotice>}
      {notice === 'celular' && <PairedPhoneReturn />}
      {refusal && !nameRefused && <Alert>{HOUSEHOLDS.refusals[refusal]}</Alert>}
    </>
  )
}

/** The Casa's page, or its Ajustes técnicos. `household` is null when the
 * engine cannot run on this server; `self` is the logged-in Dono's Pessoa. */
export function HouseholdScreen(props: HouseholdScreenProps) {
  const { household, notice, refusal, self, approval } = props
  if (household === null)
    return (
      <Screen title={HOUSEHOLDS.title} back={HOUSEHOLDS_BACK}>
        <Alert>{HOUSEHOLDS.unavailable}</Alert>
      </Screen>
    )
  if (props.technical || approval)
    return household.closed ? (
      <RefusedRoute reason={BORROWED_PROFILE} />
    ) : (
      <TechnicalScreen
        household={household}
        self={self}
        view={props.technical}
        approval={approval}
        refusal={refusal}
        notice={<HouseholdHead notice={notice} />}
      />
    )
  return (
    <Screen
      wide
      title={household.name}
      lead={page.meta(
        household.members.length,
        household.createdBy,
        shortDate(household.createdOn),
      )}
      back={HOUSEHOLDS_BACK}
      actions={
        !household.closed && <Manage household={household} refusal={refusal} />
      }
    >
      <HouseholdHead notice={notice} refusal={refusal} />
      <div className="flex flex-col gap-section">
        <HouseholdParts {...props} household={household} />
        <HouseholdRest {...props} household={household} />
      </div>
    </Screen>
  )
}

const HOUSEHOLDS_BACK = { href: '/casas', label: page.back }

/** Every part of Ajustes técnicos had its address here until #2988. */
const MOVED = /^(acesso|tvs|debrid|deepl|opensubtitles)$/

type HouseholdPartsProps = HouseholdScreenProps & { household: HouseholdPage }

/** Who is in it, what it has and how its Sessões start, two abreast on a
 * wide screen. */
function HouseholdParts({
  household,
  self,
  refusal,
  defaults,
  collection,
  list,
}: HouseholdPartsProps) {
  const slug = household.household
  useOldAddress(slug, MOVED)
  const refusedBy = (...of: HouseholdRefusal[]) =>
    refusal !== undefined && of.includes(refusal)
  return (
    <>
      <div className="flex flex-col gap-section min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:items-start min-[900px]:gap-4">
        <Members
          household={household}
          self={self}
          refused={refusedBy('pessoa', 'quem', 'fora', 'ultimo-dono')}
        />
        {!household.closed && (
          <HouseholdServicesSection
            household={slug}
            services={household.services}
            refused={refusedBy('servico', 'servicos-fora')}
          />
        )}
        <HouseholdCollectionSection
          household={slug}
          films={household.collection}
          {...collection}
        />
        <HouseholdListPanel
          household={slug}
          films={household.wanted}
          {...list}
        />
      </div>
      {defaults && !household.closed && (
        <HouseholdDefaultsSection
          slug={slug}
          defaults={household.defaults}
          hasServices={household.services.chosen.length > 0}
          {...defaults}
        />
      )}
    </>
  )
}

/** What the Casa did: its series, its Sessões and its Estatísticas; last,
 * the way to Ajustes técnicos (#2990). */
function HouseholdRest({
  household,
  self,
  shows,
  year,
  stats,
}: HouseholdPartsProps) {
  return (
    <>
      {shows && <HouseholdShows {...shows} />}
      <HouseholdHistorySection
        household={household.household}
        history={household.history}
        year={year ?? null}
      />
      {stats !== undefined && (
        <HouseholdStatsSection stats={stats} year={year} />
      )}
      {household.closed ? (
        <>
          <HouseholdTvs household={household.household} self={self} />
          <ClosedSettings />
        </>
      ) : (
        <LinkList
          items={[
            {
              href: householdTechnicalPath(household.household),
              label: HOUSEHOLD_PAGE.technical,
              hint: technicalLine(household.technical),
            },
          ]}
        />
      )}
    </>
  )
}

/** Why a part takes her own sign-in, with the way to it on a Casa's browser
 * (#3679), where nobody is signed in. */
function NeedsOwnSignIn({ children }: { children: ReactNode }) {
  const signIn = useCasaSignIn()
  return (
    <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
      {children} {signIn && <AppLink href={signIn}>Entrar</AppLink>}
    </p>
  )
}

const ClosedSettings = () => (
  <NeedsOwnSignIn>
    Os ajustes desta Casa só abrem para quem está nela e entra com a própria
    conta.
  </NeedsOwnSignIn>
)

// The Casas (#487): the list of the Dono's (`/casas`) and the new-Casa form (`/casas/nova`). A Casa's own page is
// `household.tsx`. Casas live under Você (#994), and the way back goes there.

/** A Casa on the list: a link to its page, with who is in it. */
function HouseholdRow({ entry }: { entry: HouseholdEntry }) {
  return (
    <li>
      <AppLink
        href={householdPath(entry.household)}
        className="flex min-h-13 items-stretch overflow-hidden rounded-md border border-line bg-raised text-fg no-underline hover:bg-sunken"
      >
        <span className="flex min-w-0 flex-1 flex-col justify-center gap-1 py-2 pl-3.5">
          <span className="text-title-s">{entry.name}</span>
          <span className="text-caption text-fg-2">
            {HOUSEHOLDS.members(entry.members.map((m) => m.name))}
          </span>
        </span>
        <span className="flex items-center px-3.5">
          <RowArrow />
        </span>
      </AppLink>
    </li>
  )
}

/** `/casas`: the Casas the Dono is in, each a link to its page, and "Nova
 * Casa", the screen's velvet. `households` is null when the engine cannot
 * run on this server. */
export function HouseholdList({
  households,
  deleted = false,
  gone = false,
  borrowed = false,
}: {
  households: HouseholdEntry[] | null
  /** Someone else opened this profile: a new Casa takes her own sign-in. */
  borrowed?: boolean | undefined
  /** A Casa was just deleted. */
  deleted?: boolean
  /** The Casa a form was about is gone, or she is no longer in it. */
  gone?: boolean
}) {
  return (
    <Screen
      beside
      title={HOUSEHOLDS.title}
      back={YOU_BACK}
      actions={
        households !== null &&
        !borrowed && (
          <AppLink href={NEW_HOUSEHOLD_PATH} className={buttonClass()}>
            <Icon name="plus" size={20} />
            {HOUSEHOLDS.create}
          </AppLink>
        )
      }
    >
      {deleted && <PlainNotice>{HOUSEHOLDS.deleted}</PlainNotice>}
      {gone && <Alert>{HOUSEHOLDS.gone}</Alert>}
      {borrowed && (
        <NeedsOwnSignIn>
          Só quem entra com a própria conta cria uma Casa.
        </NeedsOwnSignIn>
      )}
      {households === null ? (
        <Alert>{HOUSEHOLDS.unavailable}</Alert>
      ) : (
        <>
          {households.length === 0 ? (
            <p className="text-fg-2">
              {HOUSEHOLDS.empty} {HOUSEHOLDS.lead}
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5" aria-label={HOUSEHOLDS.title}>
              {households.map((entry) => (
                <HouseholdRow key={entry.household} entry={entry} />
              ))}
            </ul>
          )}
        </>
      )}
    </Screen>
  )
}

/** A Pessoa to check, in a 24px box (#970), on a 44px row that is all
 * its target. */
function PersonBox({ person }: { person: HouseholdPerson }) {
  return (
    <label className="flex min-h-control cursor-pointer items-center gap-2.5">
      <Checkbox name="pessoas" value={person.person} />
      <span className="font-semibold">{person.name}</span>
    </label>
  )
}

/** `/casas/nova`: the name and who else is in it; the Dono always is. A
 * plain POST that posts by `fetch` once the JavaScript is in; refused, it
 * comes back with why and the name typed. `people` is null when the engine
 * cannot run. */
/** Who the new Casa starts with: a box per Pessoa. */
function WhoField({ people }: { people: HouseholdPerson[] }) {
  const copy = HOUSEHOLDS.new
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-1.5 text-control-s">{copy.who}</legend>
      {people.length === 0 ? (
        <p className="text-caption text-fg-2">{copy.nobody}</p>
      ) : (
        people.map((person) => (
          <PersonBox key={person.person} person={person} />
        ))
      )}
    </fieldset>
  )
}

/** The new Casa's name, with why it was refused. */
function NameField({
  name,
  refusal,
}: {
  name?: string
  refusal?: HouseholdRefusal
}) {
  const copy = HOUSEHOLDS.new
  const nameRefused = refusal === 'nome' || refusal === 'nome-longo'
  return (
    <TextField
      label={copy.name}
      hint={copy.nameHint}
      error={nameRefused ? HOUSEHOLDS.refusals[refusal] : undefined}
      name="nome"
      required
      maxLength={60}
      defaultValue={name}
      autoComplete="off"
    />
  )
}

export function NewHousehold({
  people,
  refusal,
  name,
}: {
  people: HouseholdPerson[] | null
  refusal?: HouseholdRefusal
  name?: string
}) {
  const copy = HOUSEHOLDS.new
  const nameRefused = refusal === 'nome' || refusal === 'nome-longo'
  return (
    <Screen
      beside
      title={copy.title}
      lead={copy.lead}
      back={{ href: '/casas', label: copy.back }}
    >
      {people === null ? (
        <Alert>{HOUSEHOLDS.unavailable}</Alert>
      ) : (
        <ValidatedForm
          submit={householdCreateSubmit}
          action={NEW_HOUSEHOLD_POST}
          label={copy.title}
          className="flex flex-col gap-3.5"
        >
          {(busy) => (
            <>
              {refusal && !nameRefused && (
                <Alert>{HOUSEHOLDS.refusals[refusal]}</Alert>
              )}
              <NameField name={name} refusal={refusal} />
              <WhoField people={people} />
              <Button type="submit" disabled={busy} className="self-start">
                <BusyLabel
                  busy={busy}
                  label={copy.submit}
                  pending={copy.submitting}
                />
              </Button>
            </>
          )}
        </ValidatedForm>
      )}
    </Screen>
  )
}

// A Dono's Programas (#635): "Salvar como Programa" in the session forms, and Meu gosto's list, where each is edited
// or taken out. The list has the ones the app comes with too (#1154): editing one makes her version of it, and
// "Restaurar padrões" brings them back as they came; only her own have Excluir (#1364).

const isSaveRefusal = (value: unknown): value is ProgramSaveRefusal =>
  (PROGRAM_SAVE_REFUSALS as readonly unknown[]).includes(value)

/** "Salvar como Programa", the last chip of a session form's Programas
 * and Climas (#1157): it opens its small form in place, the name and its
 * button, which posts the form with `salvar-programa=sim`. A native
 * disclosure. Open, and the name
 * marked, when the form came back refused for it (`refusal`); open with a
 * notice once `saved`. */
export function SaveProgram({
  refusal,
  saved = false,
  busy = false,
}: {
  refusal?: string
  saved?: boolean
  busy?: boolean
}) {
  const { save } = PROGRAMS
  const refused = isSaveRefusal(refusal) ? refusal : undefined
  return (
    <FoldRow
      id="salvar-programa"
      summary={save.summary}
      open={saved || refused !== undefined}
    >
      {saved && <ProgramsPlainNotice>{save.saved}</ProgramsPlainNotice>}
      <p className="text-body-m text-fg-2">{save.lead}</p>
      <ActionTextField
        name="programa-nome"
        label={save.name}
        hint={save.nameHint}
        refusal={refused && PROGRAMS.refusals[refused]}
      />
      <Submit name="salvar-programa" value="sim" disabled={busy}>
        {save.submit}
      </Submit>
    </FoldRow>
  )
}

/** A form of Meu gosto's list: it posts by `fetch`. */
function ProgramForm({
  values,
  label,
  className,
  children,
}: {
  label: string
  className?: string
  values: Record<string, string>
  children: (busy: boolean) => ReactNode
}) {
  const { onSubmit, busy } = useMutationSubmit()
  return (
    <MutationForm
      submit={programsSubmit}
      values={values}

      action={PROGRAMS_ACTION}
      aria-label={label}
      onSubmit={onSubmit}
      className={className}
    >
      {children(busy !== null)}
    </MutationForm>
  )
}

/** The name and what the Programa marks, the fields of a Casa's
 * Padrões. `id` leads the form's ids. */
function Edit({
  id,
  program,
  choices,
}: {
  id: string
  program: SessionPreset
  choices: MyPrograms['choices']
}) {
  const { list } = PROGRAMS
  return (
    <PresetFieldsForm
      mutation={programsSubmit}
      values={{ acao: 'editar', anterior: program.name }}
      id={id}
      action={PROGRAMS_ACTION}
      label={list.editLabel(program.name)}
      defaults={program.fields}
      choices={choices}
      submit={{ idle: list.editSubmit, busy: list.editSubmitting }}
    >
      <ActionTextField
        name="nome"
        label={list.name}
        hint={PROGRAMS.save.nameHint}
        defaultValue={program.name}
        required
      />
    </PresetFieldsForm>
  )
}

function Remove({ name }: { name: string }) {
  const { list } = PROGRAMS
  return (
    <ProgramForm
      values={{ acao: 'tirar', nome: name }}
      label={list.removeLabel(name)}
      className="shrink-0"
    >
      {(busy) => (
        <>
          {/* The danger outline (#1364): it takes the Programa away. */}
          <Button
            type="submit"
            disabled={busy}
            aria-label={list.removeLabel(name)}
            variant="danger"
          >
            {list.remove}
          </Button>
        </>
      )}
    </ProgramForm>
  )
}

/** What the last post did, over the list. */
function Answer({ answer }: { answer?: ProgramAnswer }) {
  if (answer === undefined) return null
  return PROGRAM_DONE.has(answer) ? (
    <ProgramsPlainNotice>{PROGRAM_ANSWERS[answer]}</ProgramsPlainNotice>
  ) : (
    <ProgramsAlert>{PROGRAM_ANSWERS[answer]}</ProgramsAlert>
  )
}

/** "Restaurar padrões": the fixed ones back as they came. */
function Restore() {
  const { list } = PROGRAMS
  return (
    <ProgramForm
      values={{ acao: 'restaurar' }}
      label={list.restore}
      className="flex flex-col gap-2"
    >
      {(busy) => (
        <>
          <p className="text-body-m text-fg-2">{list.restoreLead}</p>

          <Submit disabled={busy}>{list.restore}</Submit>
        </>
      )}
    </ProgramForm>
  )
}

/** Whose a Programa is: the app's, the app's as she changed it, or hers
 * (which says nothing). */
const ownerOf = (program: SessionPreset) => {
  if (!program.own) return PROGRAMS.list.fixed
  return program.overrides ? PROGRAMS.list.changed : null
}

/** Only a Programa she made has Excluir (#1364): one of the app's, changed
 * or not, goes back by "Restaurar padrões", never away. */
const removable = (program: SessionPreset) =>
  program.own && program.overrides !== true

/** What Meu gosto's Programas opens: the ones she sees, the app's and hers, each
 * with what it marks, "Editar" and, on hers, "Excluir", and "Restaurar padrões"
 * once she changed one of the app's. `programs` is null when the engine
 * cannot run here: no section then. `answer`: what the last post did
 * (`?programa=`). */
export function ProgramList({
  programs: mine,
  answer,
}: {
  programs: MyPrograms | null
  answer?: ProgramAnswer
}) {
  const { list } = PROGRAMS
  if (mine === null) return null
  const { programs, changed, choices } = mine
  return (
    <section
      id="programas"
      aria-label={list.title}
      className="flex flex-col gap-group"
    >
      <p className="text-body-m text-fg-2">{list.lead}</p>
      <Answer answer={answer} />
      <Items empty={list.empty}>
        {programs.map((program, index) => (
          <li key={program.name}>
            <FoldRow
              summary={
                <span className="flex min-w-0 flex-col gap-0.5 py-2">
                  <span className="text-title-s">{program.name}</span>
                  <Meta
                    parts={[
                      ownerOf(program),
                      presetSummary(program.fields, choices.sliders),
                    ]}
                  />
                </span>
              }
            >
              <Edit
                id={`programa-${index}`}
                program={program}
                choices={choices}
              />
              {removable(program) && <Remove name={program.name} />}
            </FoldRow>
          </li>
        ))}
      </Items>
      {changed && <Restore />}
    </section>
  )
}

const pairingErrors = {
  codigo: 'O código não vale mais. Confira o código na TV ou peça outro.',
  casa: 'Não foi possível conectar a TV a essa Casa. Confira se você ainda faz parte dela.',
  limite: 'Muitas tentativas. Tente de novo em um minuto.',
}

/** What to do on `/tv`: on what, with a code or none, and in which Casa. */
function pairingLead(phone: boolean, code: string, inCasa: boolean) {
  const casa = inCasa ? '' : ' e escolha a Casa de quem vai assistir'
  if (!code)
    return phone
      ? `Digite o código do app Finder (toque em “Mostrar o código”)${casa}.`
      : `Digite o código da TV (escolha nela “Não consigo ler o QR”)${casa}.`
  const next = inCasa ? 'confirme' : 'escolha a Casa de quem vai assistir'
  return phone
    ? `Se foi você quem abriu esta página pelo app Finder, ${next}.`
    : `Se você leu este QR na sua TV, ${next}.`
}

/** `inCasa`: a browser that entered with the Casa's password (#4068), which
 * has no other to choose. */
export function TvPairingScreen({
  phone = false,
  inCasa = false,
  households,
  code,
  error,
}: {
  households: HouseholdEntry[] | null
  code: string
  phone?: boolean
  inCasa?: boolean
  error: keyof typeof pairingErrors | undefined
}) {
  return (
    <Screen
      beside
      title={phone ? 'Conectar este celular' : 'Conectar o Finder TV'}
      lead={pairingLead(phone, code, inCasa)}
      back={{ href: '/casas', label: 'Casas' }}
    >
      {error && <Alert>{pairingErrors[error]}</Alert>}
      {households === null ? (
        <Alert>{HOUSEHOLDS.unavailable}</Alert>
      ) : households.length === 0 ? (
        <>
          <p>
            Crie uma Casa para escolher quem pode assistir{' '}
            {phone ? 'no celular' : 'na TV'}.
          </p>
          <AppLink
            href={NEW_HOUSEHOLD_PATH}
            className={buttonClass({ className: 'self-start' })}
          >
            {HOUSEHOLDS.create}
          </AppLink>
        </>
      ) : (
        <TvPairingForm {...{ phone, inCasa, households, code }} />
      )}
    </Screen>
  )
}

/** The only Casa comes preselected (#2099). */
function HouseholdPicker({ households }: { households: HouseholdEntry[] }) {
  return (
    <PickField
      label="Casa"
      choose="Escolha uma Casa"
      name="casa"
      defaultValue={households.length === 1 ? households[0].household : ''}
      options={households.map((h) => ({ value: h.household, label: h.name }))}
    />
  )
}

function TvPairingForm({
  households,
  code,
  phone,
  inCasa,
}: {
  phone: boolean
  inCasa: boolean
  households: HouseholdEntry[]
  code: string
}) {
  const field = useId()
  return (
    <ValidatedForm
      action="/tv"
      submit={tvConfirmSubmit}
      className="flex w-full max-w-[60ch] flex-col gap-3"
    >
      {(busy) => (
        <>
          <div>
            <Label htmlFor={field}>
              {phone ? 'Código do celular' : 'Código da TV'}
            </Label>
            <Input
              id={field}
              code="text"
              name="codigo"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              required
              minLength={8}
              maxLength={8}
              readOnly={phone && Boolean(code)}
              defaultValue={code}
            />
          </div>
          {inCasa ? (
            <p className="text-title-s">{households[0]!.name}</p>
          ) : (
            <HouseholdPicker households={households} />
          )}
          <p className="text-body-m text-fg-2">
            Quem usar {phone ? 'este celular' : 'esta TV'} poderá abrir o perfil
            de cada pessoa da Casa, ver o que é privado e gravar nele. Um PIN
            fecha o perfil.{' '}
            {inCasa
              ? `Se a senha da Casa mudar, ${phone ? 'o celular' : 'a TV'} sai dela.`
              : 'Dá para desconectar nos Ajustes técnicos da Casa.'}
          </p>
          <Button type="submit" disabled={busy}>
            <BusyLabel
              busy={busy}
              label={phone ? 'Conectar celular' : 'Conectar TV'}
              pending="Conectando…"
            />
          </Button>
        </>
      )}
    </ValidatedForm>
  )
}
