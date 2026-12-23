import { Input } from './shadcn/input'
import { BrowserCasting } from '@filmes/finder/casting'
import { ApprovalForm } from '@filmes/finder/approval'
import { pairedPhoneLink, returnToPhone } from '@filmes/finder/handoff'
import { serviceGroups } from '@filmes/finder/service-ids'
import {
  DebridFields,
  DeviceList,
  MemberList,
  SERVICE_SITES,
  type DebridService,
  DEBRID_STATUS,
  OPEN_SUBTITLES,
} from '@filmes/finder/administration'
import { ServiceSiteLink } from './service-site-link'
import { HouseholdAccessForm } from './household-access'
import { PickField, SecretField } from './household-field'
import { HouseholdOpenSubtitlesSection } from './household-opensubtitles'
import {
  ServiceStatusBadge,
  useServiceStatus,
} from './household-service-status'
import {
  type ReactNode,
  useEffect,
  useId,
  useState,
  useRef,
  type RefObject,
  type ComponentProps,
} from 'react'
import { buttonClass, FIELD, formButtonClass } from './ds/button-class'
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
import type { ApprovalRequest } from './approval-request'
import { WATCH } from './service-ids'
import { ServiceLogo } from './explore-tabs'
import {
  householdCollectionSubmit,
  tvSubmit,
  householdDefaultsSubmit,
  householdListSubmit,
  householdActionSubmit,
  householdCreateSubmit,
} from '#/content/lists'
import type {
  CollectionFilm,
  DefaultsChoices,
  HouseholdHistoryView,
  HouseholdReaction,
  HouseholdServices,
  HouseholdPage,
  HouseholdPerson,
  HouseholdEntry,
} from '#/platform/households'
import { FoldSection, FoldRow, RowMenu } from './ds/fold-row'
import { Option } from './ds/option'
import { ValidatedForm, useHydrated } from './post-form'
import { Alert, PlainNotice } from './ds/notice'
import { TargetField, type Describe } from './film-lookup'
import { BusyLabel, AppLink, Button } from './ds/button'
import {
  HOUSEHOLD_DEFAULTS,
  HISTORY,
  HOUSEHOLDS,
  WANTED_COPY,
  membersOf,
} from './household-settings'
import { PresetFieldsForm } from './preset-fields-form'
import { presetSummary } from './request-summary'
import { householdYearInReviewPath, sessionPath } from '#/content/paths'
import { weekdayDate, shortDate, YOU_BACK } from './dates'
import { YearTabs, ReviewYears, GroupStatsSections } from './stats'
import {
  Meta,
  OwnerTag,
  Alert as ProgramsAlert,
  Item,
  Items,
  PlainNotice as ProgramsPlainNotice,
  Submit,
  ActionTextField,
} from './person-parts'
import type { HouseholdListSection, HouseholdShowsView } from '#/platform/lists'
import type { StreamingService } from '@filmes/engine'
import { ARRIVALS_HREF } from '#/content/paths'
import { Select, TextField } from './ds/field'
import { useLocation } from '@tanstack/react-router'
import { useMarkedAtHydration, useMutationSubmit } from './mutation-submit'
import type { ShowDone } from '#/content/person-action'
import { ShowListSection, type ShowFormTarget } from './stale-sessions'
import { HouseholdDeeplSection } from './household-deepl'
import { SHOW_PROGRESS } from './import-status'
import type { GroupStatsPage } from '#/platform/stats'
import { personColors } from '@filmes/engine/person-colors'
import { Icon, InlineIcon } from './ds/icons'
import { Screen } from './ds/page-head'
import { Panel } from './ds/panel'
import { Avatar, RowArrow } from './ds/avatar'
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

// A list row's "Tirar" (#1428): a quiet "Tirar" that opens the confirmation under it, whose button is the danger one.
// A danger outline on every row of Quem está, the Coleção and Queremos ver read as alarm; the colour waits for the
// step that removes.

function RemoveFold({
  label,
  what,
  children,
}: {
  /** The quiet button: "Tirar". */
  label: string
  /** What it takes off, for a screen reader: each row's "Tirar" says
   * which. */
  what: string
  /** The form with the danger button that removes. */
  children: ReactNode
}) {
  return (
    <details className="flex flex-col items-end">
      <summary
        className={buttonClass({
          variant: 'quiet',
          className: 'w-fit cursor-pointer list-none',
        })}
      >
        {label}
        <span className="sr-only"> {what}</span>
      </summary>
      <div className="pt-xs">{children}</div>
    </details>
  )
}

