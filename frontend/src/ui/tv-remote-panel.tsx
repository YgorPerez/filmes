// A panel of the TV's player on the site's remote (#3765): the TV says its
// rows (`remote-panels.ts`), and here is only how they look, as in the site's
// own player (`finder-player-panel.tsx`).
import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { WATCH_HERE } from '@filmes/finder/from-tv'
import {
  aimedWords,
  inkOf,
  rowWords,
  SILENT_TV,
  sectionKey,
  versionsWords,
  type OpenPanel,
  type PanelFact,
  type PanelRow,
  type PanelSection,
  type PanelSlider,
  type PanelStepper,
} from '@filmes/finder/remote-panels'
import {
  usePanelHold,
  type RemotePanelLink,
} from '@filmes/finder/use-remote-panel'
import { AppLink, Button, PendingLine } from './ds/button'
import { buttonClass } from './ds/button-class'
import { cx } from './ds/cx'
import { Icon, InlineIcon } from './ds/icons'
import { LanguageMark } from './ds/language-flag'
import Sheet from './ds/sheet-dialog'
import { AgeRating } from './film-details'
import { SourceCardFace } from './source-card-face'

type Take = RemotePanelLink['take']

function RowName({ label, mark, card }: PanelRow) {
  if (card) return <SourceCardFace card={card} />
  if (!mark) return <span>{label}</span>
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      <LanguageMark mark={mark} />
      <span>{label}</span>
    </span>
  )
}

function Row({ row, take }: { row: PanelRow; take: Take }) {
  const { selected = false, opens, versions, unsure, disabled, note } = row
  const line = (
    <button
      type="button"
      aria-pressed={opens ? undefined : selected}
      aria-label={rowWords(row)}
      disabled={disabled}
      onClick={() => take(row.row)}
      className={cx(
        'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-sm px-2 py-1 text-left text-body-m hover:bg-lifted focus-visible:outline-2 focus-visible:outline-brand-ink disabled:cursor-default disabled:text-fg-2',
        selected && 'font-semibold',
        unsure && 'text-fg-2',
      )}
    >
      <InlineIcon
        name="check"
        className={cx('size-[18px] shrink-0', !selected && 'opacity-0')}
      />
      <span className="flex min-w-0 grow flex-col">
        <RowName {...row} />
        {note && (
          <span className="text-caption font-normal break-words text-fg-2">
            {note}
          </span>
        )}
      </span>
      {opens && <Icon name="chevronRight" size={20} />}
    </button>
  )
  if (versions === undefined) return line
  return (
    <div className="flex items-center">
      <div className="min-w-0 grow">{line}</div>
      <button
        type="button"
        aria-label={versionsWords(row)}
        onClick={() => take(versions)}
        className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg"
      >
        <Icon name="chevronRight" size={20} />
      </button>
    </div>
  )
}

/** The rows in order, each run of a section under its heading. */
const Rows = ({ rows = [], take }: { rows?: PanelRow[]; take: Take }) =>
  rows.map((row, index) => (
    <div key={row.row} className="contents">
      {row.section && row.section !== rows[index - 1]?.section && (
        <p className="mt-3 px-2 text-caption text-fg-2">{row.section}</p>
      )}
      <Row row={row} take={take} />
    </div>
  ))

export function RemoteStepper({
  stepper: { value, less, more, lessSpoken, moreSpoken, holds },
  step,
}: {
  stepper: Omit<PanelStepper, 'row'>
  step: (by: number) => void
}) {
  const hold = usePanelHold()
  const button = (by: 1 | -1, sign: string, spoken?: string) => (
    <Button
      variant="secondary"
      aria-label={spoken}
      onClick={() => hold.press(step, by)}
      {...(holds && {
        onPointerDown: () => hold.down(step, by),
        onPointerUp: hold.up,
        onPointerLeave: hold.up,
        onPointerCancel: hold.up,
      })}
      className="min-w-14 touch-none [-webkit-touch-callout:none]"
    >
      <span className={sign.length === 1 ? 'text-title-m' : undefined}>
        {sign}
      </span>
    </Button>
  )
  return (
    <div className="flex items-center gap-4 px-2 py-1">
      {button(-1, less, lessSpoken)}
      <output className="min-w-20 text-center text-title-s tabular-nums">
        {value}
      </output>
      {button(1, more, moreSpoken)}
    </div>
  )
}

/** The value goes to the TV once she lets go, and stays where she left it
 * until the TV says its own. */
function Slider({ slider, take }: { slider: PanelSlider; take: Take }) {
  const [aimed, aim] = useState<{ of: PanelSlider; to: number; sent?: true }>()
  const mine = aimed?.of === slider ? aimed : undefined
  const value = mine?.to ?? slider.value
  const said = aimedWords(slider, value)
  function commit() {
    if (!mine || mine.sent) return
    aim({ ...mine, sent: true })
    take(slider.row, { value })
  }
  return (
    <label className="flex flex-col gap-2 px-2 py-1 text-body-m">
      {slider.name} · {said}
      <input
        type="range"
        min={slider.min}
        max={slider.max}
        step={slider.step}
        value={value}
        aria-label={slider.name}
        aria-valuetext={said}
        onChange={(event) =>
          aim({ of: slider, to: Number(event.currentTarget.value) })
        }
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="h-11 w-full accent-brand"
      />
    </label>
  )
}

