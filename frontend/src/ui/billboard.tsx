import type {
  Billboard as BillboardModel,
  BillboardFilm,
  BillboardPerson,
  BillboardChosen,
  BillboardReaction,
  BillboardLine,
  BillboardNotes,
} from '@filmes/engine'
import {
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type FormEvent,
} from 'react'
import {
  ASK,
  withPreset,
  redoneSince,
  askedParts,
  repeatsLabel,
  SESSION_SHEET,
  type TitleKind,
  BILLBOARD,
  CHOSEN,
  titleKind,
} from './billboard-lines'
import {
  chosenMoods,
  type Marks,
  type FilmMarks,
  ratedSeen,
  forgetMarks,
  hasMarks,
  markCounts,
  movedPanelWords,
  redoesList,
  marksOf,
  withSwap,
  openStorage,
  otherMoods,
  parseMarks,
  replyText,
  saveMarks,
  storedMarks,
} from './billboard-marks'
import { chipMoods, InReplyForm } from './household-settings'
import { FIELD, buttonClass, PRESSED_PILL } from './ds/button-class'
import { Option, MarkText } from './ds/option'
import { AppLink } from './ds/button'
import { buttonVariants } from './session-actions'
import { Avatar } from './ds/avatar'
import { InlineIcon, Icon } from './ds/icons'
import { groupReasons, groupWhy } from '@filmes/finder/session-view'
import { useModal } from './ds/sheet-behaviour'
import { Sheet } from './ds/sheet'
import { RatingScale } from './rating-scale'
import { NEVER_AGAIN } from './account-labels'
import { titlePath } from '#/content/paths'
import { AgeRating, FilmDetails } from './film-details'
import { ratingOrigin } from './film-declared'
import { FilmTitle, TapeCase } from './ds/film-cover'
import { createPortal } from 'react-dom'
import { Chip } from './ds/chip'
import {
  NewSticker,
  PriceSticker,
  Sticker,
  ShelfLabel,
  SessionFrame,
} from './session-frame'
import { TmdbImage } from './ds/tmdb-image'
import {
  TrailerPlayer,
  SessionFilmSheet,
  BillboardEvidence,
  Predicted,
} from './film-view'
import { useHydrated, MutationForm } from './post-form'
import { usePageBody } from './page-pending'
import { CardWantedToggle, CardWantedForms } from './guest-link'
import { WatchProvidersBlock } from './explore-tabs'
import {
  childLimitOf,
  isSetupWarning,
  plainWarnings,
} from '#/content/form-fields'
import { Notice } from './ds/notice'
import { focusInToast } from './mutation-submit'
import { closeOnOutside, HEAD_POPOVERS } from './ds/sheet-behaviour'
import { Toast, ToastRegion } from './ds/toast'
import {
  AgainstMark,
  StrengthMark,
  type EvidenceStrength,
  EvidenceKey,
  EvidenceLine,
  EvidenceText,
} from './ds/film-header'
import { replySubmit } from '#/content/session-mutations'
import { lineLink, type LineLink } from '@filmes/engine/line-link'
import { PlaybackBar, Poster as BillboardExamplePoster } from './ds/poster'
import { BrandBar } from './outside-shell'

// The Cartaz's few icons, drawn inline so the MCP Apps view needs nothing
// from outside: the ✓ of a marked option, the star, the expand of
// "Marcar", and the chevron of a fold. Always beside a word, so they are hidden from screen readers.

const PATHS = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  star: 'M12 3.6l2.6 5.4 5.9.7-4.4 4 1.2 5.9L12 16.7l-5.3 2.9 1.2-5.9-4.4-4 5.9-.7z',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  chevron: 'M6 9l6 6 6-6',
} as const

