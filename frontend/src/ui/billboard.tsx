import type {
  Billboard as BillboardModel,
  BillboardLine,
  BillboardPerson,
} from '@filmes/engine'
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react'
import { BillboardCard, BillboardEvidence } from './billboard-card'
import { CardWantedForms } from './household-list-toggle'
import { InReplyForm } from './household-list-wanted'
import { ChosenFilm } from './billboard-chosen'
import {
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
  type FilmMarks,
  type Marks,
} from './billboard-marks'
import { AskRequest } from './billboard-ask'
import { ReplyBar, ReplyBox, type Unread } from './billboard-reply'
import { askedParts, repeatsLabel } from './billboard-request'
import { RemovedStrip } from './billboard-removed'
import { SetupStrip, ShortfallStrip } from './billboard-shortfall'
import { SessionQr } from './session-qr'
import { Dropped, Legend, RedoneToast } from './billboard-top'
import { focusInToast } from './toast-focus'
import {
  BillboardPanel,
  BillboardPanelSummary,
  PANEL_ID,
} from './billboard-panel'
import { BILLBOARD, titleKind } from './billboard.copy'
import { BillboardKind, useTitleKind } from './billboard-kind'
import { ShelfLabel } from './session-marks'

// The Cartaz [billboard] of a Session (`cartaz/__init__.py`, `cartaz.js`):
// the request on the shelf label, the legend, what left the previous
// version, a card per film under the title of its Motivo (#183; a Session
// from before has the cards alone) and, while the Session is open, the
// reply: the marks on each card; the acrescentar, the Clima chips and
// Copiar pro chat after the last film; and the bar with what was marked
// and Enviar, stuck to the bottom while the Cartaz is on screen (#221). It
// renders the engine's `billboardModel` and builds the text
// `answerBillboard` reads (`billboardText`).
//
// Enviar posts the text to `action`. The chat has no Cartaz of its own: the
// MCP sends the Dono the Link da Sessão, and she answers here (#899).