// The looks of `player-details.tsx`, which has the same lines.
const FACTS = {
  title: 'text-title-m font-stretch-condensed',
  subtitle: 'text-title-s',
  quiet: 'flex items-center gap-2 text-caption text-fg-2',
  file: 'text-body-m wrap-anywhere',
}

/** A line of Detalhes: its label over its value, and its notes under. */
function Fact({ fact }: { fact: PanelFact }) {
  const { label, notes = [], kind = 'file', seal } = fact
  const [marked, rest] = inkOf(fact)
  return (
    <div className="flex flex-col px-2">
      {label && <p className="text-caption text-fg-2">{label}</p>}
      <p className={FACTS[kind]}>
        {marked && <span className="text-mark-ink">{marked}</span>}
        {rest}
        {seal && <AgeRating rating={seal} />}
      </p>
      {notes.map((note) => (
        <p key={note} className="text-caption wrap-anywhere text-fg-2">
          {note}
        </p>
      ))}
    </div>
  )
}

function Section({
  section: {
    title,
    note,
    facts = [],
    card,
    rows,
    credit,
    slider,
    under,
    stepper,
  },
  named,
  take,
}: {
  section: PanelSection
  /** Its title is not the panel's own. */
  named: boolean
  take: Take
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      {named && <h3 className="mt-2 px-2 text-title-s">{title}</h3>}
      {note && (
        // A report says here whether it went.
        <p role="status" className="px-2 text-body-m text-fg-2">
          {note}
        </p>
      )}
      {facts.map((fact, at) => (
        // Two steps of a report can say the same.
        <Fact key={`${at} ${fact.label}`} fact={fact} />
      ))}
      {card && (
        <div className="flex rounded-sm border border-line p-3">
          <span className="sr-only">{card.spoken}</span>
          <SourceCardFace card={card} />
        </div>
      )}
      <Rows rows={rows} take={take} />
      {credit && (
        <a
          href={credit.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-11 items-center px-2 text-caption text-fg-2 underline hover:text-fg"
        >
          {credit.text}
        </a>
      )}
      {slider && <Slider slider={slider} take={take} />}
      <Rows rows={under} take={take} />
      {stepper && (
        <RemoteStepper
          stepper={stepper}
          step={(by) => take(stepper.row, { by })}
        />
      )}
    </section>
  )
}

/** One page: the focus goes into it as it opens, on the row in use, since the
 * one she pressed is gone. */
function Page({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const picked = root.current?.querySelector<HTMLElement>(
      'button[aria-pressed=true]',
    )
    ;(picked ?? root.current)?.focus()
  }, [])
  return (
    <div ref={root} tabIndex={-1} className="flex flex-col gap-3 outline-none">
      {children}
    </div>
  )
}

const Waiting = () => (
  <div role="status" className="flex flex-col gap-5 px-2 py-3">
    <PendingLine label="Esperando a TV" width="60%" />
    <PendingLine label="" width="45%" />
    <PendingLine label="" width="70%" />
  </div>
)

const Sections = ({
  panel: { title, sections },
  take,
}: {
  panel: OpenPanel
  take: Take
}) =>
  sections.map((section) => (
    <Section
      key={sectionKey(section)}
      section={section}
      named={section.title !== title && section.title !== ''}
      take={take}
    />
  ))

/** The panel over the remote; `label` is its button's, until the TV says
 * its title. */
/** Ver aqui (#3767). In the profile of someone who is not watching on the TV
 * it asks first, in the same button. */
function WatchHere({ asks, go }: { asks: boolean; go: () => void }) {
  const [asking, ask] = useState(false)
  return (
    <>
      {asking && <p role="status">{WATCH_HERE.asks}</p>}
      <Button
        variant="secondary"
        onClick={asks && !asking ? () => ask(true) : go}
      >
        {asking ? WATCH_HERE.confirm : WATCH_HERE.label}
      </Button>
    </>
  )
}

export function RemotePanel({
  label,
  link: { panel, late, back, close, take },
  more,
  here,
}: {
  /** None while no panel is open. */
  label?: string
  link: RemotePanelLink
  /** The title's page, from Detalhes. */
  more?: string
  /** What plays goes on in this browser, from Opções. */
  here?: ComponentProps<typeof WatchHere>
}) {
  const under = panel?.back
  return (
    <Sheet
      open={label !== undefined}
      onClose={close}
      title={panel?.title ?? label}
      action={
        under !== undefined && (
          <Button
            variant="quiet"
            aria-label={'Voltar a ' + under}
            onClick={back}
          >
            Voltar
          </Button>
        )
      }
    >
      {panel ? (
        <Page key={`${under} ${panel.title}`}>
          <Sections panel={panel} take={take} />
          {more && panel.name === 'details' && under === undefined && (
            <AppLink
              href={more}
              className={buttonClass({ variant: 'secondary' })}
            >
              Ver mais detalhes
            </AppLink>
          )}
          {here && panel.name === 'options' && under === undefined && (
            <WatchHere asks={here.asks} go={here.go} />
          )}
        </Page>
      ) : late ? (
        <p role="status">{SILENT_TV}</p>
      ) : (
        <Waiting />
      )}
    </Sheet>
  )
}