function CartazIcon({
  name,
  className = 'size-4',
}: {
  name: keyof typeof PATHS
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

const withTag = (title: string, tag: string | null) =>
  tag === null ? title : `${title} (${tag})`

const REMOVED = {
  /** The strip's folded line: "3 tirados por nada triste: 50/50
   * (deprimente), Deserto Branco". The tag is the pt-BR label, and a
   * film whose tag has none goes without it (#934). */
  line: (
    text: string,
    films: readonly { title: string; tag: string | null }[],
  ) => `${text}: ${films.map((f) => withTag(f.title, f.tag)).join(', ')}`,
  bringBack: 'Trazer de volta',
  /** The pressed button: it goes with Enviar. */
  brought: 'Volta ✓',
  /** The button's name for a screen reader. */
  bringBackLabel: (title: string) => `Trazer de volta ${title}`,
  hint: 'Enviar refaz a lista com ele no fim; o resto fica.',
} as const

// Nada agradou? (#549): after two versions with every film Trocado or Já vi, the request is wrong, and the Cartaz
// opens with this piece above the list instead of the acrescentar after it: the Clima chips (#179), the Programa
// chips (#402) and the request box. A Clima chip is the reply's Clima, which redoes the whole list; a Programa chip
// writes its name in the box, where the Leitura do pedido reads it, as in the acrescentar.

type Props = {
  billboard: BillboardModel
  marks: Marks
  onAddition: (text: string) => void
  onMoods: (moods: string[]) => void
}

function Chips({
  legend,
  hint,
  children,
}: {
  legend: string
  hint?: string
  children: ReactNode
}) {
  return (
    <fieldset className="flex flex-col gap-xs">
      <legend className="mb-xs text-control-s">
        {legend}
        {hint && (
          <>
            {' '}
            <span className="font-normal text-fg-2">{hint}</span>
          </>
        )}
      </legend>
      <div className="flex flex-wrap gap-sm">{children}</div>
    </fieldset>
  )
}

/** The Climas with a chip: conhecido and desconhecido are Painel steps
 * (#1647), as on the request's Clima step. */
const askMoods = (billboard: BillboardModel) =>
  chipMoods(billboard.panelSliders, billboard.moodChoices)

/** The Clima chips: the version's on until the Dono taps one. A Painel
 * step the version asked for stays on, with no chip. */
function MoodChips({ billboard, marks, onMoods }: Omit<Props, 'onAddition'>) {
  const on = chosenMoods(billboard, marks)
  return (
    <Chips legend={ASK.moods} hint={ASK.moodsHint}>
      {askMoods(billboard).map((mood) => (
        <Option
          key={mood}
          name="pedir-clima"
          value={mood}
          checked={on.has(mood)}
          onChange={(checked) =>
            onMoods(
              billboard.moodChoices.filter((m) =>
                m === mood ? checked : on.has(m),
              ),
            )
          }
        >
          {mood}
        </Option>
      ))}
    </Chips>
  )
}

function PresetChips({
  presets,
  marks,
  onAddition,
}: {
  presets: readonly string[]
  marks: Marks
  onAddition: (text: string) => void
}) {
  if (presets.length === 0) return null
  const said = new Set(marks.addition.split(',').map((part) => part.trim()))
  return (
    <Chips legend={ASK.presets}>
      {presets.map((preset) => (
        <Option
          key={preset}
          name="pedir-programa"
          value={preset}
          checked={said.has(preset)}
          onChange={(checked) =>
            onAddition(withPreset(marks.addition, preset, checked))
          }
        >
          {preset}
        </Option>
      ))}
    </Chips>
  )
}

/** Nada agradou?, above the list; nothing unless the engine asks. */
function AskRequest({ billboard, marks, onAddition, onMoods }: Props) {
  if (!billboard.open || !billboard.askRequest) return null
  return (
    <section
      aria-labelledby="pedir"
      className="flex flex-col gap-md rounded-md border border-line bg-raised p-xl"
    >
      <h2
        id="pedir"
        className="text-display font-stretch-condensed text-balance"
      >
        {ASK.title}
      </h2>
      <p className="text-caption text-pretty text-fg-2">{ASK.lead}</p>
      {askMoods(billboard).length > 0 && (
        <MoodChips billboard={billboard} marks={marks} onMoods={onMoods} />
      )}
      <PresetChips
        presets={billboard.askRequest.presets}
        marks={marks}
        onAddition={onAddition}
      />
      <label className="flex flex-col gap-xs">
        <span className="text-control-s">
          {ASK.request}{' '}
          <span className="font-normal text-fg-2">{ASK.requestHint}</span>
        </span>
        <textarea
          id="pedido-novo"
          rows={2}
          value={marks.addition}
          onChange={(e) => onAddition(e.target.value)}
          className={FIELD}
        />
      </label>
    </section>
  )
}

// The Aposta's stamp (DESIGN.md, Adesivos de estado; #178): the clerk's violet stamp, on a patch of surface so it
// reads over any poster in both themes, at the bottom left of the cover, away from NOVO at the top right (a bet that
// came in on regenerating has both). The caller places it and gives its word (`BILLBOARD.card.bet`), as with the
// stickers. Why it is a bet (`betHint`) the card says in its text, beside the stamp: a hover `title` never opens on
// the phone.

function BetStamp({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={`inline-block rounded-xs bg-mark px-1.5 py-0.5 text-overline text-on-mark uppercase ${className}`}
    >
      {children}
    </span>
  )
}

// The kind of the Cartaz on screen (#804), for the words deep in its cards: a show Sessão says série where a film
// Session says filme.

const GroupSession = createContext<BillboardModel | undefined>(undefined)
const PlaybackFractions = createContext<Record<string, number>>({})
const BillboardKind = createContext<TitleKind>('film')

/** The kind of the Cartaz around: films unless it is a show Sessão. */
const useTitleKind = () => useContext(BillboardKind)

// The reply's bar (DESIGN.md, Botão principal and Barra de envio): it follows the Dono down the Cartaz with what she
// marked, the status line and Enviar (the screen's one orange button), once something is marked (#1533). The
// acrescentar box after the last film is gone (#1533): changing the request is Editar o pedido. The Cartaz
// (`billboard.tsx`) places the bar.

const { reply } = BILLBOARD

/** Enviar's id: the skip link in each card reaches it (#1091). */
const SEND_ID = 'enviar'

/** "Ir para Enviar", in a card after its marks: in the tab order only
 * once Enviar is on (something is marked on the Cartaz), and seen only
 * while focused. Enviar sits after the whole list, and a keyboard took
 * 47 Tabs to reach it (#1091). */
function SkipToSend() {
  return (
    <AppLink
      href={`#${SEND_ID}`}
      onClick={(event) => {
        event.preventDefault()
        document.getElementById(SEND_ID)?.focus()
      }}
      className="sr-only hidden self-start text-link text-ink-2 underline underline-offset-3 focus:not-sr-only focus:min-h-touch focus:items-center [form:has(#enviar:enabled)_&]:inline-flex"
    >
      {reply.skipToSend}
    </AppLink>
  )
}

/** Enviar: the form's submit, disabled until something is marked
 * (#934). Off, it takes the disabled look of every button, the sunken
 * fill and the quiet text, with a solid `line-strong` edge so it shows on
 * the raised bar (#1238); a faded velvet read at under 3:1 (#1091), and
 * the dashed outline that came after was the only dash left (#1423). */
function SendButton({
  sending = false,
  ready,
}: {
  sending?: boolean
  ready: boolean
}) {
  return (
    <button
      id={SEND_ID}
      type="submit"
      aria-busy={sending || undefined}
      disabled={!ready && !sending}
      className={buttonVariants({
        className:
          'shrink-0 disabled:border-(length:--border-width-stroke) disabled:border-line-strong disabled:bg-sunken disabled:text-fg-2 disabled:opacity-100',
      })}
    >
      {/* No pulsing line under the words (#1449): the bar's status line
          says what runs, and the line read as an underline. */}
      {sending ? reply.sending : reply.send}
    </button>
  )
}

function Status({ message }: { message: string }) {
  return message ? (
    <p role="status" className="text-caption text-pretty">
      {message}
    </p>
  ) : null
}

/** On the window's bottom: the screen's own action bar takes the place
 * of the app's tabs, which hide while it is on the page (#921). */
const BAR = 'bottom-0 rounded-t-md border-x border-t'

type Unread = {
  words: readonly string[]
  onEdit: () => void
  /** The words read as a list filter, which only the request applies, and
   * Editar o pedido filled with them (#1221). */
  filters?: readonly string[]
  editRequest?: string
  /** What the filters take out ("animação"), when they are all the bar
   * asks about and only exclude: one tap applies them (#1411). */
  excluded?: readonly string[]
  /** The acrescentar as the reading read it: once the text differs, the
   * question is about words no longer there, and Enviar is back (#1449). */
  read?: string
  /** The question came back in the address without the submitted text. */
  change?: () => void
}

/** The question stands while the acrescentar is the text it read. */
const stillAsked = (unread: Unread | undefined, addition: string | undefined) =>
  unread !== undefined &&
  (unread.read === undefined ||
    addition === undefined ||
    unread.read === addition)

/** The acrescentar's words the reading did not take: send it as it is,
 * or edit it (#272). A list filter it read goes to the request: Editar o
 * pedido comes filled with it, the way out it leads to (#1221). */
function Unread({ unread }: { unread: Unread }) {
  const { filters = [], editRequest, excluded = [] } = unread
  if (excluded.length > 0)
    return <Exclusion filters={filters} excluded={excluded} unread={unread} />
  const toRequest = filters.length > 0 && editRequest !== undefined
  return (
    <div role="alert" className="flex flex-col gap-sm py-2xs">
      <p className="text-caption text-pretty text-fg">
        {toRequest
          ? reply.unreadFilters(filters, unread.words)
          : reply.unread(unread.words)}
      </p>
      <div className="flex flex-wrap justify-end gap-sm">
        <button
          type="button"
          onClick={unread.onEdit}
          className={buttonVariants({ variant: 'option' })}
        >
          {reply.edit}
        </button>
        <button
          type="submit"
          name="confirmar"
          value="sim"
          className={buttonVariants(toRequest ? { variant: 'option' } : {})}
        >
          {reply.sendAnyway}
        </button>
        {toRequest && (
          <AppLink href={editRequest} className={buttonVariants()}>
            {reply.editRequest}
          </AppLink>
        )}
      </div>
    </div>
  )
}

/** An exclusion understood and nothing else left unread: "Tirar animação
 * e refazer" applies it, a redo with the films that stay; Corrigir goes
 * back to the acrescentar (#1411). */
function Exclusion({
  filters,
  excluded,
  unread,
}: {
  filters: readonly string[]
  excluded: readonly string[]
  unread: Unread
}) {
  return (
    <div role="alert" className="flex flex-col gap-sm py-2xs">
      <p className="text-caption text-pretty text-fg">
        {reply.understoodFilters(filters)}
      </p>
      <div className="flex flex-wrap justify-end gap-sm">
        <button
          type="button"
          onClick={unread.onEdit}
          className={buttonVariants({ variant: 'option' })}
        >
          {reply.edit}
        </button>
        <button
          type="submit"
          name="confirmar"
          value="filtros"
          className={buttonVariants()}
        >
          {reply.applyExclusion(excluded)}
        </button>
      </div>
    </div>
  )
}

/** What was marked, and the Climas and the Painel chosen in bold. */
function Marked({
  summary,
  moods,
  panel,
}: {
  summary: string
  moods: readonly string[] | null
  panel: readonly string[] | null
}) {
  const chosen = [
    moods !== null && reply.moodsChosen(moods),
    panel !== null && reply.panelChosen(panel),
  ].filter((item): item is string => typeof item === 'string')
  return (
    <p className="min-w-0 flex-1 text-caption text-pretty text-fg-2">
      {summary || (chosen.length === 0 ? reply.hint : '')}
      {chosen.map((item, i) => (
        <span key={item}>
          {(summary !== '' || i > 0) && ' · '}
          <strong className="font-bold text-fg">{item}</strong>
        </span>
      ))}
    </p>
  )
}

type ReplyBarProps = {
  summary: string
  /** The Climas the Dono chose, when they are not the version's: in bold,
   * since they redo the whole list (#277). */
  moods?: readonly string[] | null
  /** The Painel's steps the Dono chose, when it is not the version's: in
   * bold, as the Climas (#495). */
  panel?: readonly string[] | null
  message: string
  sending?: boolean
  /** The acrescentar's words the reading did not take: the bar asks
   * whether to send it as it is (#272). */
  unread?: Unread
  /** The acrescentar as it is now: typing past what the reading read
   * brings Enviar back (#1449). */
  addition?: string
  /** Something is marked: Enviar is on (#934). */
  ready?: boolean
  /** The Refeito, at the top of the bar, never a toast stacked on it
   * (#1449). */
  notice?: ReactNode
}

/** The bar with what was marked, the status line and Enviar. It sticks
 * to the bottom while the Cartaz is on screen, so Enviar is a thumb away
 * from any film. */
function ReplyBar({
  summary,
  moods = null,
  panel = null,
  message,
  sending,
  unread,
  addition,
  ready = true,
  notice,
}: ReplyBarProps) {
  return (
    <section
      data-action-bar=""
      aria-label={reply.bar}
      className={`sticky z-10 flex flex-col gap-2xs border-line bg-raised px-lg pt-sm pb-bar-safe ${BAR}`}
    >
      {notice}
      {unread && stillAsked(unread, addition) ? (
        <Unread unread={unread} />
      ) : (
        <div className="flex items-center justify-between gap-md">
          <Marked summary={summary} moods={moods} panel={panel} />
          <SendButton sending={sending} ready={ready} />
        </div>
      )}
      <Status message={message} />
    </section>
  )
}

// The marks of one film of the Cartaz (DESIGN.md, Opções, Escala de nota,
// Estrelas). On the card, one row (#934, #1409, #1533): Trocar, "Já vi ▾"
// (her own Já vi when she is alone; else a sheet with Todos and each
// Presente) and "Fatos de cada um", which opens the film's sheet. Each
// Já vi opens her note (the 1 to 10 scale and what she thought) under the
// row, and without a number nothing is marked (#1542). In the film's
// sheet: the stars, then Comentar, whose field opens in its place, so the
// sheet carries no empty field. Nunca mais and Já vi, mas reveria are only
// the swipe's (#1542). A Trocar that came on by itself (a Já vi with its
// Nota and "Só filmes que ninguém viu", or 1 to 3 stars: `withSwap` in
// `billboard-marks.ts`) says why under the row (#326).

/** An option that stays pressed, with the ✓ before the word, the same
 * width pressed or not (`ds/option.tsx`): pressing never wraps the row. */
function Toggle({
  pressed,
  onChange,
  compact = false,
  children,
}: {
  pressed: boolean
  onChange: (pressed: boolean) => void
  /** The Trocar and Já vi row's tighter pill, the same width pressed or
   * not: 16px a side, and pressed 8px a side around the smaller ✓ and
   * its gap, so the ✓ and the word never touch the outline (#272, #277,
   * #1093, #1238). */
  compact?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
      className={buttonVariants({
        variant: 'option',
        className: compact
          ? 'gap-0.5 px-2xl aria-pressed:px-sm'
          : `gap-sm ${PRESSED_PILL}`,
      })}
    >
      {pressed && (
        <CartazIcon
          name="check"
          className={`shrink-0 ${compact ? 'size-3.5' : 'size-4'}`}
        />
      )}
      <MarkText>{children}</MarkText>
    </button>
  )
}

/** Her Nota and what she thought, once she marked Já vi: without the
 * Nota her Já vi is not marked, and the note says so (#1542). */
function SeenNote({
  person,
  position,
  marks,
  onChange,
}: {
  person: BillboardPerson
  position: number
  marks: FilmMarks
  onChange: (marks: FilmMarks) => void
}) {
  const { marks: copy } = BILLBOARD
  const kind = useTitleKind()
  const who = person.owner ? 'você' : person.name
  const rating = marks.ratings[person.slug] ?? ''
  return (
    <div className="flex flex-col gap-sm rounded-md bg-raised px-lg py-md text-fg">
      <span className="flex items-center gap-sm text-control-s">
        <Avatar person={person} />
        {copy.note(person.owner ? null : person.name)}
      </span>
      {/* The one Nota scale (#1215); the same again takes the Nota off. */}
      {rating === '' && (
        <p className="text-caption text-fg-2">{copy.needsRating(who)}</p>
      )}
      <RatingScale
        label={copy.ratingLabel(who, position, kind)}
        showLabel={false}
        value={rating === '' ? null : Number(rating)}
        onRate={(n) =>
          onChange({
            ...marks,
            ratings: {
              ...marks.ratings,
              [person.slug]: rating === String(n) ? '' : String(n),
            },
          })
        }
      />
      <textarea
        rows={1}
        placeholder={copy.thought(who)}
        aria-label={copy.thoughtLabel(who, position, kind)}
        value={marks.thoughts[person.slug] ?? ''}
        onChange={(e) =>
          onChange({
            ...marks,
            thoughts: { ...marks.thoughts, [person.slug]: e.target.value },
          })
        }
        className={FIELD}
      />
    </div>
  )
}

/** Five stars. Those the Dono gave in an earlier version show until she
 * gives others (#272): the card never shows the stars twice. */
function Stars({
  stars,
  before,
  onChange,
}: {
  stars: number
  before: number
  onChange: (stars: number) => void
}) {
  const { marks: copy } = BILLBOARD
  const shown = stars > 0 ? stars : before
  const id = useId()
  return (
    <div className="flex flex-col gap-2xs">
      {/* Not a Nota (1 to 10): how the suggestion landed (#1043). */}
      <span id={id} className={label}>
        {copy.stars}
      </span>
      <div role="group" aria-labelledby={id} className="inline-flex">
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            aria-label={copy.star(value)}
            aria-pressed={shown === value}
            // The same star again takes the stars off.
            onClick={() => onChange(stars === value ? 0 : value)}
            className={`grid size-touch cursor-pointer place-items-center ${value <= shown ? 'text-mark-ink [&_svg]:fill-current' : 'text-fg-2/45'}`}
          >
            <CartazIcon name="star" className="size-6" />
          </button>
        ))}
      </div>
    </div>
  )
}

const label = 'text-control-s text-fg-2 uppercase'

/** The comment's field, at the end of the card's marks; opened by a tap
 * on Comentar it takes the typing. */
function Comment({
  position,
  comment,
  opened,
  onChange,
}: {
  position: number
  comment: string
  opened: boolean
  onChange: (comment: string) => void
}) {
  const { marks: copy } = BILLBOARD
  const kind = useTitleKind()
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (opened) field.current?.focus()
  }, [opened])
  return (
    <textarea
      ref={field}
      rows={1}
      placeholder={copy.comment}
      aria-label={copy.commentLabel(position, kind)}
      value={comment}
      onChange={(e) => onChange(e.target.value)}
      className={FIELD}
    />
  )
}

/** Why the Trocar came on by itself, or nothing. */
function SwapWhy({
  marks,
  people,
}: {
  marks: FilmMarks
  people: readonly BillboardPerson[]
}) {
  const { swapWhy } = BILLBOARD.marks
  if (!marks.swap) return null
  const seen = new Set(marks.seen)
  const why =
    marks.swapWhy === 'never'
      ? NEVER_AGAIN.why
      : marks.swapWhy === 'stars'
        ? swapWhy.stars(marks.stars)
        : marks.swapWhy === 'seen'
          ? swapWhy.seen(
              people
                .filter((p) => seen.has(p.slug))
                .map((p) => (p.owner ? 'você' : p.name)),
            )
          : null
  return why && <p className="text-caption text-fg-2">{why}</p>
}

/** The stars, in the film's sheet (#1533). */
function MoreRow({
  film,
  marks,
  onChange,
}: {
  film: BillboardFilm
  marks: FilmMarks
  onChange: (marks: FilmMarks) => void
}) {
  return (
    <Stars
      stars={marks.stars}
      before={film.notes?.stars ?? 0}
      onChange={(stars) => onChange({ ...marks, stars })}
    />
  )
}

type MarksProps = {
  film: BillboardFilm
  people: readonly BillboardPerson[]
  marks: FilmMarks
  onChange: (marks: FilmMarks) => void
}

/** Whether the page runs its script: before it hydrates (and with no
 * JavaScript) the Já vi picker is a `<details>` (#1409). */
const noStore = () => () => {}
const useScripted = () =>
  useSyncExternalStore(
    noStore,
    () => true,
    () => false,
  )

/** Todos, then each Presente, in the Já vi sheet (#1409). */
function SeenChoices({ film, people, marks, onChange }: MarksProps) {
  const { marks: copy } = BILLBOARD
  const kind = useTitleKind()
  const seen = new Set(marks.seen)
  const mark = (slug: string, on: boolean) => {
    const next = new Set(seen)
    if (on) next.add(slug)
    else next.delete(slug)
    onChange({
      ...marks,
      seen: people.map((p) => p.slug).filter((s) => next.has(s)),
      rewatch: marks.rewatch.filter((s) => !next.has(s)),
    })
  }
  return (
    <div
      role="group"
      aria-label={copy.seenGroup(film.position, kind)}
      className="flex flex-wrap items-center gap-sm"
    >
      <SeenEveryone people={people} marks={marks} onChange={onChange} />
      {people.map((p) => (
        <Toggle
          key={p.slug}
          compact
          pressed={seen.has(p.slug)}
          onChange={(on) => mark(p.slug, on)}
        >
          {p.label}
        </Toggle>
      ))}
    </div>
  )
}

