import { diarySubmit } from '#/content/social-mutations'
import { useId, type ReactNode, type MouseEvent } from 'react'
import type {
  CurrentRating,
  DiaryEntryJson,
  PublicCommentJson,
  FilmCard,
} from '@filmes/engine'
import {
  brDay,
  diaryHref,
  type DiaryNotice,
  type DiaryRefusal,
} from '#/content/diary-form'
import { DIARY_SEND_PATH, DIARY_PATH, MY_TASTE } from '#/content/paths'
import { DIARY, REACTIONS } from './diary-text'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { Option } from './ds/option'
import { ValidatedForm } from './post-form'
import { RatingScale } from './rating-scale'
import { AppLink, Button } from './ds/button'
import { BusyLabel } from './ds/busy-label'
import { shortDate } from './dates'
import { PROFILE } from './social-labels'
import { SpoilerFold } from './spoiler-fold'
import { diaryEntryPath, type ReactionAnswer } from '#/content/reaction-form'
import type { ReactionsData } from '#/platform/reactions'
import { Notice } from './ds/notice'
import { SkeletonText } from './ds/skeleton'
import { Reactions } from './reactions'
import { SocialPage } from './social-page'
import { filmPath } from '#/content/releases-address'
import { Poster } from './ds/poster'
import { MENU_ROW } from './ds/menu-row'
import type { MorePages } from './more-button'
import { PagedList } from './paged-list'
import { ITEM_ROW, ItemBody, Meta, Alert, Section } from './person-parts'
import { RowMenu } from './ds/row-menu'
import type { SearchAnswer } from '#/platform/catalog-search'
import { Screen } from './ds/screen'
import { YOU_BACK } from './navigation'
import { CatalogSearch } from './film-lookup'

// The form of one Diário entry (#593): a new one for the film she picked,
// or an edit of hers. The day she watched it, as dd/mm/aaaa (empty is
// today on a new one), or "Não lembro"; the Nota of 1 to 10 or none, which
// on a new entry starts from the Nota she has of the film and says where
// it came from, so the entry never contradicts it unseen (#923); whether she had seen it
// before, the Resenha with its Spoiler mark, and who sees it. It posts to
// `DIARY_SEND_PATH`, which goes back to the page with what it did. An edit
// carries its removal too, folded: opening the fold is the confirm.

/** What an edit starts from: the entry as the engine gives it. */
type DiaryEntryValues = {
  readonly id: string
  readonly title: string
  readonly watched: string | null
  readonly rating: number | null
  readonly rewatched: boolean
  readonly writeup: string | null
  readonly spoiler: boolean
  readonly visibility: 'public' | 'private'
}

const control = `${FIELD} w-full`