type Props = {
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
  /** The Link da Sessão, issued to the Dono of an open Session: "Mostrar
   * QR" opens it as a QR code, full screen (#396). */
  sessionLink?: string | null
  /** The code typed on `/participar` instead of the link (#646), shown
   * with the QR. */
  joinCode?: string | null
  /** Only the Dono is in the Session: the way in is one quiet "Chamar
   * alguém" instead of the group's QR, Compartilhar and code (#1037). */
  solo?: boolean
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
  /** Someone besides the Dono is in already: the way in is one row,
   * "Chamar · QH63Z6" (#1407). */
  joined?: boolean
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
  // Null on the server and while the page hydrates: not known yet.
  const canKeep = useSyncExternalStore<boolean | null>(
    subscribe,
    () => openStorage() !== null,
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
  return { marks, change, canKeep }
}

/** The shelf label of the night, with the Painel on its line (`after`),
 * and the Dono's note, unless it only says the label again (#1407). What
 * she added since is no longer on it: the redo that used it said it
 * (#1407). */
export function BillboardRequest({
  billboard,
  after,
}: {
  billboard: BillboardModel
  after?: ReactNode
}) {
  const items = [billboard.request.who, ...askedParts(billboard.request)]
  const speech = billboard.request.speech
  return (
    <ShelfLabel
      items={items}
      note={speech && !repeatsLabel(speech, items) ? speech : null}
      after={after}
    />
  )
}

/** The marks and the status line over them: a new mark clears it (#272,
 * #277). */
function useReplyMarks(billboard: BillboardModel, sent: boolean) {
  const [message, setMessage] = useState('')
  const { marks, change, canKeep } = useMarks(billboard, sent, () =>
    setMessage(''),
  )
  return { message, setMessage, marks, change, canKeep }
}

/** Enviar posts only a reply: with no mark, the status line says so. */
const submitOf =
  (text: string, post: Props['post'], setMessage: (m: string) => void) =>
  (event: FormEvent<HTMLFormElement>) => {
    if (hasMarks(text)) {
      post?.onSubmit(event)
      return
    }
    event.preventDefault()
    setMessage(BILLBOARD.reply.nothing)
  }

/** The "Mostrar QR" dialog's node, while the Session is open and the Dono
 * has its link (#396). */
function useQrDialog(
  billboard: BillboardModel,
  url: string | null | undefined,
  code: string | null | undefined,
  { solo, joined }: { solo: boolean; joined: boolean },
): ReactNode {
  const [open, setOpen] = useState(false)
  if (!url || !billboard.open) return null
  return (
    <SessionQr
      url={url}
      code={code ?? null}
      solo={solo}
      joined={joined}
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
    />
  )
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

/** Whether the Painel's fold is open: by the Dono's toggle, or once she
 * moved a slider; the line on top opens it and scrolls to it (#495). */
function usePanelFold(marks: Marks) {
  const [open, setOpen] = useState<boolean | null>(null)
  return {
    open: open ?? marks.panel !== null,
    setOpen,
    show: () => {
      setOpen(true)
      document.getElementById(PANEL_ID)?.scrollIntoView?.({ block: 'start' })
    },
  }
}

/** The marks, the text they make and its sending, and the QR. */
function useBillboard({
  billboard,
  sent = false,
  post,
  sessionLink,
  joinCode,
  solo = false,
  joined = false,
}: Props) {
  const { message, setMessage, marks, change, canKeep } = useReplyMarks(
    billboard,
    sent,
  )
  const text = replyText(billboard, marks)
  const qr = useQrDialog(billboard, sessionLink, joinCode, { solo, joined })
  const panel = usePanelFold(marks)
  return {
    panel,
    message,
    marks,
    change,
    canKeep,
    text,
    qr,
    submit: submitOf(text, post, setMessage),
  }
}

type Reply = ReturnType<typeof useBillboard>

export function Billboard(props: Props) {
  return (
    <BillboardKind value={titleKind(props.billboard)}>
      <KindedBillboard {...props} />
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
function KindedBillboard(props: Props) {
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
}: Props & { reply: Reply; replying: boolean }) {
  const { marks, qr } = reply
  const redone = useRedone(billboard, justSent && !redoSaid, since, {
    busy: post?.busy,
    addition: marks.addition,
    docked: replying,
  })
  const panelLine = replying && (
    <BillboardPanelSummary
      billboard={billboard}
      marks={marks}
      onOpen={reply.panel.show}
    />
  )
  // What was marked, in a sentence ("1 trocado e 1 já visto"); the Clima
  // apart, in bold.
  const bar = replying && (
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
            canKeep={reply.canKeep}
            panel={reply.panel}
          />
        }
        qr={qr}
        panel={panelLine}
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
    <form
      method="post"
      action={action}
      onSubmit={onSubmit}
      aria-label={BILLBOARD.label}
    >
      <input type="hidden" name="texto" value={text} />
      <input type="hidden" name="acrescentar" value={addition} />
      {busy === undefined ? (
        children
      ) : (
        <fieldset className="min-w-0" disabled={busy}>
          {children}
        </fieldset>
      )}
    </form>
  )
}

/** Whether the page runs its script: the server's page has none. */
const noStore = () => () => {}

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
    noStore,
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
  qr,
  panel,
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
  qr: ReactNode
  /** The Painel's line, while a step is off its default (#495). */
  panel: ReactNode
}) {
  return (
    <>
      {/* Nothing above the list (a told Session, no Painel, no Falta)
          leaves no empty band between two of the page's gaps (#1238). */}
      <div className="flex flex-col gap-xs empty:hidden">
        {/* One row (#934): the films come first on a phone's screen. The
            Painel is the label's last fact, on its line (#1407). */}
        {(request || legend) && (
          <div className="flex items-start justify-between gap-md">
            {request && (
              <BillboardRequest billboard={billboard} after={panel} />
            )}
            {legend && (
              <div className="flex shrink-0 items-center gap-sm">
                <Legend />
              </div>
            )}
          </div>
        )}
        {/* The way in, a line of its own: the code and Compartilhar do
            not fit beside the request on a phone (#1037). */}
        {qr}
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
  canKeep: boolean | null
  panel: ReturnType<typeof usePanelFold>
}

/** The shelf: why it is empty, the Filme escolhido, the cards and, while
 * the Dono replies, the acrescentar and the Climas. */
function Shelf({
  billboard,
  replying,
  marks,
  change,
  canKeep,
  panel,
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
            onAddition={(addition) => change({ ...marks, addition })}
            onMoods={(moods) => change({ ...marks, moods })}
          />
        </>
      )}
      <ChosenFilm chosen={billboard.chosen} people={billboard.attendees} />
      <Cards
        billboard={billboard}
        replying={replying}
        marks={marks}
        change={change}
      />
      {replying && !billboard.askRequest && (
        <ReplyBox
          billboard={billboard}
          marks={marks}
          kept={canKeep}
          onAddition={(addition) => change({ ...marks, addition })}
          onMoods={(moods) => change({ ...marks, moods })}
          panel={
            billboard.panelSliders.length > 0 && (
              <BillboardPanel
                billboard={billboard}
                marks={marks}
                open={panel.open}
                onOpen={panel.setOpen}
                onPanel={(steps) => change({ ...marks, panel: steps })}
              />
            )
          }
        />
      )}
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
  const card = (film: Film, shared: readonly BillboardLine[] = []) => (
    <BillboardCard
      key={film.id}
      film={film}
      people={billboard.attendees}
      first={film.id === billboard.films[0]?.id}
      shared={shared}
      level={grouped ? 3 : 2}
      marks={replying ? marksOf(marks, film.id) : undefined}
      onChange={
        replying ? filmChange(billboard, marks, change, film) : undefined
      }
    />
  )
  if (!grouped) return <>{billboard.films.map((film) => card(film))}</>
  const byId = new Map(billboard.films.map((film) => [film.id, film]))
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
                shared,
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
  shared,
  without,
  people,
  children,
}: {
  section: BillboardModel['sections'][number]
  shared: readonly BillboardLine[]
  without: readonly string[]
  people: readonly BillboardPerson[]
  children: ReactNode
}) {
  const id = `secao-${section.films[0]}`
  const bet = section.kind === 'bet'
  return (
    <section aria-labelledby={id} className="flex flex-col gap-lg">
      <h2
        id={id}
        className={`scroll-mt-24 text-title-l text-balance font-stretch-semi-condensed ${bet ? 'text-mark-ink' : 'text-fg'}`}
      >
        {section.again
          ? BILLBOARD.section.again(section.title, section.kind)
          : section.title}
      </h2>
      {(shared.length > 0 || without.length > 0) && (
        <SharedLines lines={shared} without={without} people={people} />
      )}
      {children}
    </section>
  )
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

/** The shared lines and who has no Fato, under a section's title. */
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
  return (
    <div className="flex flex-col gap-xs pl-md">
      <p className="text-control-s text-fg-2 uppercase">{BILLBOARD.shared}</p>
      <ul aria-label={BILLBOARD.shared} className="flex flex-col gap-2.25">
        {lines.map((line) => (
          <BillboardEvidence key={lineKey(line)} line={line} people={known} />
        ))}
        {nobody.length > 0 && (
          <li className="text-body-m text-fg-2">
            {BILLBOARD.sharedWithoutFact(BILLBOARD.names(nobody), kind)}
          </li>
        )}
      </ul>
    </div>
  )
}