/** The look of "Já vi ▾": an option, chosen once someone is marked. */
const SEEN_OPENER = buttonVariants({
  variant: 'option',
  className:
    'gap-xs px-xl data-chosen:border-brand data-chosen:bg-brand-tint data-chosen:font-bold data-chosen:text-fg [&::-webkit-details-marker]:hidden',
})

/** "Já vi ▾" (#1409): her own Já vi alone; with more Presentes, one
 * option that opens the sheet with Todos first and then each Presente, so
 * the card's actions stay in one row. Its face says how many are marked.
 * Without the JavaScript, a `<details>` with the same options. */
function SeenGroup(props: MarksProps) {
  const { film, people, marks, onChange } = props
  const { marks: copy } = BILLBOARD
  const scripted = useScripted()
  const [open, setOpen] = useState(false)
  const alone = people.length === 1 ? people[0] : undefined
  if (alone) {
    const on = marks.seen.includes(alone.slug)
    return (
      <Toggle
        compact
        pressed={on}
        onChange={(pressed) =>
          onChange({
            ...marks,
            seen: pressed ? [alone.slug] : [],
            rewatch: pressed ? [] : marks.rewatch,
          })
        }
      >
        {copy.seen}
      </Toggle>
    )
  }
  const n = marks.seen.length
  const face = (
    <>
      {n > 0 && <CartazIcon name="check" className="size-3.5 shrink-0" />}
      <span>{copy.seenCount(n)}</span>
      <InlineIcon name="chevron" className="size-4 shrink-0 text-fg-2" />
    </>
  )
  if (!scripted)
    return (
      <details>
        <summary data-chosen={n > 0 || undefined} className={SEEN_OPENER}>
          {face}
        </summary>
        <div className="pt-sm">
          <SeenChoices {...props} />
        </div>
      </details>
    )
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-chosen={n > 0 || undefined}
        onClick={() => setOpen(true)}
        className={SEEN_OPENER}
      >
        {face}
      </button>
      {open && (
        <Sheet
          open
          onClose={() => setOpen(false)}
          title={copy.seenSheet(film.title)}
        >
          <SeenChoices
            film={film}
            people={people}
            marks={marks}
            onChange={onChange}
          />
        </Sheet>
      )}
    </>
  )
}

/** "Fatos de cada um" (#1533): the film's sheet, opened on each
 * Presente's tab. Before the script, the film's page. */
function FactsButton({
  film,
  onFacts,
}: {
  film: BillboardFilm
  onFacts: () => void
}) {
  const kind = useTitleKind()
  const scripted = useScripted()
  const className = buttonVariants({
    variant: 'link',
    className: 'ml-auto px-xs',
  })
  if (!scripted)
    return (
      <AppLink href={titlePath(film.id, kind)} className={className}>
        {SESSION_SHEET.people}
      </AppLink>
    )
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={BILLBOARD.marks.factsOf(film.title)}
      onClick={onFacts}
      className={className}
    >
      {SESSION_SHEET.people}
    </button>
  )
}

function SeenEveryone({ people, marks, onChange }: Omit<MarksProps, 'film'>) {
  return (
    <Toggle
      compact
      pressed={marks.seen.length === people.length}
      onChange={(on) =>
        onChange(
          on
            ? { ...marks, seen: people.map((p) => p.slug), rewatch: [] }
            : { ...marks, seen: [] },
        )
      }
    >
      {BILLBOARD.marks.all}
    </Toggle>
  )
}

/** The comment, behind a link until it is opened or has text. */
function CommentField({ film, marks, onChange }: Omit<MarksProps, 'people'>) {
  const [opened, setOpened] = useState(false)
  if (!opened && marks.comment === '')
    return (
      <button
        type="button"
        aria-expanded={false}
        onClick={() => setOpened(true)}
        className={buttonVariants({
          variant: 'link',
          className: 'self-start',
        })}
      >
        {BILLBOARD.marks.openComment}
      </button>
    )
  return (
    <Comment
      position={film.position}
      comment={marks.comment}
      opened={opened}
      onChange={(comment) => onChange({ ...marks, comment })}
    />
  )
}

/** The marks a card shows (#934), in one row (#1409, #1533): Trocar,
 * Já vi ▾ and "Fatos de cada um"; under it the reason of a Trocar the
 * Cartaz turned on, then each one's note. */
function FilmMarksControls({
  film,
  people,
  marks,
  onChange,
  onFacts,
}: MarksProps & {
  /** Opens the film's sheet on "Fatos de cada um". */
  onFacts: () => void
}) {
  const seen = new Set(marks.seen)
  return (
    <div className="col-span-2 flex flex-col gap-sm border-t border-line pt-lg">
      <div className="flex flex-wrap items-center gap-x-2xs gap-y-sm">
        <Toggle
          compact
          pressed={marks.swap}
          onChange={(swap) => onChange({ ...marks, swap })}
        >
          {BILLBOARD.marks.swap}
        </Toggle>
        <SeenGroup
          film={film}
          people={people}
          marks={marks}
          onChange={onChange}
        />
        <FactsButton film={film} onFacts={onFacts} />
      </div>
      <SwapWhy marks={marks} people={people} />
      {people
        .filter((p) => seen.has(p.slug))
        .map((p) => (
          <SeenNote
            key={p.slug}
            person={p}
            position={film.position}
            marks={marks}
            onChange={onChange}
          />
        ))}
      <SkipToSend />
    </div>
  )
}

/** The marks in the film's sheet (#1533): the stars and last Comentar,
 * whose field opens in its place (#1542 took Nunca mais and Já vi, mas
 * reveria to the swipe alone). */
function SheetMarks({ film, marks, onChange }: MarksProps) {
  return (
    <div className="flex flex-col gap-md">
      <MoreRow film={film} marks={marks} onChange={onChange} />
      <CommentField film={film} marks={marks} onChange={onChange} />
    </div>
  )
}

// The chosen film on a closed Cartaz (#264): below "Por que", opened by the same rule, one line per Presente with the
// Nota prevista the version stored beside her Reação ("Ana: previsto 8,3 · gostou", "Bruno: previsto 7,1 · deu 6 de
// 10"). A Presente with only one of the two has that one; the engine leaves out who has neither. A chosen film with
// no card (outside the Recomendação, or not among the films shown) has a block of its own above the cards,
// `ChosenFilm`, with its title, its ClassInd and the compact Ficha técnica, as on a card (#572), and the same lines.
// What a Presente said of it in the Feedback goes under her line, in the clerk's hand (#272). Each Presente is named
// as the Cartaz names her ("Você", #277), and who has no Reação closes the lines, muted ("Iara e Teo: sem reação",
// #272): the head lists every Presente.

/** The film's title level: 2 alone, 3 under a section's title. */
type BillboardChosenLevel = 2 | 3

/** The Presentes' lines, under a title of the caller's, each with her
 * avatar in the Session's colour. */
function Lines({
  reactions,
  people,
}: {
  reactions: readonly BillboardReaction[]
  people: readonly BillboardPerson[]
}) {
  const known = new Map(people.map((p) => [p.slug, p]))
  const reacted = new Set(reactions.map((r) => r.person))
  const silent = people.filter((p) => !reacted.has(p.slug))
  const kind = useTitleKind()
  return (
    <ul aria-label={CHOSEN.title(kind)} className="flex flex-col gap-xs">
      {reactions.map((reaction) => {
        const person = known.get(reaction.person)
        return (
          <li
            key={reaction.person}
            className="flex items-start gap-sm text-body-m tabular-nums text-pretty"
          >
            {person && (
              <span aria-hidden="true" className="mt-px inline-flex">
                <Avatar person={person} />
              </span>
            )}
            <span className="flex flex-col gap-2xs">
              <span>
                {CHOSEN.reactionLine(
                  person?.label ?? reaction.person,
                  reaction,
                )}
              </span>
              {reaction.comment && (
                <span className="text-body-m text-fg">
                  {CHOSEN.comment(reaction.comment)}
                </span>
              )}
            </span>
          </li>
        )
      })}
      {silent.length > 0 && (
        <li className="text-caption text-fg-2">
          {CHOSEN.noReaction(BILLBOARD.names(silent))}
        </li>
      )}
    </ul>
  )
}

export function ChosenReactions({
  reactions,
  people,
  level = 2,
  bare = false,
}: {
  reactions: readonly BillboardReaction[]
  people: readonly BillboardPerson[]
  level?: BillboardChosenLevel
  /** The lines alone, under a title of the caller's: the told Session's
   * "Sessão contada" (#272, #1043). */
  bare?: boolean
}) {
  const Label = level === 3 ? 'h4' : 'h3'
  const kind = useTitleKind()
  if (reactions.length === 0) return null
  if (bare) return <Lines reactions={reactions} people={people} />
  return (
    <div className="col-span-2 flex flex-col gap-sm border-t border-line pt-lg min-[560px]:col-span-1 min-[560px]:col-start-2">
      <Label className="text-control-s text-fg-2 uppercase">
        {CHOSEN.title(kind)}
      </Label>
      <Lines reactions={reactions} people={people} />
    </div>
  )
}

/** The chosen film when no card shows it: its title, then each line.
 * Nothing when a card shows it or there is none. */
function ChosenFilm({
  chosen,
  people,
}: {
  chosen: BillboardChosen | undefined
  people: readonly BillboardPerson[]
}) {
  const kind = useTitleKind()
  if (!chosen) return null
  const id = `escolhido-${chosen.id}`
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-sm rounded-md border border-line bg-raised p-xl"
    >
      <h2 id={id} className="text-control-s text-fg-2 uppercase">
        {CHOSEN.title(kind)}
      </h2>
      <div className="flex items-center gap-sm">
        <FilmTitle
          as="p"
          title={chosen.title}
          year={chosen.year}
          titleClassName="text-title-m"
        />
        {chosen.details.ageRating && (
          <AgeRating rating={chosen.details.ageRating} />
        )}
      </div>
      <FilmDetails details={chosen.details} density="compact" />
      {chosen.reactions.length > 0 && (
        <Lines reactions={chosen.reactions} people={people} />
      )}
    </section>
  )
}

// One film of the Cartaz (DESIGN.md, Card do filme): the tape in its case
// with the price sticker (and NOVO on a film that came in with this
// version, #380), the header (the synopsis, in English when TMDB has no
// pt-BR one, #385; the IMDb), the trailer on YouTube, when TMDB has one
// (#289), played in place on its own row (#636; in the MCP Apps view,
// which loads no frame, a link among the chips), "Onde assistir" when
// TMDB knows the film (#482), the reason lines with each Presente's Nota
// prevista after them (#326, #1644), and, while
// the Session takes a reply, the marks (`billboard-card-marks.tsx`). A grid:
// the case on the left (112px, 160px from 560px, 240px from 900px, where
// the Cartaz has the wide column, #1427), the header on the right;
// "Por que" and the marks across below, each opened by a rule, "Por
// que" going up under the chips from 560px. The state is the Cartaz's (`billboard.tsx`). Inside a
// section by Motivo (#183) the title is a level below the section's.
//
// While the Session takes a reply, the card is closed (#934): the case, the title and its chips, the reason (its
// lines, then the Nota prevista), and Trocar, Já vi and "Fatos de cada um" (#1533). The poster and the title open the
// film's sheet (`SessionFilmSheet`, #1534), the whole film page with the other marks on top (Nunca mais, the stars,
// reveria, Comentar); "Fatos de cada um" opens it on each Presente's tab. Every card has that same skeleton, so the
// heights no longer jump with a synopsis.

/** The outlined chips that leave the app: the IMDb and the trailer. The
 * link is 44px tall and the chip drawn inside it (#272, #277). */
const LINK_CHIP =
  'inline-flex min-h-touch items-center text-control-s font-bold text-fg tabular-nums no-underline'
const LINK_CHIP_FACE = 'rounded-full border border-line px-2.25 py-1'

/** The film's title level: 2 alone, 3 under a section's title. */
type Level = 2 | 3

const byslug = (people: readonly BillboardPerson[]) =>
  new Map(people.map((p) => [p.slug, p]))

/** Their names as the Cartaz says them: the Dono who looks is "Você"
 * (#277). */
const namesOf = (people: readonly BillboardPerson[]) => BILLBOARD.names(people)

/** The stamp on the cover: TROCAR, or JÁ VI with the initials of who saw
 * it when not every Presente did (#272). A Já visto the engine knows, with
 * no Já vi marked on this Cartaz, is VISTO ANTES with the initials of who
 * saw it, always: her Já vi option stays unpressed, and the stamp does not
 * say she marked it (#272). */
type Stamp =
  | { kind: 'swap' }
  | { kind: 'seen'; who: BillboardPerson[] }
  | { kind: 'seenBefore'; who: BillboardPerson[] }

type PosterProps = {
  film: BillboardFilm
  first: boolean
  stamp: Stamp | null
  everyone: boolean
  /** Opens the film's sheet in place of the page (#1533). */
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void
}