function DiaryEntryForm({
  film,
  current,
  entry,
  page = 1,
  cancelTo,
}: {
  /** The film of a new entry. */
  film?: { readonly id: string; readonly title: string }
  /** Her Nota of the film of a new entry, and its Fonte (#923). */
  current?: CurrentRating | null
  /** The entry an edit changes. */
  entry?: DiaryEntryValues
  /** The page of her Diário the edit comes back to. */
  page?: number
  /** Where Cancelar goes, on an edit. */
  cancelTo?: string
}) {
  const ids = useId()
  const editing = entry !== undefined
  const title = entry?.title ?? film?.title ?? ''
  const submit = editing
    ? { idle: DIARY.saveEdit, busy: DIARY.savingEdit }
    : { idle: DIARY.save, busy: DIARY.saving }
  return (
    <div className="flex flex-col gap-xl">
      <ValidatedForm
        submit={diarySubmit}
        values={{
          ...(editing
            ? { acao: 'editar', id: entry.id }
            : { acao: 'registrar', filme: film?.id }),
          pagina: page > 1 ? page : undefined,
        }}
        action={DIARY_SEND_PATH}
        label={editing ? DIARY.editing(title) : DIARY.register(title)}
        className="flex flex-col gap-xl"
      >
        {(busy) => (
          <>
            <div className="flex flex-wrap items-end gap-sm">
              <div className="min-w-0 flex-1 basis-[200px]">
                <FieldLabel
                  label={DIARY.watched}
                  hint={editing ? DIARY.watchedKeepHint : DIARY.watchedHint}
                >
                  <input
                    type="text"
                    name="data"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={DIARY.watchedFormat}
                    pattern="\d{1,2}/\d{1,2}/\d{4}"
                    defaultValue={entry?.watched ? brDay(entry.watched) : ''}
                    className={control}
                  />
                </FieldLabel>
              </div>
              <Option
                name="nao-lembro"
                defaultChecked={entry?.watched === null}
              >
                {DIARY.forgot}
              </Option>
            </div>
            <RatingScale
              name="nota"
              formValue={(n) => `${n}/10`}
              defaultValue={entry ? entry.rating : (current?.rating ?? null)}
              none={DIARY.noRating}
              hint={
                !editing && current
                  ? DIARY.currentRating(current.rating, current.source)
                  : undefined
              }
            />
            {/* Every toggle of the form is the same pill (#1239), as wide
                as its words, not the column (#1282). */}
            <div className="self-start">
              <Option name="revisao" defaultChecked={entry?.rewatched}>
                {DIARY.rewatched}
              </Option>
            </div>
            <FieldLabel label={DIARY.writeup} hint={DIARY.writeupHint}>
              <textarea
                name="resenha"
                rows={5}
                maxLength={20_000}
                defaultValue={entry?.writeup ?? ''}
                className={control}
              />
            </FieldLabel>
            <div className="self-start">
              <Option name="spoiler" defaultChecked={entry?.spoiler}>
                {DIARY.spoiler}
              </Option>
            </div>
            <fieldset
              aria-labelledby={`${ids}-who`}
              className="flex flex-wrap gap-xs"
            >
              <legend
                id={`${ids}-who`}
                className="mb-xs font-display text-field-label"
              >
                {DIARY.visibility}
              </legend>
              <Option
                type="radio"
                name="visibilidade"
                value="publica"
                defaultChecked={entry?.visibility !== 'private'}
              >
                {DIARY.public}
              </Option>
              <Option
                type="radio"
                name="visibilidade"
                value="privada"
                defaultChecked={entry?.visibility === 'private'}
              >
                {DIARY.private}
              </Option>
            </fieldset>
            <div className="flex flex-wrap items-center gap-sm">
              <Button
                type="submit"
                // Saving is the form's one velvet, new entry or edit
                // (#1282, One Velvet Rule).
                variant="primary"
                disabled={busy}
              >
                <BusyLabel
                  busy={busy}
                  label={submit.idle}
                  pending={submit.busy}
                />
              </Button>
              {cancelTo && (
                <AppLink
                  href={cancelTo}
                  className="text-link text-ink-2 underline underline-offset-3"
                >
                  {DIARY.cancel}
                </AppLink>
              )}
            </div>
          </>
        )}
      </ValidatedForm>
      {editing && <RemoveEntry id={entry.id} page={page} />}
    </div>
  )
}

/** Apagar, folded: the fold says what goes with the entry, and its button
 * is the one that removes. No JavaScript needed. */
function RemoveEntry({ id, page }: { id: string; page: number }) {
  return (
    <details className="border-t border-rule pt-sm">
      <summary className="flex min-h-touch cursor-pointer list-none items-center text-link text-ink-2 underline underline-offset-3 [&::-webkit-details-marker]:hidden">
        {DIARY.remove}
      </summary>
      <ValidatedForm
        submit={diarySubmit}
        values={{ acao: 'apagar', id: id, pagina: page > 1 ? page : undefined }}
        action={DIARY_SEND_PATH}
        label={DIARY.remove}
        className="flex flex-col gap-sm pt-sm"
      >
        {(busy) => (
          <>
            <p className="text-meta text-ink-2">{DIARY.removeWarning}</p>
            <Button
              type="submit"
              variant="secondary"
              className="self-start"
              disabled={busy}
            >
              <BusyLabel
                busy={busy}
                label={DIARY.removeSure}
                pending={DIARY.removing}
              />
            </Button>
          </>
        )}
      </ValidatedForm>
    </details>
  )
}

// What an entry of the Diário says to whoever reads it (#594, #602; on the
// design system in #993): the day she watched it (or that she does not
// remember), her Nota, whether she saw it again, then her Resenha, a
// paragraph per blank line, folded when it has a Spoiler. The Perfil lists
// them; the entry's page has one. Her Nota is hers, not the app's: plain
// text, never the aisle light's amber.

export function DiaryEntryMeta({ entry }: { entry: DiaryEntryJson }) {
  const { diary } = PROFILE
  return (
    <p className="flex flex-wrap gap-x-3 font-ui text-caption text-fg-2 tabular-nums">
      <span>
        {entry.watched === null ? diary.forgotten : shortDate(entry.watched)}
      </span>
      {entry.rating !== null && (
        <span
          aria-label={diary.ratingLabel(entry.rating)}
          className="font-semibold text-fg"
        >
          {diary.rating(entry.rating)}
        </span>
      )}
      {entry.rewatched && <span>{diary.rewatched}</span>}
      {/* Only she reads a private entry, on her own Perfil too: it says so
          there, as her Diário does (#1044). */}
      {entry.visibility === 'private' && (
        <span className="rounded-xs bg-sunken px-1.5 font-semibold text-fg">
          {diary.onlyYou}
        </span>
      )}
    </p>
  )
}