const COLLECTION = {
  title: 'Coleção',
  lead: 'Os filmes que a Casa tem em disco ou em arquivo. Com “Só o que temos”, eles entram mesmo fora dos streamings.',
  empty: 'A Casa ainda não tem nenhum filme na Coleção.',
  /** The folded section's line (#938); empty, what goes there, not one
   * more "nenhum" on the page (#1239). */
  count: (films: number) =>
    films === 0
      ? 'os filmes em disco ou arquivo'
      : films === 1
        ? '1 filme'
        : `${films} filmes`,
  /** The Coleção could not be read: the page says so, without the forms. */
  unavailable:
    'Não deu para abrir a Coleção agora. Tente de novo daqui a pouco.',
  formats: { disc: 'disco', file: 'arquivo' },
  format: 'Como a Casa tem',
  formatChoices: { disco: 'Em disco (DVD, Blu-ray)', arquivo: 'Em arquivo' },
  /** The search's field: the Casa's page has two (#924). */
  film: 'Filme para a Coleção',
  add: 'Pôr na Coleção',
  adding: 'Salvando…',
  addLabel: 'Pôr um filme na Coleção',
  remove: 'Tirar',
  removing: 'Salvando…',
  removeLabel: (title: string) => `Tirar ${title} da Coleção`,
  titled: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  notices: {
    posto: 'Filme na Coleção.',
    tirado: 'Filme fora da Coleção.',
  } satisfies Record<CollectionNotice, string>,
  refusals: {
    filme: 'Escolha um filme da busca.',
    catalogo: 'Esse filme não está no Catálogo.',
    formato: 'Diga se a Casa tem o filme em disco ou em arquivo.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<CollectionRefusal, string>,
} as const

const SERVICES = {
  title: 'Serviços',
  lead: 'Os streamings que a Casa tem. O “só o que temos” deixa só os filmes que um deles tem.',
  common: 'Os mais comuns',
  search: 'Outro serviço',
  searchHint: 'busque pelo nome',
  searchPlaceholder: 'ex.: Looke, Telecine',
  noMatch: (query: string) => `Nenhum serviço do Brasil com “${query}”.`,
  /** TMDB's list did not open: the Casa can drop a service, not gain one. */
  offline:
    'A lista de serviços do Brasil não abriu agora. Dá para tirar um serviço, mas não pôr.',
  none: 'A Casa ainda não tem nenhum serviço.',
  /** The folded section's line with none (#1239): what to do there. */
  pick: 'escolha os streamings da Casa',
  /** A Serviço of the Casa that TMDB's list does not give now. */
  unknownName: (id: number) => `Serviço ${id}`,
  /** The way to the Chegou page (#1176). */
  arrivals: 'Ver o que chegou nestes serviços',
  save: 'Salvar serviços',
  saving: 'Salvando…',
  attribution: WATCH.attribution,
} as const

const HOUSEHOLD_STATS = {
  title: 'Estatísticas da Casa',
  lead: 'Todas as Sessões desta Casa: o que pediram, o que viram e quem puxou a escolha. A Satisfação conta só as Sessões da Casa.',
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
// is a plain post to `/casas/<slug>/colecao`. Folded by default (#938), with how
// many films it has; it opens when its form came back.

/** One film: its title, how the Casa has it, and "Tirar". */
function FilmRow({
  household,
  film,
}: {
  household: string
  film: CollectionFilm
}) {
  const title = COLLECTION.titled(film.title, film.year)
  return (
    <li className="flex min-h-touch flex-wrap items-center justify-between gap-sm border-rule py-xs not-first:border-t">
      <span className="flex min-w-0 flex-1 basis-[200px] flex-wrap items-baseline gap-x-sm">
        <span className="font-display text-row-title">{title}</span>
        <span className="text-meta text-ink-2">
          {COLLECTION.formats[film.format]}
        </span>
      </span>
      <RemoveFold label={COLLECTION.remove} what={title}>
        <ValidatedForm
          submit={householdCollectionSubmit}
          values={{ acao: 'tirar', filme: film.film }}
          action={householdCollectionPath(household)}
          label={COLLECTION.removeLabel(film.title)}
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
                  label={COLLECTION.removeLabel(film.title)}
                  pending={COLLECTION.removing}
                />
              </Button>
            </>
          )}
        </ValidatedForm>
      </RemoveFold>
    </li>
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
      className="flex flex-col gap-lg border-t border-rule pt-lg"
    >
      {(busy) => (
        <>
          <TargetField name="filme" label={COLLECTION.film} scope="films" />
          {/* The format and the button on one row (#1461): they wrap
              only where the row is too narrow for both. */}
          <div className="flex flex-wrap items-end justify-between gap-md">
            <fieldset className="flex flex-col gap-sm">
              <legend className="mb-sm font-display text-field-label">
                {COLLECTION.format}
              </legend>
              <div className="flex flex-wrap gap-sm">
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
  films: readonly CollectionFilm[] | null
  /** What the last post of the section did. */
  notice?: CollectionNotice
  refusal?: CollectionRefusal
}) {
  return (
    <FoldSection
      id="colecao"
      title={COLLECTION.title}
      summary={films === null ? undefined : COLLECTION.count(films.length)}
    >
      <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
        {COLLECTION.lead}
      </p>
      {notice && <PlainNotice>{COLLECTION.notices[notice]}</PlainNotice>}
      {refusal && <Alert>{COLLECTION.refusals[refusal]}</Alert>}
      {films === null ? (
        <Alert>{COLLECTION.unavailable}</Alert>
      ) : (
        <>
          {films.length === 0 ? (
            <p className="text-meta text-ink-2">{COLLECTION.empty}</p>
          ) : (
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
    </FoldSection>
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
    <Panel id="padroes" title={copy.title} lead={copy.lead}>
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
    <p className="text-meta text-ink-2">{HISTORY.noSatisfaction}</p>
  ) : (
    <ul aria-label={HISTORY.satisfactionLabel} className="flex flex-col gap-xs">
      {satisfaction.map((m) => (
        <li key={m.person} className="text-body">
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
    <Panel id="ano-da-casa" title={HISTORY.title} lead={HISTORY.lead}>
      {history && (
        <HouseholdYears household={household} history={history} year={year} />
      )}
      {history === null ? (
        <Alert>{HISTORY.unavailable}</Alert>
      ) : year !== null && sessions.length === 0 ? (
        <p>Nenhuma Sessão saiu desta Casa em {year}.</p>
      ) : sessions.length === 0 ? (
        <div className="flex flex-col items-start gap-md">
          <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
            {HISTORY.none}
          </p>
          <AppLink
            href={`/sessoes/nova?${new URLSearchParams({ casa: household }).toString()}`}
            className={buttonClass({ variant: 'secondary' })}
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
          <li key={s.id} className="border-rule not-first:border-t">
            <AppLink
              href={sessionPath(s.id)}
              className="flex min-h-touch flex-col justify-center gap-0.5 py-sm text-ink no-underline hover:underline"
            >
              <span className="font-semibold">
                {s.open ? HISTORY.open : (s.film ?? HISTORY.nothingChosen)}
              </span>
              <Meta
                parts={[weekdayDate(s.date), ...s.reactions.map(reactionText)]}
              />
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
  films: HouseholdListSection['films']
}) {
  if (films.length === 0)
    return <p className="text-meta text-ink-2">{t.empty}</p>
  return (
    <ul className="flex flex-col">
      {films.map((film) => (
        <li
          key={film.film}
          className="flex min-h-touch flex-wrap items-center justify-between gap-sm border-rule py-xs not-first:border-t"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-display text-row-title">
              {film.title}
              <span className="font-body text-ink-2">{t.year(film.year)}</span>
            </span>
            <span className="text-meta text-ink-2">
              {t.added(film.addedByName, shortDate(film.addedOn))}
            </span>
          </span>
          <RemoveForm
            household={household}
            film={film.film}
            title={film.title}
          />
        </li>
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
      className="flex flex-col gap-lg border-t border-rule pt-lg"
    >
      {(busy) => (
        <>
          <TargetField
            name="filme"
            label={t.film}
            scope="films"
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

/** The section. `section` is null when the engine could not read the
 * list. */
function HouseholdListPanel({
  household,
  section,
  notice,
  describe,
}: {
  household: string
  section: HouseholdListSection | null
  notice?: HouseholdListNotice
  /** What the search says beside a film members saw (#1104). */
  describe?: Describe
}) {
  return (
    <Panel id="lista" title={t.title} lead={t.lead}>
      {notice &&
        (notice === 'falha' || notice === 'filme' ? (
          <Alert>{t.notices[notice]}</Alert>
        ) : (
          <PlainNotice>{t.notices[notice]}</PlainNotice>
        ))}
      {section === null ? (
        <Alert>{t.failedList}</Alert>
      ) : (
        <>
          <ListedFilms household={household} films={section.films} />
          <HouseholdListAddForm household={household} describe={describe} />
        </>
      )}
    </Panel>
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
// them. Folded by default (#938): a Casa sets them once, and its summary names
// the ones it has; it opens when its form came back.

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
  const name = service.name ?? SERVICES.unknownName(service.id)
  return (
    <li className="flex">
      <label className="flex min-h-touch w-full cursor-pointer items-center gap-sm rounded-card border-(length:--border-width-stroke) border-rule bg-surface px-sm py-xs has-checked:border-2 has-checked:border-ink has-checked:bg-surface-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink">
        <Checkbox
          name="servico"
          value={String(service.id)}
          checked={checked}
          onCheckedChange={onChange}
        />
        <ServiceLogo name={name} logo={service.logo} />
        <span className="min-w-0 font-display text-control text-ink">
          {name}
        </span>
      </label>
    </li>
  )
}

const GRID = 'grid grid-cols-1 gap-sm min-[420px]:grid-cols-2 sm:grid-cols-3'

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
    <div className="flex flex-col gap-sm border-t border-rule pt-lg">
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
        <p className="text-meta text-ink-2">{SERVICES.noMatch(query.trim())}</p>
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
    <div className="flex flex-wrap items-center gap-md">
      <Button type="submit" disabled={busy} variant="secondary">
        <BusyLabel
          busy={busy}
          label={SERVICES.save}
          pending={SERVICES.saving}
        />
      </Button>
      {listed && (
        <span className="text-source text-ink-2">{SERVICES.attribution}</span>
      )}
    </div>
  )
}

/** The fold's summary: the Casa's services, or what to do with none. */
const summaryOf = (services: HouseholdServices) =>
  services.chosen.length === 0
    ? SERVICES.pick
    : services.chosen
        .map((s) => s.name ?? SERVICES.unknownName(s.id))
        .join(', ')

type HouseholdServicesSectionProps = {
  /** The Casa's slug. */
  household: string
  services: HouseholdServices
  /** Open from the start (#1044): the default. */
  open?: boolean
}

function HouseholdServicesSection({
  household,
  services,
  open = true,
}: HouseholdServicesSectionProps) {
  const boxes = useRef<HTMLDivElement>(null)
  const { picked, toggle } = usePicked(services, boxes)
  const { offered, common, rest, unlisted } = serviceGroups(services)
  return (
    <FoldSection
      id="servicos"
      title={SERVICES.title}
      summary={summaryOf(services)}
      open={open}
    >
      <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
        {SERVICES.lead}
      </p>
      <ValidatedForm
        submit={householdActionSubmit}
        values={{ acao: 'servicos' }}
        action={householdActionPath(household)}
        label={SERVICES.title}
        className="flex flex-col gap-lg"
      >
        {(busy) => (
          <>
            {offered === null && (
              <p className="text-meta text-ink-2">
                {SERVICES.offline}
                {unlisted.length === 0 && ` ${SERVICES.none}`}
              </p>
            )}
            <div ref={boxes} className="flex flex-col gap-lg">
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
      {services.chosen.length > 0 && (
        <AppLink
          href={ARRIVALS_HREF}
          className="flex min-h-touch items-center self-start text-meta text-ink underline underline-offset-3"
        >
          {SERVICES.arrivals}
        </AppLink>
      )}
    </FoldSection>
  )
}

function HouseholdDebridFields({
  busy,
  initial,
}: {
  busy: boolean
  initial: DebridService
}) {
  const copy = HOUSEHOLDS.page
  // The link to the key page follows the service picked (#2131).
  const [service, setService] = useState(initial)
  return (
    <DebridFields
      select={(title, options) => (
        <Select
          label={title}
          name="servico-debrid"
          required
          defaultValue={initial}
          onChange={(event) =>
            setService(event.currentTarget.value as DebridService)
          }
          options={options.map(([value, label]) => ({ value, label }))}
        />
      )}
      secret={(title, limit, hint) => (
        <>
          <ServiceSiteLink site={SERVICE_SITES.debrid(service)} />
          <SecretField
            label={title}
            busy={busy}
            name="chave"
            maxLength={limit}
            placeholder={hint}
          />
        </>
      )}
      submit={(title) => (
        <Submit disabled={busy}>{busy ? copy.debridSaving : title}</Submit>
      )}
    />
  )
}

async function verifyDebrid(household: string, enabled: boolean) {
  const response = await fetch('/api/tv/verificar', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ household, enabled: enabled }),
  })
  if (!response.ok) throw new Error('Verification failed')
  const { status } = (await response.json()) as { status: string }
  const messages: Record<string, string> = {
    valid:
      'Chave válida. Conta Premium confirmada. Real-Debrid ativo nas fontes.',
    invalid_key: 'O Real-Debrid recusou a chave. Salve uma chave válida.',
    not_premium: 'A chave é válida, mas a conta não tem Premium ativo.',
    provider_denied: 'O Real-Debrid bloqueou o acesso desta rede ou conta.',
    disabled: enabled
      ? 'O servidor está usando um catálogo fixo.'
      : 'Real-Debrid desativado. A Casa recebe as fontes por torrent.',
  }
  return { status, messages }
}
/** What a verified key lets the Casa's devices do. */
const DebridNotice = () => (
  <p className="text-meta text-ink-2">
    Ao assistir ou baixar, os aparelhos desta Casa poderão adicionar arquivos à
    sua conta e consumir sua cota. Use apenas conteúdo autorizado. A chave não é
    enviada aos add-ons de torrent.
  </p>
)

// The Casa's debrid service and key (#1812): the key is write-only, so the
// page only says which service and since when.
function RealDebrid({
  household,
  enabled,
}: {
  household: string
  enabled: boolean
}) {
  const [activation, setActive] = useState<boolean>()
  const active = activation ?? enabled
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  function verify(turnOn: boolean) {
    setBusy(true)
    return checkKey(turnOn).finally(() => setBusy(false))
  }
  async function checkKey(turnOn: boolean) {
    try {
      const { status, messages } = await verifyDebrid(household, turnOn)
      if (status === 'valid' || status === 'disabled')
        setActive(status === 'valid')
      setMessage(
        messages[status] ?? 'Não foi possível consultar o Real-Debrid agora.',
      )
    } catch {
      setMessage(
        'Não foi possível verificar a chave. Atualize a página e tente novamente.',
      )
    }
  }
  return (
    <div className="flex flex-col items-start gap-sm">
      <p role="status">
        {busy
          ? 'Consultando o Real-Debrid…'
          : message ||
            (active
              ? 'Real-Debrid ativo para esta chave.'
              : 'Chave salva. Falta verificar e ativar a reprodução.')}
      </p>
      <DebridNotice />
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => void verify(true)}
      >
        {active ? 'Verificar chave' : 'Verificar chave e ativar o Real-Debrid'}
      </Button>
      {active && (
        <Button
          variant="quiet"
          disabled={busy}
          onClick={() => void verify(false)}
        >
          Desativar o Real-Debrid
        </Button>
      )}
    </div>
  )
}

/** The Casa's debrid service, when it was saved, and how it answers now
 * (#2134). */
function DebridConfigured({
  household,
  debrid,
}: {
  household: string
  debrid: NonNullable<HouseholdPage['debrid']>
}) {
  const copy = HOUSEHOLDS.page
  return (
    <>
      <p className="text-meta text-ink-2">
        {copy.debridConfigured(
          copy.debridServices[debrid.service],
          shortDate(debrid.configuredOn),
        )}
      </p>
      <ServiceStatusBadge
        household={household}
        service="debrid"
        copy={DEBRID_STATUS}
      />
    </>
  )
}

function HouseholdDebridSection({
  household,
  debrid,
}: {
  household: string
  debrid: HouseholdPage['debrid']
}) {
  const copy = HOUSEHOLDS.page
  return (
    <Panel id="debrid" title={copy.debrid} lead={copy.debridLead}>
      <div className="flex flex-col gap-md">
        {debrid !== null && (
          <DebridConfigured household={household} debrid={debrid} />
        )}
        {debrid?.service === 'real-debrid' && (
          <RealDebrid
            key={household + debrid.configuredOn + String(debrid.torrentio)}
            household={household}
            enabled={!!debrid.torrentio}
          />
        )}
        <ActionForm
          slug={household}
          action="debrid"
          label={copy.debrid}
          className="flex flex-col gap-md"
          values={{ 'servico-debrid': debrid?.service ?? 'real-debrid' }}
        >
          {(busy) => (
            <HouseholdDebridFields
              busy={busy}
              initial={debrid?.service ?? 'real-debrid'}
            />
          )}
        </ActionForm>
        {debrid !== null && (
          <ActionForm
            slug={household}
            action="debrid-remover"
            label={copy.debridRemove}
          >
            {(busy) => (
              <Submit disabled={busy}>
                {busy ? copy.debridRemoving : copy.debridRemove}
              </Submit>
            )}
          </ActionForm>
        )}
      </div>
    </Panel>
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
    <div className="flex flex-col gap-sm rounded-md border border-line bg-raised p-4">
      <ShowListSection
        shows={shows}
        target={householdTarget(shows.household)}
        finished
        {...(done && { done })}
      />
      <p className="text-meta text-ink-2">{SHOW_PROGRESS.together}</p>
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
      <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
        {HOUSEHOLD_STATS.lead}
      </p>
      {stats === null ? (
        <Alert>{HOUSEHOLD_STATS.unavailable}</Alert>
      ) : (
        <GroupStatsSections
          stats={stats.stats}
          covers={stats.covers}
          members={membersOf(stats.people)}
          names={stats.names}
        />
      )}
    </FoldSection>
  )
}

// A Casa's page (#487, `/casas/<slug>`): its name, who is in it, and, at the
// bottom, renaming and deleting it. The page is the anchor the next tickets
// add sections to, each a section component of its own placed between the
// members and the bottom folds (see `HouseholdScreen`): Padrões (#489),
// Serviços (#494), Coleção (#656), Lista da Casa (#502), Continuar
// assistindo (#526), Sessões (#492) and Estatísticas (#626). Serviços,
// Coleção and Estatísticas fold (#938), but start open (#1044): folded,
// each was a hidden third tap. Acesso compartilhado, DeepL and OpenSubtitles
// are set once, so they start folded (#2836, `QuietSection`). Renomear and
// Excluir are in the head's ⋯: Excluir's fold is its confirmation.

const page = HOUSEHOLDS.page

/** A form of the page, with its `acao`: `children` see whether it posts. */
function ActionForm({
  values,
  slug,
  action,
  label,
  className,
  children,
}: {
  values?: Record<string, string | undefined>
  slug: string
  action: 'renomear' | 'por' | 'tirar' | 'excluir' | 'debrid' | 'debrid-remover'
  label: string
  className?: string
  children: (busy: boolean) => ReactNode
}) {
  return (
    <ValidatedForm
      submit={householdActionSubmit}
      values={{ ...values, acao: action }}
      action={householdActionPath(slug)}
      label={label}
      className={className}
    >
      {(busy) => <>{children(busy)}</>}
    </ValidatedForm>
  )
}

/** A part of the page she sets once and seldom opens again (#2836), folded
 * under its title and a line of what it holds. A link to it, or to one of
 * its `anchors`, opens it, and so do the answer of its own form and a
 * service that refuses what is saved in it. */
function QuietSection({
  id,
  anchors = [],
  answered,
  refused = false,
  children,
  ...head
}: {
  id: string
  title: string
  summary?: string
  /** Other addresses that live inside it. */
  anchors?: readonly string[]
  /** What the page's last form heard back. */
  answered: string | undefined
  /** The service refused the saved key or login: known only once the live
   * status answers, after the page. */
  refused?: boolean
  children: ReactNode
}) {
  const [open] = useState(() => answered?.includes(id) === true)
  const hash = useLocation({ select: (location) => location.hash })
  const linked = hash === id || anchors.includes(hash)
  useEffect(() => {
    if (!linked) return
    const target = document.getElementById(hash)
    const fold = document.getElementById(id)?.querySelector('details')
    if (!target || !fold || fold.open) return
    fold.open = true
    target.scrollIntoView()
  }, [linked, hash, id])
  useEffect(() => {
    const fold = document.getElementById(id)?.querySelector('details')
    if (refused && fold) fold.open = true
  }, [refused, id])
  return (
    <FoldSection id={id} open={open} {...head}>
      {children}
    </FoldSection>
  )
}

/** The initial her avatar shows. */
const initialOf = (name: string) => name.trim().charAt(0).toUpperCase()

type MemberRowProps = {
  slug: string
  member: HouseholdPerson
  color: number
  self: boolean
  last: boolean
}

/** A member: her avatar and name, DONO when she is one, and "Tirar", but
 * for the last Dono, who stays (the engine refuses it too). Herself:
 * "Sair da Casa", which says what it does and asks first (#1044). */
function MemberRow({ slug, member, color, self, last }: MemberRowProps) {
  return (
    <li className="flex min-h-touch flex-wrap items-center justify-between gap-sm border-rule py-xs not-first:border-t">
      <span className="flex min-w-0 flex-wrap items-center gap-sm">
        <Avatar
          person={{ color, initial: initialOf(member.name), name: member.name }}
        />
        <span className="font-display text-row-title">{member.name}</span>
        {member.owner && <OwnerTag />}
        {(self || last) && (
          <span className="text-meta text-ink-2">
            {[self ? page.you : null, last ? page.lastOwner : null]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </span>
      {!last && self && <LeaveRow slug={slug} member={member} />}
      {!last && !self && (
        <RemoveFold label={page.remove} what={member.name}>
          <ActionForm
            values={{ pessoa: member.person }}
            slug={slug}
            action="tirar"
            label={page.removeLabel(member.name)}
          >
            {(busy) => (
              <>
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
          </ActionForm>
        </RemoveFold>
      )}
    </li>
  )
}

/** Leaving the Casa: a fold that says what leaving does, with the
 * button that leaves in it. */
function LeaveRow({ slug, member }: { slug: string; member: HouseholdPerson }) {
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
      <ActionForm
        values={{ pessoa: member.person }}
        slug={slug}
        action="tirar"
        label={page.leave}
        className="flex flex-col items-start gap-sm pt-sm"
      >
        {(busy) => (
          <>
            <p className="text-meta text-pretty text-ink-2">{page.leaveLead}</p>

            <Button type="submit" disabled={busy} variant="danger">
              <BusyLabel
                busy={busy}
                label={page.leaveConfirm}
                pending={page.removing}
              />
            </Button>
          </>
        )}
      </ActionForm>
    </details>
  )
}

type MembersProps = {
  household: HouseholdPage
  self: string
}

/** Who is in the Casa, and the form that puts one more in. */
function Members({ household, self }: MembersProps) {
  const colors = personColors(household.members.map((m) => m.person))
  return (
    <Panel
      id="membros"
      title={page.members}
      lead="Estas pessoas aparecem nos aparelhos da Casa. Tirar alguém daqui mantém o perfil e o histórico."
    >
      <ul className="flex flex-col">
        <MemberList
          members={household.members}
          row={(member, last) => (
            <MemberRow
              key={member.person}
              slug={household.household}
              member={member}
              color={colors.get(member.person) ?? 1}
              self={member.person === self}
              last={last}
            />
          )}
        />
      </ul>
      {household.others.length === 0 ? (
        <p className="text-meta text-ink-2">{page.everyone}</p>
      ) : (
        <AddMember household={household} />
      )}
    </Panel>
  )
}

/** "Pôr na Casa": whom, among the Pessoas not in it. */
function AddMember({ household }: { household: HouseholdPage }) {
  return (
    <ActionForm
      slug={household.household}
      action="por"
      label={page.add}
      className="flex flex-wrap items-end gap-md border-t border-rule pt-lg"
    >
      {(busy) => (
        <>
          <PickField
            label={page.addLabel}
            choose={page.choose}
            name="pessoa"
            className="min-w-0 flex-1"
            options={household.others.map((p) => ({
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
    </ActionForm>
  )
}

/** "Excluir a Casa", folded, with what it takes away. */
function DeleteRow({ household }: { household: HouseholdPage }) {
  return (
    <FoldRow id="excluir" name="casa-gerir" summary={page.delete}>
      <p className="max-w-[60ch] text-meta text-pretty text-ink-2">
        {page.deleteLead}
      </p>
      <ActionForm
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
      </ActionForm>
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
        <ActionForm
          slug={household.household}
          action="renomear"
          label={page.rename}
          className="flex flex-col gap-md"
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
        </ActionForm>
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
  /** The Coleção and what its forms heard back (#656). */
  collection?: Omit<
    ComponentProps<typeof HouseholdCollectionSection>,
    'household'
  >
  /** The Lista da Casa's section (#502), which its route reads apart. */
  list?: Omit<Parameters<typeof HouseholdListPanel>[0], 'household'>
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

/** The Casa's page. `household` is null when the engine cannot run on this
 * server; `self` is the logged-in Dono's Pessoa. */
export function HouseholdScreen(props: HouseholdScreenProps) {
  const { household, refusal } = props
  return (
    <Screen
      title={household === null ? HOUSEHOLDS.title : household.name}
      lead={
        household === null
          ? undefined
          : page.meta(
              household.members.length,
              household.createdBy,
              shortDate(household.createdOn),
            )
      }
      back={{ href: '/casas', label: page.back }}
      actions={
        household === null ? undefined : (
          <Manage household={household} refusal={refusal} />
        )
      }
    >
      {household === null ? (
        <Alert>{HOUSEHOLDS.unavailable}</Alert>
      ) : (
        <HouseholdSections {...props} household={household} />
      )}
    </Screen>
  )
}

/** The Acesso compartilhado, folded, with whether it is on (#2135), and
 * the way to connect a TV, which had a panel of its own (#2836). */
function SharedAccess({
  household,
  answered,
}: {
  household: HouseholdPage
  answered: string | undefined
}) {
  const { access, tvs } = household
  return (
    <QuietSection
      id="acesso"
      title="Acesso compartilhado"
      summary={access.opened ? page.access(access.status) : undefined}
      anchors={TV_ANCHOR}
      answered={answered}
    >
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        Para escolher um perfil e ver as Prateleiras, use um identificador de 4
        a 48 letras sem acentos, números ou hífens e uma senha de pelo menos 4
        caracteres. Salvar encerra os acessos compartilhados anteriores.
      </p>
      <HouseholdAccessForm household={household.household} />
      <AppLink
        // With no TV there is no Finder TV panel: its address is here.
        id={tvs?.length === 0 ? 'tvs' : undefined}
        href="/tv"
        className={buttonClass({
          variant: 'quiet',
          className: 'self-start px-0',
        })}
      >
        Conectar uma TV
      </AppLink>
    </QuietSection>
  )
}

const TV_ANCHOR = ['tvs']

/** The two sources of subtitles a Casa may set up, folded. */
function SubtitleServices({
  household: { household, deepl, openSubtitles },
  answered,
}: {
  household: HouseholdPage
  answered: string | undefined
}) {
  const { data: status } = useServiceStatus(
    household,
    deepl !== null || openSubtitles !== null,
  )
  return (
    <>
      <QuietSection
        id="deepl"
        title={page.deepl}
        summary={
          deepl === null
            ? 'Sem chave do DeepL'
            : page.deeplConfigured(shortDate(deepl.configuredOn))
        }
        answered={answered}
        refused={status?.deepl?.state === 'refused'}
      >
        <HouseholdDeeplSection household={household} deepl={deepl} />
      </QuietSection>
      <QuietSection
        id="opensubtitles"
        title={OPEN_SUBTITLES.title}
        summary={
          openSubtitles === null
            ? 'Sem conta ligada'
            : OPEN_SUBTITLES.linked(
                openSubtitles.username,
                shortDate(openSubtitles.configuredOn),
              )
        }
        answered={answered}
        refused={status?.opensubtitles?.state === 'refused'}
      >
        <HouseholdOpenSubtitlesSection
          household={household}
          account={openSubtitles}
        />
      </QuietSection>
    </>
  )
}

function HouseholdAdministration({
  household,
  self,
  approval,
  defaults,
  answered,
}: Pick<HouseholdScreenProps, 'self' | 'approval' | 'defaults'> & {
  household: HouseholdPage
  answered: string | undefined
}) {
  return (
    <>
      <Members household={household} self={self} />
      <SharedAccess household={household} answered={answered} />
      <HouseholdTvs household={household} self={self} approval={approval} />
      {defaults && (
        <HouseholdDefaultsSection
          slug={household.household}
          defaults={household.defaults}
          hasServices={household.services.chosen.length > 0}
          {...defaults}
        />
      )}
      <HouseholdServicesSection
        household={household.household}
        services={household.services}
      />
      <HouseholdDebridSection
        household={household.household}
        debrid={household.debrid}
      />
      <SubtitleServices household={household} answered={answered} />
    </>
  )
}

function HouseholdSections({
  household,
  self,
  notice,
  refusal,
  approval,
  defaults,
  collection,
  list,
  stats,
  year,
  shows,
}: HouseholdScreenProps & { household: HouseholdPage }) {
  return (
    <>
      <HouseholdHead notice={notice} refusal={refusal} />
      <HouseholdAdministration
        household={household}
        self={self}
        approval={approval}
        defaults={defaults}
        answered={refusal ?? notice}
      />
      {collection && (
        <HouseholdCollectionSection
          household={household.household}
          {...collection}
        />
      )}
      {list && <HouseholdListPanel household={household.household} {...list} />}
      {shows && <HouseholdShows {...shows} />}
      <HouseholdHistorySection
        household={household.household}
        history={household.history}
        year={year ?? null}
      />
      {stats !== undefined && (
        <HouseholdStatsSection stats={stats} year={year} />
      )}
    </>
  )
}

// The Casas (#487): the list of the Dono's (`/casas`) and the new-Casa form (`/casas/nova`). A Casa's own page is
// `household.tsx`. Casas live under Você (#994), and the way back goes there.

/** A Casa on the list: a link to its page, with who is in it. */
function HouseholdRow({ entry }: { entry: HouseholdEntry }) {
  return (
    <li>
      <AppLink
        href={householdPath(entry.household)}
        className="flex min-h-[52px] items-stretch overflow-hidden rounded-nav-row border border-rule bg-surface text-ink no-underline hover:bg-surface-2"
      >
        <span className="flex min-w-0 flex-1 flex-col justify-center gap-2xs py-sm pl-xl">
          <span className="font-display text-row-title">{entry.name}</span>
          <span className="text-meta text-ink-2">
            {HOUSEHOLDS.members(entry.members.map((m) => m.name))}
          </span>
        </span>
        <span className="flex items-center px-xl">
          <RowArrow />
        </span>
      </AppLink>
    </li>
  )
}

/** `/casas`: the Casas the Dono is in, each a link to its page, and "Nova
 * Casa", the screen's orange. `households` is null when the engine cannot
 * run on this server. */
export function HouseholdList({
  households,
  deleted = false,
  gone = false,
}: {
  households: HouseholdEntry[] | null
  /** A Casa was just deleted. */
  deleted?: boolean
  /** The Casa a form was about is gone, or she is no longer in it. */
  gone?: boolean
}) {
  return (
    <Screen title={HOUSEHOLDS.title} lead={HOUSEHOLDS.lead} back={YOU_BACK}>
      {deleted && <PlainNotice>{HOUSEHOLDS.deleted}</PlainNotice>}
      {gone && <Alert>{HOUSEHOLDS.gone}</Alert>}
      {households === null ? (
        <Alert>{HOUSEHOLDS.unavailable}</Alert>
      ) : (
        <>
          {households.length === 0 ? (
            <p className="text-ink-2">{HOUSEHOLDS.empty}</p>
          ) : (
            <ul className="flex flex-col gap-xs" aria-label={HOUSEHOLDS.title}>
              {households.map((entry) => (
                <HouseholdRow key={entry.household} entry={entry} />
              ))}
            </ul>
          )}
          <AppLink
            href={NEW_HOUSEHOLD_PATH}
            className={buttonClass({ className: 'self-start' })}
          >
            {HOUSEHOLDS.create}
          </AppLink>
        </>
      )}
    </Screen>
  )
}

/** A Pessoa to check, in a 24px box (#970), on a 44px row that is all
 * its target. */
function PersonBox({ person }: { person: HouseholdPerson }) {
  return (
    <label className="flex min-h-touch cursor-pointer items-center gap-md">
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
        <p className="text-meta text-ink-2">{copy.nobody}</p>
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
          className="flex flex-col gap-xl"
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
    <details
      id="salvar-programa"
      open={saved || refused !== undefined}
      className="scroll-mt-2xl open:basis-full"
    >
      <summary
        className={formButtonClass({
          variant: 'option',
          className:
            'w-fit list-none gap-sm [&::-webkit-details-marker]:hidden',
        })}
      >
        <InlineIcon
          name="chevron"
          className="size-4 shrink-0 transition-[rotate] motion-reduce:transition-none [details[open]>summary>&]:rotate-180"
        />
        {save.summary}
      </summary>
      <div className="mt-sm flex flex-col gap-md rounded-field border border-rule p-xl">
        {saved && <ProgramsPlainNotice>{save.saved}</ProgramsPlainNotice>}
        <p className="text-meta text-ink-2">{save.lead}</p>
        <ActionTextField
          name="programa-nome"
          label={save.name}
          hint={save.nameHint}
          refusal={refused && PROGRAMS.refusals[refused]}
        />
        <Submit name="salvar-programa" value="sim" disabled={busy}>
          {save.submit}
        </Submit>
      </div>
    </details>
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

/** "Editar": the name and what the Programa marks, the fields of a Casa's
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
    // A plain button that opens the form under it (#1364): drawn as a
    // field with a chevron, it read as a select.
    <details>
      <summary
        className={buttonClass({
          variant: 'secondary',
          className: 'w-fit list-none [&::-webkit-details-marker]:hidden',
        })}
      >
        {list.edit}
      </summary>
      <div className="mt-sm rounded-field border border-rule p-xl">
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
      </div>
    </details>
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
      className="flex flex-col gap-sm"
    >
      {(busy) => (
        <>
          <p className="text-meta text-ink-2">{list.restoreLead}</p>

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

/** Meu gosto's "Programas": the ones she sees, the app's and hers, each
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
    <Panel id="programas" title={list.title} lead={list.lead}>
      <Answer answer={answer} />
      <Items empty={list.empty}>
        {programs.map((program, index) => (
          <Item
            key={program.name}
            actions={removable(program) && <Remove name={program.name} />}
          >
            <span className="font-semibold">{program.name}</span>
            <Meta
              parts={[
                ownerOf(program),
                presetSummary(program.fields, choices.sliders),
              ]}
            />
            <Edit
              id={`programa-${index}`}
              program={program}
              choices={choices}
            />
          </Item>
        ))}
      </Items>
      {changed && <Restore />}
    </Panel>
  )
}

function remoteButton(title: string, run: () => void, key = title) {
  return (
    <Button key={key} variant="secondary" onClick={run}>
      {title}
    </Button>
  )
}

const approvalButton = (title: string) => (
  <Button type="submit" variant="secondary">
    {title}
  </Button>
)

/** Whose approvals the page gives: a member without a Conta of a Dono's,
 * whose keeper confirms only the PIN. */
const kept = (household: HouseholdPage, self: string) =>
  household.members.filter((member) => !member.owner && member.person !== self)

/** Why the approval a QR asked for has no form here (#3039). */
function approvalProblem(
  household: HouseholdPage,
  self: string,
  { device, person }: ApprovalRequest,
) {
  if (!household.tvs) return undefined
  if (!household.tvs.some(({ id }) => id === device))
    return 'O aparelho deste QR não está nesta Casa. Peça outro QR no aparelho.'
  return person === undefined ||
    person === self ||
    kept(household, self).some((member) => member.person === person)
    ? undefined
    : `Este QR pede a Conta de @${person}. Entre com ela para autorizar.`
}

function deviceApprovals(
  household: HouseholdPage,
  self: string,
  id: string,
  asked?: ApprovalRequest,
) {
  const mine = asked?.device === id ? asked : undefined
  const codeOf = (person?: string) =>
    mine?.person === person ? mine?.code : undefined
  const approval = {
    slug: household.household,
    holder: self,
    field: FIELD,
    submit: approvalButton,
  }
  return (
    <>
      <ApprovalForm {...approval} id={id} code={codeOf()} />
      <ApprovalForm {...approval} id={id} personal={self} code={codeOf(self)} />
      {kept(household, self).map((member) => (
        <ApprovalForm
          key={member.person}
          {...approval}
          id={id}
          personal={member.person}
          code={codeOf(member.person)}
          keeper
        />
      ))}
    </>
  )
}

/** The Casa's devices; nothing while it has none. */
function HouseholdTvs({
  household,
  self,
  approval,
}: {
  household: HouseholdPage
  self: string
  approval?: ApprovalRequest
}) {
  const slug = household.household
  const problem = approval && approvalProblem(household, self, approval)
  if (household.tvs?.length === 0)
    return problem ? <Alert>{problem}</Alert> : null
  return (
    <Panel id="tvs" title="Finder TV">
      {problem && <Alert>{problem}</Alert>}
      {household.tvs === null ? (
        <Alert>Não foi possível consultar as TVs desta Casa.</Alert>
      ) : (
        <DeviceList
          devices={household.tvs}
          row={({ id, pairedOn, target, name }, suffix, command) => (
            <div key={id} className="flex flex-col gap-sm">
              <ValidatedForm
                action="/tv"
                submit={tvSubmit}
                values={{ casa: household.household, tv: command.device }}
                className="flex flex-wrap items-center justify-between gap-md"
              >
                {(busy) => (
                  <>
                    <p>
                      {name ?? (target ? 'TV' : 'Aparelho')} · {suffix} ·
                      conectado em {shortDate(pairedOn)}
                    </p>
                    <Button type="submit" variant="secondary" disabled={busy}>
                      {target ? 'Desconectar TV' : 'Desconectar aparelho'}
                    </Button>
                    {target && (
                      <BrowserCasting
                        household={slug}
                        person={self}
                        viewer={
                          household.members.find(
                            (member) => member.person === self,
                          )?.name ?? self
                        }
                        id={id}
                        field={FIELD}
                        button={remoteButton}
                      />
                    )}
                  </>
                )}
              </ValidatedForm>
              {deviceApprovals(household, self, id, approval)}
            </div>
          )}
        />
      )}
    </Panel>
  )
}

const pairingErrors = {
  codigo: 'O código não vale mais. Confira o código na TV ou peça outro.',
  casa: 'Não foi possível conectar a TV a essa Casa. Confira se você ainda faz parte dela.',
  limite: 'Muitas tentativas. Tente de novo em um minuto.',
}

export function TvPairingScreen({
  phone = false,
  households,
  code,
  error,
}: {
  households: HouseholdEntry[] | null
  code: string
  phone?: boolean
  error: keyof typeof pairingErrors | undefined
}) {
  return (
    <Screen
      title={phone ? 'Conectar este celular' : 'Conectar o Finder TV'}
      lead={
        code
          ? phone
            ? 'Se foi você quem abriu esta página pelo app Finder, escolha a Casa de quem vai assistir.'
            : 'Se você leu este QR na sua TV, escolha a Casa de quem vai assistir.'
          : phone
            ? 'Digite o código do app Finder (toque em “Mostrar o código”) e escolha a Casa de quem vai assistir.'
            : 'Digite o código da TV (escolha nela “Não consigo ler o QR”) e escolha a Casa de quem vai assistir.'
      }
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
        <TvPairingForm phone={phone} households={households} code={code} />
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
}: {
  phone: boolean
  households: HouseholdEntry[]
  code: string
}) {
  const field = useId()
  return (
    <ValidatedForm
      action="/tv"
      submit={tvSubmit}
      className="flex w-full max-w-[60ch] flex-col gap-lg"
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
          <HouseholdPicker households={households} />
          {!phone && (
            <label className="flex min-h-touch cursor-pointer items-center gap-md">
              <Checkbox name="receptor" value="sim" defaultChecked />
              É uma Android TV ou Fire TV Stick e pode receber comandos após
              confirmação na tela.
            </label>
          )}
          <p className="text-body-m text-fg-2">
            Quem usar {phone ? 'este celular' : 'esta TV'} poderá ver as
            sugestões de cada pessoa da Casa e registrar filmes e notas em nome
            dela. Você pode desconectar {phone ? 'o celular' : 'a TV'} na página
            da Casa.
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