function Poster({ film, first, stamp, everyone, onOpen }: PosterProps) {
  const { card } = BILLBOARD
  // A poster that does not load gives way to the title, as none does: the
  // browser's clipped alt text never shows under the stickers (#272, #277).
  const [broken, setBroken] = useState(false)
  const fraction = useContext(PlaybackFractions)[film.id]
  const cover = film.poster !== null && !broken
  const kind = useTitleKind()
  return (
    <div className="relative self-start min-[560px]:row-span-2">
      <TapeCase
        className="w-full"
        cover={
          // The film's page (#1039): the IMDb is the chip beside the title.
          <AppLink
            href={titlePath(film.id, kind)}
            onClick={onOpen}
            // The title is the same link, one stop for the keyboard.
            tabIndex={-1}
            // With no poster the case only draws the title, which the
            // heading already says: hidden, or it is read twice (#1093).
            aria-hidden={cover ? undefined : true}
            className="absolute inset-0 grid place-items-center p-md text-fg-2 no-underline"
          >
            {cover ? (
              <TmdbImage
                src={film.poster}
                kind="poster"
                sizes="(min-width: 900px) 240px, (min-width: 560px) 160px, 112px"
                load={first ? 'priority' : 'lazy'}
                alt={card.poster(film.title)}
                onError={() => setBroken(true)}
                // It may have failed before the page came alive.
                ref={(img) => {
                  if (img?.complete && img.naturalWidth === 0) setBroken(true)
                }}
                // The alt text is for a screen reader, never drawn.
                className="absolute inset-0 size-full object-cover text-transparent group-data-swap/card:opacity-70"
              />
            ) : (
              // The title on the top half: a stamp goes on the bottom one.
              // It starts below NOVO and the number at the top corners and
              // stops above the seals at the foot (#1238).
              <span className="line-clamp-4 self-start pt-6.5 text-center text-title-s text-balance hyphens-auto [overflow-wrap:break-word]">
                {film.title}
              </span>
            )}
          </AppLink>
        }
      />
      <PlaybackBar fraction={fraction} />
      {stamp && <PosterStamp stamp={stamp} everyone={everyone} cover={cover} />}
      <CornerMarks film={film} />
    </div>
  )
}

/** TROCAR or JÁ VI over the poster, with who saw it unless everyone
 * did. */
function PosterStamp({
  stamp,
  everyone,
  cover,
}: {
  stamp: Stamp
  everyone: boolean
  cover: boolean
}) {
  const { card } = BILLBOARD
  return (
    <Sticker
      kind={stamp.kind === 'swap' ? 'swap' : 'seen'}
      // As wide as the case and 4px a side, the turn adding the rest of a
      // sticker's 9px: the label and the dots wrap rather than spill past
      // the card's padding on a phone's 112px case (#351).
      className={`absolute left-1/2 inline-flex w-max max-w-[calc(100%+8px)] -translate-x-1/2 flex-wrap items-center justify-center gap-xs text-center ${cover ? 'top-[40%]' : 'top-[62%]'}`}
    >
      {stamp.kind === 'swap'
        ? card.swapStamp
        : stamp.kind === 'seen'
          ? card.seenStamp
          : card.seenBeforeStamp}
      {stamp.kind !== 'swap' && (!everyone || stamp.kind === 'seenBefore') && (
        <>
          <span aria-hidden="true" className="inline-flex gap-0.5">
            {stamp.who.map((p) => (
              <Avatar key={p.slug} person={p} />
            ))}
          </span>
          <span className="sr-only">
            {(stamp.kind === 'seen'
              ? card.seenStampWho
              : card.seenBeforeStampWho)(stamp.who.map((p) => p.label))}
          </span>
        </>
      )}
    </Sticker>
  )
}

/** What sticks out of the case's corners: the price sticker and the
 * Aposta's stamp. NOVO is on the title's row (#1409). */
function CornerMarks({ film }: { film: BillboardFilm }) {
  const { card } = BILLBOARD
  return (
    <>
      {film.bet && (
        <>
          <BetStamp className="absolute bottom-[17px] -left-sm">
            {card.bet}
          </BetStamp>
          <span className="sr-only">{card.betHint}</span>
        </>
      )}
      {/* The title says the number to a screen reader (#1093). */}
      <span aria-hidden="true" className="absolute -top-[9px] -left-[9px]">
        <PriceSticker>{film.position}</PriceSticker>
      </span>
    </>
  )
}

/** The title, after NOVO on a film that came in with this version (#380):
 * on the title's row, not over the poster's corner, where it covered both
 * (#1409). */
