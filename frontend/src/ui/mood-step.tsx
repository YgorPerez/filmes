import { useRef, useState } from 'react'
import { MOOD_SEAT, ONLY_THESE_MOODS } from '#/content/session-request'
import { FilterFields } from './ds/filter-fields'
import {
  nextTriState,
  type FilterState,
  type TriState,
} from './ds/filter-state'
import { TriChip } from './ds/tri-chip'
import { useHydrated } from './kit/mutation-submit'
import { Option } from './kit/option'
import { REQUEST_STEPS } from './request-steps.copy'

// The Clima step of Pedir filme and Editar o pedido (#1580, map #1503):
// one row of Clima chips with three states, a tap puxa (`climas`, the
// order), a second is nada de (`noMoods`), a third back to normal; and,
// once a Clima puxa, the switch "Só esses climas", which makes the Climas
// that puxam `onlyMoods` too. The puxa posts as the checkboxes `climas`
// always did; nada de and só go in the list filters' Clima group
// (`sem-climas`, `so-climas`), so the form sends the fields it sent with
// the two lists. Before the script, each Clima is the plain form's
// three-way seat (`climas~leve`) and the switch a box of its own.

const GROUP = 'moods'

/** The Climas' states as the request starts them: puxa for the asked
 * ones and for a Só de one (an `onlyMoods` Clima not in `moods` comes in
 * puxando), nada de for a Nada de one. */
function startOf(
  moods: readonly string[],
  chosen: readonly string[] | undefined,
  filters: FilterState,
): Record<string, TriState> {
  const asked = new Set(chosen)
  const sides = filters[GROUP] ?? {}
  return Object.fromEntries(
    moods.map((mood) => [
      mood,
      sides[mood] === 'exclude'
        ? 'exclude'
        : asked.has(mood) || sides[mood] === 'include'
          ? 'include'
          : 'none',
    ]),
  )
}

/** The list filters with the Clima group the chips and the switch say:
 * the Climas off the chips (a slider's) stay as they were. */
function filtersWith(
  filters: FilterState,
  moods: readonly string[],
  states: Readonly<Record<string, TriState>>,
  only: boolean,
): FilterState {
  const { [GROUP]: before = {}, ...others } = filters
  const chipped = new Set(moods)
  const kept = Object.fromEntries(
    Object.entries(before).filter(([mood]) => !chipped.has(mood)),
  )
  const sides: Record<string, 'include' | 'exclude'> = { ...kept }
  for (const mood of moods) {
    const state = states[mood]
    if (state === 'exclude') sides[mood] = 'exclude'
    else if (state === 'include' && only) sides[mood] = 'include'
  }
  return Object.keys(sides).length === 0
    ? others
    : { ...others, [GROUP]: sides }
}

export function MoodStep({
  moods,
  chosen,
  filters,
  onFilters,
}: {
  /** The Climas with a chip (`chipMoods`). */
  moods: readonly string[]
  /** The Climas the request asks (`moods`). */
  chosen: readonly string[] | undefined
  /** The list filters, where Só de and Nada de a Clima live. */
  filters: FilterState
  onFilters: (next: FilterState) => void
}) {
  const live = useHydrated()
  const [states, setStates] = useState(() => startOf(moods, chosen, filters))
  const [only, setOnly] = useState(() =>
    Object.values(filters[GROUP] ?? {}).includes('include'),
  )
  const boxes = useRef<Record<string, HTMLInputElement | null>>({})
  const { clima } = REQUEST_STEPS
  const pulled = moods.filter((mood) => states[mood] === 'include')
  const apply = (next: Record<string, TriState>, nextOnly: boolean) => {
    // The puxa's box, as a tap on it: the form hears the change.
    for (const mood of moods) {
      const box = boxes.current[mood]
      if (box && box.checked !== (next[mood] === 'include')) box.click()
    }
    // With no Clima puxando, the switch hides, and goes off.
    const on = nextOnly && moods.some((mood) => next[mood] === 'include')
    setStates(next)
    setOnly(on)
    onFilters(filtersWith(filters, moods, next, on))
  }
  if (!live)
    return (
      <div className="flex flex-col gap-md">
        <FilterFields
          groups={[
            {
              id: GROUP,
              title: clima.chips,
              options: moods.map((mood) => ({ value: mood, label: mood })),
              stateLabel: clima.stateOf,
            },
          ]}
          filters={{
            [GROUP]: Object.fromEntries(
              Object.entries(states).filter(([, s]) => s !== 'none'),
            ) as Record<string, 'include' | 'exclude'>,
          }}
          nameOf={() => MOOD_SEAT}
        />
        <div className="flex flex-wrap gap-sm">
          <Option name={ONLY_THESE_MOODS} defaultChecked={only}>
            {clima.only}
          </Option>
        </div>
      </div>
    )
  return (
    <div className="flex flex-col gap-lg">
      <div
        role="group"
        aria-label={clima.chips}
        className="flex flex-col gap-sm"
      >
        <p className="text-caption text-fg-2">{clima.hint}</p>
        <div className="flex flex-wrap gap-sm">
          {moods.map((mood) => (
            <TriChip
              key={mood}
              label={
                states[mood] === 'exclude'
                  ? clima.stateOf(mood, 'exclude')
                  : mood
              }
              state={states[mood] ?? 'none'}
              strike={false}
              onCycle={() =>
                apply(
                  { ...states, [mood]: nextTriState(states[mood] ?? 'none') },
                  only,
                )
              }
            />
          ))}
        </div>
        {moods.map((mood) => (
          <input
            key={mood}
            ref={(box) => {
              boxes.current[mood] = box
            }}
            type="checkbox"
            name="climas"
            value={mood}
            hidden
            tabIndex={-1}
            defaultChecked={states[mood] === 'include'}
          />
        ))}
      </div>
      {pulled.length > 0 && (
        <button
          type="button"
          role="switch"
          aria-checked={only}
          aria-labelledby="climas-so"
          aria-describedby="climas-so-dica"
          onClick={() => apply(states, !only)}
          className="flex min-h-11 cursor-pointer items-center gap-md self-start rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
        >
          <span
            aria-hidden
            className={`relative inline-block h-[22px] w-[38px] shrink-0 rounded-pill border-(length:--border-width-stroke) transition-colors duration-(--duration-state) ${only ? 'border-ink bg-ink' : 'border-rule bg-surface-2'}`}
          >
            <span
              className={`absolute top-[2px] size-[14px] rounded-pill transition-[left] duration-(--duration-state) ${only ? 'left-[19px] bg-surface' : 'left-[2px] bg-ink-2'}`}
            />
          </span>
          <span className="flex flex-col">
            <span id="climas-so" className="text-control-m text-fg">
              {clima.only}
            </span>
            <span id="climas-so-dica" className="text-caption text-fg-2">
              {clima.onlyHint(pulled)}
            </span>
          </span>
        </button>
      )}
    </div>
  )
}
