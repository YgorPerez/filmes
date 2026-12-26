import {
  type EpisodeRange,
  rangeLabel,
  rangeName,
  rangeText,
} from '@filmes/finder/episode-ranges'
import { seasonLabel } from '@filmes/finder/title-page'
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import { buttonClass, MENU_ROW } from './ds/button-class'
import { OptionsSheet } from './ds/card-menu'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { Popover } from './ds/popover'
import type { Reading } from './season-reading'

// What chooses the Temporada and, in a long one, the Faixa de episódios (#3474): a sheet from the foot of a phone, a
// menu under the button from 900px, the same rows in both. A choice of one is none: a Temporada alone has no button.
// A long Temporada's stay at the top as she scrolls, under the page's tabs, and the range is the one before her, so
// from anywhere in it she can jump.

type Option = {
  value: number
  text: string
  /** For a screen reader, when the text alone does not say it. */
  name?: string
}

type ChoiceProps = {
  title: string
  /** The button's name, with what is chosen. */
  label: string
  options: readonly Option[]
  current: number
  /** The button's words, when not the option's. */
  face?: string
  select: (value: number) => void
}

/** Under the tabs (`film-view.tsx` says how tall they are), on a screen with
 * room to spare: not on a phone held sideways. */
const STAYS = '[@media(min-height:600px)]:sticky z-5 -mx-1 px-1 py-2'
const PLACE = {
  top: 'calc(var(--page-top, 0px) + var(--player-top, 0px) + var(--tabs-room, 0px))',
  background: 'var(--ground, var(--color-canvas))',
}

export function SeasonSelectors({
  seasons,
  ranges,
  season,
  range,
  reading,
  choose,
  reach,
}: {
  seasons: readonly { number: number }[]
  ranges: readonly EpisodeRange[]
  season: number
  /** The range the list opened on; as she scrolls, `reading` says. */
  range?: EpisodeRange
  reading: Reading
  choose: (season: number, range?: number) => void
  /** She points at the season's button, touches it or gives it the focus. */
  reach: () => void
}) {
  const at = useSyncExternalStore(
    reading.subscribe,
    reading.now,
    () => undefined,
  )
  const now = ranges.find(({ first }) => first === at) ?? range
  const alone = seasons.length < 2
  const chose = useRef(false)
  if (alone && !now) return null
  return (
    <div
      className={cx('flex flex-wrap gap-2', now && STAYS)}
      style={now && PLACE}
    >
      {!alone && (
        <div
          onPointerEnter={reach}
          onFocus={() => {
            // The focus that comes back with a choice is no wish for more.
            if (!chose.current) reach()
            chose.current = false
          }}
        >
          <Choice
            title="Temporada"
            label={seasonLabel(season)}
            options={seasons.map(({ number }) => ({
              value: number,
              text: 'Temporada ' + number,
            }))}
            current={season}
            select={(number) => {
              chose.current = true
              choose(number)
            }}
          />
        </div>
      )}
      {now && (
        <Choice
          title="Faixa de episódios"
          label={rangeLabel(now)}
          options={ranges.map((r) => ({
            value: r.first,
            text: rangeText(r),
            name: rangeName(r),
          }))}
          current={now.first}
          face={alone ? 'Episódios ' + rangeText(now) : undefined}
          select={(first) => choose(season, first)}
        />
      )}
    </div>
  )
}

const isWide = () => window.matchMedia('(min-width: 900px)').matches

/** One button on every screen, whose press tells which of the two opens: were
 * the page to swap it once it knows how wide she is, what she had just
 * focused or pressed would be gone. */
function Choice({ title, label, face, select, ...rows }: ChoiceProps) {
  const [sheet, setSheet] = useState(false)
  const chosen = useRef<HTMLButtonElement>(null)
  /** Closed first: the season she chose may take the button away. */
  const after = (close: () => void) => (value: number) => {
    close()
    select(value)
  }
  const words =
    face ?? rows.options.find(({ value }) => value === rows.current)?.text
  const closeSheet = () => setSheet(false)
  return (
    <>
      <Popover
        title={title}
        label={label}
        trigger={
          <>
            {words}
            <Icon name="chevronDown" size={20} />
          </>
        }
        triggerClassName={CHOICE_BUTTON}
        popupClassName="w-64 p-1"
        instead={() => {
          const narrow = !isWide()
          setSheet(narrow)
          return narrow
        }}
      >
        {(close) => <Options {...rows} focus select={after(close)} />}
      </Popover>
      <OptionsSheet
        open={sheet}
        onClose={closeSheet}
        title={title}
        initialFocus={chosen}
      >
        <Options {...rows} chosen={chosen} select={after(closeSheet)} />
      </OptionsSheet>
    </>
  )
}

const CHOICE_BUTTON = buttonClass({
  variant: 'secondary',
  className: 'min-h-12',
})

/** The choices, one under the other, with the ✓ on the one she is at. */
function Options({
  options,
  current,
  select,
  focus = false,
  chosen,
}: Pick<ChoiceProps, 'options' | 'current' | 'select'> & {
  /** The one she is at takes the focus as they come. */
  focus?: boolean
  chosen?: RefObject<HTMLButtonElement | null>
}) {
  const own = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (focus) own.current?.focus()
  }, [focus])
  return (
    <div className="flex flex-col">
      {options.map(({ value, text, name }) => (
        <button
          key={value}
          type="button"
          ref={value === current ? (chosen ?? own) : undefined}
          aria-label={name}
          aria-pressed={value === current}
          className={cx(
            MENU_ROW,
            'min-h-12',
            value === current && 'font-bold text-brand-ink',
          )}
          onClick={() => select(value)}
        >
          <span className="flex-1">{text}</span>
          {value === current && <Icon name="check" size={16} />}
        </button>
      ))}
    </div>
  )
}