function TitleRow({
  film,
  id,
  level,
  onOpen,
}: {
  film: BillboardFilm
  id: string
  level: Level
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const Title = level === 3 ? 'h3' : 'h2'
  const kind = useTitleKind()
  const title = (
    // The anchor of a tape on the home (`#filme-…`): room above for the
    // card's padding, the price sticker and a gutter (#271).
    <FilmTitle
      as={Title}
      id={id}
      title={film.title}
      original={film.originalTitle}
      href={titlePath(film.id, kind)}
      onClick={onOpen}
      before={<span className="sr-only">{film.position} </span>}
      titleClassName="scroll-mt-24 text-title-m"
    />
  )
  if (!film.new) return title
  return (
    <div className="flex min-w-0 items-start gap-sm">
      <NewSticker className="mt-xs shrink-0" />
      {title}
    </div>
  )
}

/** The film's chips and its ClassInd badge (#572), then the IMDb as a
 * linked chip. In a Session with a child, the badge is the rating that
 * let the film in, with where it came from (#1094). */
function BillboardCardChips({ film }: { film: BillboardFilm }) {
  const { card } = BILLBOARD
  return (
    <div className="flex flex-wrap items-center gap-x-xs">
      {film.chips.map((chip) => (
        <Chip key={chip}>{chip}</Chip>
      ))}
      {film.childRating ? (
        <span className="inline-flex items-center gap-xs">
          <AgeRating rating={film.childRating.rating} />
          <span className="text-caption text-fg-2">
            {ratingOrigin(film.childRating.from)}
          </span>
        </span>
      ) : (
        film.details.ageRating && <AgeRating rating={film.details.ageRating} />
      )}
      <AppLink
        href={film.imdbUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={LINK_CHIP}
      >
        <span className={LINK_CHIP_FACE}>
          {card.imdb(film.imdbRatingText, film.votesText)}
        </span>
      </AppLink>
    </div>
  )
}

/** A film the Falta let in by relaxing a Restrição (#358) says what puts
 * it outside the request, with the alert mark the Falta's notice carries
 * (#1229): the label above still says what was asked. */
function OutsideRequest({ film }: { film: BillboardFilm }) {
  if (!film.outsideRequest) return null
  return (
    <p className="flex items-start gap-xs text-caption text-fg">
      <Icon name="alert" size={16} className="mt-px shrink-0 text-error" />
      <span>{BILLBOARD.card.outsideRequest(film.outsideRequest)}</span>
    </p>
  )
}

/** What the card says about the film besides the reasons: who put it
 * forward (#506), the Casa's Coleção (#656) and Lista (#502), none a Fato,
 * then its awards, curated lists and critics. */
function FilmNotes({ film }: { film: BillboardFilm }) {
  const notes = [film.nomination, film.collection, film.householdList]
  const facts = [
    ...(film.awards ?? []),
    ...(film.curatedLists ?? []),
    ...(film.critics ?? []),
  ]
  return (
    <>
      {notes.map(
        (note) =>
          note && (
            <p key={note} className="text-caption text-fg">
              {note}
            </p>
          ),
      )}
      {facts.length > 0 && (
        <ul className="text-caption text-fg-2">
          {facts.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </>
  )
}

/** The synopsis, in English when TMDB has no pt-BR one (#385): a screen
 * reader reads it in English. */
function Synopsis({ film }: { film: BillboardFilm }) {
  if (!film.synopsis) return null
  return (
    <p
      lang={film.synopsisLanguage}
      className="max-w-[60ch] text-body-m text-pretty"
    >
      {film.synopsis}
    </p>
  )
}

/** The closed card's header (#934): the title, a Série's seasons, the
 * chips and who put the film forward (#506), the short line that says why
 * it is there; the rest is in the fold. */
function CompactHeader({
  film,
  id,
  level,
  onOpen,
}: {
  film: BillboardFilm
  id: string
  level: Level
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <TitleRow film={film} id={id} level={level} onOpen={onOpen} />
      {film.show && <p className="text-caption text-fg-2">{film.show}</p>}
      <BillboardCardChips film={film} />
      <OutsideRequest film={film} />
      {film.nomination && (
        <p className="text-caption text-fg">{film.nomination}</p>
      )}
    </div>
  )
}

function Header({
  film,
  id,
  level,
}: {
  film: BillboardFilm
  id: string
  level: Level
}) {
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <TitleRow film={film} id={id} level={level} />
      <Synopsis film={film} />
      {film.show && (
        // A Série de TV (#512): its seasons and its episodes' runtime.
        <p className="text-caption text-fg-2">{film.show}</p>
      )}
      <BillboardCardChips film={film} />
      <OutsideRequest film={film} />
      <FilmNotes film={film} />
      <FilmDetails details={film.details} density="compact" />
    </div>
  )
}

/** Whether a film has any reason of its own to show. */
const hasReason = (film: BillboardFilm, without: readonly BillboardPerson[]) =>
  film.lines.length > 0 ||
  without.length > 0 ||
  film.predictedRatings.length > 0 ||
  Boolean(film.cautiousBetReason)

const lineKeyOf = (line: BillboardLine) =>
  `${line.people.join(' ')}:${line.text}`

type WhyProps = {
  film: BillboardFilm
  people: readonly BillboardPerson[]
  open: boolean
}

/** The card's reason, with no heading of its own (#1644): the reason
 * lines first, one per Presente (the engine gives each Presente one, the
 * section's Motivo first, else her strongest), else "sem fato", then the
 * Nota prevista. "Como chegamos nisso" stays in the film's sheet. The list
 * keeps "Por que cada um vai gostar" as its name for a screen reader. A
 * card with no reason of its own (no line, no Nota prevista, no cautious
 * Aposta) has no block: its section's title says it (#272). */
function Why({ film, people, open }: WhyProps) {
  const { card } = BILLBOARD
  const kind = useTitleKind()
  const known = byslug(people)
  const without = film.withoutFact.flatMap((slug) => known.get(slug) ?? [])
  if (!hasReason(film, without)) return null
  // An Aposta nobody has a Nota prevista for says so in one sentence
  // (#1349), not "sem fato sobre este filme" after the line of who has none.
  const betNone = film.bet && film.predictedRatings.length === 0
  const label = !open
    ? card.whyClosed
    : people.length === 1
      ? card.whyAlone
      : card.why
  const listed =
    Boolean(film.cautiousBetReason) ||
    film.lines.length > 0 ||
    without.length > 0
  return (
    <div className="col-span-2 flex flex-col gap-sm border-t border-line pt-lg min-[560px]:col-span-1 min-[560px]:col-start-2">
      {listed && (
        <ul aria-label={label} className="flex flex-col gap-2.25">
          {film.cautiousBetReason && (
            <li className="text-body-m text-fg-2">{film.cautiousBetReason}</li>
          )}
          {film.lines.map((line) => (
            <BillboardEvidence
              key={lineKeyOf(line)}
              line={line}
              people={known}
            />
          ))}
          {without.length > 0 && (
            <li className="text-body-m text-fg-2">
              {betNone
                ? card.betNone
                : card.withoutFact(namesOf(without), kind)}
            </li>
          )}
        </ul>
      )}
      <Predicted
        ratings={film.predictedRatings}
        people={people}
        explain={false}
      />
    </div>
  )
}

/** The stars and comments the Dono gave the film in this Session, kept
 * in sight after a redo and once it is closed (#272). */
function Notes({
  notes,
  marking,
}: {
  notes: BillboardNotes
  /** The Session takes marks: the stars are in their controls. */
  marking: boolean
}) {
  const { card } = BILLBOARD
  const stars = marking ? null : notes.stars
  if (stars === null && notes.comments.length === 0) return null
  return (
    <p className="col-span-2 flex flex-wrap items-center gap-x-sm gap-y-2xs text-caption text-fg-2 min-[560px]:col-span-1 min-[560px]:col-start-2">
      <span className="text-control-s uppercase">
        {marking ? card.notesComments : card.notes}
      </span>
      {stars !== null && (
        <span className="inline-flex items-center gap-xs">
          <span
            role="img"
            aria-label={card.notesStars(stars)}
            className="inline-flex text-mark-ink"
          >
            {Array.from({ length: stars }, (_, i) => (
              <CartazIcon key={i} name="star" className="size-4 fill-current" />
            ))}
          </span>
          <span aria-hidden="true">{card.notesStarsText(stars)}</span>
        </span>
      )}
      {notes.comments.map((comment) => (
        <q key={comment} className="text-fg">
          {comment}
        </q>
      ))}
    </p>
  )
}

/** Who marked Já vi, and who the engine knows saw it (#272); the poster's
 * stamp from them, or Trocar's. */
function stampOf(
  film: BillboardFilm,
  people: readonly BillboardPerson[],
  marks: FilmMarks | undefined,
): { seen: BillboardPerson[]; stamp: Stamp | null } {
  // A Já vi with no Nota is no mark (#1542).
  const marked = marks ? ratedSeen(marks) : []
  const seenBy = new Set([...marked, ...film.seen])
  const seen = people.filter((p) => seenBy.has(p.slug))
  const stamp: Stamp | null = marks?.swap
    ? { kind: 'swap' }
    : seen.length === 0
      ? null
      : marked.length > 0
        ? { kind: 'seen', who: seen }
        : { kind: 'seenBefore', who: seen }
  return { seen, stamp }
}

function openSheet(event: MouseEvent<HTMLAnchorElement>, open: () => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  open()
}

/** A film of the Cartaz. `marks` and `onChange` are absent when the
 * Session takes no reply (it has its Feedback). `level` 3 under a
 * section's title. */
function BillboardCard({
  film,
  whole = film,
  people,
  first,
  level = 2,
  marks,
  onChange,
}: {
  film: BillboardFilm
  /** The film with every line, those its section says once too: what the
   * film's sheet says (#1533). */
  whole?: BillboardFilm
  people: readonly BillboardPerson[]
  first: boolean
  level?: Level
  marks?: FilmMarks
  onChange?: (marks: FilmMarks) => void
}) {
  const { seen, stamp } = stampOf(film, people, marks)
  const marking = marks !== undefined && onChange !== undefined
  // The film's sheet, from the poster and title or on "Fatos de cada
  // um" (#1533); only while the card takes marks.
  const [sheet, setSheet] = useState<'top' | 'people' | null>(null)
  const hydrated = useHydrated()
  const body = usePageBody()
  const open =
    marking && hydrated
      ? (event: MouseEvent<HTMLAnchorElement>) =>
          openSheet(event, () => setSheet('top'))
      : undefined
  return (
    <article
      aria-labelledby={`filme-${film.id}`}
      data-swap={marks?.swap || undefined}
      className="group/card grid grid-cols-[112px_1fr] content-start gap-xl rounded-md border border-line bg-raised px-xl pt-2xl pb-xl min-[560px]:grid-cols-[160px_1fr] min-[900px]:grid-cols-[240px_1fr] min-[900px]:gap-x-2xl"
    >
      <Poster
        film={film}
        first={first}
        stamp={stamp}
        everyone={seen.length === people.length}
        onOpen={open}
      />
      {marking ? (
        <>
          <ClosedCard
            film={film}
            people={people}
            level={level}
            marks={marks}
            onChange={onChange}
            onOpen={open}
            onFacts={() => setSheet('people')}
          />
          {sheet !== null &&
            body !== null &&
            // Out of the Cartaz's form: the page in it posts forms of its
            // own, never nested in the reply's.
            createPortal(
              <SessionFilmSheet
                id={film.id}
                presentes={{ people, sheet: whole }}
                section={sheet === 'people' ? 'people' : undefined}
                onClose={() => setSheet(null)}
                actions={
                  <>
                    <SheetMarks
                      film={film}
                      people={people}
                      marks={marks}
                      onChange={onChange}
                    />
                    <CardWantedToggle film={film.id} className="" />
                  </>
                }
              />,
              body,
            )}
        </>
      ) : (
        <OpenCard film={film} people={people} level={level} marks={marks} />
      )}
    </article>
  )
}

/** A room may look at the catalog, never the Dono's tabs or the notes
 * behind the dialog. Closing it restores focus without navigating away. */
function GroupExplanation({ film }: { film: BillboardFilm }) {
  const session = useContext(GroupSession)
  const [open, setOpen] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useModal(dialog, open)
  if (!session) return null
  return (
    <>
      <button
        type="button"
        className={buttonClass({
          variant: 'secondary',
          className:
            'col-span-2 min-[560px]:col-span-1 min-[560px]:col-start-2',
        })}
        onClick={() => setOpen(true)}
      >
        {groupWhy}
      </button>
      {open && (
        <dialog
          ref={dialog}
          aria-label={groupWhy}
          tabIndex={-1}
          onCancel={(event) => {
            event.preventDefault()
            setOpen(false)
          }}
          className="m-auto max-h-dvh w-full max-w-[720px] overflow-auto rounded-lg bg-raised p-xl text-fg backdrop:bg-raised"
        >
          <div className="flex flex-col gap-lg">
            <button
              type="button"
              className={buttonClass({ variant: 'secondary' })}
              onClick={() => setOpen(false)}
            >
              Voltar ao Cartaz
            </button>
            <h2 className="text-title-l">{film.title}</h2>
            <h3 className="text-title-m">{groupWhy}</h3>
            {groupReasons(film, session).map((line) => (
              <p className="text-body-m" key={line}>
                {line}
              </p>
            ))}
            <details>
              <summary className="min-h-touch cursor-pointer text-control-m text-brand-ink">
                Ver detalhes
              </summary>
              <div className="flex flex-col gap-lg">
                <Synopsis film={film} />
                <BillboardCardChips film={film} />
                <FilmDetails details={film.details} />
                {film.watchProviders && (
                  <WatchProvidersBlock providers={film.watchProviders} />
                )}
                {film.trailer && (
                  <TrailerPlayer trailer={film.trailer} title={film.title} />
                )}
              </div>
            </details>
          </div>
        </dialog>
      )}
    </>
  )
}

/** Everything about the film, as a told Session (or one that takes no
 * reply) shows it. */
function OpenCard({
  film,
  people,
  level,
  marks,
}: {
  film: BillboardFilm
  people: readonly BillboardPerson[]
  level: Level
  marks: FilmMarks | undefined
}) {
  return (
    <>
      <Header film={film} id={`filme-${film.id}`} level={level} />
      {people.length > 1 && <GroupExplanation film={film} />}
      <Extras film={film} />
      <Why film={film} people={people} open={marks !== undefined} />
      {film.notes && <Notes notes={film.notes} marking={marks !== undefined} />}
      {film.reactions && (
        <ChosenReactions
          reactions={film.reactions}
          people={people}
          level={level}
        />
      )}
    </>
  )
}

/** The trailer, the Lista da Casa's toggle and where to watch, each on
 * its own row. */
function Extras({ film }: { film: BillboardFilm }) {
  return (
    <>
      {film.trailer && (
        <div className="col-span-2 min-[560px]:col-span-1 min-[560px]:col-start-2">
          <TrailerPlayer trailer={film.trailer} title={film.title} />
        </div>
      )}
      <CardWantedToggle film={film.id} />
      {film.watchProviders && (
        <div className="col-span-2 border-t border-line pt-lg min-[560px]:col-span-1 min-[560px]:col-start-2">
          <WatchProvidersBlock providers={film.watchProviders} />
        </div>
      )}
    </>
  )
}

type ClosedCardProps = {
  film: BillboardFilm
  people: readonly BillboardPerson[]
  level: Level
  marks: FilmMarks
  onChange: (marks: FilmMarks) => void
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void
  onFacts: () => void
}

/** The closed card of a Session that takes a reply (#934): the head, the
 * reason and Trocar, Já vi and "Fatos de cada um" (#1533). The stars and
 * comments of an earlier version stay in sight (#272). */
function ClosedCard({
  film,
  people,
  level,
  marks,
  onChange,
  onOpen,
  onFacts,
}: ClosedCardProps) {
  return (
    <>
      <CompactHeader
        film={film}
        id={`filme-${film.id}`}
        level={level}
        onOpen={onOpen}
      />
      {people.length > 1 && <GroupExplanation film={film} />}
      <Why film={film} people={people} open />
      {/* What the Session says of it, which the film sheet does not: the
          Coleção and the Lista da Casa (#1533). */}
      {[film.collection, film.householdList].map(
        (note) =>
          note && (
            <p
              key={note}
              className="col-span-2 text-caption text-fg min-[560px]:col-span-1 min-[560px]:col-start-2"
            >
              {note}
            </p>
          ),
      )}
      {film.notes && <Notes notes={film.notes} marking />}
      <FilmMarksControls
        film={film}
        people={people}
        marks={marks}
        onChange={onChange}
        onFacts={onFacts}
      />
    </>
  )
}

// What a tag Restrição took out of the top (#538), on an open Cartaz: a folded strip per Restrição ("3 tirados por
// nada triste: 50/50 (deprimente), ..."), and inside it "Trazer de volta" per film. Pressing it marks the film;
// Enviar sends `trazer: <id>`, and the redo brings the film back at the end of the list, keeping the rest. Nothing
// when the version took nothing out or the Session is closed.

type BillboardRemovedProps = {
  billboard: BillboardModel
  /** The films marked to come back. */
  bringBack: readonly string[]
  onChange: (bringBack: string[]) => void
}

/** The marks with `id` toggled, in the order pressed. */
const toggled = (bringBack: readonly string[], id: string) =>
  bringBack.includes(id)
    ? bringBack.filter((other) => other !== id)
    : [...bringBack, id]

function RemovedStrip({
  billboard,
  bringBack,
  onChange,
}: BillboardRemovedProps) {
  if (!billboard.open || !billboard.removed?.length) return null
  const back = new Set(bringBack)
  return (
    <div className="flex flex-col gap-xs">
      {billboard.removed.map((group) => (
        <details
          key={group.constraint}
          className="rounded-md border border-line bg-raised px-md py-xs text-caption text-fg"
        >
          {/* The Cartaz's fold: 44px, the chevron turned up open (#1359). */}
          <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm text-pretty [&::-webkit-details-marker]:hidden">
            {REMOVED.line(group.text, group.films)}
            <InlineIcon
              name="chevron"
              className="size-[18px] shrink-0 text-fg-2 transition-[rotate] [details[open]>summary>&]:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <ul className="mt-xs flex flex-col gap-xs">
            {group.films.map((film) => {
              const on = back.has(film.id)
              return (
                <li
                  key={film.id}
                  className="flex items-center justify-between gap-md"
                >
                  <span>
                    {film.title}
                    {film.tag !== null && (
                      <span className="text-fg-2"> ({film.tag})</span>
                    )}
                  </span>
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={REMOVED.bringBackLabel(film.title)}
                    onClick={() => onChange(toggled(bringBack, film.id))}
                    className={buttonVariants({ variant: 'option' })}
                  >
                    {on ? REMOVED.brought : REMOVED.bringBack}
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="mt-sm mb-xs text-fg-2">{REMOVED.hint}</p>
        </details>
      ))}
    </div>
  )
}

/** The strip at the top of the Cartaz: the Falta [shortfall] (#357), when
 * fewer films passed than asked or a Restrição was relaxed to fill the list
 * ("Acabaram os parecidos com Home Alone; entraram 3 de antes de 1990"),
 * and then the Recomendação's warnings, each once (#550): a Veto the
 * request lifted, a Clima outside the vocabulary, a source without its key.
 * Nothing without either, or once the Session is closed. A source with
 * no key is said in plain words, without its variable (#1036); OMDb's,
 * in a Session with a child, as the child's rule (#1094).
 *
 * The Falta is an `alert` notice (#1229): the request's label above still
 * says what was asked, and the list does not match it. When a card came
 * in from outside the request, it says the cards are marked. */
function ShortfallStrip({ billboard }: { billboard: BillboardModel }) {
  const warnings = warningsOf(billboard, false)
  if (!billboard.open || (!billboard.shortfall && warnings.length === 0))
    return null
  const marked = billboard.films.some((film) => film.outsideRequest)
  return (
    <div className="flex flex-col gap-xs">
      {billboard.shortfall && (
        <Notice tone="alert">
          {billboard.shortfall}
          {marked && ` ${BILLBOARD.shortfallMarked}`}
        </Notice>
      )}
      {warnings.length > 0 && <Warnings warnings={warnings} />}
    </div>
  )
}

/** The warnings about the server's setup (a source with no key, one that
 * did not answer), at the Cartaz's foot (#1407): they are no fact of the
 * night, and on top they pushed the films down. */
function SetupStrip({ billboard }: { billboard: BillboardModel }) {
  const warnings = warningsOf(billboard, true)
  if (!billboard.open || warnings.length === 0) return null
  return <Warnings warnings={warnings} />
}

/** The version's warnings in plain words: the setup's or the night's. */
const warningsOf = (billboard: BillboardModel, setup: boolean) =>
  plainWarnings(
    (billboard.warnings ?? []).filter((w) => isSetupWarning(w) === setup),
    childLimitOf(billboard.request),
  )

function Warnings({ warnings }: { warnings: readonly string[] }) {
  return (
    <Notice>
      {warnings.map((warning) => (
        <span key={warning} className="block">
          {warning}
        </span>
      ))}
    </Notice>
  )
}

// The pieces of the Cartaz above the cards (DESIGN.md, Legenda, Força and "Saiu da prateleira"). The Força's dots are
// the app's one mark, `StrengthMark` of `ds/evidence-line.tsx` (#1216).

/** The three Forças in words, behind a "?" (#272): the Presentes are in
 * the page's head, and the key is for who asks. A tap outside or Esc
 * closes it, and so does opening another of the head's popovers
 * (`ds/dismiss.ts`). On a phone it spans the window less its gutters,
 * under the "?": it never falls off the screen (#966). */
function Legend() {
  const kind = useTitleKind()
  return (
    <details
      ref={closeOnOutside}
      name={HEAD_POPOVERS}
      className="group/legend relative self-end"
    >
      <summary
        aria-label={BILLBOARD.legend}
        className="grid size-touch cursor-pointer list-none place-items-center rounded-full border border-line bg-raised text-control-m text-fg [&::-webkit-details-marker]:hidden"
      >
        ?
      </summary>
      <div className="fixed inset-x-2xl z-20 mt-xs rounded-md border border-line bg-raised p-lg sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:w-max sm:max-w-[320px]">
        <LegendKey kind={kind} />
      </div>
    </details>
  )
}

/** The key itself: what the dots and the "pesa contra" say. Behind the
 * Cartaz's "?" (`Legend`) and, on the Session's page, a row of the head's
 * ⋯ menu (#1509). */
export function LegendKey({ kind }: { kind: TitleKind }) {
  return (
    <div className="flex flex-col gap-sm text-caption text-fg-2">
      <p>{BILLBOARD.legendLead}</p>
      <ul className="flex flex-col gap-xs">
        {(['strong', 'moderate', 'weak'] as const).map((level) => (
          <li key={level} className="inline-flex items-center gap-sm">
            <StrengthMark strength={level} />
            {BILLBOARD.strength[level]}
          </li>
        ))}
      </ul>
      <p>
        <AgainstMark /> {BILLBOARD.againstLegend(kind)}
      </p>
    </div>
  )
}

/** What changed since the version she replied to (`since`, #1092), in
 * one line ("Refeito: 2 saíram, 2 novos."), with why each film left
 * behind "por quê", the title in the clerk's hand. Nothing on a first
 * version. `why`: the toast's "por quê" brought her here (#1217), so the
 * fold comes open, in view, with the focus on it. `focus`: the toast
 * closed with the focus in it (#1286), so the focus comes to the line,
 * where the toast's words still are, never lost to the page. */
export function Dropped({
  billboard,
  since,
  why = false,
  focus = false,
}: {
  billboard: BillboardModel
  since?: number
  why?: boolean
  focus?: boolean
}) {
  const { left, dropped, arrived } = redoneSince(billboard, since)
  const fold = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (why) fold.current?.scrollIntoView({ block: 'center' })
    if (why || focus) fold.current?.focus({ preventScroll: true })
  }, [why, focus])
  if (left === 0 && arrived === 0) return null
  const line = BILLBOARD.redone(left, arrived)
  if (dropped.length === 0)
    return (
      <p
        ref={(p) => {
          fold.current = p
        }}
        tabIndex={-1}
        className="text-caption text-fg-2 outline-none"
      >
        {line}
      </p>
    )
  return (
    <details open={why || undefined} className="text-caption text-fg-2">
      <summary
        ref={fold}
        className="flex min-h-touch cursor-pointer list-none flex-wrap items-center gap-x-sm [&::-webkit-details-marker]:hidden"
      >
        <span>{line}</span>
        <span className="font-semibold text-fg underline underline-offset-2">
          {BILLBOARD.redoneWhy}
        </span>
      </summary>
      <ul className="flex flex-col gap-2xs pb-xs">
        {dropped.map((d) => (
          <li key={d.id}>
            {BILLBOARD.dropped}{' '}
            <span className="text-body-m text-fg">{d.title}</span> ({d.reason})
          </li>
        ))}
      </ul>
    </details>
  )
}

/** How long the Refeito stays on its own (#1286), as the Filtros' toast. */
const REDONE_MS = 6000

/** Right after Enviar (#934): "Refeito: 2 saíram, 2 novos." in the house
 * toast (`ds/toast.tsx`), in the ok Notice's look (#1351), at the top of
 * the Cartaz's own bar, never a second bar stacked on it (#1449), so the
 * Dono sees the list changed wherever the page lands; it closes by itself
 * after a few seconds, held while the pointer or the focus is on it
 * (#1286). While it shows, the line on the Cartaz does not (#1217): its
 * "por quê" closes the toast and opens that line's fold. The focus comes
 * to it once, so a screen reader hears it (#1091). */
function RedoneToast({
  billboard,
  since,
  onClose,
  onWhy,
  docked = false,
}: {
  billboard: BillboardModel
  since?: number
  /** At the top of the Cartaz's Enviar bar (#1449). */
  docked?: boolean
  /** `focused`: the focus was in the toast as it closed (#1286). */
  onClose: (focused: boolean) => void
  onWhy: () => void
}) {
  const { left, dropped, arrived } = redoneSince(billboard, since)
  if (left === 0 && arrived === 0) return null
  return (
    <ToastRegion focusOnMount docked={docked}>
      <Toast
        tone="ok"
        message={BILLBOARD.redone(left, arrived)}
        action={dropped.length > 0 ? BILLBOARD.redoneWhy : undefined}
        onAction={onWhy}
        onClose={() => onClose(focusInToast())}
        closeAfter={REDONE_MS}
      />
    </ToastRegion>
  )
}

// The Cartaz [billboard] of a Session (`cartaz/__init__.py`, `cartaz.js`):
// the request on the shelf label, the legend, what left the previous
// version, a card per film under the title of its Motivo (#183; a Session
// from before has the cards alone) and, while the Session is open, the
// reply: the marks on each card and in its film's sheet, and the bar with
// what was marked and Enviar, stuck to the bottom while the Cartaz is on
// screen (#221), once something is marked (#1533). Changing the request is
// Editar o pedido, in the page's ⋯ (#1533): no acrescentar box here. It
// renders the engine's `billboardModel` and builds the text
// `answerBillboard` reads (`billboardText`).
//
// Enviar posts the text to `action`. The chat has no Cartaz of its own: the MCP sends the Dono the Link da Sessão,
// and she answers here (#899).

type BillboardProps = {
  fractions?: Record<string, number>
  billboard: BillboardModel
  /** Where Enviar posts the text (field `texto`): the web. */
  action?: string
  post?: {
    onSubmit: (event: FormEvent<HTMLFormElement>) => void
    busy: boolean
    sending: boolean
  }
  /** The marks of this version were sent: forget the kept ones. */
  sent?: boolean
  /** The acrescentar's words the web's reading did not take (#272): the
   * bar asks before anything is sent. `onEdit` puts the Dono back in the
   * acrescentar; `filters`, the ones read as a list filter, link to
   * `editRequest`, Editar o pedido filled with them (#1221). */
  unread?: Unread
  /** After the last film, on the web: "Contar como foi" (#272). */
  after?: ReactNode
  /** False when the page put the shelf label above already: the closed
   * Session opens with it, over the tape given back (#346). */
  request?: boolean
  /** False when the page put the "?" of the Forças beside its title
   * (#934). */
  legend?: boolean
  /** The page came back from Enviar: what changed shows in a toast at
   * the top of the window (#934), and in the line over the list, only
   * then (#1092). */
  justSent?: boolean
  /** The version her reply answered: what changed counts from it
   * (#1092). */
  since?: number
  /** The page said the redo in its own notice: no Refeito here (#1407). */
  redoSaid?: boolean
}

/** Another tab changed the storage. */
const subscribe = (changed: () => void) => {
  window.addEventListener('storage', changed)
  return () => window.removeEventListener('storage', changed)
}

/** The marks: what the server's page had (none, no storage); in the
 * browser, the kept ones until the Dono changes one; none once sent. */
function useMarks(
  billboard: BillboardModel,
  sent: boolean,
  onChange?: () => void,
) {
  const kept = useSyncExternalStore(
    subscribe,
    () => (sent ? null : storedMarks(billboard)),
    () => null,
  )
  const [edited, setEdited] = useState<Marks | null>(null)
  const marks = edited ?? parseMarks(kept, billboard)

  useEffect(() => {
    if (sent) forgetMarks(openStorage(), billboard)
  }, [billboard, sent])

  const change = (next: Marks) => {
    onChange?.()
    setEdited(next)
    saveMarks(openStorage(), billboard, next)
  }
  return { marks, change }
}

/** The shelf label of the night, with the Painel on its line (`after`),
 * and the Dono's note, unless it only says the label again (#1407). What
 * she added since is no longer on it: the redo that used it said it
 * (#1407). Who came is not on it either: the page's head names them
 * (#1589). Nothing asked and no note, no label. */
export function BillboardRequest({
  billboard,
  after,
}: {
  billboard: BillboardModel
  after?: ReactNode
}) {
  const items = askedParts(billboard.request)
  const speech = billboard.request.speech
  const note = speech && !repeatsLabel(speech, items) ? speech : null
  if (items.length === 0 && note === null && after === undefined) return null
  return <ShelfLabel items={items} note={note} after={after} />
}

/** The marks and the status line over them: a new mark clears it (#272,
 * #277). */
function useReplyMarks(billboard: BillboardModel, sent: boolean) {
  const [message, setMessage] = useState('')
  const { marks, change } = useMarks(billboard, sent, () => setMessage(''))
  return { message, setMessage, marks, change }
}

/** Enviar posts only a reply: with no mark, the status line says so. */
const submitOf =
  (
    text: string,
    post: BillboardProps['post'],
    setMessage: (m: string) => void,
  ) =>
  (event: FormEvent<HTMLFormElement>) => {
    if (hasMarks(text)) {
      post?.onSubmit(event)
      return
    }
    event.preventDefault()
    setMessage(BILLBOARD.reply.nothing)
  }

function barMarks(billboard: BillboardModel, marks: Marks) {
  return {
    summary: BILLBOARD.reply.summary(
      { ...markCounts(billboard, marks), mood: false },
      titleKind(billboard),
    ),
    moods: otherMoods(billboard, marks),
    panel: movedPanelWords(billboard, marks),
  }
}

/** The marks, the text they make and its sending. */
function useBillboard({ billboard, sent = false, post }: BillboardProps) {
  const { message, setMessage, marks, change } = useReplyMarks(billboard, sent)
  const text = replyText(billboard, marks)
  return {
    message,
    marks,
    change,
    text,
    submit: submitOf(text, post, setMessage),
  }
}

type Reply = ReturnType<typeof useBillboard>

export function Billboard(props: BillboardProps) {
  return (
    <BillboardKind value={titleKind(props.billboard)}>
      <PlaybackFractions value={props.fractions ?? {}}>
        <KindedBillboard {...props} />
      </PlaybackFractions>
    </BillboardKind>
  )
}

/** The Dono still answers the Cartaz: it is open, has films and its Hoje
 * é este is not confirmed (#966: the Votos closed, so Trocar, Já vi and
 * Enviar no longer apply). */
const isReplying = (billboard: BillboardModel) =>
  billboard.open &&
  billboard.films.length > 0 &&
  billboard.tonight?.confirmed !== true

/** The Cartaz, inside its kind's words (#804). */
function KindedBillboard(props: BillboardProps) {
  const { billboard } = props
  const reply = useBillboard(props)
  const { marks } = reply
  const replying = isReplying(billboard)
  const body = <BillboardBody {...props} reply={reply} replying={replying} />
  if (!replying) return body
  return (
    <>
      <ReplyForm
        action={props.action}
        onSubmit={reply.submit}
        text={reply.text}
        addition={marks.addition}
        busy={props.post?.busy}
      >
        <InReplyForm.Provider value>{body}</InReplyForm.Provider>
      </ReplyForm>
      <CardWantedForms films={billboard.films.map((film) => film.id)} />
    </>
  )
}

/** The page: the shelf, and the bar while the Dono can answer. */
function BillboardBody({
  billboard,
  post,
  unread,
  after,
  request = true,
  legend = true,
  justSent = false,
  since,
  redoSaid = false,
  reply,
  replying,
}: BillboardProps & { reply: Reply; replying: boolean }) {
  const { marks } = reply
  // The bar only once something is marked (#1533), or while it has
  // something to say: a send that runs, a question about the words.
  const barred =
    replying &&
    (hasMarks(reply.text) ||
      Boolean(post?.sending) ||
      unread !== undefined ||
      reply.message !== '')
  const redone = useRedone(billboard, justSent && !redoSaid, since, {
    busy: post?.busy,
    addition: marks.addition,
    docked: barred,
  })
  // What was marked, in a sentence ("1 trocado e 1 já visto"); the Clima
  // apart, in bold.
  const bar = barred && (
    <ReplyBar
      {...barMarks(billboard, marks)}
      message={
        post?.sending && redoesList(billboard, marks)
          ? BILLBOARD.reply.redoing
          : reply.message
      }
      sending={post?.sending}
      unread={unread}
      addition={marks.addition}
      ready={hasMarks(reply.text)}
      notice={redone.toast}
    />
  )
  return (
    <div className="flex flex-col gap-2xl">
      <PageTop
        billboard={billboard}
        shelf={
          <Shelf
            billboard={billboard}
            replying={replying}
            marks={marks}
            change={reply.change}
            onEditAddition={unread?.change}
          />
        }
        after={after}
        request={request}
        legend={legend}
        redone={redone.line}
      />
      {bar || redone.toast}
    </div>
  )
}

/** The answer as a form: the text and the acrescentar go hidden, and the
 * page's post disables it while busy. */
function ReplyForm({
  action,
  onSubmit,
  text,
  addition,
  busy,
  children,
}: {
  action: string | undefined
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  text: string
  addition: string
  busy: boolean | undefined
  children: ReactNode
}) {
  return (
    <MutationForm
      submit={replySubmit}
      values={{ texto: text, acrescentar: addition }}

      action={action}
      onSubmit={onSubmit}
      aria-label={BILLBOARD.label}
    >
      {busy === undefined ? (
        children
      ) : (
        <fieldset className="min-w-0" disabled={busy}>
          {children}
        </fieldset>
      )}
    </MutationForm>
  )
}

/** Whether the page runs its script: the server's page has none. */
const billboardNoStore = () => () => {}

/** The Refeito after her own Enviar (#934), said once (#1217): the toast
 * once the page runs its script, and the line over the list only when no
 * toast shows (before the script, after Fechar, or through the toast's
 * "por quê", which opens the line's fold). The toast belongs to the
 * version that made it (#1286): it closes by itself after a few seconds,
 * as soon as she types in the acrescentar or sends again (#1351). While
 * she answers it sits at the top of the Enviar bar, never a second bar
 * stacked on it (#1449); the line stays for who wants it. */
function useRedone(
  billboard: BillboardModel,
  justSent: boolean,
  since: number | undefined,
  {
    busy,
    addition,
    docked,
  }: { busy: boolean | undefined; addition: string; docked: boolean },
) {
  const [state, setState] = useState<{
    version: number
    toast: 'shown' | 'closed' | 'why' | 'focus'
  }>({ version: billboard.version, toast: 'shown' })
  const toast = state.version === billboard.version ? state.toast : 'shown'
  const set = (next: 'closed' | 'why' | 'focus') =>
    setState({ version: billboard.version, toast: next })
  // The acrescentar as the toast found it: her typing closes it (#1351).
  const [typed, setTyped] = useState(addition)
  const typing = addition !== typed
  if (typing) setTyped(addition)
  // Her next send closes it: what it said is about the list she answers.
  if ((busy || typing) && toast === 'shown')
    set(focusInToast() ? 'focus' : 'closed')
  const scripted = useSyncExternalStore(
    billboardNoStore,
    () => true,
    () => false,
  )
  const shown = billboard.open && justSent && scripted && toast === 'shown'
  return {
    toast: shown ? (
      <RedoneToast
        key={billboard.version}
        billboard={billboard}
        since={since}
        docked={docked}
        onClose={(focused) => set(focused ? 'focus' : 'closed')}
        onWhy={() => set('why')}
      />
    ) : null,
    line:
      justSent && !shown
        ? { since, why: toast === 'why', focus: toast === 'focus' }
        : null,
  }
}

/** The web: the request beside the legend, what left, the shelf and what
 * comes after it. */
function PageTop({
  billboard,
  shelf,
  after,
  request,
  legend,
  redone,
}: {
  billboard: BillboardModel
  /** Right after her own Enviar, what changed since the version she
   * answered (#1092); null otherwise: the line does not stay. */
  redone: { since?: number; why: boolean; focus: boolean } | null
  shelf: ReactNode
  after: ReactNode
  request: boolean
  legend: boolean
}) {
  return (
    <>
      {/* Nothing above the list (a told Session, no Painel, no Falta)
          leaves no empty band between two of the page's gaps (#1238). */}
      <div className="flex flex-col gap-xs empty:hidden">
        {/* One row (#934): the films come first on a phone's screen. The
            Painel's line is in the page's ⋯ (#1533). */}
        {(request || legend) && (
          <div className="flex items-start justify-between gap-md">
            {request && <BillboardRequest billboard={billboard} />}
            {legend && (
              <div className="flex shrink-0 items-center gap-sm">
                <Legend />
              </div>
            )}
          </div>
        )}
        <ShortfallStrip billboard={billboard} />
        {billboard.open && redone && (
          <Dropped
            billboard={billboard}
            since={redone.since}
            why={redone.why}
            focus={redone.focus}
          />
        )}
      </div>
      {shelf}
      {after}
      {/* The server's setup is no fact of the night: at the foot (#1407). */}
      <SetupStrip billboard={billboard} />
    </>
  )
}

type ShelfProps = {
  billboard: BillboardModel
  replying: boolean
  marks: Marks
  change: (next: Marks) => void
  onEditAddition?: () => void
}

/** The shelf: why it is empty, what the Restrições took out, "Nada
 * agradou?", the Filme escolhido and the cards. */
function Shelf({
  billboard,
  replying,
  marks,
  change,
  onEditAddition,
}: ShelfProps) {
  const empty = billboard.films.length === 0
  return (
    <>
      {empty && (
        <p className="text-fg-2">{BILLBOARD.empty(titleKind(billboard))}</p>
      )}
      {replying && (
        <>
          <RemovedStrip
            billboard={billboard}
            bringBack={marks.bringBack ?? []}
            onChange={(bringBack) => change({ ...marks, bringBack })}
          />
          <AskRequest
            billboard={billboard}
            marks={marks}
            onAddition={(addition) => {
              onEditAddition?.()
              change({ ...marks, addition })
            }}
            onMoods={(moods) => change({ ...marks, moods })}
          />
        </>
      )}
      <ChosenFilm chosen={billboard.chosen} people={billboard.attendees} />
      <GroupSession value={billboard}>
        <Cards
          billboard={billboard}
          replying={replying}
          marks={marks}
          change={change}
        />
      </GroupSession>
    </>
  )
}

type Film = BillboardModel['films'][number]

/** A film without the lines and the "sem fato" its section says once. */
const withoutShared = (
  film: Film,
  shared: ReadonlySet<string>,
  without: ReadonlySet<string>,
) =>
  shared.size === 0 && without.size === 0
    ? film
    : {
        ...film,
        lines: film.lines.filter((l) => !shared.has(lineKey(l))),
        withoutFact: film.withoutFact.filter((slug) => !without.has(slug)),
      }

/** A film's marks changed: Trocar follows a Já vi with `unseen`. */
const filmChange =
  (
    billboard: BillboardModel,
    marks: Marks,
    change: (next: Marks) => void,
    film: Film,
  ) =>
  (next: FilmMarks) =>
    change({
      ...marks,
      films: {
        ...marks.films,
        [film.id]: withSwap(
          marksOf(marks, film.id),
          next,
          billboard.request.unseen,
        ),
      },
    })

/** The lines a section's films share, said once above them, and its
 * Motivo's reason: the shared lines that do not weigh against. */
function sectionLines(films: readonly Film[]) {
  const shared = sharedLines(films)
  const without = sharedWithoutFact(films)
  return {
    shared,
    without,
    own: new Set(shared.map(lineKey)),
    none: new Set(without),
    reason: shared.filter((line) => !line.against),
  }
}

type CardsProps = {
  billboard: BillboardModel
  /** The cards take marks (`isReplying`). */
  replying: boolean
  marks: Marks
  change: (next: Marks) => void
}

/** A card per film, under the section of its Motivo when there are
 * sections. */
function Cards({ billboard, replying, marks, change }: CardsProps) {
  const grouped = billboard.sections.length > 0
  const byId = new Map(billboard.films.map((film) => [film.id, film]))
  const card = (film: Film) => (
    <BillboardCard
      key={film.id}
      film={film}
      // The film's sheet says every line, the section's too (#1533).
      whole={byId.get(film.id) ?? film}
      people={billboard.attendees}
      first={film.id === billboard.films[0]?.id}
      level={grouped ? 3 : 2}
      marks={replying ? marksOf(marks, film.id) : undefined}
      onChange={
        replying ? filmChange(billboard, marks, change, film) : undefined
      }
    />
  )
  if (!grouped) return <>{billboard.films.map((film) => card(film))}</>
  // Each Motivo's reason: the lines for it its sections share, so a
  // section that comes back ("Também ...") finds the one said above (#346).
  const reasons = new Map<string, BillboardLine[]>()
  return (
    <>
      {billboard.sections.map((section) => {
        const films = section.films.flatMap((id) => byId.get(id) ?? [])
        const { shared, without, own, none, reason } = sectionLines(films)
        if (reason.length > 0 && !reasons.has(section.title))
          reasons.set(section.title, reason)
        return (
          <Section
            key={section.films[0]}
            section={section}
            link={sectionLink(films)}
            shared={shared}
            without={without}
            people={billboard.attendees}
          >
            {films.map((film) =>
              card(
                withReason(
                  withoutShared(film, own, none),
                  // Said under this section's title already: not again.
                  reason.length > 0 ? [] : (reasons.get(section.title) ?? []),
                ),
              ),
            )}
          </Section>
        )
      })}
    </>
  )
}

/** A card whose own lines all weigh against it says its Motivo's reason
 * too (#346): read alone, it shows why it is on the shelf. Only in a
 * section that comes back; its own section says the reason above its
 * cards. */
const withReason = (film: Film, reason: readonly BillboardLine[]): Film =>
  reason.length > 0 &&
  film.lines.length > 0 &&
  film.lines.every((line) => line.against)
    ? { ...film, lines: [...reason, ...film.lines] }
    : film

/** A section by Motivo (DESIGN.md, Seção do Cartaz): the title beside a 4px bar
 * in ink (the stamp's violet for the Aposta), "Também ..." when
 * the Motivo was above already (#966), and its cards. */
function Section({
  section,
  link,
  shared,
  without,
  people,
  children,
}: {
  section: BillboardModel['sections'][number]
  /** The one elo its films' reasons go through, for the short title. */
  link: LineLink | null
  shared: readonly BillboardLine[]
  without: readonly string[]
  people: readonly BillboardPerson[]
  children: ReactNode
}) {
  const id = `secao-${section.films[0]}`
  const title = BILLBOARD.section.short(section.title, link)
  const bet = section.kind === 'bet'
  return (
    <section aria-labelledby={id} className="flex flex-col gap-lg">
      <h2
        id={id}
        className={`scroll-mt-24 text-title-l text-balance font-stretch-semi-condensed ${bet ? 'text-mark-ink' : 'text-fg'}`}
      >
        {section.again ? BILLBOARD.section.again(title, section.kind) : title}
      </h2>
      {(shared.length > 0 || without.length > 0) && (
        <SharedLines lines={shared} without={without} people={people} />
      )}
      {children}
    </section>
  )
}

/** The one elo the lines for a section's films go through (#1644), the
 * lines against them left out; null with none or more than one. */
function sectionLink(films: readonly Film[]): LineLink | null {
  const links = new Set(
    films.flatMap((film) =>
      film.lines.filter((line) => !line.against).map(lineLink),
    ),
  )
  links.delete(null)
  const [only] = links
  return links.size === 1 && only !== undefined ? only : null
}

/** An Evidência line by what it says and whose it is. */
const lineKey = (line: BillboardLine) =>
  `${line.people.join(' ')}:${line.strength}:${line.against}:${line.text}`

/** The lines every film of a section has, when it has two films or more
 * (#272): said once under the title, so each card keeps what is its own. */
function sharedLines(
  films: readonly BillboardModel['films'][number][],
): BillboardLine[] {
  const [first, ...rest] = films
  if (!first || rest.length === 0) return []
  return first.lines.filter((line) =>
    rest.every((film) => film.lines.some((l) => lineKey(l) === lineKey(line))),
  )
}

/** The Presentes with no Fato about any film of a section of two films
 * or more (#272): said once with its shared lines, never lost with them. */
function sharedWithoutFact(
  films: readonly BillboardModel['films'][number][],
): string[] {
  const [first, ...rest] = films
  if (!first || rest.length === 0) return []
  return first.withoutFact.filter((slug) =>
    rest.every((film) => film.withoutFact.includes(slug)),
  )
}

/** The shared lines and who has no Fato, under a section's title, folded
 * into one line, "Fatos de cada um · 2", that opens them (#1589): the
 * section's title says the reason, and the first card comes up the
 * screen. Only who has no Fato, with no line, is that one line. */
function SharedLines({
  lines,
  without,
  people,
}: {
  lines: readonly BillboardLine[]
  without: readonly string[]
  people: readonly BillboardPerson[]
}) {
  const known = new Map(people.map((p) => [p.slug, p]))
  const absent = new Set(without)
  const nobody = people.filter((p) => absent.has(p.slug))
  const kind = useTitleKind()
  const none = nobody.length > 0 && (
    <li className="text-body-m text-fg-2">
      {BILLBOARD.sharedWithoutFact(BILLBOARD.names(nobody), kind)}
    </li>
  )
  if (lines.length === 0)
    return (
      <ul aria-label={BILLBOARD.shared} className="flex flex-col">
        {none}
      </ul>
    )
  return (
    <details className="group/shared">
      <summary className="flex min-h-touch cursor-pointer list-none items-center gap-xs text-control-s text-fg-2 [&::-webkit-details-marker]:hidden">
        <span>{BILLBOARD.sharedCount(lines.length)}</span>
        <InlineIcon
          name="chevron"
          className="size-4 shrink-0 transition-[rotate] group-open/shared:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <ul
        aria-label={BILLBOARD.shared}
        className="flex flex-col gap-2.25 pt-xs pl-md"
      >
        {lines.map((line) => (
          <BillboardEvidence key={lineKey(line)} line={line} people={known} />
        ))}
        {none}
      </ul>
    </details>
  )
}

// The example `/entrar` links to (#1178): one night's Cartaz, written here and nowhere else. The films, the Presentes
// and every line are made up (the fixture's world: Iara, Teo, Helena Prado), so no real Pessoa's taste and no real
// Sessão ever show to a visitor. The three films are the ones `/entrar` draws in its small Cartaz (`login.tsx`).

type ExampleLine = {
  /** Whose Evidência it is. */
  person: string
  strength: EvidenceStrength
  /** The engine's wording, without the name. */
  text: string
  source: string
}

type ExampleVote = {
  person: string
  /** Where she put the film in her Ordem ("1º"). */
  place: string
}

type ExampleFilm = {
  title: string
  /** Year, length and genres. */
  facts: readonly string[]
  /** Each Presente's Nota prevista; nobody is guessed. */
  predicted: readonly { person: string; value: string }[]
  lines: readonly ExampleLine[]
  /** The Presentes the app knows nothing of about this film. */
  withoutFact: readonly string[]
  votes: readonly ExampleVote[]
}

const FILMS: readonly ExampleFilm[] = [
  {
    title: 'Sal & Ferrugem',
    facts: ['2019', '1h52', 'Aventura', 'Comédia'],
    predicted: [
      { person: 'Iara', value: '8,6' },
      { person: 'Teo', value: '8,1' },
    ],
    lines: [
      {
        person: 'Iara',
        strength: 'strong',
        text: 'deu 10 de 10 a As Horas Lentas (2021), também de Helena Prado',
        source: 'Letterboxd da Iara',
      },
      {
        person: 'Teo',
        strength: 'moderate',
        text: 'dirigido por Helena Prado, como 2 filmes a que deu nota alta',
        source: 'Wikidata',
      },
    ],
    withoutFact: [],
    votes: [
      { person: 'Iara', place: '1º' },
      { person: 'Teo', place: '1º' },
    ],
  },
  {
    title: 'Jardim Suspenso',
    facts: ['2016', '1h38', 'Comédia', 'Romance'],
    predicted: [{ person: 'Iara', value: '7,9' }],
    lines: [
      {
        person: 'Teo',
        strength: 'moderate',
        text: 'está na lista do Letterboxd',
        source: 'Letterboxd do Teo',
      },
      {
        person: 'Iara',
        strength: 'moderate',
        text: 'deu 9 de 10 a Pequenos Milagres (2014); das 500 pessoas que deram 8 ou mais a ele, 62% fizeram o mesmo com este',
        source: 'MovieLens',
      },
    ],
    withoutFact: [],
    votes: [
      { person: 'Iara', place: '2º' },
      { person: 'Teo', place: '3º' },
    ],
  },
  {
    title: 'Cais 2',
    facts: ['2018', '1h45', 'Comédia'],
    predicted: [{ person: 'Teo', value: '8,3' }],
    lines: [
      {
        person: 'Teo',
        strength: 'strong',
        text: 'deu 9 de 10 a Cais (2015), da mesma série',
        source: 'Trakt do Teo',
      },
    ],
    withoutFact: ['Iara'],
    votes: [
      { person: 'Iara', place: '3º' },
      { person: 'Teo', place: '2º' },
    ],
  },
]

const EXAMPLE = {
  back: 'Entrar',
  overline: 'Exemplo',
  title: 'O Cartaz de uma noite',
  lead: 'É isto que o Finder responde quando alguém pede um filme: a lista, o porquê de cada um e os Votos de quem vai assistir. Esta noite é inventada, com filmes e pessoas que não existem.',
  /** The night's request, as the Cartaz says it. */
  request: {
    items: ['Iara e Teo', 'até 2h', 'pra rir', 'ninguém viu'],
    speech: 'uma comédia pra sexta, que a gente ainda não viu',
  },
  tonight: {
    label: 'Hoje é este',
    title: FILMS[0]!.title,
    reason: 'O que teve mais sins: Iara e Teo votaram sim.',
  },
  filmsLabel: 'Os filmes da noite',
  predicted: 'previsto',
  why: 'Por que cada um vai gostar',
  /** A Presente with no Fato about the film: said, never guessed. */
  withoutFact: (person: string) =>
    `${person}: sem fato sobre este filme. O Finder diz quando não sabe.`,
  votes: 'Votos',
  yes: 'sim',
  /** "Iara: sim, em 1º lugar", for a screen reader. */
  voteLabel: (vote: ExampleVote) =>
    `${vote.person}: sim, em ${vote.place} lugar`,
  dropped:
    'Saiu da lista: Sessão Maldita. Iara votou não, e um não basta para trocar o filme.',
  films: FILMS,
  cta: {
    title: 'Monte o Cartaz da sua noite',
    lead: 'Entre, diga quem vai ver e o clima, e o Finder responde assim, com o gosto de vocês.',
    signIn: 'Entrar com Google',
    /** For a Dono who opened the example logged in. */
    home: 'Ir para Hoje',
  },
} as const

// "Ver um exemplo", from `/entrar` (#1178): one night's Cartaz for a
// visitor to read before signing in, in the pieces the Cartaz is drawn
// with (the request's line, the film's number, the Evidência line with its
// Força and Fonte, the velvet "sim"). It is read-only: no Trocar, no Já vi,
// no vote to send, and every link leads out of it. Its night is made up
// here: it never reads a Pessoa or a Sessão, so
// the page needs no server and no Dono. The covers are the written ones,
// so it loads no image.

/** Hoje é este: the film the Votos led to, and why. */
function ExampleTonight() {
  const { tonight } = EXAMPLE
  return (
    <section
      aria-labelledby="exemplo-hoje"
      className="flex flex-col gap-1 rounded-md border border-line bg-raised p-4"
    >
      <h2 id="exemplo-hoje" className="text-overline text-fg-2 uppercase">
        {tonight.label}
      </h2>
      <p className="text-title-m font-stretch-condensed">{tonight.title}</p>
      <p className="text-body-m text-pretty text-fg-2">{tonight.reason}</p>
    </section>
  )
}

/** Each Presente's Voto on a film: her name, the velvet "sim" and where
 * she put it in her Ordem. */
function ExampleVotes({ votes }: { votes: readonly ExampleVote[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-overline text-fg-2 uppercase">{EXAMPLE.votes}</h4>
      <ul className="flex flex-wrap gap-x-4 gap-y-2">
        {votes.map((vote) => (
          <li key={vote.person} className="text-control-s">
            <span className="sr-only">{EXAMPLE.voteLabel(vote)}</span>
            <span
              aria-hidden="true"
              className="inline-flex items-center gap-1.5"
            >
              {vote.person}
              <Sticker kind="yes">{EXAMPLE.yes}</Sticker>
              <span className="text-fg-2 tabular-nums">{vote.place}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The "Por que" of a film: one Evidência line per Presente, then who the
 * app knows nothing of. */
function ExampleWhy({ film }: { film: ExampleFilm }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-title-s">{EXAMPLE.why}</h4>
      <ul className="flex flex-col gap-2">
        {film.lines.map((line) => (
          <EvidenceLine
            key={line.person}
            strength={line.strength}
            source={line.source}
          >
            <strong className="font-semibold">{line.person}</strong>
            {': '}
            <EvidenceText text={line.text} />
          </EvidenceLine>
        ))}
      </ul>
      {film.withoutFact.map((person) => (
        <p key={person} className="text-caption text-pretty text-fg-2">
          {EXAMPLE.withoutFact(person)}
        </p>
      ))}
    </div>
  )
}

/** One film of the list: its number and written cover, its facts, the
 * Nota prevista of whoever has one, the "Por que" and the Votos. */
function ExampleFilmCard({
  film,
  position,
}: {
  film: ExampleFilm
  position: number
}) {
  return (
    <li className="grid grid-cols-[88px_1fr] gap-x-4 gap-y-3 rounded-md border border-line bg-raised p-4 min-[900px]:grid-cols-[128px_1fr]">
      <BillboardExamplePoster
        title={film.title}
        className="self-start min-[900px]:row-span-2"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="flex items-start gap-2 text-title-m font-stretch-condensed">
          <PriceSticker compact>{position}</PriceSticker>
          <span className="min-w-0 text-balance">{film.title}</span>
        </h3>
        <p className="text-caption text-fg-2">{film.facts.join(' · ')}</p>
        {film.predicted.length > 0 && (
          <p className="text-control-s text-mark-ink tabular-nums">
            {[
              EXAMPLE.predicted,
              ...film.predicted.map((p) => `${p.person} ${p.value}`),
            ].join(' · ')}
          </p>
        )}
      </div>
      <div className="col-span-2 flex flex-col gap-4 min-[900px]:col-span-1 min-[900px]:col-start-2">
        <ExampleWhy film={film} />
        <ExampleVotes votes={film.votes} />
      </div>
    </li>
  )
}

/** What the visitor does next: the page's one velvet button. */
function ExampleNext({ signedIn }: { signedIn: boolean }) {
  const { cta } = EXAMPLE
  return (
    <section
      aria-labelledby="exemplo-entrar"
      className="flex flex-col items-start gap-3 border-t border-line pt-6"
    >
      <h2 id="exemplo-entrar" className="text-title-m">
        {cta.title}
      </h2>
      <p className="text-body-m text-pretty text-fg-2">{cta.lead}</p>
      <AppLink
        href={signedIn ? '/' : '/auth/google'}
        className={buttonClass({ className: 'w-full sm:w-auto' })}
      >
        {signedIn ? cta.home : cta.signIn}
      </AppLink>
    </section>
  )
}

export function BillboardExample({
  signedIn = false,
}: {
  /** A Dono opened it: the way out leads to Hoje, not to the sign-in. */
  signedIn?: boolean
}) {
  const { request } = EXAMPLE
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <BrandBar column="max-w-page" />
      <SessionFrame
        back={signedIn ? EXAMPLE.cta.home : EXAMPLE.back}
        backTo={signedIn ? '/' : '/entrar'}
      >
        <header className="flex flex-col gap-2">
          <p className="text-overline text-fg-2 uppercase">
            {EXAMPLE.overline}
          </p>
          <h1 className="text-display text-balance font-stretch-condensed">
            {EXAMPLE.title}
          </h1>
          <p className="text-body-m text-pretty text-fg-2">{EXAMPLE.lead}</p>
        </header>
        <ShelfLabel items={request.items} note={request.speech} />
        <ExampleTonight />
        <section
          aria-labelledby="exemplo-filmes"
          className="flex flex-col gap-3"
        >
          <h2 id="exemplo-filmes" className="text-title-m">
            {EXAMPLE.filmsLabel}
          </h2>
          <EvidenceKey />
          <ol className="flex flex-col gap-3">
            {EXAMPLE.films.map((film, index) => (
              <ExampleFilmCard
                key={film.title}
                film={film}
                position={index + 1}
              />
            ))}
          </ol>
          <p className="text-caption text-pretty text-fg-2">
            {EXAMPLE.dropped}
          </p>
        </section>
        <ExampleNext signedIn={signedIn} />
      </SessionFrame>
    </div>
  )
}
