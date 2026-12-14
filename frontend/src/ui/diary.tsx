import { AppLink } from '#/ui/app-link'
import type { CurrentRating, FilmCard } from '@filmes/engine'
import type { DiaryNotice, DiaryRefusal } from '#/content/diary-form'
import { DIARY_PATH, MY_TASTE } from '#/content/paths'
import type { SearchAnswer } from '#/platform/catalog-search'
import { DIARY } from './diary.copy'
import { DiaryEntryForm } from './diary-entry-form'
import { DiaryList, type DiaryListEntry } from './diary-list'
import type { MorePages } from './kit/more-button'
import { Screen } from './ds/screen'
import { YOU_BACK } from './tab-landings.copy'
import { Notice } from './ds/notice'
import { Alert, Section } from './person-parts'
import { CatalogSearch } from './film-lookup'

/** What the page lists: her entries on the pages read so far (#895). */
export type DiaryPage = {
  /** Her slug, for the public page of each entry (#602). */
  readonly handle?: string
  /** Her entries on every page. */
  readonly total: number
  readonly entries: readonly DiaryListEntry[]
}

/** The address that picks a film of the search: its form, with the search
 * kept. */
const pickIn = (search: SearchAnswer | null) => (id: string) => {
  const params = new URLSearchParams({ filme: id })
  if (search) params.set('buscar', search.query)
  return `${DIARY_PATH}?${params.toString()}#registrar`
}

const filmTitle = (film: FilmCard) => {
  const { title } = film
  return film.year === null ? title : `${title} (${film.year})`
}

type DiaryScreenProps = {
  diary: DiaryPage | null
  search: SearchAnswer | null
  /** The film she picked to register, when the Catálogo has it. */
  picked: FilmCard | null
  /** Her Nota of the picked film, with its Fonte (#923). */
  current?: CurrentRating | null
  editing?: string
  notice?: DiaryNotice
  refusal?: DiaryRefusal
  /** The next page of her entries (#895); none, the list holds what it
   * has. */
  more?: MorePages
  /** Opens an entry's form without leaving the page. */
  onEdit?: (id: string) => void
}

/** Her Diário (`DIARY_PATH`, #593): what the last post did, the search
 * that picks the film to register (or the form of the one she picked),
 * then her entries. `diary` is null when the engine cannot run here. */
export function DiaryScreen({
  diary,
  search,
  picked,
  current,
  editing,
  notice,
  refusal,
  more,
  onEdit,
}: DiaryScreenProps) {
  return (
    <Screen title={DIARY.title} lead={DIARY.lead} back={YOU_BACK}>
      {notice && <Notice tone="ok">{DIARY.notices[notice]}</Notice>}
      {refusal && <Alert>{DIARY.refusals[refusal]}</Alert>}
      {diary === null ? (
        <Alert>{DIARY.unavailable}</Alert>
      ) : (
        <>
          {picked ? (
            <Register film={picked} current={current} />
          ) : (
            <CatalogSearch
              action={DIARY_PATH}
              scope="films"
              answer={search}
              pick={pickIn(search)}
              pickAs={{ text: DIARY.pick, label: DIARY.pickLabel }}
              lead={DIARY.searchLead}
            />
          )}
          <Section
            id="entradas"
            title={DIARY.listTitle}
            lead={diary.total > 0 ? DIARY.count(diary.total) : undefined}
          >
            <p className="text-meta text-ink-2">
              {DIARY.imported.before}
              <AppLink href={MY_TASTE} className="underline underline-offset-3">
                {DIARY.imported.link}
              </AppLink>
              {DIARY.imported.after}
            </p>
            <DiaryList
              entries={diary.entries}
              total={diary.total}
              editing={editing}
              handle={diary.handle}
              more={more}
              onEdit={onEdit}
            />
          </Section>
        </>
      )}
    </Screen>
  )
}

/** The form of the film she picked, and the way back to the search. */
function Register({
  film,
  current,
}: {
  film: FilmCard
  current?: CurrentRating | null
}) {
  const title = filmTitle(film)
  return (
    <div id="registrar" className="scroll-mt-2xl">
      <Section
        id="registrar-titulo"
        title={DIARY.register(title)}
        lead={DIARY.registerLead}
      >
        <DiaryEntryForm film={{ id: film.id, title }} current={current} />
        <AppLink
          href={DIARY_PATH}
          className="inline-flex min-h-11 items-center self-start text-link text-ink-2 underline underline-offset-3"
        >
          {DIARY.otherFilm}
        </AppLink>
      </Section>
    </div>
  )
}