/** The Resenha; with a Spoiler, folded behind its summary. */
export function DiaryEntryWriteup({ entry }: { entry: DiaryEntryJson }) {
  if (entry.writeup === null) return null
  if (!entry.spoiler) return <Writeup text={entry.writeup} />
  return (
    <SpoilerFold
      className="font-ui text-body-m"
      summaryClassName="flex min-h-11 items-center text-fg-2 underline underline-offset-3"
    >
      <Writeup text={entry.writeup} />
    </SpoilerFold>
  )
}

/** A paragraph per blank line. */
function Writeup({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 font-ui text-body-m text-pretty break-words whitespace-pre-line text-fg">
      {text.split(/\n\s*\n/).map((part, index) => (
        // The paragraphs never move: their place is their key.
        <p key={`${index}-${part.length}`}>{part}</p>
      ))}
    </div>
  )
}

// `/u/<handle>/diario/<id>` (#602, map #459; on the design system in
// #993): one entry of her Diário, open to whoever sees her Perfil. The way
// back to her Perfil ("Diário de Ana"), the film (its poster and title
// open its page for whoever is logged in, #1039), the day, the Nota and
// the Resenha (a Spoiler folded), then its Curtidas and comments. Her own
// private entry shows to her alone, with nothing to heart or comment; an
// Oculto one, to her and the admins with the notice.

export function DiaryEntryScreen({
  author,
  entry,
  cover = null,
  linked = false,
  reactions,
  answer,
  editing,
  moderation,
  notice,
}: {
  author: { readonly handle: string; readonly name: string }
  entry: DiaryEntryJson
  /** The film's poster. */
  cover?: string | null
  /** The film's page is open to whoever looks: she is logged in. */
  linked?: boolean
  /** Null for a private entry, which takes none. */
  reactions: ReactionsData | null
  answer?: ReactionAnswer
  editing?: string
  moderation?: (comment: PublicCommentJson) => ReactNode
  /** What the last Moderação form said. */
  notice?: ReactNode
}) {
  return (
    <SocialPage
      title={<EntryTitle entry={entry} linked={linked} />}
      lead={<DiaryEntryMeta entry={entry} />}
      back={{
        href: `/u/${encodeURIComponent(author.handle)}#diario-${entry.id}`,
        label: `${PROFILE.entry.of} ${author.name}`,
      }}
    >
      {cover && <EntryCover entry={entry} cover={cover} linked={linked} />}
      <article className="flex flex-col gap-4">
        {entry.hidden && (
          <Notice tone="alert">
            {REACTIONS.hidden(shortDate(entry.hidden.on), entry.hidden.reason)}
          </Notice>
        )}
        {entry.visibility === 'private' && (
          <Notice>{PROFILE.entry.private}</Notice>
        )}
        <DiaryEntryWriteup entry={entry} />
      </article>
      {reactions && (
        <Reactions
          data={reactions}
          back={diaryEntryPath(author.handle, entry.id)}
          answer={answer}
          editing={editing}
          moderation={moderation}
          notice={notice}
        />
      )}
    </SocialPage>
  )
}

/** The film's title, a link to its page for whoever is logged in. */
function EntryTitle({
  entry,
  linked,
}: {
  entry: DiaryEntryJson
  linked: boolean
}) {
  if (!linked) return entry.title
  return (
    <AppLink
      href={filmPath(entry.film)}
      className="text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg"
    >
      {entry.title}
    </AppLink>
  )
}

/** The film's poster, a link to its page too when the title is one. */
function EntryCover({
  entry,
  cover,
  linked,
}: {
  entry: DiaryEntryJson
  cover: string
  linked: boolean
}) {
  if (!linked)
    return (
      <Poster
        src={cover}
        title={entry.title}
        sizes="160px"
        priority
        className="w-28 min-[560px]:w-40"
      />
    )
  return (
    // The title above is the link a screen reader hears.
    <AppLink
      href={filmPath(entry.film)}
      tabIndex={-1}
      aria-hidden="true"
      className="block w-28 min-[560px]:w-40"
    >
      <Poster src={cover} title={entry.title} sizes="160px" priority />
    </AppLink>
  )
}

/** An entry while it loads: the title, its line and the Resenha. */
export function DiaryEntrySkeleton() {
  return (
    <SocialPage title={<SkeletonText width="65%" />} busy>
      <div className="flex flex-col">
        <SkeletonText width="30%" className="text-caption" />
        <SkeletonText width="95%" />
        <SkeletonText width="90%" />
        <SkeletonText width="70%" />
      </div>
    </SocialPage>
  )
}

