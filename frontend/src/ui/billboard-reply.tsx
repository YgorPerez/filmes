import type { Billboard as BillboardModel } from '@filmes/engine'
import type { ReactNode } from 'react'
import { BILLBOARD } from './billboard.copy'
import { chosenMoods, type Marks } from './billboard-marks'
import { buttonVariants } from './session-actions'
import { KitIcon as Icon } from './kit/icon'
import { FIELD } from './kit/field'
import { Option } from './kit/option'

// The reply's pieces (DESIGN.md, Botão principal, Acrescentar and Barra
// de envio): the acrescentar box after the last film, with the Clima chips
// (#179) folded under "Mudar o clima"; and the bar that follows the Dono
// down the Cartaz with what she marked, the status line and Enviar (the
// screen's one orange button). The Cartaz (`billboard.tsx`) places them.

const { reply } = BILLBOARD

/** Enviar's id: the skip link in each card reaches it (#1091). */
const SEND_ID = 'enviar'

/** "Ir para Enviar", in a card after its marks: in the tab order only
 * once Enviar is on (something is marked on the Cartaz), and seen only
 * while focused. Enviar sits after the whole list, and a keyboard took
 * 47 Tabs to reach it (#1091). */
export function SkipToSend() {
  return (
    <a
      href={`#${SEND_ID}`}
      onClick={(event) => {
        event.preventDefault()
        document.getElementById(SEND_ID)?.focus()
      }}
      className="sr-only hidden self-start text-link text-ink-2 underline underline-offset-3 focus:not-sr-only focus:min-h-touch focus:items-center [form:has(#enviar:enabled)_&]:inline-flex"
    >
      {reply.skipToSend}
    </a>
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

/** The Clima chips: the version's on, and a tap asks for another Clima,
 * which redoes the whole list. */
function MoodChips({
  billboard,
  marks,
  onMoods,
}: {
  billboard: BillboardModel
  marks: Marks
  onMoods: (moods: string[]) => void
}) {
  const on = chosenMoods(billboard, marks)
  const toggle = (mood: string) => (checked: boolean) =>
    onMoods(
      billboard.moodChoices.filter((m) => (m === mood ? checked : on.has(m))),
    )
  // Folded: any chip redoes the whole list, so it takes a tap to reach
  // them (#277); open once the Dono changed the Clima. Inside the reply's
  // card it is a fold under a rule, never a card of its own (#272).
  return (
    <details open={marks.moods !== null} className="border-t border-line">
      {/* The kit's fold (#272): the chevron, turned up open (#1359). */}
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm text-control-s select-none [&::-webkit-details-marker]:hidden">
        {reply.moodsOpen}
        <Icon
          name="chevron"
          className="size-[18px] text-fg-2 transition-[rotate] [details[open]>summary>&]:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <fieldset className="flex flex-col gap-xs pb-xs">
        <legend className="mb-xs text-control-s">
          {reply.moods}{' '}
          <span className="font-normal text-fg-2">{reply.moodsHint}</span>
        </legend>
        <div className="flex flex-wrap gap-sm">
          {billboard.moodChoices.map((mood) => (
            <Option
              key={mood}
              name="clima"
              value={mood}
              checked={on.has(mood)}
              onChange={toggle(mood)}
            >
              {mood}
            </Option>
          ))}
        </div>
      </fieldset>
    </details>
  )
}

type ReplyBoxProps = {
  billboard: BillboardModel
  marks: Marks
  /** The marks are kept in this browser; null while the page hydrates,
   * when the line holds its place unseen: shown only then, it moved the
   * page under a tap (#984). */
  kept: boolean | null
  onAddition: (text: string) => void
  onMoods: (moods: string[]) => void
  /** The Painel's fold, under the Climas (#495). */
  panel?: ReactNode
}

/** The acrescentar box, after the last film: the acrescentar and the
 * Clima chips. */
export function ReplyBox({
  billboard,
  marks,
  kept,
  onAddition,
  onMoods,
  panel,
}: ReplyBoxProps) {
  return (
    <section
      aria-labelledby="responder"
      className="flex flex-col gap-md rounded-md border border-line bg-raised p-xl"
    >
      {/* Visible, at a card's title step (#1359): at the page's display
          size it outweighed the films above it (#277). */}
      <h2 id="responder" className="scroll-mt-24 font-display text-title">
        {reply.title}
      </h2>
      <label className="flex flex-col gap-xs">
        <span className="text-control-s">
          {reply.addition}{' '}
          <span className="font-normal text-fg-2">{reply.additionHint}</span>
        </span>
        <textarea
          id="acrescentar"
          rows={2}
          value={marks.addition}
          onChange={(e) => onAddition(e.target.value)}
          className={FIELD}
        />
      </label>
      {billboard.moodChoices.length > 0 && (
        <MoodChips billboard={billboard} marks={marks} onMoods={onMoods} />
      )}
      {panel}
      {/* Its room is there before the page hydrates, which is when the
          browser's storage is known: a line that came in then pushed what
          is below down under a tap already aimed at it (#1054). */}
      <p
        aria-hidden={!kept || undefined}
        className={`text-caption text-fg-2 ${kept ? '' : 'invisible'}`}
      >
        {reply.kept}
      </p>
      <noscript>
        <p className="text-caption text-fg-2">{reply.noScript}</p>
      </noscript>
    </section>
  )
}

/** On the window's bottom: the screen's own action bar takes the place
 * of the app's tabs, which hide while it is on the page (#921). */
const BAR = 'bottom-0 rounded-t-md border-x border-t'

export type Unread = {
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
          <a href={editRequest} className={buttonVariants()}>
            {reply.editRequest}
          </a>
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
export function ReplyBar({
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