// Her Diário (#593): the entries, newest first, each with its day, its
// Nota, whether it was a Revisão and whether only she sees it, then the
// Resenha, folded behind "Mostrar spoiler" when it has one. The title opens
// the film's page (#1039) and stretches over the row, so the row is the
// link (#1368); Editar, and "Curtidas e comentários" of a public entry,
// wait behind the row's ⋯ (`RowMenu`), never two buttons on every row.
// Editar opens the entry's form in its place. The list grows as it scrolls (#895): the
// next page comes as its end nears the screen, "Mais entradas" asks for it
// by hand, and Editar keeps the pages read (`onEdit`).

export type DiaryListEntry = DiaryEntryValues & { readonly film: string }

/** An entry before it is measured: its lines and the buttons. */
const ENTRY_ROW = 96

const entryId = (entry: DiaryListEntry) => `entrada-${entry.id}`

const WORDS = {
  more: DIARY.more,
  loading: DIARY.loadingMore,
  failed: DIARY.moreFailed,
  retry: DIARY.retry,
}

function DiaryList({
  entries,
  total,
  editing,
  handle,
  more,
  onEdit,
}: {
  entries: readonly DiaryListEntry[]
  /** Her entries on every page. */
  total: number
  /** The entry whose form is open. */
  editing?: string
  /** Her slug: a public entry links to its page (#602). */
  handle?: string
  /** The next page; none, the list holds what it has. */
  more?: MorePages
  /** Opens an entry's form without leaving the page, so the pages read
   * stay; none, Editar is a plain link. */
  onEdit?: (id: string) => void
}) {
  if (entries.length === 0) return <p className="text-ink-2">{DIARY.empty}</p>
  return (
    <PagedList
      items={entries}
      keyOf={(entry) => entry.id}
      itemId={entryId}
      label={DIARY.listTitle}
      itemClassName={`${ITEM_ROW} relative`}
      estimateRow={ENTRY_ROW}
      more={more}
      hasMore={entries.length < total}
      words={WORDS}
      renderItem={(entry) =>
        entry.id === editing ? (
          <ItemBody>
            <h3 className="font-display text-field-label">
              {DIARY.editing(entry.title)}
            </h3>
            <DiaryEntryForm entry={entry} cancelTo={diaryHref({})} />
          </ItemBody>
        ) : (
          <Entry entry={entry} handle={handle} onEdit={onEdit} />
        )
      }
    />
  )
}

function Entry({
  entry,
  handle,
  onEdit,
}: {
  entry: DiaryListEntry
  handle?: string
  onEdit?: (id: string) => void
}) {
  const edit = (event: MouseEvent<HTMLAnchorElement>) => {
    if (onEdit === undefined) return
    event.preventDefault()
    onEdit(entry.id)
  }
  return (
    <ItemBody
      actions={
        <RowMenu label={DIARY.menuLabel(entry.title)}>
          <AppLink
            href={diaryHref({ editing: entry.id })}
            onClick={edit}
            aria-label={DIARY.editLabel(entry.title)}
            className={MENU_ROW}
          >
            {DIARY.edit}
          </AppLink>
          {handle !== undefined && entry.visibility === 'public' && (
            <AppLink
              href={diaryEntryPath(handle, entry.id)}
              aria-label={DIARY.openLabel(entry.title)}
              className={MENU_ROW}
            >
              {DIARY.open}
            </AppLink>
          )}
        </RowMenu>
      }
    >
      <AppLink
        href={filmPath(entry.film)}
        className="self-start font-semibold text-fg underline decoration-line-strong underline-offset-4 after:absolute after:inset-0 hover:decoration-fg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-ink"
      >
        {entry.title}
      </AppLink>
      <Meta
        parts={[
          entry.watched === null
            ? DIARY.forgotten
            : DIARY.seenOn(shortDate(entry.watched)),
          entry.rating === null ? null : DIARY.rated(entry.rating),
          entry.rewatched ? DIARY.rewatch : null,
          entry.visibility === 'private' ? DIARY.privateTag : null,
        ]}
      />
      {entry.writeup !== null && (
        <DiaryListWriteup text={entry.writeup} spoiler={entry.spoiler} />
      )}
    </ItemBody>
  )
}

/** The Resenha; with a Spoiler, behind "Mostrar spoiler". */
function DiaryListWriteup({
  text,
  spoiler,
}: {
  text: string
  spoiler: boolean
}) {
  // Over the title's stretched link: the Resenha selects, the fold opens.
  const body = (
    <p className="relative z-10 max-w-[60ch] pt-xs text-pretty whitespace-pre-line">
      {text}
    </p>
  )
  if (!spoiler) return body
  return (
    <SpoilerFold
      className="relative z-10 pt-xs"
      summaryClassName="flex min-h-touch list-none items-center text-link text-ink-2 underline underline-offset-3 [&::-webkit-details-marker]:hidden"
    >
      {body}
    </SpoilerFold>
  )
}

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
